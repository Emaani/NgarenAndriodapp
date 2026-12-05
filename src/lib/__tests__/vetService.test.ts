import {
  dispatchState,
  endOfDaySummary,
  formatDuration,
  formatUgx,
  medianResponseMinutes,
  needsAttention,
  offersService,
  payoutStatus,
  profileGaps,
  profileStrength,
  recommendScore,
  reportIssues,
  ServiceReport,
  sortVets,
} from '@/lib/vetService';
import type { Vet } from '@/data/types';

const H = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-05T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const vet = (over: Partial<Vet>): Vet => ({ id: 1, name: 'Dr A', clinic: '', specialty: 'General practice', distanceKm: 0, rating: 0, reviews: 0, available: true, ...over });

const report: ServiceReport = {
  bookingId: 'b1',
  vetUserId: 'v1',
  vetName: 'Dr A',
  findings: 'Hoof abscess, front left',
  treatment: 'Drained and dressed',
  followUp: 'none',
  at: '2026-12-05T10:00:00Z',
};

describe('dispatch state against the SLA', () => {
  it('is on track early in the window', () => {
    expect(dispatchState({ status: 'pending', urgency: 'Emergency', createdAtIso: ago(1 * H) }, false, NOW).state).toBe('on_track');
  });

  it('is at risk once half the window has gone', () => {
    const d = dispatchState({ status: 'pending', urgency: 'Emergency', createdAtIso: ago(2.5 * H) }, false, NOW);
    expect(d.state).toBe('at_risk');
    expect(Math.round(d.remainingMs! / H * 10) / 10).toBe(1.5);
  });

  it('is breached after 4 h for an emergency, but not for a routine booking', () => {
    expect(dispatchState({ status: 'pending', urgency: 'Emergency', createdAtIso: ago(5 * H) }, false, NOW).state).toBe('breached');
    expect(dispatchState({ status: 'pending', urgency: 'Routine', createdAtIso: ago(5 * H) }, false, NOW).state).toBe('on_track');
  });

  it('flags an accepted visit whose day has passed', () => {
    expect(dispatchState({ status: 'accepted', urgency: 'Routine', scheduledFor: '2026-12-03' }, false, NOW).state).toBe('visit_overdue');
    expect(dispatchState({ status: 'accepted', urgency: 'Routine', scheduledFor: '2026-12-05' }, false, NOW).state).toBe('on_track');
  });

  it('wants a report after a visit, then closes', () => {
    expect(dispatchState({ status: 'completed', urgency: 'Routine' }, false, NOW).state).toBe('report_due');
    expect(dispatchState({ status: 'completed', urgency: 'Routine' }, true, NOW).state).toBe('closed');
  });

  it('re-matches a declined booking, but not one the farmer cancelled', () => {
    expect(dispatchState({ status: 'declined', urgency: 'Routine' }, false, NOW).state).toBe('rematch');
    expect(dispatchState({ status: 'declined', urgency: 'Routine', cancelled: true }, false, NOW).state).toBe('closed');
    expect(needsAttention('rematch')).toBe(true);
    expect(needsAttention('closed')).toBe(false);
  });
});

describe('formatting', () => {
  it('formats durations', () => {
    expect(formatDuration(45 * 60000)).toBe('45 min');
    expect(formatDuration(3 * H + 20 * 60000)).toBe('3 h 20 min');
    expect(formatDuration(48 * H)).toBe('2 days');
  });

  it('formats shillings without Intl', () => {
    expect(formatUgx(45000)).toBe('UGX 45,000');
    expect(formatUgx(1250000)).toBe('UGX 1,250,000');
    expect(formatUgx(undefined)).toBe('—');
  });
});

describe('response time', () => {
  it('takes the median and ignores bad samples', () => {
    expect(
      medianResponseMinutes([
        { createdAt: '2026-12-05T08:00:00Z', acceptedAt: '2026-12-05T08:10:00Z' },
        { createdAt: '2026-12-05T08:00:00Z', acceptedAt: '2026-12-05T08:30:00Z' },
        { createdAt: '2026-12-05T08:00:00Z', acceptedAt: '2026-12-05T09:00:00Z' },
        { createdAt: 'bad', acceptedAt: '2026-12-05T09:00:00Z' },
      ]),
    ).toBe(30);
    expect(medianResponseMinutes([])).toBeNull();
  });
});

describe('ranking', () => {
  it('puts available, accredited, quick vets first', () => {
    const slow = vet({ id: 1, rating: 4.9, reviews: 50, responseMinutes: 200 });
    const best = vet({ id: 2, rating: 4.7, reviews: 40, accredited: true, responseMinutes: 10 });
    const busy = vet({ id: 3, rating: 5, reviews: 90, accredited: true, available: false });
    expect(sortVets([slow, busy, best], 'recommended').map((v) => v.id)).toEqual([2, 1, 3]);
    expect(recommendScore(best)).toBeGreaterThan(recommendScore(slow));
  });

  it('sorts nearest with unknown distances last, and filters available', () => {
    const list = [vet({ id: 1, distanceKm: 0 }), vet({ id: 2, distanceKm: 3 }), vet({ id: 3, distanceKm: 1, available: false })];
    expect(sortVets(list, 'nearest').map((v) => v.id)).toEqual([3, 2, 1]);
    expect(sortVets(list, 'available').map((v) => v.id).sort()).toEqual([1, 2]);
  });

  it('matches services from the vet menu, or the specialty for reproduction', () => {
    expect(offersService(vet({ services: ['Vaccination'] }), 'Treatment')).toBe(false);
    expect(offersService(vet({ services: ['Vaccination'] }), 'Vaccination')).toBe(true);
    expect(offersService(vet({}), 'Treatment')).toBe(true);
    expect(offersService(vet({}), 'Reproduction')).toBe(false);
    expect(offersService(vet({ specialty: 'Reproduction' }), 'Reproduction')).toBe(true);
  });
});

describe('brand profile', () => {
  it('lists what is missing and scores strength', () => {
    expect(profileStrength({})).toBe(0);
    const full = { photoUrl: 'https://x/a.jpg', credentials: 'BVM', specialty: 'Cattle', services: ['Treatment'], priceFrom: 30000, workingDays: ['Mon'], hours: '08:00–17:00', bio: 'Field vet for twelve years in Mbarara.' };
    expect(profileGaps(full)).toEqual([]);
    expect(profileStrength(full)).toBe(100);
    expect(profileGaps({ ...full, photoUrl: null })).toEqual(['Profile photo']);
  });
});

describe('service report check', () => {
  it('passes a complete report on a completed visit', () => {
    expect(reportIssues(report, { status: 'completed' })).toEqual([]);
  });

  it('explains what blocks a payout', () => {
    expect(reportIssues(undefined, { status: 'completed' })).toEqual(['No service report filed']);
    expect(reportIssues({ ...report, findings: 'ok', treatment: ' ', followUp: 'recheck' }, { status: 'accepted' })).toEqual([
      'Visit not marked complete',
      'Findings too short',
      'No treatment or advice recorded',
      'Follow-up needs a note',
    ]);
  });
});

describe('premium payouts', () => {
  it('waits for a report, then reviews it', () => {
    expect(payoutStatus(undefined, []).state).toBe('awaiting_report');
    expect(payoutStatus(report, []).state).toBe('in_review');
  });

  it('follows the latest event whatever order they arrive in, and keeps the approved amount once paid', () => {
    const events = [
      { bookingId: 'b1', kind: 'paid' as const, by: 'admin', at: '2026-12-05T18:00:00Z' },
      { bookingId: 'b1', kind: 'early_requested' as const, by: 'vet', at: '2026-12-05T11:00:00Z' },
      { bookingId: 'b1', kind: 'approved' as const, amountUgx: 45000, by: 'admin', at: '2026-12-05T12:00:00Z' },
    ];
    expect(payoutStatus(report, events)).toMatchObject({ state: 'paid', amountUgx: 45000 });
    expect(payoutStatus(report, events.slice(1))).toMatchObject({ state: 'approved', amountUgx: 45000 });
  });

  it('sums one day for the end-of-day summary', () => {
    const jobs = [
      { day: '2026-12-05', payout: { state: 'approved' as const, amountUgx: 45000 } },
      { day: '2026-12-05', payout: { state: 'paid' as const, amountUgx: 30000 } },
      { day: '2026-12-05', payout: { state: 'awaiting_report' as const } },
      { day: '2026-12-04', payout: { state: 'paid' as const, amountUgx: 99000 } },
    ];
    expect(endOfDaySummary(jobs, '2026-12-05')).toEqual({ jobs: 3, reported: 2, approvedUgx: 45000, paidUgx: 30000 });
  });
});
