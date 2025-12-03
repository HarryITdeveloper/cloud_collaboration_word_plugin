# 智能网页助手系统架构文档

## 系统概述

这是一个基于 Chrome 扩展的单词学习系统，采用"离线优先"架构，支持云端同步、共享词库和智能复习功能。

## 技术栈总览

### 前端技术栈 (Chrome 插件)
- **Chrome Extension Manifest V3** - 现代浏览器插件标准
- **Service Worker** - 后台逻辑处理
- **IndexedDB** - 本地结构化数据存储
- **JavaScript ES6+** - 现代JavaScript特性
- **Chrome Storage API** - 配置和队列存储

### 后端技术栈 (Flask 服务器)
- **Flask** - Python Web框架
- **SQLAlchemy** - ORM数据库操作
- **SQLite** - 轻量级数据库
- **Flask-JWT-Extended** - JWT认证管理
- **Flask-CORS** - 跨域请求处理
- **bcrypt** - 密码加密

### 第三方服务集成
- **MyMemory Translation API** - 文本翻译服务
- **DeepSeek API** - AI总结和例句生成

## 系统架构详解

### 1. Chrome 插件端架构

#### 核心文件结构
```
demo/
├── manifest.json          # 插件配置文件
├── background.js          # Service Worker 后台逻辑
├── apiClient.js           # 云端API客户端和同步队列
├── content.js             # 内容脚本（悬浮菜单）
├── popup.html/popup.js    # 弹出窗口界面
├── options.html/options.js # 选项页面
└── images/                # 图标资源
```

#### 数据流架构

**本地存储层**:
- **IndexedDB** (`webAssistantDB`)
  - `vocabulary_v2` - 单词数据存储（复合主键：[bookId, word]）
  - `usageRecords` - 使用记录存储
- **Chrome Storage API**
  - 同步队列 (`cloudSyncQueue`)
  - 认证令牌 (`cloudAuthToken`)
  - 配置信息 (`aiConfig`, `currentBookId`)

**同步机制**:
```javascript
// 1. 单词添加流程
addVocabularyWord() → IndexedDB → CloudSync.enqueueWord() → chrome.storage.local

// 2. 同步队列处理  
CloudSync.flushQueue() → ApiClient.pushWord() → 云端服务器

// 3. 数据合并策略
mergeCloudWordsToLocal() → 支持多种冲突解决策略
```

#### 关键功能模块

**1. 单词管理模块** (`background.js`)
- `addVocabularyWord()` - 添加单词（自动翻译+例句生成）
- `getWordsForReview()` - 获取待复习单词
- `updateWordReviewStatus()` - 更新复习状态（SM2算法）
- `deleteWordFromDB()` - 删除单词

**2. 同步队列模块** (`apiClient.js`)
- `CloudSync.enqueueWord()` - 入队单词操作
- `CloudSync.flushQueue()` - 批量同步到云端
- 自动重试和错误处理机制

**3. 复习系统模块**
- **SM2间隔重复算法**实现
- 复习反馈：hard/medium/easy
- 自动计算下次复习时间

### 2. Flask 后端架构

#### 核心文件结构
```
server/
├── app.py                 # Flask 应用主文件
├── requirements.txt       # Python依赖
├── seed_user.py          # 用户初始化脚本
├── setup_env.sh          # 环境设置脚本
└── instance/words.db     # SQLite数据库
```

#### 数据库模型
```python
# 用户表
class User(db.Model):
    id, username, password_hash, created_at

# 词库表  
class WordBook(db.Model):
    id, name, owner_id, share_code, created_at

# 单词表
class Word(db.Model):
    id, user_id, book_id, word, meaning, examples, metadata_json, created_at, updated_at
```

#### API 端点设计

**认证相关**:
- `POST /api/register` - 用户注册
- `POST /api/login` - 用户登录（JWT令牌）

**词库管理**:
- `GET /api/word_books` - 获取词库列表
- `POST /api/word_books` - 创建新词库
- `PUT /api/word_books/<id>` - 更新词库
- `DELETE /api/word_books/<id>` - 删除词库

**单词操作**:
- `GET /api/words` - 获取用户单词
- `POST /api/words` - 添加/更新单词
- `PUT /api/words` - 更新单词内容
- `DELETE /api/words` - 删除单词
- `POST /api/words/batch` - 批量操作

**共享功能**:
- `GET /api/words/shared` - 获取共享词库

**学习功能**:
- `GET /api/quiz/random` - 随机测验
- `POST /api/quiz/progress` - 记录复习进度

### 3. 数据同步机制

#### 离线优先策略
1. **本地操作优先**：所有操作先在本地IndexedDB执行
2. **队列缓冲**：网络操作进入同步队列
3. **自动重试**：网络恢复后自动同步
4. **冲突解决**：支持多种合并策略

#### 同步队列设计
```javascript
// 队列项结构
{
  id: "uuid",
  type: "word_upsert" | "word_delete",
  body: { ...操作数据 },
  createdAt: timestamp,
  attempts: 0
}
```

#### 冲突解决策略
- `server_wins` - 服务器数据优先
- `local_wins` - 本地数据优先  
- `timestamp_based` - 时间戳优先
- `merge_smart` - 智能合并

### 4. 关键特性实现

#### 智能复习系统 (SM2算法)
```javascript
// 复习反馈处理
function updateWordReviewStatus(word, feedback, bookId) {
  // 1. 更新复习次数和时间戳
  // 2. 根据反馈质量计算easiness factor
  // 3. 调整复习间隔
  // 4. 计算下次复习时间
}
```

#### 悬浮菜单系统
- 文本选择时显示操作菜单
- 支持翻译、总结、复制、添加单词
- 模态框显示操作结果

#### 多词库支持
- 用户可创建多个词库
- 支持词库共享（share_code）
- 权限管理（owner/member）

### 5. 安全与认证

#### JWT认证流程
1. 用户登录获取JWT令牌
2. 后续请求携带Authorization头
3. 令牌过期自动刷新机制

#### CORS配置
```python
CORS(app, resources={
    r"/api/*": {"origins": ["http://localhost", "http://localhost:*", "chrome-extension://*"]}
})
```

### 6. 部署与开发

#### 开发环境设置
```bash
# 后端启动
cd server
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py

# 插件加载
Chrome → 扩展程序 → 加载已解压的扩展程序 → 选择demo目录
```

#### 数据库初始化
```bash
# 创建测试用户
python seed_user.py demo demo123
```

## 技术亮点

1. **离线优先架构** - 在网络不稳定时仍可正常使用
2. **智能同步机制** - 自动重试和冲突解决
3. **间隔重复算法** - 科学的记忆曲线复习
4. **模块化设计** - 清晰的代码组织和职责分离
5. **扩展性强** - 易于添加新功能和第三方服务

## 性能优化

1. **批量操作** - 支持单词批量导入和同步
2. **索引优化** - IndexedDB复合主键和索引
3. **请求合并** - 同步队列减少网络请求
4. **缓存策略** - 本地数据缓存减少云端依赖
