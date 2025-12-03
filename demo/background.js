importScripts('apiClient.js');

const AI_CONFIG_KEY = 'aiConfig';
let aiConfig = {
  translationEmail: '',
  deepseekKey: ''
};

function loadAIConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get([AI_CONFIG_KEY], (data) => {
      aiConfig = { ...aiConfig, ...(data[AI_CONFIG_KEY] || {}) };
      resolve(aiConfig);
    });
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[AI_CONFIG_KEY]) {
    aiConfig = { ...aiConfig, ...(changes[AI_CONFIG_KEY].newValue || {}) };
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "translateText",
    title: "翻译选中文字",
    contexts: ["selection"]
  });

  chrome.contextMenus.create({
    id: "summarizeText",
    title: "总结选中文字",
    contexts: ["selection"]
  });

  chrome.contextMenus.create({
    id: "copyText",
    title: "复制选中文字",
    contexts: ["selection"]
  });

  chrome.contextMenus.create({
    id: "addWord",
    title: "添加到单词本",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) {
    console.error("Tab information is missing or invalid tab structure.");
    return;
  }
  const selection = info.selectionText;
  let lastOpData = null;

  if (info.menuItemId === "copyText") {
    if (selection) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: copyToClipboard,
          args: [selection]
        });
        console.log("文本已复制到剪贴板");
        await addUsageRecord("copy", selection.substring(0, 100));
      } catch (err) {
        console.error("复制失败或记录失败:", err);
      }
    }
  } else if (info.menuItemId === "translateText") {
    console.log("翻译操作触发，选中文本:", selection);
    if (selection && tab.id) { // Ensure tab.id is valid
      const translatedText = await fetchRealTranslation(selection);
      console.log("翻译API结果:", translatedText);

      if (translatedText && !translatedText.startsWith("[翻译失败")) {
        // REMOVED: showTranslationNotification("翻译结果", translatedText, selection.substring(0, 30));
        lastOpData = { type: "翻译", originalText: selection.substring(0, 100), resultText: translatedText, timestamp: new Date().toISOString() };
        
        chrome.tabs.sendMessage(tab.id, {
          type: "showTranslationModal",
          originalText: selection,
          translatedText: translatedText
        }).catch(err => console.warn("Could not send message to content script for modal", err));

      } else {
        // REMOVED: showTranslationNotification("翻译失败", translatedText || "未能获取翻译结果。", selection.substring(0, 30));
        // Optionally, still send error to modal or handle differently
        chrome.tabs.sendMessage(tab.id, { // Example: send error to modal too
            type: "showTranslationModal",
            originalText: selection,
            translatedText: translatedText || "翻译失败，请稍后再试。",
            isError: true
        }).catch(err => console.warn("Could not send error message to content script for modal", err));
      }
      await addUsageRecord("translate", selection.substring(0, 100));
    }
  } else if (info.menuItemId === "summarizeText") {
    console.log("总结操作触发，选中文本:", info.selectionText);
    if (info.selectionText && tab && tab.id) {
      const summarizedText = await fetchDeepSeekSummary(info.selectionText);
      console.log("DeepSeek总结API结果:", summarizedText);
      let isError = false;
      let modalTitle = "总结结果";

      if (summarizedText && !summarizedText.startsWith("[总结失败") && !summarizedText.startsWith("[DeepSeek API 密钥")) {
        lastOpData = { type: "总结 (DeepSeek)", originalText: info.selectionText.substring(0, 100), resultText: summarizedText, timestamp: new Date().toISOString() };
      } else {
        isError = true;
        modalTitle = "总结失败";
      }
      await addUsageRecord("summarize_deepseek", info.selectionText.substring(0, 100));
      
      // Send message to content script to display modal for summary
      chrome.tabs.sendMessage(tab.id, {
        type: "showResultModal", // Use a more generic type
        modalTitle: modalTitle,
        originalText: info.selectionText, // Send full original text for modal
        processedText: summarizedText || "未能获取总结结果。",
        isError: isError,
        operationType: "summary" // Differentiate operation
      }).catch(err => console.warn("Could not send message to content script for summary modal", err));
    }
  } else if (info.menuItemId === "addWord") {
    console.log("添加到单词本操作触发，选中文本:", selection);
    if (selection && selection.trim().length > 0) {
      try {
        await addVocabularyWord(selection.trim());
        await addUsageRecord("addWord", selection.trim());
      } catch (err) {
        console.error("添加单词或记录失败:", err);
      }
    }
  }

  if (lastOpData) {
    chrome.storage.local.set({ lastOperation: lastOpData }, () => {
      console.log("Last operation saved: ", lastOpData.type);
    });
  }
});

// Listener for messages from popup or other parts of the extension
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "popup_翻译" && request.text) {
    (async () => {
      const originalText = request.text;
      const translatedText = await fetchRealTranslation(originalText);
      let responseStatus = 'success';
      let responseMessage = translatedText;
      let opDataForPopup = null;

      if (translatedText && !translatedText.startsWith("[翻译失败")) {
        // REMOVED: showTranslationNotification("Popup 翻译结果", translatedText, originalText.substring(0, 30));
        opDataForPopup = { type: "翻译 (Popup)", originalText: originalText.substring(0, 100), resultText: translatedText, timestamp: new Date().toISOString() };
      } else {
        // REMOVED: showTranslationNotification("Popup 翻译失败", translatedText || "未能获取翻译结果。", originalText.substring(0, 30));
        responseStatus = 'error';
        responseMessage = translatedText || "未能获取翻译结果。";
      }
      
      if (opDataForPopup) {
        chrome.storage.local.set({ lastOperation: opDataForPopup });
      }
      addUsageRecord("translate_popup", originalText.substring(0, 100));
      sendResponse({ status: responseStatus, message: responseMessage, data: opDataForPopup });
    })();
    return true; // Indicates that the response will be sent asynchronously
  }

  if (request.type === "popup_总结" && request.text) {
    (async () => {
      const originalText = request.text;
      const summarizedText = await fetchDeepSeekSummary(originalText); 
      let opDataForPopup = null;
      let responseStatus = 'success';
      let responseMessage = summarizedText;
      let isError = false;
      let modalTitle = "Popup 总结结果";

      if (summarizedText && !summarizedText.startsWith("[总结失败") && !summarizedText.startsWith("[DeepSeek API 密钥")) {
        opDataForPopup = { type: "总结 (DeepSeek/Popup)", originalText: originalText.substring(0, 100), resultText: summarizedText, timestamp: new Date().toISOString() };
      } else {
         responseStatus = 'error';
         responseMessage = summarizedText || "未能获取总结结果。";
         isError = true;
         modalTitle = "Popup 总结失败";
      }
      
      if (opDataForPopup) {
        chrome.storage.local.set({ lastOperation: opDataForPopup });
      }
      addUsageRecord("summarize_deepseek_popup", originalText.substring(0, 100));
      sendResponse({ status: responseStatus, message: responseMessage, data: opDataForPopup });
      
      // Also attempt to show modal if triggered from popup (optional, could be noisy)
      // Requires sender.tab.id to be available and valid
      if (sender.tab && sender.tab.id) {
          chrome.tabs.sendMessage(sender.tab.id, {
            type: "showResultModal",
            modalTitle: modalTitle,
            originalText: originalText,
            processedText: summarizedText || "未能获取总结结果。",
            isError: isError,
            operationType: "summary"
        }).catch(err => console.warn("Could not send summary modal message from popup handler to content script", err));
      }
    })();
    return true; 
  }

  if (request.type === "popup_addWord" && request.text) {
    (async () => {
      const wordToAdd = request.text.trim();
      const bookId = request.bookId ? normalizeBookId(request.bookId) : undefined;
      try {
        // addVocabularyWord in background.js already handles if word exists by resolving with null
        // and logging a warning. We need to adapt it or check its return value carefully.
        // Let's modify addVocabularyWord to explicitly return a status or throw specific errors.
        
        // For now, let's assume addVocabularyWord might throw or return a specific value for existing.
        // We will reuse the existing addVocabularyWord which logs and resolves null if exists.
        const addResult = await addVocabularyWord(wordToAdd, '', '', { bookId });
        
        if (addResult === null) { // Assuming null means it already existed (based on current addVocabularyWord)
          sendResponse({ status: 'exists', message: `单词 '${wordToAdd}' 已存在。` });
        } else if (addResult) { // addResult would be the id of the new record or the record itself
          addUsageRecord("addWord_popup", wordToAdd);
          sendResponse({ status: 'success', message: `单词 '${wordToAdd}' 已添加。` });
        } else {
            // This case might occur if db is not initialized, or another unhandled error in addVocabularyWord
             sendResponse({ status: 'error', message: '添加单词时发生未知错误。' });
        }
      } catch (error) {
        // This catch is for unexpected errors during the addVocabularyWord process itself.
        console.error("Error in popup_addWord:", error);
        sendResponse({ status: 'error', message: error.message || '添加单词失败。' });
      }
    })();
    return true; // Indicates that the response will be sent asynchronously
  }
  
  if (request.type === "getAllVocabulary") {
    (async () => {
      try {
        if (!db) await openDB(); // 确保数据库已打开
        const transaction = db.transaction([STORE_VOCABULARY], 'readonly');
        const store = transaction.objectStore(STORE_VOCABULARY);
        const getAllRequest = store.getAll();

        getAllRequest.onsuccess = () => {
          if (getAllRequest.result && getAllRequest.result.length > 0) {
            sendResponse({ status: 'success', data: getAllRequest.result });
          } else {
            sendResponse({ status: 'empty', data: [] });
          }
        };
        getAllRequest.onerror = (event) => {
          console.error("Error getting all vocabulary from IndexedDB:", event.target.error);
          sendResponse({ status: 'error', message: '读取数据库时出错: ' + event.target.error });
        };
      } catch (e) {
        console.error("Error in getAllVocabulary handler:", e);
        sendResponse({ status: 'error', message: '处理请求时出错: ' + e.message });
      }
    })();
    return true; // 表示我们将异步发送响应
  }

  if (request.type === "replaceAllVocabulary") {
    (async () => {
      try {
        if (!db) await openDB();
        const newVocabulary = request.data;
        if (!Array.isArray(newVocabulary)) {
          sendResponse({ status: 'error', message: '提供的数据不是有效的数组。' });
          return;
        }

        const transaction = db.transaction([STORE_VOCABULARY], 'readwrite');
        const store = transaction.objectStore(STORE_VOCABULARY);
        
        const clearRequest = store.clear(); // 清空对象存储

        clearRequest.onsuccess = () => {
          // 逐条添加新数据
          // 如果数据量很大，这个逐条添加可能会慢。
          // 可以考虑批量添加，但IndexedDB标准API没有直接的批量添加，
          // 通常是通过多次 put/add 实现。
          let itemsAdded = 0;
          if (newVocabulary.length === 0) { // 如果新数据为空数组
             transaction.oncomplete = () => { // 确保事务完成后再发送响应
                console.log("Vocabulary store cleared and 0 items added.");
                sendResponse({ status: 'success', count: 0 });
             };
             return;
          }

          newVocabulary.forEach((item, index) => {
            // 可选：在这里进行数据验证和转换，确保item符合存储结构
            const record = {
              ...item,
              bookId: normalizeBookId(item.bookId || item.book_id || DEFAULT_BOOK_ID)
            };
            const addRequest = store.add(record);
            addRequest.onsuccess = () => {
              itemsAdded++;
              if (itemsAdded === newVocabulary.length) {
                // 所有项都已尝试添加（成功或失败）
                // transaction.oncomplete 会在所有写操作完成后触发
              }
            };
            addRequest.onerror = (event) => {
              console.error(`Error adding item to vocabulary: ${item.word}`, event.target.error);
              // 你可以选择是否因为单个条目失败而停止整个过程
            };
          });
          
          transaction.oncomplete = () => {
            console.log(`Vocabulary store replaced. ${itemsAdded} items processed.`);
            sendResponse({ status: 'success', count: itemsAdded });
          };

          transaction.onerror = (event) => {
            console.error("Transaction error during replaceAllVocabulary:", event.target.error);
            sendResponse({ status: 'error', message: '数据库事务操作失败: ' + event.target.error });
          };
        };

        clearRequest.onerror = (event) => {
          console.error("Error clearing vocabulary store:", event.target.error);
          sendResponse({ status: 'error', message: '清空数据库时出错: ' + event.target.error });
        };

      } catch (e) {
        console.error("Error in replaceAllVocabulary handler:", e);
        sendResponse({ status: 'error', message: '处理替换请求时出错: ' + e.message });
      }
    })();
    return true; // 异步响应
  }
  
  // Handle other message types if any in the future
});

// 这个函数将在内容脚本的上下文中执行以访问剪贴板
function copyToClipboard(text) {
  navigator.clipboard.writeText(text).catch(err => {
    console.error('无法复制文本: ', err);
  });
}

// IndexedDB 初始化和操作函数
const DB_NAME = 'webAssistantDB';
const DB_VERSION = 2;
const STORE_USAGE_RECORDS = 'usageRecords';
const STORE_VOCABULARY = 'vocabulary_v2';
const LEGACY_STORE_VOCABULARY = 'vocabulary'; // v1
const DEFAULT_BOOK_ID = 1;

let db;

function normalizeBookId(raw) {
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return DEFAULT_BOOK_ID;
}

async function getActiveBookId() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['currentBookId'], (data) => {
      if (data && data.currentBookId) {
        resolve(normalizeBookId(data.currentBookId));
      } else {
        resolve(DEFAULT_BOOK_ID);
      }
    });
  });
}

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = (event) => {
      console.error("数据库错误: ", event.target.errorCode);
      reject(event.target.errorCode);
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      console.log("数据库已成功打开");
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const tempDb = event.target.result;
      console.log("数据库升级中...");
      const oldVersion = event.oldVersion || 0;

      if (!tempDb.objectStoreNames.contains(STORE_USAGE_RECORDS)) {
        tempDb.createObjectStore(STORE_USAGE_RECORDS, { keyPath: 'id', autoIncrement: true });
        console.log(`对象存储 '${STORE_USAGE_RECORDS}' 已创建`);
      }

      // v2: vocabulary store uses compound key [bookId, word]
      let vocabStore = tempDb.objectStoreNames.contains(STORE_VOCABULARY)
        ? event.target.transaction.objectStore(STORE_VOCABULARY)
        : tempDb.createObjectStore(STORE_VOCABULARY, { keyPath: ['bookId', 'word'] });
      if (!vocabStore.indexNames.contains('bookId')) {
        vocabStore.createIndex('bookId', 'bookId', { unique: false });
      }

      // Migrate legacy v1 store if present
      if (oldVersion < 2 && tempDb.objectStoreNames.contains(LEGACY_STORE_VOCABULARY)) {
        console.log('发现旧版词库，开始迁移到带 bookId 的存储');
        const legacyStore = event.target.transaction.objectStore(LEGACY_STORE_VOCABULARY);
        const getAllReq = legacyStore.getAll();
        getAllReq.onsuccess = () => {
          const legacyWords = getAllReq.result || [];
          legacyWords.forEach((item) => {
            const migrated = {
              ...item,
              bookId: normalizeBookId(item.bookId || item.book_id),
            };
            try {
              vocabStore.put(migrated);
            } catch (err) {
              console.warn('迁移单词失败，已跳过', migrated.word, err);
            }
          });
          console.log(`已迁移 ${legacyWords.length} 条词汇记录`);
          tempDb.deleteObjectStore(LEGACY_STORE_VOCABULARY);
        };
        getAllReq.onerror = (e) => console.error('迁移旧版词库失败', e?.target?.error);
      }
    };
  });
}

// 在 service worker 启动时初始化数据库
initDB().catch(err => console.error("数据库初始化失败: ", err));

// 后续添加记录函数
async function addUsageRecord(action, textSnippet) {
  if (!db) {
    console.error("数据库未初始化，无法记录使用情况。");
    await initDB(); // 尝试重新初始化
    if (!db) return;
  }
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_USAGE_RECORDS], 'readwrite');
    const store = transaction.objectStore(STORE_USAGE_RECORDS);
    const record = {
      action: action, // 'translate', 'summarize', 'copy', 'addWord'
      textSnippet: textSnippet, // 选中的文本片段
      timestamp: new Date().toISOString()
    };
    const request = store.add(record);
    request.onsuccess = () => {
      console.log("使用记录已添加: ", record);
      resolve(request.result);
    };
    request.onerror = (event) => {
      console.error("添加使用记录失败: ", event.target.errorCode);
      reject(event.target.errorCode);
    };
  });
}

async function addVocabularyWord(word, definition = '', exampleSentence = '', options = {}) {
  if (!db) {
    console.error("数据库未初始化，无法添加单词。");
    await initDB(); 
    if (!db) return Promise.reject("DB not initialized after attempt.");
  }

  const resolvedBookId = options.bookId ? normalizeBookId(options.bookId) : await getActiveBookId();
  
  // 如果没有提供定义和例句，则自动获取翻译
  let finalDefinition = definition;
  let finalExampleSentence = exampleSentence;
  
  if (!definition && !exampleSentence) {
    try {
      const translatedText = await fetchRealTranslation(word);
      if (translatedText && !translatedText.startsWith("[翻译失败")) {
        finalDefinition = translatedText;
        // 获取例句
        const example = await fetchWordExample(word, finalDefinition);
        finalExampleSentence = example.english;
      }
    } catch (error) {
      console.error("获取翻译或例句失败:", error);
    }
  }
  
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_VOCABULARY], 'readwrite');
    const store = transaction.objectStore(STORE_VOCABULARY);
    
    const now = new Date();
    // const tomorrow = new Date(now);
    // tomorrow.setDate(now.getDate() + 1); // Initial review next day - CHANGED

    const entry = {
      word: word,
      bookId: resolvedBookId,
      definition: finalDefinition, 
      exampleSentence: finalExampleSentence, 
      addedDate: now.toISOString(),
      updated_at: now.toISOString(),
      reviewCount: 0,
      lastReviewDate: null,
      nextReviewDate: now.toISOString(), 
      easinessFactor: 2.5, 
      interval: 0,
      consecutiveCorrectAnswers: 0
    };
    const request = store.add(entry);
    request.onsuccess = () => {
      console.log("单词已添加到词汇表 (立即复习): ", entry);
      CloudSync.enqueueWord(entry).catch(err => console.warn("云端队列添加失败，将稍后重试", err));
      resolve(request.result);
    };
    request.onerror = (event) => {
      console.error("添加单词失败: ", event.target.error.name, event.target.error.message);
      if (event.target.error.name === 'ConstraintError') {
        console.warn(`单词 '${word}' 已存在于词汇表中。`);
        resolve(null); 
      } else {
        reject(event.target.error);
      }
    };
  });
}

async function fetchRealTranslation(text) {
  // Simple language detection heuristic
  const containsChinese = /[\u4e00-\u9fa5]/.test(text);
  let sourceLang, targetLang;

  if (containsChinese) {
    sourceLang = 'zh-CN';
    targetLang = 'en';
  } else {
    sourceLang = 'en';
    targetLang = 'zh-CN';
  }

  const langPair = `${sourceLang}|${targetLang}`;
  // Optional: Provide your email for a higher request limit from MyMemory
  await loadAIConfig();
  const emailForMyMemory = aiConfig.translationEmail || '';
  const emailQuery = emailForMyMemory ? `&de=${encodeURIComponent(emailForMyMemory)}` : '';
  const apiUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${langPair}${emailQuery}`;

  console.log(`Fetching translation for: "${text.substring(0,30)}..." from ${sourceLang} to ${targetLang}`);

  try {
    const response = await fetch(apiUrl);
    if (!response.ok) {
      throw new Error(`API request failed with status ${response.status}: ${response.statusText}`);
    }
    const data = await response.json();
    if (data.responseStatus !== 200) {
        // Sometimes MyMemory returns 200 OK HTTP status but an internal error status in JSON
        throw new Error(`MyMemory API error: ${data.responseDetails || data.responseStatus}`);
    }
    if (data.responseData && data.responseData.translatedText) {
      return data.responseData.translatedText;
    } else {
      throw new Error("Translated text not found in API response.");
    }
  } catch (error) {
    console.error("Translation API error:", error);
    return `[翻译失败: ${error.message}]`; // Return an error message
  }
}

// 新增函数：获取单词的例句
async function fetchWordExample(word, translation) {
  await loadAIConfig();
  const DEEPSEEK_API_KEY = aiConfig.deepseekKey;
  if (!DEEPSEEK_API_KEY || DEEPSEEK_API_KEY.startsWith("sk-") === false) {
    return {
      english: `This is an example sentence for "${word}".`,
      chinese: `这是"${word}"的例句。`
    };
  }
  // 使用 DeepSeek API 来生成例句
  const prompt = `请为单词 "${word}" (翻译: "${translation}") 生成一个自然的英文例句，并提供对应的中文翻译。请按以下格式返回：
英文例句: [英文句子]
中文翻译: [中文翻译]`;

  const payload = {
    model: "deepseek-chat",
    messages: [
      { role: "user", content: prompt }
    ],
  };

  console.log("Fetching example sentence for:", word);

  try {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({})); 
      throw new Error(`API request failed with status ${response.status}: ${response.statusText}. Details: ${JSON.stringify(errorData)}`);
    }

    const data = await response.json();

    if (data.choices && data.choices.length > 0 && data.choices[0].message && data.choices[0].message.content) {
      const content = data.choices[0].message.content.trim();
      
      // 解析返回的内容，提取例句
      const englishMatch = content.match(/英文例句:\s*(.+)/);
      const chineseMatch = content.match(/中文翻译:\s*(.+)/);
      
      if (englishMatch && chineseMatch) {
        return {
          english: englishMatch[1].trim(),
          chinese: chineseMatch[1].trim()
        };
      } else {
        // 如果格式不匹配，返回原始内容
        return {
          english: content,
          chinese: translation
        };
      }
    } else {
      throw new Error("未能从API响应中找到例句内容。");
    }
  } catch (error) {
    console.error("DeepSeek Example API error:", error);
    // 返回默认例句
    return {
      english: `This is an example sentence for "${word}".`,
      chinese: `这是"${word}"的例句。`
    };
  }
}

async function fetchDeepSeekSummary(text) {
  await loadAIConfig();
  const DEEPSEEK_API_KEY = aiConfig.deepseekKey;
  if (!DEEPSEEK_API_KEY || DEEPSEEK_API_KEY.startsWith("sk-") === false) { 
    console.warn("DeepSeek API Key not configured or is invalid. It should start with 'sk-'. Returning mock summary.");
    return "[未配置 DeepSeek 密钥 - 返回模拟总结]: " + text.substring(0, 70) + "...";
  }

  const apiUrl = "https://api.deepseek.com/chat/completions";
  const prompt = `请帮我简明扼要地总结以下文本内容，专注于核心观点，字数控制在100字以内：\n\n${text}`;

  const payload = {
    model: "deepseek-chat",
    messages: [
      { role: "user", content: prompt }
    ],
  };

  console.log("Fetching DeepSeek summary for:", text.substring(0, 50) + "...");

  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({})); 
      throw new Error(`API request failed with status ${response.status}: ${response.statusText}. Details: ${JSON.stringify(errorData)}`);
    }

    const data = await response.json();

    if (data.choices && data.choices.length > 0 && data.choices[0].message && data.choices[0].message.content) {
      return data.choices[0].message.content.trim();
    } else {
      console.error("Unexpected response structure from DeepSeek API:", data);
      throw new Error("未能从API响应中找到总结内容。");
    }
  } catch (error) {
    console.error("DeepSeek Summary API error:", error);
    return `[总结失败: ${error.message}]`;
  }
}

// Ensure DEEPSEEK_API_KEY is defined
// const DEEPSEEK_API_KEY = "YOUR_API_KEY"; // Replace with your actual key if not already done

// Function to handle showing result modal (extracted for reusability)
async function showOperationResult(tabId, operationType, originalText, processedText, isError = false) {
  let modalTitle;
  if (isError) {
    modalTitle = operationType === 'translation' ? "翻译失败" : "总结失败";
  } else {
    modalTitle = operationType === 'translation' ? "翻译结果" : "总结结果";
  }
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: "showResultModal",
      modalTitle: modalTitle,
      originalText: originalText,
      processedText: processedText,
      isError: isError,
      operationType: operationType
    });
  } catch (error) {
    console.error("Error sending message to content script:", error, "Tab ID:", tabId);
    // Fallback notification if content script is not available or fails
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: modalTitle,
      message: isError ? processedText : `原文: ${originalText.substring(0, 30)}...
${operationType === 'translation' ? '译文' : '总结'}: ${processedText.substring(0, 50)}...`
    });
  }
}

// --- REVISED Message Listener for POPUP and CONTENT SCRIPT (Floating Menu) ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    let tabIdToRespond = sender.tab ? sender.tab.id : null;
    // If message is from popup and doesn't have tab context, try to get active tab.
    if (!tabIdToRespond && sender.origin && sender.origin.startsWith(chrome.runtime.getURL(''))) { // Check if from extension
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab) tabIdToRespond = activeTab.id;
    }

    if (!tabIdToRespond && (request.type === "translateText" || request.type === "summarizeText" || request.type === "addWordToVocab")) {
        console.error("BG: Could not determine tab ID to respond for content script message type:", request.type);
        sendResponse({ status: "error", message: "Could not determine target tab." });
        return; // Important to return here
    }

    // Handling for messages from Floating Menu (content.js)
    if (request.type === "translateText" && request.text && request.source === "floatingMenu") {
      console.log("BG: Received translateText from floating menu:", request.text);
      const translationResult = await fetchRealTranslation(request.text);
      if (translationResult && !translationResult.startsWith("[翻译失败")) {
        showOperationResult(tabIdToRespond, 'translation', request.text, translationResult);
        await addUsageRecord("translate_float_menu", request.text.substring(0,100));
        sendResponse({status: "translation_processed"});
      } else {
        showOperationResult(tabIdToRespond, 'translation', request.text, translationResult || "翻译API未返回结果", true);
        await addUsageRecord("translate_float_menu_fail", request.text.substring(0,100));
        sendResponse({status: "error", message: translationResult});
      }
    } else if (request.type === "summarizeText" && request.text && request.source === "floatingMenu") {
      console.log("BG: Received summarizeText from floating menu:", request.text);
      const summaryResult = await fetchDeepSeekSummary(request.text);
      if (summaryResult && !summaryResult.startsWith("[总结失败") && !summaryResult.startsWith("[DeepSeek API 密钥")) {
        showOperationResult(tabIdToRespond, 'summary', request.text, summaryResult);
        await addUsageRecord("summarize_float_menu", request.text.substring(0,100));
        sendResponse({status: "summary_processed"});
      } else {
        showOperationResult(tabIdToRespond, 'summary', request.text, summaryResult || "总结API未返回结果", true);
        await addUsageRecord("summarize_float_menu_fail", request.text.substring(0,100));
        sendResponse({status: "error", message: summaryResult});
      }
    } else if (request.type === "addWordToVocab" && request.text && request.source === "floatingMenu") {
      console.log("BG: Received addWordToVocab from floating menu:", request.text);
      const addResult = await addVocabularyWord(request.text.trim());
      if (addResult === null) {
        showOperationResult(tabIdToRespond, 'addWord', request.text, `单词 '${request.text.trim()}' 已存在`, false); // Show info as non-error
        sendResponse({status: "exists"});
      } else if (addResult) {
        showOperationResult(tabIdToRespond, 'addWord', request.text, `单词 '${request.text.trim()}' 已添加!`, false);
        await addUsageRecord("addWord_float_menu", request.text.trim().substring(0,100));
        sendResponse({status: "success"});
      } else {
        showOperationResult(tabIdToRespond, 'addWord', request.text, "添加单词失败 (数据库错误)", true);
        sendResponse({status: "error"});
      }
    }
    // Handling for messages from POPUP (original logic adapted)
    else if (request.type === "popup_翻译" && request.text) {
      const originalText = request.text;
      const translatedText = await fetchRealTranslation(originalText);
      let responseStatus = 'success';
      let responseMessage = translatedText;
      let opDataForPopup = null;

      if (translatedText && !translatedText.startsWith("[翻译失败")) {
        opDataForPopup = { type: "翻译 (Popup)", originalText: originalText.substring(0, 100), resultText: translatedText, timestamp: new Date().toISOString() };
      } else {
        responseStatus = 'error';
        responseMessage = translatedText || "未能获取翻译结果。";
      }
      if (opDataForPopup) chrome.storage.local.set({ lastOperation: opDataForPopup });
      await addUsageRecord("translate_popup", originalText.substring(0, 100));
      sendResponse({ status: responseStatus, message: responseMessage, data: opDataForPopup });
      // Optionally, also show modal from popup translation if tabId is known
      if (tabIdToRespond) showOperationResult(tabIdToRespond, 'translation', originalText, responseMessage, responseStatus === 'error');

    } else if (request.type === "popup_总结" && request.text) {
      const originalText = request.text;
      const summarizedText = await fetchDeepSeekSummary(originalText); 
      let opDataForPopup = null;
      let responseStatus = 'success';
      let responseMessage = summarizedText;

      if (summarizedText && !summarizedText.startsWith("[总结失败") && !summarizedText.startsWith("[DeepSeek API 密钥")) {
        opDataForPopup = { type: "总结 (DeepSeek/Popup)", originalText: originalText.substring(0, 100), resultText: summarizedText, timestamp: new Date().toISOString() };
      } else {
         responseStatus = 'error';
         responseMessage = summarizedText || "未能获取总结结果。";
      }
      if (opDataForPopup) chrome.storage.local.set({ lastOperation: opDataForPopup });
      await addUsageRecord("summarize_deepseek_popup", originalText.substring(0, 100));
      sendResponse({ status: responseStatus, message: responseMessage, data: opDataForPopup });
      if (tabIdToRespond) showOperationResult(tabIdToRespond, 'summary', originalText, responseMessage, responseStatus === 'error');

    } else if (request.type === "popup_addWord" && request.text) {
      const wordToAdd = request.text.trim();
      const addResult = await addVocabularyWord(wordToAdd, '', '', { bookId: request.bookId });
      if (addResult === null) {
        sendResponse({ status: 'exists', message: `单词 '${wordToAdd}' 已存在。` });
      } else if (addResult) {
        await addUsageRecord("addWord_popup", wordToAdd);
        sendResponse({ status: 'success', message: `单词 '${wordToAdd}' 已添加。` });
      } else {
        sendResponse({ status: 'error', message: '添加单词时发生未知错误。' });
      }
    } else if (request.type === "getWordsForReview") {
      console.log("BG: Received getWordsForReview request from popup");
      const words = await getWordsForReview(request.limit || 5, request.bookId);
      sendResponse({ status: "success", words: words });
    } else if (request.type === "updateWordReview" && request.word && request.feedback) {
      console.log(`BG: Received updateWordReview for '${request.word}', feedback: ${request.feedback}`);
      try {
        const updatedWord = await updateWordReviewStatus(request.word, request.feedback, request.bookId);
        sendResponse({ status: "success", updatedWord: updatedWord });
      } catch (error) {
        console.error("BG: Failed to update word review:", error);
        sendResponse({ status: "error", message: error.toString() });
      }
    } else if (request.type === "cloud_login" && request.credentials) {
      try {
        await ApiClient.login({
          username: request.credentials.username,
          password: request.credentials.password,
          base: request.baseUrl
        });
        const status = await CloudSync.getStatus();
        sendResponse({ status: "success", data: status });
      } catch (error) {
        console.error("BG: Cloud login failed:", error);
        sendResponse({ status: "error", message: error.message || "云端登录失败" });
      }
    } else if (request.type === "cloud_logout") {
      try {
        await ApiClient.clearToken();
        await CloudSync.clearQueue();
        const status = await CloudSync.getStatus();
        sendResponse({ status: "success", data: status });
      } catch (error) {
        console.error("BG: Cloud logout failed:", error);
        sendResponse({ status: "error", message: error.message || "注销失败" });
      }
    } else if (request.type === "cloud_register" && request.credentials) {
      try {
        const resp = await ApiClient.register({
          username: request.credentials.username,
          password: request.credentials.password,
          base: request.baseUrl
        });
        sendResponse({ status: "success", data: resp });
      } catch (error) {
        console.error("BG: Cloud register failed:", error);
        sendResponse({ status: "error", message: error.message || "注册失败" });
      }
    } else if (request.type === "cloud_status") {
      try {
        const status = await CloudSync.getStatus();
        sendResponse({ status: "success", data: status });
      } catch (error) {
        sendResponse({ status: "error", message: error.message || "获取状态失败" });
      }
    } else if (request.type === "admin_db_html") {
      try {
        const htmlText = await ApiClient.request('/admin/db', {
          method: 'GET',
          headers: { 'Accept': 'text/html' }
        });
        const htmlString = typeof htmlText === 'string' ? htmlText : JSON.stringify(htmlText);
        sendResponse({ status: "success", html: htmlString });
      } catch (error) {
        console.error("BG: Fetch admin db failed:", error);
        sendResponse({ status: "error", message: error.message || "获取失败" });
      }
    } else if (request.type === "cloud_sync_now") {
      try {
        await CloudSync.flushQueue({ force: true });
        const status = await CloudSync.getStatus();
        sendResponse({ status: "success", data: status });
      } catch (error) {
        sendResponse({ status: "error", message: error.message || "同步失败" });
      }
    } else if (request.type === "cloud_queue") {
      try {
        const queueSnapshot = CloudSync.getQueueSnapshot();
        sendResponse({ status: "success", data: queueSnapshot });
      } catch (error) {
        sendResponse({ status: "error", message: error.message || "获取队列失败" });
      }
    } else if (request.type === "cloud_clear_queue") {
      try {
        await CloudSync.clearQueue();
        const status = await CloudSync.getStatus();
        sendResponse({ status: "success", data: status });
      } catch (error) {
        sendResponse({ status: "error", message: error.message || "清空队列失败" });
      }
    } else if (request.type === "cloud_fetch_words") {
      try {
        const params = request.params || {};
        if (!params.book_id && !params.bookId) {
          params.book_id = await getActiveBookId();
        }
        const response = await ApiClient.fetchWords(params);
        const words = response?.data || [];
        sendResponse({ status: "success", data: words, count: words.length });
      } catch (error) {
        console.error("BG: Cloud fetch words failed:", error);
        sendResponse({ status: "error", message: error.message || "拉取词库失败" });
      }
    } else if (request.type === "cloud_merge_words") {
      try {
        const cloudWords = request.words || [];
        const result = await mergeCloudWordsToLocal(
          cloudWords, 
          request.strategy || "timestamp_based", 
          request.targetBookId || null, 
          request.deleteMissing === true
        );
        sendResponse({ 
          status: "success", 
          data: { 
            merged: result.merged, 
            count: result.merged.length,
            stats: result.stats
          } 
        });
      } catch (error) {
        console.error("BG: Cloud merge words failed:", error);
        sendResponse({ status: "error", message: error.message || "合并词库失败" });
      }
    } else if (request.type === "cloud_pull_words") {
      try {
        const params = request.params || {};
        if (!params.book_id && !params.bookId) {
          params.book_id = await getActiveBookId();
        }
        const strategy = request.strategy || "timestamp_based";
        const deleteMissing = request.deleteMissing !== false; // 默认删除本地不存在的
        
        // 拉取云端词库（支持 share_code 或 book_id）
        const useShared = params.share_code || params.shareCode;
        const response = useShared ? await ApiClient.fetchSharedWords(params) : await ApiClient.fetchWords(params);
        const cloudWords = response?.data || [];
        
        if (cloudWords.length === 0) {
          sendResponse({ status: "success", data: { merged: [], count: 0, stats: { added: 0, updated: 0, skipped: 0, errors: 0, deleted: 0 }, message: "云端词库为空" } });
          return;
        }
        
        // 自动合并到本地
        const result = await mergeCloudWordsToLocal(cloudWords, strategy, params.book_id || params.bookId, deleteMissing);
        console.log(`BG: Pulled and merged ${result.merged.length} words from cloud`);
        sendResponse({ 
          status: "success", 
          data: { 
            merged: result.merged, 
            count: result.merged.length, 
            pulled: cloudWords.length,
            stats: result.stats
          } 
        });
      } catch (error) {
        console.error("BG: Cloud pull words failed:", error);
        sendResponse({ status: "error", message: error.message || "拉取词库失败" });
      }
    } else if (request.type === "batch_import_words") {
      try {
        const wordsArray = request.words || [];
        const strategy = request.strategy || "merge_smart";
        
        if (!Array.isArray(wordsArray) || wordsArray.length === 0) {
          sendResponse({ status: "error", message: "提供的数据不是有效的数组或为空" });
          return;
        }
        
        // 转换为云端格式（兼容本地格式）
        const cloudWords = wordsArray.map(item => ({
          word: item.word || '',
          book_id: normalizeBookId(item.bookId || item.book_id || DEFAULT_BOOK_ID),
          meaning: item.definition || item.meaning || '',
          examples: item.exampleSentence ? [item.exampleSentence] : (item.examples || []),
          metadata: {
            addedDate: item.addedDate || new Date().toISOString(),
            reviewCount: item.reviewCount || 0,
            lastReviewDate: item.lastReviewDate || null,
            nextReviewDate: item.nextReviewDate || new Date().toISOString(),
            easinessFactor: item.easinessFactor || 2.5,
            interval: item.interval || 0,
            consecutiveCorrectAnswers: item.consecutiveCorrectAnswers || 0
          },
          updated_at: item.lastReviewDate || item.addedDate || new Date().toISOString()
        }));
        
        // 使用合并函数处理（支持智能合并，不会覆盖已有数据）
        const result = await mergeCloudWordsToLocal(cloudWords, strategy);
        console.log(`BG: Batch imported ${result.merged.length} words (strategy: ${strategy})`);
        sendResponse({ 
          status: "success", 
          data: { 
            merged: result.merged, 
            count: result.merged.length,
            stats: result.stats
          } 
        });
      } catch (error) {
        console.error("BG: Batch import words failed:", error);
        sendResponse({ status: "error", message: error.message || "批量导入失败" });
      }
    } else if (request.type === "cloud_list_books") {
      try {
        const response = await ApiClient.fetchWordBooks();
        const books = response?.data || [];
        sendResponse({ status: "success", data: books });
      } catch (error) {
        console.error("BG: Cloud list books failed:", error);
        sendResponse({ status: "error", message: error.message || "获取词库列表失败" });
      }
    } else if (request.type === "cloud_fetch_shared") {
      try {
        const params = request.params || {};
        const resp = await ApiClient.fetchSharedWords(params);
        sendResponse({ status: "success", data: resp.data || [], count: (resp.data || []).length });
      } catch (error) {
        console.error("BG: Cloud fetch shared failed:", error);
        sendResponse({ status: "error", message: error.message || "拉取共享词库失败" });
      }
    } else if (request.type === "cloud_create_book" && request.name) {
      try {
        const response = await ApiClient.createWordBook(request.name);
        sendResponse({ status: "success", data: response.data });
      } catch (error) {
        console.error("BG: Cloud create book failed:", error);
        sendResponse({ status: "error", message: error.message || "创建词库失败" });
      }
    } else if (request.type === "cloud_rename_book" && request.bookId && request.newName) {
      try {
        const response = await ApiClient.updateWordBook(request.bookId, request.newName);
        sendResponse({ status: "success", data: response.data });
      } catch (error) {
        console.error("BG: Cloud rename book failed:", error);
        sendResponse({ status: "error", message: error.message || "重命名词库失败" });
      }
    } else if (request.type === "cloud_delete_book" && request.bookId) {
      try {
        const response = await ApiClient.deleteWordBook(request.bookId);
        sendResponse({ status: "success", data: response.data });
      } catch (error) {
        console.error("BG: Cloud delete book failed:", error);
        sendResponse({ status: "error", message: error.message || "删除词库失败" });
      }
    } else if (request.type === "delete_word" && request.word) {
      try {
        await deleteWordFromDB(request.word, request.bookId);
        sendResponse({ status: "success", message: `单词 "${request.word}" 已删除` });
      } catch (error) {
        console.error("BG: Delete word failed:", error);
        sendResponse({ status: "error", message: error.message || "删除单词失败" });
      }
    } else if (request.type === "cloud_update_word" && request.word && request.bookId) {
      try {
        const payload = {
          book_id: request.bookId,
          word: request.word,
          meaning: request.meaning || '',
          examples: request.examples || [],
          metadata: request.metadata || {}
        };
        const resp = await ApiClient.updateWord(payload);
        sendResponse({ status: "success", data: resp });
      } catch (error) {
        console.error("BG: Cloud update word failed:", error);
        sendResponse({ status: "error", message: error.message || "云端更新失败" });
      }
    } else if (request.type === "cloud_delete_word" && request.word && request.bookId) {
      try {
        const resp = await ApiClient.deleteWord({ book_id: request.bookId, word: request.word });
        // 云端删除成功后自动拉取当前词库以同步本地，并删除缺失的单词
        try {
          await ApiClient.fetchWords({ book_id: request.bookId }).then(response => {
            const cloudWords = response?.data || [];
            // 启用删除缺失单词功能，确保本地与云端一致
            return mergeCloudWordsToLocal(cloudWords, "server_wins", request.bookId, true);
          });
          console.log(`BG: Auto-pulled and synced words after cloud delete for book ${request.bookId}`);
        } catch (pullError) {
          console.warn("BG: Auto-pull after cloud delete failed, but delete operation succeeded:", pullError);
        }
        sendResponse({ status: "success", data: resp });
      } catch (error) {
        console.error("BG: Cloud delete word failed:", error);
        sendResponse({ status: "error", message: error.message || "云端删除失败" });
      }
    } else {
      // If the message type is not recognized by this async IIFE, 
      // and not handled by other potential synchronous listeners outside this IIFE,
      // you might want to send a generic response or log it.
      // However, to prevent "message port closed before a response was received" errors,
      // only call sendResponse if you intend to handle this specific message type.
      // If this is the *only* listener, unknown types will just be ignored by this part.
      // console.log("BG: Unhandled message type or no async action taken:", request.type);
    }
  })();
  return true; // Crucial for asynchronous sendResponse
});

// --- REVISED Context Menu Click Handling ---
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) {
    console.error("BG: Tab information is missing for context menu action.");
    // Attempt to get current active tab as a fallback
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab || !activeTab.id) {
        console.error("BG: Could not determine active tab for context menu action.");
        return;
    }
    tab = activeTab; // Use active tab if original tab info was insufficient
  }

  const selection = info.selectionText;
  let lastOpData = null; // For chrome.storage.local.set({ lastOperation: ...});

  if (info.menuItemId === "copyText" && selection) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: copyToClipboard, // Assumes copyToClipboard is defined elsewhere in your BG script
        args: [selection]
      });
      console.log("BG: Text copied via context menu.");
      await addUsageRecord("copy_context_menu", selection.substring(0, 100));
      // No modal for copy, but maybe a small, temporary notification if desired (not implemented here)
    } catch (err) {
      console.error("BG: Copying failed via context menu:", err);
    }
  } else if (info.menuItemId === "translateText" && selection) {
    console.log("BG: Context menu translate triggered for:", selection.substring(0,50));
    const translatedText = await fetchRealTranslation(selection);
    if (translatedText && !translatedText.startsWith("[翻译失败")) {
      showOperationResult(tab.id, 'translation', selection, translatedText);
      lastOpData = { type: "翻译 (ContextMenu)", originalText: selection.substring(0, 100), resultText: translatedText, timestamp: new Date().toISOString() };
      await addUsageRecord("translate_context_menu", selection.substring(0,100));
    } else {
      showOperationResult(tab.id, 'translation', selection, translatedText || "翻译API未返回结果", true);
      await addUsageRecord("translate_context_menu_fail", selection.substring(0,100));
    }
  } else if (info.menuItemId === "summarizeText" && selection) {
    console.log("BG: Context menu summarize triggered for:", selection.substring(0,50));
    const summarizedText = await fetchDeepSeekSummary(selection);
    if (summarizedText && !summarizedText.startsWith("[总结失败") && !summarizedText.startsWith("[DeepSeek API 密钥")) {
      showOperationResult(tab.id, 'summary', selection, summarizedText);
      lastOpData = { type: "总结 (ContextMenu)", originalText: selection.substring(0, 100), resultText: summarizedText, timestamp: new Date().toISOString() };
      await addUsageRecord("summarize_context_menu", selection.substring(0,100));
    } else {
      showOperationResult(tab.id, 'summary', selection, summarizedText || "总结API未返回结果", true);
      await addUsageRecord("summarize_context_menu_fail", selection.substring(0,100));
    }
  } else if (info.menuItemId === "addWord" && selection) {
    console.log("BG: Context menu addWord triggered for:", selection.trim());
    const wordToAdd = selection.trim();
    const addResult = await addVocabularyWord(wordToAdd);
    if (addResult === null) {
      showOperationResult(tab.id, 'addWord', wordToAdd, `单词 '${wordToAdd}' 已存在.`, false); // Non-error info
    } else if (addResult) {
      showOperationResult(tab.id, 'addWord', wordToAdd, `单词 '${wordToAdd}' 已添加!`, false);
      lastOpData = { type: "记单词 (ContextMenu)", originalText: wordToAdd, resultText: "已添加", timestamp: new Date().toISOString() };
      await addUsageRecord("addWord_context_menu", wordToAdd.substring(0,100));
    } else {
      showOperationResult(tab.id, 'addWord', wordToAdd, "添加单词失败 (数据库错误).", true);
    }
  }

  if (lastOpData) {
    chrome.storage.local.set({ lastOperation: lastOpData }, () => {
      console.log("BG: Last context menu operation saved: ", lastOpData.type);
    });
  }
});

console.log("智能网页助手 background script fully loaded and listeners attached.");

async function getWordsForReview(limit = 5, bookId) {
  if (!db) {
    console.error("BG: Database not initialized for getWordsForReview.");
    await initDB();
    if(!db) return Promise.resolve([]); // Resolve with empty array on DB fail
  }
  const targetBookId = bookId ? normalizeBookId(bookId) : await getActiveBookId();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_VOCABULARY], 'readonly');
    const store = transaction.objectStore(STORE_VOCABULARY);
    const allEligibleWords = [];
    const nowISO = new Date().toISOString();

    let request;
    try {
      const index = store.index('bookId');
      request = index.openCursor(IDBKeyRange.only(targetBookId));
    } catch (err) {
      console.warn('bookId 索引不可用，回退到全表扫描', err);
      request = store.openCursor();
    }

    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        const word = cursor.value;
        const matchesBook = (word.bookId || DEFAULT_BOOK_ID) === targetBookId;
        if (matchesBook && word.nextReviewDate && word.nextReviewDate <= nowISO) {
          allEligibleWords.push(word);
        }
        cursor.continue();
      } else {
        // Sort due words by their nextReviewDate (earliest first)
        allEligibleWords.sort((a, b) => new Date(a.nextReviewDate).getTime() - new Date(b.nextReviewDate).getTime());
        
        // If not enough due words, we could fetch some new/least reviewed words as a secondary strategy
        // For now, just return the due words up to the limit
        resolve(allEligibleWords.slice(0, limit));
      }
    };
    request.onerror = (event) => {
      console.error("BG: Error fetching words for review with cursor:", event.target.error);
      reject(event.target.error);
    };
  });
}

async function updateWordReviewStatus(word, feedback, bookId) {
  if (!db) {
    console.error("BG: Database not initialized for updateWordReviewStatus.");
    await initDB();
    if(!db) return Promise.reject("DB not initialized after attempt.");
  }
  const targetBookId = bookId ? normalizeBookId(bookId) : await getActiveBookId();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_VOCABULARY], 'readwrite');
    const store = transaction.objectStore(STORE_VOCABULARY);
    const getRequest = store.get([targetBookId, word]);

    getRequest.onsuccess = (event) => {
      let record = event.target.result;
      if (record) {
        record.bookId = targetBookId;
        record.reviewCount = (record.reviewCount || 0) + 1;
        record.lastReviewDate = new Date().toISOString();
        record.updated_at = record.lastReviewDate;

        // Enhanced SM2-like logic for interval calculation
        // Feedback quality: hard (0-2), medium (3), easy (4-5)
        // Map our buttons: hard -> q=0, medium -> q=3, easy -> q=5
        let quality = 0;
        if (feedback === 'easy') quality = 5;
        else if (feedback === 'medium') quality = 3;
        else if (feedback === 'hard') quality = 0;

        // Update easiness factor (EF)
        // EF' = EF + [0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)]
        // Clamp EF between 1.3 and 2.5
        record.easinessFactor = record.easinessFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
        if (record.easinessFactor < 1.3) record.easinessFactor = 1.3;
        // Allow EF to grow beyond 2.5 for very well-known words
        if (record.easinessFactor > 3.0) record.easinessFactor = 3.0;

        if (quality < 3) { // Failed recall (hard)
          // Reset interval to 1 day for failed recall
          record.interval = 1;
          record.consecutiveCorrectAnswers = 0;
        } else { // Correct recall (medium or easy)
          record.consecutiveCorrectAnswers = (record.consecutiveCorrectAnswers || 0) + 1;
          
          // Calculate new interval based on SM2 algorithm
          if (record.interval === 0) { // First review after learning
            record.interval = 1;
          } else if (record.interval === 1) { // Second review
            record.interval = 6;
          } else {
            // For subsequent reviews, multiply by EF
            record.interval = Math.ceil(record.interval * record.easinessFactor);
          }
        }

        // Ensure interval is at least 1 day
        if (record.interval < 1) record.interval = 1;
        // Max interval (e.g., 1 year)
        if (record.interval > 365) record.interval = 365;

        const nextReview = new Date();
        nextReview.setDate(nextReview.getDate() + record.interval);
        record.nextReviewDate = nextReview.toISOString();

        const updateRequest = store.put(record);
        updateRequest.onsuccess = () => {
          console.log(`BG: Word '${word}' SRS updated. Interval: ${record.interval}d, EF: ${record.easinessFactor.toFixed(2)}, Next: ${record.nextReviewDate}`);
          // 将复习后的最新数据入队同步云端（时间戳随 lastReviewDate 更新）
          record.bookId = record.bookId || targetBookId;
          CloudSync.enqueueWord(record).catch(err => console.warn("BG: enqueue updated review word failed", err));
          resolve(record);
        };
        updateRequest.onerror = (event) => {
          console.error("BG: Error updating word SRS data:", event.target.error);
          reject(event.target.error);
        };
      } else {
        console.warn(`BG: Word '${word}' not found for review update.`);
        reject("Word not found");
      }
    };
    getRequest.onerror = (event) => {
      console.error("BG: Error fetching word for review update:", event.target.error);
      reject(event.target.error);
    };
  });
}

// 从数据库中删除单词
async function deleteWordFromDB(word, bookId) {
  if (!db) {
    console.error("BG: Database not initialized for deleteWordFromDB.");
    await initDB();
    if (!db) return Promise.reject("DB not initialized after attempt.");
  }
  const targetBookId = bookId ? normalizeBookId(bookId) : await getActiveBookId();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_VOCABULARY], 'readwrite');
    const store = transaction.objectStore(STORE_VOCABULARY);
    const request = store.delete([targetBookId, word]);

    request.onsuccess = () => {
      console.log(`BG: Word '${word}' deleted successfully`);
      // 云端删除入队
      CloudSync.enqueueDeleteWord({ bookId: targetBookId, word })
        .catch(err => console.warn("云端删除入队失败，将稍后重试", err))
        .finally(() => resolve(true));
    };

    request.onerror = (event) => {
      console.error(`BG: Error deleting word '${word}':`, event.target.error);
      reject(event.target.error);
    };
  });
}

// 合并云端词库到本地 IndexedDB（支持多种冲突策略）
async function mergeCloudWordsToLocal(cloudWords, strategy = "timestamp_based", targetBookId = null, deleteMissing = false) {
  if (!db) {
    console.error("BG: Database not initialized for mergeCloudWordsToLocal.");
    await initDB();
    if (!db) return Promise.reject("DB not initialized after attempt.");
  }

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_VOCABULARY], 'readwrite');
    const store = transaction.objectStore(STORE_VOCABULARY);
    const merged = [];
    const stats = { added: 0, updated: 0, skipped: 0, errors: 0, deleted: 0 };
    let processed = 0;
    const total = cloudWords.length;

    // 如果启用删除缺失单词功能，先获取本地所有单词用于比较
    let localWordsInTargetBook = [];
    if (deleteMissing && targetBookId) {
      const targetBookIdNormalized = normalizeBookId(targetBookId);
      const index = store.index('bookId');
      const getAllRequest = index.getAll(IDBKeyRange.only(targetBookIdNormalized));
      
      getAllRequest.onsuccess = () => {
        localWordsInTargetBook = getAllRequest.result || [];
        processCloudWords();
      };
      getAllRequest.onerror = (event) => {
        console.error("BG: Error getting local words for deletion check:", event.target.error);
        processCloudWords();
      };
    } else {
      processCloudWords();
    }

    function processCloudWords() {
      if (total === 0) {
        // 如果云端词库为空且启用了删除缺失功能，删除本地所有单词
        if (deleteMissing && targetBookId && localWordsInTargetBook.length > 0) {
          deleteMissingWords([]);
        } else {
          resolve({ merged: [], stats });
        }
        return;
      }

      cloudWords.forEach((cloudWord) => {
        const wordKey = cloudWord.word;
        const bookId = normalizeBookId(cloudWord.book_id || cloudWord.bookId);
        const getRequest = store.get([bookId, wordKey]);

        getRequest.onsuccess = (event) => {
          const localWord = event.target.result;
          const metadata = cloudWord.metadata || {};
          const examples = Array.isArray(cloudWord.examples) ? cloudWord.examples : 
                          (cloudWord.examples ? [cloudWord.examples] : []);
          
          // 获取时间戳用于比较
          const cloudUpdatedRaw = cloudWord.updated_at || metadata.updated_at;
          const cloudUpdatedAt = cloudUpdatedRaw ? new Date(cloudUpdatedRaw).getTime() : 0;
          const localUpdatedAt = localWord?.updated_at ? new Date(localWord.updated_at).getTime() :
                                (localWord?.lastReviewDate ? new Date(localWord.lastReviewDate).getTime() : 
                                (localWord?.addedDate ? new Date(localWord.addedDate).getTime() : 0));

          let finalWord;
          if (localWord) {
            // 本地已存在，根据策略决定
            if (strategy === "server_wins") {
              // 服务器优先：使用云端数据，但保留本地 SRS 数据（如果云端没有）
              finalWord = {
                word: cloudWord.word,
                bookId,
                definition: cloudWord.meaning || localWord.definition || '',
                exampleSentence: examples.join('; ') || localWord.exampleSentence || '',
                addedDate: metadata.addedDate || localWord.addedDate || new Date().toISOString(),
                reviewCount: metadata.reviewCount !== undefined ? metadata.reviewCount : localWord.reviewCount || 0,
                lastReviewDate: metadata.lastReviewDate || localWord.lastReviewDate || null,
                nextReviewDate: metadata.nextReviewDate || localWord.nextReviewDate || new Date().toISOString(),
                easinessFactor: metadata.easinessFactor !== undefined ? metadata.easinessFactor : localWord.easinessFactor || 2.5,
                interval: metadata.interval !== undefined ? metadata.interval : localWord.interval || 0,
                consecutiveCorrectAnswers: metadata.consecutiveCorrectAnswers !== undefined ? 
                  metadata.consecutiveCorrectAnswers : localWord.consecutiveCorrectAnswers || 0,
                updated_at: cloudWord.updated_at || localWord.updated_at || new Date().toISOString()
              };
              stats.updated++;
            } else if (strategy === "local_wins") {
              // 本地优先：保留本地数据，只更新云端有但本地没有的字段
              finalWord = {
                ...localWord,
                bookId: localWord.bookId || bookId,
                definition: cloudWord.meaning || localWord.definition || '',
                exampleSentence: examples.length > 0 ? examples.join('; ') : localWord.exampleSentence || '',
                updated_at: localWord.updated_at || cloudWord.updated_at || localWord.addedDate || new Date().toISOString()
              };
              stats.skipped++;
            } else if (strategy === "timestamp_based") {
              // 时间戳优先：比较 updated_at，选择更新的版本
              if (cloudUpdatedAt > localUpdatedAt) {
                // 云端更新，使用云端数据
                finalWord = {
                  word: cloudWord.word,
                  bookId,
                  definition: cloudWord.meaning || localWord.definition || '',
                  exampleSentence: examples.join('; ') || localWord.exampleSentence || '',
                  addedDate: metadata.addedDate || localWord.addedDate || new Date().toISOString(),
                  reviewCount: metadata.reviewCount !== undefined ? metadata.reviewCount : localWord.reviewCount || 0,
                  lastReviewDate: metadata.lastReviewDate || localWord.lastReviewDate || null,
                  nextReviewDate: metadata.nextReviewDate || localWord.nextReviewDate || new Date().toISOString(),
                  easinessFactor: metadata.easinessFactor !== undefined ? metadata.easinessFactor : localWord.easinessFactor || 2.5,
                  interval: metadata.interval !== undefined ? metadata.interval : localWord.interval || 0,
                  consecutiveCorrectAnswers: metadata.consecutiveCorrectAnswers !== undefined ? 
                    metadata.consecutiveCorrectAnswers : localWord.consecutiveCorrectAnswers || 0,
                  updated_at: cloudWord.updated_at || localWord.updated_at || new Date().toISOString()
                };
                stats.updated++;
              } else {
                // 本地更新，保留本地数据
                finalWord = { ...localWord, bookId: localWord.bookId || bookId, updated_at: localWord.updated_at || cloudWord.updated_at || new Date().toISOString() };
                stats.skipped++;
              }
            } else if (strategy === "merge_smart") {
              // 智能合并：合并所有字段，优先使用非空值，SRS 数据取较大值
              finalWord = {
                word: cloudWord.word,
                bookId,
                definition: cloudWord.meaning || localWord.definition || '',
                exampleSentence: examples.length > 0 ? examples.join('; ') : localWord.exampleSentence || '',
                addedDate: metadata.addedDate || localWord.addedDate || new Date().toISOString(),
                reviewCount: Math.max(metadata.reviewCount || 0, localWord.reviewCount || 0),
                lastReviewDate: metadata.lastReviewDate || localWord.lastReviewDate || null,
                nextReviewDate: metadata.nextReviewDate || localWord.nextReviewDate || new Date().toISOString(),
                easinessFactor: Math.max(metadata.easinessFactor || 2.5, localWord.easinessFactor || 2.5),
                interval: Math.max(metadata.interval || 0, localWord.interval || 0),
                consecutiveCorrectAnswers: Math.max(
                  metadata.consecutiveCorrectAnswers || 0, 
                  localWord.consecutiveCorrectAnswers || 0
                ),
                updated_at: (cloudUpdatedAt > localUpdatedAt ? cloudWord.updated_at : localWord.updated_at) || new Date().toISOString()
              };
              stats.updated++;
            } else {
              // 未知策略，默认跳过
              finalWord = localWord;
              stats.skipped++;
            }
          } else {
            // 本地不存在，直接添加
            finalWord = {
              word: cloudWord.word,
              bookId,
              definition: cloudWord.meaning || '',
              exampleSentence: examples.join('; '),
              addedDate: metadata.addedDate || new Date().toISOString(),
              reviewCount: metadata.reviewCount || 0,
              lastReviewDate: metadata.lastReviewDate || null,
              nextReviewDate: metadata.nextReviewDate || new Date().toISOString(),
              easinessFactor: metadata.easinessFactor || 2.5,
              interval: metadata.interval || 0,
              consecutiveCorrectAnswers: metadata.consecutiveCorrectAnswers || 0,
              updated_at: cloudWord.updated_at || metadata.lastReviewDate || metadata.addedDate || new Date().toISOString()
            };
            stats.added++;
          }

          if (!finalWord.updated_at) {
            finalWord.updated_at = new Date().toISOString();
          }
          const putRequest = store.put(finalWord);
          putRequest.onsuccess = () => {
            merged.push(finalWord);
            processed++;
            if (processed === total) {
              console.log(`BG: Merged ${merged.length} words from cloud (strategy: ${strategy}, stats:`, stats, ')');
              // 处理删除缺失的单词
              if (deleteMissing && targetBookId) {
                deleteMissingWords(merged);
              } else {
                resolve({ merged, stats });
              }
            }
          };
          putRequest.onerror = (event) => {
            console.error(`BG: Error merging word '${wordKey}':`, event.target.error);
            stats.errors++;
            processed++;
            if (processed === total) {
              // 处理删除缺失的单词
              if (deleteMissing && targetBookId) {
                deleteMissingWords(merged);
              } else {
                resolve({ merged, stats }); // 即使有错误也返回已合并的
              }
            }
          };
        };

        getRequest.onerror = (event) => {
          console.error(`BG: Error checking word '${wordKey}':`, event.target.error);
          stats.errors++;
          processed++;
          if (processed === total) {
            // 处理删除缺失的单词
            if (deleteMissing && targetBookId) {
              deleteMissingWords(merged);
            } else {
              resolve({ merged, stats });
            }
          }
        };
      });
    }

    function deleteMissingWords(mergedWords) {
      if (!deleteMissing || !targetBookId || localWordsInTargetBook.length === 0) {
        resolve({ merged: mergedWords, stats });
        return;
      }

      const targetBookIdNormalized = normalizeBookId(targetBookId);
      const cloudWordSet = new Set(cloudWords.map(w => w.word));
      let deletedCount = 0;
      let deletionProcessed = 0;

      localWordsInTargetBook.forEach(localWord => {
        if (!cloudWordSet.has(localWord.word)) {
          // 本地存在但云端不存在，删除本地单词
          const deleteRequest = store.delete([targetBookIdNormalized, localWord.word]);
          deleteRequest.onsuccess = () => {
            deletedCount++;
            deletionProcessed++;
            if (deletionProcessed === localWordsInTargetBook.length) {
              stats.deleted = deletedCount;
              console.log(`BG: Deleted ${deletedCount} missing words from local storage for book ${targetBookId}`);
              resolve({ merged: mergedWords, stats });
            }
          };
          deleteRequest.onerror = (event) => {
            console.error(`BG: Error deleting missing word '${localWord.word}':`, event.target.error);
            deletionProcessed++;
            if (deletionProcessed === localWordsInTargetBook.length) {
              stats.deleted = deletedCount;
              resolve({ merged: mergedWords, stats });
            }
          };
        } else {
          deletionProcessed++;
          if (deletionProcessed === localWordsInTargetBook.length) {
            stats.deleted = deletedCount;
            resolve({ merged: mergedWords, stats });
          }
        }
      });
    }
  });
}
