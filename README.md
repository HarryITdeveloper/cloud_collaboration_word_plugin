# 云端协作单词插件（MVP）说明

> 更新时间：2025-11-21
> 更新聚焦：删除功能修复、端口冲突解决方案、UI状态同步优化

---

## 目录
- [总体目标](#总体目标)
- [功能对照表](#功能对照表)
- [系统架构](#系统架构)
- [文件结构](#文件结构)
- [运行与调试步骤](#运行与调试步骤)
- [网络层约定](#网络层约定)
- [插件侧网络模块](#插件侧网络模块)
- [云同步与词库规则](#云同步与词库规则)
- [云同步 UI 说明](#云同步-ui-说明)
- [后端初始化与账号](#后端初始化与账号)
- [当前状态与已知问题](#当前状态与已知问题)
- [使用手册](#使用手册)
- [常见问题](#常见问题)
- [技术改动摘要（近期）](#技术改动摘要近期)
- [数据模型与存储](#数据模型与存储)
- [验证与测试建议](#验证与测试建议)

---

## 总体目标
- 浏览器端离线可用：划词翻译、整段总结、IndexedDB + `chrome.storage` 保存单词和操作记录。
- 云端能力：注册/登录、词库同步、共享词库、多人协作，基于 Flask REST API + JWT。
- 聚焦网络编程：HTTP REST、JWT、CORS、Heroku/Render 等简部署路径。

## 功能对照表
| 功能 | 本地现状 | 云端扩展 | 关键 API |
| --- | --- | --- | --- |
| 划词翻译 | context menu / 浮动菜单 调用 MyMemory | 可同步译后词条 | `POST /api/words` |
| 记录单词 | IndexedDB `vocabulary_v2` (bookId+word) | 自动/手动推云端；支持共享库 | `POST /api/words`、`GET /api/words` |
| 整段总结 | DeepSeek 总结接口（可配置），无密钥时返回模拟 | 后端可代调用 | `POST /api/words`（存） |
| 随机背诵 (SRS) | IndexedDB 拉取 due words，按 bookId 过滤 | 服务器返回题库（预留） | `GET /api/quiz/random` |

## 系统架构（语言与组件）
- **浏览器插件（前端，JavaScript/HTML/CSS）**
  - `background.js`：Context menu + message router；翻译/总结；IndexedDB（usageRecords、vocabulary_v2）；SRS；云同步。
  - `content.js`：页面浮窗交互。
  - `popup.html/js`：登录/同步/词库管理/学习中心（加词+复习）。
  - `options.html/js`：数据中心（本地数据、队列、使用记录、AI 配置）。
  - 存储：`chrome.storage.local`（JWT、队列、书名/分享码缓存、AI 配置）、IndexedDB（词库与复习数据）。

- **后端（Python/Flask）**
  - 技术栈：Python 3.10 + Flask + SQLAlchemy + Flask-JWT-Extended，SQLite。
  - 数据库表与主键/字段说明：
    - `user`：`id`(PK, 自增)、`username`(唯一)、`password_hash`、`created_at`。
    - `word_book`：`id`(PK)、`name`、`owner_id`(FK→user.id)、`share_code`(唯一，用于共享)、`created_at`。
    - `word`：`id`(PK)、`user_id`(FK→user.id)、`book_id`(FK→word_book.id)、`word`(词条文本)、`meaning`、`examples`(JSON)、`metadata_json`(JSON，存 SRS/时间戳等)、`created_at`、`updated_at`，唯一约束 `user_id + book_id + word` 防止同一用户同一词库重复。
  - share_code：为 owner 词库自动生成，用于共享读取。
  - REST API：`/api/register`、`/api/login`、`/api/word_books`、`/api/words`、`/api/words/shared`、`/api/quiz/*` 等。
  - 默认端口 5050，可通过 `PORT` 覆盖；CORS 显式允许 `chrome-extension://*` 与 `http://localhost:*`，方便本地开发和插件调用；认证用 JWT（`/api/login` 颁发 token，前端存于 `chrome.storage.local`），所有需要写入的接口必须在请求头携带 `Authorization: Bearer <token>`，否则返回 401/403。

## 文件结构
```
search/
├── README.md                 # 本说明
├── server/                   # Flask 后端
│   ├── app.py                # API 主程序
│   ├── requirements.txt
│   └── seed_user.py          # 创建/更新账号脚本
└── demo/                     # Chrome 插件源码
    ├── manifest.json         # MV3
    ├── background.js         # 后台逻辑+IndexedDB+API
    ├── apiClient.js          # HTTP 客户端 + 云同步队列
    ├── content.js            # 页面脚本
    ├── popup.html/js         # 弹窗 UI（登录/同步/学习中心）
    ├── options.html/js       # 数据中心
    ├── my_vocabulary.json    # 示例词库
    └── images/icon48.png
```

## 运行与调试步骤
1) **后端**
```bash
cd server
./setup_env.sh                   # macOS/Linux 推荐脚本，自动创建 .venv 并安装依赖
source .venv/bin/activate
python seed_user.py demo demo123 # 初始化测试账号
PORT=5050 python app.py          # 默认 5050 端口，避开 AirPlay
```
**或直接使用虚拟环境中的 Python（推荐）**
```bash
cd server
.venv/bin/python app.py          # 避免环境变量问题
```
**端口冲突解决方案**
如果5050端口被占用，可以使用其他端口：
```bash
cd server && PORT=5051 .venv/bin/python app.py  # 使用5051端口
```
- `app.py` 内置 `/api/health`、`/api/login`、`/api/words`、`/api/words/batch`、`/api/quiz/*` 等 REST 接口，JWT 鉴权，`PORT` 可覆盖（默认 5050）。
- `seed_user.py` 可重复执行（创建/更新指定用户密码），课堂可用 `demo/demo123`。
- 启动后访问 `http://localhost:5050/api/health` 确认在线，再在插件中配置 `API 地址: http://localhost:5050/api`。

2) **浏览器插件**
- Chrome → `chrome://extensions` → 开启开发者模式 → `Load unpacked` → 选择 `demo/`。
- 弹窗云端区填写 API 地址/账号/密码注册或登录；登录后可同步。
- 划词/总结操作完成后，可在弹窗查看“最近操作”“同步状态”。

3) **API 简易测试（curl）**
```bash
# 健康检查
curl http://localhost:5050/api/health | jq .
# 登录获取 token
curl -X POST http://localhost:5050/api/login \
     -H "Content-Type: application/json" \
     -d '{"username":"demo","password":"demo123"}' | jq .
# 查看词库列表（替换 <token>）
curl -H "Authorization: Bearer <token>" \
     http://localhost:5050/api/word_books | jq .
# 查看词库单词
curl -H "Authorization: Bearer <token>" \
     "http://localhost:5050/api/words?book_id=1" | jq .
# 添加单词
curl -X POST -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d '{
       "book_id": 1,
       "word": "example",
       "meaning": "示例",
       "examples": ["This is an example sentence."],
       "metadata": {
         "addedDate": "2025-11-21T12:00:00Z",
         "reviewCount": 0,
         "nextReviewDate": "2025-11-21T12:00:00Z",
         "easinessFactor": 2.5,
         "interval": 0
       }
     }' \
     http://localhost:5050/api/words | jq .
# 删除单词测试
curl -X DELETE "http://localhost:5050/api/words?book_id=1&word=example" \
     -H "Authorization: Bearer <token>"
```

4) **联调**
- 在扩展的 background service worker 控制台观察 `fetch`。
- 用 Postman 先调通 `/api/login`、`/api/words`，再切换插件到真实接口。

## 网络层约定
- 核心 REST 路由

| Method | Path | 功能 | 备注 |
| --- | --- | --- | --- |
| POST | `/api/register` | 注册 | - |
| POST | `/api/login` | 登录换取 JWT | 返回 `{ token, user }` |
| GET | `/api/word_books` | 列出词库 | 返回 `scope`、`is_shared`、`share_code` |
| POST | `/api/word_books` | 创建词库 | 默认库不可重命名 |
| PUT | `/api/word_books/:id` | 重命名词库 | 默认库禁用；避免重名 |
| DELETE | `/api/word_books/:id` | 删除词库 | 需空库 |
| GET | `/api/words` | 拉取本人词库 | `book_id`、`updated_after` |
| POST | `/api/words` | 新增/更新单词 | `book_id + word` 唯一 |
| POST | `/api/words/batch` | 批量上传 | body: `{ words: [] }` |
| GET | `/api/words/shared` | 拉取共享/指定词库 | 支持 `share_code` 或 `book_id`（非 owner 需 share_code） |
| GET | `/api/quiz/random` | 随机背诵题目 | `limit` & `book_id` |
| POST | `/api/quiz/progress` | 回传背诵反馈 | - |

- 响应格式
```json
{
  "status": "success",
  "data": { "...业务数据..." },
  "timestamp": "2025-11-18T12:00:00Z"
}
```
失败时返回 `status: "error"`, `code`, `message`，HTTP 状态码一致（401/422/500 等）。

- 安全 & 兼容性
  - CORS 允许 `chrome-extension://*` 与 `http://localhost:*`。
  - 鉴权：前端存储 JWT（`chrome.storage.local`），失效后清除。
  - 常见错误码：`AUTH_REQUIRED`、`TOKEN_EXPIRED`、`RATE_LIMITED`、`VALIDATION_FAILED`。

## 插件侧网络模块
- `apiClient.js`
  - 统一 `API_BASE`、JWT、超时、重试。
  - 暴露 `login/register/fetchWords/pushWord/pushBatchWords/fetchQuiz/fetchSharedWords/fetchWordBooks/...`。
  - 登录兼容 `{ token }` 或 `{ data: { token } }`。
- `CloudSync`
  - IndexedDB 写入后入队（含 `book_id`）；`chrome.alarms` 每 2 分钟 flush，失败 5 次丢弃。
  - `cloud_status` 返回队列长度、上次结果、API 基地、currentBook（从存储 bookMeta）。
- 消息协议（节选）
  - `cloud_login/cloud_logout/cloud_status/cloud_sync_now`
  - `cloud_list_books/cloud_create_book/cloud_rename_book/cloud_delete_book`
  - `cloud_pull_words`（支持 share_code/ book_id，未指定则用当前词库）
  - `cloud_fetch_shared`（显式共享拉取）
  - `batch_import_words` → 合并到本地（多策略）

## 云同步与词库规则
- 默认个人词库：登录时按“`<username>的词库`”检查/创建，不可重命名；其余自建词库可重命名并避免重名。
- share_code：owner 词库自动生成并在列表返回，可用于共享拉取；跨用户拉取需提供 share_code。
- 本地 IndexedDB：`vocabulary_v2`，主键 `[bookId, word]`，迁移自旧 `vocabulary`，缺失 bookId 时默认当前或 1。
- 复习与添加：全部针对当前选中字库；状态条显示当前词库。

## 云同步 UI 说明（弹窗）
- 顶部状态条：API 地址、登录态、队列长度、当前词库名称/ID。
- 云端区：注册/登录/退出/同步；查看词库列表（显示 scope、share_code、词数）；复制 share_code；管理（创建/删除，默认库不可改名）；“拉取当前词库”；“拉取共享/指定词库”可填 share_code 或 book_id。
- 学习中心：词库选择常显；快速添加单词写入当前词库；单词复习仅显示当前词库的到期词。
  - 数据中心（Options）：
    - 队列与使用记录折叠显示。
    - 本地词库按词库分卡片展示，可导入/导出/删除本地词条。
    - AI 配置：MyMemory 邮箱、DeepSeek Key 可保存/清空；未配置时总结/例句返回模拟文本。

## 后端初始化与账号
- 快速上手：见运行步骤。
- 观察数据库：`cd server/instance && sqlite3 words.db`，`.tables`、`SELECT * FROM users;`。
- 部署提示：更换 `JWT_SECRET_KEY`，生产建议 Postgres/MySQL。可用 Render/Heroku/Railway，前端切换 API 地址。

## 当前状态与已知问题
- ✅ 多词库 + share_code；默认库命名“<username>的词库”；默认库不可重命名。
+- ✅ 注册/登录入口（弹窗），共享拉取支持 share_code / book_id（share_code 走 /words/shared）。
- ✅ 本地/云端 bookId 贯通；复习/添加/拉取均针对当前选中字库。
- ✅ 云端在线编辑功能完善：支持删除最后一个单词时的UI状态同步
- ✅ 删除功能完整测试：后端API验证 + 前端UI状态同步
- ⚠️ 端口5050可能被占用，建议使用5051端口启动

## 使用手册
- 安装：Load unpacked 选择 `demo/`。
- 登录/注册：云端区填写 API/用户名/密码，支持注册；登录后同步。
- 选择词库：下拉选择，状态条同步显示；可刷新列表；默认选首个。
- 添加单词：学习中心 → “快速添加单词”；写入本地并入同步队列。
- 复习：学习中心 → “单词复习”；仅当前词库的到期词。
- 同步：点击“立即同步”推本地；“拉取当前词库”从云端合并到本地。
- 共享：查看词库列表复制 share_code；“拉取共享/指定词库”输入 share_code（跨用户）或 book_id（本账号）。
  - 数据中心：查看/导出/导入本地词库（按词库分卡片，展示更新时间）；查看队列与使用记录（折叠）；配置翻译/总结密钥。
  - 云端词库编辑（弹窗）：可加载当前词库词条，在线编辑释义/例句或删除后保存到云端（需登录且选中词库）。合并策略支持：
    - `server_wins`：云端优先，若云端缺少 SRS 字段则保留本地 SRS。
    - `local_wins`：本地优先，仅补齐本地为空的字段。
    - `timestamp_based`（默认）：按 `updated_at` 新者覆盖，旧者跳过；云端取 `updated_at`/metadata.updated_at，本地兜底 lastReviewDate/addedDate。
    - `merge_smart`：字段级合并，释义/例句优先非空，SRS 数值取较大，`updated_at` 取较新。
- 删除同步：本地删除会入队云端删除，联网 flush 时调用 `/api/words` DELETE；离线删除会在恢复后推送云端。

## 常见问题
- 拉取为空：确认当前登录账号、bookId 是否有数据；跨用户拉取必须传 share_code。
- DeepSeek 未配置：总结/例句返回模拟文本，不计费真实接口。
- 队列积压：登录后“立即同步”；失败>5 次自动丢弃并记录原因。
- 词库重命名：默认库禁用，其他库可重命名且避免同名。

## 技术改动摘要（近期）
- IndexedDB 升级 `vocabulary_v2`，主键 `[bookId, word]`，迁移旧数据。
- BookId 贯通：添加/复习/同步/导入均携带 bookId；当前词库未选则阻止操作。
- share_code 自动生成并展示；新增 `/api/words/shared` 允许 share_code 更安全的跨用户拉取。
- 注册入口：弹窗新增注册按钮，调用 `/api/register`。
- AI 配置可视化：Options 提供 MyMemory 邮箱、DeepSeek Key 保存/清空；后台调用改读取存储，无硬编码。
- UI 梳理：状态条合并关键状态；学习中心聚合加词+复习；队列/使用记录折叠。
- **删除功能修复**：修复owner词库删除最后一个单词时UI状态不同步问题，自动显示"云端无内容"状态
- **端口冲突解决方案**：支持使用5051等其他端口启动服务器
- **UI状态同步优化**：删除操作后自动检查并更新空状态显示

## 关键问题与工程化解决
- 队列阻塞与幂等删除：云端 DELETE 返回 404 会被视为已删除，队列项立即丢弃，避免单个坏任务卡住后续同步。
- 权限与归属：后端强校验词库归属（book_id 必须属于当前 JWT 用户）；共享仅读需 share_code，结构性操作仅 Owner 可做。
  - 旧数据时间戳：为缺失 `updated_at` 的旧记录回填时间（lastReviewDate/addedDate 或当前时间），使 `timestamp_based` 策略可用；其他策略仍可手动指定（server_wins/local_wins/merge_smart）。

## 数据模型与存储
- 云端表：`user`、`word_book`、`word`；唯一键 `(user_id, book_id, word)`；`share_code` 唯一。
- 本地：
  - IndexedDB `vocabulary_v2`（词库+SRS）；`usageRecords`。
  - `chrome.storage.local`: JWT、同步队列、上次同步结果、bookMeta（书名/share_code 缓存）、currentBookId、aiConfig（翻译/总结配置）。

## 验证与测试建议
- 注册新用户 → 登录 → 检查 `word_books` 中默认"<username>的词库"出现，share_code 存在。
- 在当前词库添加词 → "立即同步" → "拉取当前词库"应有数据；换账号 + share_code 拉取应能导入。
- **删除功能测试**：添加单词 → 删除最后一个单词 → 验证UI正确显示"云端无内容"状态
- 清空 AI 配置后总结应返回模拟文本；填入真实 DeepSeek Key 后应返回真实总结。
- 批量导入（Options）测试智能合并（默认策略 merge_smart）不会覆盖已有数据。

## 问题修复记录
### 2025-11-21: 删除功能修复
**问题描述**：用户作为owner删除词库中最后一个单词时，前端UI没有正确更新显示空状态。

**解决方案**：
1. **后端验证**：通过curl测试确认删除API工作正常
2. **前端修复**：在`popup.js`中添加删除后UI状态检查逻辑
3. **同步机制**：删除后自动拉取当前词库保持数据一致性

**测试步骤**：
```bash
# 1. 启动服务器（使用5051端口避免冲突）
cd server && PORT=5051 .venv/bin/python app.py

# 2. 添加测试单词
curl -X POST http://localhost:5051/api/words \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"book_id": 1, "word": "testword", "meaning": "测试单词"}'

# 3. 删除单词验证
curl -X DELETE "http://localhost:5051/api/words?book_id=1&word=testword" \
  -H "Authorization: Bearer <token>"

# 4. 验证删除结果
curl -H "Authorization: Bearer <token>" \
  "http://localhost:5051/api/words?book_id=1"
```

**修复效果**：
- ✅ 删除操作成功执行
- ✅ UI正确更新显示空状态  
- ✅ 数据一致性得到保证
