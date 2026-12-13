import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const VALID_LANGS = new Set(['ar', 'fr', 'en']);
const LANG_NAMES = {
  ar: 'Arabic',
  fr: 'French',
  en: 'English',
};

const MAX_BATCH_SIZE = 50;
const MAX_TEXT_LENGTH = 2500;
const GEMINI_TIMEOUT_MS = 10_000;

function sanitizeInputTexts(rawTexts) {
  if (!Array.isArray(rawTexts)) return [];
  return rawTexts
    .slice(0, MAX_BATCH_SIZE)
    .map((item) => (typeof item === 'string' ? item.slice(0, MAX_TEXT_LENGTH) : String(item ?? '').slice(0, MAX_TEXT_LENGTH)));
}

async function translateViaGtxSingle(text, targetLang, sourceLang = 'auto') {
  const trimmed = text.trim();
  if (!trimmed) return text;

  const sl = VALID_LANGS.has(sourceLang) ? sourceLang : 'auto';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(trimmed)}`;

  const resp = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(7000),
  });

  if (!resp.ok) {
    throw new Error(`GTX HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    const out = data[0]
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    if (out) {
      const start = text.indexOf(trimmed);
      if (start === -1) return out;
      return text.slice(0, start) + out + text.slice(start + trimmed.length);
    }
  }
  throw new Error('GTX empty translation response');
}

async function translateViaGtxBatch(texts, targetLang, sourceLang = 'auto') {
  const results = new Array(texts.length);
  const concurrency = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < texts.length) {
      const idx = cursor++;
      const value = texts[idx];
      if (!value || !value.trim()) {
        results[idx] = value;
        continue;
      }
      results[idx] = await translateViaGtxSingle(value, targetLang, sourceLang);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, texts.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function translateViaGeminiBatch(texts, targetLang, apiKey) {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: GEMINI_TIMEOUT_MS,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const targetName = LANG_NAMES[targetLang] || 'English';
  const payload = texts.map((text, index) => ({ index, text }));

  const systemInstruction = [
    `You are a senior localization translator for PROGILIC CRM (an enterprise SaaS & commercial software CRM in Algeria).`,
    `Translate each item in the provided JSON array into natural, concise, professional ${targetName}.`,
    `Rules:`,
    `1. Keep the exact array length and exact "index" integer for each item.`,
    `2. Preserve emojis, symbols (✓, ✕, ⚠️, ·, —, ↗), numbers, percentages, currencies (دج -> DA / DZD), dates, URLs, emails, and technical identifiers (PROGILIC, CRM, Firestore, CCP, BaridiMob, RIB, SLA, GPS, CSV, JSON, Markdown, Desktop, Mobile, Web, PWA, V27, v23) accurately.`,
    `3. If an item is already in ${targetName} or is a pure brand/code/number, return it cleanly in ${targetName} or unchanged as appropriate.`,
    `4. Never return Arabic script when target language is French or English. Never return unexplained untranslated fragments.`,
    `5. Keep UI labels crisp and natural for buttons, badges, menus, KPIs, notifications, and modals.`
  ].join('\n');

  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  let lastError = null;

  for (const modelName of modelsToTry) {
    try {
      const config = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              index: { type: Type.INTEGER },
              text: { type: Type.STRING },
            },
            required: ['index', 'text'],
          },
        },
        thinkingConfig: {
          thinkingLevel: modelName === 'gemini-3.5-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
        },
      };

      const response = await ai.models.generateContent({
        model: modelName,
        contents: JSON.stringify(payload),
        config,
      });

      const raw = (response.text ?? '').trim();
      if (!raw) {
        throw new Error(`Empty response from ${modelName}`);
      }

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(`Invalid array payload from ${modelName}`);
      }

      const byIndex = new Map();
      for (const entry of parsed) {
        if (entry && typeof entry.index === 'number' && typeof entry.text === 'string') {
          byIndex.set(entry.index, entry.text);
        }
      }

      return texts.map((orig, idx) => {
        const translated = byIndex.get(idx);
        return translated && translated.trim() ? translated : orig;
      });
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini batch translation failed');
}

export async function translateBatchOnline(params) {
  const targetLang = params.targetLang;
  if (!VALID_LANGS.has(targetLang)) {
    throw new Error('INVALID_TARGET_LANG');
  }

  const texts = sanitizeInputTexts(params.texts);
  if (texts.length === 0) {
    return { translations: [], provider: 'gemini' };
  }

  const apiKey = (params.apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
    try {
      const translations = await translateViaGeminiBatch(texts, targetLang, apiKey);
      return { translations, provider: 'gemini' };
    } catch (geminiErr) {
      console.warn('[Translate] Gemini translation fallback to GTX:', geminiErr instanceof Error ? geminiErr.message : geminiErr);
    }
  }

  const translations = await translateViaGtxBatch(texts, targetLang, params.sourceLang || 'auto');
  return { translations, provider: 'gtx' };
}
