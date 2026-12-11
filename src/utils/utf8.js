/**
 * UTF-8 byte-length utilities for Firestore Security Rules & Web Push payloads.
 * Firestore Security Rules `.size()` measures UTF-8 bytes rather than JS UTF-16 code units.
 */

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function utf8ByteLength(value) {
    if (value == null) return 0;
    const str = String(value);
    if (!str) return 0;
    if (utf8Encoder) {
        return utf8Encoder.encode(str).length;
    }
    let bytes = 0;
    for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        if (code < 0x80) {
            bytes += 1;
        } else if (code < 0x800) {
            bytes += 2;
        } else if (code >= 0xd800 && code <= 0xdbff) {
            i += 1;
            bytes += 4;
        } else {
            bytes += 3;
        }
    }
    return bytes;
}

export function truncateUtf8Bytes(value, maxBytes) {
    if (value == null) return '';
    const str = String(value);
    const limit = Number(maxBytes);
    if (!Number.isFinite(limit) || limit <= 0 || !str) return '';

    // ASCII fast-path: if even 3-4 bytes/char fits or string is short ASCII
    if (str.length * 4 <= limit) return str;
    if (utf8ByteLength(str) <= limit) return str;

    let bytes = 0;
    let out = '';
    for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        let charLen = 1;
        let step = 1;

        if (code < 0x80) {
            charLen = 1;
        } else if (code < 0x800) {
            charLen = 2;
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
            const next = str.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                charLen = 4;
                step = 2;
            } else {
                charLen = 3;
            }
        } else {
            charLen = 3;
        }

        if (bytes + charLen > limit) {
            break;
        }
        bytes += charLen;
        out += step === 2 ? str.slice(i, i + 2) : str[i];
        if (step === 2) {
            i += 1;
        }
    }
    return out;
}
