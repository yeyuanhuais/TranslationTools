import translate from '@vitalets/google-translate-api';
import fetch from 'cross-fetch';
import axios from 'axios';
import { HttpsProxyAgent } from 'https-proxy-agent';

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

function unflattenJson(flatObj) {
  const result = {};
  Object.entries(flatObj || {}).forEach(([flatKey, value]) => {
    const parts = flatKey.split('.');
    let cursor = result;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (i === parts.length - 1) {
        cursor[part] = value;
      } else {
        cursor[part] = cursor[part] || {};
        cursor = cursor[part];
      }
    }
  });
  return result;
}

async function translateGoogleFree(text, toLang) {
  const res = await translate(text, { to: toLang, from: 'zh-CN' });
  if (res && typeof res.text === 'string') return res.text;
  throw new Error('Google free library returned invalid result');
}

async function translateGoogleOfficial(text, toLang, creds) {
  const googleKey = creds?.GOOGLE_API_KEY || process.env.GOOGLE_API_KEY;
  if (!googleKey) throw new Error('Missing GOOGLE_API_KEY');
  const proxyUrl = creds?.HTTP_PROXY || creds?.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.HTTPS_PROXY;
  const url = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(googleKey)}`;
  const agent = proxyUrl ? new HttpsProxyAgent(proxyUrl) : undefined;
  const resp = await axios.post(url, { q: text, source: 'zh', target: toLang, format: 'text' }, { httpAgent: agent, httpsAgent: agent });
  const translated = resp?.data?.data?.translations?.[0]?.translatedText;
  if (typeof translated === 'string') return translated;
  throw new Error('Google API returned invalid result');
}

async function translateMyMemory(text, toLang) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent('zh-CN')}|${encodeURIComponent(toLang)}`;
  const resp = await fetch(url);
  const data = await resp.json();
  const translated = data?.responseData?.translatedText;
  if (typeof translated === 'string' && translated.length) return translated;
  throw new Error('MyMemory returned invalid result');
}

async function translateBing(text, toLang, creds) {
  const key = creds?.MS_TRANSLATOR_KEY || creds?.AZURE_TRANSLATOR_KEY || process.env.MS_TRANSLATOR_KEY || process.env.AZURE_TRANSLATOR_KEY;
  const region = creds?.MS_TRANSLATOR_REGION || creds?.AZURE_TRANSLATOR_REGION || process.env.MS_TRANSLATOR_REGION || process.env.AZURE_TRANSLATOR_REGION;
  if (!key) throw new Error('Bing/Microsoft Translator requires MS_TRANSLATOR_KEY');
  const endpoint = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0';
  const url = `${endpoint}&from=zh-Hans&to=${encodeURIComponent(toLang)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      ...(region ? { 'Ocp-Apim-Subscription-Region': region } : {}),
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify([{ Text: text }]),
  });
  if (!resp.ok) throw new Error(`Bing HTTP ${resp.status}`);
  const data = await resp.json();
  const translated = data?.[0]?.translations?.[0]?.text;
  if (typeof translated === 'string') return translated;
  throw new Error('Bing returned invalid result');
}

function makeBaiduSign(appId, query, salt, appKey) {
  const crypto = require('crypto');
  const str = `${appId}${query}${salt}${appKey}`;
  return crypto.createHash('md5').update(str).digest('hex');
}

async function translateBaidu(text, toLang, creds) {
  const appId = creds?.BAIDU_APP_ID || process.env.BAIDU_APP_ID;
  const appKey = creds?.BAIDU_APP_KEY || process.env.BAIDU_APP_KEY;
  if (!appId || !appKey) throw new Error('Baidu requires BAIDU_APP_ID and BAIDU_APP_KEY');
  const salt = Date.now().toString();
  const sign = makeBaiduSign(appId, text, salt, appKey);
  const url = `https://fanyi-api.baidu.com/api/trans/vip/translate?q=${encodeURIComponent(text)}&from=zh&to=${encodeURIComponent(toLang)}&appid=${appId}&salt=${salt}&sign=${sign}`;
  const resp = await fetch(url);
  const data = await resp.json();
  const translated = data?.trans_result?.[0]?.dst;
  if (typeof translated === 'string') return translated;
  const err = data?.error_code ? `Baidu error ${data.error_code}` : 'Baidu invalid result';
  throw new Error(err);
}

async function translateWithFallback(text, toLang, provider, creds) {
  // First try google-translate-api
  const mode = provider || 'auto';
  if (mode === 'google_free') return translateGoogleFree(text, toLang);
  if (mode === 'google_official') return translateGoogleOfficial(text, toLang, creds);
  if (mode === 'bing') return translateBing(text, toLang, creds);
  if (mode === 'baidu') return translateBaidu(text, toLang, creds);

  // auto: Google -> Bing (if keys) -> Baidu (if keys) -> MyMemory
  try { return await translateGoogleFree(text, toLang); } catch (e1) {}
  try { return await translateBing(text, toLang, creds); } catch (e2) {}
  try { return await translateBaidu(text, toLang, creds); } catch (e3) {}
  return translateMyMemory(text, toLang);
}

export async function translateTexts(jsonData, targetLangs, provider = 'auto', creds = {}) {
  const flat = flattenJson(jsonData);
  const keys = Object.keys(flat);

  const translationsByLang = {};
  const errorsByLang = {};

  for (const lang of targetLangs) {
    const langFlat = {};
    const langErrors = {};
    for (const key of keys) {
      const value = flat[key];
      if (typeof value !== 'string') {
        langFlat[key] = value;
        continue;
      }
      try {
        const translated = await translateWithFallback(value, lang, provider, creds);
        langFlat[key] = translated;
      } catch (e) {
        langFlat[key] = value; // fallback keep original
        langErrors[key] = String(e);
      }
      // Naive throttle to avoid rate limits
      await new Promise((r) => setTimeout(r, 100));
    }
    translationsByLang[lang] = unflattenJson(langFlat);
    errorsByLang[lang] = langErrors;
  }

  return { translationsByLang, errorsByLang };
}

export function extractKeyValuePairs(jsonData) {
  return flattenJson(jsonData);
}


