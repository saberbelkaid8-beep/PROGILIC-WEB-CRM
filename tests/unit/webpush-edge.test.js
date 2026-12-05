import { describe, it, expect } from 'vitest';
import * as webpush from 'web-push';
import {
  base64UrlDecode,
  base64UrlEncode,
  cleanEnvSecret,
  normalizeVapidSubject,
  createVapidJwt,
  encryptWebPushPayload
} from '../../functions/_shared/webpush-edge.js';
import { onRequest as onPushRouteRequest } from '../../functions/api/push/[route].js';

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, dataBytes));
}

async function decryptAes128GcmPayload(encryptedBytes, uaPrivKey, uaPubBytes, authSecret) {
  const salt = encryptedBytes.slice(0, 16);
  const idLen = encryptedBytes[20];
  const asPubBytes = encryptedBytes.slice(21, 21 + idLen);
  const ciphertext = encryptedBytes.slice(21 + idLen);

  const asCryptoPub = await crypto.subtle.importKey('raw', asPubBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: asCryptoPub }, uaPrivKey, 256)
  );

  const enc = new TextEncoder();
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPubBytes, ...asPubBytes, 0x01]);
  const ikm = (await hmacSha256(prkKey, keyInfo)).slice(0, 32);

  const prk = await hmacSha256(salt, ikm);
  const cek = (await hmacSha256(prk, new Uint8Array([...enc.encode('Content-Encoding: aes128gcm\0'), 0x01]))).slice(0, 16);
  const nonce = (await hmacSha256(prk, new Uint8Array([...enc.encode('Content-Encoding: nonce\0'), 0x01]))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
  const decrypted = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext));

  // Strip trailing 0x02 final record delimiter
  const endIdx = decrypted.lastIndexOf(0x02);
  return new TextDecoder().decode(decrypted.slice(0, endIdx));
}

describe('Cloudflare Edge Web Push (RFC 8291 & RFC 8292)', () => {
  it('cleans accidental KEY= prefixes and normalizes mailto subject', () => {
    expect(cleanEnvSecret('VAPID_PUBLIC_KEY=abc_123', 'VAPID_PUBLIC_KEY')).toBe('abc_123');
    expect(cleanEnvSecret('"VAPID_PRIVATE_KEY=xyz"', 'VAPID_PRIVATE_KEY')).toBe('xyz');
    expect(normalizeVapidSubject('mailto: progilicservice@gmail.com')).toBe('mailto:progilicservice@gmail.com');
    expect(normalizeVapidSubject('progilicservice@gmail.com')).toBe('mailto:progilicservice@gmail.com');
  });

  it('creates a cryptographically valid ES256 VAPID JWT verified with Web Crypto', async () => {
    const vapidKeys = webpush.generateVAPIDKeys();
    const jwt = await createVapidJwt({
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-token',
      subject: 'mailto:progilicservice@gmail.com',
      publicKey: vapidKeys.publicKey,
      privateKey: vapidKeys.privateKey
    });

    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);

    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    expect(payload.aud).toBe('https://fcm.googleapis.com');
    expect(payload.sub).toBe('mailto:progilicservice@gmail.com');

    const pubBytes = base64UrlDecode(vapidKeys.publicKey);
    const verifyKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: base64UrlEncode(pubBytes.slice(1, 33)),
        y: base64UrlEncode(pubBytes.slice(33, 65))
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const sigOk = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    expect(sigOk).toBe(true);
  });

  it('encrypts notification payload in valid RFC 8291 aes128gcm format decryptable by subscriber keys', async () => {
    const uaKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const uaPubBytes = new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sub-1',
      keys: {
        p256dh: base64UrlEncode(uaPubBytes),
        auth: base64UrlEncode(authSecret)
      }
    };

    const original = JSON.stringify({ title: 'إشعار PROGILIC CRM', body: 'تم تسجيل دفعة جديدة' });
    const encrypted = await encryptWebPushPayload(subscription, original);
    const decrypted = await decryptAes128GcmPayload(encrypted, uaKeyPair.privateKey, uaPubBytes, authSecret);
    expect(decrypted).toBe(original);
  });

  it('returns public key from Cloudflare Pages /api/push/vapid-public-key when configured and 503 when missing', async () => {
    const vapidKeys = webpush.generateVAPIDKeys();

    const okResp = await onPushRouteRequest({
      request: new Request('https://progilic-web-crm.pages.dev/api/push/vapid-public-key', { method: 'GET' }),
      params: { route: 'vapid-public-key' },
      env: {
        VAPID_PUBLIC_KEY: vapidKeys.publicKey,
        VAPID_PRIVATE_KEY: vapidKeys.privateKey,
        VAPID_SUBJECT: 'mailto:progilicservice@gmail.com'
      }
    });
    expect(okResp.status).toBe(200);
    const okJson = await okResp.json();
    expect(okJson.publicKey).toBe(vapidKeys.publicKey);

    const missingResp = await onPushRouteRequest({
      request: new Request('https://progilic-web-crm.pages.dev/api/push/vapid-public-key', { method: 'GET' }),
      params: { route: 'vapid-public-key' },
      env: {}
    });
    expect(missingResp.status).toBe(503);
    const errJson = await missingResp.json();
    expect(errJson.error).toContain('Cloudflare Pages');
  });
});
