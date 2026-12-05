jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../../config', () => ({ isSupabaseConfigured: () => true }));

/** A tiny in-memory livestock_audit_log, plus switches for offline and the RPC. */
const mockDb: { rows: Record<string, unknown>[]; offline: boolean; rpc: unknown[] | null } = { rows: [], offline: false, rpc: null };

function mockQuery(table: string) {
  const filters: [string, unknown][] = [];
  const q = {
    select: () => q,
    eq: (col: string, val: unknown) => (filters.push([col, val]), q),
    order: () => q,
    limit: () => q,
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      if (mockDb.offline) return Promise.reject(new Error('offline')).then(res, rej);
      const data = table === 'livestock_audit_log' ? mockDb.rows.filter((r) => filters.every(([c, v]) => r[c] === v)).reverse() : [];
      return Promise.resolve({ data, error: null }).then(res, rej);
    },
    insert: (rows: Record<string, unknown>[] | Record<string, unknown>) => {
      if (mockDb.offline) return Promise.resolve({ error: { message: 'offline' } });
      for (const r of Array.isArray(rows) ? rows : [rows]) mockDb.rows.push({ ...r, created_at: new Date().toISOString() });
      return Promise.resolve({ error: null });
    },
  };
  return q;
}

jest.mock('../../services/supabase', () => ({
  supabase: {
    from: (t: string) => mockQuery(t),
    rpc: () => Promise.resolve(mockDb.rpc ? { data: mockDb.rpc, error: null } : { data: null, error: { code: 'PGRST202' } }),
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } } }) },
  },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { vets as seededVets } from '../mock';
import {
  applyReview,
  flushVetNetwork,
  getBookableVets,
  getServiceReports,
  getSharedVetProfiles,
  publishVetProfile,
  publishVetReview,
  SharedVetProfile,
  submitServiceReport,
  unsentVetNetworkCount,
} from '../vetNetwork';

const VET = '3f2b1c9e-1234-4abc-9def-001122334455';
const profile = (over: Partial<SharedVetProfile> = {}): SharedVetProfile => ({
  vetId: VET,
  name: 'Dr. Grace Auma',
  specialty: 'Large animal / Cattle',
  services: ['Treatment', 'Vaccination'],
  documents: [],
  status: 'pending',
  submittedAt: '2026-12-05T08:00:00Z',
  updatedAt: '2026-12-05T08:00:00Z',
  ...over,
});

beforeEach(async () => {
  mockDb.rows = [];
  mockDb.offline = false;
  mockDb.rpc = null;
  await AsyncStorage.clear();
});

describe('applyReview', () => {
  it('applies Ngaren approval and Premium', () => {
    expect(applyReview(profile(), { vetId: VET, status: 'approved', premium: true, by: 'Admin', at: '2026-12-05T09:00:00Z' })).toMatchObject({ status: 'approved', premium: true });
  });

  it('lets a resubmission after the review go back to pending', () => {
    const resubmitted = profile({ submittedAt: '2026-12-05T10:00:00Z' });
    expect(applyReview(resubmitted, { vetId: VET, status: 'rejected', reason: 'Licence unreadable', premium: false, by: 'Admin', at: '2026-12-05T09:00:00Z' }).status).toBe('pending');
  });

  it('never grants Premium without approval', () => {
    expect(applyReview(profile(), { vetId: VET, status: 'rejected', premium: true, by: 'Admin', at: '2026-12-05T09:00:00Z' }).premium).toBe(false);
  });
});

describe('shared vet profiles', () => {
  it('reach another phone through the audit log, with the review applied', async () => {
    await publishVetProfile(profile());
    await publishVetReview({ vetId: VET, status: 'approved', premium: true, by: 'Admin', at: '2026-12-05T09:00:00Z' });
    expect(mockDb.rows.map((r) => r.action_type)).toEqual(['vet_profile', 'vet_review']);
    await AsyncStorage.clear(); // a different phone
    const [p] = await getSharedVetProfiles();
    expect(p).toMatchObject({ vetId: VET, name: 'Dr. Grace Auma', status: 'approved', premium: true });
  });
});

describe('bookable vets', () => {
  it('keeps the sample vets while no real vet is known', async () => {
    expect(await getBookableVets()).toBe(seededVets);
  });

  it('lists approved vets with their brand, and drops the sample vets', async () => {
    await publishVetProfile(profile({ status: 'pending' }));
    await publishVetReview({ vetId: VET, status: 'approved', premium: false, by: 'Admin', at: '2026-12-05T09:00:00Z' });
    const list = await getBookableVets();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ userId: VET, name: 'Dr. Grace Auma', accredited: true, premium: false, services: ['Treatment', 'Vaccination'] });
  });

  it('hides a vet Ngaren turned down, even if the directory lists them', async () => {
    mockDb.rpc = [{ user_id: VET, full_name: 'Dr. Grace Auma', rating: 4, reviews: 1 }];
    await publishVetProfile(profile());
    await publishVetReview({ vetId: VET, status: 'rejected', reason: 'No licence', premium: false, by: 'Admin', at: '2026-12-05T09:00:00Z' });
    expect(await getBookableVets()).toBe(seededVets);
  });
});

describe('offline service reports', () => {
  const report = { bookingId: 'b1', vetUserId: VET, vetName: 'Dr. Grace Auma', findings: 'Hoof abscess front left', treatment: 'Drained', followUp: 'none' as const, at: '2026-12-05T11:00:00Z' };

  it('are kept on the phone, shown at once, and sent when signal returns', async () => {
    mockDb.offline = true;
    await submitServiceReport(report);
    expect(await unsentVetNetworkCount()).toBe(1);
    expect((await getServiceReports()).get('b1')?.findings).toBe('Hoof abscess front left');

    mockDb.offline = false;
    expect(await flushVetNetwork()).toBe(0);
    expect(mockDb.rows).toHaveLength(1);
    expect(mockDb.rows[0]).toMatchObject({ action_type: 'vet_service_report', entity_id: 'b1', actor_id: 'me' });
  });

  it('are not duplicated when the local and shared copies are both read', async () => {
    await submitServiceReport(report);
    expect((await getServiceReports()).size).toBe(1);
  });
});
