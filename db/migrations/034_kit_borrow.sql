-- ============================================================================
-- 034 — Kit borrow has its own rules.
--
-- 1. borrow_request.kit_sport_category_id
--    Set on every row of a kit request (all rows of one kit share it and the
--    same request_group_id). NULL for individual-item requests, which are
--    unchanged. Lets the queue / desk / history show "Kit borrow — Cricket".
--
-- 2. ck_br_kit_duration
--    A kit window is exactly 60, 90 or 120 minutes. Per-item
--    max_borrow_duration_minutes does NOT apply to kits (enforced in code only
--    for individual requests, so nothing to relax here).
--
-- 3. One active borrow per student — a kit counts as ONE borrow.
--    The original partial unique index uq_one_active_borrow_registered allowed
--    only one open borrow_transaction per student, but a kit (and any
--    multi-item request) is lent as one transaction per item, so the second
--    insert failed and the whole lend rolled back. Replaced by a trigger that
--    keeps the rule's meaning: a student may hold several open transactions
--    only if they all come from the same request group. A different request,
--    a single item or a walk-in is still blocked while anything is out.
--    Raises SQLSTATE 23505 with the old constraint name so existing error
--    mapping keeps working.
--
-- 4. v_client_reputation — a kit is one borrow.
--    Late / damaged / total counts treat all transactions of one kit as one
--    borrow, so one late kit is one late return (not one per item).
--    Individual-item and walk-in borrows are counted exactly as before.
--
-- Additive and safe to re-run.
-- ============================================================================

-- ── 1. kit marker ──
ALTER TABLE borrow_request
  ADD COLUMN IF NOT EXISTS kit_sport_category_id smallint REFERENCES sport_category(sport_category_id);

CREATE INDEX IF NOT EXISTS idx_br_kit_group
  ON borrow_request (request_group_id) WHERE kit_sport_category_id IS NOT NULL;

-- ── 2. kit duration: 1 hr, 1 hr 30 min or 2 hr only ──
ALTER TABLE borrow_request DROP CONSTRAINT IF EXISTS ck_br_kit_duration;
ALTER TABLE borrow_request ADD CONSTRAINT ck_br_kit_duration CHECK (
  kit_sport_category_id IS NULL
  OR extract(epoch FROM (requested_return_at - requested_start_at)) IN (3600, 5400, 7200));

-- ── 3. one active borrow per student, kit = one borrow ──
DROP INDEX IF EXISTS uq_one_active_borrow_registered;

CREATE OR REPLACE FUNCTION fn_one_active_borrow_guard() RETURNS trigger AS $$
DECLARE
  new_group uuid;
BEGIN
  IF NEW.borrower_user_id IS NULL OR NEW.status NOT IN ('ACTIVE', 'OVERDUE', 'INCOMPLETE') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.borrower_user_id IS NOT DISTINCT FROM NEW.borrower_user_id
     AND OLD.status IN ('ACTIVE', 'OVERDUE', 'INCOMPLETE') THEN
    RETURN NEW;  -- already open (e.g. ACTIVE → OVERDUE), nothing new to check
  END IF;

  -- Serialise concurrent lends to the same student (the old unique index did this for us).
  PERFORM pg_advisory_xact_lock(hashtext('one_active_borrow:' || NEW.borrower_user_id::text));

  IF NEW.borrow_request_id IS NOT NULL THEN
    SELECT request_group_id INTO new_group FROM borrow_request WHERE borrow_request_id = NEW.borrow_request_id;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM borrow_transaction bt
      LEFT JOIN borrow_request br ON br.borrow_request_id = bt.borrow_request_id
     WHERE bt.borrower_user_id = NEW.borrower_user_id
       AND bt.borrow_txn_id <> NEW.borrow_txn_id
       AND bt.status IN ('ACTIVE', 'OVERDUE', 'INCOMPLETE')
       AND (new_group IS NULL OR br.request_group_id IS DISTINCT FROM new_group)
  ) THEN
    RAISE EXCEPTION 'BORROW-02: this student already has an active borrow. It must be returned before lending again.'
      USING ERRCODE = '23505', CONSTRAINT = 'uq_one_active_borrow_registered';
  END IF;

  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tg_one_active_borrow ON borrow_transaction;
CREATE TRIGGER tg_one_active_borrow
  BEFORE INSERT OR UPDATE OF status, borrower_user_id ON borrow_transaction
  FOR EACH ROW EXECUTE FUNCTION fn_one_active_borrow_guard();

-- ── 4. reputation: a kit is one borrow ──
CREATE OR REPLACE VIEW v_client_reputation AS
WITH h AS (
  SELECT uh.actor_user_id,
         uh.outcome,
         uh.occurred_on,
         CASE WHEN br.kit_sport_category_id IS NOT NULL
              THEN 'kit:' || br.request_group_id::text
              ELSE 'h:' || uh.history_id::text END AS borrow_key
    FROM usage_history uh
    LEFT JOIN borrow_transaction bt ON bt.borrow_txn_id = uh.borrow_txn_id
    LEFT JOIN borrow_request br ON br.borrow_request_id = bt.borrow_request_id
   WHERE uh.kind = 'EQUIPMENT_BORROW' AND uh.actor_user_id IS NOT NULL
)
SELECT actor_user_id AS user_id,
  count(DISTINCT borrow_key) AS total_borrows,
  count(DISTINCT borrow_key) FILTER (WHERE outcome = 'COMPLETED_LATE') AS late_returns,
  count(DISTINCT borrow_key) FILTER (WHERE outcome = 'COMPLETED_DAMAGED') AS damaged_returns,
  max(occurred_on) FILTER (WHERE outcome = 'COMPLETED_LATE') AS last_late_return
FROM h
GROUP BY actor_user_id;
