import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { getCalloutRequests } from '@/data/api';
import { getAcceptances } from '@/data/callouts';
import { getServiceReports } from '@/data/vetNetwork';
import { useResource } from '@/data/hooks';
import { useAuth } from '@/services/auth';
import { CalloutRequest } from '@/data/types';
import { formatDate, formatDateTime } from '@/lib/date';
import { dispatchState, formatDuration, ServiceReport, SLA_MS } from '@/lib/vetService';
import { useT, useTStatus } from '@/i18n';
import { ActionChip, AppText, Button, DetailRow, EmptyState, GradientHeader, Icon, IconName, Screen, VET_BRAND, VetAvatar } from '@/ui';

const NGAREN_SUPPORT_TEL = '256706760000';
/** The tracker refreshes itself while the booking is still moving. */
const REFRESH_MS = 20000;

type StepState = 'done' | 'current' | 'todo' | 'failed';

/** A step in the request's lifecycle timeline. */
function Step({ icon, title, subtitle, state, last }: { icon: IconName; title: string; subtitle?: string; state: StepState; last?: boolean }) {
  const tint = state === 'done' ? colors.success : state === 'current' ? colors.primary : state === 'failed' ? colors.error : colors.onSurfaceVariant;
  return (
    <View style={{ flexDirection: 'row', gap: spacing.md }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: state === 'todo' ? colors.background : state === 'current' ? tint : tint + '1A', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: tint + '55' }}>
          <Icon name={state === 'done' ? 'check' : icon} size={17} color={state === 'current' ? '#fff' : tint} />
        </View>
        {!last ? <View style={{ width: 2, flex: 1, backgroundColor: state === 'done' ? colors.success : colors.divider, marginVertical: 2 }} /> : null}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : spacing.md }}>
        <AppText variant="body" style={{ fontWeight: '700' }} color={state === 'todo' ? colors.onSurfaceVariant : colors.onSurface}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color={colors.onSurfaceVariant}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/** The headline of the tracker: what is happening now, in one sentence. */
function hero(req: CalloutRequest, report: ServiceReport | undefined, t: ReturnType<typeof useT>, now: number) {
  const vet = req.vetName ?? t('vn.yourVet');
  const when = req.scheduledFor ? `${formatDate(req.scheduledFor)}${req.scheduledSlot ? ` · ${req.scheduledSlot}` : ''}` : null;
  if (req.status === 'declined') {
    return req.cancelled
      ? { icon: 'close-circle-outline' as IconName, tint: colors.onSurfaceVariant, title: t('vn.tr.cancelled'), sub: t('vn.tr.cancelledSub') }
      : { icon: 'account-search-outline' as IconName, tint: colors.warning, title: t('vn.tr.rematch'), sub: t('vn.tr.rematchSub') };
  }
  if (req.status === 'completed') {
    return { icon: 'check-decagram' as IconName, tint: colors.success, title: t('vn.tr.done', { vet }), sub: report ? t('vn.tr.doneReport') : t('vn.tr.doneNoReport') };
  }
  if (req.status === 'accepted') {
    return { icon: 'calendar-check' as IconName, tint: colors.success, title: t('vn.tr.confirmed', { vet }), sub: when ? t('vn.tr.confirmedWhen', { when }) : t('vn.tr.confirmedSub') };
  }
  const d = dispatchState(req, false, now);
  const due = d.remainingMs != null && d.remainingMs > 0 ? t('vn.tr.dueIn', { time: formatDuration(d.remainingMs) }) : t('vn.tr.supportOn');
  return {
    icon: 'radar' as IconName,
    tint: colors.primary,
    title: req.vetName ? t('vn.tr.withVet', { vet: req.vetName }) : t('vn.tr.finding'),
    sub: `${req.urgency === 'Emergency' ? t('vn.tr.emergencyWindow') : t('vn.tr.routineWindow')} · ${due}`,
  };
}

/**
 * Vet request tracker (Dec 2026, "Uber-grade" vet access): one screen that
 * tells the farmer exactly where their booking is — matched, confirmed, visit,
 * report — refreshing itself while it moves, with Ngaren support one tap away.
 */
export default function VetRequestDetail() {
  const router = useRouter();
  const t = useT();
  const tStatus = useTStatus();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { loading, isAuthenticated } = useAuth();
  const { data: requests, loading: loadingRequests, reload } = useResource(() => getCalloutRequests(), []);
  const { data: reports, reload: reloadReports } = useResource(getServiceReports, new Map<string, ServiceReport>());
  const { data: acceptances, reload: reloadAcceptances } = useResource(getAcceptances, new Map<string, { vetUserId: string; at: string }>());
  const [now, setNow] = useState(Date.now());

  const req: CalloutRequest | undefined = requests.find((r) => r.id === Number(id));
  const moving = !req || req.status === 'pending' || req.status === 'accepted' || (req.status === 'completed' && !reports.has(req.uuid ?? ''));

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      reload();
      reloadReports();
      reloadAcceptances();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [moving, reload, reloadReports, reloadAcceptances]);

  if (loading) return null;
  if (!isAuthenticated) return <Redirect href="/login" />;

  if (!req && loadingRequests) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  if (!req) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <GradientHeader title={t('vrq.title')} showBack />
        <EmptyState icon="clipboard-pulse-outline" title={t('vrq.notFoundTitle')} subtitle={t('vrq.notFoundSub')} />
      </View>
    );
  }

  const report = req.uuid ? reports.get(req.uuid) : undefined;
  const accepted = req.uuid ? acceptances.get(req.uuid) : undefined;
  const h = hero(req, report, t, now);
  const isAccepted = req.status === 'accepted' || req.status === 'completed';
  const completed = req.status === 'completed';
  const declined = req.status === 'declined';
  const visitDue = !!req.scheduledFor && req.scheduledFor <= new Date(now).toISOString().slice(0, 10);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader title={t('vn.tr.title')} subtitle={req.animal} showBack onBack={fresh ? () => router.replace('/(tabs)/home') : undefined} />
      <Screen contentStyle={{ paddingTop: spacing.md }}>
        {fresh ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.successTint, borderRadius: radius.md, padding: spacing.mdMinus, marginBottom: spacing.md }}>
            <Icon name="check-circle" size={18} color={colors.success} />
            <AppText variant="caption" color={colors.success} style={{ flex: 1, fontWeight: '700' }}>
              {t('vn.tr.sent')}
            </AppText>
          </View>
        ) : null}

        {/* Live status hero */}
        <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, gap: spacing.sm, borderWidth: 1, borderColor: h.tint + '55' }, shadow[1]]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: h.tint + '1A', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={h.icon} size={28} color={h.tint} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyLarge" style={{ fontWeight: '800' }}>
                {h.title}
              </AppText>
              <AppText variant="caption" color={colors.onSurfaceVariant}>
                {h.sub}
              </AppText>
            </View>
          </View>
          {moving ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success }} />
              <AppText variant="caption" color={colors.onSurfaceVariant}>
                {t('vn.tr.live')}
              </AppText>
            </View>
          ) : null}
        </View>

        {/* Your vet */}
        {req.vetName ? (
          <View style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.divider }, shadow[1]]}>
            <VetAvatar name={req.vetName} size={48} accredited />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyLarge" style={{ fontWeight: '700' }}>
                {req.vetName}
              </AppText>
              <AppText variant="caption" color={colors.onSurfaceVariant}>
                {isAccepted ? t('vn.tr.vetConfirmed') : t('vn.tr.vetRequested')}
              </AppText>
            </View>
            {isAccepted ? (
              <Pressable onPress={() => router.push('/compose-message?to=vet' as never)} hitSlop={8} accessibilityLabel={t('vn.tr.messageVet')} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="message-text-outline" size={20} color={colors.primary} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Lifecycle timeline */}
        <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.divider }, shadow[1]]}>
          <Step icon="clipboard-check-outline" title={t('vrq.sRequested')} subtitle={req.createdAtIso ? formatDateTime(req.createdAtIso) : req.requestedAt} state="done" />
          {declined ? (
            <Step icon={req.cancelled ? 'close-circle-outline' : 'account-search-outline'} title={req.cancelled ? t('vn.tr.cancelled') : t('vn.tr.rematch')} subtitle={req.cancelled ? undefined : t('vn.tr.rematchStep')} state={req.cancelled ? 'failed' : 'current'} last />
          ) : (
            <>
              <Step
                icon="account-check-outline"
                title={t('vn.tr.stepConfirmed')}
                subtitle={isAccepted ? [req.vetName, accepted ? formatDateTime(accepted.at) : null].filter(Boolean).join(' · ') : t('vrq.sAcceptedWait')}
                state={isAccepted ? 'done' : 'current'}
              />
              <Step
                icon={req.mode === 'video' ? 'video-outline' : 'map-marker-check-outline'}
                title={req.mode === 'video' ? t('vn.tr.stepVideo') : t('vn.tr.stepVisit')}
                subtitle={req.scheduledFor ? `${formatDate(req.scheduledFor)}${req.scheduledSlot ? ` · ${req.scheduledSlot}` : ''}` : t('vn.tr.timeAgreed')}
                state={completed ? 'done' : isAccepted && visitDue ? 'current' : 'todo'}
              />
              <Step icon="check-decagram-outline" title={t('vrq.sCompleted')} subtitle={completed ? t('vrq.sCompletedDone') : undefined} state={completed ? 'done' : 'todo'} />
              <Step
                icon="file-document-check-outline"
                title={t('vn.tr.stepReport')}
                subtitle={report ? formatDateTime(report.at) : completed ? t('vn.tr.reportWait') : undefined}
                state={report ? 'done' : completed ? 'current' : 'todo'}
                last
              />
            </>
          )}
        </View>

        {/* The vet's service report, once filed */}
        {report ? (
          <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.divider }, shadow[1]]}>
            <DetailRow label={t('vn.rep.findings')} value={report.findings} />
            <DetailRow label={t('vn.rep.treatment')} value={report.treatment} />
            <DetailRow label={t('vn.rep.followUp')} value={[t(`vn.rep.fu.${report.followUp}`), report.followUpNote].filter(Boolean).join(' · ')} last />
          </View>
        ) : null}

        {/* Details */}
        <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.md, marginBottom: spacing.md }, shadow[1]]}>
          <DetailRow label={t('vrq.priority')} value={`${t(`urgency.${req.urgency.toLowerCase()}`)} · ${formatDuration(SLA_MS[req.urgency])} ${t('vn.tr.slaShort')}`} />
          {req.service ? <DetailRow label={t('vn.tr.service')} value={req.service} /> : null}
          <DetailRow label={t('ad.location')} value={req.locationName} />
          <DetailRow label={t('vrq.requestedBy')} value={req.farmerName} />
          <DetailRow label={t('vn.tr.status')} value={tStatus(req.cancelled ? 'cancelled' : req.status)} last={!req.notes} />
          {req.notes ? <DetailRow label={t('ad.notes')} value={req.notes} last /> : null}
        </View>

        {/* Ngaren support watches every booking. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: VET_BRAND.ink, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md }}>
          <Icon name="headset" size={22} color="#86EFAC" />
          <View style={{ flex: 1 }}>
            <AppText variant="body" color="#fff" style={{ fontWeight: '700' }}>
              {t('vn.tr.supportTitle')}
            </AppText>
            <AppText variant="caption" color="rgba(255,255,255,0.8)">
              {t('vn.tr.supportSub')}
            </AppText>
          </View>
          <Pressable onPress={() => Linking.openURL(`tel:${NGAREN_SUPPORT_TEL}`).catch(() => undefined)} hitSlop={8} accessibilityLabel={t('vet.support.callNgaren')} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="phone" size={20} color="#fff" />
          </Pressable>
        </View>

        {completed ? (
          <Button
            label={t('vrq.rateVisit')}
            icon="star-outline"
            onPress={() => router.push(`/rate-vet?callout=${req.id}&animal=${encodeURIComponent(req.animal)}&service=${encodeURIComponent(req.service ?? req.urgency + ' visit')}` as never)}
            style={{ marginBottom: spacing.sm }}
          />
        ) : declined && !req.cancelled ? (
          <Button label={t('vn.tr.chooseAnother')} icon="stethoscope" onPress={() => router.push('/find-vet')} style={{ marginBottom: spacing.sm }} />
        ) : null}
        <Button label={t('vrq.bookAnother')} icon="plus" variant="outline" onPress={() => router.push('/find-vet')} style={{ marginBottom: spacing.sm }} />
        <ActionChip label={t('vn.tr.ref', { ref: (req.uuid ?? String(req.id)).slice(0, 8).toUpperCase() })} variant="neutral" dot={false} />
      </Screen>
    </View>
  );
}
