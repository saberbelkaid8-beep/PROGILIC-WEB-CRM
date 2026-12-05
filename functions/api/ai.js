import { SYSTEM_PROMPT, buildUserPrompt } from '../../src/business/ai/prompts.js';
import { cleanEnvSecret } from '../../server/webpushEdge.js';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const apiKey = cleanEnvSecret(env?.GEMINI_API_KEY, 'GEMINI_API_KEY');
  if (!apiKey) {
    return jsonResponse({ error: 'GEMINI_API_KEY_MISSING' }, 400);
  }

  const promptText = buildUserPrompt(
    String(body.userMessage || ''),
    body.activeContext,
    body.conversationHistory
  );

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      intent: { type: 'STRING' },
      confidence: { type: 'NUMBER' },
      summary: { type: 'STRING' },
      plan: { type: 'ARRAY', items: { type: 'STRING' } },
      extractedData: {
        type: 'OBJECT',
        properties: {
          fullName: { type: 'STRING' },
          company: { type: 'STRING' },
          phone: { type: 'STRING' },
          email: { type: 'STRING' },
          wilaya: { type: 'STRING' },
          commune: { type: 'STRING' },
          address: { type: 'STRING' },
          status: { type: 'STRING' },
          query: { type: 'STRING' },
          clientId: { type: 'STRING' },
          programName: { type: 'STRING' },
          licenseType: { type: 'STRING' },
          issueTitle: { type: 'STRING' },
          issuePriority: { type: 'STRING' },
          targetPage: { type: 'STRING' }
        }
      },
      clarificationNeeded: { type: 'ARRAY', items: { type: 'STRING' } },
      warning: { type: 'STRING' }
    },
    required: ['intent', 'confidence', 'summary', 'plan']
  };

  const modelsToTry = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastError = null;

  for (const modelName of modelsToTry) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema
            }
          })
        }
      );

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
      }
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) {
        return new Response(text, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' }
        });
      }
    } catch (err) {
      lastError = err;
    }
  }

  const errMsg = lastError?.message || 'AI request failed';
  return jsonResponse({ error: errMsg, code: 'SERVER_ERROR' }, 500);
}
