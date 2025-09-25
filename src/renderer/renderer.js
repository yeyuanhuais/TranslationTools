// Local helpers to avoid importing Node/Electron code into renderer
function flattenJson(input, prefix = '', result = {}) {
  Object.keys(input || {}).forEach((key) => {
    const value = input[key];
    const newKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenJson(value, newKey, result);
    } else {
      result[newKey] = value;
    }
  });
  return result;
}
function extractKeyValuePairs(jsonData) {
  return flattenJson(jsonData);
}

const btnOpen = document.getElementById('btnOpen');
const btnTranslate = document.getElementById('btnTranslate');
const btnExport = document.getElementById('btnExport');
const btnTest = document.getElementById('btnTest');
const statusEl = document.getElementById('status');
const pairsEl = document.getElementById('pairs');
const outputEl = document.getElementById('output');
const errorsEl = document.getElementById('errors');
const errorDetailsEl = document.getElementById('errorDetails');
const langsEl = document.getElementById('langs');
const exportLangEl = document.getElementById('exportLang');
const providerEl = document.getElementById('provider');
const btnSettings = document.getElementById('btnSettings');
const settingsDialog = document.getElementById('settingsDialog');
const bingKeyEl = document.getElementById('bingKey');
const bingRegionEl = document.getElementById('bingRegion');
const baiduAppIdEl = document.getElementById('baiduAppId');
const baiduAppKeyEl = document.getElementById('baiduAppKey');
const googleKeyEl = document.getElementById('googleKey');
const proxyUrlEl = document.getElementById('proxyUrl');

let currentJson = null;
function updateImportHint() {
  const needImport = !currentJson;
  statusEl.textContent = needImport ? '请先导入 JSON' : '';
  statusEl.classList.toggle('warning', needImport);
  btnOpen.classList.toggle('pulse', needImport);
}

updateImportHint();
let translationsByLang = {};
let lastOpenedFile = '';

// Guard for missing preload injection
function ensureApi() {
  if (!window.api || typeof window.api.openJson !== 'function') {
    const msg = '预加载未注入 API。请确保使用 Electron 启动应用（npm run start），并未禁用 contextIsolation/preload 配置。';
    alert(msg);
    throw new Error(msg);
  }
}

function getSelectedLangs() {
  return Array.from(langsEl.selectedOptions).map((o) => o.value);
}

btnOpen.addEventListener('click', async () => {
  ensureApi();
  statusEl.textContent = '正在打开文件…';
  const res = await window.api.openJson();
  if (res.canceled) {
    statusEl.textContent = '已取消';
    return;
  }
  if (res.error) {
    statusEl.textContent = '解析失败';
    errorsEl.textContent = res.error;
    return;
  }
  currentJson = res.data;
  lastOpenedFile = res.filePath || '';
  const flat = extractKeyValuePairs(currentJson);
  pairsEl.textContent = Object.entries(flat)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join('\n');
  statusEl.textContent = `已加载：${lastOpenedFile}`;
  updateImportHint();
});

btnTranslate.addEventListener('click', async () => {
  ensureApi();
  if (!currentJson) {
    updateImportHint();
    return;
  }
  const targetLangs = getSelectedLangs();
  if (!targetLangs.length) {
    statusEl.textContent = '请选择目标语言';
    return;
  }
  statusEl.textContent = '正在翻译…';
  errorsEl.textContent = '';
  outputEl.value = '';
  const provider = providerEl?.value || 'auto';
  const res = await window.api.translateRun(currentJson, targetLangs, provider);
  if (!res.ok) {
    statusEl.textContent = '翻译失败';
    errorsEl.textContent = res.error || 'Unknown error';
    errorDetailsEl.textContent = res.error || '';
    return;
  }
  translationsByLang = res.translationsByLang || {};
  outputEl.value = JSON.stringify(translationsByLang, null, 2);
  statusEl.textContent = '翻译完成';
  // Fill export select
  exportLangEl.innerHTML = '<option value="" disabled selected>选择导出语言</option>';
  Object.keys(translationsByLang).forEach((lang) => {
    const opt = document.createElement('option');
    opt.value = lang;
    opt.textContent = lang;
    exportLangEl.appendChild(opt);
  });
  // Show errors if any
  const errorsOut = [];
  const errorsByLang = res.errorsByLang || {};
  Object.keys(errorsByLang).forEach((lang) => {
    const e = errorsByLang[lang];
    const keys = Object.keys(e);
    if (keys.length) {
      errorsOut.push(`[${lang}] 错误数量: ${keys.length}`);
    }
  });
  errorsEl.textContent = errorsOut.join('\n');
  // Detailed error list
  const detailsLines = [];
  Object.entries(errorsByLang).forEach(([lang, obj]) => {
    Object.entries(obj || {}).forEach(([k, v]) => {
      detailsLines.push(`[${lang}] ${k}: ${v}`);
    });
  });
  errorDetailsEl.textContent = detailsLines.join('\n');
});

btnExport.addEventListener('click', async () => {
  ensureApi();
  const lang = exportLangEl.value;
  if (!lang) {
    statusEl.textContent = '请选择导出语言';
    return;
  }
  const content = translationsByLang[lang];
  if (!content) {
    statusEl.textContent = '无可导出内容';
    return;
  }
  const base = lastOpenedFile ? lastOpenedFile.replace(/\\/g, '/').split('/').pop().replace(/\.json$/i, '') : 'translated';
  const defaultFileName = `${base}.${lang}.json`;
  const res = await window.api.saveJson(defaultFileName, content);
  if (res.canceled) {
    statusEl.textContent = '已取消保存';
    return;
  }
  statusEl.textContent = `已保存：${res.filePath}`;
});

btnTest.addEventListener('click', async () => {
  ensureApi();
  const provider = providerEl?.value || 'auto';
  statusEl.textContent = '测试连通性…';
  errorsEl.textContent = '';
  errorDetailsEl.textContent = '';
  const r = await window.api.testTranslate(provider, '你好', 'en');
  if (!r.ok) {
    statusEl.textContent = '测试失败';
    errorsEl.textContent = r.error || 'Unknown error';
    errorDetailsEl.textContent = r.error || '';
    return;
  }
  statusEl.textContent = '测试成功';
  outputEl.value = JSON.stringify(r.translationsByLang, null, 2);
});

// Settings UI
btnSettings.addEventListener('click', async () => {
  ensureApi();
  const cfg = await window.api.getConfig();
  googleKeyEl.value = cfg.GOOGLE_API_KEY || '';
  proxyUrlEl.value = cfg.HTTP_PROXY || cfg.HTTPS_PROXY || 'http://127.0.0.1:7890';
  bingKeyEl.value = cfg.MS_TRANSLATOR_KEY || cfg.AZURE_TRANSLATOR_KEY || '';
  bingRegionEl.value = cfg.MS_TRANSLATOR_REGION || cfg.AZURE_TRANSLATOR_REGION || '';
  baiduAppIdEl.value = cfg.BAIDU_APP_ID || '';
  baiduAppKeyEl.value = cfg.BAIDU_APP_KEY || '';
  settingsDialog.showModal();
});

document.getElementById('btnSettingsSave').addEventListener('click', async (e) => {
  e.preventDefault();
  ensureApi();
  await window.api.setConfig({
    GOOGLE_API_KEY: googleKeyEl.value,
    HTTP_PROXY: proxyUrlEl.value,
    MS_TRANSLATOR_KEY: bingKeyEl.value,
    MS_TRANSLATOR_REGION: bingRegionEl.value,
    BAIDU_APP_ID: baiduAppIdEl.value,
    BAIDU_APP_KEY: baiduAppKeyEl.value,
  });
  settingsDialog.close();
  statusEl.textContent = '已保存密钥配置';
});

document.getElementById('btnSettingsCancel').addEventListener('click', (e) => {
  e.preventDefault();
  settingsDialog.close();
});


