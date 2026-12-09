import {
  cleanEnvSecret,
  normalizeVapidSubject,
  verifyFirebaseIdTokenEdge,
  sendWebPushNotificationEdge
} from '../../../server/webpushEdge.js';
import { createFirestoreRestClient } from '../../../server/firestoreRest.js';
import { handlePushApiRequest } from '../../../server/pushCore.js';
import firebaseAppletConfig from '../../../firebase-applet-config.json';

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId || 'gen-lang-client-0400245577';
const FIRESTORE_DATABASE_ID = firebaseAppletConfig.firestoreDatabaseId || 'ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7';

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {})
    }
  });
}

function getEdgeVapidConfig(env) {
  const publicKey = cleanEnvSecret(env?.VAPID_PUBLIC_KEY, 'VAPID_PUBLIC_KEY');
  const privateKey = cleanEnvSecret(env?.VAPID_PRIVATE_KEY, 'VAPID_PRIVATE_KEY');
  const subject = normalizeVapidSubject(env?.VAPID_SUBJECT || 'mailto:progilicservice@gmail.com');

  if (!publicKey || !privateKey) {
    return null;
  }
  return { publicKey, privateKey, subject, configuredFromEnv: true };
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const route = String(params?.route || '').trim();
  const method = String(request.method || 'GET').toUpperCase();

  let body = {};
  if (method === 'POST') {
    const rawText = await request.text();
    if (rawText.length > 256 * 1024) {
      return jsonResponse({ error: 'Payload too large' }, 413);
    }
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
  }

  const firestoreClient = env?.__firestoreClient || createFirestoreRestClient({
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID
  });

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'edge';

  const result = await handlePushApiRequest({
    route,
    method,
    headers: request.headers,
    body,
    clientIp,
    getVapidConfig: () => getEdgeVapidConfig(env),
    verifyIdToken: (token) => verifyFirebaseIdTokenEdge(token, FIREBASE_PROJECT_ID),
    firestoreClient,
    sendPushNotification: (sub, payload, vapid, opts) =>
      sendWebPushNotificationEdge(sub, payload, vapid, opts),
    envSecrets: {
      STAFF_SESSION_SECRET: cleanEnvSecret(env?.STAFF_SESSION_SECRET || '', 'STAFF_SESSION_SECRET'),
      VAPID_PRIVATE_KEY: cleanEnvSecret(env?.VAPID_PRIVATE_KEY || '', 'VAPID_PRIVATE_KEY'),
      CRON_SECRET: cleanEnvSecret(env?.CRON_SECRET || '', 'CRON_SECRET')
    },
    requireSecretInProd: env?.__requireSecretInProd !== false,
    retryDelayMs: Number.isFinite(Number(env?.__retryDelayMs)) ? Number(env.__retryDelayMs) : 150
  });

  return jsonResponse(result.body, result.status, result.headers);
}
