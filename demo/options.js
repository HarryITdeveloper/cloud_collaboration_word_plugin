document.addEventListener('DOMContentLoaded', () => {
  const DB_NAME = 'webAssistantDB';
  const DB_VERSION = 2; // 应与 background.js 中的版本一致
  const STORE_USAGE_RECORDS = 'usageRecords';
  const STORE_VOCABULARY = 'vocabulary_v2';
  const LEGACY_STORE_VOCABULARY = 'vocabulary';
  const DEFAULT_BOOK_ID = 1;
  const BOOK_META_KEY = 'bookMeta';

  const normalizeBookId = (raw) => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BOOK_ID;
  };

  function loadBookMeta() {
    return new Promise((resolve) => {
      chrome.storage.local.get([BOOK_META_KEY], (data) => {
        resolve(data[BOOK_META_KEY] || []);
      });
    });
  }

  let db;

  const exportMarkdownBtn = document.getElementById('exportMarkdownBtn');
  const optCloudBaseInput = document.getElementById('optCloudBase');
  const optCloudUsernameInput = document.getElementById('optCloudUsername');
  const optCloudPasswordInput = document.getElementById('optCloudPassword');
  const optCloudLoginBtn = document.getElementById('optCloudLogin');
  const optCloudLogoutBtn = document.getElementById('optCloudLogout');
  const optCloudSyncBtn = document.getElementById('optCloudSync');
  const optCloudClearQueueBtn = document.getElementById('optCloudClearQueue');
  const optCloudStatus = document.getElementById('optCloudStatus');
  const optCloudQueuePre = document.getElementById('optCloudQueue');
  const toggleQueueBtn = document.getElementById('toggleQueueBtn');
  const toggleUsageBtn = document.getElementById('toggleUsageBtn');
  const usageRecordsPanel = document.getElementById('usageRecordsPanel');
  const optTranslationEmail = document.getElementById('optTranslationEmail');
  const optDeepseekKey = document.getElementById('optDeepseekKey');
  const optSaveAiConfig = document.getElementById('optSaveAiConfig');
  const optClearAiConfig = document.getElementById('optClearAiConfig');
  const aiConfigStatus = document.getElementById('aiConfigStatus');
  const AI_CONFIG_KEY = 'aiConfig';

  async function getVocabularyData() {
    if (!db) await openDB(); //确保数据库已打开
    const transaction = db.transaction([STORE_VOCABULARY], 'readonly');
    const store = transaction.objectStore(STORE_VOCABULARY);
    return new Promise((resolve, reject) => {
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []); // 如果结果是 undefined，返回空数组
      request.onerror = () => reject(request.error);
    });
  }

  async function exportVocabularyToMarkdown() {
    try {
      const words = await getVocabularyData();
      if (!words || words.length === 0) {
        alert('Vocabulary is empty, nothing to export.');
        return;
      }

      let markdownContent = "# My Vocabulary\n\n";
      markdownContent += "| Word | Added | Reviews | Definition | Example |\n";
      markdownContent += "|---|---|---|---|---|\n";

      words.sort((a,b) => new Date(b.addedDate) - new Date(a.addedDate)); 

      words.forEach(word => {
        const wordValue = word.word || '';
        const addedDate = word.addedDate ? new Date(word.addedDate).toLocaleDateString() : '-';
        const reviewCount = word.reviewCount !== undefined ? word.reviewCount : 0; 
        const definition = word.definition || '-';
        const exampleSentence = word.exampleSentence || '-';
        
        const escapeMarkdown = (text) => {
            if (typeof text !== 'string' && typeof text !== 'number') { 
                return '-'; 
            }
            return text.toString().replace(/\|/g, '\\\\|').replace(/\n/g, '<br>');
        };

        markdownContent += `| ${escapeMarkdown(wordValue)} | ${addedDate} | ${reviewCount} | ${escapeMarkdown(definition)} | ${escapeMarkdown(exampleSentence)} |\n`;
      });

      const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my_vocabulary.md';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

    } catch (error) {
      console.error("Failed to export Markdown:", error);
      alert("Failed to export Markdown, see console for details.");
    }
  }

  if (exportMarkdownBtn) {
    exportMarkdownBtn.addEventListener('click', exportVocabularyToMarkdown);
  }

  if (toggleQueueBtn && optCloudQueuePre) {
    toggleQueueBtn.addEventListener('click', () => {
      const isHidden = optCloudQueuePre.style.display === 'none' || !optCloudQueuePre.style.display;
      optCloudQueuePre.style.display = isHidden ? 'block' : 'none';
    });
  }

  if (toggleUsageBtn && usageRecordsPanel) {
    toggleUsageBtn.addEventListener('click', () => {
      const isHidden = usageRecordsPanel.style.display === 'none' || !usageRecordsPanel.style.display;
      usageRecordsPanel.style.display = isHidden ? 'block' : 'none';
      if (isHidden) loadUsageRecords();
    });
  }

  async function loadAiConfig() {
    return new Promise((resolve) => {
      chrome.storage.local.get([AI_CONFIG_KEY], (data) => {
        const cfg = data[AI_CONFIG_KEY] || {};
        if (optTranslationEmail) optTranslationEmail.value = cfg.translationEmail || '';
        if (optDeepseekKey) optDeepseekKey.value = cfg.deepseekKey || '';
        setAiConfigStatus('Configuration loaded', 'info');
        resolve(cfg);
      });
    });
  }

  function saveAiConfig() {
    const cfg = {
      translationEmail: optTranslationEmail ? optTranslationEmail.value.trim() : '',
      deepseekKey: optDeepseekKey ? optDeepseekKey.value.trim() : ''
    };
    chrome.storage.local.set({ [AI_CONFIG_KEY]: cfg }, () => {
      setAiConfigStatus('Configuration saved', 'success');
    });
  }

  function clearAiConfig() {
    chrome.storage.local.remove([AI_CONFIG_KEY], () => {
      if (optTranslationEmail) optTranslationEmail.value = '';
      if (optDeepseekKey) optDeepseekKey.value = '';
      setAiConfigStatus('Configuration cleared', 'info');
    });
  }

  if (optSaveAiConfig) {
    optSaveAiConfig.addEventListener('click', saveAiConfig);
  }
  if (optClearAiConfig) {
    optClearAiConfig.addEventListener('click', clearAiConfig);
  }

  function setCloudStatus(message, type = 'info') {
    if (!optCloudStatus) return;
    optCloudStatus.textContent = message;
    optCloudStatus.style.backgroundColor = type === 'success' ? '#d4edda' : (type === 'error' ? '#f8d7da' : '#e9ecef');
    optCloudStatus.style.color = type === 'success' ? '#155724' : (type === 'error' ? '#721c24' : '#212529');
  }

  function setAiConfigStatus(message, type = 'info') {
    if (!aiConfigStatus) return;
    aiConfigStatus.textContent = message;
    aiConfigStatus.style.backgroundColor = type === 'success' ? '#d4edda' : (type === 'error' ? '#f8d7da' : '#e9ecef');
    aiConfigStatus.style.color = type === 'success' ? '#155724' : (type === 'error' ? '#721c24' : '#212529');
  }

  function renderCloudStatus(data) {
    if (!data) {
      setCloudStatus('No cloud status available.', 'error');
      return;
    }
    if (optCloudBaseInput && data.baseUrl) {
      optCloudBaseInput.value = data.baseUrl;
    }
    const parts = [
      `Status: ${data.hasToken ? 'Logged in' : 'Logged out'}`,
      `Queue: ${data.queueLength ?? 0}`,
      `API: ${data.baseUrl || 'Not set'}`
    ];
    if (data.lastResult) {
      parts.push(`Last sync: ${data.lastResult.ok ? 'success' : 'fail'} (${data.lastResult.reason || data.lastResult.count || ''}) @ ${data.lastResult.timestamp ? new Date(data.lastResult.timestamp).toLocaleString() : 'unknown time'}`);
    }
    setCloudStatus(parts.join(' | '), data.hasToken ? 'success' : 'info');
  }

  function refreshCloudStatusPanel() {
    chrome.runtime.sendMessage({ type: 'cloud_status' }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatus(`Failed to fetch status: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.status === 'success') {
        renderCloudStatus(response.data);
      } else {
        setCloudStatus(response && response.message ? response.message : 'Failed to fetch status', 'error');
      }
    });
    chrome.runtime.sendMessage({ type: 'cloud_queue' }, (response) => {
      if (optCloudQueuePre) {
        if (chrome.runtime.lastError) {
          optCloudQueuePre.textContent = `Failed to fetch queue: ${chrome.runtime.lastError.message}`;
          return;
        }
        if (response && response.status === 'success') {
          optCloudQueuePre.textContent = JSON.stringify(response.data || [], null, 2);
        } else {
          optCloudQueuePre.textContent = response && response.message ? response.message : 'Unable to load queue.';
        }
      }
    });
  }

  function loginToCloud(baseUrl, username, password) {
    setCloudStatus('Signing in...', 'info');
    chrome.runtime.sendMessage({
      type: 'cloud_login',
      baseUrl,
      credentials: { username, password }
    }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatus(`Login failed: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.status === 'success') {
        setCloudStatus('Login successful.', 'success');
        if (optCloudPasswordInput) optCloudPasswordInput.value = '';
        renderCloudStatus(response.data);
      } else {
        setCloudStatus(response && response.message ? response.message : 'Login failed.', 'error');
      }
      refreshCloudStatusPanel();
    });
  }

  function logoutFromCloud() {
    setCloudStatus('Signing out...', 'info');
    chrome.runtime.sendMessage({ type: 'cloud_logout' }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatus(`Logout failed: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.status === 'success') {
        setCloudStatus('Signed out.', 'info');
        renderCloudStatus(response.data);
      } else {
        setCloudStatus(response && response.message ? response.message : 'Logout failed.', 'error');
      }
      refreshCloudStatusPanel();
    });
  }

  function syncNow() {
    setCloudStatus('Syncing...', 'info');
    chrome.runtime.sendMessage({ type: 'cloud_sync_now' }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatus(`Sync failed: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.status === 'success') {
        setCloudStatus('Sync completed.', 'success');
        renderCloudStatus(response.data);
      } else {
        setCloudStatus(response && response.message ? response.message : 'Sync failed.', 'error');
      }
      refreshCloudStatusPanel();
    });
  }

  function clearQueue() {
    setCloudStatus('Clearing queue...', 'info');
    chrome.runtime.sendMessage({ type: 'cloud_clear_queue' }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatus(`Clear failed: ${chrome.runtime.lastError.message}`, 'error');
        return;
      }
      if (response && response.status === 'success') {
        setCloudStatus('Queue cleared.', 'success');
        renderCloudStatus(response.data);
      } else {
        setCloudStatus(response && response.message ? response.message : 'Clear failed.', 'error');
      }
      refreshCloudStatusPanel();
    });
  }

  if (optCloudLoginBtn) {
    optCloudLoginBtn.addEventListener('click', () => {
      const baseUrl = optCloudBaseInput ? optCloudBaseInput.value.trim() : '';
      const username = optCloudUsernameInput ? optCloudUsernameInput.value.trim() : '';
      const password = optCloudPasswordInput ? optCloudPasswordInput.value : '';
      if (!baseUrl || !username || !password) {
        setCloudStatus('Please fill API base, username, and password.', 'error');
        return;
      }
      loginToCloud(baseUrl, username, password);
    });
  }

  if (optCloudLogoutBtn) {
    optCloudLogoutBtn.addEventListener('click', logoutFromCloud);
  }

  if (optCloudSyncBtn) {
    optCloudSyncBtn.addEventListener('click', syncNow);
  }

  if (optCloudClearQueueBtn) {
    optCloudClearQueueBtn.addEventListener('click', clearQueue);
  }

  chrome.storage.local.get(['cloudApiBase'], (data) => {
    if (optCloudBaseInput && data && data.cloudApiBase) {
      optCloudBaseInput.value = data.cloudApiBase;
    }
  });
  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = (event) => reject("数据库错误: " + event.target.errorCode);
      request.onsuccess = (event) => {
        db = event.target.result;
        resolve(db);
      };
      // onupgradeneeded 通常在 background.js 中处理，这里假设数据库和表已创建
      request.onupgradeneeded = (event) => {
        // 为了健壮性，这里兜底创建所需的对象仓库（与 background.js 保持一致）
        const tempDb = event.target.result;
        const oldVersion = event.oldVersion || 0;
        if (!tempDb.objectStoreNames.contains(STORE_USAGE_RECORDS)) {
          tempDb.createObjectStore(STORE_USAGE_RECORDS, { keyPath: 'id', autoIncrement: true });
        }
        let vocabStore = tempDb.objectStoreNames.contains(STORE_VOCABULARY)
          ? event.target.transaction.objectStore(STORE_VOCABULARY)
          : tempDb.createObjectStore(STORE_VOCABULARY, { keyPath: ['bookId', 'word'] });
        if (!vocabStore.indexNames.contains('bookId')) {
          vocabStore.createIndex('bookId', 'bookId', { unique: false });
        }
        if (oldVersion < 2 && tempDb.objectStoreNames.contains(LEGACY_STORE_VOCABULARY)) {
          const legacyStore = event.target.transaction.objectStore(LEGACY_STORE_VOCABULARY);
          const getAllReq = legacyStore.getAll();
          getAllReq.onsuccess = () => {
            const legacyWords = getAllReq.result || [];
            legacyWords.forEach((item) => {
              const migrated = { ...item, bookId: normalizeBookId(item.bookId || item.book_id) };
              try { vocabStore.put(migrated); } catch (e) { console.warn('迁移旧词库fail', migrated.word, e); }
            });
            tempDb.deleteObjectStore(LEGACY_STORE_VOCABULARY);
          };
        }
      };
    });
  }

  async function loadUsageRecords() {
    if (!db) await openDB();
    const transaction = db.transaction([STORE_USAGE_RECORDS], 'readonly');
    const store = transaction.objectStore(STORE_USAGE_RECORDS);
    const records = await store.getAll(); // 使用 getAll() 的 Promise 版本

    const tbody = document.querySelector('#usageRecordsTable tbody');
    const noRecordsP = document.getElementById('noUsageRecords');
    tbody.innerHTML = ''; // 清空现有行

    if (records && records.length > 0) {
      noRecordsP.style.display = 'none';
      records.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)); // 按时间倒序
      records.forEach(record => {
        const row = tbody.insertRow();
        row.insertCell().textContent = new Date(record.timestamp).toLocaleString();
        row.insertCell().textContent = record.action;
        row.insertCell().textContent = record.textSnippet ? record.textSnippet.substring(0, 100) : ''; // 防止 textSnippet 为空
      });
    } else {
      noRecordsP.style.display = 'block';
    }
  }

  async function loadVocabulary() {
    if (!db) await openDB();
    const transaction = db.transaction([STORE_VOCABULARY], 'readonly');
    const store = transaction.objectStore(STORE_VOCABULARY);
    const words = await store.getAll(); // 使用 getAll() 的 Promise 版本
    // 回填缺失的 updated_at
    const needUpdate = [];
    words.forEach(w => {
      if (!w.updated_at) {
        w.updated_at = w.addedDate || new Date().toISOString();
        needUpdate.push(w);
      }
    });
    if (needUpdate.length > 0) {
      const tx = db.transaction([STORE_VOCABULARY], 'readwrite');
      const st = tx.objectStore(STORE_VOCABULARY);
      needUpdate.forEach(w => st.put(w));
    }
    const bookMeta = await loadBookMeta();
    const bookNameMap = {};
    bookMeta.forEach(b => { bookNameMap[b.id] = b.name; });

    const cardsContainer = document.getElementById('bookCardsContainer');
    const noVocabularyP = document.getElementById('noVocabulary');
    if (cardsContainer) cardsContainer.innerHTML = ''; // 清空

    if (words && words.length > 0) {
      noVocabularyP.style.display = 'none';
      // 按 bookId 分组
      const grouped = words.reduce((acc, w) => {
        const key = w.bookId || 1;
        acc[key] = acc[key] || [];
        acc[key].push(w);
        return acc;
      }, {});

      Object.entries(grouped).forEach(([bookId, list]) => {
        const card = document.createElement('div');
        card.style.border = '1px solid #dfe4ea';
        card.style.borderRadius = '8px';
        card.style.padding = '12px';
        card.style.background = '#ffffff';
        card.style.boxShadow = '0 2px 6px rgba(0,0,0,0.05)';

        const header = document.createElement('div');
        header.style.display = 'flex';
        header.style.justifyContent = 'space-between';
        header.style.alignItems = 'center';
        const title = document.createElement('div');
    const name = bookNameMap[Number(bookId)] || `Book #${bookId}`;
    title.innerHTML = `<strong>${name}</strong> <span style="color:#666;">(${list.length} items)</span>`;
        const toggleBtn = document.createElement('button');
        toggleBtn.textContent = 'Show / Hide';
        toggleBtn.style.padding = '4px 8px';
        toggleBtn.style.fontSize = '12px';
        toggleBtn.style.border = 'none';
        toggleBtn.style.borderRadius = '4px';
        toggleBtn.style.background = '#17a2b8';
        toggleBtn.style.color = 'white';

        header.appendChild(title);
        header.appendChild(toggleBtn);
        card.appendChild(header);

        const listEl = document.createElement('div');
        listEl.style.marginTop = '8px';
        listEl.style.display = 'none';

        list.sort((a,b) => new Date(b.addedDate) - new Date(a.addedDate));
        list.forEach(word => {
          const item = document.createElement('div');
          item.style.borderTop = '1px solid #f1f3f5';
          item.style.padding = '8px 0';
          item.innerHTML = `
            <div style="font-weight:600;">${word.word}</div>
            <div style="font-size:13px;color:#555;">${word.definition || 'N/A'}</div>
            <div style="font-size:12px;color:#777;">${word.exampleSentence || ''}</div>
            <div style="font-size:12px;color:#999;">Added: ${word.addedDate ? new Date(word.addedDate).toLocaleDateString() : '-'} | Reviews: ${word.reviewCount || 0}</div>
            <div style="font-size:12px;color:#999;">Updated: ${word.updated_at ? new Date(word.updated_at).toLocaleString() : (word.addedDate ? new Date(word.addedDate).toLocaleString() : '-')}</div>
          `;
          const delBtn = document.createElement('button');
          delBtn.textContent = 'Delete';
          delBtn.style.padding = '3px 6px';
          delBtn.style.fontSize = '12px';
          delBtn.style.background = '#dc3545';
          delBtn.style.color = 'white';
          delBtn.style.border = 'none';
          delBtn.style.borderRadius = '4px';
          delBtn.style.marginTop = '4px';
          delBtn.addEventListener('click', () => deleteWord(word.word, word.bookId));
          item.appendChild(delBtn);
          listEl.appendChild(item);
        });

        toggleBtn.addEventListener('click', () => {
          listEl.style.display = listEl.style.display === 'none' ? 'block' : 'none';
        });

        card.appendChild(listEl);
        if (cardsContainer) cardsContainer.appendChild(card);
      });
    } else {
      noVocabularyP.style.display = 'block';
    }
  }

  // Delete word helper
  async function deleteWord(word, bookId) {
    if (!confirm(`Delete word "${word}"? This cannot be undone.`)) {
      return;
    }

    try {
      // 通过 background.js 删除单词
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ 
          type: 'delete_word', 
          word: word,
          bookId: bookId
        }, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ status: 'error', message: chrome.runtime.lastError.message });
          } else {
            resolve(response);
          }
        });
      });

      if (response && response.status === 'success') {
        // Reload words
        await loadVocabulary();
        // Success message
        showTempMessage(`Word "${word}" deleted`, 'success');
      } else {
        throw new Error(response?.message || 'Delete failed');
      }
    } catch (error) {
      console.error('Failed to delete word:', error);
      showTempMessage(`Delete failed: ${error.message}`, 'error');
    }
  }

  // 显示临时消息函数
  function showTempMessage(message, type = 'info') {
    const messageDiv = document.createElement('div');
    messageDiv.textContent = message;
    messageDiv.style.position = 'fixed';
    messageDiv.style.top = '20px';
    messageDiv.style.right = '20px';
    messageDiv.style.padding = '12px 16px';
    messageDiv.style.borderRadius = '6px';
    messageDiv.style.zIndex = '1000';
    messageDiv.style.fontSize = '14px';
    messageDiv.style.fontWeight = '500';
    
    if (type === 'success') {
      messageDiv.style.backgroundColor = '#d4edda';
      messageDiv.style.color = '#155724';
      messageDiv.style.border = '1px solid #c3e6cb';
    } else if (type === 'error') {
      messageDiv.style.backgroundColor = '#f8d7da';
      messageDiv.style.color = '#721c24';
      messageDiv.style.border = '1px solid #f5c6cb';
    } else {
      messageDiv.style.backgroundColor = '#e9ecef';
      messageDiv.style.color = '#212529';
      messageDiv.style.border = '1px solid #dee2e6';
    }
    
    document.body.appendChild(messageDiv);
    
    // 3秒后自动移除
    setTimeout(() => {
      if (messageDiv.parentNode) {
        messageDiv.parentNode.removeChild(messageDiv);
      }
    }, 3000);
  }

  // Init: open DB and load data
  openDB().then(() => {
    loadUsageRecords();
    loadVocabulary();
    loadAiConfig();
    refreshCloudStatusPanel();
  }).catch(error => {
    console.error("Failed to open database:", error);
    document.getElementById('noUsageRecords').textContent = 'Unable to load usage records (DB error).';
    document.getElementById('noUsageRecords').style.display = 'block';
    document.getElementById('noVocabulary').textContent = 'Unable to load vocabulary (DB error).';
    document.getElementById('noVocabulary').style.display = 'block';
  });

  // 针对 getAll() 的 Promise 封装 (如果浏览器原生不支持 Promise-based getAll)
  // 大多数现代浏览器已经支持了，但为了兼容性可以保留
  // 为 objectStore 添加一个 getAll 的 Promise 包装，如果它不存在
  if (IDBObjectStore.prototype.getAll === undefined || IDBRequest.prototype.then === undefined) {
    IDBObjectStore.prototype.getAll = IDBObjectStore.prototype.getAll || function() {
      const store = this;
      return new Promise(function(resolve, reject) {
        const req = store.openCursor(); // 或者直接用 getAll() 如果支持，但这里我们假设它不存在或者要封装的是游标
        const results = [];
        req.onsuccess = function(event) {
          const cursor = event.target.result;
          if (cursor) {
            results.push(cursor.value);
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        req.onerror = function(event) {
          reject(event.target.error);
        };
      });
    };
    // 也为 IDBRequest 添加 then, catch, finally 以便像 Promise 一样使用
    // 这个只是一个非常简化的 Promise-like 行为添加，实际中可能需要更完整的 polyfill
    IDBRequest.prototype.then = IDBRequest.prototype.then || function(onSuccess, onError) {
        return new Promise((resolve, reject) => {
            this.onsuccess = event => resolve(onSuccess ? onSuccess(event.target.result) : event.target.result);
            this.onerror = event => reject(onError ? onError(event.target.error) : event.target.error);
        });
    };
  }

});
