/**
 * Borrow & return routes (Feature 3). Students submit/view their own requests;
 * Coordinators (and Super Admin) review, lend, and process returns. Role
 * checks mirror the DB triggers (fn_borrow_role_guard, fn_borrow_decider_guard,
 * fn_lent_by_guard) — defense in depth.
 */
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../middleware/async.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { badRequest, forbidden } from '../../middleware/errors.js';
import * as svc from './service.js';
import { submitKitBorrowRequest } from './kitBorrowService.js';
import * as v from './validators.js';

export const borrowRouter = Router();

// Reads: either staff role. Decide/lend/return: BORROW-07 makes this
// Coordinator-only (the DB triggers fn_borrow_decider_guard/fn_lent_by_guard
// already enforce this — the router mirrors it so a request never reaches a
// query it isn't allowed to make).
const staffRead = [requireAuth, requireRole('SUPER_ADMIN', 'COORDINATOR')] as const;
const coordinatorOnly = [requireAuth, requireRole('COORDINATOR')] as const;
const student = [requireAuth, requireRole('STUDENT')] as const;

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}
function reqId(req: { params: Record<string, string | undefined> }): string {
  const id = req.params.id;
  if (!id) throw badRequest('Missing id');
  return id;
}

// ── student ──
borrowRouter.post('/requests', ...student, asyncHandler(async (req, res) => {
  const input = parse(v.submitRequestSchema, req.body);
  const created = await svc.submitRequest(req.user!.userId, input);
  res.status(201).json({ request: { borrowRequestId: created.borrow_request_id, requestGroupId: created.request_group_id } });
}));

borrowRouter.get('/requests/mine', ...student, asyncHandler(async (req, res) => {
  res.json({ requests: await svc.listMyRequests(req.user!.userId) });
}));

// Kit borrow — its own rules (1 hr / 1 hr 30 min / 2 hr only, per-item limits
// ignored), one request per equipment type sharing one request group.
// Must be registered BEFORE the parameterised /requests/:id routes so Express
// does not match "kit" as a borrow request ID.
const kitRequestSchema = z.object({
  sportCategoryId: z.coerce.number().int().positive(),
  requestedStartAt: z.string().datetime(),
  requestedReturnAt: z.string().datetime(),
});
borrowRouter.post('/requests/kit', ...student, asyncHandler(async (req, res) => {
  const input = parse(kitRequestSchema, req.body);
  const result = await submitKitBorrowRequest({
    sportCategoryId: input.sportCategoryId,
    requestedStartAt: new Date(input.requestedStartAt),
    requestedReturnAt: new Date(input.requestedReturnAt),
    studentUserId: req.user!.userId,
  });
  res.status(201).json({
    message: `Kit borrow requested for ${result.sportName}. A coordinator will review it.`,
    requestGroupId: result.requestGroupId,
    requestIds: result.requestIds,
    items: result.typeNames,
  });
}));

// ── coordinator ──
borrowRouter.get('/queue', ...staffRead, asyncHandler(async (_req, res) => {
  await svc.checkOverdueBorrows();
  await svc.checkExpiredRequests();
  res.json({ queue: await svc.listQueue() });
}));

// Group-level approve: approve all PENDING rows in a request_group_id
borrowRouter.post('/groups/:groupId/approve', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const groupId = req.params.groupId;
  if (!groupId) throw badRequest('Missing groupId');
  await svc.approveGroup(groupId, req.user!.userId);
  res.json({ message: 'Group approved.' });
}));

// Group-level approve-and-lend in one step
borrowRouter.post('/groups/:groupId/lend', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const groupId = req.params.groupId;
  if (!groupId) throw badRequest('Missing groupId');
  const { articlesPerType, agreedStartAt, agreedReturnAt } = req.body as {
    articlesPerType?: Record<number, string[]>;
    agreedStartAt?: string;
    agreedReturnAt?: string;
  };
  if (!articlesPerType || !agreedStartAt || !agreedReturnAt) {
    throw badRequest('articlesPerType, agreedStartAt and agreedReturnAt are required.');
  }
  const result = await svc.lendPlatformGroup(
    { groupId, articlesPerType, agreedStartAt, agreedReturnAt },
    req.user!.userId,
  );
  res.status(201).json({ transactions: result.borrowTxnIds });
}));

borrowRouter.post('/requests/:id/approve', ...coordinatorOnly, asyncHandler(async (req, res) => {
  await svc.approveRequest(reqId(req), req.user!.userId);
  res.json({ message: 'Request approved.' });
}));

borrowRouter.post('/requests/:id/reject', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const input = parse(v.rejectRequestSchema, req.body);
  await svc.rejectRequest(reqId(req), req.user!.userId, input.reason);
  res.json({ message: 'Request rejected.' });
}));

borrowRouter.post('/lend/platform', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const input = parse(v.lendPlatformSchema, req.body);
  const created = await svc.lendPlatform(input, req.user!.userId);
  res.status(201).json({ transaction: created });
}));

borrowRouter.post('/lend/walkin/guest', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const input = parse(v.lendWalkinGuestSchema, req.body);
  const created = await svc.lendWalkinGuest(input, req.user!.userId);
  res.status(201).json({ transaction: created });
}));

// Registered walk-in: coordinator enters enrollment number, system resolves
// the profile, then lends directly (no prior platform request needed).
borrowRouter.get('/lend/walkin/registered/resolve', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const enrollmentNo = req.query['enrollmentNo'];
  if (typeof enrollmentNo !== 'string' || !enrollmentNo.trim()) throw badRequest('enrollmentNo query param required.');
  res.json({ borrower: await svc.resolveRegisteredBorrower(enrollmentNo.trim()) });
}));

borrowRouter.post('/lend/walkin/registered', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const input = parse(v.lendWalkinRegisteredSchema, req.body);
  const created = await svc.lendWalkinRegistered(input, req.user!.userId);
  res.status(201).json({ transaction: created });
}));

borrowRouter.get('/active', ...staffRead, asyncHandler(async (_req, res) => {
  await svc.checkOverdueBorrows();
  res.json({ transactions: await svc.listActiveBorrows() });
}));

borrowRouter.get('/:id', ...staffRead, asyncHandler(async (req, res) => {
  res.json(await svc.getTransactionDetail(reqId(req)));
}));

borrowRouter.post('/:id/return', ...coordinatorOnly, asyncHandler(async (req, res) => {
  const input = parse(v.returnSchema, req.body);
  const result = await svc.returnArticles(reqId(req), input, req.user!.userId);
  res.json({ ...result, message: 'Return processed.' });
}));

// Staff can look up any user's reputation; a student may look up only their
// own (the Profile screen's Borrowing Activity panel — T-617).
borrowRouter.get('/reputation/:userId', requireAuth, asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  if (!userId) throw badRequest('Missing userId');
  const isStaff = req.user!.role === 'SUPER_ADMIN' || req.user!.role === 'COORDINATOR';
  const isSelf = req.user!.role === 'STUDENT' && req.user!.userId === userId;
  if (!isStaff && !isSelf) throw forbidden();
  res.json(await svc.getReputation(userId));
}));
