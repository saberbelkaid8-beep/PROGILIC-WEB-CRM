import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getUserData, saveUserData, sanitizeWeeklyReportForFirestore } from '../../src/firebase/service.js';

// Mock Firebase Apps
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(),
  getApp: vi.fn(),
  getApps: vi.fn(() => [])
}));

vi.mock('firebase/auth', () => {
  function MockGoogleAuthProvider() {
    this.setCustomParameters = vi.fn();
  }
  function MockFacebookAuthProvider() {
    this.setCustomParameters = vi.fn();
  }
  function MockOAuthProvider() {
    this.setCustomParameters = vi.fn();
  }
  return {
    getAuth: vi.fn(),
    GoogleAuthProvider: MockGoogleAuthProvider,
    FacebookAuthProvider: MockFacebookAuthProvider,
    OAuthProvider: MockOAuthProvider,
    onAuthStateChanged: vi.fn(),
    setPersistence: vi.fn(() => Promise.resolve()),
    browserLocalPersistence: 'browserLocalPersistence'
  };
});

// Mock Firebase SDK
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  initializeFirestore: vi.fn(() => ({})),
  persistentLocalCache: vi.fn(),
  persistentMultipleTabManager: vi.fn(),
  memoryLocalCache: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: vi.fn(),
  writeBatch: vi.fn(() => ({
    set: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn()
  })),
  enableMultiTabIndexedDbPersistence: vi.fn(() => Promise.resolve()),
  onSnapshot: vi.fn(() => () => {})
}));

import { getDoc, setDoc } from 'firebase/firestore';

describe('Firebase Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should fetch user data correctly', async () => {
    const mockDoc = {
      exists: () => true,
      data: () => ({ v: 3, nid: 105 })
    };
    getDoc.mockResolvedValue(mockDoc);

    const data = await getUserData('test-uid');
    expect(data.v).toBe(3);
    expect(data.nid).toBe(105);
  });

  it('should handle non-existent user data', async () => {
    getDoc.mockResolvedValue({ exists: () => false });
    const data = await getUserData('test-uid');
    expect(data).toBeNull();
  });

  it('should save user data correctly', async () => {
    setDoc.mockResolvedValue(true);
    await saveUserData('test-uid', { v: 3 });
    expect(setDoc).toHaveBeenCalled();
  });

  it('should deduplicate concurrent loadDataFromFirestore calls', async () => {
    const { loadDataFromFirestore } = await import('../../src/business/storage.js');
    const mockUser = { uid: 'test-user-dedup', email: 'test@example.com', emailVerified: true, providerData: [], getIdToken: vi.fn(() => Promise.resolve('mock-token')) };
    
    getDoc.mockImplementation(() => new Promise(res => setTimeout(() => res({ exists: () => true, data: () => ({ v: 3, nid: 100 }) }), 20)));

    const p1 = loadDataFromFirestore(mockUser);
    const p2 = loadDataFromFirestore(mockUser);

    // Both promises should be identical (same in-flight instance)
    expect(p1).toBe(p2);
    await Promise.all([p1, p2]);
  });

  it('should sanitize weekly, monthly, and yearly report payloads to match Firestore security rules', () => {
    const allowedKeys = new Set([
      'id', 'uid', 'weekStart', 'weekEnd', 'weekOffset', 'periodType', 'wilayaScope', 'source',
      'generatedAt', 'generatedBy', 'summary', 'dailyBreakdown', 'topClients', 'staffBreakdown', 'highlights'
    ]);
    const requiredKeys = ['id', 'uid', 'weekStart', 'weekEnd', 'wilayaScope', 'generatedAt', 'summary'];

    const uid = 'z1FY0kWqOOSe78cFv8rqak0mjV03';
    const weeklyPayload = sanitizeWeeklyReportForFirestore({
      id: 'week_2026-11-29_all',
      periodType: 'weekly',
      weekStart: '2026-11-29',
      weekEnd: '2026-12-05',
      weekOffset: 0,
      wilayaScope: 'all',
      source: 'auto-sync',
      generatedAt: '2026-11-30T18:19:05.000Z',
      generatedBy: 'المدير العام',
      summary: { totalEvents: 4, activeClientsCount: 2 },
      dailyBreakdown: Array.from({ length: 7 }, (_, i) => ({ dayIndex: i, dateYmd: '2026-11-29', dayNameAr: 'الأحد', total: i })),
      topClients: [],
      staffBreakdown: [],
      highlights: ['نشاط متميز'],
      wilayaBreakdown: [{ wilaya: 'الجزائر', count: 4 }],
      offset: 0
    }, uid);

    for (const k of requiredKeys) {
      expect(weeklyPayload).toHaveProperty(k);
    }
    for (const k of Object.keys(weeklyPayload)) {
      expect(allowedKeys.has(k)).toBe(true);
    }
    expect(weeklyPayload.id).toBe('week_2026-11-29_all');
    expect(weeklyPayload.id).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(weeklyPayload.uid).toBe(uid);
    expect(weeklyPayload.periodType).toBe('weekly');
    expect(weeklyPayload.weekStart.length).toBeGreaterThanOrEqual(8);
    expect(weeklyPayload.weekEnd.length).toBeGreaterThanOrEqual(8);
    expect(weeklyPayload.generatedAt.length).toBeGreaterThanOrEqual(8);

    // Yearly report retains all 12 months and coerces missing/invalid boundaries safely
    const yearlyPayload = sanitizeWeeklyReportForFirestore({
      id: 'year_2026-01-01_all',
      periodType: 'yearly',
      weekStart: '',
      weekEnd: '',
      generatedAt: '',
      summary: { totalEvents: Number.NaN },
      dailyBreakdown: Array.from({ length: 12 }, (_, i) => ({ dayIndex: i, dateYmd: `2026-${String(i + 1).padStart(2, '0')}-01`, dayNameAr: 'شهر', total: 1 }))
    }, uid);

    expect(yearlyPayload.periodType).toBe('yearly');
    expect(yearlyPayload.dailyBreakdown).toHaveLength(12);
    expect(yearlyPayload.weekStart.length).toBeGreaterThanOrEqual(8);
    expect(yearlyPayload.weekEnd.length).toBeGreaterThanOrEqual(8);
    expect(yearlyPayload.generatedAt.length).toBeGreaterThanOrEqual(8);
    expect(yearlyPayload.summary.totalEvents).toBe(0);
  });
});
