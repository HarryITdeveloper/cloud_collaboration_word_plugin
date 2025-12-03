document.addEventListener('DOMContentLoaded', () => {
  const openOptionsButton = document.getElementById('openOptionsPage');
  const cloudBaseInput = document.getElementById('cloudBaseInput');
  const cloudUsernameInput = document.getElementById('cloudUsernameInput');
  const cloudPasswordInput = document.getElementById('cloudPasswordInput');
  const cloudRegisterBtn = document.getElementById('cloudRegisterBtn');
  const cloudLoginBtn = document.getElementById('cloudLoginBtn');
  const cloudLogoutBtn = document.getElementById('cloudLogoutBtn');
  const cloudSyncBtn = document.getElementById('cloudSyncBtn');
  const cloudStatusSummary = document.getElementById('cloudStatusSummary');
  const cloudFetchBtn = document.getElementById('cloudFetchBtn');
  const cloudListBooksBtn = document.getElementById('cloudListBooksBtn');
  const cloudFetchSharedBtn = document.getElementById('cloudFetchSharedBtn');
  const cloudManageBooksBtn = document.getElementById('cloudManageBooksBtn');
  const cloudShareCodeInput = document.getElementById('cloudShareCodeInput');
  const cloudBooksList = document.getElementById('cloudBooksList');
  const cloudFetchStatus = document.getElementById('cloudFetchStatus');
  const cloudLoadWordsBtn = document.getElementById('cloudLoadWordsBtn');
  const cloudWordList = document.getElementById('cloudWordList');
  const cloudEditorStatus = document.getElementById('cloudEditorStatus');
  const lastOpSection = document.getElementById('lastOperationSection');
  const lastOpTypeEl = document.getElementById('lastOpType');
  const lastOpOriginalEl = document.getElementById('lastOpOriginal');
  const lastOpResultEl = document.getElementById('lastOpResultText');

  const quickActionTextarea = document.getElementById('quickActionTextarea');
  const quickTranslateBtn = document.getElementById('quickTranslateBtn');
  const quickSummarizeBtn = document.getElementById('quickSummarizeBtn');
  const popupStatusEl = document.getElementById('popupStatus');

  const addWordInput = document.getElementById('addWordInput');
  const addWordBtn = document.getElementById('addWordBtn');
  const addWordStatusEl = document.getElementById('addWordStatus');

  // 词库选择器元素
  const bookSelectorSection = document.getElementById('bookSelectorSection');
  const currentBookSelect = document.getElementById('currentBookSelect');
  const refreshBooksBtn = document.getElementById('refreshBooksBtn');
  const currentBookHint = document.getElementById('currentBookHint');
  const BOOK_META_KEY = 'bookMeta';
  const bookManagementSection = document.getElementById('bookManagementSection');
  const newBookNameInput = document.getElementById('newBookNameInput');
  const createBookBtn = document.getElementById('createBookBtn');
  const bookManagementList = document.getElementById('bookManagementList');
  const bookManagementStatus = document.getElementById('bookManagementStatus');

  const startReviewBtn = document.getElementById('startReviewBtn');
  const wordCardDiv = document.getElementById('wordCard');
  const reviewWordEl = document.getElementById('reviewWord');
  const showAnswerBtn = document.getElementById('showAnswerBtn');
  const reviewAnswerDiv = document.getElementById('reviewAnswer');
  const reviewDefinitionEl = document.getElementById('reviewDefinition');
  const reviewExampleEl = document.getElementById('reviewExample');
  const reviewAddedDateEl = document.getElementById('reviewAddedDate');
  const reviewCountEl = document.getElementById('reviewCount');
  const reviewFeedbackBtnsDiv = document.getElementById('reviewFeedbackBtns');
  const noWordsToReviewMsg = document.getElementById('noWordsToReview');
  const reviewBookHint = document.getElementById('reviewBookHint');

  // Data Management Elements
  const dataManagementSection = document.getElementById('dataManagementSection');
  const dataTextArea = document.getElementById('dataTextArea');
  const saveDataBtn = document.getElementById('saveDataBtn');
  const importFile = document.getElementById('importFile');
  const importDataBtn = document.getElementById('importDataBtn');
  const dataManagementStatus = document.getElementById('dataManagementStatus');
  const adminDbBtn = document.getElementById('adminDbBtn');
  const adminDbContainer = document.getElementById('adminDbContainer');

  let currentReviewWords = [];
  let currentWordIndex = -1;
  let currentWordData = null;
  let currentReviewMode = 'en_to_cn'; // 默认模式：英文->中文
  let cachedBooks = [];
  const statusApiBase = document.getElementById('statusApiBase');
  const statusLogin = document.getElementById('statusLogin');
  const statusQueue = document.getElementById('statusQueue');
  const statusCurrentBook = document.getElementById('statusCurrentBook');

  function persistBookMeta(books) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [BOOK_META_KEY]: books || [] }, resolve);
    });
  }

  function loadBookMeta() {
    return new Promise((resolve) => {
      chrome.storage.local.get([BOOK_META_KEY], (data) => {
        cachedBooks = data[BOOK_META_KEY] || [];
        renderBookHints();
        resolve(cachedBooks);
      });
    });
  }

  function getSelectedBookInfo() {
    const bookId = currentBookSelect ? currentBookSelect.value : '';
    if (!bookId) return null;
    const found = cachedBooks.find(b => String(b.id) === String(bookId));
    return found || { id: bookId, name: `词库 #${bookId}` };
  }

  function renderBookHints() {
    const info = getSelectedBookInfo();
    const isOwner = info ? info.is_owner : false;
    if (currentBookHint) {
      currentBookHint.textContent = info 
        ? `新增/同步将写入：${info.name} (ID: ${info.id})`
        : '尚未选择词库，无法添加或复习';
      currentBookHint.style.color = info ? '#155724' : '#a94442';
    }
    if (reviewBookHint) {
      reviewBookHint.textContent = info 
        ? `当前复习词库：${info.name} (ID: ${info.id})`
        : '请选择词库后再开始复习。';
      reviewBookHint.style.color = info ? '#155724' : '#a94442';
    }
    if (statusCurrentBook) {
      statusCurrentBook.textContent = info ? `当前词库: ${info.name} (ID: ${info.id})` : '当前词库: -';
    }
    if (cloudEditorStatus) {
      cloudEditorStatus.textContent = info 
        ? `编辑目标：${info.name} (ID: ${info.id})${isOwner ? '' : '（只读）'}`
        : '未选词库，无法加载云端词条';
      cloudEditorStatus.className = info ? (isOwner ? 'status-info' : 'status-error') : 'status-error';
    }
  }

  function setCloudStatusMessage(message, cssClass = 'status-info') {
    if (!cloudStatusSummary) return;
    cloudStatusSummary.textContent = message;
    cloudStatusSummary.className = cssClass;
  }

  function renderCloudStatus(statusData) {
    if (!cloudStatusSummary) return;
    if (!statusData) {
      setCloudStatusMessage('未获取到同步状态。');
      return;
    }

    const hasToken = statusData.hasToken ? '已登录' : '未登录';
    const queueLength = typeof statusData.queueLength === 'number' ? statusData.queueLength : 0;
    const baseUrl = statusData.baseUrl || '未配置';
    let lastSyncText = '暂无同步记录';

    if (statusData.lastResult) {
      const { ok, reason, count, timestamp } = statusData.lastResult;
      const timeStr = timestamp ? new Date(timestamp).toLocaleString() : '时间未知';
      if (ok) {
        lastSyncText = `上次成功 (数量: ${count || 0}) @ ${timeStr}`;
      } else {
        lastSyncText = `上次失败 (${reason || '未知原因'}) @ ${timeStr}`;
      }
    }

    const summary = [
      `状态: ${hasToken}`,
      `队列: ${queueLength}`,
      `API: ${baseUrl}`,
      lastSyncText
    ].join(' | ');

    setCloudStatusMessage(summary, statusData.hasToken ? 'status-success' : 'status-info');

    // 顶部状态条同步
    if (statusApiBase) statusApiBase.textContent = `API: ${baseUrl || '-'}`;
    if (statusLogin) statusLogin.textContent = statusData.hasToken ? '已登录' : '未登录';
    if (statusQueue) statusQueue.textContent = `队列: ${queueLength}`;
    if (statusData.currentBookName && statusCurrentBook) {
      statusCurrentBook.textContent = `当前词库: ${statusData.currentBookName}`;
    }
  }

  function refreshCloudStatus() {
    chrome.runtime.sendMessage({ type: "cloud_status" }, (response) => {
      if (chrome.runtime.lastError) {
        setCloudStatusMessage(`状态获取失败: ${chrome.runtime.lastError.message}`, 'status-error');
        return;
      }
      if (response && response.status === 'success') {
        renderCloudStatus(response.data);
      } else {
        setCloudStatusMessage(response && response.message ? response.message : '状态获取失败', 'status-error');
      }
    });
  }

  function loadCloudBaseFromStorage() {
    if (!cloudBaseInput) return;
    chrome.storage.local.get(['cloudApiBase'], (data) => {
      if (data && data.cloudApiBase) {
        cloudBaseInput.value = data.cloudApiBase;
      }
    });
  }

  function displayLastOperation(opData) {
    if (opData && lastOpSection && lastOpTypeEl && lastOpOriginalEl && lastOpResultEl) {
      lastOpTypeEl.textContent = opData.type || 'N/A';
      lastOpOriginalEl.textContent = opData.originalText || 'N/A';
      lastOpResultEl.textContent = opData.resultText || 'N/A';
      lastOpSection.style.display = 'block';
    }
  }

  // Load and display last operation from storage on popup open
  chrome.storage.local.get('lastOperation', (data) => {
    if (data.lastOperation) {
      displayLastOperation(data.lastOperation);
    }
  });

  function handleQuickAction(actionType) {
    const text = quickActionTextarea.value.trim();
    if (!text) {
      popupStatusEl.textContent = '请输入文本后再操作。';
      popupStatusEl.className = 'status-info';
      setTimeout(() => { popupStatusEl.textContent = ''; popupStatusEl.className = ''; }, 3000);
      return;
    }
    popupStatusEl.textContent = `正在${actionType}...`;
    popupStatusEl.className = 'status-info';

    chrome.runtime.sendMessage({ type: `popup_${actionType}`, text: text }, (response) => {
      if (chrome.runtime.lastError) {
        popupStatusEl.textContent = `错误: ${chrome.runtime.lastError.message}`;
        popupStatusEl.className = 'status-error';
        console.error(chrome.runtime.lastError.message);
        setTimeout(() => { popupStatusEl.textContent = ''; popupStatusEl.className = ''; }, 3000);
        return;
      }
      if (response && response.status === 'success') {
        popupStatusEl.textContent = `${actionType}完成。`;
        popupStatusEl.className = 'status-success';
        quickActionTextarea.value = ''; // Clear textarea after success
        if(response.data) {
            displayLastOperation(response.data); // Update the last operation display
        }
      } else if (response && response.status === 'error') {
        popupStatusEl.textContent = `错误: ${response.message}`;
        popupStatusEl.className = 'status-error';
      } else {
        popupStatusEl.textContent = '未知响应或发生错误。';
        popupStatusEl.className = 'status-info';
      }
      setTimeout(() => { popupStatusEl.textContent = ''; popupStatusEl.className = ''; }, 3000);
    });
  }

  if (cloudLoginBtn) {
    cloudLoginBtn.addEventListener('click', () => {
      const baseUrl = cloudBaseInput ? cloudBaseInput.value.trim() : '';
      const username = cloudUsernameInput ? cloudUsernameInput.value.trim() : '';
      const password = cloudPasswordInput ? cloudPasswordInput.value : '';

      if (!baseUrl || !username || !password) {
        setCloudStatusMessage('请填写完整的 API 地址、用户名、密码。', 'status-info');
        return;
      }

      setCloudStatusMessage('正在登录...', 'status-info');
      chrome.runtime.sendMessage({
        type: "cloud_login",
        baseUrl,
        credentials: { username, password }
      }, (response) => {
        if (chrome.runtime.lastError) {
          setCloudStatusMessage(`登录失败: ${chrome.runtime.lastError.message}`, 'status-error');
          return;
        }
        if (response && response.status === 'success') {
          setCloudStatusMessage('登录成功，已连接云端。', 'status-success');
          if (cloudPasswordInput) cloudPasswordInput.value = '';
          renderCloudStatus(response.data);
        } else {
          setCloudStatusMessage(response && response.message ? response.message : '登录失败。', 'status-error');
        }
      });
    });
  }

  if (cloudRegisterBtn) {
    cloudRegisterBtn.addEventListener('click', () => {
      const baseUrl = cloudBaseInput ? cloudBaseInput.value.trim() : '';
      const username = cloudUsernameInput ? cloudUsernameInput.value.trim() : '';
      const password = cloudPasswordInput ? cloudPasswordInput.value : '';
      if (!baseUrl || !username || !password) {
        setCloudStatusMessage('请填写完整的 API 地址、用户名、密码。', 'status-info');
        return;
      }
      setCloudStatusMessage('正在注册...', 'status-info');
      chrome.runtime.sendMessage({
        type: "cloud_register",
        baseUrl,
        credentials: { username, password }
      }, (response) => {
        if (chrome.runtime.lastError) {
          setCloudStatusMessage(`注册失败: ${chrome.runtime.lastError.message}`, 'status-error');
          return;
        }
        if (response && response.status === 'success') {
          setCloudStatusMessage('注册成功，请继续登录。', 'status-success');
        } else {
          setCloudStatusMessage(response && response.message ? response.message : '注册失败。', 'status-error');
        }
      });
    });
  }

  function renderBookManagementStatus(text, type = 'info') {
    if (!bookManagementStatus) return;
    bookManagementStatus.textContent = text;
    bookManagementStatus.className = type === 'success' ? 'status-success' : (type === 'error' ? 'status-error' : 'status-info');
  }

  function renderBookManagementList(books) {
    if (!bookManagementList) return;
    if (!books || books.length === 0) {
      bookManagementList.innerHTML = '<p style="color:#777;">暂无词库</p>';
      return;
    }
    bookManagementList.innerHTML = books.map(book => {
      const ownerBadge = book.is_owner ? '<span style="color:#28a745; font-size:0.85em;">[我的]</span>' : '';
      const shareInfo = book.share_code ? `<small style="color:#666;">分享码: ${book.share_code}</small>` : '';
      return `
        <div style="padding:8px; border:1px solid #e9ecef; border-radius:6px; margin-bottom:8px; background:#fff;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div>
              <strong>${book.name}</strong> ${ownerBadge}<br>
              <small style="color:#666;">ID: ${book.id} | 单词数: ${book.word_count || 0}</small><br>
              ${shareInfo}
            </div>
            <div style="display:flex; gap:6px;">
              <button data-action="rename" data-id="${book.id}" style="padding:4px 6px; font-size:12px;">重命名</button>
              <button data-action="delete" data-id="${book.id}" style="padding:4px 6px; font-size:12px; background:#dc3545; color:white;">删除</button>
            </div>
          </div>
        </div>`;
    }).join('');
  }

  if (cloudLogoutBtn) {
    cloudLogoutBtn.addEventListener('click', () => {
      setCloudStatusMessage('正在退出...', 'status-info');
      chrome.runtime.sendMessage({ type: "cloud_logout" }, (response) => {
        if (chrome.runtime.lastError) {
          setCloudStatusMessage(`退出失败: ${chrome.runtime.lastError.message}`, 'status-error');
          return;
        }
        if (response && response.status === 'success') {
          setCloudStatusMessage('已退出云端。', 'status-info');
          renderCloudStatus(response.data);
        } else {
          setCloudStatusMessage(response && response.message ? response.message : '退出失败。', 'status-error');
        }
      });
    });
  }

  if (cloudSyncBtn) {
    cloudSyncBtn.addEventListener('click', () => {
      setCloudStatusMessage('正在进行同步...', 'status-info');
      chrome.runtime.sendMessage({ type: "cloud_sync_now" }, (response) => {
        if (chrome.runtime.lastError) {
          setCloudStatusMessage(`同步失败: ${chrome.runtime.lastError.message}`, 'status-error');
          return;
        }
        if (response && response.status === 'success') {
          setCloudStatusMessage('同步完成。', 'status-success');
          renderCloudStatus(response.data);
        } else {
          setCloudStatusMessage(response && response.message ? response.message : '同步失败。', 'status-error');
        }
      });
    });
  }

  // 查看词库列表
  if (cloudListBooksBtn) {
    cloudListBooksBtn.addEventListener('click', () => {
      if (!cloudFetchStatus || !cloudBooksList) return;
      cloudFetchStatus.textContent = '正在加载词库列表...';
      cloudFetchStatus.className = 'status-info';
      cloudBooksList.style.display = 'none';
      
      chrome.runtime.sendMessage({ 
        type: "cloud_list_books"
      }, (response) => {
        if (chrome.runtime.lastError) {
          cloudFetchStatus.textContent = `加载失败: ${chrome.runtime.lastError.message}`;
          cloudFetchStatus.className = 'status-error';
          return;
        }
        if (response && response.status === 'success') {
          const books = response.data || [];
          if (books.length === 0) {
            cloudFetchStatus.textContent = '暂无可用词库。';
            cloudFetchStatus.className = 'status-info';
            cloudBooksList.style.display = 'none';
          } else {
            cloudFetchStatus.textContent = `找到 ${books.length} 个词库`;
            cloudFetchStatus.className = 'status-success';
            // 显示词库列表
            cloudBooksList.innerHTML = books.map(book => {
              const ownerBadge = book.is_owner ? '<span style="color:#28a745; font-size:0.85em;">[我的]</span>' : '';
              const shareInfo = book.share_code ? `<br><small style="color:#666;">分享码: ${book.share_code}</small>` : '';
              return `
                <div style="padding:6px; margin-bottom:4px; border-bottom:1px solid #ddd; cursor:pointer;" 
                     onclick="document.getElementById('cloudShareCodeInput').value='${book.id}'; document.getElementById('cloudShareCodeInput').style.display='block';">
                  <strong>${book.name}</strong> ${ownerBadge}
                  <br><small style="color:#666;">ID: ${book.id} | 单词数: ${book.word_count}</small>${shareInfo}
                </div>
              `;
            }).join('');
            cloudBooksList.style.display = 'block';
          }
        } else {
          cloudFetchStatus.textContent = response && response.message ? response.message : '加载失败。';
          cloudFetchStatus.className = 'status-error';
        }
        setTimeout(() => {
          if (cloudFetchStatus && cloudFetchStatus.textContent.includes('找到')) {
            // 保留成功消息
          } else {
            cloudFetchStatus.textContent = '';
            cloudFetchStatus.className = '';
          }
        }, 10000);
      });
    });
  }

  // 拉取我的词库
  if (cloudFetchBtn) {
    cloudFetchBtn.addEventListener('click', () => {
      if (!cloudFetchStatus) return;
      cloudFetchStatus.textContent = '正在拉取云端词库...';
      cloudFetchStatus.className = 'status-info';
      
      chrome.runtime.sendMessage({ 
        type: "cloud_pull_words",
        params: {},
        strategy: "server_wins"
      }, (response) => {
        if (chrome.runtime.lastError) {
          cloudFetchStatus.textContent = `拉取失败: ${chrome.runtime.lastError.message}`;
          cloudFetchStatus.className = 'status-error';
          return;
        }
        if (response && response.status === 'success') {
          const data = response.data || {};
          const count = data.count || 0;
          const pulled = data.pulled || 0;
          const stats = data.stats || {};
          if (count > 0) {
            const statsText = stats.added > 0 || stats.updated > 0 ? 
              ` (新增: ${stats.added}, 更新: ${stats.updated}, 跳过: ${stats.skipped})` : '';
            cloudFetchStatus.textContent = `成功拉取并合并 ${pulled} 个单词，已合并 ${count} 个到本地${statsText}。`;
            cloudFetchStatus.className = 'status-success';
            // 刷新本地词库显示
            if (dataManagementSection && typeof loadVocabularyData === 'function') {
              loadVocabularyData();
            }
          } else {
            cloudFetchStatus.textContent = data.message || '云端词库为空。';
            cloudFetchStatus.className = 'status-info';
          }
        } else {
          cloudFetchStatus.textContent = response && response.message ? response.message : '拉取失败。';
          cloudFetchStatus.className = 'status-error';
        }
        setTimeout(() => {
          if (cloudFetchStatus) {
            cloudFetchStatus.textContent = '';
            cloudFetchStatus.className = '';
          }
        }, 5000);
      });
    });
  }

  if (adminDbBtn && adminDbContainer) {
    adminDbBtn.addEventListener('click', () => {
      adminDbContainer.textContent = '加载中...';
      chrome.runtime.sendMessage({ type: "admin_db_html" }, (response) => {
        if (chrome.runtime.lastError) {
          adminDbContainer.textContent = `加载失败: ${chrome.runtime.lastError.message}`;
          return;
        }
        if (response && response.status === 'success') {
          adminDbContainer.innerHTML = response.html || '无内容';
        } else {
          adminDbContainer.textContent = response?.message || '加载失败';
        }
      });
    });
  }

  // 拉取共享词库
  if (cloudFetchSharedBtn) {
    cloudFetchSharedBtn.addEventListener('click', () => {
      if (!cloudFetchStatus || !cloudShareCodeInput) return;
      
      const shareCode = cloudShareCodeInput.value.trim();
      if (!shareCode) {
        // 显示输入框
        cloudShareCodeInput.style.display = 'block';
        cloudFetchStatus.textContent = '请输入分享码或 book_id';
        cloudFetchStatus.className = 'status-info';
        return;
      }
      
      cloudFetchStatus.textContent = '正在拉取共享词库...';
      cloudFetchStatus.className = 'status-info';
      
      chrome.runtime.sendMessage({ 
        type: "cloud_pull_words",
        params: { 
          share_code: shareCode,
          book_id: shareCode
        },
        strategy: "server_wins"
      }, (response) => {
        if (chrome.runtime.lastError) {
          cloudFetchStatus.textContent = `拉取失败: ${chrome.runtime.lastError.message}`;
          cloudFetchStatus.className = 'status-error';
          return;
        }
        if (response && response.status === 'success') {
          const data = response.data || {};
          const count = data.count || 0;
          const pulled = data.pulled || 0;
          const stats = data.stats || {};
          if (count > 0) {
            const statsText = stats.added > 0 || stats.updated > 0 ? 
              ` (新增: ${stats.added}, 更新: ${stats.updated}, 跳过: ${stats.skipped})` : '';
            cloudFetchStatus.textContent = `成功拉取并合并 ${pulled} 个共享单词，已合并 ${count} 个到本地${statsText}。`;
            cloudFetchStatus.className = 'status-success';
            cloudShareCodeInput.value = '';
            cloudShareCodeInput.style.display = 'none';
            // 刷新本地词库显示
            if (dataManagementSection && typeof loadVocabularyData === 'function') {
              loadVocabularyData();
            }
          } else {
            cloudFetchStatus.textContent = data.message || '共享词库为空或分享码无效。';
            cloudFetchStatus.className = 'status-info';
          }
        } else {
          cloudFetchStatus.textContent = response && response.message ? response.message : '拉取失败。';
          cloudFetchStatus.className = 'status-error';
        }
        setTimeout(() => {
          if (cloudFetchStatus) {
            cloudFetchStatus.textContent = '';
            cloudFetchStatus.className = '';
          }
        }, 5000);
      });
    });
  }

  // 云端词条加载与在线编辑列表（当前词库）
  async function loadCloudWordList() {
    const info = getSelectedBookInfo();
    if (!info) {
      if (cloudEditorStatus) {
        cloudEditorStatus.textContent = '请先选择词库';
        cloudEditorStatus.className = 'status-error';
      }
      return;
    }
    const isOwner = info.is_owner;
    if (cloudEditorStatus) {
      cloudEditorStatus.textContent = isOwner ? '加载中...' : '加载中（只读）...';
      cloudEditorStatus.className = isOwner ? 'status-info' : 'status-error';
    }
    chrome.runtime.sendMessage({ 
      type: "cloud_fetch_shared", // 这里用 shared 以兼容 share_code，若无 share_code 将走 owner 权限
      params: { book_id: info.id }
    }, (response) => {
      if (chrome.runtime.lastError) {
        if (cloudEditorStatus) {
          cloudEditorStatus.textContent = `加载失败: ${chrome.runtime.lastError.message}`;
          cloudEditorStatus.className = 'status-error';
        }
        return;
        }
        if (response && response.status === 'success') {
          const words = response.data || [];
          if (cloudWordList) {
            if (words.length === 0) {
              cloudWordList.innerHTML = '<div style="color:#777;">云端无内容</div>';
            } else {
              cloudWordList.innerHTML = words.map(w => `
              <div data-word="${w.word}" data-book="${w.book_id}" style="border-bottom:1px solid #f1f3f5; padding:6px 0;">
                <div style="font-weight:600;">${w.word}</div>
                <input type="text" value="${w.meaning || ''}" placeholder="释义" style="width:100%; margin:4px 0; padding:4px;">
                <textarea placeholder="例句" style="width:100%; min-height:40px; padding:4px;">${(w.examples||[]).join('; ')}</textarea>
                <div style="margin-top:4px; display:flex; gap:6px;">
                  <button data-action="save" style="padding:4px 8px; font-size:12px;" ${isOwner ? '' : 'disabled'}>保存</button>
                  <button data-action="delete" style="padding:4px 8px; font-size:12px; background:#dc3545; color:white;" ${isOwner ? '' : 'disabled'}>删除</button>
                </div>
              </div>
            `).join('');
            }
          }
          if (cloudEditorStatus) {
            cloudEditorStatus.textContent = `加载完成：${words.length} 条${isOwner ? '' : '（只读）'}`;
            cloudEditorStatus.className = isOwner ? 'status-success' : 'status-error';
          }
        } else {
          if (cloudEditorStatus) {
            cloudEditorStatus.textContent = response?.message || '加载失败';
            cloudEditorStatus.className = 'status-error';
        }
      }
    });
  }

  if (cloudLoadWordsBtn) {
    cloudLoadWordsBtn.addEventListener('click', loadCloudWordList);
  }

  if (cloudWordList) {
    cloudWordList.addEventListener('click', (event) => {
      const btn = event.target;
      if (btn.tagName !== 'BUTTON') return;
      const action = btn.getAttribute('data-action');
      const container = btn.closest('div[data-word]');
      if (!container) return;
      if (btn.disabled) return;
      const word = container.getAttribute('data-word');
      const bookId = parseInt(container.getAttribute('data-book'), 10);
      const meaningInput = container.querySelector('input');
      const examplesInput = container.querySelector('textarea');
      const meaning = meaningInput ? meaningInput.value.trim() : '';
      const examples = examplesInput ? examplesInput.value.split(';').map(s => s.trim()).filter(Boolean) : [];

      if (action === 'save') {
        if (cloudEditorStatus) {
          cloudEditorStatus.textContent = `保存中: ${word}`;
          cloudEditorStatus.className = 'status-info';
        }
        chrome.runtime.sendMessage({
          type: "cloud_update_word",
          word,
          bookId,
          meaning,
          examples,
          metadata: { updated_at: new Date().toISOString() }
        }, (response) => {
          if (response && response.status === 'success') {
            if (cloudEditorStatus) {
              cloudEditorStatus.textContent = `已保存: ${word}，正在同步本地...`;
              cloudEditorStatus.className = 'status-success';
            }
            // 拉取当前词库以刷新本地
            chrome.runtime.sendMessage({ type: "cloud_pull_words", params: { book_id: bookId }, strategy: "server_wins" });
          } else {
            if (cloudEditorStatus) {
              cloudEditorStatus.textContent = response?.message || '保存失败';
              cloudEditorStatus.className = 'status-error';
            }
          }
        });
      } else if (action === 'delete') {
        if (!confirm(`确认删除"${word}"？`)) return;
        if (cloudEditorStatus) {
          cloudEditorStatus.textContent = `删除中: ${word}`;
          cloudEditorStatus.className = 'status-info';
        }
        chrome.runtime.sendMessage({
          type: "cloud_delete_word",
          word,
          bookId
        }, (response) => {
          if (response && response.status === 'success') {
            container.remove();
            // 检查是否还有单词，如果没有则显示空状态
            if (cloudWordList && cloudWordList.children.length === 0) {
              cloudWordList.innerHTML = '<div style="color:#777;">云端无内容</div>';
            }
            if (cloudEditorStatus) {
              cloudEditorStatus.textContent = `已删除: ${word}，正在同步本地...`;
              cloudEditorStatus.className = 'status-success';
            }
            chrome.runtime.sendMessage({ type: "cloud_pull_words", params: { book_id: bookId }, strategy: "server_wins" });
          } else {
            if (cloudEditorStatus) {
              cloudEditorStatus.textContent = response?.message || '删除失败';
              cloudEditorStatus.className = 'status-error';
            }
          }
        });
      }
    });
  }

  if (quickTranslateBtn) {
    quickTranslateBtn.addEventListener('click', () => handleQuickAction('翻译'));
  }

  if (quickSummarizeBtn) {
    quickSummarizeBtn.addEventListener('click', () => handleQuickAction('总结'));
  }

  // --- 词库选择器功能 ---
  
  // 加载当前选择的词库
  function loadCurrentBookSelection() {
    chrome.storage.local.get(['currentBookId'], (data) => {
      if (data.currentBookId && currentBookSelect) {
        currentBookSelect.value = data.currentBookId;
        renderBookHints();
      }
    });
  }

  // 保存当前选择的词库
  function saveCurrentBookSelection(bookId) {
    chrome.storage.local.set({ currentBookId: bookId });
  }

  // 加载词库列表到选择器
  function loadBooksToSelector() {
    if (!currentBookSelect) return;
    
    currentBookSelect.innerHTML = '<option value="">加载中...</option>';
    
    chrome.runtime.sendMessage({ 
      type: "cloud_list_books"
    }, (response) => {
      if (chrome.runtime.lastError) {
        currentBookSelect.innerHTML = '<option value="">加载失败</option>';
        return;
      }
      
      if (response && response.status === 'success') {
        const books = response.data || [];
        cachedBooks = books;
        persistBookMeta(cachedBooks);
        if (books.length === 0) {
          currentBookSelect.innerHTML = '<option value="">暂无词库</option>';
        } else {
          let options = '';
          books.forEach(book => {
            const ownerBadge = book.is_owner ? ' [我的]' : '';
            options += `<option value="${book.id}">${book.name}${ownerBadge} (${book.word_count})</option>`;
          });
          currentBookSelect.innerHTML = options;
          
          // 恢复之前选择的词库
          loadCurrentBookSelection();
          if (!currentBookSelect.value && books[0]) {
            currentBookSelect.value = books[0].id;
            saveCurrentBookSelection(books[0].id);
          }
        }
        renderBookHints();
      } else {
        currentBookSelect.innerHTML = '<option value="">加载失败</option>';
        renderBookHints();
      }
      refreshCloudStatus(); // 更新顶部状态条
    });
  }

  // 词库选择变化事件
  if (currentBookSelect) {
    currentBookSelect.addEventListener('change', (event) => {
      const selectedBookId = event.target.value;
      if (selectedBookId) {
        saveCurrentBookSelection(selectedBookId);
        const info = getSelectedBookInfo();
        const label = info ? `${info.name} (ID: ${info.id})` : currentBookSelect.options[currentBookSelect.selectedIndex].text;
        addWordStatusEl.textContent = `已选择词库: ${label}`;
        addWordStatusEl.className = 'status-info';
        renderBookHints();
        setTimeout(() => { 
          addWordStatusEl.textContent = ''; 
          addWordStatusEl.className = ''; 
        }, 2000);
      }
    });
  }

  // 刷新词库列表按钮
  if (refreshBooksBtn) {
    refreshBooksBtn.addEventListener('click', () => {
      loadBooksToSelector();
      addWordStatusEl.textContent = '词库列表已刷新';
      addWordStatusEl.className = 'status-info';
      setTimeout(() => { 
        addWordStatusEl.textContent = ''; 
        addWordStatusEl.className = ''; 
      }, 2000);
    });
  }

  async function reloadBooksAndUI() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "cloud_list_books" }, (response) => {
        if (response && response.status === 'success') {
          cachedBooks = response.data || [];
          persistBookMeta(cachedBooks);
          renderBookManagementList(cachedBooks);
          loadBooksToSelector();
        } else {
          renderBookManagementStatus(response?.message || '获取词库失败', 'error');
        }
        resolve();
      });
    });
  }

  if (cloudManageBooksBtn && bookManagementSection) {
    cloudManageBooksBtn.addEventListener('click', async () => {
      const isHidden = bookManagementSection.style.display === 'none' || !bookManagementSection.style.display;
      bookManagementSection.style.display = isHidden ? 'block' : 'none';
      cloudManageBooksBtn.textContent = isHidden ? '收起词库管理' : '词库管理';
      if (isHidden) {
        renderBookManagementStatus('正在加载词库...', 'info');
        await reloadBooksAndUI();
        renderBookManagementStatus('已加载词库列表', 'success');
      }
    });
  }

  if (createBookBtn) {
    createBookBtn.addEventListener('click', async () => {
      const name = newBookNameInput ? newBookNameInput.value.trim() : '';
      if (!name) {
        renderBookManagementStatus('请输入词库名称', 'error');
        return;
      }
      renderBookManagementStatus('创建中...', 'info');
      chrome.runtime.sendMessage({ type: "cloud_create_book", name }, async (response) => {
        if (response && response.status === 'success') {
          renderBookManagementStatus('创建成功', 'success');
          newBookNameInput.value = '';
          await reloadBooksAndUI();
        } else {
          renderBookManagementStatus(response?.message || '创建失败', 'error');
        }
      });
    });
  }

  if (bookManagementList) {
    bookManagementList.addEventListener('click', async (event) => {
      const target = event.target;
      if (target.tagName !== 'BUTTON') return;
      const action = target.getAttribute('data-action');
      const id = target.getAttribute('data-id');
      if (!id) return;

      if (action === 'rename') {
        const newName = prompt('请输入新的词库名称:');
        if (!newName) return;
        renderBookManagementStatus('重命名中...', 'info');
        chrome.runtime.sendMessage({ type: "cloud_rename_book", bookId: parseInt(id), newName }, async (response) => {
          if (response && response.status === 'success') {
            renderBookManagementStatus('重命名成功', 'success');
            await reloadBooksAndUI();
          } else {
            renderBookManagementStatus(response?.message || '重命名失败', 'error');
          }
        });
      } else if (action === 'delete') {
        if (!confirm('确认删除该词库？（需云端词库为空才允许删除）')) return;
        renderBookManagementStatus('删除中...', 'info');
        chrome.runtime.sendMessage({ type: "cloud_delete_book", bookId: parseInt(id) }, async (response) => {
          if (response && response.status === 'success') {
            renderBookManagementStatus('删除成功', 'success');
            // 如果当前选中的词库被删除，清空选择
            if (currentBookSelect && currentBookSelect.value === String(id)) {
              currentBookSelect.value = '';
              saveCurrentBookSelection('');
            }
            await reloadBooksAndUI();
          } else {
            renderBookManagementStatus(response?.message || '删除失败', 'error');
          }
        });
      }
    });
  }

  // 修改单词添加逻辑以使用当前词库
  if (addWordBtn) {
    addWordBtn.addEventListener('click', () => {
      const word = addWordInput.value.trim();
      if (!word) {
        addWordStatusEl.textContent = '请输入单词。';
        addWordStatusEl.className = 'status-info';
        setTimeout(() => { addWordStatusEl.textContent = ''; addWordStatusEl.className = ''; }, 3000);
        return;
      }

      // 获取当前选择的词库ID
      const currentBookId = currentBookSelect ? currentBookSelect.value : null;
      if (!currentBookId) {
        addWordStatusEl.textContent = '请先选择一个词库';
        addWordStatusEl.className = 'status-error';
        setTimeout(() => { addWordStatusEl.textContent = ''; addWordStatusEl.className = ''; }, 3000);
        return;
      }
      const bookInfo = getSelectedBookInfo();

      addWordStatusEl.textContent = '正在添加...';
      addWordStatusEl.className = 'status-info';
      
      // 发送包含词库ID的添加单词请求
      chrome.runtime.sendMessage({ 
        type: "popup_addWord", 
        text: word,
        bookId: parseInt(currentBookId)
      }, (response) => {
        if (chrome.runtime.lastError) {
          addWordStatusEl.textContent = `错误: ${chrome.runtime.lastError.message}`;
          addWordStatusEl.className = 'status-error';
          console.error(chrome.runtime.lastError.message);
          setTimeout(() => { addWordStatusEl.textContent = ''; addWordStatusEl.className = ''; }, 3000);
          return;
        }
        if (response && response.status === 'success') {
          const targetLabel = bookInfo ? `${bookInfo.name} (ID: ${bookInfo.id})` : '当前词库';
          addWordStatusEl.textContent = `'${word.substring(0,20)}...' 已添加到 ${targetLabel}!`;
          addWordStatusEl.className = 'status-success';
          addWordInput.value = ''; // Clear input
        } else if (response && response.status === 'exists') {
          const targetLabel = bookInfo ? `${bookInfo.name} (ID: ${bookInfo.id})` : '当前词库';
          addWordStatusEl.textContent = `'${word.substring(0,20)}...' 在 ${targetLabel} 中已存在。`;
          addWordStatusEl.className = 'status-info';
        } else if (response && response.status === 'error') {
          addWordStatusEl.textContent = `添加失败: ${response.message}`;
          addWordStatusEl.className = 'status-error';
        } else {
          addWordStatusEl.textContent = '未知响应或发生错误。';
          addWordStatusEl.className = 'status-info';
        }
        // Clear status message after a few seconds
        setTimeout(() => { addWordStatusEl.textContent = ''; addWordStatusEl.className = ''; }, 3000);
      });
    });
  }

  if (openOptionsButton) {
    openOptionsButton.addEventListener('click', (event) => {
      event.preventDefault(); 
      if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        window.open(chrome.runtime.getURL('options.html'));
      }
      window.close(); 
    });
  }

  // 添加复习模式选择器
  function createReviewModeSelector() {
    const reviewSection = document.querySelector('.review-section');
    if (!reviewSection) return;
    
    // 检查是否已存在模式选择器
    let modeSelector = document.getElementById('reviewModeSelector');
    if (!modeSelector) {
      modeSelector = document.createElement('div');
      modeSelector.id = 'reviewModeSelector';
      modeSelector.style.marginBottom = '10px';
      modeSelector.style.padding = '8px';
      modeSelector.style.backgroundColor = '#f5f5f5';
      modeSelector.style.borderRadius = '4px';
      modeSelector.style.textAlign = 'center';
      
      const modeLabel = document.createElement('span');
      modeLabel.textContent = '背诵模式: ';
      modeLabel.style.marginRight = '10px';
      modeLabel.style.fontWeight = 'bold';
      
      const enToCnBtn = document.createElement('button');
      enToCnBtn.textContent = '英文→中文';
      enToCnBtn.dataset.mode = 'en_to_cn';
      enToCnBtn.style.margin = '0 5px';
      enToCnBtn.style.padding = '4px 8px';
      enToCnBtn.style.border = '1px solid #ddd';
      enToCnBtn.style.borderRadius = '3px';
      enToCnBtn.style.backgroundColor = '#007cba';
      enToCnBtn.style.color = 'white';
      
      const cnToEnBtn = document.createElement('button');
      cnToEnBtn.textContent = '中文→英文';
      cnToEnBtn.dataset.mode = 'cn_to_en';
      cnToEnBtn.style.margin = '0 5px';
      cnToEnBtn.style.padding = '4px 8px';
      cnToEnBtn.style.border = '1px solid #ddd';
      cnToEnBtn.style.borderRadius = '3px';
      cnToEnBtn.style.backgroundColor = '#6c757d';
      cnToEnBtn.style.color = 'white';
      
      modeSelector.appendChild(modeLabel);
      modeSelector.appendChild(enToCnBtn);
      modeSelector.appendChild(cnToEnBtn);
      
      // 插入到复习区域的开头
      reviewSection.insertBefore(modeSelector, reviewSection.firstChild);
      
      // 添加点击事件
      enToCnBtn.addEventListener('click', () => {
        currentReviewMode = 'en_to_cn';
        enToCnBtn.style.backgroundColor = '#007cba';
        enToCnBtn.style.color = 'white';
        cnToEnBtn.style.backgroundColor = '#6c757d';
        cnToEnBtn.style.color = 'white';
        // 刷新当前单词显示
        if (currentWordData) {
          displayCurrentWord();
        }
      });
      
      cnToEnBtn.addEventListener('click', () => {
        currentReviewMode = 'cn_to_en';
        cnToEnBtn.style.backgroundColor = '#007cba';
        cnToEnBtn.style.color = 'white';
        enToCnBtn.style.backgroundColor = '#6c757d';
        enToCnBtn.style.color = 'white';
        // 刷新当前单词显示
        if (currentWordData) {
          displayCurrentWord();
        }
      });
    }
  }

  // 根据当前模式显示单词
  function displayCurrentWord() {
    if (!currentWordData) return;
    
    // 根据模式显示不同的内容
    if (currentReviewMode === 'en_to_cn') {
      // 英文→中文模式：显示英文单词，隐藏答案（中文定义）
      reviewWordEl.textContent = currentWordData.word;
      reviewDefinitionEl.textContent = currentWordData.definition || '-';
      reviewExampleEl.textContent = currentWordData.exampleSentence || '-';
    } else {
      // 中文→英文模式：显示中文定义，隐藏答案（英文单词）
      reviewWordEl.textContent = currentWordData.definition || '-';
      reviewDefinitionEl.textContent = currentWordData.word;
      reviewExampleEl.textContent = currentWordData.exampleSentence || '-';
    }
    
    reviewAddedDateEl.textContent = currentWordData.addedDate ? new Date(currentWordData.addedDate).toLocaleDateString() : '-';
    reviewCountEl.textContent = currentWordData.reviewCount || 0;

    // --- ENHANCED NEXT REVIEW DATE DISPLAY ---
    let nextReviewText = '-';
    let daysUntilReview = 0;
    if (currentWordData.nextReviewDate) {
        const nextDate = new Date(currentWordData.nextReviewDate);
        const today = new Date();
        today.setHours(0,0,0,0); // Compare dates only
        const nextReviewDay = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate());

        const diffTime = Math.abs(nextReviewDay - today);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        daysUntilReview = Math.ceil((nextReviewDay - today) / (1000 * 60 * 60 * 24));

        if (nextReviewDay < today) {
            nextReviewText = `已过期 ${diffDays} 天`;
        } else if (nextReviewDay.getTime() === today.getTime()) {
            nextReviewText = `今天`;
        } else {
            nextReviewText = `${diffDays} 天后`;
        }
    }
    
    // Update or create the next review info element
    const detailParagraph = reviewAddedDateEl.parentNode;
    let nextReviewP = detailParagraph.querySelector('.next-review-info');
    if (!nextReviewP) {
        nextReviewP = document.createElement('p');
        nextReviewP.className = 'next-review-info';
        nextReviewP.style.fontSize = "0.85em";
        nextReviewP.style.color = "#666";
        nextReviewP.style.margin = "5px 0";
        detailParagraph.parentNode.insertBefore(nextReviewP, detailParagraph.nextSibling);
    }
    
    // Add a visual indicator for review status
    let reviewStatusIndicator = '';
    if (daysUntilReview < 0) {
        reviewStatusIndicator = '🔴'; // Overdue
    } else if (daysUntilReview === 0) {
        reviewStatusIndicator = '🟠'; // Due today
    } else if (daysUntilReview <= 2) {
        reviewStatusIndicator = '🟡'; // Due soon
    } else {
        reviewStatusIndicator = '🟢'; // Scheduled
    }
    
    nextReviewP.innerHTML = `
      <span style="margin-right: 10px;">${reviewStatusIndicator}</span>
      <span>下次复习: ${nextReviewText}</span>
      <span style="margin-left: 10px;">| 间隔: ${currentWordData.interval || 'N/A'}天</span>
      <span style="margin-left: 10px;">| EF: ${(currentWordData.easinessFactor || 2.5).toFixed(2)}</span>
    `;
    // --- END OF ENHANCED SECTION ---

    reviewAnswerDiv.style.display = 'none';
    reviewFeedbackBtnsDiv.style.display = 'none';
    showAnswerBtn.style.display = 'inline-block';
    showAnswerBtn.disabled = false;
    
    // Add a progress indicator
    const progressIndicator = document.getElementById('reviewProgressIndicator');
    if (progressIndicator) {
        const progress = currentWordIndex + 1;
        const total = currentReviewWords.length;
        progressIndicator.textContent = `进度: ${progress}/${total}`;
        progressIndicator.style.display = 'block';
    }
  }

  async function fetchAndDisplayWord() {
    if (currentWordIndex === -1 || currentWordIndex >= currentReviewWords.length) {
      // Fetch new batch of words
      try {
        const selectedBookId = currentBookSelect ? parseInt(currentBookSelect.value) : null;
        const response = await chrome.runtime.sendMessage({ type: "getWordsForReview", limit: 5, bookId: selectedBookId });
        if (response && response.status === 'success' && response.words && response.words.length > 0) {
          currentReviewWords = response.words;
          currentWordIndex = 0;
          noWordsToReviewMsg.style.display = 'none';
          wordCardDiv.style.display = 'block';
          
          // 创建复习模式选择器（如果不存在）
          createReviewModeSelector();
        } else {
          currentReviewWords = [];
          currentWordIndex = -1;
          wordCardDiv.style.display = 'none';
          noWordsToReviewMsg.style.display = 'block';
          noWordsToReviewMsg.textContent = (response && response.status === 'empty') ? '太棒了！当前没有需要复习的单词。' : '获取单词失败或列表为空。';
          noWordsToReviewMsg.className = (response && response.status === 'empty') ? 'status-success' : 'status-info';
          if (response && response.status === 'error') {
            console.error("Error fetching words:", response.message);
            noWordsToReviewMsg.textContent = `获取单词错误: ${response.message}`;
            noWordsToReviewMsg.className = 'status-error';
          }
          return false; // No words or error
        }
      } catch (error) {
        console.error("Error sending message to get words:", error);
        wordCardDiv.style.display = 'none';
        noWordsToReviewMsg.style.display = 'block';
        noWordsToReviewMsg.textContent = '获取复习单词失败，请稍后再试。';
        noWordsToReviewMsg.className = 'status-error';
        return false;
      }
    }

    currentWordData = currentReviewWords[currentWordIndex];
    displayCurrentWord();
    return true; // Word displayed
  }

  if (startReviewBtn) {
    startReviewBtn.addEventListener('click', async () => {
      const selectedBookId = currentBookSelect ? currentBookSelect.value : '';
      if (!selectedBookId) {
        if (reviewBookHint) {
          reviewBookHint.textContent = '请先在上方选择词库再开始复习。';
          reviewBookHint.style.color = '#a94442';
        }
        return;
      }
      // If current word card is visible and answer not shown, show answer first?
      // Or directly fetch next. For now, directly fetch/display next.
      currentWordIndex++; // Move to next word in current batch, or trigger fetch for new batch
      await fetchAndDisplayWord();
    });
  }

  if (showAnswerBtn) {
    showAnswerBtn.addEventListener('click', () => {
      reviewAnswerDiv.style.display = 'block';
      reviewFeedbackBtnsDiv.style.display = 'block';
      showAnswerBtn.style.display = 'none'; // Hide show answer button
    });
  }

  if (reviewFeedbackBtnsDiv) {
    reviewFeedbackBtnsDiv.addEventListener('click', async (event) => {
      if (event.target.tagName === 'BUTTON' && currentWordData) {
        const feedback = event.target.dataset.feedback;
        showAnswerBtn.disabled = true; // Prevent clicking while processing
        try {
          await chrome.runtime.sendMessage({
            type: "updateWordReview",
            word: currentWordData.word,
            feedback: feedback,
            bookId: currentWordData.bookId
          });
          // Optionally, update UI immediately based on feedback, or just fetch next word
          console.log(`Feedback ${feedback} for ${currentWordData.word} sent.`);
        } catch (error) {
          console.error("Error sending review feedback:", error);
          // Handle error - maybe show a message to user
        }
        // Proceed to next word automatically
        currentWordIndex++;
        await fetchAndDisplayWord();
      }
    });
  }

  // 初始化词库选择器
  loadBooksToSelector();
  renderBookHints();
  loadBookMeta(); // 预先加载本地缓存的书名，提升离线可见性
});
