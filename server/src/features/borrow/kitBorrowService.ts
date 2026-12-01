/**
 * Kit borrow — its own rules, separate from individual-item borrowing.
 *
 *  - A kit window is exactly 1 hr, 1 hr 30 min or 2 hr (KIT_DURATIONS_MINUTES).
 *    Nothing in between, nothing longer.
 *  - Each item's own max_borrow_duration_minutes is NOT checked: a shuttle set
 *    to 1 hr still goes out in a 2 hr kit. Only the kit window counts.
 *  - One borrow_request row per equipment type, all sharing one
 *    request_group_id and kit_sport_category_id, inserted atomically. The
 *    coordinator sees ONE request: "Kit borrow — <sport>".
 *  - Same window rules as every borrow: same day, not in the past, weekdays only.
 *  - Every item in the pack must have stock (unchanged).
 *  - Approval, lending (university-card check) and return reuse the group
 *    logic in service.ts / deskService.ts.
 *
 * Individual-item requests (service.submitRequest) are unchanged.
 */
import { randomUUID } from 'crypto';
import { db, isPgError } from '../../db/index.js';
import { badRequest, conflict, notFound } from '../../middleware/errors.js';
import { isWeekendKarachi } from './returnOutcome.js';
import { notifyStaffPublic } from './service.js';

/** The only kit borrow durations allowed, in minutes. Mirrors ck_br_kit_duration (migration 034). */
export const KIT_DURATIONS_MINUTES = [60, 90, 120] as const;

/** "1 hr", "1 hr 30 min", "2 hr" */
export function kitDurationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h} hr ${m} min`;
  if (h) return `${h} hr`;
  return `${m} min`;
}

export const KIT_DURATION_RULE = `A kit can be borrowed for ${KIT_DURATIONS_MINUTES.map(kitDurationLabel).join(', ').replace(/, ([^,]*)$/, ' or $1')} only.`;

const karachiDay = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

export interface KitBorrowInput {
  sportCategoryId: number;
  requestedStartAt: Date;
  requestedReturnAt: Date;
  studentUserId: string;
}

export interface KitBorrowResult {
  requestGroupId: string;
  requestIds: string[];
  typeNames: string[];
  sportName: string;
}

/** Throws a KIT_DURATION error unless the window is exactly 60, 90 or 120 minutes. */
export function assertKitDuration(start: Date, end: Date) {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw badRequest('Pick a valid start and return time.', 'INVALID_TIME');
  }
  if (end <= start) throw badRequest('Return time must be after start time.', 'INVALID_TIME');
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (!(KIT_DURATIONS_MINUTES as readonly number[]).includes(minutes)) {
    throw badRequest(`${KIT_DURATION_RULE} You picked ${kitDurationLabel(minutes)}.`, 'KIT_DURATION');
  }
}

export async function submitKitBorrowRequest(input: KitBorrowInput): Promise<KitBorrowResult> {
  const { sportCategoryId, requestedStartAt, requestedReturnAt, studentUserId } = input;

  // Kit duration rule first, so the student gets the most specific message.
  assertKitDuration(requestedStartAt, requestedReturnAt);

  // Same-day (Pakistan time — matches ck_br_sameday), not in the past, weekdays only.
  if (karachiDay(requestedStartAt) !== karachiDay(requestedReturnAt)) {
    throw badRequest('Kit borrow window must start and end on the same day.', 'NOT_SAME_DAY');
  }
  if (requestedStartAt.getTime() <= Date.now()) {
    throw badRequest('That time has already passed. Pick a start time later today or on another day.', 'WINDOW_IN_PAST');
  }
  if (isWeekendKarachi(requestedStartAt)) {
    throw badRequest('Equipment is not lent on Saturdays or Sundays. Pick a weekday (Mon–Fri).', 'WEEKEND');
  }

  const sport = await db.selectFrom('sport_category').select('name')
    .where('sport_category_id', '=', sportCategoryId).executeTakeFirst();
  if (!sport) throw notFound('Sport not found.');

  // Every equipment type in the sport's kit pack (same source as kitPackService).
  const rows = await db
    .selectFrom('v_article_availability as av')
    .innerJoin('equipment_type as et', 'et.equipment_type_id', 'av.equipment_type_id')
    .select(['av.equipment_type_id', 'et.name', 'av.available_units'])
    .where('av.sport_category_id', '=', sportCategoryId)
    .orderBy('et.name')
    .execute();

  if (rows.length === 0) throw notFound('No equipment types found for this sport.');

  const unavailable = rows.filter((r) => Number(r.available_units) === 0).map((r) => r.name);
  if (unavailable.length > 0) {
    throw conflict(`Cannot request the full kit — these items have no available units: ${unavailable.join(', ')}.`, 'NO_STOCK');
  }

  // All rows share one request_group_id + kit_sport_category_id → one request for the coordinator.
  const groupId = randomUUID();
  const requestIds: string[] = [];
  const typeNames: string[] = [];

  try {
    await db.transaction().execute(async (trx) => {
      for (const row of rows) {
        const inserted = await trx
          .insertInto('borrow_request')
          .values({
            request_group_id: groupId,
            kit_sport_category_id: sportCategoryId,
            requested_by: studentUserId,
            equipment_type_id: row.equipment_type_id,
            requested_start_at: requestedStartAt,
            requested_return_at: requestedReturnAt,
          })
          .returning('borrow_request_id')
          .executeTakeFirstOrThrow();
        requestIds.push(inserted.borrow_request_id);
        typeNames.push(row.name);
      }
    });
  } catch (e) {
    if (isPgError(e) && e.code === '23505' && e.constraint === 'uq_one_open_borrow_request') {
      throw conflict('You already have a pending request. Wait for it to be reviewed before submitting another.', 'DUPLICATE');
    }
    if (isPgError(e) && e.code === '23514' && e.constraint === 'ck_br_kit_duration') {
      throw badRequest(KIT_DURATION_RULE, 'KIT_DURATION');
    }
    throw e;
  }

  // One notification for the whole kit.
  await notifyStaffPublic('QUEUE_NEW_ITEM', `New kit borrow request — ${sport.name}`,
    `A student requested the full ${sport.name} kit (${kitDurationLabel(Math.round((requestedReturnAt.getTime() - requestedStartAt.getTime()) / 60_000))}).`,
    { borrowRequestId: requestIds[0], subjectUserId: studentUserId });

  return { requestGroupId: groupId, requestIds, typeNames, sportName: sport.name };
}
