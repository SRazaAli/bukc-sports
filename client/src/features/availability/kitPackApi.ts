import { api } from '../../lib/api.js';

export interface KitItem {
  equipmentTypeId: number;
  name: string;
  lendingUnit: 'SINGLE' | 'PAIR';
  availableUnits: number;
  statusBadge: 'AVAILABLE' | 'LOW_STOCK' | 'CHECKED_OUT';
  imageUrl: string | null;
}

export interface KitPack {
  sportCategoryId: number;
  sportCategoryName: string;
  items: KitItem[];
  kitStatusBadge: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE';
  canRequestAll: boolean;
  /** Kit borrow's own durations, in minutes (1 hr / 1 hr 30 min / 2 hr). Per-item limits don't apply. */
  allowedDurationsMinutes: number[];
  durationRule: string;
}

/** Fallback if an older server doesn't send allowedDurationsMinutes. Mirrors the server rule. */
export const KIT_DURATIONS_MINUTES = [60, 90, 120];

/** "1 hr", "1 hr 30 min", "2 hr" */
export function kitDurationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h} hr ${m} min`;
  if (h) return `${h} hr`;
  return `${m} min`;
}

/** "1 hr, 1 hr 30 min or 2 hr" */
export function kitDurationList(allowed: number[]): string {
  const l = allowed.map(kitDurationLabel);
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} or ${l[l.length - 1]}` : (l[0] ?? '');
}

export const getKitPack = (sportCategoryId: number) =>
  api<{ kitPack: KitPack }>(`/api/availability/kit-pack/${sportCategoryId}`);

export const submitKitBorrowRequest = (input: {
  sportCategoryId: number;
  requestedStartAt: string;
  requestedReturnAt: string;
}) =>
  api<{ message: string; requestGroupId: string; requestIds: string[]; items: string[] }>('/api/borrow/requests/kit', {
    method: 'POST',
    body: input,
  });
