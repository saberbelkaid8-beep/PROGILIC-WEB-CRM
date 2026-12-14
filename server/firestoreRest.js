/**
 * PROGILIC CRM v3 — Isomorphic Cloud Firestore REST API v1 Client
 *
 * Works identically in Node.js (Express/Connect) and Cloudflare Pages Functions (Workers runtime)
 * without requiring firebase-admin IAM credentials. Uses the caller's verified Firebase Auth
 * ID token (`Authorization: Bearer <idToken>`) so Firestore Security Rules (`isOwner(userId)`)
 * enforce strict tenant isolation at the database layer as well.
 */

const DEFAULT_PROJECT_ID = 'gen-lang-client-0400245577';
const DEFAULT_DATABASE_ID = 'ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7';

export function buildFirestoreBaseUrl(
  projectId = DEFAULT_PROJECT_ID,
  databaseId = DEFAULT_DATABASE_ID
) {
  const safeProject = encodeURIComponent(String(projectId || DEFAULT_PROJECT_ID).trim());
  const safeDb = encodeURIComponent(String(databaseId || DEFAULT_DATABASE_ID).trim() || '(default)');
  return `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/${safeDb}/documents`;
}

export function encodeFirestoreValue(val) {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item))
      }
    };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      fields[String(k)] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function decodeFirestoreValue(valueObj) {
  if (!valueObj || typeof valueObj !== 'object') return null;
  if ('nullValue' in valueObj) return null;
  if ('booleanValue' in valueObj) return Boolean(valueObj.booleanValue);
  if ('integerValue' in valueObj) return Number(valueObj.integerValue);
  if ('doubleValue' in valueObj) return Number(valueObj.doubleValue);
  if ('stringValue' in valueObj) return String(valueObj.stringValue);
  if ('timestampValue' in valueObj) return String(valueObj.timestampValue);
  if ('referenceValue' in valueObj) return String(valueObj.referenceValue);
  if ('bytesValue' in valueObj) return String(valueObj.bytesValue);
  if ('arrayValue' in valueObj) {
    const arr = valueObj.arrayValue?.values;
    return Array.isArray(arr) ? arr.map((item) => decodeFirestoreValue(item)) : [];
  }
  if ('mapValue' in valueObj) {
    const rawFields = valueObj.mapValue?.fields || {};
    const out = {};
    for (const [k, v] of Object.entries(rawFields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDocument(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const fields = doc.fields || {};
  const decoded = {};
  for (const [k, v] of Object.entries(fields)) {
    decoded[k] = decodeFirestoreValue(v);
  }
  const docName = String(doc.name || '');
  const idFromPath = docName.split('/').pop() || '';
  if (!decoded.id && idFromPath) {
    decoded.id = idFromPath;
  }
  return decoded;
}

export function encodeFirestoreFields(obj) {
  const fields = {};
  if (!obj || typeof obj !== 'object') return fields;
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[String(k)] = encodeFirestoreValue(v);
  }
  return fields;
}

function encodeDocPath(docPath) {
  return String(docPath || '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Creates a Cloud Firestore REST API v1 client bound to a specific project & databaseId.
 */
export function createFirestoreRestClient(options = {}) {
  const projectId = options.projectId || DEFAULT_PROJECT_ID;
  const databaseId = options.databaseId || DEFAULT_DATABASE_ID;
  const baseUrl = buildFirestoreBaseUrl(projectId, databaseId);
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  async function requestFirestore(url, idToken, init = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(init.headers || {})
    };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetchImpl(url, { ...init, headers });
    const text = await resp.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 300) };
      }
    }
    return { ok: resp.ok, status: resp.status, json };
  }

  async function patchDocumentWithMeta(docPath, data, idToken, options = {}) {
    const baseDocUrl = `${baseUrl}/${encodeDocPath(docPath)}`;
    const url = options?.updateTime
      ? `${baseDocUrl}?currentDocument.updateTime=${encodeURIComponent(String(options.updateTime))}`
      : baseDocUrl;
    const res = await requestFirestore(url, idToken, {
      method: 'PATCH',
      body: JSON.stringify({ fields: encodeFirestoreFields(data) })
    });
    if (!res.ok) {
      const msg = res.json?.error?.message || `Firestore PATCH failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      if (res.status === 400 || res.status === 409 || res.status === 412) {
        err.code = 'PRECONDITION_FAILED';
      }
      throw err;
    }
    return {
      data: decodeFirestoreDocument(res.json),
      updateTime: String(res.json?.updateTime || '')
    };
  }

  function buildFirestoreApiError(res, fallbackPrefix) {
    const apiErr = Array.isArray(res.json) ? res.json[0]?.error : res.json?.error;
    const msg = apiErr?.message || `${fallbackPrefix} (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    const lowerMsg = String(msg).toLowerCase();
    const apiStatus = String(apiErr?.status || '').toUpperCase();
    if (
      res.status === 429 ||
      apiStatus === 'RESOURCE_EXHAUSTED' ||
      lowerMsg.includes('quota exceeded') ||
      lowerMsg.includes('quota limit exceeded')
    ) {
      err.isQuotaExceeded = true;
      err.code = 'resource-exhausted';
    }
    return err;
  }

  return {
    projectId,
    databaseId,
    baseUrl,

    async getDocument(docPath, idToken) {
      const url = `${baseUrl}/${encodeDocPath(docPath)}`;
      const res = await requestFirestore(url, idToken, { method: 'GET' });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw buildFirestoreApiError(res, 'Firestore GET failed');
      }
      return decodeFirestoreDocument(res.json);
    },

    async getDocumentWithMeta(docPath, idToken) {
      const url = `${baseUrl}/${encodeDocPath(docPath)}`;
      const res = await requestFirestore(url, idToken, { method: 'GET' });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw buildFirestoreApiError(res, 'Firestore GET failed');
      }
      return {
        data: decodeFirestoreDocument(res.json),
        updateTime: String(res.json?.updateTime || '')
      };
    },

    async listCollection(collectionPath, idToken, {
      pageSize = 200,
      maxDocs = 0,
      orderByField = '',
      direction = 'ASCENDING',
      where = null
    } = {}) {
      const segments = String(collectionPath || '').split('/').filter(Boolean);
      if (segments.length === 0) return [];

      const safePath = encodeDocPath(collectionPath);
      const collectionId = segments[segments.length - 1];
      const parentPath = segments.slice(0, -1).join('/');
      const safeParent = encodeDocPath(parentPath);
      const runQueryUrl = safeParent ? `${baseUrl}/${safeParent}:runQuery` : `${baseUrl}:runQuery`;
      const pageLimit = Math.max(1, Math.min(300, Number(pageSize) || 200));
      const hardMaxDocs = Number(maxDocs) > 0 ? Math.max(1, Number(maxDocs)) : 0;

      async function listViaGetFallback() {
        const docs = [];
        let pageToken = '';
        let pages = 0;

        do {
          const remaining = hardMaxDocs > 0 ? Math.max(1, hardMaxDocs - docs.length) : pageLimit;
          const reqSize = Math.min(pageLimit, remaining);
          const qs = new URLSearchParams({
            pageSize: String(reqSize),
            showMissing: 'false'
          });
          if (pageToken) qs.set('pageToken', pageToken);
          const url = `${baseUrl}/${safePath}?${qs.toString()}`;
          const res = await requestFirestore(url, idToken, { method: 'GET' });
          if (res.status === 404) break;
          if (!res.ok) {
            throw buildFirestoreApiError(res, 'Firestore LIST failed');
          }
          const rawDocs = Array.isArray(res.json?.documents) ? res.json.documents : [];
          for (const d of rawDocs) {
            const decoded = decodeFirestoreDocument(d);
            if (decoded) {
              docs.push(decoded);
              if (hardMaxDocs > 0 && docs.length >= hardMaxDocs) break;
            }
          }
          if (hardMaxDocs > 0 && docs.length >= hardMaxDocs) break;
          pageToken = res.json?.nextPageToken || '';
          pages++;
        } while (pageToken && pages < 10);

        return hardMaxDocs > 0 ? docs.slice(0, hardMaxDocs) : docs;
      }

      const docs = [];
      let lastDocName = '';
      let pages = 0;

      const safeOrderField = String(orderByField || '').trim() || '__name__';
      const safeDirection = String(direction || 'ASCENDING').toUpperCase() === 'DESCENDING' ? 'DESCENDING' : 'ASCENDING';

      do {
        const remaining = hardMaxDocs > 0 ? Math.max(1, hardMaxDocs - docs.length) : pageLimit;
        const reqLimit = Math.min(pageLimit, remaining);
        const structuredQuery = {
          from: [{ collectionId }],
          orderBy: [{ field: { fieldPath: safeOrderField }, direction: safeDirection }],
          limit: reqLimit
        };
        if (where && typeof where === 'object' && where.field && where.op) {
          const filterVal = where.op === 'IN' && Array.isArray(where.values)
            ? { arrayValue: { values: where.values.map((v) => encodeFirestoreValue(v)) } }
            : encodeFirestoreValue(where.value);
          structuredQuery.where = {
            fieldFilter: {
              field: { fieldPath: String(where.field) },
              op: String(where.op),
              value: filterVal
            }
          };
        }
        if (lastDocName && safeOrderField === '__name__') {
          structuredQuery.startAt = {
            values: [{ referenceValue: lastDocName }],
            before: false
          };
        }

        const res = await requestFirestore(runQueryUrl, idToken, {
          method: 'POST',
          body: JSON.stringify({ structuredQuery })
        });

        if (pages === 0 && (res.status === 404 || res.status === 405 || res.status === 501)) {
          return await listViaGetFallback();
        }
        if (!res.ok) {
          throw buildFirestoreApiError(res, 'Firestore LIST failed');
        }
        if (pages === 0 && !Array.isArray(res.json)) {
          return await listViaGetFallback();
        }

        const rows = Array.isArray(res.json) ? res.json : [];
        let pageDocCount = 0;
        let pageLastDocName = '';
        for (const row of rows) {
          if (row && row.document) {
            pageDocCount++;
            if (row.document.name) {
              pageLastDocName = String(row.document.name);
            }
            const decoded = decodeFirestoreDocument(row.document);
            if (decoded) {
              docs.push(decoded);
              if (hardMaxDocs > 0 && docs.length >= hardMaxDocs) break;
            }
          }
        }

        if (
          (hardMaxDocs > 0 && docs.length >= hardMaxDocs) ||
          safeOrderField !== '__name__' ||
          pageDocCount < reqLimit ||
          !pageLastDocName ||
          pageLastDocName === lastDocName
        ) {
          break;
        }
        lastDocName = pageLastDocName;
        pages++;
      } while (pages < 10);

      return hardMaxDocs > 0 ? docs.slice(0, hardMaxDocs) : docs;
    },

    async createDocument(collectionPath, docId, data, idToken) {
      const safePath = encodeDocPath(collectionPath);
      const url = `${baseUrl}/${safePath}?documentId=${encodeURIComponent(String(docId))}`;
      const res = await requestFirestore(url, idToken, {
        method: 'POST',
        body: JSON.stringify({ fields: encodeFirestoreFields(data) })
      });
      if (res.status === 409) {
        return { created: false, alreadyExists: true };
      }
      if (!res.ok) {
        const msg = res.json?.error?.message || `Firestore CREATE failed (${res.status})`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return {
        created: true,
        alreadyExists: false,
        doc: decodeFirestoreDocument(res.json),
        updateTime: String(res.json?.updateTime || '')
      };
    },

    async setDocument(docPath, data, idToken, options = {}) {
      const res = await patchDocumentWithMeta(docPath, data, idToken, options);
      return res.data;
    },

    async setDocumentWithMeta(docPath, data, idToken, options = {}) {
      return patchDocumentWithMeta(docPath, data, idToken, options);
    },

    async deleteDocument(docPath, idToken) {
      const url = `${baseUrl}/${encodeDocPath(docPath)}`;
      const res = await requestFirestore(url, idToken, { method: 'DELETE' });
      if (res.status === 404 || res.ok) return true;
      const msg = res.json?.error?.message || `Firestore DELETE failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
  };
}
