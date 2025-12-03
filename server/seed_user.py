"""Utility script to create or update a default user."""

import sys

from app import User, app, db, hash_password


def main():
    if len(sys.argv) != 3:
        print("用法: python seed_user.py <username> <password>")
        sys.exit(1)

    username, password = sys.argv[1], sys.argv[2]
    with app.app_context():
        db.create_all()
        user = User.query.filter_by(username=username).first()
        if user:
            user.password_hash = hash_password(password)
            action = "已更新密码"
        else:
            user = User(username=username, password_hash=hash_password(password))
            db.session.add(user)
            action = "已创建用户"
        db.session.commit()
        print(f"{action}: {username} (id={user.id})")


if __name__ == "__main__":
    main()

