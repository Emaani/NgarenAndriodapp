/**
 * Ngaren vet network rules, kept pure so they can be tested and shared by the
 * farmer, vet and admin screens (Dec 2026, "Uber-grade" vet access):
 *
 *  - ranking for Find a Vet (recommended / nearest / top rated / available now)
 *  - response time and profile completeness, which drive the vet's brand badges
 *  - dispatch health of a booking against its SLA, which drives back-office nudges
 *  - the post-visit service report check and the Premium Vet Service payout state
 */
import type { CalloutRequest, CalloutUrgency, Vet } from '@/data/types';

/* ------------------------------- SLA & dispatch ------------------------------- */

/** Response windows agreed for the managed-health MVP (Sep 3 2026): emergency 4 h, routine 48 h. */
export const SLA_MS: Record<CalloutUrgency, number> = {
  Emergency: 4 * 60 * 60 * 1000,
  Routine: 48 * 60 * 60 * 1000,
};

/** Back office steps in once half the window has gone without an answer. */
export const AT_RISK_SHARE = 0.5;

export type DispatchState = 'on_track' | 'at_risk' | 'breached' | 'visit_overdue' | 'report_due' | 'rematch' | 'closed';

export interface DispatchInfo {
  state: DispatchState;
  /** Milliseconds left in the response window (negative once breached); null when not waiting on a vet. */
  remainingMs: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's date as YYYY-MM-DD in local time. */
export function localDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Where a booking stands, from the back office's point of view.
 * `hasReport` is whether the vet has filed the post-visit service report.
 */
export function dispatchState(
  c: Pick<CalloutRequest, 'status' | 'urgency' | 'createdAtIso' | 'scheduledFor' | 'cancelled'>,
  hasReport: boolean,
  now = Date.now(),
): DispatchInfo {
  // A vet saying no must never strand a farmer: support re-matches it. A farmer's own cancellation is closed.
  if (c.status === 'declined') return { state: c.cancelled ? 'closed' : 'rematch', remainingMs: null };
  if (c.status === 'completed') return { state: hasReport ? 'closed' : 'report_due', remainingMs: null };
  if (c.status === 'accepted') {
    const overdue = !!c.scheduledFor && c.scheduledFor < localDay(now);
    return { state: overdue ? 'visit_overdue' : 'on_track', remainingMs: null };
  }
  const created = c.createdAtIso ? Date.parse(c.createdAtIso) : NaN;
  if (!Number.isFinite(created)) return { state: 'on_track', remainingMs: null };
  const sla = SLA_MS[c.urgency];
  const elapsed = now - created;
  const remainingMs = sla - elapsed;
  if (remainingMs <= 0) return { state: 'breached', remainingMs };
  return { state: elapsed >= sla * AT_RISK_SHARE ? 'at_risk' : 'on_track', remainingMs };
}

/** Needs a person in the back office now. */
export const needsAttention = (s: DispatchState) => s !== 'on_track' && s !== 'closed';

/** "3 h 20 min", "45 min", "2 days". */
export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  const mins = Math.round(abs / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const rest = mins - hours * 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.round(abs / DAY_MS);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/* ------------------------------ response time ------------------------------ */

/** Median minutes from booking to acceptance, or null with no history yet. */
export function medianResponseMinutes(samples: { createdAt: string; acceptedAt: string }[]): number | null {
  const mins = samples
    .map((s) => (Date.parse(s.acceptedAt) - Date.parse(s.createdAt)) / 60000)
    .filter((m) => Number.isFinite(m) && m >= 0)
    .sort((a, b) => a - b);
  if (mins.length === 0) return null;
  const mid = Math.floor(mins.length / 2);
  const median = mins.length % 2 ? mins[mid] : (mins[mid - 1] + mins[mid]) / 2;
  return Math.max(1, Math.round(median));
}

/** "Responds in ~12 min" style label, or null with no history. */
export function responseLabel(minutes: number | null | undefined): string | null {
  if (minutes == null) return null;
  return minutes < 60 ? `~${minutes} min` : `~${formatDuration(minutes * 60000)}`;
}

/* --------------------------------- ranking --------------------------------- */

export type VetSort = 'recommended' | 'nearest' | 'rating' | 'available';

/**
 * Recommended order: accredited, available vets first, then a blend of rating,
 * experience on Ngaren, speed of response and distance. Unknown values are
 * neutral rather than penalised, so a new vet is not buried.
 */
export function recommendScore(v: Vet): number {
  const rating = v.reviews > 0 ? v.rating / 5 : 0.8;
  const jobs = Math.min(1, (v.jobsCompleted ?? 0) / 25);
  const response = v.responseMinutes == null ? 0.5 : Math.max(0, 1 - v.responseMinutes / 240);
  const distance = v.distanceKm > 0 ? Math.max(0, 1 - v.distanceKm / 25) : 0.5;
  return (
    (v.available ? 2 : 0) +
    (v.accredited ? 1 : 0) +
    (v.premium ? 0.25 : 0) +
    rating * 1.5 +
    jobs * 0.5 +
    response * 0.75 +
    distance * 0.75
  );
}

export function sortVets(list: Vet[], sort: VetSort): Vet[] {
  const byDistance = (a: Vet, b: Vet) => (a.distanceKm || Infinity) - (b.distanceKm || Infinity);
  const copy = [...list];
  switch (sort) {
    case 'nearest':
      return copy.sort((a, b) => byDistance(a, b) || b.rating - a.rating);
    case 'rating':
      return copy.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
    case 'available':
      return copy.filter((v) => v.available).sort((a, b) => recommendScore(b) - recommendScore(a));
    default:
      return copy.sort((a, b) => recommendScore(b) - recommendScore(a));
  }
}

/** The services a farmer can filter Find a Vet by; matched against the vet's listed services and specialty. */
export const SERVICE_FILTERS = ['Treatment', 'Vaccination', 'Consultation', 'Stocktaking', 'Reproduction'] as const;
export type ServiceFilter = (typeof SERVICE_FILTERS)[number];

export function offersService(v: Vet, service: ServiceFilter): boolean {
  const listed = (v.services ?? []).map((s) => s.toLowerCase());
  if (listed.length) return listed.some((s) => s.startsWith(service.toLowerCase().slice(0, 5)));
  // Vets without a listed menu offer the managed-health core; reproduction needs the specialty.
  return service === 'Reproduction' ? /repro|breed|insemin/i.test(v.specialty) : true;
}

/* ------------------------------ brand profile ------------------------------ */

export interface BrandProfileFields {
  photoUrl?: string | null;
  credentials?: string | null;
  specialty?: string | null;
  clinic?: string | null;
  bio?: string | null;
  services?: string[];
  priceFrom?: number | null;
  workingDays?: string[];
  hours?: string | null;
}

/** What a vet still needs to add for a complete, high-trust profile. */
export function profileGaps(p: BrandProfileFields): string[] {
  const gaps: string[] = [];
  if (!p.photoUrl) gaps.push('Profile photo');
  if (!p.credentials) gaps.push('Credentials / licence no.');
  if (!p.specialty) gaps.push('Specialty');
  if (!p.services?.length) gaps.push('Services offered');
  if (p.priceFrom == null) gaps.push('Starting price');
  if (!p.workingDays?.length || !p.hours) gaps.push('Availability window');
  if (!p.bio || p.bio.trim().length < 20) gaps.push('Short bio');
  return gaps;
}

/** 0–100, for the profile strength meter. */
export function profileStrength(p: BrandProfileFields): number {
  const total = 7;
  return Math.round(((total - profileGaps(p).length) / total) * 100);
}

/* ---------------------------- service report check ---------------------------- */

export interface ServiceReport {
  bookingId: string;
  vetUserId: string;
  vetName: string;
  findings: string;
  treatment: string;
  followUp: 'none' | 'recheck' | 'referral';
  followUpNote?: string;
  at: string;
}

/** Why a report can't release a payout yet; empty when it passes. */
export function reportIssues(report: ServiceReport | undefined, job: Pick<CalloutRequest, 'status'>): string[] {
  if (!report) return ['No service report filed'];
  const issues: string[] = [];
  if (job.status !== 'completed') issues.push('Visit not marked complete');
  if (report.findings.trim().length < 10) issues.push('Findings too short');
  if (!report.treatment.trim()) issues.push('No treatment or advice recorded');
  if (report.followUp !== 'none' && !report.followUpNote?.trim()) issues.push('Follow-up needs a note');
  return issues;
}

/* ------------------------------ premium payouts ------------------------------ */

export type PayoutEventKind = 'early_requested' | 'approved' | 'held' | 'paid';

export interface PayoutEvent {
  bookingId: string;
  kind: PayoutEventKind;
  amountUgx?: number;
  note?: string;
  by: string;
  at: string;
}

export type PayoutState = 'awaiting_report' | 'in_review' | 'early_requested' | 'approved' | 'held' | 'paid';

export interface PayoutStatus {
  state: PayoutState;
  amountUgx?: number;
  note?: string;
  at?: string;
}

/** A completed job's payout state, from its report and the payout events (any order). */
export function payoutStatus(report: ServiceReport | undefined, events: PayoutEvent[]): PayoutStatus {
  const latest = [...events].sort((a, b) => a.at.localeCompare(b.at)).pop();
  if (!latest) return { state: report ? 'in_review' : 'awaiting_report' };
  // The approved amount stays with the job once it has been paid.
  const approved = [...events].filter((e) => e.kind === 'approved').sort((a, b) => a.at.localeCompare(b.at)).pop();
  return { state: latest.kind, amountUgx: latest.amountUgx ?? approved?.amountUgx, note: latest.note, at: latest.at };
}

/** "UGX 45,000" without Intl (Hermes-safe). */
export function formatUgx(amount: number | undefined | null): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  return `UGX ${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

/** End-of-day summary of a vet's jobs for one day. */
export function endOfDaySummary(
  jobs: { day: string | undefined; payout: PayoutStatus }[],
  day: string,
): { jobs: number; reported: number; approvedUgx: number; paidUgx: number } {
  const today = jobs.filter((j) => j.day === day);
  return {
    jobs: today.length,
    reported: today.filter((j) => j.payout.state !== 'awaiting_report').length,
    approvedUgx: today.filter((j) => j.payout.state === 'approved').reduce((s, j) => s + (j.payout.amountUgx ?? 0), 0),
    paidUgx: today.filter((j) => j.payout.state === 'paid').reduce((s, j) => s + (j.payout.amountUgx ?? 0), 0),
  };
}
