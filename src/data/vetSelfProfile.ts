/**
 * Vet self-enlisting (Oct 20 2026 vet spec 1). A veterinarian maintains their
 * OWN professional profile and uploads the required documents (practising
 * licence, ID, certificates). The submission goes to Ngaren for maker-checker
 * approval; the vet is only "active" in the app once an admin approves it.
 *
 * Distinct from `vetEnlistments` (admin-created LISTINGS) and `localProviderStatus`
 * (admin-driven lifecycle of a listing). Keyed by the vet's auth user id.
 *
 * Dec 2026: the profile is also the vet's public brand (photo, services,
 * starting price, availability window), and it is shared through the vet
 * network (`vetNetwork.ts`) so the admin and farmers see it on their own
 * phones. This device's copy is kept for offline use; the shared copy wins
 * when it is newer.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSharedVetProfiles, MergedVetProfile, publishVetProfile, publishVetReview, SharedVetProfile } from './vetNetwork';

const KEY = 'ngaren.vet.selfprofile.v1';

export type VetProfileStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export interface VetDocument {
  id: string;
  label: string;
  uri: string;
}

export interface VetSelfProfile {
  vetId: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  /** Licence number / qualifications (e.g. "BVM, Reg. #12345"). */
  credentials?: string | null;
  specialty?: string | null;
  clinic?: string | null;
  city?: string | null;
  bio?: string | null;
  /** Brand profile (Dec 2026). */
  photoUrl?: string | null;
  services?: string[];
  priceFrom?: number | null;
  workingDays?: string[];
  hours?: string | null;
  serviceRadiusKm?: number | null;
  /** Enrolled in Ngaren Premium Vet Service; set by Ngaren on review. */
  premium?: boolean;
  documents: VetDocument[];
  status: VetProfileStatus;
  submittedAt?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  updatedAt: string;
}

async function getLocalProfiles(): Promise<VetSelfProfile[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as VetSelfProfile[]) : [];
  } catch {
    return [];
  }
}

async function setLocalProfiles(all: VetSelfProfile[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // best-effort
  }
}

const newest = (a: string | null | undefined, b: string | null | undefined) => String(a ?? '') >= String(b ?? '');

/** This device's profiles merged with the shared ones; the newer of each wins. */
export async function getAllVetProfiles(): Promise<VetSelfProfile[]> {
  const [local, shared] = await Promise.all([getLocalProfiles(), getSharedVetProfiles().catch(() => [] as MergedVetProfile[])]);
  const out = new Map<string, VetSelfProfile>(local.map((p) => [p.vetId, p]));
  for (const s of shared) {
    const mine = out.get(s.vetId);
    const sharedAt = s.reviewedAt && newest(s.reviewedAt, s.updatedAt) ? s.reviewedAt : s.updatedAt;
    const mineAt = mine?.reviewedAt && newest(mine.reviewedAt, mine.updatedAt) ? mine.reviewedAt : mine?.updatedAt;
    if (!mine || newest(sharedAt, mineAt)) out.set(s.vetId, { ...mine, ...s });
    // Ngaren's decision always comes from the shared copy.
    else if (s.reviewedAt && (!mine.reviewedAt || s.reviewedAt > mine.reviewedAt)) {
      out.set(s.vetId, { ...mine, status: s.status, premium: s.premium, reviewedBy: s.reviewedBy, reviewedAt: s.reviewedAt, rejectionReason: s.rejectionReason });
    }
  }
  return [...out.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function getVetProfile(vetId: string): Promise<VetSelfProfile | undefined> {
  return (await getAllVetProfiles()).find((p) => p.vetId === vetId);
}

function toShared(p: VetSelfProfile): SharedVetProfile {
  return {
    vetId: p.vetId,
    name: p.name,
    email: p.email ?? null,
    phone: p.phone ?? null,
    credentials: p.credentials ?? null,
    specialty: p.specialty ?? null,
    clinic: p.clinic ?? null,
    city: p.city ?? null,
    bio: p.bio ?? null,
    photoUrl: p.photoUrl ?? null,
    services: p.services ?? [],
    priceFrom: p.priceFrom ?? null,
    workingDays: p.workingDays ?? [],
    hours: p.hours ?? null,
    serviceRadiusKm: p.serviceRadiusKm ?? null,
    // Only documents that reached the server can be opened on another phone.
    documents: p.documents.filter((d) => /^https?:\/\//.test(d.uri)),
    status: p.status,
    submittedAt: p.submittedAt ?? null,
    updatedAt: p.updatedAt,
  };
}

export async function saveVetProfile(
  profile: Omit<VetSelfProfile, 'updatedAt'> & Partial<Pick<VetSelfProfile, 'updatedAt'>>,
): Promise<VetSelfProfile> {
  const all = await getLocalProfiles();
  const record: VetSelfProfile = { ...profile, updatedAt: new Date().toISOString() };
  await setLocalProfiles([record, ...all.filter((p) => p.vetId !== profile.vetId)]);
  // Drafts stay on the phone; anything submitted or live is shared.
  if (record.status !== 'draft') await publishVetProfile(toShared(record)).catch(() => undefined);
  return record;
}

/** Move the vet's profile into Ngaren review (pending). */
export async function submitVetProfile(vetId: string): Promise<void> {
  const all = await getLocalProfiles();
  const now = new Date().toISOString();
  const next = all.map((p) => (p.vetId === vetId ? { ...p, status: 'pending' as const, submittedAt: now, updatedAt: now, rejectionReason: null } : p));
  await setLocalProfiles(next);
  const mine = next.find((p) => p.vetId === vetId);
  if (mine) await publishVetProfile(toShared(mine)).catch(() => undefined);
}

/** Ngaren's decision on a vet: approve (optionally into Premium), request changes, or suspend. */
export async function setVetProfileReview(
  vetId: string,
  status: 'approved' | 'rejected',
  reviewedBy: string,
  rejectionReason?: string,
  premium = false,
): Promise<void> {
  const all = await getLocalProfiles();
  const now = new Date().toISOString();
  await setLocalProfiles(
    all.map((p) =>
      p.vetId === vetId
        ? { ...p, status, premium: status === 'approved' && premium, reviewedBy, reviewedAt: now, updatedAt: now, rejectionReason: status === 'rejected' ? rejectionReason ?? null : null }
        : p,
    ),
  );
  await publishVetReview({ vetId, status, reason: status === 'rejected' ? rejectionReason ?? null : null, premium: status === 'approved' && premium, by: reviewedBy, at: now }).catch(() => undefined);
}

/** Enrol an approved vet in, or remove them from, Premium Vet Service. */
export async function setVetPremium(vetId: string, premium: boolean, by: string): Promise<void> {
  await setVetProfileReview(vetId, 'approved', by, undefined, premium);
}
