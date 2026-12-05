import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, radius, shadow, spacing } from '@/theme';
import { findVet } from '@/data/vetDirectory';
import { submitCalloutRequest } from '@/data/api';
import { getHerd } from '@/data/herd';
import { getFarmerPortfolio } from '@/data/portfolio';
import { getDrafts } from '@/data/localRegistrationDrafts';
import { assignRecordsToVet } from '@/data/recordAssignments';
import { deleteBookingDraft, getBookingDraft, saveBookingDraft } from '@/data/bookingDrafts';
import { NGAREN_SERVICES, serviceCode, serviceCodes } from '@/lib/serviceCodes';
import { BOOKING_SLOTS } from '@/data/scheduleSlots';
import { notify } from '@/lib/toast';
import { formatDate } from '@/lib/date';
import { uuidToId } from '@/lib/ids';
import { sendLocalNotification } from '@/services/push';
import { useAuth } from '@/services/auth';
import { useResource } from '@/data/hooks';
import { AppointmentMode, Animal, CalloutUrgency } from '@/data/types';
import { useT } from '@/i18n';
import { AppText, Button, DatePickerField, GradientHeader, Icon, PhotoField, PickerField, Screen, TextField } from '@/ui';

const URGENCY = ['Routine', 'Emergency'] as const;
const MODES: { key: AppointmentMode; icon: 'map-marker-check-outline' | 'video-outline' | 'account-switch-outline' }[] = [
  { key: 'onsite', icon: 'map-marker-check-outline' },
  { key: 'video', icon: 'video-outline' },
  { key: 'hybrid', icon: 'account-switch-outline' },
];

// Specific booking time slots (Sep 12 2026): the appointment takes a slot, not
// the whole day, and access is driven by the calendar slot (no preset buffers).
const TIME_SLOTS = BOOKING_SLOTS;

export default function RequestCallout() {
  const router = useRouter();
  const t = useT();
  const { vetId, date, emergency, purpose: purposeParam, aan: aanParam } = useLocalSearchParams<{ vetId?: string; date?: string; emergency?: string; purpose?: string; aan?: string }>();
  const { data: vet } = useResource(() => (vetId ? findVet(Number(vetId)) : Promise.resolve(undefined)), undefined);
  const isEmergency = emergency === '1';
  const { isAdmin, user } = useAuth();
  const { data: animals } = useResource(getHerd, []);
  const { data: drafts } = useResource(getDrafts, []);
  // Admins can book on a farmer's behalf (Sep 3 2026 standup).
  const { data: farmers } = useResource(getFarmerPortfolio, []);

  const [onBehalfFarmerId, setOnBehalfFarmerId] = useState('');
  const [animal, setAnimal] = useState<Animal | null>(null);
  // Mandatory purpose of the visit (Oct 2026 spec); pre-filled when the farmer
  // arrives from registration / device linkage.
  // Multiple services can be requested in one visit (Oct 2026).
  const [purposes, setPurposes] = useState<string[]>(
    purposeParam === 'Registration' || purposeParam === 'Linkage' ? [purposeParam] : [],
  );
  const togglePurpose = (v: string) => setPurposes((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  // Video / hybrid visits get an auto-generated meeting link.
  const [meetingLink, setMeetingLink] = useState('');
  const [urgency, setUrgency] = useState<(typeof URGENCY)[number]>(emergency === '1' ? 'Emergency' : 'Routine');
  const [mode, setMode] = useState<AppointmentMode>('onsite');
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  // Multi-animal booking permission (Sep 12 2026): grant access to all animals,
  // or pick specific ones. Clinical work is still recorded per-animal later.
  const [allAnimals, setAllAnimals] = useState(false);
  const [permittedIds, setPermittedIds] = useState<number[]>([]);
  // Chosen time slot within the selected day (Sep 12 2026).
  const [slot, setSlot] = useState('');
  // Onboarding simplification (Sep 7 2026): a farmer may book without first
  // registering the animal — the vet registers it during the service visit.
  const [noAnimalYet, setNoAnimalYet] = useState(false);
  const [tcsAccepted, setTcsAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Records handed to the vet (App Review 2026-11-05): incomplete registrations
  // to finish and existing records to maintain. Arriving from "Assign Ngaren"
  // pre-ticks the AAN(s).
  // The AAN(s) the farmer came from are fixed for this visit (Tester feedback
  // 2026-11-08); other records can be added on top.
  const lockedAans = useMemo(() => (aanParam ? aanParam.split(',').map((a) => a.trim()).filter(Boolean) : []), [aanParam]);
  const [recordAans, setRecordAans] = useState<string[]>(lockedAans);
  const [showMore, setShowMore] = useState(false);
  const toggleRecord = (aan: string) => {
    if (lockedAans.includes(aan)) return;
    setRecordAans((prev) => (prev.includes(aan) ? prev.filter((x) => x !== aan) : [...prev, aan]));
  };
  // Asking Ngaren to handle a record: a Ngaren Service Agent is assigned.
  const ngarenMode = !vetId && (lockedAans.length > 0 || purposeParam === 'Registration');

  // Preferred date for the visit. Pre-filled when the farmer arrived from a
  // vet's availability calendar; otherwise the farmer picks one here, exactly
  // like the Calendar "Schedule activity" flow (date + time are always captured).
  const fromVetCalendar = !!date && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const [prefDate, setPrefDate] = useState(fromVetCalendar ? (date as string) : '');
  const scheduledFor = prefDate && /^\d{4}-\d{2}-\d{2}$/.test(prefDate) ? prefDate : undefined;

  // Location is auto-derived from the selected animal's registered location — no
  // manual selection needed (Aug 29 2026 standup).
  const recordsMode = purposes.includes('Registration') || lockedAans.length > 0;
  // Drafts not yet handed over, and the farmer's own animals, by AAN.
  const openDrafts = useMemo(() => drafts.filter((d) => !d.assignedToVet || recordAans.includes(d.aan)), [drafts, recordAans]);
  const recordAnimals = useMemo(
    () => animals.filter((a) => !!a.ngarenCode && a.approvalStatus !== 'pending' && !drafts.some((d) => d.aan === a.ngarenCode)),
    [animals, drafts],
  );
  const chosenRecords = recordsMode && !noAnimalYet ? [...new Set([...lockedAans, ...recordAans])] : [];
  const recordLabel = (aan: string) => {
    const d = drafts.find((x) => x.aan === aan);
    const a = animals.find((x) => x.ngarenCode === aan);
    // A record with no name is stored under its AAN; don't show it twice.
    const name = d?.name || (a?.name !== aan ? a?.name : undefined);
    return name ? `${aan} · ${name}` : aan;
  };

  const firstRecordAnimal = chosenRecords.length ? animals.find((a) => a.ngarenCode === chosenRecords[0]) : undefined;
  const locationName = animal?.locationName ?? firstRecordAnimal?.locationName ?? drafts.find((d) => d.aan === chosenRecords[0])?.locationName ?? '';
  const animalLabel = noAnimalYet
    ? 'New animal — vet to register'
    : chosenRecords.length
      ? chosenRecords.length === 1 ? recordLabel(chosenRecords[0]) : `${chosenRecords.length} records`
      : animal ? animal.name ?? animal.tag : '';

  const farmerOptions = useMemo(
    () => farmers.map((f) => ({ label: f.farmerName, value: f.id })),
    [farmers],
  );
  const onBehalfFarmerName = farmers.find((f) => f.id === onBehalfFarmerId)?.farmerName;

  // Animals to choose from — for an admin booking on a farmer's behalf, scope to
  // that farmer's animals once one is chosen.
  const bookableAnimals = useMemo(
    () => (isAdmin && onBehalfFarmerId ? animals.filter((a) => a.farmerId === onBehalfFarmerId) : animals),
    [isAdmin, onBehalfFarmerId, animals],
  );

  // Artificial insemination (Oct 20 2026 spec) applies to FEMALE animals only —
  // the selectable AANs are restricted to females when AI is requested.
  const isFemaleAnimal = (a: Animal) =>
    (a as { sex?: string }).sex === 'female' || (a.description ?? '').toLowerCase().includes('female');
  const aiSelected = purposes.includes('Artificial Insemination');
  const selectableAnimals = useMemo(
    () => (aiSelected ? bookableAnimals.filter(isFemaleAnimal) : bookableAnimals),
    [aiSelected, bookableAnimals],
  );

  // Animal selection dialog options (account number + name), per the Sep 3
  // standup ("add selection dialogs" for animal selection).
  const animalOptions = useMemo(
    () =>
      selectableAnimals.map((a) => ({
        label: `${a.accountNumber ?? a.tag}${a.name ? ` · ${a.name}` : ''}`,
        value: String(a.id),
      })),
    [selectableAnimals],
  );
  const selectAnimal = (v: string) => {
    const a = bookableAnimals.find((x) => String(x.id) === v) ?? null;
    setAnimal(a);
    // The visit's primary animal is permitted by default.
    if (a && !permittedIds.includes(a.id)) setPermittedIds((prev) => [...prev, a.id]);
  };

  // If AI is turned on while a non-female animal is selected, clear it so the
  // farmer re-picks a female AAN.
  useEffect(() => {
    if (aiSelected && animal && !isFemaleAnimal(animal)) setAnimal(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiSelected]);
  const pickFarmer = (v: string) => {
    setOnBehalfFarmerId(v);
    setAnimal(null); // re-scope the animal list to the chosen farmer
    setPermittedIds([]);
  };
  const togglePermitted = (id: number) =>
    setPermittedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const pickUrgency = (u: (typeof URGENCY)[number]) => setUrgency(u);

  // Labels of animals the vet will be permitted to access.
  const permittedLabels = allAnimals
    ? bookableAnimals.map((a) => a.name ?? a.tag)
    : bookableAnimals.filter((a) => permittedIds.includes(a.id)).map((a) => a.name ?? a.tag);

  // Generate a meeting link once the visit is Video or Hybrid (spec 6); clear it
  // for on-site visits.
  useEffect(() => {
    if (mode === 'video' || mode === 'hybrid') {
      setMeetingLink((prev) => prev || `https://meet.jit.si/ngaren-${Math.random().toString(36).slice(2, 10)}`);
    } else {
      setMeetingLink('');
    }
  }, [mode]);

  const permissionOk = noAnimalYet || chosenRecords.length > 0 || allAnimals || permittedIds.length > 0;
  const slotOk = !scheduledFor || !!slot;
  // Purpose options (Oct 2026 spec). Stock taking is only offered for animals
  // identified Physical/Visual or Bluetooth (not satellite-tracked).
  const stockTakeAllowed = !animal || animal.identificationType !== 'satellite';
  const purposeOptions = useMemo(
    () =>
      [
        { label: t('fv.purpose.registration'), value: 'Registration' },
        ...(ngarenMode ? [{ label: t('fv.purpose.health'), value: 'Treatment' }, { label: t('fv.purpose.stocktaking'), value: 'Stocktaking' }] : []),
        { label: t('fv.purpose.linkage'), value: 'Linkage' },
        ...(stockTakeAllowed ? [{ label: t('fv.purpose.stocktaking'), value: 'Stocktaking' }] : []),
        { label: t('fv.purpose.health'), value: 'Treatment' },
        { label: t('fv.purpose.advice'), value: 'Consultation' },
        { label: t('fv.purpose.tagging'), value: 'Tagging' },
        { label: t('fv.purpose.ai'), value: 'Artificial Insemination' },
      ].filter((o, i, all) => (ngarenMode ? NGAREN_SERVICES.includes(o.value) : true) && all.findIndex((x) => x.value === o.value) === i),
    [t, stockTakeAllowed, ngarenMode],
  );
  const canSubmit = (!!animal || noAnimalYet || chosenRecords.length > 0) && purposes.length > 0 && tcsAccepted && permissionOk && slotOk;

  // Pick up where the farmer left off, then keep saving as they go.
  const [restored, setRestored] = useState(lockedAans.length === 0);
  useEffect(() => {
    if (!lockedAans.length) return;
    getBookingDraft(lockedAans[0]).then((d) => {
      if (d) {
        setPurposes(d.purposes);
        setPrefDate(d.prefDate);
        setSlot(d.slot);
        setMode(d.mode);
        setUrgency(d.urgency);
        setNotes(d.notes);
        setRecordAans([...new Set([...lockedAans, ...d.recordAans])]);
        if (d.recordAans.some((a) => !lockedAans.includes(a))) setShowMore(true);
      }
      setRestored(true);
    });
  }, [lockedAans]);
  useEffect(() => {
    if (!restored || !lockedAans.length) return;
    void saveBookingDraft({ aan: lockedAans[0], purposes, prefDate, slot, mode, urgency, notes, recordAans });
  }, [restored, lockedAans, purposes, prefDate, slot, mode, urgency, notes, recordAans]);

  const onSubmit = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    try {
      const onBehalfNote = onBehalfFarmerName ? `[On behalf of ${onBehalfFarmerName}] ` : '';
      const scopeNote = noAnimalYet
        ? '[New animal — vet to register on-site] '
        : chosenRecords.length
          ? `[Records: ${chosenRecords.join(', ')}] `
          : allAnimals
          ? '[Access: all animals] '
          : `[Access: ${permittedLabels.length || 1} animal${permittedLabels.length === 1 ? '' : 's'}] `;
      const slotNote = scheduledFor && slot ? `[Slot: ${formatDate(scheduledFor)} ${slot}] ` : '';
      const purposeLabels = purposes.map((p) => purposeOptions.find((o) => o.value === p)?.label ?? p);
      const purposeNote = purposes.length ? `[Purpose: ${purposeLabels.join(', ')}] ` : '';
      const linkNote = meetingLink ? `[Meeting link: ${meetingLink}] ` : '';
      const farmerName = onBehalfFarmerName ?? user?.fullName ?? user?.email ?? 'Farmer';
      const bookingId = await submitCalloutRequest({
        vetId: vet?.id,
        vetName: vet?.name,
        vetUserId: vet?.userId,
        farmerName,
        animal: animalLabel,
        animalTag: animal?.ngarenCode ?? animal?.tag ?? chosenRecords[0],
        animalSex: animal?.sex,
        animalBreed: animal?.breed.name,
        locationName: locationName || 'Farm',
        urgency: urgency as CalloutUrgency,
        notes: `${purposeNote}${linkNote}${onBehalfNote}${scopeNote}${slotNote}${notes}`.trim() || undefined,
        mode,
        service: purposes.join(', ') || undefined,
        serviceCodes: purposes.length ? serviceCodes(purposes) : undefined,
        photo: photo || undefined,
        scheduledFor,
        scheduledSlot: slot || undefined,
        accessScope: noAnimalYet ? undefined : chosenRecords.length ? 'selected' : allAnimals ? 'all-animals' : 'selected',
        accessAnimals: noAnimalYet ? undefined : chosenRecords.length ? chosenRecords.map(recordLabel) : !allAnimals ? permittedLabels : undefined,
        records: chosenRecords.length ? chosenRecords : undefined,
      });
      // Hand the records over so the vet can open them; the booking is saved
      // either way, and the farmer is told about any that didn't go.
      if (chosenRecords.length && user) {
        const { failed } = await assignRecordsToVet({
          drafts: drafts.filter((d) => chosenRecords.includes(d.aan)),
          animals: animals.filter((a) => !!a.ngarenCode && chosenRecords.includes(a.ngarenCode) && !drafts.some((d) => d.aan === a.ngarenCode)),
          farmer: { id: user.id, name: farmerName },
          booking: {
            id: bookingId,
            service: purposes.map((p) => purposeOptions.find((o) => o.value === p)?.label ?? p).join(', '),
            mode,
            date: scheduledFor,
            slot: slot || undefined,
            meetingLink: meetingLink || undefined,
          },
        });
        if (failed.length) Alert.alert(t('fv.recordsFailTitle'), t('fv.recordsFailBody', { aans: failed.join(', ') }));
      }
      if (lockedAans.length) await deleteBookingDraft(lockedAans[0]);
      notify(chosenRecords.length ? t('fv.recordsSentToast', { count: chosenRecords.length }) : t('fv.sentToast', { label: animalLabel }));
      // A real on-device notification so the farmer has a durable record + proof
      // notifications work (local — no backend push server needed).
      void sendLocalNotification(
        t('fv.notifTitle'),
        `${urgency} request for ${animalLabel}${vet ? ` to ${vet.name}` : ''}. We'll notify you when a vet responds.`,
        { type: 'VET_REQUEST' },
      );
      // From Manage Records, go back there to see the record marked "Submitted to vet".
      if (chosenRecords.length) router.back();
      // Straight into the live tracker, as a ride app does once a request is sent.
      else if (bookingId) router.replace(`/vet-request/${uuidToId(bookingId)}?fresh=1` as never);
      else router.replace('/(tabs)/home');
    } catch {
      // Keep the form: the booking wasn't saved, so the farmer can retry.
      setSubmitting(false);
      Alert.alert(t('fv.sendFailedTitle'), t('fv.sendFailedBody'));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <GradientHeader
        title={isEmergency ? t('findVet.emergency') : ngarenMode ? t('fv.requestService') : t('health.requestVet')}
        subtitle={vet ? vet.name : isEmergency ? t('fv.subEmergency') : ngarenMode ? t('fv.agentAssigned') : t('fv.subMatched')}
        showBack
      />
      <Screen contentStyle={{ paddingTop: spacing.md }}>
        {/* Purpose of the visit — mandatory; one or more services (Oct 2026). */}
        <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.xs }}>
          {t('fv.purposeLabel')} <AppText color={colors.error}>*</AppText>
        </AppText>
        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>
          {t('fv.purposeMulti')}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md }}>
          {purposeOptions.map((o) => {
            const on = purposes.includes(o.value);
            return (
              <Pressable
                key={o.value}
                onPress={() => togglePurpose(o.value)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.mdMinus, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: on ? colors.primary : colors.surface, borderWidth: 1, borderColor: on ? colors.primary : colors.divider }}>
                {on ? <Icon name="check" size={13} color="#fff" /> : null}
                <AppText variant="caption" color={on ? '#fff' : colors.onSurfaceVariant} style={{ fontWeight: '600' }}>
                  {o.label}
                </AppText>
                <AppText variant="caption" color={on ? 'rgba(255,255,255,0.8)' : colors.onSurfaceVariant} style={{ fontSize: 10 }}>
                  {serviceCode(o.value)}
                </AppText>
              </Pressable>
            );
          })}
        </View>
        {isEmergency ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.errorTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.error }}>
            <Icon name="alarm-light-outline" size={20} color={colors.error} />
            <AppText variant="caption" color={colors.error} style={{ flex: 1, fontWeight: '600' }}>
              {t('fv.emergencyBanner')}
            </AppText>
          </View>
        ) : null}
        {vet && (
          <View
            style={[
              { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
              shadow[1],
            ]}>
            <View style={{ width: 48, height: 48, borderRadius: radius.full, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="stethoscope" size={24} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyLarge" style={{ fontWeight: '600' }}>
                {vet.name}
              </AppText>
              <AppText variant="body" color={colors.onSurfaceVariant}>
                {[vet.clinic, vet.distanceKm > 0 ? `${vet.distanceKm} km` : '', `${vet.rating}★`].filter(Boolean).join(' · ')}
              </AppText>
            </View>
          </View>
        )}

        {/* Preferred date — a confirmed banner when carried from a vet's
            availability calendar, otherwise a date picker. Date + time are
            always captured, mirroring the Calendar "Schedule activity" flow. */}
        {fromVetCalendar ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              backgroundColor: colors.primaryTint,
              borderRadius: radius.md,
              padding: spacing.md,
              marginBottom: spacing.md,
            }}>
            <Icon name="calendar-check" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <AppText variant="body" style={{ fontWeight: '700' }} color={colors.primaryDark}>
                {formatDate(prefDate)}
              </AppText>
              <AppText variant="caption" color={colors.primaryDark}>
                {vet ? t('fv.selectedFromVet', { name: vet.name }) : t('fv.selectedFromGeneric')}
              </AppText>
            </View>
          </View>
        ) : (
          <DatePickerField
            label={t('fv.preferredDate')}
            value={prefDate}
            placeholder={t('fv.preferredDatePlaceholder')}
            onSelect={setPrefDate}
          />
        )}

        {/* Specific time slot (Sep 12 2026) — books a slot, not the whole day.
            Always shown; required once a preferred date is set. */}
        <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.xs }}>
          {t('fv.timeSlot')}
          {scheduledFor ? ' *' : ''}
        </AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md }}>
          {TIME_SLOTS.map((s) => {
            const active = slot === s;
            return (
              <Pressable
                key={s}
                onPress={() => setSlot(s)}
                style={{ paddingHorizontal: spacing.mdMinus, paddingVertical: spacing.xs, borderRadius: radius.full, backgroundColor: active ? colors.primary : colors.surface, borderWidth: 1, borderColor: active ? colors.primary : colors.divider }}>
                <AppText variant="caption" color={active ? '#fff' : colors.onSurfaceVariant} style={{ fontWeight: '600' }}>
                  {s}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {/* Admin-only: book on behalf of a farmer. */}
        {isAdmin ? (
          <PickerField
            label={t('fv.onBehalf')}
            value={onBehalfFarmerId}
            placeholder={t('fv.onBehalfPlaceholder')}
            options={farmerOptions}
            onSelect={pickFarmer}
          />
        ) : null}

        {/* Animal — a selection dialog; picking auto-fills the location. Can be
            skipped entirely (Sep 7 2026): the vet registers the animal on-site. */}
        {!noAnimalYet && recordsMode ? (
          <>
            <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.xs }}>
              {t('fv.recordsLabel')} <AppText color={colors.error}>*</AppText>
            </AppText>
            <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>
              {t('fv.recordsIntro')}
            </AppText>
            {lockedAans.map((aan) => (
              <View key={aan} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
                <Icon name="checkbox-marked" size={20} color={colors.primary} />
                <AppText variant="body" color={colors.onSurface} style={{ flex: 1, fontWeight: '700' }}>{recordLabel(aan)}</AppText>
                <Icon name="lock-outline" size={16} color={colors.onSurfaceVariant} />
              </View>
            ))}
            {lockedAans.length > 0 ? (
              <Pressable onPress={() => setShowMore((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm }}>
                <Icon name={showMore ? 'chevron-up' : 'plus-circle-outline'} size={18} color={colors.primary} />
                <AppText variant="body" color={colors.primary} style={{ fontWeight: '600' }}>{t('fv.addOtherAans')}</AppText>
              </Pressable>
            ) : null}
            {lockedAans.length === 0 || showMore ? (
            <>
            {openDrafts.some((d) => !lockedAans.includes(d.aan)) ? (
              <AppText variant="overline" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.xs }}>{t('fv.recordsIncomplete')}</AppText>
            ) : null}
            {openDrafts.filter((d) => !lockedAans.includes(d.aan)).map((d) => {
              const on = recordAans.includes(d.aan);
              return (
                <Pressable key={d.aan} onPress={() => toggleRecord(d.aan)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
                  <Icon name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={on ? colors.primary : colors.onSurfaceVariant} />
                  <AppText variant="body" color={colors.onSurface} style={{ flex: 1 }}>{recordLabel(d.aan)}</AppText>
                  <AppText variant="caption" color={colors.warning}>{t('fv.recordIncompleteTag')}</AppText>
                </Pressable>
              );
            })}
            {recordAnimals.some((a) => !lockedAans.includes(a.ngarenCode as string)) ? (
              <AppText variant="overline" color={colors.onSurfaceVariant} style={{ marginTop: spacing.sm, marginBottom: spacing.xs }}>{t('fv.recordsExisting')}</AppText>
            ) : null}
            {recordAnimals.filter((a) => !lockedAans.includes(a.ngarenCode as string)).map((a) => {
              const aan = a.ngarenCode as string;
              const on = recordAans.includes(aan);
              return (
                <Pressable key={aan} onPress={() => toggleRecord(aan)} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
                  <Icon name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={on ? colors.primary : colors.onSurfaceVariant} />
                  <AppText variant="body" color={colors.onSurface} style={{ flex: 1 }}>{recordLabel(aan)}</AppText>
                </Pressable>
              );
            })}
            </>
            ) : null}
            {openDrafts.length === 0 && recordAnimals.length === 0 && lockedAans.length === 0 ? (
              <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>{t('fv.recordsNone')}</AppText>
            ) : null}
            <View style={{ height: spacing.sm }} />
          </>
        ) : null}
        {!noAnimalYet && !recordsMode ? (
          <>
            <PickerField
              label={t('ad.animalTitle')}
              required
              value={animal ? String(animal.id) : ''}
              placeholder={isAdmin && !onBehalfFarmerId ? t('fv.animalPlaceholderFarmer') : t('fv.animalPlaceholder')}
              options={animalOptions}
              onSelect={selectAnimal}
            />
            {aiSelected ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: -spacing.sm, marginBottom: spacing.sm }}>
                <Icon name="gender-female" size={15} color={colors.primary} />
                <AppText variant="caption" color={colors.primary}>
                  {t('fv.aiFemaleOnly')}
                </AppText>
              </View>
            ) : null}
            {animal ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: -spacing.sm, marginBottom: spacing.sm }}>
                <Icon name="map-marker-outline" size={15} color={colors.onSurfaceVariant} />
                <AppText variant="caption" color={colors.onSurfaceVariant}>
                  {t('fv.locationAuto', { loc: locationName || t('fv.locationUnset') })}
                </AppText>
              </View>
            ) : null}
          </>
        ) : null}
        <Pressable
          onPress={() => setNoAnimalYet((v) => !v)}
          disabled={lockedAans.length > 0}
          style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.md, opacity: lockedAans.length > 0 ? 0.4 : 1 }}>
          <Icon name={noAnimalYet ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={noAnimalYet ? colors.primary : colors.onSurfaceVariant} />
          <AppText variant="body" color={colors.onSurface} style={{ flex: 1 }}>
            {t('fv.noAnimalYetPermit')}
          </AppText>
        </Pressable>

        {/* Appointment mode */}
        <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.sm }}>
          {t('fv.apptType')}
        </AppText>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          {MODES.map((m) => {
            const active = mode === m.key;
            return (
              <Pressable
                key={m.key}
                onPress={() => setMode(m.key)}
                style={{ flex: 1, alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: active ? colors.primary : colors.surface, borderWidth: 1, borderColor: active ? colors.primary : colors.divider }}>
                <Icon name={m.icon} size={20} color={active ? '#fff' : colors.onSurfaceVariant} />
                <AppText variant="caption" color={active ? '#fff' : colors.onSurfaceVariant} style={{ fontWeight: '600' }}>
                  {t(`fv.${m.key}`)}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {purposes.includes('Registration') && mode !== 'onsite' ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs, backgroundColor: colors.warningTint, borderRadius: radius.md, padding: spacing.sm, marginTop: -spacing.sm, marginBottom: spacing.md }}>
            <Icon name="information-outline" size={16} color={colors.warning} />
            <AppText variant="caption" color={colors.onSurface} style={{ flex: 1 }}>{t('fv.onsiteRecommended')}</AppText>
          </View>
        ) : null}

        {/* Auto-generated meeting link for video / hybrid visits (spec 6). */}
        {meetingLink ? (
          <Pressable
            onPress={() => Linking.openURL(meetingLink).catch(() => {})}
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md }}>
            <Icon name="video-outline" size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <AppText variant="caption" color={colors.primaryDark} style={{ fontWeight: '700' }}>{t('fv.meetingLink')}</AppText>
              <AppText variant="caption" color={colors.primary} numberOfLines={1}>{meetingLink}</AppText>
            </View>
            <Icon name="open-in-new" size={16} color={colors.primary} />
          </Pressable>
        ) : null}

        {/* Priority — routine / emergency only */}
        <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.sm }}>
          {t('fv.priority')}
        </AppText>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs }}>
          {URGENCY.map((u) => (
            <Button
              key={u}
              label={t(`urgency.${u.toLowerCase()}`)}
              variant={urgency === u ? 'primary' : 'outline'}
              onPress={() => pickUrgency(u)}
              style={{ flex: 1, paddingHorizontal: spacing.sm }}
            />
          ))}
        </View>
        {/* SLA for the chosen tier. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.md }}>
          <Icon name={urgency === 'Emergency' ? 'alarm-light-outline' : 'clock-outline'} size={15} color={urgency === 'Emergency' ? colors.error : colors.onSurfaceVariant} />
          <AppText variant="caption" color={urgency === 'Emergency' ? colors.error : colors.onSurfaceVariant} style={{ fontWeight: '600' }}>
            {t('fv.slaPrefix', { note: urgency === 'Emergency' ? t('fv.slaEmergency') : t('fv.slaRoutine') })}
          </AppText>
        </View>

        <TextField
          label={t('ad.notes')}
          value={notes}
          onChangeText={setNotes}
          placeholder={t('fv.notesPlaceholder')}
          multiline
        />

        {/* Symptom photo — live capture only (authenticity). */}
        <PhotoField label={t('fv.livePhoto')} value={photo} onChange={setPhoto} liveOnly />

        {/* Multi-animal permission (Sep 12 2026): grant the vet access to all
            animals, or pick specific ones. Clinical work stays per-animal. */}
        {!noAnimalYet && !recordsMode ? (
        <>
        <AppText variant="body" style={{ fontWeight: '600', marginBottom: spacing.xs }}>
          {t('fv.animalsAccess')}
        </AppText>
        <AppText variant="caption" color={colors.onSurfaceVariant} style={{ marginBottom: spacing.sm }}>
          {t('fv.accessIntro')}
        </AppText>
        <Pressable
          onPress={() => setAllAnimals((v) => !v)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: allAnimals ? colors.primary : colors.surface, borderWidth: 1, borderColor: allAnimals ? colors.primary : colors.divider, paddingHorizontal: spacing.md, marginBottom: spacing.sm }}>
          <Icon name="select-group" size={20} color={allAnimals ? '#fff' : colors.onSurfaceVariant} />
          <AppText variant="body" color={allAnimals ? '#fff' : colors.onSurface} style={{ fontWeight: '600', flex: 1 }}>
            {t('fv.allMyAnimals', { count: bookableAnimals.length })}
          </AppText>
          {allAnimals ? <Icon name="check" size={18} color="#fff" /> : null}
        </Pressable>
        {!allAnimals ? (
          <View style={{ marginBottom: spacing.md, gap: spacing.xs }}>
            {bookableAnimals.slice(0, 12).map((a) => {
              const on = permittedIds.includes(a.id);
              return (
                <Pressable
                  key={a.id}
                  onPress={() => togglePermitted(a.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
                  <Icon name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={on ? colors.primary : colors.onSurfaceVariant} />
                  <AppText variant="body" color={colors.onSurface} style={{ flex: 1 }}>
                    {a.accountNumber ?? a.tag}
                    {a.name ? ` · ${a.name}` : ''}
                  </AppText>
                </Pressable>
              );
            })}
            {bookableAnimals.length === 0 ? (
              <AppText variant="caption" color={colors.onSurfaceVariant}>{t('fv.noAnimalsSelect')}</AppText>
            ) : null}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.md }}>
          <Icon name="calendar-clock" size={15} color={colors.onSurfaceVariant} />
          <AppText variant="caption" color={colors.onSurfaceVariant}>
            {t('fv.accessLapses')}
          </AppText>
        </View>
        </>
        ) : noAnimalYet ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, backgroundColor: colors.primaryTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md }}>
            <Icon name="clipboard-account-outline" size={18} color={colors.primary} />
            <AppText variant="caption" color={colors.primaryDark} style={{ flex: 1 }}>
              {t('fv.vetWillRegister')}
            </AppText>
          </View>
        ) : null}

        {/* Consent */}
        <Pressable onPress={() => setTcsAccepted((v) => !v)} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginBottom: spacing.md }}>
          <Icon name={tcsAccepted ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={tcsAccepted ? colors.primary : colors.onSurfaceVariant} />
          <AppText variant="body" color={colors.onSurface} style={{ flex: 1 }}>
            {chosenRecords.length
              ? 'I accept the booking & managed-health terms & conditions, and consent to the vet completing or updating the selected records for my approval.'
              : noAnimalYet
              ? 'I accept the booking & managed-health terms & conditions, and consent to the vet registering my animal and recording its health data during this visit.'
              : `I accept the booking & managed-health terms & conditions, and consent to ${allAnimals ? 'all my animals’' : 'the selected animals’'} records being accessible to the vet for the booked time slot only.`}
          </AppText>
        </Pressable>

        <Button
          label={submitting ? t('fv.submitting') : t('fv.submit')}
          onPress={onSubmit}
          disabled={!canSubmit || submitting}
        />
      </Screen>
    </View>
  );
}
