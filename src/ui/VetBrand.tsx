/**
 * Vet brand building blocks (Dec 2026): one look for a vet everywhere a farmer
 * or the back office meets them — avatar with the Ngaren accreditation ring,
 * the Accredited and Premium badges, and compact trust stats.
 */
import { Image, View } from 'react-native';
import { colors, radius, spacing } from '@/theme';
import { responseLabel } from '@/lib/vetService';
import { useT } from '@/i18n';
import { AppText } from './AppText';
import { Icon, IconName } from './Icon';

/** Ngaren brand accents for the vet network. */
export const VET_BRAND = {
  accredited: '#0F9B48',
  premium: '#B7791F',
  premiumTint: '#FDF3DC',
  ink: '#14301F',
} as const;

export function vetInitials(name: string): string {
  const parts = name.replace(/^Dr\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'V';
}

/** Photo (or initials) with a green ring when Ngaren has verified the vet, and a gold star for Premium. */
export function VetAvatar({ name, photo, size = 56, accredited, premium }: { name: string; photo?: string | null; size?: number; accredited?: boolean; premium?: boolean }) {
  const ring = accredited ? VET_BRAND.accredited : colors.divider;
  const inner = size - 6;
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2.5, borderColor: ring, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}>
        {photo ? (
          <Image source={{ uri: photo }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
        ) : (
          <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant={size >= 72 ? 'headline' : 'bodyLarge'} color={colors.primaryDark} style={{ fontWeight: '800' }}>
              {vetInitials(name)}
            </AppText>
          </View>
        )}
      </View>
      {accredited ? (
        <View style={{ position: 'absolute', right: -2, bottom: -2, width: size * 0.36, height: size * 0.36, borderRadius: size, backgroundColor: premium ? VET_BRAND.premium : VET_BRAND.accredited, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface }}>
          <Icon name={premium ? 'star' : 'check-bold'} size={size * 0.2} color="#fff" />
        </View>
      ) : null}
    </View>
  );
}

function Badge({ icon, label, fg, bg }: { icon: IconName; label: string; fg: string; bg: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: bg, borderRadius: radius.full, paddingHorizontal: 7, paddingVertical: 2 }}>
      <Icon name={icon} size={11} color={fg} />
      <AppText variant="label" color={fg} style={{ fontWeight: '700', letterSpacing: 0.2 }}>
        {label}
      </AppText>
    </View>
  );
}

/** "Ngaren Accredited" and "Premium" badges. Renders nothing for a vet with neither. */
export function VetBadges({ accredited, premium }: { accredited?: boolean; premium?: boolean }) {
  const t = useT();
  if (!accredited && !premium) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
      {accredited ? <Badge icon="shield-check" label={t('vn.accredited')} fg={VET_BRAND.accredited} bg={colors.successTint} /> : null}
      {premium ? <Badge icon="star-four-points" label={t('vn.premium')} fg={VET_BRAND.premium} bg={VET_BRAND.premiumTint} /> : null}
    </View>
  );
}

/** Rating · visits · response time — the line that earns a booking. */
export function VetTrustLine({ rating, reviews, jobs, responseMinutes, distanceKm }: { rating: number; reviews: number; jobs?: number; responseMinutes?: number | null; distanceKm?: number }) {
  const t = useT();
  const response = responseLabel(responseMinutes);
  const parts: { icon: IconName; text: string; tint?: string }[] = [];
  parts.push(reviews > 0 ? { icon: 'star', text: `${rating.toFixed(1)} (${reviews})`, tint: colors.warning } : { icon: 'star-outline', text: t('vn.newOnNgaren') });
  if (distanceKm && distanceKm > 0) parts.push({ icon: 'map-marker-outline', text: `${distanceKm} km` });
  if (response) parts.push({ icon: 'lightning-bolt', text: t('vn.responds', { time: response }), tint: VET_BRAND.accredited });
  else if (jobs) parts.push({ icon: 'check-decagram-outline', text: t('vn.visitsDone', { count: jobs }) });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 }}>
      {parts.map((p) => (
        <View key={p.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Icon name={p.icon} size={13} color={p.tint ?? colors.onSurfaceVariant} />
          <AppText variant="caption" color={colors.onSurface} style={{ fontWeight: '600' }}>
            {p.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** A big number with a label, for the vet profile's stat strip. */
export function VetStat({ value, label, icon }: { value: string; label: string; icon: IconName }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Icon name={icon} size={16} color={VET_BRAND.accredited} />
      <AppText variant="bodyLarge" style={{ fontWeight: '800' }}>
        {value}
      </AppText>
      <AppText variant="caption" color={colors.onSurfaceVariant} style={{ textAlign: 'center' }}>
        {label}
      </AppText>
    </View>
  );
}
