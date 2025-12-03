// apiClient.js - 统一管理云端 API 访问与同步队列

const ApiClient = (() => {
  const STORAGE_KEYS = {
    BASE: 'cloudApiBase',
    TOKEN: 'cloudAuthToken'
  };

  let baseUrl = 'http://localhost:5050/api';
  let authToken = null;
  let initPromise = null;

  function normalizeBase(url) {
    if (!url) return baseUrl;
    return url.endsWith('/') ? url.slice(0, -1) : url;
  }

  function buildUrl(path) {
    if (!path.startsWith('/')) path = `/${path}`;
    return `${baseUrl}${path}`;
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function loadFromStorage() {
    if (initPromise) return initPromise;
    initPromise = new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEYS.BASE, STORAGE_KEYS.TOKEN], (items) => {
        if (items[STORAGE_KEYS.BASE]) baseUrl = normalizeBase(items[STORAGE_KEYS.BASE]);
        if (items[STORAGE_KEYS.TOKEN]) authToken = items[STORAGE_KEYS.TOKEN];
        resolve();
      });
    });
    return initPromise;
  }

  async function persist(key, value) {
    return new Promise((resolve) => chrome.storage.local.set({ [key]: value }, resolve));
  }

  async function init() {
    await loadFromStorage();
  }

  async function setBaseUrl(url) {
    baseUrl = normalizeBase(url);
    await persist(STORAGE_KEYS.BASE, baseUrl);
  }

  function getBaseUrl() {
    return baseUrl;
  }

  async function setToken(token) {
    authToken = token;
    await persist(STORAGE_KEYS.TOKEN, token);
  }

  async function clearToken() {
    authToken = null;
    return new Promise((resolve) => chrome.storage.local.remove(STORAGE_KEYS.TOKEN, resolve));
  }

  function hasToken() {
    return Boolean(authToken);
  }

  async function request(path, options = {}) {
    await init();
    const {
      method = 'GET',
      body,
      headers = {},
      timeout = 10000,
      retry = 1,
      requireAuth = true
    } = options;

    if (requireAuth && !authToken) {
      throw new Error('AUTH_REQUIRED');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    const requestHeaders = {
      'Content-Type': 'application/json',
      ...headers
    };

    if (requireAuth && authToken) {
      requestHeaders['Authorization'] = `Bearer ${authToken}`;
    }

    const fetchOptions = {
      method,
      headers: requestHeaders,
      signal: controller.signal
    };

    if (body !== undefined) {
      fetchOptions.body = typeof body === 'string' ? body : JSON.stringify(body);
    }

    try {
      const response = await fetch(buildUrl(path), fetchOptions);
      clearTimeout(timer);

      let data = null;
      const contentType = response.headers.get('Content-Type') || '';
      if (contentType.includes('application/json')) {
        data = await response.json();
      } else {
        data = await response.text();
      }

      if (response.status === 401 && requireAuth) {
        await clearToken();
        throw new Error('UNAUTHORIZED');
      }

      if (!response.ok) {
        // 尝试从响应中获取详细错误信息
        let errorMsg = response.statusText || 'NETWORK_ERROR';
        if (data) {
          if (data.message) {
            errorMsg = data.message;
          } else if (data.code) {
            errorMsg = `${data.code}: ${data.message || response.statusText}`;
          }
        }
        const err = new Error(errorMsg);
        err.status = response.status;
        throw err;
      }

      if (data && data.status === 'error') {
        throw new Error(data.message || 'API_ERROR');
      }

      return data;
    } catch (error) {
      clearTimeout(timer);
      if (retry > 0 && (error.message === 'Failed to fetch' || error.name === 'AbortError')) {
        await delay(500 * (options.attempt || 1));
        return request(path, { ...options, retry: retry - 1, attempt: (options.attempt || 1) + 1 });
      }
      throw error;
    }
  }

  async function login({ username, password, base }) {
    if (base) await setBaseUrl(base);
    const response = await request('/login', {
      method: 'POST',
      body: { username, password },
      requireAuth: false
    });

    const token = response?.token || response?.data?.token;
    if (!token) {
      throw new Error('服务器未返回 token');
    }

    await setToken(token);
    return response;
  }

  async function register({ username, password, base }) {
    if (base) await setBaseUrl(base);
    return request('/register', {
      method: 'POST',
      body: { username, password },
      requireAuth: false
    });
  }

  async function fetchWords(params = {}) {
    // 过滤空值，避免生成无效查询字符串
    const cleanParams = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined && value !== '') {
        cleanParams[key] = value;
      }
    }
    const query = new URLSearchParams(cleanParams).toString();
    const path = query ? `/words?${query}` : '/words';
    return request(path, { method: 'GET' });
  }

  async function fetchSharedWords(params = {}) {
    const cleanParams = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== null && value !== undefined && value !== '') {
        cleanParams[key] = value;
      }
    }
    const query = new URLSearchParams(cleanParams).toString();
    const path = query ? `/words/shared?${query}` : '/words/shared';
    return request(path, { method: 'GET' });
  }

  async function pushWord(wordPayload) {
    return request('/words', {
      method: 'POST',
      body: wordPayload
    });
  }

  async function updateWord(wordPayload) {
    return request('/words', {
      method: 'PUT',
      body: wordPayload
    });
  }

  async function deleteWord(params = {}) {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/words?${query}` : '/words';
    return request(path, { method: 'DELETE' });
  }

  async function pushBatchWords(wordsPayload) {
    return request('/words/batch', {
      method: 'POST',
      body: { words: wordsPayload }
    });
  }

  async function fetchQuiz(params = {}) {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/quiz/random?${query}` : '/quiz/random';
    return request(path, { method: 'GET' });
  }

  async function fetchWordBooks() {
    return request('/word_books', { method: 'GET' });
  }

  async function createWordBook(name) {
    return request('/word_books', {
      method: 'POST',
      body: { name }
    });
  }

  async function updateWordBook(bookId, name) {
    return request(`/word_books/${bookId}`, {
      method: 'PUT',
      body: { name }
    });
  }

  async function deleteWordBook(bookId) {
    return request(`/word_books/${bookId}`, {
      method: 'DELETE'
    });
  }

  return {
    init,
    login,
    register,
    request,
    fetchWords,
    fetchSharedWords,
    pushWord,
    updateWord,
    deleteWord,
    pushBatchWords,
    fetchQuiz,
    fetchWordBooks,
    createWordBook,
    updateWordBook,
    deleteWordBook,
    setBaseUrl,
    getBaseUrl,
    setToken,
    clearToken,
    hasToken
  };
})();

const CloudSync = (() => {
  const STORAGE_KEYS = {
    QUEUE: 'cloudSyncQueue',
    LAST_SYNC: 'cloudSyncLastResult'
  };

  let queue = [];
  let initialized = false;
  let isSyncing = false;

  async function loadQueue() {
    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEYS.QUEUE], (items) => {
        queue = items[STORAGE_KEYS.QUEUE] || [];
        resolve(queue);
      });
    });
  }

  function persistQueue() {
    return new Promise((resolve) => chrome.storage.local.set({ [STORAGE_KEYS.QUEUE]: queue }, resolve));
  }

  function persistLastResult(result) {
    return new Promise((resolve) => chrome.storage.local.set({ [STORAGE_KEYS.LAST_SYNC]: result }, resolve));
  }

  async function init() {
    if (initialized) return;
    await ApiClient.init();
    await loadQueue();
    chrome.alarms.create('cloudSyncFlush', { periodInMinutes: 2 });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === 'cloudSyncFlush') {
        flushQueue().catch((err) => console.warn('Cloud sync flush failed', err));
      }
    });
    initialized = true;
  }

  function getQueueSnapshot() {
    return [...queue];
  }

  async function enqueueWord(entry) {
    await init();
    const resolvedUpdatedAt = entry.updated_at || entry.updatedAt || entry.lastReviewDate || entry.addedDate || new Date().toISOString();
    const payload = {
      id: crypto.randomUUID(),
      type: 'word_upsert',
      body: {
        book_id: entry.bookId || entry.book_id || null,
        word: entry.word,
        meaning: entry.definition || '',
        examples: entry.exampleSentence ? [entry.exampleSentence] : [],
        metadata: {
          addedDate: entry.addedDate,
          reviewCount: entry.reviewCount || 0,
          easinessFactor: entry.easinessFactor || 2.5,
          interval: entry.interval || 0,
          nextReviewDate: entry.nextReviewDate || null,
          lastReviewDate: entry.lastReviewDate || null,
          consecutiveCorrectAnswers: entry.consecutiveCorrectAnswers || 0,
          updated_at: resolvedUpdatedAt
        },
        updated_at: resolvedUpdatedAt
      },
      createdAt: Date.now(),
      attempts: 0
    };
    queue.push(payload);
    await persistQueue();

    // 触发一次即时同步，但不中断调用方
    flushQueue().catch((err) => console.warn('即时云同步失败，将稍后重试', err));
    return payload.id;
  }

  async function enqueueDeleteWord({ bookId, word }) {
    await init();
    const payload = {
      id: crypto.randomUUID(),
      type: 'word_delete',
      body: { book_id: bookId, word },
      createdAt: Date.now(),
      attempts: 0
    };
    queue.push(payload);
    await persistQueue();
    flushQueue().catch((err) => console.warn('删除云同步失败，将稍后重试', err));
    return payload.id;
  }

  async function flushQueue({ force = false } = {}) {
    await init();
    if (isSyncing && !force) return;
    if (!ApiClient.hasToken()) {
      await persistLastResult({ ok: false, reason: 'NO_TOKEN', timestamp: Date.now() });
      return;
    }

    isSyncing = true;
    try {
      const pending = [...queue];
      if (pending.length === 0) {
        await persistLastResult({ ok: true, message: '队列为空', timestamp: Date.now() });
        return;
      }

      const stats = { pushed: 0, deleted: 0, skipped: 0, errors: 0 };
      for (const item of pending) {
        try {
          if (item.type === 'word_upsert' && !item.body.book_id) {
            console.warn('云端同步丢弃：缺少 book_id', item);
            queue = queue.filter((q) => q.id !== item.id);
            await persistQueue();
            stats.skipped += 1;
            continue;
          }
          if (item.type === 'word_upsert') {
            await ApiClient.pushWord(item.body);
            stats.pushed += 1;
          } else if (item.type === 'word_delete') {
            await ApiClient.deleteWord(item.body);
            stats.deleted += 1;
          } else if (item.type === 'word_batch') {
            await ApiClient.pushBatchWords(item.body.words);
            stats.pushed += 1;
          } else {
            console.warn('未知的同步类型，跳过', item.type);
            stats.skipped += 1;
            queue = queue.filter((q) => q.id !== item.id);
            await persistQueue();
            continue;
          }
          queue = queue.filter((q) => q.id !== item.id);
          await persistQueue();
        } catch (error) {
          // 对于删除 404 视为幂等成功，直接丢弃队列项
          if (item.type === 'word_delete' && error && error.status === 404) {
            console.warn('云端删除返回404，视为已不存在，丢弃该任务', item.body);
            queue = queue.filter((q) => q.id !== item.id);
            await persistQueue();
            stats.deleted += 1;
            continue;
          }
          item.attempts += 1;
          const idx = queue.findIndex((q) => q.id === item.id);
          if (idx >= 0) queue[idx].attempts = item.attempts;
          stats.errors += 1;
          if (item.attempts > 5) {
            console.error('同步失败次数过多，丢弃队列项', item);
            queue = queue.filter((q) => q.id !== item.id);
            await persistQueue();
          } else {
            await persistLastResult({ ok: false, reason: error.message, timestamp: Date.now() });
          }
          // 不再中断整个循环，继续处理后续队列
          continue;
        }
      }
      
      // 同步完成后自动拉取当前词库以保持数据一致性
      try {
        const currentBookId = await new Promise((resolve) => {
          chrome.storage.local.get(['currentBookId'], (data) => {
            resolve(data.currentBookId || 1);
          });
        });
        if (currentBookId) {
          const response = await ApiClient.fetchWords({ book_id: currentBookId });
          const cloudWords = response?.data || [];
          if (cloudWords.length >= 0) {
            // 这里需要调用合并函数，但由于在apiClient.js中无法直接访问background.js的函数
            // 我们发送消息给background.js来处理合并
            chrome.runtime.sendMessage({
              type: "cloud_merge_words",
              words: cloudWords,
              strategy: "timestamp_based",
              deleteMissing: true,
              targetBookId: currentBookId
            }).catch(err => console.warn("Auto-pull after sync failed:", err));
          }
        }
      } catch (pullError) {
        console.warn("Auto-pull after sync failed, but sync operation succeeded:", pullError);
      }
      
      await persistLastResult({ ok: stats.errors === 0, count: pending.length, stats, timestamp: Date.now() });
    } finally {
      isSyncing = false;
    }
  }

  async function clearQueue() {
    queue = [];
    await persistQueue();
  }

  async function getStatus() {
    await init();
    return new Promise((resolve) => {
      chrome.storage.local.get(['currentBookId', 'bookMeta', STORAGE_KEYS.LAST_SYNC], (items) => {
        const bookId = items.currentBookId;
        const bookMeta = items.bookMeta || [];
        const bookName = bookMeta.find(b => String(b.id) === String(bookId))?.name;
        resolve({
          queueLength: queue.length,
          lastResult: items[STORAGE_KEYS.LAST_SYNC] || null,
          baseUrl: ApiClient.getBaseUrl(),
          hasToken: ApiClient.hasToken(),
          currentBookId: bookId || null,
          currentBookName: bookName || (bookId ? `词库 #${bookId}` : null)
        });
      });
    });
  }

  return {
    init,
    enqueueWord,
    enqueueDeleteWord,
    flushQueue,
    clearQueue,
    getStatus,
    getQueueSnapshot
  };
})();

// 初始化（service worker 启动后立即加载）
ApiClient.init().catch((err) => console.error('ApiClient init failed', err));
CloudSync.init().catch((err) => console.error('CloudSync init failed', err));
