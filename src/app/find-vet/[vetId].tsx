import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { getVetProfile, formatDayLabel } from '@/data/vetProfiles';
import { isPrimaryVet, togglePrimaryVet } from '@/data/primaryVets';
import { notify } from '@/lib/toast';
import { VetDayAvailability } from '@/data/types';
import { useResource } from '@/data/hooks';
import { useT } from '@/i18n';
import { formatUgx, responseLabel } from '@/lib/vetService';
import { AppText, Button, EmptyState, GradientHeader, Icon, IconName, Screen, VET_BRAND, VetAvatar, VetBadges, VetImpactDashboard, VetStat } from '@/ui';

// Real-time availability colours (Sep 3 2026 standup): green = open slots,
// red = fully booked/committed. Green days are tappable to book directly.
const AVAIL_GREEN = '#16A34A';
const AVAIL_RED = '#EF4444';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Mon–Sat" for consecutive days, else "Mon, Wed, Fri". */
function dayRange(days?: string[]): string | null {
  if (!days?.length) return null;
  const idx = days.map((d) => WEEK.indexOf(d)).filter((i) => i >= 0).sort((a, b) => a - b);
  if (idx.length === 7) return 'Every day';
  const consecutive = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return consecutive && idx.length > 2 ? `${WEEK[idx[0]]}–${WEEK[idx[idx.length - 1]]}` : idx.map((i) => WEEK[i]).join(', ');
}

function serviceIcon(label: string): IconName {
  const l = label.toLowerCase();
  if (l.includes('vacc')) return 'needle';
  if (l.includes('treat')) return 'medical-bag';
  if (l.includes('stock')) return 'clipboard-list-outline';
  if (l.includes('repro') || l.includes('breed')) return 'dna';
  return 'comment-question-outline';
}

/** A single day tile: green when slots are open (tappable to book), red when
 *  fully booked/committed. Real-time availability at a glance. */
function DayCard({ day, onBook }: { day: VetDayAvailability; onBook: () => void }) {
  const t = useT();
  const { weekday, day: date } = formatDayLabel(day.dateIso);
  const available = day.appts > 0;
  const tint = available ? AVAIL_GREEN : AVAIL_RED;
  return (
    <Pressable
      onPress={available ? onBook : undefined}
      disabled={!available}
      style={({ pressed }) => ({
        width: 92,
        borderRadius: radius.md,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.xs,
        alignItems: 'center',
        gap: 2,
        backgroundColor: tint + (pressed ? '33' : '18'),
        borderWidth: 1,
        borderColor: tint + '66',
      })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <AppText variant="body" style={{ fontWeight: '700' }} color={colors.onSurface}>
          {weekday}
        </AppText>
        {available && day.video ? <Icon name="video" size={13} color={tint} /> : null}
      </View>
      <AppText variant="caption" color={colors.onSurface}>
        {date}
      </AppText>
      <AppText variant="caption" color={tint} style={{ fontWeight: '700' }}>
        {available ? t('vp.nOpen', { count: day.appts }) : t('vp.booked')}
      </AppText>
    </Pressable>
  );
}

export default function VetProfileScreen() {
  const router = useRouter();
  const t = useT();
  const { vetId } = useLocalSearchParams<{ vetId: string }>();
  const { data: vet } = useResource(() => getVetProfile(Number(vetId)), undefined);

  // Trusted "primary provider" save (Sep 3 2026 standup).
  const [primary, setPrimary] = useState(false);
  useEffect(() => {
    let active = true;
    isPrimaryVet(Number(vetId)).then((v) => active && setPrimary(v));
    return () => {
      active = false;
    };
  }, [vetId]);
  const onTogglePrimary = async () => {
    const saved = await togglePrimaryVet(Number(vetId));
    setPrimary(saved);
    notify(saved ? t('vp.savedTrusted') : t('vp.removedTrusted'));
  };

  if (!vet) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <GradientHeader title={t('vp.title')} showBack />
        <EmptyState icon="stethoscope" title={t('vp.notFoundTitle')} subtitle={t('vp.notFoundSub')} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader
        title={t('vp.title')}
        subtitle={vet.distanceKm > 0 ? t('vp.distanceAway', { km: vet.distanceKm }) : vet.specialty}
        showBack
        right={
          <Pressable onPress={onTogglePrimary} hitSlop={8} accessibilityLabel={primary ? 'Remove trusted vet' : 'Save trusted vet'}>
            <Icon name={primary ? 'star' : 'star-outline'} size={24} color={primary ? '#FBBF24' : '#fff'} />
          </Pressable>
        }
      />
      <Screen contentStyle={{ paddingTop: spacing.md }}>
        {/* Brand header (Dec 2026): the vet's professional identity, verified by Ngaren. */}
        <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: vet.premium ? '#F3D9A4' : colors.divider }, shadow[1]]}>
          <View style={{ height: 56, backgroundColor: vet.premium ? VET_BRAND.premiumTint : colors.primaryTint }} />
          <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.md, marginTop: -44, gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md }}>
              <VetAvatar name={vet.name} photo={vet.photo} size={88} accredited={vet.accredited} premium={vet.premium} />
              <View style={{ flex: 1, paddingBottom: 4 }}>
                <VetBadges accredited={vet.accredited} premium={vet.premium} />
              </View>
            </View>
            <View style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                <AppText variant="title" style={{ fontWeight: '800' }}>
                  {vet.name}
                </AppText>
                {vet.sponsored ? (
                  <View style={{ backgroundColor: colors.background, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 2, borderWidth: 1, borderColor: colors.divider }}>
                    <AppText variant="caption" color={colors.onSurfaceVariant} style={{ fontWeight: '600' }}>
                      {t('vp.sponsored')}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <AppText variant="body" color={colors.onSurfaceVariant}>
                {[vet.credentials ?? vet.specialty, vet.clinic].filter(Boolean).join(' · ')}
              </AppText>
            </View>

            {/* Trust strip */}
            <View style={{ flexDirection: 'row', backgroundColor: colors.background, borderRadius: radius.md, paddingVertical: spacing.sm }}>
              <VetStat icon="star" value={vet.reviews > 0 ? vet.rating.toFixed(1) : '—'} label={vet.reviews > 0 ? t('vn.statReviews', { count: vet.reviews }) : t('vn.newOnNgaren')} />
              <VetStat icon="check-decagram-outline" value={String(vet.jobsCompleted ?? 0)} label={t('vn.statVisits')} />
              <VetStat icon="lightning-bolt" value={responseLabel(vet.responseMinutes) ?? '—'} label={t('vn.statResponse')} />
              <VetStat icon="briefcase-outline" value={vet.yearsExperience ? `${vet.yearsExperience}` : '—'} label={t('vn.statYears')} />
            </View>

            {vet.bio || vet.tagline ? (
              <AppText variant="body" color={colors.onSurface}>
                {vet.bio ?? vet.tagline}
              </AppText>
            ) : null}
            {vet.institution ? <PersonaLine icon="school-outline" text={vet.institution} /> : null}
            {vet.workingDays?.length || vet.hours ? (
              <PersonaLine icon="clock-outline" text={[dayRange(vet.workingDays), vet.hours].filter(Boolean).join(' · ')} />
            ) : null}
            {vet.priceFrom != null ? <PersonaLine icon="cash-multiple" text={t('vn.from', { price: formatUgx(vet.priceFrom) })} /> : null}
            {vet.videoVisits ? <PersonaLine icon="video" text={t('vp.videoVisits')} /> : null}
          </View>
        </View>

        {/* What Ngaren has checked. */}
        {vet.accredited ? (
          <View style={{ backgroundColor: colors.successTint, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md, gap: spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Icon name="shield-check" size={18} color={VET_BRAND.accredited} />
              <AppText variant="body" color={VET_BRAND.accredited} style={{ fontWeight: '800' }}>
                {t('vn.verifiedTitle')}
              </AppText>
            </View>
            {[t('vn.verifiedLicence'), t('vn.verifiedIdentity'), t('vn.verifiedReports'), ...(vet.premium ? [t('vn.verifiedPremium')] : [])].map((line) => (
              <View key={line} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <Icon name="check" size={14} color={VET_BRAND.accredited} />
                <AppText variant="caption" color={colors.onSurface}>{line}</AppText>
              </View>
            ))}
          </View>
        ) : null}

        {/* Services offered */}
        <AppText variant="title" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
          {t('vp.servicesOffered')}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {(vet.services?.length ? vet.services : [t('vp.svStockTake'), t('vp.svVaccination'), t('vp.svTreatment'), t('vp.svConsultation')]).map((label) => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.mdMinus, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.divider }}>
              <Icon name={serviceIcon(label)} size={15} color={colors.primary} />
              <AppText variant="caption" color={colors.onSurface} style={{ fontWeight: '600' }}>
                {label}
              </AppText>
            </View>
          ))}
        </View>

        {/* Booking calendar */}
        <AppText variant="title" style={{ marginTop: spacing.lg, marginBottom: spacing.xs }}>
          {t('vp.availability')}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: AVAIL_GREEN }} />
            <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vp.open')}</AppText>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: AVAIL_RED }} />
            <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vp.booked')}</AppText>
          </View>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {vet.availability.map((d) => (
            <DayCard key={d.dateIso} day={d} onBook={() => router.push(`/find-vet/request?vetId=${vet.id}&date=${d.dateIso}` as never)} />
          ))}
        </View>

        {/* Impact dashboard */}
        <AppText variant="title" style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
          {t('vp.impact')}
        </AppText>
        <VetImpactDashboard impact={vet.impact} />

        <Button
          label={t('vn.bookName', { name: vet.name.replace(/^Dr\.?\s+/i, 'Dr ') })}
          icon="calendar-check"
          disabled={!vet.available}
          onPress={() => router.push(`/find-vet/request?vetId=${vet.id}` as never)}
          style={{ marginTop: spacing.lg }}
        />
        <Button
          label={t('vp.rateThis')}
          variant="outline"
          icon="star-outline"
          onPress={() => router.push(`/rate-vet?vetId=${vet.id}` as never)}
          style={{ marginTop: spacing.sm }}
        />
      </Screen>
    </View>
  );
}

function PersonaLine({ icon, text }: { icon: Parameters<typeof Icon>[0]['name']; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Icon name={icon} size={16} color={colors.onSurfaceVariant} />
      <AppText variant="body" color={colors.onSurface}>
        {text}
      </AppText>
    </View>
  );
}
