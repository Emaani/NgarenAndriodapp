import {
  Animal,
  AnimalMarker,
  AppNotification,
  BehaviourSeries,
  CalloutRequest,
  DashboardSummary,
  Device,
  Invoice,
  Location,
  Plan,
  TeamMember,
  User,
  UserRole,
  Vet,
} from './types';

export const userRoles: UserRole[] = [
  { key: 1, name: 'Administrator', code: 'admin' },
  { key: 2, name: 'Farmer', code: 'farmer' },
  { key: 3, name: 'Veterinarian', code: 'veterinary' },
  { key: 4, name: 'Viewer', code: 'viewer' },
];

export const teamMembers: TeamMember[] = [
  { userId: 1, firstName: 'Alice', lastName: 'Kagawa', email: 'alice@ngaren.com', role: 'Administrator', roleKey: 1 },
  { userId: 2, firstName: 'Patrick', lastName: 'Etyang', email: 'patrick@ngaren.com', role: 'Farmer', roleKey: 2 },
  { userId: 3, firstName: 'Dr. Sarah', lastName: 'Mwangi', email: 'sarah@ngaren.com', role: 'Veterinarian', roleKey: 3 },
  { userId: 4, firstName: 'Pam', lastName: 'Karanja', email: 'pam@ngaren.com', role: 'Viewer', roleKey: 4 },
];

// NOTE: `summary` is declared AFTER the lists below and derived from them, so
// the dashboard counters (animals / devices / locations) always agree with the
// detail screens they drill into. Never hand-set these counts independently —
// that is exactly what caused "Locations: 12" on the dashboard vs 4 on the map.

export const locations: Location[] = [
  { id: 1, name: 'North Paddock', address: 'Lot 4, Nakasero', sizeHa: 42, animalCount: 12, kind: 'paddock' },
  { id: 2, name: 'Water Point A', address: 'Lot 7, Nakasero', sizeHa: 2, animalCount: 5, kind: 'water' },
  { id: 3, name: 'South Paddock', address: 'Lot 9, Nakasero', sizeHa: 38, animalCount: 18, kind: 'paddock' },
  { id: 4, name: 'Holding Yard', address: 'Lot 1, Nakasero', sizeHa: 1, animalCount: 3, kind: 'yard' },
  { id: 5, name: 'East Paddock', address: 'Lot 12, Nakasero', sizeHa: 35, animalCount: 14, kind: 'paddock' },
  { id: 6, name: 'West Paddock', address: 'Lot 15, Nakasero', sizeHa: 29, animalCount: 9, kind: 'paddock' },
  { id: 7, name: 'Water Point B', address: 'Lot 18, Nakasero', sizeHa: 2, animalCount: 6, kind: 'water' },
  { id: 8, name: 'Calving Shed', address: 'Lot 2, Nakasero', sizeHa: 1, animalCount: 4, kind: 'yard' },
  { id: 9, name: 'Quarantine Yard', address: 'Lot 3, Nakasero', sizeHa: 1, animalCount: 2, kind: 'yard' },
  { id: 10, name: 'River Paddock', address: 'Lot 21, Nakasero', sizeHa: 44, animalCount: 16, kind: 'paddock' },
  { id: 11, name: 'Hilltop Paddock', address: 'Lot 24, Nakasero', sizeHa: 31, animalCount: 11, kind: 'paddock' },
  { id: 12, name: 'Water Point C', address: 'Lot 27, Nakasero', sizeHa: 2, animalCount: 5, kind: 'water' },
];

export const animals: Animal[] = [
  {
    id: 1,
    tag: 'A-042',
    name: 'Bull #A-042',
    breed: { key: 'hereford', name: 'Hereford' },
    locationId: 1,
    locationName: 'North Paddock',
    deviceId: 1,
    deviceSerial: 'CRS-00142',
    dateOfBirth: '2022-03-12',
    status: 'active',
    description: 'Lead bull of the north herd.',
  },
  {
    id: 2,
    tag: 'A-017',
    name: 'Cow #A-017',
    breed: { key: 'ankole', name: 'Ankole' },
    locationId: 2,
    locationName: 'Water Point A',
    deviceId: null as unknown as number,
    deviceSerial: null,
    dateOfBirth: '2021-07-05',
    status: 'active',
  },
  {
    id: 3,
    tag: 'A-061',
    name: 'Heifer #A-061',
    breed: { key: 'boran', name: 'Boran' },
    locationId: 3,
    locationName: 'South Paddock',
    deviceId: 3,
    deviceSerial: 'CRS-00187',
    dateOfBirth: '2023-01-22',
    status: 'active',
  },
  {
    id: 4,
    tag: 'A-008',
    name: 'Cow #A-008',
    breed: { key: 'friesian', name: 'Friesian' },
    locationId: 1,
    locationName: 'North Paddock',
    deviceId: 4,
    deviceSerial: 'CRS-00203',
    dateOfBirth: '2020-11-30',
    status: 'inactive',
  },
];

// Base Ceres-tag family used to synthesise a consistent, richer device list.
const deviceBase = {
  family: 'Gen 2',
  brand: 'Ceres Tag',
  firmware: 'v3.2.1',
  chargeType: 'Solar',
} as const;

export const devices: Device[] = [
  { id: 1, serial: 'CRS-00142', model: 'Pro', ...deviceBase, activatedAt: '2024-01-01', temperatureC: 26, linkedAnimalId: 1, linkedAnimalTag: 'Bull #A-042' },
  { id: 3, serial: 'CRS-00187', model: 'Lite', ...deviceBase, firmware: 'v3.1.0', activatedAt: '2024-03-03', temperatureC: 2, linkedAnimalId: 3, linkedAnimalTag: 'Heifer #A-061' },
  { id: 6, serial: 'CRS-00224', model: 'Pro', ...deviceBase, activatedAt: '2024-05-02', temperatureC: 24, linkedAnimalId: null, linkedAnimalTag: 'Cow #A-017' },
  { id: 7, serial: 'CRS-00231', model: 'Pro', ...deviceBase, activatedAt: '2024-05-14', temperatureC: 27, linkedAnimalId: null, linkedAnimalTag: 'Cow #A-023' },
  { id: 8, serial: 'CRS-00238', model: 'Lite', ...deviceBase, firmware: 'v3.1.0', activatedAt: '2024-06-01', temperatureC: 25, linkedAnimalId: null, linkedAnimalTag: 'Steer #A-031' },
  { id: 9, serial: 'CRS-00245', model: 'Pro', ...deviceBase, activatedAt: '2024-06-19', temperatureC: 23, linkedAnimalId: null, linkedAnimalTag: 'Heifer #A-039' },
  { id: 10, serial: 'CRS-00252', model: 'Pro', ...deviceBase, activatedAt: '2024-07-03', temperatureC: 28, linkedAnimalId: null, linkedAnimalTag: 'Cow #A-044' },
  { id: 11, serial: 'CRS-00259', model: 'Lite', ...deviceBase, firmware: 'v3.1.0', activatedAt: '2024-07-21', temperatureC: 26, linkedAnimalId: null, linkedAnimalTag: 'Bull #A-050' },
  { id: 12, serial: 'CRS-00266', model: 'Pro', ...deviceBase, activatedAt: '2024-08-08', temperatureC: 25, linkedAnimalId: null, linkedAnimalTag: 'Cow #A-056' },
  { id: 13, serial: 'CRS-00273', model: 'Pro', ...deviceBase, activatedAt: '2024-08-27', temperatureC: 24, linkedAnimalId: null, linkedAnimalTag: 'Heifer #A-062' },
  { id: 14, serial: 'CRS-00280', model: 'Lite', ...deviceBase, firmware: 'v3.1.0', activatedAt: '2024-09-10', temperatureC: 27, linkedAnimalId: null, linkedAnimalTag: 'Cow #A-068' },
  { id: 15, serial: 'CRS-00287', model: 'Pro', ...deviceBase, activatedAt: '2024-09-29', temperatureC: 26, linkedAnimalId: null, linkedAnimalTag: 'Steer #A-074' },
  // Unlinked / inactive tags — in stock, not yet allocated to an animal.
  { id: 5, serial: 'CRS-00210', model: 'Pro', ...deviceBase, activatedAt: '2024-04-18', temperatureC: 41, linkedAnimalId: null, linkedAnimalTag: null },
  { id: 16, serial: 'CRS-00294', model: 'Pro', ...deviceBase, activatedAt: '2024-10-05', temperatureC: 22, linkedAnimalId: null, linkedAnimalTag: null },
  { id: 17, serial: 'CRS-00301', model: 'Lite', ...deviceBase, firmware: 'v3.1.0', activatedAt: '2024-10-12', temperatureC: 23, linkedAnimalId: null, linkedAnimalTag: null },
  { id: 18, serial: 'CRS-00308', model: 'Pro', ...deviceBase, activatedAt: '2024-10-20', temperatureC: 24, linkedAnimalId: null, linkedAnimalTag: null },
];

/** True when a device/tag is linked to an animal (an "active" tag). */
export function isTagActive(d: Device): boolean {
  return d.linkedAnimalId !== null || d.linkedAnimalTag !== null;
}

export const users: User[] = [
  { id: 1, fullName: 'Alice Kagawa', email: 'alice@ngaren.com', role: 'Admin' },
  { id: 2, fullName: 'Mark Bauer', email: 'mark@ngaren.com', role: 'Viewer' },
  { id: 3, fullName: 'James Otieno', email: 'james@ngaren.com', role: 'Operator' },
  { id: 4, fullName: 'Pam Karanja', email: 'pam@ngaren.com', role: 'Viewer' },
];

// Dashboard summary — DERIVED from the lists above so every counter matches the
// screen it drills into (animals list, devices list, farm map). Active tags =
// linked devices; inactive/free = unlinked. Connectivity splits the animals by
// whether they carry a device/tag.
const _linkedDevices = devices.filter(isTagActive).length;
const _connectedAnimals = animals.filter((a) => !!a.deviceSerial).length;
export const summary: DashboardSummary = {
  animals: animals.length,
  devices: devices.length,
  locations: locations.length,
  users: users.length,
  allocation: { allocated: _linkedDevices, free: devices.length - _linkedDevices },
  connectivity: { connected: _connectedAnimals, unconnected: animals.length - _connectedAnimals },
};

export const notifications: AppNotification[] = [
  { id: 1, category: 'device', title: 'Device Activity', message: 'CRS-00142 low battery', timestamp: '2 hours ago', unread: true },
  { id: 2, category: 'boundary', title: 'Animal Outside Boundary', message: 'Bull #A-042 left North Paddock', timestamp: '5 hours ago', unread: true },
  { id: 3, category: 'device', title: 'Device Activity', message: 'CRS-00187 signal lost', timestamp: 'Yesterday, 3:42 PM', unread: false },
];

export const markers: AnimalMarker[] = [
  { animalId: 1, tag: 'Bull #A-042', lat: 0.3476, lng: 32.5825, accuracy: 'Good', lastSeenMins: 5, status: 'active', provider: 'Ceres Tag' },
  { animalId: 3, tag: 'Heifer #A-061', lat: 0.3461, lng: 32.5841, accuracy: 'Fair', lastSeenMins: 12, status: 'active', provider: 'Ceres Tag' },
  // Deliberately outside every paddock: a stray with a failing tag, so the
  // geofence-breach path is visible in Demo Mode.
  { animalId: 4, tag: 'Cow #A-008', lat: 0.3512, lng: 32.5792, accuracy: 'Poor', lastSeenMins: 47, status: 'inactive', provider: 'Digitanimal' },
];

/** Geofence boundaries (lat/lng rings) drawn on the live track map. */
export interface Geofence {
  id: number;
  name: string;
  ring: { lat: number; lng: number }[];
  /** The `geofences` row this came from; absent for the demo boundaries. */
  uuid?: string;
  /** keep_in (the default): animals belong inside. keep_out: they must stay out. */
  mode?: 'keep_in' | 'keep_out';
  color?: string;
  /** When set, only these animals are held to this boundary (AAN, tag or row id). */
  assignedAnimalIds?: string[];
}

export const geofences: Geofence[] = [
  {
    id: 1,
    name: 'North Paddock',
    ring: [
      { lat: 0.3495, lng: 32.5805 },
      { lat: 0.3495, lng: 32.5835 },
      { lat: 0.3468, lng: 32.5838 },
      { lat: 0.3466, lng: 32.5808 },
    ],
  },
  {
    id: 3,
    name: 'South Paddock',
    ring: [
      { lat: 0.3466, lng: 32.5828 },
      { lat: 0.3466, lng: 32.5852 },
      { lat: 0.3452, lng: 32.5852 },
      { lat: 0.3452, lng: 32.5828 },
    ],
  },
];

const series = (label: string, unit: string, base: number, spread: number): BehaviourSeries => {
  const actual = Array.from({ length: 14 }, (_, i) =>
    Math.round(base + Math.sin(i / 2) * spread + (i % 3) * (spread / 4)),
  );
  const pfi = actual.map((v) => Math.round(v * 0.92));
  return { label, unit, actual, pfi };
};

export const behaviourSeries: BehaviourSeries[] = [
  series('Grazing Minutes', 'min', 380, 60),
  series('Resting Minutes', 'min', 540, 80),
  series('Walking Minutes', 'min', 120, 40),
  series('Drinking Minutes', 'min', 35, 12),
  series('Methane Production', 'g/day', 210, 30),
  series('Dry Matter Intake', 'kg/day', 12, 3),
];

export const breeds = ['Hereford', 'Ankole', 'Boran', 'Friesian', 'Sahiwal'];

// Booked days are computed relative to today so the vet's calendar always shows
// current bookings (offset in days from today).
const bookingDay = (offset: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

export const calloutRequests: CalloutRequest[] = [
  { id: 1, farmerName: 'Patrick Etyang', animal: 'Bull #A-042', locationName: 'North Paddock', distanceKm: 2.4, urgency: 'Emergency', notes: 'Visible limp on the front left leg, not grazing.', requestedAt: '10 min ago', status: 'pending', scheduledFor: bookingDay(0), scheduledSlot: '08:00–10:00', mode: 'onsite', service: 'Treatment' },
  { id: 2, farmerName: 'Grace Wanjiru', animal: 'Cow #A-017', locationName: 'Water Point A', distanceKm: 5.1, urgency: 'Routine', notes: 'Reduced milk yield over the last 3 days.', requestedAt: '40 min ago', status: 'pending', scheduledFor: bookingDay(0), scheduledSlot: '10:00–12:00', mode: 'video', service: 'Consultation' },
  { id: 3, farmerName: 'Daniel Mwangi', animal: 'Heifer #A-061', locationName: 'South Paddock', distanceKm: 8.3, urgency: 'Routine', notes: 'Routine pregnancy check.', requestedAt: '2 hours ago', status: 'accepted', scheduledFor: bookingDay(0), scheduledSlot: '14:00–16:00', mode: 'hybrid', service: 'Stocktaking' },
  { id: 4, farmerName: 'Esther Achieng', animal: 'Cow #A-008', locationName: 'Holding Yard', distanceKm: 11.6, urgency: 'Routine', notes: 'Annual vaccination due.', requestedAt: 'Yesterday', status: 'pending', scheduledFor: bookingDay(2), scheduledSlot: '08:00–10:00', mode: 'onsite', service: 'Vaccination' },
];

export const plans: Plan[] = [
  { id: 'basic', name: 'Basic', priceLabel: 'UGX 0', cadence: '/month', devicesIncluded: 1, features: ['1 device', 'Boundary alerts', 'Email notifications'] },
  { id: 'pro', name: 'Pro', priceLabel: 'UGX 45,000', cadence: '/month', devicesIncluded: 25, features: ['Up to 25 devices', 'Device + boundary alerts', 'Email & SMS', 'Vet call-outs'] },
  { id: 'enterprise', name: 'Enterprise', priceLabel: 'Custom', cadence: '', devicesIncluded: 100, features: ['Unlimited devices', 'Priority support', 'API access', 'Dedicated manager'] },
];

export const currentPlanId = 'pro';

export const invoices: Invoice[] = [
  { id: 1, date: '01 Jun 2026', amount: 'UGX 45,000', status: 'Paid' },
  { id: 2, date: '01 May 2026', amount: 'UGX 45,000', status: 'Paid' },
  { id: 3, date: '01 Apr 2026', amount: 'UGX 45,000', status: 'Paid' },
];

export const vets: Vet[] = [
  { id: 1, name: 'Dr. Sarah Namukasa', clinic: 'Nakasero Animal Clinic', specialty: 'Large animal / Cattle', distanceKm: 2.4, rating: 4.9, reviews: 128, available: true, credentials: 'Veterinary Surgeon (BVM)', videoVisits: true, selfPay: true, institution: 'Makerere University', tagline: 'Same-day call-outs · Highly recommended · Excellent wait time', sponsored: true, yearsExperience: 9, accredited: true, premium: true, jobsCompleted: 128, responseMinutes: 14, services: ['Treatment', 'Vaccination', 'Consultation', 'Stocktaking'], workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], hours: '07:00–18:00' },
  { id: 2, name: 'Dr. John Kato', clinic: 'Kampala Livestock Vets', specialty: 'General practice', distanceKm: 4.2, rating: 4.7, reviews: 86, available: true, credentials: 'Veterinary Officer (BVM)', videoVisits: true, selfPay: true, institution: 'Makerere University', tagline: 'General farm health · Friendly · Flexible hours', yearsExperience: 6, accredited: true, jobsCompleted: 86, responseMinutes: 22, services: ['Treatment', 'Vaccination', 'Consultation'], workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], hours: '08:00–17:00' },
  { id: 3, name: 'Dr. Aisha Nakato', clinic: 'Highlands Livestock Care', specialty: 'Reproduction', distanceKm: 3.6, rating: 4.8, reviews: 64, available: true, credentials: 'Veterinary Surgeon (MSc Repro)', videoVisits: true, selfPay: true, institution: 'Makerere University', tagline: 'Breeding & fertility specialist · Gentle handling', yearsExperience: 11, accredited: true, premium: true, jobsCompleted: 64, responseMinutes: 31, services: ['Reproduction', 'Consultation', 'Treatment'], workingDays: ['Mon', 'Wed', 'Fri', 'Sat'], hours: '08:00–16:00' },
  { id: 4, name: 'Dr. Peter Okello', clinic: 'Savannah Mobile Vets', specialty: 'Emergency / Field calls', distanceKm: 6.8, rating: 4.6, reviews: 152, available: true, credentials: 'Veterinary Surgeon (BVM)', videoVisits: false, selfPay: true, institution: 'Gulu University', tagline: 'Emergency field calls · Fast response', yearsExperience: 14, accredited: true, jobsCompleted: 152, responseMinutes: 9, services: ['Treatment', 'Vaccination', 'Stocktaking'], workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], hours: '24 h emergency' },
];
