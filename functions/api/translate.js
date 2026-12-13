import { cleanEnvSecret } from '../../server/webpushEdge.js';

const VALID_LANGS = new Set(['ar', 'fr', 'en']);
const LANG_NAMES = {
  ar: 'Arabic',
  fr: 'French',
  en: 'English',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function translateViaGtxSingle(text, targetLang, sourceLang = 'auto') {
  const trimmed = String(text || '').trim();
  if (!trimmed) return String(text || '');

  const sl = VALID_LANGS.has(sourceLang) ? sourceLang : 'auto';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(trimmed)}`;

  const resp = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`GTX HTTP ${resp.status}`);

  const data = await resp.json();
  if (Array.isArray(data) && Array.isArray(data[0])) {
    const out = data[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('').trim();
    if (out) return out;
  }
  throw new Error('GTX empty response');
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const targetLang = String(body.targetLang || '').trim().toLowerCase();
  if (!VALID_LANGS.has(targetLang)) {
    return jsonResponse({ error: 'INVALID_TARGET_LANG' }, 400);
  }

  const rawTexts = Array.isArray(body.texts) ? body.texts : [];
  const texts = rawTexts.slice(0, 50).map((item) => String(item ?? '').slice(0, 2500));
  if (texts.length === 0) {
    return jsonResponse({ translations: [], provider: 'none' });
  }

  const apiKey = cleanEnvSecret(env?.GEMINI_API_KEY, 'GEMINI_API_KEY');
  if (apiKey) {
    const targetName = LANG_NAMES[targetLang] || 'English';
    const payload = texts.map((text, index) => ({ index, text }));
    const systemInstruction = [
      `You are a senior localization translator for PROGILIC CRM.`,
      `Translate every text item into natural, concise, professional ${targetName}.`,
      `Preserve emojis, numbers, symbols, dates, URLs, emails, and product names (PROGILIC, CCP, BaridiMob, SLA, GPS, CSV, Firestore, Desktop, Mobile, Web).`,
      `Never leave Arabic words when translating to French or English.`
    ].join('\n');

    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      index: { type: 'INTEGER' },
                      text: { type: 'STRING' },
                    },
                    required: ['index', 'text'],
                  },
                },
              },
            }),
          }
        );

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        const parsed = JSON.parse(raw || '[]');
        if (Array.isArray(parsed)) {
          const byIndex = new Map();
          for (const entry of parsed) {
            if (entry && typeof entry.index === 'number' && typeof entry.text === 'string') {
              byIndex.set(entry.index, entry.text);
            }
          }
          const translations = texts.map((orig, idx) => byIndex.get(idx) || orig);
          return jsonResponse({ translations, provider: 'gemini' });
        }
      } catch {
        // Fallback to next model or GTX
      }
    }
  }

  try {
    const translations = await Promise.all(
      texts.map((text) => (text && text.trim() ? translateViaGtxSingle(text, targetLang, String(body.sourceLang || 'auto')) : text))
    );
    return jsonResponse({ translations, provider: 'gtx' });
  } catch (err) {
    return jsonResponse({ error: err?.message || 'TRANSLATION_UPSTREAM_FAILED' }, 502);
  }
}
