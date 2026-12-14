import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { SYSTEM_PROMPT, buildUserPrompt } from './src/business/ai/prompts.js';
import { attachPushApiMiddlewares, startAutonomousOutboxScheduler } from './server/pushEngine.js';
import { translateBatchOnline } from './server/translateService.js';

function loadDotEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key] && val) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn('[Server] Failed loading .env file:', err);
  }
}

loadDotEnvFile();

function readRawJsonBody(req: Request, maxBytes = 512 * 1024): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body as Record<string, unknown>);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk: Buffer | string) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += String(chunk);
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isDev = process.env.NODE_ENV === 'development' || !fs.existsSync(distIndex);

  // Ensure Service Worker & Manifest are never pinned by stale browser HTTP caches on Android/Desktop
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/sw.js' || req.path === '/manifest.webmanifest') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    } else if (req.path.startsWith('/icons/')) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
    next();
  });

  // Attach authenticated Web Push API routes (/api/push/*) & autonomous outbox scheduler
  attachPushApiMiddlewares(app);
  startAutonomousOutboxScheduler({ intervalMs: 300_000 });

  // Gemini AI Gateway route (/api/ai)
  app.post('/api/ai', async (req: Request, res: Response) => {
    try {
      const body = await readRawJsonBody(req);
      const userMessage = String(body.userMessage || '');
      const activeContext = body.activeContext;
      const conversationHistory = body.conversationHistory;
      const apiKey = process.env.GEMINI_API_KEY;

      if (!apiKey) {
        console.warn('[Server AI] GEMINI_API_KEY is missing on server process');
        res.status(400).json({ error: 'GEMINI_API_KEY_MISSING' });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const promptText = buildUserPrompt(userMessage, activeContext, conversationHistory);
      const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      let response: { text?: string } | null = null;
      let lastError: unknown = null;

      for (const modelName of modelsToTry) {
        try {
          const genConfig: Record<string, unknown> = {
            systemInstruction: SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                intent: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                summary: { type: Type.STRING },
                plan: { type: Type.ARRAY, items: { type: Type.STRING } },
                extractedData: {
                  type: Type.OBJECT,
                  properties: {
                    fullName: { type: Type.STRING },
                    company: { type: Type.STRING },
                    phone: { type: Type.STRING },
                    email: { type: Type.STRING },
                    wilaya: { type: Type.STRING },
                    commune: { type: Type.STRING },
                    address: { type: Type.STRING },
                    status: { type: Type.STRING },
                    query: { type: Type.STRING },
                    clientId: { type: Type.STRING },
                    programName: { type: Type.STRING },
                    licenseType: { type: Type.STRING },
                    issueTitle: { type: Type.STRING },
                    issuePriority: { type: Type.STRING },
                    targetPage: { type: Type.STRING },
                  },
                },
                clarificationNeeded: { type: Type.ARRAY, items: { type: Type.STRING } },
                warning: { type: Type.STRING },
              },
              required: ['intent', 'confidence', 'summary', 'plan'],
            },
          };

          if (modelName === 'gemini-3.5-flash-lite') {
            genConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
          } else if (modelName.startsWith('gemini-4') || modelName.startsWith('gemini-3')) {
            genConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }

          response = await ai.models.generateContent({
            model: modelName,
            contents: promptText,
            config: genConfig,
          });
          if (response && response.text) break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[Server AI] Model ${modelName} failed:`, msg);
          lastError = err;
        }
      }

      if (!response || !response.text) {
        throw lastError || new Error('All Gemini model attempts failed');
      }

      res.setHeader('Content-Type', 'application/json');
      res.end(response.text);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[Server AI Error]:', errMsg);
      const is503 = errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.includes('high demand');
      const is429 = errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('quota');
      const status = is503 ? 503 : is429 ? 429 : 500;
      res.status(status).json({
        error: errMsg,
        code: is503 ? 'UNAVAILABLE' : is429 ? 'RATE_LIMIT' : 'SERVER_ERROR',
        temporary: is503 || is429,
      });
    }
  });

  // Online Batch Translation Gateway route (/api/translate)
  app.post('/api/translate', async (req: Request, res: Response) => {
    try {
      const body = await readRawJsonBody(req, 512 * 1024);
      const targetLang = String(body.targetLang || '').trim().toLowerCase();
      if (targetLang !== 'ar' && targetLang !== 'fr' && targetLang !== 'en') {
        res.status(400).json({ error: 'INVALID_TARGET_LANG' });
        return;
      }

      const texts = Array.isArray(body.texts) ? body.texts : [];
      if (texts.length === 0) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ translations: [], provider: 'none' });
        return;
      }

      const result = await translateBatchOnline({
        texts: texts as string[],
        targetLang,
        sourceLang: typeof body.sourceLang === 'string' ? body.sourceLang : 'auto',
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[Server Translate Error]:', errMsg);
      res.status(502).json({
        error: errMsg,
        code: 'TRANSLATION_UPSTREAM_FAILED',
      });
    }
  });

  // Never let unknown /api/* paths fall through to SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API_ROUTE_NOT_FOUND' });
  });

  const httpServer = http.createServer(app);

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        return next();
      }
      res.sendFile(distIndex);
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`PROGILIC CRM full-stack server running on http://0.0.0.0:${port} (${isDev ? 'dev' : 'production'})`);
  });
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup error:', err);
  process.exit(1);
});
