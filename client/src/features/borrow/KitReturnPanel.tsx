/**
 * Return kit — one action for a whole kit, with a condition choice per item.
 *
 * Used from Active Borrows and from the Borrow Queue's "On loan" list. Each
 * item (one borrow transaction) gets Good / Worn / Damaged / Health scan /
 * Skip check, exactly like a single-item return. The server closes every item
 * in one go, flags damaged ones, and counts a late kit as ONE late return.
 * POST /api/borrow-desk/kits/:groupId/return
 */
import { useState } from 'react';
import { ApiRequestError } from '../../lib/api.js';
import { OUTCOME_LABEL, kitTitle, previewOutcome, returnKit, type KitReturnItem } from './deskApi.js';

export interface KitReturnTarget {
  groupId: string;
  sportName: string;
  borrowerName: string;
  subtitle: string;                 // e.g. enrollment no.
  returnAt: string;                 // agreed return time
  items: Array<{ borrowTxnId: string; equipmentTypeName: string; barcodes: string | null }>;
}

type Choice = 'GOOD' | 'WORN' | 'DAMAGED' | 'scan' | 'dismiss';

function errMsg(e: unknown) { return e instanceof ApiRequestError ? e.body.error : 'Something went wrong.'; }
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function KitReturnPanel({ target, onBack, onDone, onError }: {
  target: KitReturnTarget;
  onBack: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [choice, setChoice] = useState<Record<string, Choice>>(
    () => Object.fromEntries(target.items.map((i) => [i.borrowTxnId, 'GOOD' as Choice])),
  );
  const [score, setScore] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const outcome = previewOutcome(target.returnAt);
  const late = outcome === 'COMPLETED_LATE';
  const skipped = target.items.filter((i) => choice[i.borrowTxnId] === 'dismiss').length;

  async function submit() {
    setFormError(null);
    const items: KitReturnItem[] = [];
    for (const i of target.items) {
      const c = choice[i.borrowTxnId] ?? 'GOOD';
      if (c === 'scan') {
        const raw = score[i.borrowTxnId] ?? '';
        const n = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(n) || n < 0 || n > 100) {
          setFormError(`Enter a health score from 0 to 100 for ${i.equipmentTypeName}.`);
          return;
        }
        items.push({ borrowTxnId: i.borrowTxnId, mode: 'scan', score: n });
      } else if (c === 'dismiss') {
        items.push({ borrowTxnId: i.borrowTxnId, mode: 'dismiss' });
      } else {
        items.push({ borrowTxnId: i.borrowTxnId, mode: 'manual', label: c });
      }
    }
    setBusy(true);
    try {
      const r = await returnKit(target.groupId, items);
      const dmg = r.damagedCount > 0 ? ` ${r.damagedCount} damaged item${r.damagedCount > 1 ? 's were' : ' was'} flagged.` : '';
      onDone(`${kitTitle(target.sportName)} returned by ${target.borrowerName} — recorded as ${OUTCOME_LABEL[r.outcome] ?? r.outcome}. University card can be given back.${dmg}`);
    } catch (e) { onError(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <div style={box}>
      <button type="button" style={backBtn} onClick={onBack}>← Back</button>
      <div style={head}>
        <div>
          <h2 style={title}>Return kit — {target.sportName}</h2>
          <span style={sub}>{target.borrowerName}{target.subtitle ? ` · ${target.subtitle}` : ''} · return by {fmtTime(target.returnAt)}</span>
        </div>
        <span style={late ? lateTag : onTimeTag}>{late ? 'Late — counts as one late return' : OUTCOME_LABEL[outcome]}</span>
      </div>

      <div style={list}>
        {target.items.map((i) => {
          const c = choice[i.borrowTxnId] ?? 'GOOD';
          return (
            <div key={i.borrowTxnId} style={row}>
              <div style={{ minWidth: 0 }}>
                <span style={itemName}>{i.equipmentTypeName}</span>
                {i.barcodes && <span style={barcode}>{i.barcodes}</span>}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {c === 'scan' && (
                  <input
                    type="number" min={0} max={100} placeholder="Score" aria-label={`Health score for ${i.equipmentTypeName}`}
                    style={scoreInput} value={score[i.borrowTxnId] ?? ''}
                    onChange={(e) => { setScore((s) => ({ ...s, [i.borrowTxnId]: e.target.value })); setFormError(null); }}
                  />
                )}
                <select
                  aria-label={`Condition of ${i.equipmentTypeName}`} style={select} value={c}
                  onChange={(e) => { setChoice((s) => ({ ...s, [i.borrowTxnId]: e.target.value as Choice })); setFormError(null); }}
                >
                  <option value="GOOD">Good</option>
                  <option value="WORN">Worn</option>
                  <option value="DAMAGED">Damaged</option>
                  <option value="scan">Health scan (score)</option>
                  <option value="dismiss">Skip check</option>
                </select>
              </div>
            </div>
          );
        })}
      </div>

      {skipped > 0 && (
        <p style={warn}>{skipped} item{skipped > 1 ? 's' : ''} will be returned without a condition check. Staff are notified so it can be reviewed.</p>
      )}
      {formError && <p style={errorTxt} role="alert">{formError}</p>}

      <div style={actions}>
        <button type="button" style={busy ? { ...primary, opacity: 0.6 } : primary} disabled={busy} onClick={() => void submit()}>
          {busy ? 'Returning…' : 'Confirm return and give back card'}
        </button>
        <button type="button" style={ghost} disabled={busy} onClick={onBack}>Cancel</button>
      </div>
    </div>
  );
}

// ─── Styles (same light card look as the Borrow Queue panels) ─────────────────
const box: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: '18px 20px' };
const backBtn: React.CSSProperties = { background: 'none', border: 'none', color: '#1C398E', fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: 0, marginBottom: 12 };
const head: React.CSSProperties = { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 };
const title: React.CSSProperties = { margin: 0, fontSize: 18, fontWeight: 700, color: '#111' };
const sub: React.CSSProperties = { fontSize: 13, color: '#6b7280' };
const tagBase: React.CSSProperties = { fontSize: 12, fontWeight: 600, padding: '4px 12px', borderRadius: 20, whiteSpace: 'nowrap' };
const lateTag: React.CSSProperties = { ...tagBase, background: '#FFEDD5', color: '#9A3412' };
const onTimeTag: React.CSSProperties = { ...tagBase, background: '#dcfce7', color: '#15803d' };
const list: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', border: '1px solid #e5e7eb', borderRadius: 8, background: '#F8FAFC', flexWrap: 'wrap' };
const itemName: React.CSSProperties = { display: 'block', fontWeight: 600, fontSize: 14, color: '#111' };
const barcode: React.CSSProperties = { display: 'block', fontSize: 12, color: '#6b7280', fontFamily: "'JetBrains Mono', ui-monospace, monospace" };
const select: React.CSSProperties = { padding: '7px 10px', borderRadius: 7, border: '1px solid #CAD5E2', fontSize: 13, background: '#fff', color: '#111' };
const scoreInput: React.CSSProperties = { width: 80, padding: '7px 8px', borderRadius: 7, border: '1px solid #CAD5E2', fontSize: 13 };
const warn: React.CSSProperties = { margin: '12px 0 0', fontSize: 12, color: '#9A6412', padding: '6px 10px', background: '#FDF1E3', borderRadius: 8 };
const errorTxt: React.CSSProperties = { margin: '12px 0 0', fontSize: 13, color: '#B91C1C' };
const actions: React.CSSProperties = { display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' };
const primary: React.CSSProperties = { background: '#1F7A45', color: '#fff', border: 'none', borderRadius: 7, padding: '9px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
const ghost: React.CSSProperties = { background: '#fff', color: '#374151', border: '1px solid #d1d5db', borderRadius: 7, padding: '9px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
