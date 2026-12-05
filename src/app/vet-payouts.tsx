import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { getCalloutRequests } from '@/data/api';
import { addPayoutEvent, getPayoutEvents, getServiceReports } from '@/data/vetNetwork';
import { getVetProfile } from '@/data/vetSelfProfile';
import { useResource } from '@/data/hooks';
import { useAuth } from '@/services/auth';
import { formatDate } from '@/lib/date';
import { notify } from '@/lib/toast';
import { endOfDaySummary, formatUgx, localDay, PayoutEvent, payoutStatus, PayoutState, ServiceReport } from '@/lib/vetService';
import { useT } from '@/i18n';
import { ActionChip, AppText, Button, EmptyState, GradientHeader, Icon, IconName, Screen, VET_BRAND } from '@/ui';

const STATE_VARIANT: Record<PayoutState, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  awaiting_report: 'warning',
  in_review: 'info',
  early_requested: 'info',
  approved: 'success',
  held: 'error',
  paid: 'success',
};

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <AppText variant="headline" color="#fff">{value}</AppText>
      <AppText variant="caption" color="rgba(255,255,255,0.85)" style={{ textAlign: 'center' }}>{label}</AppText>
    </View>
  );
}

/**
 * Ngaren Premium Vet Service (Dec 2026): accredited vets get paid early for
 * services delivered in-app; every vet gets a clear end-of-day reimbursement.
 * A payout moves only once the post-visit service report is filed and Ngaren
 * has checked it, so clean reports mean faster money.
 */
export default function VetPayouts() {
  const router = useRouter();
  const t = useT();
  const { loading, isAuthenticated, canVet, user } = useAuth();
  const { data: callouts } = useResource(() => getCalloutRequests(), []);
  const { data: reports } = useResource(getServiceReports, new Map<string, ServiceReport>());
  const { data: payouts, reload: reloadPayouts } = useResource(getPayoutEvents, new Map<string, PayoutEvent[]>());
  const { data: profile } = useResource(() => (user?.id ? getVetProfile(user.id) : Promise.resolve(undefined)), undefined);
  const [busy, setBusy] = useState<string | null>(null);

  if (loading) return null;
  if (!isAuthenticated) return <Redirect href="/login" />;
  if (!canVet) return <Redirect href="/(tabs)/home" />;

  const premium = !!profile?.premium && profile.status === 'approved';
  const accredited = profile?.status === 'approved';
  const today = localDay(Date.now());

  // My completed jobs: assigned to me, or completed by me with no assignee recorded.
  const mine = callouts
    .filter((c) => c.status === 'completed' && (!c.vetUserId || c.vetUserId === user?.id))
    .map((c) => {
      const key = c.uuid ?? String(c.id);
      const report = reports.get(key);
      return { c, key, report, payout: payoutStatus(report, payouts.get(key) ?? []), day: report?.at ? localDay(Date.parse(report.at)) : c.scheduledFor };
    })
    .sort((a, b) => String(b.report?.at ?? b.c.scheduledFor ?? '').localeCompare(String(a.report?.at ?? a.c.scheduledFor ?? '')));

  const needReport = mine.filter((j) => j.payout.state === 'awaiting_report');
  const ledger = mine.filter((j) => j.payout.state !== 'awaiting_report');
  const eod = endOfDaySummary(mine, today);
  const pendingUgx = ledger.filter((j) => j.payout.state === 'approved').reduce((s, j) => s + (j.payout.amountUgx ?? 0), 0);

  const requestEarly = async (key: string) => {
    setBusy(key);
    try {
      await addPayoutEvent({ bookingId: key, kind: 'early_requested', by: user?.fullName ?? user?.email ?? 'Vet', at: new Date().toISOString() });
      reloadPayouts();
      notify(t('vn.pay.earlyToast'));
    } finally {
      setBusy(null);
    }
  };

  const STEPS: { icon: IconName; title: string }[] = [
    { icon: 'check-decagram-outline', title: t('vn.pay.step1') },
    { icon: 'file-document-edit-outline', title: t('vn.pay.step2') },
    { icon: 'shield-check-outline', title: t('vn.pay.step3') },
    { icon: 'cash-fast', title: premium ? t('vn.pay.step4Premium') : t('vn.pay.step4') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader title={t('vn.pay.title')} subtitle={premium ? t('vn.pay.subPremium') : t('vn.pay.subStandard')} showBack>
        <View style={{ flexDirection: 'row', marginTop: spacing.md }}>
          <Metric value={String(eod.jobs)} label={t('vn.pay.todayJobs')} />
          <Metric value={String(eod.reported)} label={t('vn.pay.todayReports')} />
          <Metric value={pendingUgx ? formatUgx(pendingUgx).replace('UGX ', '') : '0'} label={t('vn.pay.approvedUgx')} />
        </View>
      </GradientHeader>

      <Screen contentStyle={{ paddingTop: spacing.md, paddingBottom: spacing.xxl }}>
        {/* Membership */}
        <View style={[{ backgroundColor: premium ? VET_BRAND.premiumTint : colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, gap: spacing.xs, borderWidth: 1, borderColor: premium ? '#F3D9A4' : colors.divider }, shadow[1]]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name={premium ? 'star-four-points' : 'shield-account-outline'} size={22} color={premium ? VET_BRAND.premium : colors.primary} />
            <AppText variant="bodyLarge" style={{ fontWeight: '800', flex: 1 }}>
              {premium ? t('vn.pay.memberPremium') : accredited ? t('vn.pay.memberStandard') : t('vn.pay.memberNone')}
            </AppText>
          </View>
          <AppText variant="caption" color={colors.onSurfaceVariant}>
            {premium ? t('vn.pay.memberPremiumSub') : accredited ? t('vn.pay.memberStandardSub') : t('vn.pay.memberNoneSub')}
          </AppText>
          {!accredited ? <Button label={t('vn.pay.completeProfile')} icon="account-badge-outline" variant="outline" onPress={() => router.push('/vet-credentials' as never)} style={{ marginTop: spacing.xs }} /> : null}
        </View>

        {/* How it works */}
        <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.divider }, shadow[1]]}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={s.icon} size={15} color={colors.primary} />
              </View>
              <AppText variant="caption" color={colors.onSurface} style={{ flex: 1, fontWeight: '600' }}>
                {i + 1}. {s.title}
              </AppText>
            </View>
          ))}
        </View>

        {/* Reports to file */}
        {needReport.length > 0 ? (
          <>
            <AppText variant="title" style={{ marginBottom: spacing.sm }}>{t('vn.pay.needReport', { count: needReport.length })}</AppText>
            {needReport.map((j) => (
              <Pressable
                key={j.key}
                onPress={() => router.push(`/vet-callout/${j.c.id}` as never)}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.warningTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, opacity: pressed ? 0.9 : 1 }]}>
                <Icon name="file-document-alert-outline" size={20} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <AppText variant="body" style={{ fontWeight: '700' }}>{j.c.animal}</AppText>
                  <AppText variant="caption" color={colors.onSurfaceVariant}>{[j.c.service, j.c.scheduledFor ? formatDate(j.c.scheduledFor) : null].filter(Boolean).join(' · ')}</AppText>
                </View>
                <AppText variant="caption" color="#B45309" style={{ fontWeight: '800' }}>{t('vn.pay.fileNow')} ›</AppText>
              </Pressable>
            ))}
          </>
        ) : null}

        {/* Ledger */}
        <AppText variant="title" style={{ marginTop: spacing.sm, marginBottom: spacing.sm }}>{t('vn.pay.ledger')}</AppText>
        {ledger.length === 0 ? (
          <EmptyState icon="cash-clock" title={t('vn.pay.emptyTitle')} subtitle={t('vn.pay.emptySub')} />
        ) : (
          ledger.map((j) => (
            <View key={j.key} style={[{ backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, gap: spacing.xs, borderWidth: 1, borderColor: colors.divider }, shadow[1]]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <AppText variant="body" style={{ fontWeight: '700' }}>{j.c.animal}</AppText>
                  <AppText variant="caption" color={colors.onSurfaceVariant}>{[j.c.service, j.day ? formatDate(j.day) : null].filter(Boolean).join(' · ')}</AppText>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <ActionChip label={t(`vn.pay.state.${j.payout.state}`)} variant={STATE_VARIANT[j.payout.state]} />
                  {j.payout.amountUgx ? <AppText variant="caption" style={{ fontWeight: '800' }}>{formatUgx(j.payout.amountUgx)}</AppText> : null}
                </View>
              </View>
              {j.payout.state === 'held' && j.payout.note ? <AppText variant="caption" color={colors.error}>{j.payout.note}</AppText> : null}
              {premium && j.payout.state === 'in_review' ? (
                <Button label={t('vn.pay.requestEarly')} icon="lightning-bolt" variant="outline" loading={busy === j.key} onPress={() => requestEarly(j.key)} />
              ) : null}
            </View>
          ))
        )}

        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ textAlign: 'center', marginTop: spacing.md }}>
          {t('vn.pay.footer')}
        </AppText>
      </Screen>
    </View>
  );
}
