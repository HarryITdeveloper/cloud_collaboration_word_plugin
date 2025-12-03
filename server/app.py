"""Minimal Flask backend for the cloud vocabulary sync MVP."""

import os
import html
from datetime import datetime, timedelta
from typing import List, Optional

import bcrypt
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import (
    JWTManager,
    create_access_token,
    get_jwt_identity,
    jwt_required,
)
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func

app = Flask(__name__)
app.config.update(
    SQLALCHEMY_DATABASE_URI="sqlite:///words.db",
    SQLALCHEMY_TRACK_MODIFICATIONS=False,
    JWT_SECRET_KEY="super-secret-change-me",
    JWT_ACCESS_TOKEN_EXPIRES=timedelta(days=7),
)

db = SQLAlchemy(app)
jwt = JWTManager(app)
CORS(
    app,
    resources={
        r"/api/*": {"origins": ["http://localhost", "http://localhost:*", "chrome-extension://*"]}
    },
)


def hash_password(raw: str) -> bytes:
    return bcrypt.hashpw(raw.encode("utf-8"), bcrypt.gensalt())


def verify_password(raw: str, hashed: bytes) -> bool:
    return bcrypt.checkpw(raw.encode("utf-8"), hashed)


def ensure_share_code(book: "WordBook") -> bool:
    """Generate a share_code if missing. Returns True if modified."""
    if book.share_code:
        return False
    import uuid

    book.share_code = uuid.uuid4().hex[:12]
    return True


def parse_ts(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except Exception:
        return None


def ensure_book_owned(book_id: int, user_id: int):
    """Return book if it belongs to user, else raise an HTTP error."""
    if book_id is None:
        return error("book_id 必填", 400, "VALIDATION_FAILED")
    book = WordBook.query.filter_by(id=book_id).first()
    if not book:
        return error("词库不存在", 404, "NOT_FOUND")
    if book.owner_id != user_id:
        return error("词库不存在或无权访问", 403, "FORBIDDEN")
    return book


def fix_word_user_mismatch():
    """Align word.user_id with owning WordBook.owner_id to avoid orphaned entries."""
    mismatched = 0
    for w in Word.query.all():
        book = WordBook.query.filter_by(id=w.book_id).first()
        if book and w.user_id != book.owner_id:
            w.user_id = book.owner_id
            mismatched += 1
    if mismatched:
        db.session.commit()
        print(f"Fixed {mismatched} word user_id mismatches")


class User(db.Model):
    __tablename__ = "user"
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    password_hash = db.Column(db.LargeBinary, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class WordBook(db.Model):
    __tablename__ = "word_book"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120))
    owner_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    share_code = db.Column(db.String(64), unique=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class Word(db.Model):
    __tablename__ = "word"
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    book_id = db.Column(db.Integer, db.ForeignKey("word_book.id"), nullable=True)
    word = db.Column(db.String(120), nullable=False)
    meaning = db.Column(db.Text)
    examples = db.Column(db.JSON, default=list)
    metadata_json = db.Column(db.JSON)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        db.UniqueConstraint("user_id", "book_id", "word", name="uq_user_book_word"),
    )


# Ensure tables exist and reconcile mismatched ownership on startup (dev use)
with app.app_context():
    db.create_all()
    fix_word_user_mismatch()


def success(data=None, status_code: int = 200):
    payload = {
        "status": "success",
        "data": data,
        "timestamp": datetime.utcnow().isoformat(),
    }
    return jsonify(payload), status_code


def error(message: str, status_code: int = 400, code: str = "BAD_REQUEST"):
    payload = {
        "status": "error",
        "code": code,
        "message": message,
        "timestamp": datetime.utcnow().isoformat(),
    }
    return jsonify(payload), status_code


def normalize_examples(value) -> List[str]:
    if not value:
        return []
    if isinstance(value, list):
        return [str(v) for v in value]
    return [str(value)]


@app.get("/api/health")
def health_check():
    return success({"service": "word-sync-api"})


@app.post("/api/register")
def register():
    """Simple helper route to create accounts during development."""
    payload = request.json or {}
    username = (payload.get("username") or "").strip()
    password = payload.get("password") or ""
    if not username or not password:
        return error("username/password 必填", 400, "VALIDATION_FAILED")
    if User.query.filter_by(username=username).first():
        return error("用户名已存在", 409, "USERNAME_EXISTS")
    user = User(username=username, password_hash=hash_password(password))
    db.session.add(user)
    db.session.commit()
    return success({"id": user.id, "username": user.username}, 201)


@app.post("/api/login")
def login():
    payload = request.json or {}
    username = payload.get("username")
    password = payload.get("password")
    if not username or not password:
        return error("缺少用户名或密码", 400, "VALIDATION_FAILED")

    user = User.query.filter_by(username=username).first()
    if not user or not verify_password(password, user.password_hash):
        return error("用户名或密码错误", 401, "AUTH_FAILED")

    # 检查用户是否有默认词库，如果没有则自动创建
    expected_name = f"{user.username}的词库"
    default_book = WordBook.query.filter_by(owner_id=user.id, name=expected_name).first()
    if not default_book:
        default_book = WordBook(name=f"{user.username}的词库", owner_id=user.id)
        db.session.add(default_book)
        db.session.commit()
        print(f"为用户 {user.username} 创建默认词库: {default_book.id}")

    # 将user.id转换为字符串，因为Flask-JWT-Extended要求identity为字符串
    token = create_access_token(identity=str(user.id))
    return success({"token": token, "user": {"id": user.id, "username": user.username}})


@app.get("/api/word_books")
@jwt_required()
def list_word_books():
    """列出用户拥有的词库和可访问的共享词库"""
    user_id = get_jwt_identity()
    # 将user_id转换为整数进行比较，因为JWT返回的是字符串
    user_id_int = int(user_id)
    all_books = WordBook.query.all()

    books = []
    dirty = False
    for book in all_books:
        if book.owner_id == user_id_int:
            dirty |= ensure_share_code(book)
        word_count = Word.query.filter_by(book_id=book.id).count()
        books.append({
            "id": book.id,
            "name": book.name or f"词库 #{book.id}",
            "owner_id": book.owner_id,
            "is_owner": book.owner_id == user_id_int,
            "share_code": book.share_code,
            "scope": "private" if book.owner_id == user_id_int else "public",
            "is_shared": bool(book.share_code),
            "word_count": word_count,
            "created_at": book.created_at.isoformat() if book.created_at else None,
        })
    if dirty:
        db.session.commit()

    return success(books)


@app.post("/api/word_books")
@jwt_required()
def create_word_book():
    """创建新词库"""
    user_id = get_jwt_identity()
    user_id_int = int(user_id)
    payload = request.json or {}
    name = (payload.get("name") or "").strip()
    
    if not name:
        return error("词库名称不能为空", 400, "VALIDATION_FAILED")
    
    # 检查是否已存在同名词库
    existing_book = WordBook.query.filter_by(owner_id=user_id_int, name=name).first()
    if existing_book:
        return error("已存在同名词库", 409, "BOOK_NAME_EXISTS")
    
    new_book = WordBook(name=name, owner_id=user_id_int)
    db.session.add(new_book)
    db.session.commit()
    
    return success({
        "id": new_book.id,
        "name": new_book.name,
        "owner_id": new_book.owner_id,
        "created_at": new_book.created_at.isoformat() if new_book.created_at else None
    }, 201)


@app.put("/api/word_books/<int:book_id>")
@jwt_required()
def update_word_book(book_id):
    """更新词库名称（默认个人词库禁止重命名）"""
    user_id = get_jwt_identity()
    user_id_int = int(user_id)
    payload = request.json or {}
    name = (payload.get("name") or "").strip()

    if not name:
        return error("词库名称不能为空", 400, "VALIDATION_FAILED")

    book = WordBook.query.filter_by(id=book_id, owner_id=user_id_int).first()
    if not book:
        return error("词库不存在或无权访问", 404, "NOT_FOUND")

    user = User.query.filter_by(id=user_id_int).first()
    default_name = f"{user.username}的词库" if user else None
    if book.name == default_name:
        return error("默认个人词库不支持重命名", 403, "RENAME_DISABLED")

    existing_book = WordBook.query.filter_by(owner_id=user_id_int, name=name).first()
    if existing_book and existing_book.id != book_id:
        return error("已存在同名词库", 409, "BOOK_NAME_EXISTS")

    book.name = name
    db.session.commit()

    return success({
        "id": book.id,
        "name": book.name,
        "owner_id": book.owner_id,
        "created_at": book.created_at.isoformat() if book.created_at else None
    })


@app.delete("/api/word_books/<int:book_id>")
@jwt_required()
def delete_word_book(book_id):
    """删除词库"""
    user_id = get_jwt_identity()
    user_id_int = int(user_id)
    
    book = WordBook.query.filter_by(id=book_id, owner_id=user_id_int).first()
    if not book:
        return error("词库不存在或无权访问", 404, "NOT_FOUND")
    
    # 检查词库是否为空（可选：可以强制删除非空词库）
    word_count = Word.query.filter_by(book_id=book_id).count()
    if word_count > 0:
        return error("词库非空，无法删除", 400, "BOOK_NOT_EMPTY")
    
    db.session.delete(book)
    db.session.commit()
    
    return success({"deleted": True})


@app.get("/api/words")
@jwt_required()
def list_words():
    user_id = int(get_jwt_identity())
    query = Word.query.filter_by(user_id=user_id)

    book_id = request.args.get("book_id")
    if book_id:
        try:
            book_id = int(book_id)
            query = query.filter_by(book_id=book_id)
        except (ValueError, TypeError):
            return error("book_id 必须是整数", 422, "VALIDATION_FAILED")

    updated_after = request.args.get("updated_after")
    if updated_after:
        try:
            dt = datetime.fromisoformat(updated_after)
            query = query.filter(Word.updated_at >= dt)
        except ValueError:
            return error("updated_after 时间格式无效", 400, "VALIDATION_FAILED")

    words = query.order_by(Word.updated_at.desc()).all()
    return success(
        [
            {
                "id": w.id,
                "word": w.word,
                "meaning": w.meaning,
                "examples": w.examples or [],
                "metadata": w.metadata_json or {},
                "book_id": w.book_id,
                "updated_at": w.updated_at.isoformat(),
            }
            for w in words
        ]
    )


@app.put("/api/words")
@jwt_required()
def update_word():
    """按 book_id + word 更新内容"""
    user_id = int(get_jwt_identity())
    payload = request.json or {}
    word_text = (payload.get("word") or "").strip()
    book_id = payload.get("book_id")
    if not word_text or book_id is None:
        return error("word/book_id 必填", 400, "VALIDATION_FAILED")

    book_check = ensure_book_owned(book_id, user_id)
    if isinstance(book_check, tuple):  # error response
        return book_check

    record = Word.query.filter_by(user_id=user_id, book_id=book_id, word=word_text).first()
    if not record:
        return error("单词不存在或无权访问", 404, "NOT_FOUND")

    record.meaning = payload.get("meaning")
    record.examples = normalize_examples(payload.get("examples"))
    record.metadata_json = payload.get("metadata") or {}
    incoming_updated = parse_ts(payload.get("updated_at") or (payload.get("metadata") or {}).get("updated_at"))
    record.updated_at = incoming_updated or datetime.utcnow()
    db.session.commit()
    return success({"updated": True, "id": record.id})


@app.delete("/api/words")
@jwt_required()
def delete_word():
    """按 book_id + word 删除"""
    user_id = int(get_jwt_identity())
    word_text = (request.args.get("word") or "").strip()
    book_id = request.args.get("book_id")
    try:
        book_id = int(book_id)
    except (TypeError, ValueError):
        return error("book_id 必须是整数", 422, "VALIDATION_FAILED")
    if not word_text:
        return error("word 必填", 400, "VALIDATION_FAILED")

    book_check = ensure_book_owned(book_id, user_id)
    if isinstance(book_check, tuple):  # error response
        return book_check

    record = Word.query.filter_by(user_id=user_id, book_id=book_id, word=word_text).first()
    if not record:
        return error("单词不存在或无权访问", 404, "NOT_FOUND")
    db.session.delete(record)
    db.session.commit()
    return success({"deleted": True})


@app.get("/api/words/shared")
@jwt_required()
def list_shared_words():
    """通过 share_code 或 book_id 拉取词库；非 owner 时必须提供 share_code"""
    user_id = int(get_jwt_identity())
    share_code = request.args.get("share_code")
    book_id_param = request.args.get("book_id")

    target_book = None
    if share_code:
        target_book = WordBook.query.filter_by(share_code=share_code).first()
        if not target_book:
            return error("无效的分享码", 404, "SHARE_CODE_INVALID")
    elif book_id_param:
        try:
            bid = int(book_id_param)
        except (TypeError, ValueError):
            return error("book_id 必须是整数", 422, "VALIDATION_FAILED")
        target_book = WordBook.query.filter_by(id=bid).first()
        if not target_book:
            return error("词库不存在", 404, "NOT_FOUND")
        if target_book.owner_id != user_id:
            return error("非本人词库需提供分享码", 403, "SHARE_CODE_REQUIRED")
    else:
        return error("缺少 share_code 或 book_id", 400, "VALIDATION_FAILED")

    words = Word.query.filter_by(book_id=target_book.id).order_by(Word.updated_at.desc()).all()
    return success(
        [
            {
                "id": w.id,
                "word": w.word,
                "meaning": w.meaning,
                "examples": w.examples or [],
                "metadata": w.metadata_json or {},
                "book_id": w.book_id,
                "owner_id": w.user_id,
                "updated_at": w.updated_at.isoformat(),
            }
            for w in words
        ]
    )


@app.post("/api/words")
@jwt_required()
def add_word():
    user_id = int(get_jwt_identity())
    payload = request.json or {}
    word_text = (payload.get("word") or "").strip()
    if not word_text:
        return error("word 不能为空", 400, "VALIDATION_FAILED")

    book_id = payload.get("book_id")
    meaning = payload.get("meaning")
    examples = normalize_examples(payload.get("examples"))
    metadata = payload.get("metadata") or {}
    incoming_updated = parse_ts(payload.get("updated_at") or metadata.get("updated_at")) or datetime.utcnow()

    book_check = ensure_book_owned(book_id, user_id)
    if isinstance(book_check, tuple):  # error response
        return book_check

    existing = Word.query.filter_by(user_id=user_id, book_id=book_id, word=word_text).first()
    if existing:
        existing.meaning = meaning
        existing.examples = examples
        existing.metadata_json = metadata
        existing.updated_at = incoming_updated
        db.session.commit()
        return success({"id": existing.id, "updated": True})

    new_word = Word(
        user_id=user_id,
        book_id=book_id,
        word=word_text,
        meaning=meaning,
        examples=examples,
        metadata_json=metadata,
        updated_at=incoming_updated,
    )
    db.session.add(new_word)
    db.session.commit()
    return success({"id": new_word.id, "created": True}, 201)


@app.post("/api/words/batch")
@jwt_required()
def batch_words():
    user_id = int(get_jwt_identity())
    payload = request.json or {}
    words_payload = payload.get("words")
    if not isinstance(words_payload, list):
        return error("words 必须是数组", 400, "VALIDATION_FAILED")

    created, updated = 0, 0
    for item in words_payload:
        word_text = (item.get("word") or "").strip()
        if not word_text:
            continue
        book_id = item.get("book_id")
        meaning = item.get("meaning")
        examples = normalize_examples(item.get("examples"))
        metadata = item.get("metadata") or {}
        incoming_updated = parse_ts(item.get("updated_at") or metadata.get("updated_at")) or datetime.utcnow()

        book_check = ensure_book_owned(book_id, user_id)
        if isinstance(book_check, tuple):  # error response
            return book_check

        existing = Word.query.filter_by(user_id=user_id, book_id=book_id, word=word_text).first()
        if existing:
            existing.meaning = meaning
            existing.examples = examples
            existing.metadata_json = metadata
            existing.updated_at = incoming_updated
            updated += 1
        else:
            db.session.add(
                Word(
                    user_id=user_id,
                    book_id=book_id,
                    word=word_text,
                    meaning=meaning,
                    examples=examples,
                    metadata_json=metadata,
                    updated_at=incoming_updated,
                )
            )
            created += 1

    db.session.commit()
    return success({"created": created, "updated": updated})


@app.get("/api/quiz/random")
@jwt_required()
def quiz_random():
    user_id = get_jwt_identity()
    try:
        limit = int(request.args.get("limit", 5))
    except ValueError:
        return error("limit 必须是整数", 400, "VALIDATION_FAILED")

    limit = max(1, min(limit, 20))
    query = Word.query.filter_by(user_id=user_id)
    book_id = request.args.get("book_id")
    if book_id:
        query = query.filter_by(book_id=book_id)

    words = query.order_by(func.random()).limit(limit).all()
    return success(
        [
            {
                "id": w.id,
                "word": w.word,
                "meaning": w.meaning,
                "examples": w.examples or [],
                "metadata": w.metadata_json or {},
            }
            for w in words
        ]
    )


@app.post("/api/quiz/progress")
@jwt_required()
def quiz_progress():
    """Optional endpoint to record review feedback."""
    user_id = get_jwt_identity()
    payload = request.json or {}
    word_id = payload.get("word_id")
    feedback = payload.get("feedback")  # e.g., easy/medium/hard

    if not word_id or feedback not in {"easy", "medium", "hard"}:
        return error("word_id/feedback 无效", 400, "VALIDATION_FAILED")

    word = Word.query.filter_by(id=word_id, user_id=user_id).first()
    if not word:
        return error("未找到对应单词", 404, "NOT_FOUND")

    metadata = word.metadata_json or {}
    metadata.setdefault("review_history", []).append(
        {"feedback": feedback, "timestamp": datetime.utcnow().isoformat()}
    )
    word.metadata_json = metadata
    word.updated_at = datetime.utcnow()
    db.session.commit()
    return success({"updated": True})


@app.get("/admin/db")
@jwt_required()
def admin_db():
    """Lightweight, read-only DB peek for development."""
    if os.environ.get("ADMIN_DASHBOARD_ENABLED", "false").lower() not in {"1", "true", "yes"}:
        return error("Admin dashboard disabled. Set ADMIN_DASHBOARD_ENABLED=true to enable.", 403, "ADMIN_DISABLED")

    current_user_id = get_jwt_identity()
    user_count = User.query.count()
    book_count = WordBook.query.count()
    word_count = Word.query.count()

    recent_users = User.query.order_by(User.created_at.desc()).limit(10).all()
    recent_books = WordBook.query.order_by(WordBook.created_at.desc()).limit(10).all()
    recent_words = Word.query.order_by(Word.updated_at.desc()).limit(20).all()

    def esc(val: str) -> str:
        return html.escape(str(val)) if val is not None else ""

    rows_users = "".join(
        f"<tr><td>{u.id}</td><td>{esc(u.username)}</td><td>{u.created_at.strftime('%Y-%m-%d %H:%M:%S')}</td></tr>"
        for u in recent_users
    )
    rows_books = "".join(
        f"<tr><td>{b.id}</td><td>{esc(b.name)}</td><td>{b.owner_id}</td><td>{esc(b.share_code or '')}</td><td>{b.created_at.strftime('%Y-%m-%d %H:%M:%S')}</td></tr>"
        for b in recent_books
    )
    rows_words = "".join(
        f"<tr><td>{w.id}</td><td>{esc(w.word)}</td><td>{w.book_id}</td><td>{len(w.examples or [])}</td><td>{w.updated_at.strftime('%Y-%m-%d %H:%M:%S')}</td></tr>"
        for w in recent_words
    )

    html_body = f"""
    <html>
      <head>
        <title>DB Snapshot</title>
        <style>
          body {{ font-family: Arial, sans-serif; margin: 24px; background: #fafafa; }}
          h1, h2 {{ margin-bottom: 8px; }}
          .summary {{ display: flex; gap: 12px; margin-bottom: 16px; }}
          .pill {{ padding: 8px 12px; background: #f1f3f5; border-radius: 8px; border: 1px solid #e0e0e0; }}
          table {{ border-collapse: collapse; width: 100%; margin-bottom: 24px; background: #fff; }}
          th, td {{ padding: 8px 10px; border: 1px solid #e0e0e0; text-align: left; }}
          th {{ background: #f8f9fa; }}
          small {{ color: #666; }}
        </style>
      </head>
      <body>
        <h1>DB Snapshot</h1>
        <small>Current user id: {esc(current_user_id)}</small>
        <div class="summary">
          <div class="pill">Users: {user_count}</div>
          <div class="pill">Word Books: {book_count}</div>
          <div class="pill">Words: {word_count}</div>
        </div>

        <h2>Recent Users (10)</h2>
        <table>
          <tr><th>ID</th><th>Username</th><th>Created At</th></tr>
          {rows_users or '<tr><td colspan="3">No users</td></tr>'}
        </table>

        <h2>Recent Word Books (10)</h2>
        <table>
          <tr><th>ID</th><th>Name</th><th>Owner ID</th><th>Share Code</th><th>Created At</th></tr>
          {rows_books or '<tr><td colspan="5">No word books</td></tr>'}
        </table>

        <h2>Recent Words (20)</h2>
        <table>
          <tr><th>ID</th><th>Word</th><th>Book ID</th><th>#Examples</th><th>Updated At</th></tr>
          {rows_words or '<tr><td colspan="5">No words</td></tr>'}
        </table>
      </body>
    </html>
    """
    return html_body


if __name__ == "__main__":
    with app.app_context():
        db.create_all()
        fix_word_user_mismatch()
    port = int(os.environ.get("PORT", 5050))
    app.run(debug=True, port=port)
