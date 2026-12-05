import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { getBookableVets } from '@/data/vetNetwork';
import { getPrimaryVetIds } from '@/data/primaryVets';
import { getEnlistedVets } from '@/data/vetEnlistments';
import { getProviderStatuses, ProviderStatus } from '@/data/localProviderStatus';
import { getNearbyRadiusKm, setNearbyRadiusKm, RADIUS_OPTIONS } from '@/data/vetPrefs';
import { getCalloutRequests } from '@/data/api';
import { getUnratedCompleted } from '@/data/vetRatings';
import { CalloutRequest, Vet } from '@/data/types';
import { formatUgx, offersService, responseLabel, SERVICE_FILTERS, ServiceFilter, sortVets, VetSort } from '@/lib/vetService';
import { useT } from '@/i18n';
import { AppText, Button, EmptyState, GradientHeader, Icon, IconName, Screen, SearchBar, VET_BRAND, VetAvatar, VetBadges, VetTrustLine } from '@/ui';

const SORTS: { key: VetSort; icon: IconName }[] = [
  { key: 'recommended', icon: 'auto-fix' },
  { key: 'nearest', icon: 'map-marker-distance' },
  { key: 'rating', icon: 'star-outline' },
  { key: 'available', icon: 'lightning-bolt-outline' },
];

function Pill({ label, icon, active, onPress }: { label: string; icon?: IconName; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.mdMinus, paddingVertical: 7, borderRadius: radius.full, backgroundColor: active ? VET_BRAND.ink : colors.surface, borderWidth: 1, borderColor: active ? VET_BRAND.ink : colors.divider }}>
      {icon ? <Icon name={icon} size={14} color={active ? '#fff' : colors.onSurfaceVariant} /> : null}
      <AppText variant="caption" color={active ? '#fff' : colors.onSurface} style={{ fontWeight: '700' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function VetCard({ vet, isPrimary, onOpen, onBook }: { vet: Vet; isPrimary?: boolean; onOpen: () => void; onBook: () => void }) {
  const t = useT();
  const services = (vet.services?.length ? vet.services : [vet.specialty]).slice(0, 3);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityLabel={t('vn.openProfile', { name: vet.name })}
      style={({ pressed }) => [
        { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.mdMinus, marginBottom: spacing.mdMinus, opacity: pressed ? 0.96 : 1, borderWidth: 1, borderColor: isPrimary ? '#FBBF24' : vet.premium ? '#F3D9A4' : colors.divider },
        shadow[1],
      ]}>
      <View style={{ flexDirection: 'row', gap: spacing.mdMinus }}>
        <VetAvatar name={vet.name} photo={vet.photo} size={60} accredited={vet.accredited} premium={vet.premium} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {isPrimary ? <Icon name="star" size={14} color="#FBBF24" /> : null}
            <AppText variant="bodyLarge" style={{ fontWeight: '800', flexShrink: 1 }} numberOfLines={1}>
              {vet.name}
            </AppText>
          </View>
          <AppText variant="caption" color={colors.onSurfaceVariant} numberOfLines={1}>
            {[vet.credentials ?? vet.specialty, vet.clinic].filter(Boolean).join(' · ')}
          </AppText>
          <VetBadges accredited={vet.accredited} premium={vet.premium} />
          <VetTrustLine rating={vet.rating} reviews={vet.reviews} jobs={vet.jobsCompleted} responseMinutes={vet.responseMinutes} distanceKm={vet.distanceKm} />
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        {services.map((s) => (
          <View key={s} style={{ backgroundColor: colors.background, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 }}>
            <AppText variant="caption" color={colors.onSurface} style={{ fontWeight: '600' }}>
              {s}
            </AppText>
          </View>
        ))}
        {vet.videoVisits ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.background, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 }}>
            <Icon name="video-outline" size={12} color={colors.onSurfaceVariant} />
            <AppText variant="caption" color={colors.onSurface} style={{ fontWeight: '600' }}>{t('vn.video')}</AppText>
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.mdMinus }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: vet.available ? colors.success : colors.onSurfaceVariant }} />
        <View style={{ flex: 1 }}>
          <AppText variant="caption" color={vet.available ? colors.success : colors.onSurfaceVariant} style={{ fontWeight: '700' }}>
            {vet.available ? (vet.hours ? t('vn.availableHours', { hours: vet.hours }) : t('vn.availableNow')) : t('common.busy')}
          </AppText>
          {vet.priceFrom != null ? (
            <AppText variant="caption" color={colors.onSurfaceVariant}>
              {t('vn.from', { price: formatUgx(vet.priceFrom) })}
            </AppText>
          ) : null}
        </View>
        <Pressable
          onPress={onBook}
          disabled={!vet.available}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('vn.bookName', { name: vet.name })}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.full, backgroundColor: vet.available ? colors.primary : colors.divider, opacity: pressed ? 0.9 : 1 })}>
          <Icon name="calendar-check" size={16} color={vet.available ? '#fff' : colors.onSurfaceVariant} />
          <AppText variant="body" color={vet.available ? '#fff' : colors.onSurfaceVariant} style={{ fontWeight: '700' }}>
            {t('findVet.book')}
          </AppText>
        </Pressable>
      </View>
    </Pressable>
  );
}

export default function FindVet() {
  const router = useRouter();
  const t = useT();
  const [query, setQuery] = useState('');
  const [primaryIds, setPrimaryIds] = useState<number[]>([]);
  const [enlisted, setEnlisted] = useState<Vet[]>([]);
  const [directory, setDirectory] = useState<Vet[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Admin vetting statuses — only Active providers are bookable (FR-ADM-01).
  const [providerStatuses, setProviderStatuses] = useState<Record<number, ProviderStatus>>({});
  // Configurable "near me" radius (Sep 12 2026): default 5 km, adjustable.
  const [radiusKm, setRadiusKm] = useState(5);
  const [sort, setSort] = useState<VetSort>('recommended');
  const [service, setService] = useState<ServiceFilter | null>(null);
  // Completed services still awaiting a rating (service-linked ratings).
  const [unrated, setUnrated] = useState<CalloutRequest[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getPrimaryVetIds().then((ids) => active && setPrimaryIds(ids));
      getEnlistedVets().then((list) => active && setEnlisted(list));
      getBookableVets()
        .then((list) => active && setDirectory(list))
        .finally(() => active && setLoaded(true));
      getProviderStatuses().then((s) => active && setProviderStatuses(s));
      getNearbyRadiusKm().then((km) => active && setRadiusKm(km));
      getCalloutRequests()
        .then((cs) => getUnratedCompleted(cs))
        .then((list) => active && setUnrated(list))
        .catch(() => active && setUnrated([]));
      return () => {
        active = false;
      };
    }, []),
  );

  const changeRadius = (km: number) => {
    setRadiusKm(km);
    void setNearbyRadiusKm(km);
  };

  // Admin-enlisted vets join the network — but only providers the admin has
  // vetted as Active are bookable (FR-ADM-01).
  const pool = useMemo(() => {
    const enlistedIds = new Set(enlisted.map((e) => e.id));
    const statusOf = (id: number): ProviderStatus => providerStatuses[id] ?? (enlistedIds.has(id) ? 'pending' : 'active');
    const seen = new Set<number>();
    return [...enlisted, ...directory].filter((v) => statusOf(v.id) === 'active' && !seen.has(v.id) && !!seen.add(v.id));
  }, [enlisted, directory, providerStatuses]);

  const primarySet = useMemo(() => new Set(primaryIds), [primaryIds]);
  const matches = useCallback(
    (v: Vet) => {
      const q = query.trim().toLowerCase();
      const text = [v.name, v.clinic, v.specialty, ...(v.services ?? [])].join(' ').toLowerCase();
      return (!q || text.includes(q)) && (!service || offersService(v, service));
    },
    [query, service],
  );

  // Preferred vets: shown regardless of proximity (they're your chosen providers).
  const preferred = useMemo(() => sortVets(pool.filter((v) => primarySet.has(v.id)).filter(matches), sort), [pool, primarySet, matches, sort]);
  const others = useMemo(
    () => sortVets(pool.filter((v) => !primarySet.has(v.id)).filter((v) => v.distanceKm <= radiusKm).filter(matches), sort),
    [pool, primarySet, matches, radiusKm, sort],
  );

  // Live network strip: how many vets are ready, and the fastest typical reply.
  const ready = pool.filter((v) => v.available);
  const fastest = ready.map((v) => v.responseMinutes).filter((m): m is number => m != null).sort((a, b) => a - b)[0];
  const accreditedCount = ready.filter((v) => v.accredited).length;

  const openProfile = (v: Vet) => router.push(`/find-vet/${v.id}` as never);
  const book = (v: Vet) => router.push(`/find-vet/request?vetId=${v.id}` as never);
  const sectionTitle = t(`vn.sort.${sort}.title`);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader title={t('findVet.title')} subtitle={t('vn.headerSub')} showBack>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, alignSelf: 'flex-start' }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: loaded && ready.length ? '#86EFAC' : 'rgba(255,255,255,0.6)' }} />
          <AppText variant="caption" color="#fff" style={{ fontWeight: '700' }}>
            {!loaded
              ? t('vn.connecting')
              : ready.length === 0
                ? t('vn.noneReady')
                : [
                    t(accreditedCount ? 'vn.readyAccredited' : 'vn.ready', { count: accreditedCount || ready.length }),
                    fastest != null ? t('vn.fastest', { time: responseLabel(fastest) ?? '' }) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
          </AppText>
        </View>
      </GradientHeader>
      <View style={{ padding: spacing.md, paddingBottom: 0 }}>
        <SearchBar value={query} onChangeText={setQuery} placeholder={t('findVet.search')} />
      </View>
      <Screen contentStyle={{ paddingTop: spacing.md }}>
        {/* Emergency workflow (Sep 12 2026): a separate fast path that alerts
            available nearby vets right away. */}
        <Pressable
          onPress={() => router.push('/find-vet/request?emergency=1' as never)}
          style={({ pressed }) => [
            { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.errorTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.error, opacity: pressed ? 0.92 : 1 },
          ]}>
          <Icon name="alarm-light-outline" size={22} color={colors.error} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyLarge" style={{ fontWeight: '700' }} color={colors.error}>
              {t('findVet.emergency')}
            </AppText>
            <AppText variant="caption" color={colors.error}>
              {t('findVet.emergencySub')}
            </AppText>
          </View>
          <Icon name="chevron-right" size={20} color={colors.error} />
        </Pressable>

        {/* Rate your recent visits — service-linked ratings (Sep 12 2026). */}
        {unrated.length > 0 ? (
          <View style={{ backgroundColor: colors.warningTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md, gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Icon name="star-check-outline" size={18} color="#B45309" />
              <AppText variant="body" style={{ fontWeight: '700' }} color="#B45309">
                {t('findVet.rateRecent', { label: unrated.length === 1 ? t('findVet.visit') : t('findVet.visits') })}
              </AppText>
            </View>
            {unrated.slice(0, 3).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => router.push(`/rate-vet?callout=${c.id}&animal=${encodeURIComponent(c.animal)}&service=call-out` as never)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing.sm }}>
                <Icon name="stethoscope" size={16} color={colors.primary} />
                <AppText variant="caption" color={colors.onSurface} style={{ flex: 1, fontWeight: '600' }}>
                  {c.animal} · {c.farmerName}
                </AppText>
                <AppText variant="caption" color={colors.primary} style={{ fontWeight: '700' }}>
                  {t('common.rate')} ›
                </AppText>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Sort and service filters. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs, paddingBottom: spacing.sm }}>
          {SORTS.map((s) => (
            <Pill key={s.key} icon={s.icon} label={t(`vn.sort.${s.key}`)} active={sort === s.key} onPress={() => setSort(s.key)} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.xs, paddingBottom: spacing.sm }}>
          <Pill label={t('vn.allServices')} active={!service} onPress={() => setService(null)} />
          {SERVICE_FILTERS.map((s) => (
            <Pill key={s} label={t(`vn.svc.${s}`)} active={service === s} onPress={() => setService(service === s ? null : s)} />
          ))}
        </ScrollView>

        {/* Configurable "near me" radius (Sep 12 2026). */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.md, flexWrap: 'wrap' }}>
          <Icon name="map-marker-radius-outline" size={16} color={colors.onSurfaceVariant} />
          <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginRight: spacing.xs }}>
            {t('findVet.within')}
          </AppText>
          {RADIUS_OPTIONS.map((km) => (
            <Pill key={km} label={`${km} km`} active={radiusKm === km} onPress={() => changeRadius(km)} />
          ))}
        </View>

        {/* Preferred vets first — booking opens their availability calendar. */}
        {preferred.length > 0 ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm }}>
              <Icon name="star" size={16} color="#FBBF24" />
              <AppText variant="title">{t('findVet.preferred')}</AppText>
            </View>
            {preferred.map((v) => (
              <VetCard key={v.id} vet={v} isPrimary onOpen={() => openProfile(v)} onBook={() => openProfile(v)} />
            ))}
          </>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: preferred.length ? spacing.md : 0, marginBottom: spacing.sm }}>
          <Icon name={SORTS.find((s) => s.key === sort)?.icon ?? 'auto-fix'} size={16} color={colors.primary} />
          <AppText variant="title" style={{ flex: 1 }}>{sectionTitle}</AppText>
          {loaded ? <AppText variant="caption" color={colors.onSurfaceVariant}>{t('vn.count', { count: others.length })}</AppText> : null}
        </View>

        {!loaded ? (
          <View style={{ gap: spacing.mdMinus }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ height: 150, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.divider, opacity: 0.7 }} />
            ))}
          </View>
        ) : others.length === 0 ? (
          <EmptyState
            icon="map-marker-off-outline"
            title={preferred.length ? t('findVet.noneOtherTitle') : t('findVet.noneTitle')}
            subtitle={t('vn.noneSub', { km: radiusKm })}
          />
        ) : (
          others.map((v) => <VetCard key={v.id} vet={v} onOpen={() => openProfile(v)} onBook={() => book(v)} />)
        )}

        {/* Ngaren match: the farmer can leave the choice to us. */}
        <View style={[{ backgroundColor: VET_BRAND.ink, borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.sm, gap: spacing.sm }, shadow[1]]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Icon name="lightning-bolt" size={20} color="#86EFAC" />
            <AppText variant="bodyLarge" color="#fff" style={{ fontWeight: '800', flex: 1 }}>
              {t('vn.matchTitle')}
            </AppText>
          </View>
          <AppText variant="caption" color="rgba(255,255,255,0.85)">
            {t('vn.matchSub')}
          </AppText>
          <Button label={t('findVet.requestCallout')} icon="phone-outgoing" onPress={() => router.push('/find-vet/request')} />
        </View>

        {/* Refer a vet to Ngaren for enlistment (spec 7). */}
        <Pressable onPress={() => router.push('/refer-vet' as never)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: spacing.md }}>
          <Icon name="account-arrow-right-outline" size={16} color={colors.primary} />
          <AppText variant="body" color={colors.primary} style={{ fontWeight: '700' }}>
            {t('findVet.refer')}
          </AppText>
        </Pressable>
      </Screen>
    </View>
  );
}
