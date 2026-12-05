/**
 * The Ngaren vet network's shared records (Dec 2026): vet brand profiles and
 * Ngaren's review of them, post-visit service reports, Premium Vet Service
 * payout events and back-office dispatch nudges.
 *
 * There are no tables for these yet, so they travel through Supabase
 * `livestock_audit_log`, which every role can read and write (the pattern
 * `tagConfirmations` and the booking changes already use). Each write goes to
 * an on-device queue first, so a vet filing a report without signal loses
 * nothing: unsent rows go up on the next read or write.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSupabaseConfigured } from '@/config';
import { uuidToId } from '@/lib/ids';
import { medianResponseMinutes, PayoutEvent, ServiceReport } from '@/lib/vetService';
import { supabase } from '@/services/supabase';
import { getAcceptances } from './callouts';
import { vets as seededVets } from './mock';
import { Vet } from './types';
import { getVetDirectory } from './vetDirectory';

export const ACTION = {
  profile: 'vet_profile',
  review: 'vet_review',
  report: 'vet_service_report',
  payout: 'vet_payout',
  nudge: 'vet_ops_nudge',
} as const;

type Action = (typeof ACTION)[keyof typeof ACTION];

interface SharedRow {
  action_type: Action;
  entity_type: string;
  entity_id: string;
  after: Record<string, unknown>;
}

const UNSENT_KEY = 'ngaren.vetnetwork.unsent.v1';
const CACHE_KEY = (a: Action) => `ngaren.vetnetwork.cache.${a}.v1`;
const REMOTE_LIMIT = 2000;

async function readJson<T>(key: string, empty: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : empty;
  } catch {
    return empty;
  }
}

async function currentUserId(): Promise<string | undefined> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id;
  } catch {
    return undefined;
  }
}

/** Send whatever is queued. Rows stay queued when there is no signal or no session. */
export async function flushVetNetwork(): Promise<number> {
  const unsent = await readJson<SharedRow[]>(UNSENT_KEY, []);
  if (unsent.length === 0 || !isSupabaseConfigured()) return unsent.length;
  const actorId = await currentUserId();
  if (!actorId) return unsent.length;
  try {
    const { error } = await supabase.from('livestock_audit_log').insert(unsent.map((r) => ({ ...r, actor_id: actorId })));
    if (error) return unsent.length;
    await AsyncStorage.removeItem(UNSENT_KEY);
    return 0;
  } catch {
    return unsent.length;
  }
}

/** Number of vet-network records still waiting for signal. */
export async function unsentVetNetworkCount(): Promise<number> {
  return (await readJson<SharedRow[]>(UNSENT_KEY, [])).length;
}

async function publish(row: SharedRow): Promise<void> {
  // Shown on this device straight away, whether or not it has been sent yet.
  const cache = await readJson<SharedRow['after'][]>(CACHE_KEY(row.action_type), []);
  await AsyncStorage.setItem(CACHE_KEY(row.action_type), JSON.stringify([{ ...row.after, _entity: row.entity_id }, ...cache].slice(0, 500)));
  const unsent = await readJson<SharedRow[]>(UNSENT_KEY, []);
  await AsyncStorage.setItem(UNSENT_KEY, JSON.stringify([...unsent, row]));
  await flushVetNetwork();
}

/** Every record of one kind, newest first: shared ones plus this device's unsent ones. */
async function read(action: Action): Promise<{ entity: string; after: Record<string, unknown> }[]> {
  const local = (await readJson<(Record<string, unknown> & { _entity: string })[]>(CACHE_KEY(action), [])).map((a) => ({ entity: a._entity, after: a }));
  if (!isSupabaseConfigured()) return local;
  await flushVetNetwork();
  try {
    const { data, error } = await supabase
      .from('livestock_audit_log')
      .select('entity_id, after, created_at')
      .eq('action_type', action)
      .order('created_at', { ascending: false })
      .limit(REMOTE_LIMIT);
    if (error || !data) return local;
    const remote = data
      .filter((r) => typeof r.entity_id === 'string' && r.after)
      .map((r) => ({ entity: r.entity_id as string, after: r.after as Record<string, unknown> }));
    // Remote rows win; local ones only add what has not reached the server yet.
    const seen = new Set(remote.map((r) => `${r.entity}|${r.after.at}`));
    return [...remote, ...local.filter((l) => !seen.has(`${l.entity}|${l.after.at}`))].sort((a, b) =>
      String(b.after.at ?? '').localeCompare(String(a.after.at ?? '')),
    );
  } catch {
    return local;
  }
}

/* ------------------------------ brand profiles ------------------------------ */

export interface SharedVetProfile {
  vetId: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  credentials?: string | null;
  specialty?: string | null;
  clinic?: string | null;
  city?: string | null;
  bio?: string | null;
  photoUrl?: string | null;
  services?: string[];
  priceFrom?: number | null;
  workingDays?: string[];
  hours?: string | null;
  serviceRadiusKm?: number | null;
  documents: { id: string; label: string; uri: string }[];
  status: 'draft' | 'pending' | 'approved' | 'rejected';
  submittedAt?: string | null;
  updatedAt: string;
}

export interface VetReview {
  vetId: string;
  status: 'approved' | 'rejected' | 'suspended';
  reason?: string | null;
  premium: boolean;
  by: string;
  at: string;
}

export type MergedVetProfile = SharedVetProfile & {
  premium: boolean;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
};

export async function publishVetProfile(p: SharedVetProfile): Promise<void> {
  await publish({ action_type: ACTION.profile, entity_type: 'vet', entity_id: p.vetId, after: { ...p, at: p.updatedAt } as unknown as Record<string, unknown> });
}

export async function publishVetReview(r: VetReview): Promise<void> {
  await publish({ action_type: ACTION.review, entity_type: 'vet', entity_id: r.vetId, after: r as unknown as Record<string, unknown> });
}

/** A profile with Ngaren's latest review applied, when that review is newer than the vet's last submission. */
export function applyReview(p: SharedVetProfile, review: VetReview | undefined): MergedVetProfile {
  if (!review) return { ...p, premium: false };
  const submitted = p.status === 'pending' ? (p.submittedAt ?? p.updatedAt) : '';
  const reviewWins = !submitted || review.at >= submitted;
  return {
    ...p,
    premium: review.premium && review.status === 'approved',
    status: reviewWins ? (review.status === 'suspended' ? 'rejected' : review.status) : p.status,
    reviewedBy: review.by,
    reviewedAt: review.at,
    rejectionReason: reviewWins && review.status !== 'approved' ? (review.reason ?? null) : null,
  };
}

/** Every vet's latest shared profile with Ngaren's review applied. */
export async function getSharedVetProfiles(): Promise<MergedVetProfile[]> {
  const [profiles, reviews] = await Promise.all([read(ACTION.profile), read(ACTION.review)]);
  const latestReview = new Map<string, VetReview>();
  for (const r of reviews) if (!latestReview.has(r.entity)) latestReview.set(r.entity, r.after as unknown as VetReview);
  const out = new Map<string, MergedVetProfile>();
  for (const p of profiles) {
    if (out.has(p.entity)) continue;
    out.set(p.entity, applyReview({ ...(p.after as unknown as SharedVetProfile), vetId: p.entity }, latestReview.get(p.entity)));
  }
  return [...out.values()];
}

/* ------------------------------ service reports ------------------------------ */

export async function submitServiceReport(r: ServiceReport): Promise<void> {
  await publish({ action_type: ACTION.report, entity_type: 'booking', entity_id: r.bookingId, after: r as unknown as Record<string, unknown> });
}

/** The latest report per booking. */
export async function getServiceReports(): Promise<Map<string, ServiceReport>> {
  const out = new Map<string, ServiceReport>();
  for (const r of await read(ACTION.report)) if (!out.has(r.entity)) out.set(r.entity, { ...(r.after as unknown as ServiceReport), bookingId: r.entity });
  return out;
}

/* ---------------------------------- payouts ---------------------------------- */

export async function addPayoutEvent(e: PayoutEvent): Promise<void> {
  await publish({ action_type: ACTION.payout, entity_type: 'booking', entity_id: e.bookingId, after: e as unknown as Record<string, unknown> });
}

export async function getPayoutEvents(): Promise<Map<string, PayoutEvent[]>> {
  const out = new Map<string, PayoutEvent[]>();
  for (const r of await read(ACTION.payout)) {
    const list = out.get(r.entity) ?? [];
    list.push({ ...(r.after as unknown as PayoutEvent), bookingId: r.entity });
    out.set(r.entity, list);
  }
  return out;
}

/* ----------------------------- dispatch & support ----------------------------- */

export interface Nudge {
  bookingId: string;
  kind: 'vet_reminder' | 'farmer_update' | 'report_chase' | 'reassigned' | 'note';
  note?: string;
  by: string;
  at: string;
}

async function notifyUser(userId: string | undefined, title: string, body: string): Promise<boolean> {
  if (!userId || !isSupabaseConfigured()) return false;
  try {
    const { error } = await supabase.from('notifications').insert({ user_id: userId, type: 'vet_request', title, body });
    return !error;
  } catch {
    return false;
  }
}

/** Log a back-office action on a booking and, when there is someone to tell, notify them in-app. */
export async function sendNudge(n: Nudge, notifyUserId?: string, message?: { title: string; body: string }): Promise<{ notified: boolean }> {
  await publish({ action_type: ACTION.nudge, entity_type: 'booking', entity_id: n.bookingId, after: n as unknown as Record<string, unknown> });
  const notified = message ? await notifyUser(notifyUserId, message.title, message.body) : false;
  return { notified };
}

export async function getNudges(): Promise<Map<string, Nudge[]>> {
  const out = new Map<string, Nudge[]>();
  for (const r of await read(ACTION.nudge)) {
    const list = out.get(r.entity) ?? [];
    list.push({ ...(r.after as unknown as Nudge), bookingId: r.entity });
    out.set(r.entity, list);
  }
  return out;
}

/**
 * Hand a booking to another vet. Admins can edit bookings; the booking goes
 * back to "requested" for the new vet, who is told in-app.
 */
export async function reassignBooking(bookingId: string, vet: { userId: string; name: string }, by: string): Promise<void> {
  const { data, error } = await supabase
    .from('vet_support_requests')
    .update({ preferred_vet_id: vet.userId, status: 'pending' })
    .eq('id', bookingId)
    .select('id, animal_name, issue_category, preferred_date');
  if (error) throw error;
  if (!data?.length) throw new Error('Booking not updated');
  const row = data[0] as Record<string, unknown>;
  await sendNudge(
    { bookingId, kind: 'reassigned', note: `Assigned to ${vet.name}`, by, at: new Date().toISOString() },
    vet.userId,
    { title: 'New booking assigned to you', body: `${row.issue_category ?? 'Visit'} for ${row.animal_name ?? 'an animal'}${row.preferred_date ? ` on ${row.preferred_date}` : ''}. Ngaren support assigned it to you.` },
  );
}

/** Alert vets about a booking again, exactly as a new booking does. */
export async function realertVets(c: { uuid?: string; vetUserId?: string; animal: string; service?: string; urgency: string; notes?: string }, by: string): Promise<boolean> {
  if (!c.uuid || !isSupabaseConfigured()) return false;
  let ok = true;
  await supabase.functions
    .invoke('notify-vet', {
      body: {
        request_id: c.uuid,
        preferred_vet_id: c.vetUserId ?? null,
        animal_name: c.animal,
        issue_category: c.service ?? 'Visit',
        urgency: c.urgency === 'Emergency' ? 'urgent' : 'routine',
        issue_description: c.notes ?? '',
      },
    })
    .catch(() => {
      ok = false;
    });
  await publish({ action_type: ACTION.nudge, entity_type: 'booking', entity_id: c.uuid, after: { bookingId: c.uuid, kind: 'vet_reminder', note: 'Vets re-alerted', by, at: new Date().toISOString() } });
  return ok;
}

/* ------------------------------ bookable vets ------------------------------ */

function profileToVet(p: MergedVetProfile): Vet {
  return {
    id: uuidToId(p.vetId),
    userId: p.vetId,
    name: p.name,
    clinic: p.clinic ?? '',
    specialty: p.specialty ?? 'Veterinarian',
    distanceKm: 0,
    rating: 0,
    reviews: 0,
    available: true,
    credentials: p.credentials ?? undefined,
    photo: p.photoUrl ?? undefined,
    tagline: p.bio ?? undefined,
    bio: p.bio ?? null,
    accredited: p.status === 'approved',
    premium: p.premium,
    services: p.services,
    priceFrom: p.priceFrom ?? null,
    workingDays: p.workingDays,
    hours: p.hours ?? null,
  };
}

/** Joins a listed vet with their shared profile and their record on Ngaren. */
export function enrichVet(
  v: Vet,
  profile: MergedVetProfile | undefined,
  stats: { responseMinutes: number | null; jobs: number } | undefined,
): Vet {
  const fromProfile = profile ? profileToVet(profile) : undefined;
  return {
    ...v,
    ...(fromProfile
      ? {
          name: fromProfile.name || v.name,
          clinic: fromProfile.clinic || v.clinic,
          specialty: profile?.specialty ? fromProfile.specialty : v.specialty,
          credentials: fromProfile.credentials ?? v.credentials,
          photo: fromProfile.photo ?? v.photo,
          tagline: fromProfile.tagline ?? v.tagline,
          bio: fromProfile.bio,
          accredited: fromProfile.accredited,
          premium: fromProfile.premium,
          services: fromProfile.services?.length ? fromProfile.services : v.services,
          priceFrom: fromProfile.priceFrom ?? v.priceFrom,
          workingDays: fromProfile.workingDays ?? v.workingDays,
          hours: fromProfile.hours ?? v.hours,
        }
      : {}),
    ...(stats ? { responseMinutes: stats.responseMinutes ?? v.responseMinutes, jobsCompleted: Math.max(stats.jobs, v.jobsCompleted ?? 0) } : {}),
  };
}

/** Response time and visits on Ngaren per vet, from shared acceptances and reports. */
export async function getVetStats(): Promise<Map<string, { responseMinutes: number | null; jobs: number }>> {
  if (!isSupabaseConfigured()) return new Map();
  const [acceptances, reports, created] = await Promise.all([
    getAcceptances(),
    getServiceReports(),
    supabase
      .from('vet_support_requests')
      .select('id, created_at')
      .then(
        (r) => new Map(((r.data ?? []) as { id: string; created_at: string }[]).map((x) => [x.id, x.created_at])),
        () => new Map<string, string>(),
      ),
  ]);
  const samples = new Map<string, { createdAt: string; acceptedAt: string }[]>();
  for (const [bookingId, a] of acceptances) {
    // A farmer only sees their own bookings, so only those times are known on their phone.
    const createdAt = created.get(bookingId);
    if (!createdAt) continue;
    samples.set(a.vetUserId, [...(samples.get(a.vetUserId) ?? []), { createdAt, acceptedAt: a.at }]);
  }
  const jobs = new Map<string, number>();
  for (const r of reports.values()) jobs.set(r.vetUserId, (jobs.get(r.vetUserId) ?? 0) + 1);
  const out = new Map<string, { responseMinutes: number | null; jobs: number }>();
  for (const id of new Set([...samples.keys(), ...jobs.keys()])) {
    out.set(id, { responseMinutes: medianResponseMinutes(samples.get(id) ?? []), jobs: jobs.get(id) ?? 0 });
  }
  return out;
}

/**
 * The vets a farmer can book: the live directory and every vet Ngaren has
 * approved, each with their brand profile and record. The seeded sample vets
 * appear only while no real vet is known, so a pilot never mixes the two.
 */
export async function getBookableVets(): Promise<Vet[]> {
  const [directory, profiles, stats] = await Promise.all([
    getVetDirectory(),
    getSharedVetProfiles().catch(() => [] as MergedVetProfile[]),
    getVetStats().catch(() => new Map<string, { responseMinutes: number | null; jobs: number }>()),
  ]);
  const byVet = new Map(profiles.map((p) => [p.vetId, p]));
  const real = directory.filter((v) => !!v.userId);
  const approved = profiles.filter((p) => p.status === 'approved' && !real.some((v) => v.userId === p.vetId)).map(profileToVet);
  // A vet Ngaren has turned down or suspended is not bookable, even if listed.
  const blocked = (v: Vet) => {
    const p = v.userId ? byVet.get(v.userId) : undefined;
    return !!p?.reviewedAt && p.status === 'rejected';
  };
  const list = [...real, ...approved]
    .filter((v) => !blocked(v))
    .map((v) => enrichVet(v, v.userId ? byVet.get(v.userId) : undefined, v.userId ? stats.get(v.userId) : undefined));
  return list.length ? list : seededVets;
}
