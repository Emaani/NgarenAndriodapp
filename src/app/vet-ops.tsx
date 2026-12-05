import { ReactNode, useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { getCalloutRequests } from '@/data/api';
import {
  addPayoutEvent,
  getBookableVets,
  getNudges,
  getPayoutEvents,
  getServiceReports,
  getSharedVetProfiles,
  MergedVetProfile,
  Nudge,
  reassignBooking,
  realertVets,
  sendNudge,
} from '@/data/vetNetwork';
import { setVetPremium } from '@/data/vetSelfProfile';
import { useAuth } from '@/services/auth';
import { CalloutRequest, Vet } from '@/data/types';
import { formatDate } from '@/lib/date';
import { requestedAgo } from '@/data/callouts';
import { notify } from '@/lib/toast';
import {
  dispatchState,
  DispatchState,
  formatDuration,
  formatUgx,
  needsAttention,
  PayoutEvent,
  payoutStatus,
  PayoutStatus,
  profileGaps,
  profileStrength,
  reportIssues,
  ServiceReport,
} from '@/lib/vetService';
import { useT } from '@/i18n';
import { ActionChip, AppText, BottomSheet, Button, EmptyState, GradientHeader, Icon, IconName, Screen, TextField, VET_BRAND, VetAvatar, VetBadges } from '@/ui';

type Tab = 'dispatch' | 'reports' | 'payouts' | 'vets';

const STATE_META: Record<DispatchState, { variant: 'success' | 'warning' | 'error' | 'info' | 'neutral'; icon: IconName }> = {
  on_track: { variant: 'success', icon: 'check-circle-outline' },
  at_risk: { variant: 'warning', icon: 'timer-sand' },
  breached: { variant: 'error', icon: 'alarm' },
  visit_overdue: { variant: 'error', icon: 'calendar-alert' },
  report_due: { variant: 'warning', icon: 'file-document-alert-outline' },
  rematch: { variant: 'error', icon: 'account-search-outline' },
  closed: { variant: 'neutral', icon: 'check-all' },
};

const PRIORITY: DispatchState[] = ['breached', 'rematch', 'visit_overdue', 'at_risk', 'report_due', 'on_track', 'closed'];

interface Job {
  c: CalloutRequest;
  key: string;
  state: DispatchState;
  remainingMs: number | null;
  report?: ServiceReport;
  payout: PayoutStatus;
  nudges: Nudge[];
}

function Kpi({ value, label, tint }: { value: number; label: string; tint: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <AppText variant="headline" color={tint === '#fff' ? '#fff' : tint}>{value}</AppText>
      <AppText variant="caption" color="rgba(255,255,255,0.85)" style={{ textAlign: 'center' }}>{label}</AppText>
    </View>
  );
}

function Card({ children, tint }: { children: ReactNode; tint?: string }) {
  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.mdMinus, gap: spacing.sm, borderWidth: 1, borderColor: tint ?? colors.divider }, shadow[1]]}>
      {children}
    </View>
  );
}

function Act({ label, icon, onPress, primary }: { label: string; icon: IconName; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.mdMinus, paddingVertical: 7, borderRadius: radius.full, backgroundColor: primary ? colors.primary : colors.surface, borderWidth: 1, borderColor: primary ? colors.primary : colors.divider, opacity: pressed ? 0.85 : 1 })}>
      <Icon name={icon} size={14} color={primary ? '#fff' : colors.primary} />
      <AppText variant="caption" color={primary ? '#fff' : colors.onSurface} style={{ fontWeight: '700' }}>{label}</AppText>
    </Pressable>
  );
}

/**
 * Vet Operations (Dec 2026): Ngaren's back-office safety net for the vet
 * network, so every booking feels like a well-oiled machine. One console for
 * the support playbook — dispatch monitoring and nudges, re-matching, the
 * vet–farmer mediation log, report chasing, the report check that releases
 * Premium early payouts and end-of-day reimbursements, and vet profile upkeep.
 */
export default function VetOps() {
  const router = useRouter();
  const t = useT();
  const { loading, isAuthenticated, isAdmin, user } = useAuth();
  const by = user?.fullName ?? user?.email ?? 'Ngaren support';
  const [tab, setTab] = useState<Tab>('dispatch');
  const [callouts, setCallouts] = useState<CalloutRequest[]>([]);
  const [reports, setReports] = useState(new Map<string, ServiceReport>());
  const [payouts, setPayouts] = useState(new Map<string, PayoutEvent[]>());
  const [nudges, setNudges] = useState(new Map<string, Nudge[]>());
  const [profiles, setProfiles] = useState<MergedVetProfile[]>([]);
  const [vets, setVets] = useState<Vet[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Sheets
  const [assignFor, setAssignFor] = useState<Job | null>(null);
  const [noteFor, setNoteFor] = useState<Job | null>(null);
  const [noteText, setNoteText] = useState('');
  const [approveFor, setApproveFor] = useState<Job | null>(null);
  const [amount, setAmount] = useState('');
  const [holdFor, setHoldFor] = useState<Job | null>(null);
  const [holdReason, setHoldReason] = useState('');

  const load = useCallback(() => {
    let active = true;
    Promise.all([
      getCalloutRequests().catch(() => [] as CalloutRequest[]),
      getServiceReports(),
      getPayoutEvents(),
      getNudges(),
      getSharedVetProfiles().catch(() => [] as MergedVetProfile[]),
      getBookableVets().catch(() => [] as Vet[]),
    ]).then(([c, r, p, n, pr, v]) => {
      if (!active) return;
      setCallouts(c);
      setReports(r);
      setPayouts(p);
      setNudges(n);
      setProfiles(pr);
      setVets(v.filter((x) => !!x.userId));
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);
  useFocusEffect(load);

  const jobs: Job[] = useMemo(() => {
    const now = Date.now();
    return callouts
      .map((c) => {
        const key = c.uuid ?? String(c.id);
        const report = reports.get(key);
        const d = dispatchState(c, !!report, now);
        return { c, key, state: d.state, remainingMs: d.remainingMs, report, payout: payoutStatus(report, payouts.get(key) ?? []), nudges: nudges.get(key) ?? [] };
      })
      .sort((a, b) => PRIORITY.indexOf(a.state) - PRIORITY.indexOf(b.state) || String(a.c.createdAtIso ?? '').localeCompare(String(b.c.createdAtIso ?? '')));
  }, [callouts, reports, payouts, nudges]);

  if (loading) return null;
  if (!isAuthenticated) return <Redirect href="/login" />;
  if (!isAdmin) return <Redirect href="/(tabs)/home" />;

  const attention = jobs.filter((j) => needsAttention(j.state));
  const open = jobs.filter((j) => j.state !== 'closed' || j.c.status === 'completed');
  const reportQueue = jobs.filter((j) => j.c.status === 'completed');
  const payoutQueue = jobs.filter((j) => j.report && j.payout.state !== 'paid').sort((a, b) => Number(b.payout.state === 'early_requested') - Number(a.payout.state === 'early_requested'));
  const approvedUnpaid = jobs.filter((j) => j.payout.state === 'approved');

  const run = async (key: string, fn: () => Promise<unknown>, toast: string) => {
    setBusy(key);
    try {
      await fn();
      notify(toast);
      load();
    } catch {
      Alert.alert(t('vn.ops.failTitle'), t('vn.ops.failBody'));
    } finally {
      setBusy(null);
    }
  };

  const remindVet = (j: Job) =>
    j.c.vetUserId
      ? run(j.key, () => sendNudge({ bookingId: j.key, kind: 'vet_reminder', by, at: new Date().toISOString() }, j.c.vetUserId, { title: t('vn.ops.msgRemindTitle'), body: t('vn.ops.msgRemindBody', { animal: j.c.animal, service: j.c.service ?? t('vn.ops.visit') }) }), t('vn.ops.reminded'))
      : run(j.key, () => realertVets(j.c, by), t('vn.ops.realerted'));

  const chaseReport = (j: Job) =>
    run(j.key, () => sendNudge({ bookingId: j.key, kind: 'report_chase', by, at: new Date().toISOString() }, j.c.vetUserId, { title: t('vn.ops.msgChaseTitle'), body: t('vn.ops.msgChaseBody', { animal: j.c.animal }) }), t('vn.ops.chased'));

  const updateFarmer = (j: Job) =>
    run(j.key, () => sendNudge({ bookingId: j.key, kind: 'farmer_update', by, at: new Date().toISOString() }, j.c.requesterId, { title: t('vn.ops.msgFarmerTitle'), body: t('vn.ops.msgFarmerBody', { animal: j.c.animal }) }), t('vn.ops.farmerUpdated'));

  const lastNudge = (j: Job) => {
    const n = [...j.nudges].sort((a, b) => b.at.localeCompare(a.at))[0];
    return n ? t('vn.ops.lastAction', { what: t(`vn.ops.kind.${n.kind}`), ago: requestedAgo(n.at).toLowerCase(), by: n.by }) : null;
  };

  const stateLabel = (j: Job) => {
    if (j.state === 'at_risk' && j.remainingMs != null) return t('vn.ops.st.at_risk', { time: formatDuration(j.remainingMs) });
    if (j.state === 'breached' && j.remainingMs != null) return t('vn.ops.st.breached', { time: formatDuration(j.remainingMs) });
    return t(`vn.ops.st.${j.state}`);
  };

  const JobHead = ({ j }: { j: Job }) => (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
      <Icon name={STATE_META[j.state].icon} size={20} color={STATE_META[j.state].variant === 'error' ? colors.error : STATE_META[j.state].variant === 'warning' ? colors.warning : colors.success} />
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="body" style={{ fontWeight: '800' }}>{j.c.animal} · {j.c.service ?? t('vn.ops.visit')}</AppText>
        <AppText variant="caption" color={colors.onSurfaceVariant}>
          {[j.c.farmerName, j.c.urgency, j.c.scheduledFor ? `${formatDate(j.c.scheduledFor)}${j.c.scheduledSlot ? ` ${j.c.scheduledSlot}` : ''}` : null, j.c.requestedAt].filter(Boolean).join(' · ')}
        </AppText>
        <AppText variant="caption" color={colors.onSurface} style={{ fontWeight: '600' }}>
          {j.c.vetName ? t('vn.ops.vet', { name: j.c.vetName }) : j.c.vetUserId ? t('vn.ops.vetAssigned') : t('vn.ops.openToAll')}
        </AppText>
      </View>
      <ActionChip label={stateLabel(j)} variant={STATE_META[j.state].variant} />
    </View>
  );

  const TABS: { key: Tab; label: string; count: number }[] = [
    { key: 'dispatch', label: t('vn.ops.tab.dispatch'), count: attention.filter((j) => j.state !== 'report_due').length },
    { key: 'reports', label: t('vn.ops.tab.reports'), count: reportQueue.filter((j) => !j.report).length },
    { key: 'payouts', label: t('vn.ops.tab.payouts'), count: payoutQueue.filter((j) => j.payout.state === 'in_review' || j.payout.state === 'early_requested').length },
    { key: 'vets', label: t('vn.ops.tab.vets'), count: profiles.filter((p) => p.status === 'pending').length },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader title={t('vn.ops.title')} subtitle={t('vn.ops.subtitle')} showBack>
        <View style={{ flexDirection: 'row', marginTop: spacing.md }}>
          <Kpi value={attention.length} label={t('vn.ops.kpiAttention')} tint="#fff" />
          <Kpi value={jobs.filter((j) => j.state === 'breached').length} label={t('vn.ops.kpiBreached')} tint="#fff" />
          <Kpi value={reportQueue.filter((j) => !j.report).length} label={t('vn.ops.kpiReports')} tint="#fff" />
          <Kpi value={payoutQueue.filter((j) => j.payout.state !== 'approved').length} label={t('vn.ops.kpiPayouts')} tint="#fff" />
        </View>
      </GradientHeader>

      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs }}>
          {TABS.map((x) => {
            const active = tab === x.key;
            return (
              <Pressable key={x.key} onPress={() => setTab(x.key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: active ? VET_BRAND.ink : colors.surface, borderWidth: 1, borderColor: active ? VET_BRAND.ink : colors.divider }}>
                <AppText variant="body" color={active ? '#fff' : colors.onSurface} style={{ fontWeight: '700' }}>{x.label}</AppText>
                {x.count ? (
                  <View style={{ minWidth: 20, paddingHorizontal: 5, height: 20, borderRadius: 10, backgroundColor: colors.error, alignItems: 'center', justifyContent: 'center' }}>
                    <AppText variant="label" color="#fff" style={{ fontWeight: '800' }}>{x.count}</AppText>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <Screen contentStyle={{ paddingTop: spacing.md, paddingBottom: spacing.xxl }}>
        {!loaded ? (
          <EmptyState icon="radar" title={t('vn.ops.loading')} subtitle={t('vn.ops.loadingSub')} />
        ) : tab === 'dispatch' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radius.md, padding: spacing.mdMinus, marginBottom: spacing.md }}>
              <Icon name="radar" size={18} color={colors.primary} />
              <AppText variant="caption" color={colors.primaryDark} style={{ flex: 1, fontWeight: '600' }}>{t('vn.ops.ruleSilent')}</AppText>
            </View>
            {open.filter((j) => j.c.status !== 'completed').length === 0 ? (
              <EmptyState icon="check-all" title={t('vn.ops.allClearTitle')} subtitle={t('vn.ops.allClearSub')} />
            ) : (
              open
                .filter((j) => j.c.status !== 'completed')
                .map((j) => (
                  <Card key={j.key} tint={needsAttention(j.state) ? (STATE_META[j.state].variant === 'error' ? '#FCA5A5' : '#FCD34D') : undefined}>
                    <JobHead j={j} />
                    {lastNudge(j) ? <AppText variant="caption" color={colors.onSurfaceVariant}>{lastNudge(j)}</AppText> : null}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                      {j.c.status === 'pending' ? <Act primary={needsAttention(j.state)} icon="bell-ring-outline" label={j.c.vetUserId ? t('vn.ops.remindVet') : t('vn.ops.realert')} onPress={() => void remindVet(j)} /> : null}
                      {j.c.status === 'pending' || j.state === 'rematch' ? <Act primary={j.state === 'rematch'} icon="account-switch-outline" label={t('vn.ops.assign')} onPress={() => setAssignFor(j)} /> : null}
                      {j.state === 'visit_overdue' ? <Act primary icon="phone-alert-outline" label={t('vn.ops.checkIn')} onPress={() => void remindVet(j)} /> : null}
                      {j.c.requesterId ? <Act icon="account-voice" label={t('vn.ops.updateFarmer')} onPress={() => void updateFarmer(j)} /> : null}
                      <Act icon="note-edit-outline" label={t('vn.ops.note')} onPress={() => { setNoteText(''); setNoteFor(j); }} />
                    </View>
                    {busy === j.key ? <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vn.ops.working')}</AppText> : null}
                  </Card>
                ))
            )}

            {/* Support playbook & escalation triggers. */}
            <AppText variant="title" style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>{t('vn.ops.playbook')}</AppText>
            <Card>
              {(['setup', 'profile', 'followup', 'interface', 'report'] as const).map((k, i, arr) => (
                <View key={k} style={{ gap: 2, paddingBottom: i === arr.length - 1 ? 0 : spacing.sm, borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderBottomColor: colors.divider }}>
                  <AppText variant="body" style={{ fontWeight: '800' }}>{t(`vn.ops.pb.${k}`)}</AppText>
                  <AppText variant="caption" color={colors.onSurface}>{t(`vn.ops.pb.${k}.action`)}</AppText>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
                    <Icon name="alert-outline" size={13} color={colors.error} />
                    <AppText variant="caption" color={colors.error} style={{ flex: 1 }}>{t(`vn.ops.pb.${k}.trigger`)}</AppText>
                  </View>
                </View>
              ))}
            </Card>
          </>
        ) : tab === 'reports' ? (
          reportQueue.length === 0 ? (
            <EmptyState icon="file-document-outline" title={t('vn.ops.noVisitsTitle')} subtitle={t('vn.ops.noVisitsSub')} />
          ) : (
            reportQueue.map((j) => (
              <Card key={j.key} tint={j.report ? undefined : '#FCD34D'}>
                <JobHead j={j} />
                {j.report ? (
                  <View style={{ gap: 2 }}>
                    <AppText variant="caption" color={colors.onSurface}><AppText variant="caption" style={{ fontWeight: '700' }}>{t('vn.rep.findings')}: </AppText>{j.report.findings}</AppText>
                    <AppText variant="caption" color={colors.onSurface}><AppText variant="caption" style={{ fontWeight: '700' }}>{t('vn.rep.treatment')}: </AppText>{j.report.treatment}</AppText>
                    <AppText variant="caption" color={colors.onSurface}><AppText variant="caption" style={{ fontWeight: '700' }}>{t('vn.rep.followUp')}: </AppText>{[t(`vn.rep.fu.${j.report.followUp}`), j.report.followUpNote].filter(Boolean).join(' · ')}</AppText>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                    <Act primary icon="file-send-outline" label={t('vn.ops.chase')} onPress={() => void chaseReport(j)} />
                    {lastNudge(j) ? <AppText variant="caption" color={colors.onSurfaceVariant} style={{ alignSelf: 'center' }}>{lastNudge(j)}</AppText> : null}
                  </View>
                )}
              </Card>
            ))
          )
        ) : tab === 'payouts' ? (
          <>
            {approvedUnpaid.length ? (
              <Button
                label={t('vn.ops.releaseEod', { count: approvedUnpaid.length, total: formatUgx(approvedUnpaid.reduce((s, j) => s + (j.payout.amountUgx ?? 0), 0)) })}
                icon="cash-check"
                onPress={() =>
                  Alert.alert(t('vn.ops.releaseTitle'), t('vn.ops.releaseBody', { count: approvedUnpaid.length }), [
                    { text: t('common.cancel'), style: 'cancel' },
                    {
                      text: t('vn.ops.releaseConfirm'),
                      onPress: () =>
                        void run('eod', () => Promise.all(approvedUnpaid.map((j) => addPayoutEvent({ bookingId: j.key, kind: 'paid', amountUgx: j.payout.amountUgx, by, at: new Date().toISOString() }))), t('vn.ops.released')),
                    },
                  ])
                }
                style={{ marginBottom: spacing.md }}
              />
            ) : null}
            {payoutQueue.length === 0 ? (
              <EmptyState icon="cash-clock" title={t('vn.ops.noPayoutsTitle')} subtitle={t('vn.ops.noPayoutsSub')} />
            ) : (
              payoutQueue.map((j) => {
                const issues = reportIssues(j.report, j.c);
                const early = j.payout.state === 'early_requested';
                return (
                  <Card key={j.key} tint={early ? '#F3D9A4' : undefined}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                      <View style={{ flex: 1 }}>
                        <AppText variant="body" style={{ fontWeight: '800' }}>{j.c.vetName ?? j.report?.vetName ?? t('vn.ops.vetAssigned')}</AppText>
                        <AppText variant="caption" color={colors.onSurfaceVariant}>{[j.c.animal, j.c.service, j.c.farmerName].filter(Boolean).join(' · ')}</AppText>
                      </View>
                      <ActionChip label={t(`vn.pay.state.${j.payout.state}`)} variant={j.payout.state === 'approved' ? 'success' : j.payout.state === 'held' ? 'error' : early ? 'warning' : 'info'} />
                    </View>
                    {early ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Icon name="star-four-points" size={13} color={VET_BRAND.premium} />
                        <AppText variant="caption" color={VET_BRAND.premium} style={{ fontWeight: '700' }}>{t('vn.ops.earlyRequested')}</AppText>
                      </View>
                    ) : null}
                    {/* Quality check */}
                    {issues.length ? (
                      issues.map((x) => (
                        <View key={x} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Icon name="close-circle-outline" size={13} color={colors.error} />
                          <AppText variant="caption" color={colors.error}>{x}</AppText>
                        </View>
                      ))
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Icon name="check-circle-outline" size={13} color={colors.success} />
                        <AppText variant="caption" color={colors.success} style={{ fontWeight: '600' }}>{t('vn.ops.checkPassed')}</AppText>
                      </View>
                    )}
                    {j.payout.amountUgx ? <AppText variant="caption" style={{ fontWeight: '800' }}>{formatUgx(j.payout.amountUgx)}</AppText> : null}
                    {j.payout.state === 'held' && j.payout.note ? <AppText variant="caption" color={colors.error}>{j.payout.note}</AppText> : null}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                      {j.payout.state !== 'approved' ? (
                        <Act primary={!issues.length} icon="check-decagram-outline" label={early ? t('vn.ops.approveEarly') : t('vn.ops.approve')} onPress={() => (issues.length ? Alert.alert(t('vn.ops.checkFailTitle'), issues.join('\n')) : (setAmount(''), setApproveFor(j)))} />
                      ) : (
                        <Act primary icon="cash-check" label={t('vn.ops.markPaid')} onPress={() => void run(j.key, () => addPayoutEvent({ bookingId: j.key, kind: 'paid', amountUgx: j.payout.amountUgx, by, at: new Date().toISOString() }), t('vn.ops.paid'))} />
                      )}
                      {j.payout.state !== 'held' ? <Act icon="hand-back-left-outline" label={t('vn.ops.hold')} onPress={() => { setHoldReason(issues.join('; ')); setHoldFor(j); }} /> : null}
                      {!j.report || issues.length ? <Act icon="file-send-outline" label={t('vn.ops.chase')} onPress={() => void chaseReport(j)} /> : null}
                    </View>
                  </Card>
                );
              })
            )}
          </>
        ) : (
          <>
            <Button label={t('vn.ops.reviewQueue')} icon="account-check-outline" variant="outline" onPress={() => router.push('/vet-credential-reviews' as never)} style={{ marginBottom: spacing.md }} />
            {profiles.length === 0 ? (
              <EmptyState icon="account-badge-outline" title={t('vn.ops.noVetsTitle')} subtitle={t('vn.ops.noVetsSub')} />
            ) : (
              profiles.map((p) => {
                const gaps = profileGaps(p);
                const strength = profileStrength(p);
                return (
                  <Card key={p.vetId}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.mdMinus }}>
                      <VetAvatar name={p.name} photo={p.photoUrl} size={48} accredited={p.status === 'approved'} premium={p.premium} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="body" style={{ fontWeight: '800' }}>{p.name}</AppText>
                        <AppText variant="caption" color={colors.onSurfaceVariant}>{[p.specialty, p.clinic, p.city].filter(Boolean).join(' · ')}</AppText>
                        <VetBadges accredited={p.status === 'approved'} premium={p.premium} />
                      </View>
                      <ActionChip label={t(`vn.ops.vst.${p.status}`)} variant={p.status === 'approved' ? 'success' : p.status === 'pending' ? 'warning' : p.status === 'rejected' ? 'error' : 'neutral'} />
                    </View>
                    <View style={{ gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vn.ops.strength')}</AppText>
                        <AppText variant="caption" style={{ fontWeight: '800' }}>{strength}%</AppText>
                      </View>
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.divider, overflow: 'hidden' }}>
                        <View style={{ width: `${strength}%`, height: 6, backgroundColor: strength >= 85 ? colors.success : strength >= 50 ? colors.warning : colors.error }} />
                      </View>
                      {gaps.length ? <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vn.ops.missing', { list: gaps.join(', ') })}</AppText> : null}
                    </View>
                    {p.status === 'approved' ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                        <Act
                          primary={!p.premium}
                          icon={p.premium ? 'star-off-outline' : 'star-four-points-outline'}
                          label={p.premium ? t('vn.ops.premiumOff') : t('vn.ops.premiumOn')}
                          onPress={() => void run(p.vetId, () => setVetPremium(p.vetId, !p.premium, by), p.premium ? t('vn.ops.premiumRemoved') : t('vn.ops.premiumAdded'))}
                        />
                        {gaps.length ? (
                          <Act
                            icon="bell-outline"
                            label={t('vn.ops.askProfile')}
                            onPress={() => void run(p.vetId, () => sendNudge({ bookingId: `vet:${p.vetId}`, kind: 'note', note: `Profile: ${gaps.join(', ')}`, by, at: new Date().toISOString() }, p.vetId, { title: t('vn.ops.msgProfileTitle'), body: t('vn.ops.msgProfileBody', { list: gaps.join(', ') }) }), t('vn.ops.asked'))}
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </Card>
                );
              })
            )}
          </>
        )}
      </Screen>

      {/* Assign / re-match */}
      <BottomSheet visible={!!assignFor} onClose={() => setAssignFor(null)} title={t('vn.ops.assignTitle')}>
        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>
          {assignFor ? t('vn.ops.assignSub', { animal: assignFor.c.animal }) : ''}
        </AppText>
        {vets.length === 0 ? (
          <AppText variant="caption" color={colors.error}>{t('vn.ops.noRealVets')}</AppText>
        ) : (
          vets
            .filter((v) => v.userId !== assignFor?.c.vetUserId)
            .map((v) => (
              <Pressable
                key={v.id}
                onPress={() => {
                  const j = assignFor;
                  setAssignFor(null);
                  if (j && v.userId) void run(j.key, () => reassignBooking(j.key, { userId: v.userId!, name: v.name }, by), t('vn.ops.assigned', { name: v.name }));
                }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, opacity: pressed ? 0.8 : 1 })}>
                <VetAvatar name={v.name} photo={v.photo} size={40} accredited={v.accredited} premium={v.premium} />
                <View style={{ flex: 1 }}>
                  <AppText variant="body" style={{ fontWeight: '700' }}>{v.name}</AppText>
                  <AppText variant="caption" color={colors.onSurfaceVariant}>{[v.specialty, v.jobsCompleted ? t('vn.visitsDone', { count: v.jobsCompleted }) : null].filter(Boolean).join(' · ')}</AppText>
                </View>
                <Icon name="chevron-right" size={18} color={colors.onSurfaceVariant} />
              </Pressable>
            ))
        )}
      </BottomSheet>

      {/* Mediation note */}
      <BottomSheet visible={!!noteFor} onClose={() => setNoteFor(null)} title={t('vn.ops.noteTitle')}>
        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>{t('vn.ops.noteSub')}</AppText>
        <TextField label={t('vn.ops.noteLabel')} value={noteText} onChangeText={setNoteText} placeholder={t('vn.ops.notePh')} multiline />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            label={t('vn.ops.noteLog')}
            variant="outline"
            disabled={!noteText.trim()}
            onPress={() => {
              const j = noteFor;
              setNoteFor(null);
              if (j) void run(j.key, () => sendNudge({ bookingId: j.key, kind: 'note', note: noteText.trim(), by, at: new Date().toISOString() }), t('vn.ops.noteSaved'));
            }}
            style={{ flex: 1 }}
          />
          <Button
            label={t('vn.ops.noteSend')}
            icon="send-outline"
            disabled={!noteText.trim()}
            onPress={() => {
              const j = noteFor;
              setNoteFor(null);
              if (!j) return;
              const note = noteText.trim();
              void run(
                j.key,
                async () => {
                  await sendNudge({ bookingId: j.key, kind: 'note', note, by, at: new Date().toISOString() }, j.c.vetUserId, { title: t('vn.ops.msgNoteTitle', { animal: j.c.animal }), body: note });
                  if (j.c.requesterId) await sendNudge({ bookingId: j.key, kind: 'farmer_update', note, by, at: new Date().toISOString() }, j.c.requesterId, { title: t('vn.ops.msgNoteTitle', { animal: j.c.animal }), body: note });
                },
                t('vn.ops.noteSent'),
              );
            }}
            style={{ flex: 1 }}
          />
        </View>
      </BottomSheet>

      {/* Approve payout */}
      <BottomSheet visible={!!approveFor} onClose={() => setApproveFor(null)} title={t('vn.ops.approveTitle')}>
        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>
          {approveFor ? t('vn.ops.approveSub', { vet: approveFor.c.vetName ?? approveFor.report?.vetName ?? '', animal: approveFor.c.animal }) : ''}
        </AppText>
        <TextField label={t('vn.ops.amount')} required value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))} placeholder="45000" keyboardType="number-pad" />
        <Button
          label={approveFor?.payout.state === 'early_requested' ? t('vn.ops.approveEarly') : t('vn.ops.approve')}
          icon="check-decagram-outline"
          disabled={!Number(amount)}
          onPress={() => {
            const j = approveFor;
            setApproveFor(null);
            if (!j) return;
            const amountUgx = Number(amount);
            void run(
              j.key,
              async () => {
                await addPayoutEvent({ bookingId: j.key, kind: 'approved', amountUgx, by, at: new Date().toISOString() });
                const vetId = j.c.vetUserId ?? j.report?.vetUserId;
                await sendNudge({ bookingId: j.key, kind: 'note', note: `Payout approved ${formatUgx(amountUgx)}`, by, at: new Date().toISOString() }, vetId, { title: t('vn.ops.msgApprovedTitle'), body: t('vn.ops.msgApprovedBody', { amount: formatUgx(amountUgx), animal: j.c.animal }) });
              },
              t('vn.ops.approved'),
            );
          }}
          style={{ marginTop: spacing.sm }}
        />
      </BottomSheet>

      {/* Hold with reason (anomaly log) */}
      <BottomSheet visible={!!holdFor} onClose={() => setHoldFor(null)} title={t('vn.ops.holdTitle')}>
        <TextField label={t('vn.ops.holdReason')} required value={holdReason} onChangeText={setHoldReason} placeholder={t('vn.ops.holdPh')} multiline />
        <Button
          label={t('vn.ops.hold')}
          variant="danger"
          icon="hand-back-left-outline"
          disabled={!holdReason.trim()}
          onPress={() => {
            const j = holdFor;
            setHoldFor(null);
            if (!j) return;
            const note = holdReason.trim();
            void run(
              j.key,
              async () => {
                await addPayoutEvent({ bookingId: j.key, kind: 'held', note, by, at: new Date().toISOString() });
                await sendNudge({ bookingId: j.key, kind: 'note', note: `Payout held: ${note}`, by, at: new Date().toISOString() }, j.c.vetUserId ?? j.report?.vetUserId, { title: t('vn.ops.msgHeldTitle'), body: t('vn.ops.msgHeldBody', { animal: j.c.animal, reason: note }) });
              },
              t('vn.ops.held'),
            );
          }}
          style={{ marginTop: spacing.sm }}
        />
      </BottomSheet>
    </View>
  );
}
