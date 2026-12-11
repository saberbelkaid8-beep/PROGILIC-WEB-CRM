import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  runTransaction,
  writeBatch,
  deleteField,
  onSnapshot
} from 'firebase/firestore';
import { db, auth } from './config.js';
import { isConfirmedClientStatus, isUnconfirmedClientStatus, normalizeClientStatus } from '../business/clientStatus.js';
import { truncateUtf8Bytes } from '../utils/utf8.js';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
  TRANSACTION: 'transaction',
  MIGRATION: 'migration'
};

export function isQuotaExceededError(error) {
  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || error || '').toLowerCase();
  return code === 'resource-exhausted' || code.endsWith('/resource-exhausted') ||
    msg.includes('quota limit exceeded') || msg.includes('quota exceeded') ||
    msg.includes('free daily read units');
}

export function classifyFirestoreError(error) {
  if (!error) return 'unknown';
  if (isQuotaExceededError(error)) return 'quota-exceeded';
  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || error || '').toLowerCase();
  if (code === 'version_conflict' || code === 'version-conflict' || msg.includes('version_conflict')) {
    return 'version-conflict';
  }
  if (code === 'permission-denied' || code.endsWith('/permission-denied') || msg.includes('missing or insufficient permissions') || msg.includes('permission')) {
    return 'permission-denied';
  }
  if (code === 'unauthenticated' || code.endsWith('/unauthenticated')) {
    return 'unauthenticated';
  }
  if (
    code === 'network-offline' ||
    code === 'unavailable' ||
    code.endsWith('/unavailable') ||
    code === 'deadline-exceeded' ||
    code.endsWith('/deadline-exceeded') ||
    code === 'aborted' ||
    code.endsWith('/aborted') ||
    code === 'cancelled' ||
    code.endsWith('/cancelled') ||
    code === 'internal' ||
    code.endsWith('/internal') ||
    code === 'failed-precondition' ||
    msg.includes('the client is offline') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('webchannel') ||
    msg.includes('transport') ||
    msg.includes('listen') ||
    msg.includes('stream') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('firestore_timeout')
  ) {
    return 'network-offline';
  }
  return 'unknown';
}

export function isTransientStreamError(error) {
  if (!error) return false;
  const kind = classifyFirestoreError(error);
  if (
    kind === 'quota-exceeded' ||
    kind === 'permission-denied' ||
    kind === 'unauthenticated' ||
    kind === 'version-conflict'
  ) {
    return false;
  }
  const code = String(error?.code || '').toLowerCase();
  if (code === 'invalid-argument' || code === 'not-found') {
    return false;
  }
  return true;
}

export function assertOnlineForWrite() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new Error('الاتصال بالإنترنت غير متاح. النظام يعمل حصرياً أونلاين ولا يقبل التعديلات دون تأكيد السحابة.');
    err.code = 'network-offline';
    err.classification = 'network-offline';
    throw err;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded) {
    const err = new Error('Quota limit exceeded. تم إيقاف الكتابة لحماية الحصة حتى استعادة الخدمة.');
    err.code = 'resource-exhausted';
    err.classification = 'quota-exceeded';
    throw err;
  }
  if (auth && !auth.currentUser) {
    const err = new Error('المستخدم غير مسجل الدخول في Firebase Auth.');
    err.code = 'unauthenticated';
    err.classification = 'unauthenticated';
    throw err;
  }
}

export function handleFirestoreError(error, operationType, path, options = {}) {
  const classification = classifyFirestoreError(error);
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    classification,
    code: error?.code || classification,
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
    },
    operationType,
    path
  };
  console.warn('Firestore Notice: ', JSON.stringify(errInfo));
  if (classification === 'quota-exceeded') {
    if (typeof globalThis !== 'undefined') {
      globalThis.__progilicFirestoreQuotaExceeded = true;
    }
    if (!options.rethrow) return null;
  }
  if (!options.rethrow && (!auth?.currentUser || classification === 'permission-denied')) {
    return null;
  }
  const wrapped = error instanceof Error ? error : new Error(JSON.stringify(errInfo));
  if (!wrapped.code) wrapped.code = error?.code || classification;
  wrapped.classification = classification;
  wrapped.errInfo = errInfo;
  throw wrapped;
}

function sanitizeUserId(userId) {
  if (auth && auth.currentUser && auth.currentUser.uid) {
    return auth.currentUser.uid;
  }
  if (!userId || userId === 'gerant_active_user' || String(userId).startsWith('emp_')) {
    return (auth && auth.currentUser && auth.currentUser.uid) || null;
  }
  return userId;
}

// 1. User Profile & Global Pre-aggregated Stats
export async function getUserDataStrict(userId) {
  if (auth && !auth.currentUser) {
    return { status: 'unauthenticated', exists: false, fromCache: false, data: null, error: null };
  }
  userId = sanitizeUserId(userId);
  if (!userId) {
    return { status: 'unauthenticated', exists: false, fromCache: false, data: null, error: null };
  }
  const path = `users/${userId}`;
  try {
    const docRef = doc(db, path);
    const snap = await getDoc(docRef);
    const fromCache = Boolean(snap?.metadata?.fromCache);
    if (!snap.exists()) {
      return { status: 'missing', exists: false, fromCache, data: null, error: null };
    }
    return { status: 'ok', exists: true, fromCache, data: snap.data(), error: null };
  } catch (error) {
    const classification = classifyFirestoreError(error);
    if (classification === 'quota-exceeded' && typeof globalThis !== 'undefined') {
      globalThis.__progilicFirestoreQuotaExceeded = true;
    }
    return {
      status: classification,
      exists: false,
      fromCache: false,
      data: null,
      error
    };
  }
}

export async function getUserData(userId) {
  if (auth && !auth.currentUser) return null;
  userId = sanitizeUserId(userId);
  const path = `users/${userId}`;
  try {
    const docRef = doc(db, path);
    const snap = await getDoc(docRef);
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    return handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserData(userId, data) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  if (!userId) throw new Error('Missing user ID for saveUserData');
  const path = `users/${userId}`;
  try {
    const docRef = doc(db, path);
    await setDoc(docRef, data, { merge: true });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

// 2. Client CRUD & Subcollections Load/Save Engine

// Fetches the clients collection for listing with optional pagination and limit
export async function getClientsPage(userId, limitVal = 100, lastDoc = null) {
  userId = sanitizeUserId(userId);
  const path = `users/${userId}/clients`;
  try {
    const collRef = collection(db, path);
    let q;
    if (lastDoc) {
      q = query(collRef, orderBy('id'), startAfter(lastDoc), limit(limitVal));
    } else {
      q = query(collRef, orderBy('id'), limit(limitVal));
    }
    const snap = await getDocs(q);
    return {
      docs: snap.docs,
      fromCache: Boolean(snap?.metadata?.fromCache),
      clients: snap.docs.map(d => ({ ...d.data(), firestoreId: d.id }))
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

// Fetches all subcollections (programs, issues, requirements, contacts) of a client
export async function getClientSubcollections(userId, clientId) {
  userId = sanitizeUserId(userId);
  const basePath = `users/${userId}/clients/${clientId}`;
  try {
    const [progsSnap, issuesSnap, reqsSnap, contactsSnap] = await Promise.all([
      getDocs(collection(db, `${basePath}/programs`)),
      getDocs(collection(db, `${basePath}/issues`)),
      getDocs(collection(db, `${basePath}/requirements`)),
      getDocs(collection(db, `${basePath}/contacts`))
    ]);

    return {
      programs: progsSnap.docs.map(d => d.data()),
      issues: issuesSnap.docs.map(d => d.data()),
      requirements: reqsSnap.docs.map(d => d.data()),
      contactHistory: contactsSnap.docs.map(d => d.data())
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, basePath, { rethrow: true });
  }
}

// Subscribe selectively to a single open client's 4 subcollections for real-time detail updates
export function subscribeClientSubcollections(userId, clientId, onUpdate, onError) {
  userId = sanitizeUserId(userId);
  if (!userId || !clientId) return () => {};
  const basePath = `users/${userId}/clients/${String(clientId)}`;
  const subNames = [
    { coll: 'programs', field: 'programs' },
    { coll: 'issues', field: 'issues' },
    { coll: 'requirements', field: 'requirements' },
    { coll: 'contacts', field: 'contactHistory' }
  ];
  const unsubs = [];

  for (const { coll, field } of subNames) {
    try {
      const collRef = collection(db, `${basePath}/${coll}`);
      const unsub = onSnapshot(collRef, (snapshot) => {
        const items = snapshot.docs.map(d => d.data());
        if (typeof onUpdate === 'function') {
          onUpdate({
            clientId: String(clientId),
            collectionName: coll,
            fieldName: field,
            items,
            fromCache: Boolean(snapshot.metadata?.fromCache),
            hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites),
            empty: snapshot.empty
          });
        }
      }, (error) => {
        if (typeof onError === 'function') onError(error, coll);
      });
      unsubs.push(unsub);
    } catch (err) {
      if (typeof onError === 'function') onError(err, coll);
    }
  }

  return () => {
    unsubs.forEach(u => {
      try { u(); } catch (_) {}
    });
  };
}

function sanitizeParentClientPayload(clientData = {}) {
  const clean = { ...(clientData || {}) };
  delete clean.issues;
  delete clean.requirements;
  delete clean.contactHistory;
  delete clean._subcollectionsLoaded;
  delete clean.firestoreId;
  delete clean._dirtyLocal;
  if (Array.isArray(clean.versionHistory)) {
    clean.versionHistory = clean.versionHistory
      .filter(h => h && typeof h === 'object')
      .slice(0, 100);
  }
  return clean;
}

// Transaction: Create client, persist initial programs to subcollection, and initialize stats
export async function addClientTransaction(userId, clientData, globalStats) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const userPath = `users/${userId}`;
  const clientId = String(clientData.id);
  const clientPath = `users/${userId}/clients/${clientId}`;

  const rawPrograms = Array.isArray(clientData.programs) ? clientData.programs.filter(Boolean) : [];
  const normalizedPrograms = rawPrograms.map((prog, idx) => {
    const progId = prog.id || (Date.now() + idx + 1);
    return {
      ...prog,
      id: progId,
      versionNum: Math.max(1, Number(prog.versionNum) || 1),
      programName: String(prog.programName || 'غير محدد'),
      platform: String(prog.platform || 'Desktop'),
      type: String(prog.type || 'تجاري'),
      version: String(prog.version || ''),
      installationsCount: Math.max(1, Number(prog.installationsCount) || 1),
      startDate: String(prog.startDate || clientData.startDate || ''),
      endDate: String(prog.endDate || '')
    };
  });

  const programsCount = normalizedPrograms.length;
  const installationsCount = normalizedPrograms.reduce((sum, p) => sum + (Number(p.installationsCount) || 1), 0);
  const programNames = normalizedPrograms.map(p => p.programName).filter(Boolean);
  const activeProg = normalizedPrograms.filter(p => p.endDate).sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
  const resolvedEndDate = clientData.endDate || (activeProg.length > 0 ? activeProg[0].endDate : '');
  const nowIso = new Date().toISOString();

  const issues = Array.isArray(clientData.issues) ? clientData.issues : [];
  const openIssues = issues.filter(i => i && (i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد'));
  const issuesByPriority = clientData.issuesByPriority || {
    عاجل: openIssues.filter(i => i.priority === 'عاجل' || i.priority === 'عاجلة').length,
    عالية: openIssues.filter(i => i.priority === 'عالية').length,
    متوسطة: openIssues.filter(i => i.priority === 'متوسطة').length,
    منخفضة: openIssues.filter(i => i.priority === 'منخفضة' || !i.priority).length
  };
  const reqs = Array.isArray(clientData.requirements) ? clientData.requirements : [];
  const reqsByStatus = clientData.reqsByStatus || {
    مقترح: reqs.filter(r => r.status === 'مقترح' || !r.status).length,
    'قيد الدراسة': reqs.filter(r => r.status === 'قيد الدراسة').length,
    مخطط: reqs.filter(r => r.status === 'مخطط').length,
    منفذ: reqs.filter(r => r.status === 'منفذ').length
  };

  const sanitizedParent = sanitizeParentClientPayload(clientData);

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, userPath);
      const clientRef = doc(db, clientPath);
      const userSnap = typeof tx.get === 'function' ? await tx.get(userRef) : null;
      const userDocData = userSnap && userSnap.exists && userSnap.exists() ? (userSnap.data() || {}) : null;
      const serverStats = userDocData?.stats || null;

      // Write parent client document with accurate summary metadata
      tx.set(clientRef, {
        ...sanitizedParent,
        programs: normalizedPrograms,
        programNames,
        endDate: resolvedEndDate,
        version: 1, // OCC: Initial version
        openIssuesCount: openIssues.length,
        urgentIssuesCount: (issuesByPriority.عاجل || 0) + (issuesByPriority.عالية || 0),
        solvedIssuesCount: issues.filter(i => i && (i.status === 'محلول' || i.status === 'مغلق')).length,
        issuesByPriority,
        requirementsCount: reqs.length,
        reqsByStatus,
        contactsCount: Array.isArray(clientData.contactHistory) ? clientData.contactHistory.length : (clientData.contactsCount || 0),
        programsCount,
        installationsCount,
        versionHistory: Array.isArray(sanitizedParent.versionHistory) ? sanitizedParent.versionHistory : [],
        score: clientData.score !== undefined ? clientData.score : 100,
        updatedAt: nowIso
      });

      // Write each initial program to the programs subcollection atomically
      for (const progDoc of normalizedPrograms) {
        const progRef = doc(db, `${clientPath}/programs/${String(progDoc.id)}`);
        tx.set(progRef, progDoc, { merge: true });
      }

      // Compute atomic stats from authoritative serverStats when present
      const baseStats = serverStats ? { ...serverStats } : { ...(globalStats || {}) };
      const callerAlreadyCounted = Boolean(
        !serverStats &&
        globalStats &&
        typeof globalStats.totalClients === 'number' &&
        globalStats.totalClients > 0
      );

      const nextStats = { ...baseStats };
      if (!callerAlreadyCounted) {
        nextStats.totalClients = (nextStats.totalClients || 0) + 1;
        if (isConfirmedClientStatus(clientData.status)) {
          nextStats.activeClients = (nextStats.activeClients || 0) + 1;
          nextStats.confirmedClients = (nextStats.confirmedClients || 0) + 1;
        } else {
          nextStats.stoppedClients = (nextStats.stoppedClients || 0) + 1;
          nextStats.unconfirmedClients = (nextStats.unconfirmedClients || 0) + 1;
        }
        if (programsCount > 0) {
          nextStats.totalPrograms = (nextStats.totalPrograms || 0) + programsCount;
          nextStats.totalLicensedDevices = (nextStats.totalLicensedDevices || 0) + installationsCount;
        }
        if (openIssues.length > 0) {
          nextStats.totalOpenIssues = (nextStats.totalOpenIssues || 0) + openIssues.length;
        }
      }

      const userPayload = {
        stats: nextStats,
        nid: Math.max(Number(userDocData?.nid || 100), Number(clientData.id) || 100),
        updatedAt: nowIso
      };
      if (!userDocData) {
        userPayload.v = 3;
      }
      tx.set(userRef, userPayload, { merge: true });
    });
    return { version: 1, updatedAt: nowIso };
  } catch (error) {
    handleFirestoreError(error, OperationType.TRANSACTION, clientPath, { rethrow: true });
  }
}

// Backfill recovered programs into client's programs subcollection and sync denormalized counters
export async function backfillClientProgramsTransaction(userId, clientId, programsToWrite = [], counterUpdates = {}, globalStats = null, options = {}) {
  if (auth && !auth.currentUser) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  userId = sanitizeUserId(userId);
  if (!userId || !clientId) return false;

  const clientPath = `users/${userId}/clients/${String(clientId)}`;
  try {
    const batch = writeBatch(db);
    for (const prog of (Array.isArray(programsToWrite) ? programsToWrite : [])) {
      if (!prog || !prog.id) continue;
      const progRef = doc(db, `${clientPath}/programs/${String(prog.id)}`);
      batch.set(progRef, prog, { merge: true });
    }

    const clientRef = doc(db, clientPath);
    batch.set(clientRef, {
      ...counterUpdates,
      updatedAt: new Date().toISOString()
    }, { merge: true });

    if (globalStats) {
      const userRef = doc(db, `users/${userId}`);
      batch.set(userRef, {
        stats: globalStats,
        updatedAt: new Date().toISOString()
      }, { merge: true });
    }

    await batch.commit();
    return true;
  } catch (error) {
    const msg = String(error?.message || '').toLowerCase();
    const isPermErr = error?.code === 'permission-denied' || msg.includes('permission') || msg.includes('permissions');
    if (isPermErr && typeof options?.onPermissionDenied === 'function') {
      options.onPermissionDenied(error);
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, clientPath);
    } catch (_) {}
    return false;
  }
}

// Batch backfill recovered programs for multiple clients at once (max 400 ops per Firestore writeBatch)
export async function backfillClientProgramsBatch(userId, items = [], options = {}) {
  if (auth && !auth.currentUser) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  userId = sanitizeUserId(userId);
  if (!userId || !Array.isArray(items) || items.length === 0) return true;

  const MAX_BATCH_OPS = 400;
  let batch = writeBatch(db);
  let opCount = 0;
  const nowIso = new Date().toISOString();
  let lastPath = `users/${userId}/clients`;

  try {
    for (const item of items) {
      if (!item || !item.clientId) continue;
      const programsToWrite = Array.isArray(item.programsToWrite)
        ? item.programsToWrite.filter(p => p && p.id)
        : [];
      const neededOps = programsToWrite.length + 1;

      if (opCount > 0 && opCount + neededOps > MAX_BATCH_OPS) {
        await batch.commit();
        batch = writeBatch(db);
        opCount = 0;
      }

      const clientPath = `users/${userId}/clients/${String(item.clientId)}`;
      lastPath = clientPath;

      for (const prog of programsToWrite) {
        const progRef = doc(db, `${clientPath}/programs/${String(prog.id)}`);
        batch.set(progRef, prog, { merge: true });
        opCount++;
      }

      const clientRef = doc(db, clientPath);
      batch.set(clientRef, {
        ...(item.counterUpdates || {}),
        updatedAt: nowIso
      }, { merge: true });
      opCount++;
    }

    if (opCount > 0) {
      await batch.commit();
    }
    return true;
  } catch (error) {
    const msg = String(error?.message || '').toLowerCase();
    const isPermErr = error?.code === 'permission-denied' || msg.includes('permission') || msg.includes('permissions');
    if (isPermErr && typeof options?.onPermissionDenied === 'function') {
      options.onPermissionDenied(error);
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, lastPath);
    } catch (_) {}
    return false;
  }
}

// Transaction: Update client and adjust stats atomically if status changed, enforcing OCC baseVersion
export async function updateClientTransaction(userId, clientId, clientData, oldStatus, globalStats, baseVersion = 0) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const userPath = `users/${userId}`;
  const clientPath = `users/${userId}/clients/${clientId}`;
  const nowIso = new Date().toISOString();
  let nextVersion = (Number(baseVersion) || 0) + 1;

  try {
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, userPath);
      const clientRef = doc(db, clientPath);

      // Firestore requires all reads to be executed before all writes
      const docSnap = await tx.get(clientRef);
      const userSnap = typeof tx.get === 'function' ? await tx.get(userRef) : null;

      let serverOldStatus = oldStatus;
      let currentVersion = 0;
      if (docSnap.exists()) {
        const serverData = docSnap.data() || {};
        currentVersion = Number(serverData.version || 0);
        serverOldStatus = serverData.status || oldStatus;
        const expectedBase = Number(baseVersion ?? 0);
        if (currentVersion > expectedBase) {
          const conflictError = new Error('VERSION_CONFLICT');
          conflictError.code = 'VERSION_CONFLICT';
          conflictError.serverData = serverData;
          throw conflictError;
        }
      }

      const sanitizedParent = sanitizeParentClientPayload(clientData);
      nextVersion = Math.max(Number(baseVersion) || 0, currentVersion) + 1;
      tx.update(clientRef, {
        ...sanitizedParent,
        version: nextVersion,
        updatedAt: nowIso
      });

      if (clientData.status && normalizeClientStatus(serverOldStatus) !== normalizeClientStatus(clientData.status)) {
        const serverStats = userSnap && userSnap.exists && userSnap.exists() ? (userSnap.data()?.stats || null) : null;
        const nextStats = { ...(serverStats || globalStats || {}) };

        if (isConfirmedClientStatus(serverOldStatus)) {
          nextStats.activeClients = Math.max(0, (nextStats.activeClients || 0) - 1);
          nextStats.confirmedClients = Math.max(0, (nextStats.confirmedClients || 0) - 1);
        } else {
          nextStats.stoppedClients = Math.max(0, (nextStats.stoppedClients || 0) - 1);
          nextStats.unconfirmedClients = Math.max(0, (nextStats.unconfirmedClients || 0) - 1);
        }

        if (isConfirmedClientStatus(clientData.status)) {
          nextStats.activeClients = (nextStats.activeClients || 0) + 1;
          nextStats.confirmedClients = (nextStats.confirmedClients || 0) + 1;
        } else {
          nextStats.stoppedClients = (nextStats.stoppedClients || 0) + 1;
          nextStats.unconfirmedClients = (nextStats.unconfirmedClients || 0) + 1;
        }

        tx.set(userRef, {
          stats: nextStats,
          updatedAt: nowIso
        }, { merge: true });
      }
    });
    return { version: nextVersion, updatedAt: nowIso };
  } catch (error) {
    if (error?.code === 'VERSION_CONFLICT') {
      throw error;
    }
    handleFirestoreError(error, OperationType.TRANSACTION, clientPath, { rethrow: true });
  }
}

// Transaction: Delete client and adjust stats atomically
export async function deleteClientTransaction(userId, clientId, clientData, globalStats) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const userPath = `users/${userId}`;
  const clientPath = `users/${userId}/clients/${clientId}`;
  const nowIso = new Date().toISOString();

  try {
    // Delete subcollections in a separate batch first
    const basePath = `users/${userId}/clients/${clientId}`;
    const [progs, issues, reqs, contacts] = await Promise.all([
      getDocs(collection(db, `${basePath}/programs`)),
      getDocs(collection(db, `${basePath}/issues`)),
      getDocs(collection(db, `${basePath}/requirements`)),
      getDocs(collection(db, `${basePath}/contacts`))
    ]);

    const batch = writeBatch(db);
    progs.docs.forEach(d => batch.delete(d.ref));
    issues.docs.forEach(d => batch.delete(d.ref));
    reqs.docs.forEach(d => batch.delete(d.ref));
    contacts.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();

    // Run transactional delete for client and atomic stats decrement
    await runTransaction(db, async (tx) => {
      const userRef = doc(db, userPath);
      const clientRef = doc(db, clientPath);
      const clientSnap = typeof tx.get === 'function' ? await tx.get(clientRef) : null;
      const userSnap = typeof tx.get === 'function' ? await tx.get(userRef) : null;
      const serverClient = clientSnap && clientSnap.exists && clientSnap.exists() ? (clientSnap.data() || clientData) : clientData;
      const serverStats = userSnap && userSnap.exists && userSnap.exists() ? (userSnap.data()?.stats || null) : null;

      tx.delete(clientRef);

      if (serverStats || globalStats) {
        const nextStats = { ...(serverStats || globalStats || {}) };
        nextStats.totalClients = Math.max(0, (nextStats.totalClients || 0) - 1);
        if (isConfirmedClientStatus(serverClient.status)) {
          nextStats.activeClients = Math.max(0, (nextStats.activeClients || 0) - 1);
          nextStats.confirmedClients = Math.max(0, (nextStats.confirmedClients || 0) - 1);
        } else if (isUnconfirmedClientStatus(serverClient.status)) {
          nextStats.stoppedClients = Math.max(0, (nextStats.stoppedClients || 0) - 1);
          nextStats.unconfirmedClients = Math.max(0, (nextStats.unconfirmedClients || 0) - 1);
        }

        nextStats.totalPrograms = Math.max(0, (nextStats.totalPrograms || 0) - (serverClient.programsCount || 0));
        nextStats.totalLicensedDevices = Math.max(0, (nextStats.totalLicensedDevices || 0) - (serverClient.installationsCount || 0));
        nextStats.totalOpenIssues = Math.max(0, (nextStats.totalOpenIssues || 0) - (serverClient.openIssuesCount || 0));

        tx.set(userRef, {
          stats: nextStats,
          updatedAt: nowIso
        }, { merge: true });
      }
    });
    return { deleted: true, updatedAt: nowIso };
  } catch (error) {
    handleFirestoreError(error, OperationType.TRANSACTION, clientPath, { rethrow: true });
  }
}

function applySubItemStatsDeltas(serverStats, serverClient, counterUpdates, fallbackGlobalStats) {
  if (!serverStats) {
    return fallbackGlobalStats || null;
  }
  const nextStats = { ...serverStats };
  const prevProgs = Number(serverClient?.programsCount || 0);
  const prevDevices = Number(serverClient?.installationsCount || 0);
  const prevOpenIssues = Number(serverClient?.openIssuesCount || 0);

  if (typeof counterUpdates?.programsCount === 'number') {
    nextStats.totalPrograms = Math.max(0, (nextStats.totalPrograms || 0) + (counterUpdates.programsCount - prevProgs));
  }
  if (typeof counterUpdates?.installationsCount === 'number') {
    nextStats.totalLicensedDevices = Math.max(0, (nextStats.totalLicensedDevices || 0) + (counterUpdates.installationsCount - prevDevices));
  }
  if (typeof counterUpdates?.openIssuesCount === 'number') {
    nextStats.totalOpenIssues = Math.max(0, (nextStats.totalOpenIssues || 0) + (counterUpdates.openIssuesCount - prevOpenIssues));
  }
  if (fallbackGlobalStats && typeof fallbackGlobalStats.averageScore === 'number') {
    nextStats.averageScore = fallbackGlobalStats.averageScore;
  }
  return nextStats;
}

// Save an item inside a client subcollection and run atomic transaction to update summary counters with OCC
export async function saveClientSubItemTransaction(userId, clientId, collectionName, itemId, itemData, counterUpdates, globalStatsUpdates, concurrency = {}) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const clientPath = `users/${userId}/clients/${clientId}`;
  const itemPath = `${clientPath}/${collectionName}/${itemId}`;
  const userPath = `users/${userId}`;
  const nowIso = new Date().toISOString();
  const isProgram = collectionName === 'programs';
  const versionField = isProgram ? 'versionNum' : 'version';
  let nextParentVersion = (Number(concurrency?.baseVersion) || 0) + 1;
  let nextItemVersion = (Number(concurrency?.expectedItemVersion) || 0) + 1;

  try {
    await runTransaction(db, async (tx) => {
      const clientRef = doc(db, clientPath);
      const itemRef = doc(db, itemPath);
      const userRef = doc(db, userPath);

      const clientSnap = typeof tx.get === 'function' ? await tx.get(clientRef) : null;
      const itemSnap = typeof tx.get === 'function' ? await tx.get(itemRef) : null;
      const userSnap = (globalStatsUpdates && typeof tx.get === 'function') ? await tx.get(userRef) : null;
      const serverClient = clientSnap && clientSnap.exists && clientSnap.exists() ? (clientSnap.data() || {}) : {};
      const serverItem = itemSnap && itemSnap.exists && itemSnap.exists() ? (itemSnap.data() || {}) : null;
      const serverStats = userSnap && userSnap.exists && userSnap.exists() ? (userSnap.data()?.stats || null) : null;

      // Subitem-level OCC validation
      const expectedItemVer = concurrency?.expectedItemVersion;
      if (expectedItemVer !== undefined && expectedItemVer !== null) {
        if (!serverItem) {
          const conflictError = new Error('VERSION_CONFLICT');
          conflictError.code = 'VERSION_CONFLICT';
          conflictError.conflictScope = 'subitem';
          conflictError.deletedRemotely = true;
          conflictError.collectionName = collectionName;
          conflictError.itemId = String(itemId);
          conflictError.serverData = serverClient;
          conflictError.serverItem = null;
          throw conflictError;
        }
        const currentItemVer = Number(serverItem[versionField] || 0);
        if (currentItemVer > Number(expectedItemVer)) {
          const conflictError = new Error('VERSION_CONFLICT');
          conflictError.code = 'VERSION_CONFLICT';
          conflictError.conflictScope = 'subitem';
          conflictError.collectionName = collectionName;
          conflictError.itemId = String(itemId);
          conflictError.serverData = serverClient;
          conflictError.serverItem = serverItem;
          throw conflictError;
        }
      } else if (concurrency?.isCreate && serverItem) {
        const conflictError = new Error('VERSION_CONFLICT');
        conflictError.code = 'VERSION_CONFLICT';
        conflictError.conflictScope = 'subitem';
        conflictError.collectionName = collectionName;
        conflictError.itemId = String(itemId);
        conflictError.serverData = serverClient;
        conflictError.serverItem = serverItem;
        throw conflictError;
      }

      // Parent-level OCC validation only when caller has no item-level OCC and explicitly supplied a positive baseVersion
      const hasItemOcc = (expectedItemVer !== undefined && expectedItemVer !== null) || Boolean(concurrency?.isCreate);
      const serverParentVer = Number(serverClient.version || 0);
      if (
        !hasItemOcc &&
        Number(concurrency?.baseVersion) > 0 &&
        clientSnap &&
        clientSnap.exists &&
        clientSnap.exists() &&
        serverParentVer > Number(concurrency.baseVersion)
      ) {
        const conflictError = new Error('VERSION_CONFLICT');
        conflictError.code = 'VERSION_CONFLICT';
        conflictError.conflictScope = 'subitem';
        conflictError.collectionName = collectionName;
        conflictError.itemId = String(itemId);
        conflictError.serverData = serverClient;
        conflictError.serverItem = serverItem;
        throw conflictError;
      }

      const currentServerItemVer = Number(serverItem?.[versionField] || 0);
      nextItemVersion = Math.max(Number(expectedItemVer || 0), currentServerItemVer) + 1;
      nextParentVersion = Math.max(Number(concurrency?.baseVersion || 0), serverParentVer) + 1;

      tx.set(itemRef, {
        ...itemData,
        [versionField]: nextItemVersion
      }, { merge: true });

      tx.update(clientRef, {
        ...counterUpdates,
        version: nextParentVersion,
        updatedAt: nowIso
      });

      if (globalStatsUpdates) {
        const nextStats = applySubItemStatsDeltas(serverStats, serverClient, counterUpdates, globalStatsUpdates);
        if (nextStats) {
          tx.set(userRef, {
            stats: nextStats,
            updatedAt: nowIso
          }, { merge: true });
        }
      }
    });
    return { version: nextParentVersion, itemVersion: nextItemVersion, updatedAt: nowIso };
  } catch (error) {
    if (error?.code === 'VERSION_CONFLICT') {
      throw error;
    }
    handleFirestoreError(error, OperationType.TRANSACTION, itemPath, { rethrow: true });
  }
}

// Delete an item inside a client subcollection and run atomic transaction to update summary counters with OCC
export async function deleteClientSubItemTransaction(userId, clientId, collectionName, itemId, counterUpdates, globalStatsUpdates, concurrency = {}) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const clientPath = `users/${userId}/clients/${clientId}`;
  const itemPath = `${clientPath}/${collectionName}/${itemId}`;
  const userPath = `users/${userId}`;
  const nowIso = new Date().toISOString();
  const isProgram = collectionName === 'programs';
  const versionField = isProgram ? 'versionNum' : 'version';
  let nextParentVersion = (Number(concurrency?.baseVersion) || 0) + 1;

  try {
    await runTransaction(db, async (tx) => {
      const clientRef = doc(db, clientPath);
      const itemRef = doc(db, itemPath);
      const userRef = doc(db, userPath);

      const clientSnap = typeof tx.get === 'function' ? await tx.get(clientRef) : null;
      const itemSnap = typeof tx.get === 'function' ? await tx.get(itemRef) : null;
      const userSnap = (globalStatsUpdates && typeof tx.get === 'function') ? await tx.get(userRef) : null;
      const serverClient = clientSnap && clientSnap.exists && clientSnap.exists() ? (clientSnap.data() || {}) : {};
      const serverItem = itemSnap && itemSnap.exists && itemSnap.exists() ? (itemSnap.data() || {}) : null;
      const serverStats = userSnap && userSnap.exists && userSnap.exists() ? (userSnap.data()?.stats || null) : null;

      const expectedItemVer = concurrency?.expectedItemVersion;
      if (expectedItemVer !== undefined && expectedItemVer !== null) {
        if (!serverItem) {
          const conflictError = new Error('VERSION_CONFLICT');
          conflictError.code = 'VERSION_CONFLICT';
          conflictError.conflictScope = 'subitem';
          conflictError.deletedRemotely = true;
          conflictError.collectionName = collectionName;
          conflictError.itemId = String(itemId);
          conflictError.serverData = serverClient;
          conflictError.serverItem = null;
          throw conflictError;
        }
        const currentItemVer = Number(serverItem[versionField] || 0);
        if (currentItemVer > Number(expectedItemVer)) {
          const conflictError = new Error('VERSION_CONFLICT');
          conflictError.code = 'VERSION_CONFLICT';
          conflictError.conflictScope = 'subitem';
          conflictError.collectionName = collectionName;
          conflictError.itemId = String(itemId);
          conflictError.serverData = serverClient;
          conflictError.serverItem = serverItem;
          throw conflictError;
        }
      }

      const hasItemOcc = expectedItemVer !== undefined && expectedItemVer !== null;
      const serverParentVer = Number(serverClient.version || 0);
      if (
        !hasItemOcc &&
        Number(concurrency?.baseVersion) > 0 &&
        clientSnap &&
        clientSnap.exists &&
        clientSnap.exists() &&
        serverParentVer > Number(concurrency.baseVersion)
      ) {
        const conflictError = new Error('VERSION_CONFLICT');
        conflictError.code = 'VERSION_CONFLICT';
        conflictError.conflictScope = 'subitem';
        conflictError.collectionName = collectionName;
        conflictError.itemId = String(itemId);
        conflictError.serverData = serverClient;
        conflictError.serverItem = serverItem;
        throw conflictError;
      }

      nextParentVersion = Math.max(Number(concurrency?.baseVersion || 0), serverParentVer) + 1;

      tx.delete(itemRef);

      tx.update(clientRef, {
        ...counterUpdates,
        version: nextParentVersion,
        updatedAt: nowIso
      });

      if (globalStatsUpdates) {
        const nextStats = applySubItemStatsDeltas(serverStats, serverClient, counterUpdates, globalStatsUpdates);
        if (nextStats) {
          tx.set(userRef, {
            stats: nextStats,
            updatedAt: nowIso
          }, { merge: true });
        }
      }
    });
    return { version: nextParentVersion, updatedAt: nowIso };
  } catch (error) {
    if (error?.code === 'VERSION_CONFLICT') {
      throw error;
    }
    handleFirestoreError(error, OperationType.TRANSACTION, itemPath, { rethrow: true });
  }
}

// Transaction: Atomically synchronize explicit target software version across matched program records of one client
export async function syncProgramVersionTransaction(userId, clientId, {
  updatedPrograms = [],
  counterUpdates = {},
  versionHistoryEntry = null,
  concurrency = {}
} = {}) {
  assertOnlineForWrite();
  userId = sanitizeUserId(userId);
  const safeClientId = String(clientId);
  const clientPath = `users/${userId}/clients/${safeClientId}`;
  const nowIso = new Date().toISOString();
  const safeUpdatedPrograms = Array.isArray(updatedPrograms) ? updatedPrograms.filter(p => p && p.id !== undefined) : [];
  let nextParentVersion = (Number(concurrency?.baseVersion) || 0) + 1;
  let resultPrograms = [];
  let resultHistory = [];

  try {
    await runTransaction(db, async (tx) => {
      const clientRef = doc(db, clientPath);
      const clientSnap = typeof tx.get === 'function' ? await tx.get(clientRef) : null;
      const serverClient = clientSnap && clientSnap.exists && clientSnap.exists() ? (clientSnap.data() || {}) : {};
      const currentVersion = Number(serverClient.version || 0);

      if (
        concurrency?.baseVersion !== undefined &&
        concurrency?.baseVersion !== null &&
        clientSnap &&
        clientSnap.exists &&
        clientSnap.exists() &&
        currentVersion > Number(concurrency.baseVersion)
      ) {
        const conflictError = new Error('VERSION_CONFLICT');
        conflictError.code = 'VERSION_CONFLICT';
        conflictError.conflictScope = 'versionSync';
        conflictError.serverData = serverClient;
        throw conflictError;
      }

      // Firestore requires all reads before any writes inside a transaction
      const progRefsAndSnaps = [];
      for (const prog of safeUpdatedPrograms) {
        const progRef = doc(db, `${clientPath}/programs/${String(prog.id)}`);
        const progSnap = typeof tx.get === 'function' ? await tx.get(progRef) : null;
        progRefsAndSnaps.push({ prog, progRef, progSnap });
      }

      nextParentVersion = Math.max(Number(concurrency?.baseVersion || 0), currentVersion) + 1;

      const existingHistory = Array.isArray(serverClient.versionHistory) ? [...serverClient.versionHistory] : [];
      if (versionHistoryEntry && !existingHistory.some(h => h && h.id === versionHistoryEntry.id)) {
        existingHistory.unshift(versionHistoryEntry);
      }
      resultHistory = existingHistory.slice(0, 100);

      resultPrograms = [];
      for (const { prog, progRef, progSnap } of progRefsAndSnaps) {
        const serverProg = progSnap && progSnap.exists && progSnap.exists() ? (progSnap.data() || {}) : {};
        const nextProgVersionNum = Math.max(
          Number(prog.versionNum) || 1,
          Number(serverProg.versionNum || 0) + 1
        );
        const mergedProg = {
          ...serverProg,
          ...prog,
          versionNum: nextProgVersionNum
        };
        resultPrograms.push(mergedProg);
        tx.set(progRef, mergedProg, { merge: true });
      }

      const updatedById = new Map(resultPrograms.map(p => [String(p.id), p]));
      const finalInlinePrograms = Array.isArray(counterUpdates.programs)
        ? counterUpdates.programs.map(p => updatedById.get(String(p?.id)) || p)
        : resultPrograms;

      const sanitizedCounters = sanitizeParentClientPayload({
        ...counterUpdates,
        programs: finalInlinePrograms
      });

      tx.update(clientRef, {
        ...sanitizedCounters,
        versionHistory: resultHistory,
        version: nextParentVersion,
        updatedAt: nowIso
      });
    });

    return {
      version: nextParentVersion,
      updatedAt: nowIso,
      updatedPrograms: resultPrograms,
      versionHistory: resultHistory
    };
  } catch (error) {
    if (error?.code === 'VERSION_CONFLICT') {
      throw error;
    }
    handleFirestoreError(error, OperationType.TRANSACTION, clientPath, { rethrow: true });
  }
}

// 3. Tenant-Isolated Employees CRUD operations
export function sanitizeEmployeeForFirestore(emp, tenantId) {
  if (!emp) return null;
  const rawTid = String(tenantId || (auth?.currentUser ? auth.currentUser.uid : 'default')).trim();
  const tid = rawTid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'default';
  const safeId = String(emp.id || `emp_${Date.now()}_${Math.floor(Math.random() * 1000)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `emp_${Date.now()}`;
  const rawFullName = String(emp.fullName || emp.name || 'موظف').trim() || 'موظف';
  const rawName = String(emp.name || emp.fullName || 'موظف').trim() || 'موظف';
  const rawUsername = String(emp.username || safeId).toLowerCase().trim() || safeId.toLowerCase();
  const rawDepartment = String(emp.department || 'pre_vente').trim() || 'pre_vente';
  const rawPosition = String(emp.position || 'موظف').trim() || 'موظف';
  const status = (emp.status === 'معطل' || emp.status === 'inactive') ? 'معطل' : 'نشط';

  const cleanPerms = {};
  if (emp.permissions && typeof emp.permissions === 'object' && !Array.isArray(emp.permissions)) {
    for (const [k, v] of Object.entries(emp.permissions)) {
      if (v !== undefined && k) {
        cleanPerms[truncateUtf8Bytes(String(k), 120)] = Boolean(v);
      }
    }
  }

  const clean = {
    id: safeId,
    tenantId: tid,
    fullName: truncateUtf8Bytes(rawFullName, 100) || 'موظف',
    name: truncateUtf8Bytes(rawName, 100) || 'موظف',
    username: truncateUtf8Bytes(rawUsername, 50) || truncateUtf8Bytes(safeId.toLowerCase(), 50),
    department: truncateUtf8Bytes(rawDepartment, 100) || 'pre_vente',
    status: status,
    position: truncateUtf8Bytes(rawPosition, 100) || 'موظف',
    supervisor: truncateUtf8Bytes(String(emp.supervisor || 'المدير العام (Gérant)').trim() || 'المدير العام (Gérant)', 100),
    phone: truncateUtf8Bytes(String(emp.phone || '').trim(), 30),
    email: truncateUtf8Bytes(String(emp.email || '').trim(), 100),
    tasks: truncateUtf8Bytes(String(emp.tasks || ''), 2000),
    role: truncateUtf8Bytes(String(emp.role || 'employee').trim() || 'employee', 50),
    createdAt: truncateUtf8Bytes(String(emp.createdAt || new Date().toISOString().split('T')[0]), 40),
    updatedAt: new Date().toISOString(),
    permissions: cleanPerms
  };

  if (emp.sessionVersion !== undefined && emp.sessionVersion !== null && Number.isFinite(Number(emp.sessionVersion))) {
    clean.sessionVersion = Math.max(0, Math.floor(Number(emp.sessionVersion)));
  }

  if (emp.adminEmail) clean.adminEmail = truncateUtf8Bytes(String(emp.adminEmail), 100);
  else if (auth?.currentUser?.email) clean.adminEmail = truncateUtf8Bytes(String(auth.currentUser.email), 100);

  if (emp.lastLogin) clean.lastLogin = truncateUtf8Bytes(String(emp.lastLogin), 100);
  if (emp.passwordHash) clean.passwordHash = String(emp.passwordHash);
  if (emp.passwordSalt) clean.passwordSalt = String(emp.passwordSalt);

  return clean;
}

export async function getEmployeesForTenant(tenantId) {
  const safeTenantId = sanitizeUserId(tenantId) || tenantId;
  if (!safeTenantId) return [];
  const path = `users/${safeTenantId}/employees`;
  try {
    const collRef = collection(db, path);
    const snap = await getDocs(collRef);
    return snap.docs.map(d => ({ ...d.data(), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

export async function saveEmployeeForTenant(tenantId, employee) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId) || tenantId;
  if (!safeTenantId || !employee || !employee.id) {
    throw new Error('بيانات الموظف غير مكتملة للحفظ السحابي.');
  }
  const payload = sanitizeEmployeeForFirestore(employee, safeTenantId);
  if (!payload) throw new Error('تعذر تهيئة بيانات الموظف.');
  const path = `users/${safeTenantId}/employees/${payload.id}`;
  try {
    const docRef = doc(db, path);
    await setDoc(docRef, payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function deleteEmployeeForTenant(tenantId, employeeId) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId) || tenantId;
  if (!safeTenantId || !employeeId) {
    throw new Error('معرف الموظف مطلوب للحذف السحابي.');
  }
  const safeId = String(employeeId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/employees/${safeId}`;
  try {
    const docRef = doc(db, path);
    await deleteDoc(docRef);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

export function subscribeEmployeesForTenant(tenantId, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId) || tenantId;
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/employees`;
  try {
    const collRef = collection(db, path);
    return onSnapshot(collRef, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      console.warn("Employees realtime sync notice:", error);
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    console.warn("Failed creating employees subscription:", err);
    return () => {};
  }
}

export async function saveTenantActivity(tenantId, activity) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !activity?.id) return null;
  const safeId = String(activity.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/activities/${safeId}`;
  const payload = {
    id: safeId,
    clientId: activity.clientId ? Number(activity.clientId) : null,
    clientName: truncateUtf8Bytes(String(activity.clientName || ''), 100),
    type: truncateUtf8Bytes(String(activity.type || 'UNKNOWN'), 50) || 'UNKNOWN',
    category: truncateUtf8Bytes(String(activity.category || 'system'), 30) || 'system',
    title: truncateUtf8Bytes(String(activity.title || ''), 200),
    description: truncateUtf8Bytes(String(activity.description || ''), 2000),
    timestamp: truncateUtf8Bytes(String(activity.timestamp || new Date().toISOString()), 40),
    userName: truncateUtf8Bytes(String(activity.userName || ''), 100),
    userRole: truncateUtf8Bytes(String(activity.userRole || ''), 100),
    userId: truncateUtf8Bytes(String(activity.userId || ''), 128),
    actorUid: safeTenantId,
    actorEmail: truncateUtf8Bytes(String(activity.actorEmail || (auth && auth.currentUser && auth.currentUser.email) || ''), 254),
    source: truncateUtf8Bytes(String(activity.source || 'local'), 20) || 'local',
    meta: activity.meta || {}
  };
  try {
    await setDoc(doc(db, path), payload);
    return payload.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function getTenantActivities(tenantId, clientId = null, limitCount = 250) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return null;
  const path = `users/${safeTenantId}/activities`;
  try {
    const activitiesRef = collection(db, path);
    const activitiesQuery = clientId === null
      ? query(activitiesRef, orderBy('timestamp', 'desc'), limit(limitCount))
      : query(activitiesRef, where('clientId', '==', Number(clientId)), limit(limitCount));
    const snapshot = await getDocs(activitiesQuery);
    return snapshot.docs.map(activityDoc => ({
      ...activityDoc.data(),
      id: activityDoc.data().id || activityDoc.id
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

export function subscribeTenantActivities(tenantId, limitCount = 200, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/activities`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('timestamp', 'desc'), limit(limitCount));
    return onSnapshot(q, (snapshot) => {
      const items = snapshot.docs.map(d => ({
        ...d.data(),
        id: d.data().id || d.id
      }));
      if (typeof onUpdate === 'function') {
        onUpdate(items, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}

// 5. Cloud Tenant Backups CRUD
export async function saveTenantBackup(userId, backup) {
  assertOnlineForWrite();
  const safeUid = sanitizeUserId(userId);
  if (!safeUid || !backup?.id) {
    throw new Error('معرف المستخدم والنسخة مطلوبان للحفظ السحابي.');
  }
  const safeId = String(backup.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeUid}/backups/${safeId}`;
  const payload = {
    id: safeId,
    uid: safeUid,
    timestamp: truncateUtf8Bytes(String(backup.timestamp || new Date().toISOString()), 40),
    reason: truncateUtf8Bytes(String(backup.reason || 'نسخة احتياطية سحابية'), 120),
    clientCount: Number(backup.clientCount ?? (Array.isArray(backup.clients) ? backup.clients.length : 0)) || 0,
    nid: Number(backup.nid) || 100,
    stats: backup.stats || null,
    clients: Array.isArray(backup.clients) ? backup.clients : []
  };
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function getTenantBackups(userId, limitCount = 35) {
  const safeUid = sanitizeUserId(userId);
  if (!safeUid) return [];
  const path = `users/${safeUid}/backups`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('timestamp', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

export async function deleteTenantBackup(userId, backupId) {
  assertOnlineForWrite();
  const safeUid = sanitizeUserId(userId);
  if (!safeUid || !backupId) {
    throw new Error('معرف النسخة مطلوب للحذف السحابي.');
  }
  const safeId = String(backupId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeUid}/backups/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

export async function saveTaskForTenant(tenantId, task) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !task || !task.id) {
    throw new Error('بيانات المهمة غير مكتملة للحفظ السحابي.');
  }
  const safeId = String(task.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/tasks/${safeId}`;
  const payload = {
    id: safeId,
    title: truncateUtf8Bytes(String(task.title || ''), 200) || 'مهمة',
    description: truncateUtf8Bytes(String(task.description || ''), 2000),
    clientId: task.clientId ? Number(task.clientId) : null,
    clientName: truncateUtf8Bytes(String(task.clientName || ''), 100),
    contactId: task.contactId ? truncateUtf8Bytes(String(task.contactId), 128) : null,
    assignedStaffId: truncateUtf8Bytes(String(task.assignedStaffId || ''), 100),
    assignedStaffName: truncateUtf8Bytes(String(task.assignedStaffName || ''), 100),
    department: truncateUtf8Bytes(String(task.department || 'pre_vente'), 50) || 'pre_vente',
    dueDate: truncateUtf8Bytes(String(task.dueDate || ''), 30),
    priority: truncateUtf8Bytes(String(task.priority || 'متوسطة'), 30),
    status: truncateUtf8Bytes(String(task.status || 'معلقة'), 30),
    resultNote: truncateUtf8Bytes(String(task.resultNote || ''), 1000),
    completedAt: truncateUtf8Bytes(String(task.completedAt || ''), 30),
    createdAt: truncateUtf8Bytes(String(task.createdAt || new Date().toISOString()), 40),
    updatedAt: truncateUtf8Bytes(String(task.updatedAt || new Date().toISOString()), 40)
  };
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function deleteTaskForTenant(tenantId, taskId) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !taskId) {
    throw new Error('معرف المهمة مطلوب للحذف السحابي.');
  }
  const safeId = String(taskId);
  const path = `users/${safeTenantId}/tasks/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

export function subscribeTasksForTenant(tenantId, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/tasks`;
  try {
    const collRef = collection(db, path);
    return onSnapshot(collRef, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}

export async function batchClassifyClientsStatus(userId, updates = [], nextGlobalStats = null) {
  assertOnlineForWrite();
  const safeUid = sanitizeUserId(userId);
  if (!safeUid) throw new Error('معرف المستخدم غير صالح.');
  const safeUpdates = Array.isArray(updates) ? updates.filter(u => u && u.clientId !== undefined && u.status) : [];
  const nowIso = new Date().toISOString();

  const CHUNK_SIZE = 420;
  try {
    for (let i = 0; i < safeUpdates.length; i += CHUNK_SIZE) {
      const chunk = safeUpdates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const clientRef = doc(db, `users/${safeUid}/clients/${String(item.clientId)}`);
        batch.update(clientRef, {
          status: normalizeClientStatus(item.status),
          version: Math.max(1, Number(item.nextVersion) || (Number(item.baseVersion) || 0) + 1),
          updatedAt: nowIso
        });
      }
      if (i + CHUNK_SIZE >= safeUpdates.length && nextGlobalStats) {
        const userRef = doc(db, `users/${safeUid}`);
        batch.set(userRef, {
          stats: nextGlobalStats,
          updatedAt: nowIso
        }, { merge: true });
      }
      await batch.commit();
    }

    if (safeUpdates.length === 0 && nextGlobalStats) {
      const userRef = doc(db, `users/${safeUid}`);
      await setDoc(userRef, { stats: nextGlobalStats, updatedAt: nowIso }, { merge: true });
    }
    return { updatedCount: safeUpdates.length, updatedAt: nowIso };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${safeUid}/clients`, { rethrow: true });
  }
}

export async function getTenantActivitiesInRange(tenantId, startIso, endIso, limitCount = 500) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return [];
  const path = `users/${safeTenantId}/activities`;
  try {
    const activitiesRef = collection(db, path);
    const constraints = [];
    if (startIso) constraints.push(where('timestamp', '>=', String(startIso)));
    if (endIso) constraints.push(where('timestamp', '<=', String(endIso)));
    constraints.push(orderBy('timestamp', 'desc'));
    constraints.push(limit(Math.max(1, Math.min(1000, Number(limitCount) || 500))));
    const q = query(activitiesRef, ...constraints);
    const snapshot = await getDocs(q);
    return snapshot.docs.map(activityDoc => ({
      ...activityDoc.data(),
      id: activityDoc.data().id || activityDoc.id
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

export function sanitizeWeeklyReportForFirestore(report, uid) {
  const nowIso = new Date().toISOString();
  const fallbackYmd = nowIso.slice(0, 10);
  const safeId = String(report?.id || `week_${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `week_${Date.now()}`;
  const rawPeriodType = String(report?.periodType || '').trim();
  const safePeriodType = (rawPeriodType === 'monthly' || rawPeriodType === 'yearly') ? rawPeriodType : 'weekly';
  const rawWeekStart = String(report?.weekStart || report?.periodStart || '').trim().slice(0, 20);
  const rawWeekEnd = String(report?.weekEnd || report?.periodEnd || '').trim().slice(0, 20);
  const safeWeekStart = rawWeekStart.length >= 8 ? rawWeekStart : fallbackYmd;
  const safeWeekEnd = rawWeekEnd.length >= 8 ? rawWeekEnd : fallbackYmd;
  const rawGeneratedAt = String(report?.generatedAt || nowIso).trim().slice(0, 40);
  const safeGeneratedAt = rawGeneratedAt.length >= 8 ? rawGeneratedAt : nowIso.slice(0, 40);
  const safeNum = (val) => (Number.isFinite(Number(val)) ? Number(val) : 0);

  const rawSummary = report?.summary || {};
  const cleanSummary = {
    totalEvents: safeNum(rawSummary.totalEvents),
    activeClientsCount: safeNum(rawSummary.activeClientsCount),
    newClientsCount: safeNum(rawSummary.newClientsCount),
    confirmedClientsCount: safeNum(rawSummary.confirmedClientsCount),
    contactsCount: safeNum(rawSummary.contactsCount),
    programsAddedCount: safeNum(rawSummary.programsAddedCount),
    devicesAddedCount: safeNum(rawSummary.devicesAddedCount),
    versionUpdatesCount: safeNum(rawSummary.versionUpdatesCount),
    issuesOpenedCount: safeNum(rawSummary.issuesOpenedCount),
    issuesResolvedCount: safeNum(rawSummary.issuesResolvedCount),
    requirementsCount: safeNum(rawSummary.requirementsCount),
    previousTotalEvents: safeNum(rawSummary.previousTotalEvents),
    previousActiveClientsCount: safeNum(rawSummary.previousActiveClientsCount),
    previousContactsCount: safeNum(rawSummary.previousContactsCount),
    previousIssuesResolvedCount: safeNum(rawSummary.previousIssuesResolvedCount)
  };

  return {
    id: safeId,
    uid,
    weekStart: safeWeekStart,
    weekEnd: safeWeekEnd,
    weekOffset: safeNum(report?.weekOffset ?? report?.offset),
    periodType: safePeriodType,
    wilayaScope: truncateUtf8Bytes(String(report?.wilayaScope || 'all').trim() || 'all', 60) || 'all',
    source: truncateUtf8Bytes(String(report?.source || 'firestore'), 30),
    generatedAt: safeGeneratedAt,
    generatedBy: truncateUtf8Bytes(String(report?.generatedBy || ''), 100),
    summary: cleanSummary,
    dailyBreakdown: (Array.isArray(report?.dailyBreakdown) ? report.dailyBreakdown : []).slice(0, 35).map(d => ({
      dayIndex: safeNum(d?.dayIndex),
      dateYmd: truncateUtf8Bytes(String(d?.dateYmd || ''), 20),
      dayNameAr: truncateUtf8Bytes(String(d?.dayNameAr || ''), 30),
      total: safeNum(d?.total),
      contacts: safeNum(d?.contacts),
      programs: safeNum(d?.programs),
      issuesOpened: safeNum(d?.issuesOpened),
      issuesResolved: safeNum(d?.issuesResolved),
      requirements: safeNum(d?.requirements),
      clients: safeNum(d?.clients)
    })),
    topClients: (Array.isArray(report?.topClients) ? report.topClients : []).slice(0, 15).map(c => ({
      clientId: safeNum(c?.clientId),
      fullName: truncateUtf8Bytes(String(c?.fullName || ''), 100),
      company: truncateUtf8Bytes(String(c?.company || ''), 100),
      wilaya: truncateUtf8Bytes(String(c?.wilaya || ''), 50),
      status: truncateUtf8Bytes(String(c?.status || ''), 30),
      totalEvents: safeNum(c?.totalEvents),
      contacts: safeNum(c?.contacts),
      programs: safeNum(c?.programs),
      devicesAdded: safeNum(c?.devicesAdded),
      issuesOpened: safeNum(c?.issuesOpened),
      issuesResolved: safeNum(c?.issuesResolved),
      requirements: safeNum(c?.requirements),
      lastActivityAt: truncateUtf8Bytes(String(c?.lastActivityAt || ''), 40)
    })),
    staffBreakdown: (Array.isArray(report?.staffBreakdown) ? report.staffBreakdown : []).slice(0, 15).map(s => ({
      actorName: truncateUtf8Bytes(String(s?.actorName || ''), 100),
      role: truncateUtf8Bytes(String(s?.role || ''), 60),
      count: safeNum(s?.count)
    })),
    highlights: (Array.isArray(report?.highlights) ? report.highlights : [])
      .slice(0, 10)
      .map(h => truncateUtf8Bytes(String(h || ''), 300))
      .filter(Boolean)
  };
}

export async function saveTenantWeeklyReport(userId, report) {
  assertOnlineForWrite();
  const safeUid = sanitizeUserId(userId);
  if (!safeUid || !report?.id) {
    throw new Error('معرف المستخدم ومعرف التقرير مطلوبان للحفظ في Firestore.');
  }
  const payload = sanitizeWeeklyReportForFirestore(report, safeUid);
  const path = `users/${safeUid}/weeklyReports/${payload.id}`;
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function getTenantWeeklyReports(userId, limitCount = 12) {
  const safeUid = sanitizeUserId(userId);
  if (!safeUid) return [];
  const path = `users/${safeUid}/weeklyReports`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('generatedAt', 'desc'), limit(Math.max(1, Math.min(50, Number(limitCount) || 12))));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path, { rethrow: true });
  }
}

export function subscribeTenantWeeklyReports(userId, limitCount = 12, onUpdate, onError) {
  const safeUid = sanitizeUserId(userId);
  if (!safeUid) return () => {};
  const path = `users/${safeUid}/weeklyReports`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('generatedAt', 'desc'), limit(Math.max(1, Math.min(50, Number(limitCount) || 12))));
    return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}

export async function deleteTenantWeeklyReport(userId, reportId) {
  assertOnlineForWrite();
  const safeUid = sanitizeUserId(userId);
  if (!safeUid || !reportId) {
    throw new Error('معرف التقرير مطلوب للحذف.');
  }
  const safeId = String(reportId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeUid}/weeklyReports/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

// 7. Client Credits & Receivables CRUD & Realtime Sync
const ALLOWED_CREDIT_METHODS = ['CCP / بريدي موب', 'حساب بنكي', 'نقداً (Espèces)', 'شيك', 'تحويل / أخرى'];
const ALLOWED_CREDIT_STATUSES = ['غير مدفوع', 'مدفوع جزئياً', 'مسدد', 'ملغى'];

export function sanitizeCreditForFirestore(credit, userId) {
  const nowIso = new Date().toISOString();
  const fallbackYmd = nowIso.slice(0, 10);
  const safeNum = (val, minVal = 0) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return minVal;
    return Math.max(minVal, Math.round(n * 100) / 100);
  };

  const safeId = String(credit?.id || `crd_${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `crd_${Date.now()}`;

  const totalAmount = Math.max(0.01, safeNum(credit?.totalAmount, 0.01));
  const rawPayments = Array.isArray(credit?.payments) ? credit.payments.filter(Boolean).slice(0, 50) : [];
  const safeMethod = ALLOWED_CREDIT_METHODS.includes(credit?.paymentMethod) ? credit.paymentMethod : ALLOWED_CREDIT_METHODS[0];

  const payments = rawPayments.map((p, idx) => ({
    id: String(p?.id || `pay_${Date.now()}_${idx}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
    amount: safeNum(p?.amount, 0),
    date: truncateUtf8Bytes(String(p?.date || fallbackYmd), 20) || fallbackYmd,
    method: ALLOWED_CREDIT_METHODS.includes(p?.method) ? p.method : safeMethod,
    reference: truncateUtf8Bytes(String(p?.reference || '').trim(), 120),
    note: truncateUtf8Bytes(String(p?.note || '').trim(), 400),
    recordedBy: truncateUtf8Bytes(String(p?.recordedBy || '').trim(), 100),
    recordedAt: truncateUtf8Bytes(String(p?.recordedAt || nowIso), 40)
  }));

  const rawPaid = payments.length > 0
    ? payments.reduce((sum, p) => sum + p.amount, 0)
    : safeNum(credit?.paidAmount, 0);
  const paidAmount = Math.min(totalAmount, safeNum(rawPaid, 0));
  const remainingAmount = safeNum(Math.max(0, totalAmount - paidAmount), 0);

  let status = ALLOWED_CREDIT_STATUSES.includes(credit?.status) ? credit.status : 'غير مدفوع';
  if (status !== 'ملغى') {
    if (remainingAmount <= 0.001) status = 'مسدد';
    else if (paidAmount > 0) status = 'مدفوع جزئياً';
    else status = 'غير مدفوع';
  }

  const rawServiceDate = truncateUtf8Bytes(String(credit?.serviceDate || fallbackYmd).trim(), 20);
  const safeServiceDate = rawServiceDate.length >= 8 ? rawServiceDate : fallbackYmd;
  const rawCreatedAt = truncateUtf8Bytes(String(credit?.createdAt || nowIso).trim(), 40);
  const safeCreatedAt = rawCreatedAt.length >= 8 ? rawCreatedAt : nowIso.slice(0, 40);
  const rawUpdatedAt = truncateUtf8Bytes(String(credit?.updatedAt || nowIso).trim(), 40);
  const safeUpdatedAt = rawUpdatedAt.length >= 8 ? rawUpdatedAt : nowIso.slice(0, 40);

  return {
    id: safeId,
    uid: String(userId || credit?.uid || ''),
    clientId: Number(credit?.clientId) || 0,
    clientName: truncateUtf8Bytes(String(credit?.clientName || 'عميل').trim(), 100) || 'عميل',
    clientCompany: truncateUtf8Bytes(String(credit?.clientCompany || '').trim(), 100),
    clientPhone: truncateUtf8Bytes(String(credit?.clientPhone || '').trim(), 30),
    clientWilaya: truncateUtf8Bytes(String(credit?.clientWilaya || '').trim(), 50),
    serviceType: truncateUtf8Bytes(String(credit?.serviceType || 'خدمة').trim(), 100) || 'خدمة',
    serviceDescription: truncateUtf8Bytes(String(credit?.serviceDescription || '').trim(), 1000),
    serviceDate: safeServiceDate,
    totalAmount,
    paidAmount,
    remainingAmount,
    currency: 'DZD',
    paymentMethod: safeMethod,
    paymentAccountRef: truncateUtf8Bytes(String(credit?.paymentAccountRef || '').trim(), 120),
    dueDate: truncateUtf8Bytes(String(credit?.dueDate || '').trim(), 20),
    status,
    lastPaymentDate: truncateUtf8Bytes(String(credit?.lastPaymentDate || '').trim(), 20),
    lastReminderAt: truncateUtf8Bytes(String(credit?.lastReminderAt || '').trim(), 40),
    reminderCount: Math.max(0, Math.floor(Number(credit?.reminderCount) || 0)),
    notes: truncateUtf8Bytes(String(credit?.notes || '').trim(), 1000),
    payments,
    createdBy: truncateUtf8Bytes(String(credit?.createdBy || '').trim(), 100),
    updatedBy: truncateUtf8Bytes(String(credit?.updatedBy || '').trim(), 100),
    createdAt: safeCreatedAt,
    updatedAt: safeUpdatedAt
  };
}

export async function saveCreditForTenant(tenantId, credit) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !credit || !credit.id) {
    throw new Error('بيانات سجل الكريدي غير مكتملة للحفظ السحابي.');
  }
  const payload = sanitizeCreditForFirestore(credit, safeTenantId);
  const path = `users/${safeTenantId}/credits/${payload.id}`;
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function deleteCreditForTenant(tenantId, creditId) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !creditId) {
    throw new Error('معرف سجل الكريدي مطلوب للحذف.');
  }
  const safeId = String(creditId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/credits/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

export function subscribeCreditsForTenant(tenantId, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/credits`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('updatedAt', 'desc'));
    return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          hasPendingWrites: Boolean(snapshot.metadata?.hasPendingWrites),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}

// 8. Push Notification Devices & Permission-Scoped Notifications CRUD & Realtime Sync
const ALLOWED_PUSH_PERMISSION_STATES = ['granted', 'denied', 'default', 'unsupported'];
const ALLOWED_NOTIF_CATEGORIES = ['credits', 'clients', 'tasks', 'issues', 'programs', 'requirements', 'contacts', 'admin', 'system'];
const ALLOWED_NOTIF_PRIORITIES = ['normal', 'high', 'urgent'];

export function sanitizePushDeviceForFirestore(device, tenantId) {
  const nowIso = new Date().toISOString();
  const safeId = String(device?.id || `dev_${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `dev_${Date.now()}`;
  const permState = ALLOWED_PUSH_PERMISSION_STATES.includes(device?.permissionState)
    ? device.permissionState
    : 'default';

  const rawSub = device?.subscription;
  const cleanSub = (rawSub && typeof rawSub === 'object' && typeof rawSub.endpoint === 'string' && rawSub.keys)
    ? {
        endpoint: String(rawSub.endpoint).slice(0, 1000),
        keys: {
          p256dh: String(rawSub.keys.p256dh || '').slice(0, 300),
          auth: String(rawSub.keys.auth || '').slice(0, 200)
        }
      }
    : null;

  const rawPrefs = device?.prefs && typeof device.prefs === 'object' ? device.prefs : {};
  const cleanPrefs = {};
  for (const [k, v] of Object.entries(rawPrefs)) {
    cleanPrefs[String(k).slice(0, 60)] = Boolean(v);
  }

  return {
    id: safeId,
    uid: String(tenantId || device?.uid || ''),
    staffId: truncateUtf8Bytes(String(device?.staffId || ''), 128),
    staffName: truncateUtf8Bytes(String(device?.staffName || ''), 100),
    active: Boolean(device?.active),
    removed: Boolean(device?.removed),
    platform: truncateUtf8Bytes(String(device?.platform || 'web'), 40) || 'web',
    deviceLabel: truncateUtf8Bytes(String(device?.deviceLabel || ''), 120),
    permissionState: permState,
    endpoint: cleanSub ? cleanSub.endpoint : truncateUtf8Bytes(String(device?.endpoint || ''), 1000),
    subscription: cleanSub,
    prefs: cleanPrefs,
    ...(typeof device?.deviceAttestation === 'string' && /^[a-f0-9]{64}$/.test(device.deviceAttestation)
      ? { deviceAttestation: device.deviceAttestation }
      : {}),
    createdAt: truncateUtf8Bytes(String(device?.createdAt || nowIso), 40),
    updatedAt: truncateUtf8Bytes(String(device?.updatedAt || nowIso), 40)
  };
}

export async function savePushDeviceForTenant(tenantId, device) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !device || !device.id) {
    throw new Error('معرف الجهاز والحساب مطلوبان لحفظ الاشتراك.');
  }
  const payload = sanitizePushDeviceForFirestore(device, safeTenantId);
  const path = `users/${safeTenantId}/pushDevices/${payload.id}`;
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function deletePushDeviceForTenant(tenantId, deviceId) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !deviceId) return false;
  const safeId = String(deviceId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/pushDevices/${safeId}`;
  try {
    await deleteDoc(doc(db, path));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path, { rethrow: true });
  }
}

export function subscribePushDevicesForTenant(tenantId, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/pushDevices`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, limit(100));
    return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          empty: snapshot.empty
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}

export async function getPushDevicesForTenant(tenantId) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return [];
  const path = `users/${safeTenantId}/pushDevices`;
  try {
    const collRef = collection(db, path);
    const snap = await getDocs(query(collRef, limit(100)));
    return snap.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
  } catch (err) {
    console.warn('[PushDevices] Direct getDocs notice:', err?.message || err);
    return [];
  }
}

export async function getNotificationsForTenant(tenantId, limitCount = 60) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return [];
  const path = `users/${safeTenantId}/notifications`;
  try {
    const collRef = collection(db, path);
    const q = query(collRef, orderBy('createdAt', 'desc'), limit(Math.max(1, Math.min(120, Number(limitCount) || 60))));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
  } catch (err) {
    console.warn('[Notifications] Direct getDocs notice:', err?.message || err);
    return [];
  }
}

export function sanitizeNotificationForFirestore(notif, tenantId) {
  const nowIso = new Date().toISOString();
  const safeId = String(notif?.id || `ntf_${Date.now()}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128) || `ntf_${Date.now()}`;
  const category = ALLOWED_NOTIF_CATEGORIES.includes(notif?.category) ? notif.category : 'system';
  const priority = ALLOWED_NOTIF_PRIORITIES.includes(notif?.priority) ? notif.priority : 'normal';
  const safeArr = (arr) => (Array.isArray(arr) ? arr : []).map(x => truncateUtf8Bytes(String(x || ''), 128)).filter(Boolean).slice(0, 50);

  const out = {
    id: safeId,
    uid: String(tenantId || notif?.uid || ''),
    activityId: String(notif?.activityId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
    idempotencyKey: truncateUtf8Bytes(String(notif?.idempotencyKey || safeId), 160),
    type: truncateUtf8Bytes(String(notif?.type || 'SYSTEM'), 60),
    category,
    requiredPerm: truncateUtf8Bytes(String(notif?.requiredPerm || ''), 80),
    actorStaffId: truncateUtf8Bytes(String(notif?.actorStaffId || '').trim() || 'unknown_actor', 128) || 'unknown_actor',
    actorName: truncateUtf8Bytes(String(notif?.actorName || ''), 100),
    targetStaffIds: safeArr(notif?.targetStaffIds),
    targetDepartment: truncateUtf8Bytes(String(notif?.targetDepartment || ''), 60),
    title: truncateUtf8Bytes(String(notif?.title || 'PROGILIC CRM'), 200) || 'PROGILIC CRM',
    body: truncateUtf8Bytes(String(notif?.body || 'تحديث جديد'), 500) || 'تحديث جديد',
    safeBody: truncateUtf8Bytes(String(notif?.safeBody || notif?.body || 'تحديث جديد'), 500) || 'تحديث جديد',
    deepLinkView: truncateUtf8Bytes(String(notif?.deepLinkView || 'dashboard'), 40),
    deepLinkTab: truncateUtf8Bytes(String(notif?.deepLinkTab || ''), 40),
    clientId: notif?.clientId !== null && notif?.clientId !== undefined && Number.isFinite(Number(notif.clientId))
      ? Number(notif.clientId)
      : null,
    entityId: truncateUtf8Bytes(String(notif?.entityId || ''), 128),
    priority,
    readByStaffIds: safeArr(notif?.readByStaffIds),
    dismissedByStaffIds: safeArr(notif?.dismissedByStaffIds),
    createdAt: truncateUtf8Bytes(String(notif?.createdAt || nowIso), 40)
  };
  if (notif?.secondaryPerm) out.secondaryPerm = truncateUtf8Bytes(String(notif.secondaryPerm), 80);
  if (notif?.sensitivityPerm) out.sensitivityPerm = truncateUtf8Bytes(String(notif.sensitivityPerm), 80);
  return out;
}

export async function saveNotificationForTenant(tenantId, notif) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !notif || !notif.id) {
    throw new Error('بيانات الإشعار غير مكتملة للحفظ السحابي.');
  }
  const payload = sanitizeNotificationForFirestore(notif, safeTenantId);
  const path = `users/${safeTenantId}/notifications/${payload.id}`;
  try {
    await setDoc(doc(db, path), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path, { rethrow: true });
  }
}

export async function updateNotificationStateForStaff(tenantId, notificationId, patchFields = {}) {
  assertOnlineForWrite();
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId || !notificationId) return false;
  const safeId = String(notificationId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${safeTenantId}/notifications/${safeId}`;
  const cleanPatch = {};
  if (Array.isArray(patchFields.readByStaffIds)) {
    cleanPatch.readByStaffIds = patchFields.readByStaffIds.map(x => String(x || '').slice(0, 128)).filter(Boolean).slice(0, 50);
  }
  if (Array.isArray(patchFields.dismissedByStaffIds)) {
    cleanPatch.dismissedByStaffIds = patchFields.dismissedByStaffIds.map(x => String(x || '').slice(0, 128)).filter(Boolean).slice(0, 50);
  }
  if (Object.keys(cleanPatch).length === 0) return false;
  try {
    await updateDoc(doc(db, path), cleanPatch);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path, { rethrow: true });
  }
}

export function subscribeNotificationsForTenant(tenantId, limitCount = 60, onUpdate, onError) {
  const safeTenantId = sanitizeUserId(tenantId);
  if (!safeTenantId) return () => {};
  const path = `users/${safeTenantId}/notifications`;
  try {
    const collRef = collection(db, path);
    const q = query(
      collRef,
      orderBy('createdAt', 'desc'),
      limit(Math.max(1, Math.min(120, Number(limitCount) || 60)))
    );
    return onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
      if (typeof onUpdate === 'function') {
        onUpdate(list, {
          fromCache: Boolean(snapshot.metadata?.fromCache),
          empty: snapshot.empty,
          docChanges: typeof snapshot.docChanges === 'function' ? snapshot.docChanges() : []
        });
      }
    }, (error) => {
      if (typeof onError === 'function') onError(error);
    });
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return () => {};
  }
}



