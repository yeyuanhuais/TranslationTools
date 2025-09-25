import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import chardet from 'chardet';
import iconv from 'iconv-lite';
import { fileURLToPath } from 'url';
import { translateTexts } from './src/translate/translator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
const configFile = path.join(app.getPath('userData'), 'config.json');

function readConfig() {
  try {
    const raw = fs.readFileSync(configFile, 'utf-8');
    const data = JSON.parse(raw);
    return data || {};
  } catch (_e) {
    return {};
  }
}

function writeConfig(cfg) {
  try {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2), 'utf-8');
    return true;
  } catch (e) {
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 1000,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  const indexHtml = path.join(__dirname, 'src', 'renderer', 'index.html');
  mainWindow.loadFile(indexHtml);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Ensure default config exists on startup
  const current = readConfig();
  const defaults = { HTTP_PROXY: 'http://127.0.0.1:7890' };
  let changed = false;
  Object.keys(defaults).forEach((k) => {
    if (current[k] === undefined || current[k] === null || current[k] === '') {
      current[k] = defaults[k];
      changed = true;
    }
  });
  if (changed) {
    writeConfig(current);
  }

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,AutofillAddressEnabled,AutofillProfile');

// IPC Handlers
ipcMain.handle('dialog:open-json', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择中文 JSON 文件',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }
  const filePath = result.filePaths[0];
  const raw = fs.readFileSync(filePath);
  const detected = chardet.detect(raw) || 'UTF-8';
  let content;
  try {
    content = iconv.decode(raw, detected);
  } catch (_e) {
    content = raw.toString('utf-8');
  }
  try {
    const normalized = content.replace(/^\uFEFF/, '').trim();
    const data = JSON.parse(normalized);
    return { canceled: false, filePath, data };
  } catch (err) {
    return { canceled: false, filePath, error: String(err) };
  }
});

ipcMain.handle('translate:run', async (_event, payload) => {
  const { jsonData, targetLangs, provider } = payload;
  const cfg = readConfig();
  try {
    const { translationsByLang, errorsByLang } = await translateTexts(jsonData, targetLangs, provider, cfg);
    return { ok: true, translationsByLang, errorsByLang };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

ipcMain.handle('dialog:save-json', async (_event, payload) => {
  const { defaultFileName, content } = payload;
  const result = await dialog.showSaveDialog({
    title: '保存翻译后的 JSON',
    defaultPath: defaultFileName,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  fs.writeFileSync(result.filePath, JSON.stringify(content, null, 2), 'utf-8');
  return { canceled: false, filePath: result.filePath };
});

// Config IPC
ipcMain.handle('config:get', async () => {
  return readConfig();
});

ipcMain.handle('config:set', async (_event, patch) => {
  const current = readConfig();
  const next = { ...current, ...patch };
  const ok = writeConfig(next);
  return { ok };
});

// Test connectivity with current provider
ipcMain.handle('translate:test', async (_event, payload) => {
  const { provider, text = '你好', target = 'en' } = payload || {};
  const cfg = readConfig();
  try {
    const { translationsByLang, errorsByLang } = await translateTexts({ __probe__: text }, [target], provider, cfg);
    return { ok: true, translationsByLang, errorsByLang };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});


