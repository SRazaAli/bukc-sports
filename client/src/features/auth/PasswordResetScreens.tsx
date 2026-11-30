/**
 * Forgot-password — OTP-based (AUTH-18, deliberately not a link — see the
 * chat writeup). Restyled to match the LandingScreen (navy page, campus-photo
 * left panel, white right panel with the BU logo) and split into three steps:
 *
 *   1. Email         → POST /auth/forgot-password (always "sent", no enumeration)
 *   2. Code          → POST /auth/verify-reset-code (checks, does NOT consume)
 *   3. New password  → POST /auth/reset-password (re-checks + consumes the code)
 *
 * The new-password screen is only reachable after step 2 succeeds. Every
 * error is the same generic "invalid or expired" message whether the email,
 * the code, or both were wrong. No CAPTCHA (per project).
 */
import { useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { forgotPassword, verifyResetCode, resetPassword } from './api.js';
import { ApiRequestError } from '../../lib/api.js';

type Step = 'email' | 'code' | 'password' | 'done';
const OTP_LENGTH = 8;

function errMsg(e: unknown) { return e instanceof ApiRequestError ? e.body.error : 'Something went wrong.'; }

const LEFT_COPY: Record<Step, { headline: string; text: string; chip: string; chipIcon: string }> = {
  email: {
    headline: 'Forgot your password?',
    text: "No problem. Tell us the email on your account and we'll send a one-time code to get you back in.",
    chip: '8-digit code · expires in 15 min', chipIcon: '🔒',
  },
  code: {
    headline: 'Enter your code.',
    text: "We've emailed an 8-digit code to your address. Enter it below to confirm it's really you.",
    chip: "Didn't get it? Check spam", chipIcon: '📬',
  },
  password: {
    headline: 'Set a new password.',
    text: 'Code verified. Choose a new password for your BUKC Sports account.',
    chip: 'At least 8 characters', chipIcon: '🔐',
  },
  done: {
    headline: "All set — you're back in.",
    text: 'Your password has been reset. Use it the next time you sign in to any BUKC Sports portal.',
    chip: 'Recovery complete', chipIcon: '✅',
  },
};

export function ForgotPasswordScreen() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function goTo(next: Step) { setError(null); setInfo(null); setStep(next); }

  async function sendCode() {
    setLoading(true);
    try {
      await forgotPassword(email);
    } catch {
      // still advance — the response is deliberately identical either way
    } finally {
      setLoading(false);
    }
  }

  async function onSubmitEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim()) { setError('Enter your email address.'); return; }
    await sendCode();
    setOtp('');
    goTo('code');
  }

  async function onResend() {
    await sendCode();
    setOtp('');
    setError(null);
    setInfo('A new code is on its way. Only the latest code will work.');
  }

  async function onSubmitCode(e: FormEvent) {
    e.preventDefault();
    setError(null); setInfo(null);
    if (otp.length !== OTP_LENGTH) { setError('Enter all 8 digits of the code.'); return; }
    setLoading(true);
    try {
      await verifyResetCode(email, otp);
      goTo('password');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  async function onSubmitPassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) { setError('New password and confirmation do not match.'); return; }
    setLoading(true);
    try {
      await resetPassword(email, otp, newPassword);
      goTo('done');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  const left = LEFT_COPY[step];

  return (
    <div style={s.page} className="fp-ui">
      <ForgotStyles />
      <div style={s.glowA} aria-hidden />
      <div style={s.glowB} aria-hidden />

      <div style={s.card} className="fp-card-mq">
        {/* Left — same campus photo panel as the landing page */}
        <div style={s.leftPanel} className="fp-left-panel">
          <div style={s.leftOverlay} />
          <div style={s.leftContent}>
            <span style={s.leftEyebrow}>Account Recovery</span>
            <h1 style={s.leftTitle}>{left.headline}</h1>
            <p style={s.leftText} className="fp-left-text">{left.text}</p>
            <div style={s.chip}><span>{left.chipIcon}</span> {left.chip}</div>
          </div>
        </div>

        {/* Right — white panel, same logo block / inputs / button as landing */}
        <div style={s.rightPanel} className="fp-right-panel">
          <div style={s.rightTop}>
            <img src="/landing/bu_logo.png" alt="Bahria University" style={s.logo} />
            <div>
              <div style={s.logoWordmark}>Bahria University</div>
              <div style={s.logoTag}>Sports Management Portal</div>
            </div>
          </div>

          <StepIndicator step={step} />

          {error && <div style={s.errorBanner} role="alert">{error}</div>}
          {info && <div style={s.infoBanner}>{info}</div>}

          {step === 'email' && (
            <form onSubmit={onSubmitEmail} noValidate>
              <h2 style={s.heading}>Reset your password</h2>
              <p style={s.desc}>
                Provide your registered email address. We&apos;ll send you an 8-digit code to reset your password.
                The code expires in 15 minutes and can only be used once.
              </p>
              <div style={s.formGroup}>
                <label style={s.formLabel} htmlFor="fp-email">Email</label>
                <input
                  id="fp-email" type="email" placeholder="you@example.com" autoComplete="email" required autoFocus
                  value={email} onChange={(e) => setEmail(e.target.value)} style={s.input}
                />
              </div>
              <PrimaryButton loading={loading} loadingText="Sending…">Send reset code</PrimaryButton>
              <div style={s.linksRow}><Link to="/" style={s.mutedLink}>← Back to sign in</Link></div>
              <p style={s.helperNote}>We&apos;ll never tell anyone whether an email is registered.</p>
            </form>
          )}

          {step === 'code' && (
            <form onSubmit={onSubmitCode} noValidate>
              <h2 style={s.heading}>Verify your code</h2>
              <p style={s.desc}>
                Enter the code sent to <strong style={s.strong}>{email}</strong>. If it doesn&apos;t appear within a few
                minutes, check your spam folder.
              </p>
              <div style={s.formGroup}>
                <label style={s.formLabel} htmlFor="fp-otp-0">8-digit code</label>
                <OtpInput value={otp} onChange={setOtp} />
                <div style={s.hint}>Paste works too — all 8 digits fill in at once.</div>
              </div>
              <PrimaryButton loading={loading} loadingText="Verifying…" disabled={otp.length !== OTP_LENGTH}>
                Verify code
              </PrimaryButton>
              <div style={s.linksRow}>
                <button type="button" onClick={onResend} disabled={loading} style={s.textBtn}>Resend code</button>
                <button type="button" onClick={() => goTo('email')} style={s.textBtn}>Use a different email</button>
              </div>
              <div style={{ ...s.linksRow, marginTop: 10 }}><Link to="/" style={s.mutedLink}>← Back to sign in</Link></div>
            </form>
          )}

          {step === 'password' && (
            <form onSubmit={onSubmitPassword} noValidate>
              <h2 style={s.heading}>Choose a new password</h2>
              <p style={s.desc}>Resetting the password for <strong style={s.strong}>{email}</strong>.</p>
              <PasswordField
                id="fp-new" label="New password" placeholder="At least 8 characters" autoFocus
                value={newPassword} onChange={setNewPassword} shown={showNew} onToggle={() => setShowNew((v) => !v)}
              />
              <PasswordField
                id="fp-confirm" label="Confirm new password" placeholder="Repeat new password"
                value={confirmPassword} onChange={setConfirmPassword} shown={showConfirm} onToggle={() => setShowConfirm((v) => !v)}
              />
              <PrimaryButton loading={loading} loadingText="Resetting…">Reset password</PrimaryButton>
              <div style={s.linksRow}><Link to="/" style={s.mutedLink}>← Back to sign in</Link></div>
            </form>
          )}

          {step === 'done' && (
            <div>
              <div style={s.successBanner}>
                <span style={s.successIcon}>✓</span>
                <div>
                  <strong style={{ display: 'block', fontSize: 14, color: palette.navy900, marginBottom: 2 }}>Password reset.</strong>
                  <span style={{ fontSize: 13, color: palette.slate500 }}>You can now sign in with your new password.</span>
                </div>
              </div>
              <Link to="/" style={{ ...s.btn, ...s.btnActive, textDecoration: 'none' }}>
                Back to sign in <ArrowIcon />
              </Link>
            </div>
          )}
        </div>
      </div>

      <footer style={s.footer}>2026 © Bahria University — Sports Management Portal</footer>
    </div>
  );
}

// Anyone who still has an old, bookmarked link-based reset URL from before
// the OTP change lands here instead of an error.
export function ResetPasswordScreen() {
  return <Navigate to="/forgot-password" replace />;
}

/* ---------- pieces ---------- */

function StepIndicator({ step }: { step: Step }) {
  const order: Step[] = ['email', 'code', 'password'];
  const labels = ['Email', 'Code', 'New password'];
  const current = step === 'done' ? order.length : order.indexOf(step);
  return (
    <div style={s.steps} aria-label="Progress">
      {labels.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'active' : 'todo';
        return (
          <div key={label} style={{ display: 'contents' }}>
            {i > 0 && <div style={{ ...s.bar, ...(i <= current ? s.barDone : {}) }} />}
            <div style={{ ...s.step, ...(state === 'active' ? s.stepActive : state === 'done' ? s.stepDone : {}) }}
              aria-current={state === 'active' ? 'step' : undefined}>
              <span style={{ ...s.stepNum, ...(state === 'active' ? s.stepNumActive : state === 'done' ? s.stepNumDone : {}) }}>
                {state === 'done' ? '✓' : i + 1}
              </span>
              {label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value[i] ?? '');

  function onInput(i: number, raw: string) {
    let d = raw.replace(/\D/g, '');
    if (!d) return;
    // typing into an already-filled box: replace its digit, keep the rest
    if (digits[i] && d.length === 2) d = d.startsWith(digits[i]) ? d.slice(1) : d.slice(0, 1);
    if (d.length > 1) { fillFrom(i, d); return; }
    if (i < value.length) {
      onChange(value.slice(0, i) + d + value.slice(i + 1));
      refs.current[Math.min(i + 1, OTP_LENGTH - 1)]?.focus();
    } else {
      // typed into an empty box past the end: append, so the code stays contiguous
      const next = (value + d).slice(0, OTP_LENGTH);
      onChange(next);
      refs.current[Math.min(next.length, OTP_LENGTH - 1)]?.focus();
    }
  }

  function fillFrom(i: number, d: string) {
    const merged = (value.slice(0, Math.min(i, value.length)) + d).slice(0, OTP_LENGTH);
    onChange(merged);
    refs.current[Math.min(merged.length, OTP_LENGTH - 1)]?.focus();
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) {
        onChange(value.slice(0, i));
      } else if (i > 0) {
        onChange(value.slice(0, i - 1));
        refs.current[i - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      refs.current[i - 1]?.focus();
    } else if (e.key === 'ArrowRight' && i < OTP_LENGTH - 1) {
      refs.current[i + 1]?.focus();
    }
  }

  function onPaste(i: number, e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const d = e.clipboardData.getData('text').replace(/\D/g, '');
    if (d) fillFrom(i, d);
  }

  return (
    <div style={s.otpRow}>
      {digits.map((d, i) => (
        <input
          key={i}
          id={`fp-otp-${i}`}
          ref={(el) => { refs.current[i] = el; }}
          value={d}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={(e) => onPaste(i, e)}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={OTP_LENGTH}
          autoFocus={i === 0}
          aria-label={`Digit ${i + 1} of ${OTP_LENGTH}`}
          className="fp-otp"
          style={{ ...s.otpBox, ...(d ? s.otpBoxFilled : {}) }}
        />
      ))}
    </div>
  );
}

function PasswordField({
  id, label, placeholder, value, onChange, shown, onToggle, autoFocus,
}: {
  id: string; label: string; placeholder: string; value: string; onChange: (v: string) => void;
  shown: boolean; onToggle: () => void; autoFocus?: boolean;
}) {
  return (
    <div style={s.formGroup}>
      <label style={s.formLabel} htmlFor={id}>{label}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id} type={shown ? 'text' : 'password'} placeholder={placeholder} autoComplete="new-password" required
          autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} style={s.inputWithToggle}
        />
        <button type="button" onClick={onToggle} style={s.showToggle}>{shown ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

function PrimaryButton({
  children, loading, loadingText, disabled,
}: { children: React.ReactNode; loading: boolean; loadingText: string; disabled?: boolean }) {
  const off = loading || disabled;
  return (
    <button type="submit" disabled={off} style={{ ...s.btn, ...(off ? s.btnDisabled : s.btnActive) }}>
      {loading ? loadingText : children}
      {!loading && !disabled && <ArrowIcon />}
    </button>
  );
}

function ArrowIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function ForgotStyles() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
      .fp-ui, .fp-ui * { font-family: 'Inter', system-ui, sans-serif; box-sizing: border-box; }
      .fp-ui input::placeholder { color: ${palette.slate400}; }
      .fp-ui input:focus {
        outline: none;
        border-color: ${palette.accent} !important;
        box-shadow: 0 0 0 3px ${palette.accentSoft};
        background: ${palette.white} !important;
      }
      .fp-ui button[type="submit"]:not(:disabled):hover { transform: translateY(-1px); }
      @media (max-width: 860px) {
        .fp-card-mq { grid-template-columns: 1fr !important; max-width: 460px !important; }
        .fp-card-mq .fp-left-panel { height: 230px !important; min-height: 0 !important; padding: 20px 24px !important; }
        .fp-card-mq .fp-left-panel h1 { font-size: 26px !important; margin: 0 0 4px !important; }
        .fp-card-mq .fp-left-panel .fp-left-text { display: none !important; }
        .fp-card-mq .fp-right-panel { padding: 26px 22px 24px !important; }
      }
      @media (max-width: 420px) {
        .fp-otp { height: 42px !important; font-size: 16px !important; }
      }
    `}</style>
  );
}

/* ---------- styles — same palette/values as LandingScreen ---------- */

const palette = {
  navy900: '#0F172B',
  navy800: '#132357',
  navyDeep: '#031636',
  slate600: '#132357',
  slate500: '#62748E',
  slate400: '#90A1B9',
  slate300: '#CAD5E2',
  slate100: '#E2E8F0',
  slate50: '#F8FAFC',
  white: '#FFFFFF',
  accent: '#1C398E',
  accentSoft: '#DBEAFE',
  accentWash: '#1C398E14',
};

const s = {
  page: {
    minHeight: '100vh', width: '100%', display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden',
    background: `radial-gradient(1100px 700px at 15% 0%, ${palette.navy800}aa 0%, transparent 60%),
                 radial-gradient(900px 600px at 100% 100%, ${palette.accent}22 0%, transparent 55%),
                 ${palette.navy900}`,
    padding: '32px 20px',
  } as const,
  glowA: { position: 'absolute', width: 420, height: 420, borderRadius: '50%', background: `${palette.accent}1a`, top: -160, left: -140, filter: 'blur(30px)', pointerEvents: 'none' } as const,
  glowB: { position: 'absolute', width: 380, height: 380, borderRadius: '50%', background: `${palette.slate600}22`, bottom: -160, right: -120, filter: 'blur(30px)', pointerEvents: 'none' } as const,

  card: {
    position: 'relative', width: '100%', maxWidth: 1100, minHeight: 540, borderRadius: 28,
    overflow: 'hidden', display: 'grid', gridTemplateColumns: '1.05fr 1fr',
    boxShadow: `0 40px 80px -30px ${palette.navyDeep}dd, 0 0 0 1px ${palette.slate600}33`,
  } as const,

  leftPanel: {
    position: 'relative', backgroundImage: `url('/landing/bukc.jpg')`, backgroundSize: 'cover',
    backgroundPosition: 'center', display: 'flex', alignItems: 'flex-end', padding: '40px', overflow: 'hidden',
  } as const,
  leftOverlay: { position: 'absolute', inset: 0, background: `linear-gradient(180deg, transparent 35%, ${palette.navyDeep}f0 100%)` } as const,
  leftContent: { position: 'relative', zIndex: 1 } as const,
  leftEyebrow: {
    display: 'inline-block', fontSize: 12, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase',
    color: palette.slate100, background: `${palette.navy800}88`, border: `1px solid ${palette.slate400}55`,
    padding: '6px 12px', borderRadius: 999, marginBottom: 16,
  } as const,
  leftTitle: { fontSize: 40, fontWeight: 800, color: palette.white, margin: '0 0 12px', letterSpacing: -0.5, lineHeight: 1.1 } as const,
  leftText: { fontSize: 14.5, lineHeight: 1.65, color: `${palette.slate100}dd`, margin: 0, maxWidth: 400 } as const,
  chip: {
    marginTop: 18, display: 'inline-flex', alignItems: 'center', gap: 6, background: '#ffffff1f',
    border: '1px solid #ffffff40', borderRadius: 999, padding: '7px 14px', fontSize: 12.5, fontWeight: 600, color: palette.white,
  } as const,

  rightPanel: { position: 'relative', background: palette.white, padding: '32px 36px 30px', display: 'flex', flexDirection: 'column' } as const,
  rightTop: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 } as const,
  logo: { width: 42, height: 42, borderRadius: 10, objectFit: 'contain', background: palette.slate50, padding: 4, border: `1px solid ${palette.slate300}` } as const,
  logoWordmark: { fontSize: 14.5, fontWeight: 700, color: palette.navy900 } as const,
  logoTag: { fontSize: 11.5, color: palette.slate500, marginTop: 1 } as const,

  steps: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 22 } as const,
  step: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, fontWeight: 600, color: palette.slate400, whiteSpace: 'nowrap' } as const,
  stepActive: { color: palette.accent } as const,
  stepDone: { color: palette.slate600 } as const,
  stepNum: {
    width: 22, height: 22, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 11, fontWeight: 700, border: `1.8px solid ${palette.slate300}`, color: palette.slate400, background: palette.white,
  } as const,
  stepNumActive: { borderColor: palette.accent, background: palette.accent, color: palette.white, boxShadow: `0 0 0 3px ${palette.accentSoft}` } as const,
  stepNumDone: { borderColor: palette.accent, color: palette.accent, background: palette.accentWash } as const,
  bar: { flex: 1, height: 2, background: palette.slate100, borderRadius: 2, minWidth: 14 } as const,
  barDone: { background: palette.accent } as const,

  heading: { margin: '0 0 6px', fontSize: 22, fontWeight: 800, color: palette.navy900, letterSpacing: -0.3 } as const,
  desc: { margin: '0 0 22px', fontSize: 13.5, color: palette.slate500, lineHeight: 1.6 } as const,
  strong: { color: palette.navy900, wordBreak: 'break-all' } as const,

  formGroup: { marginBottom: 14 } as const,
  formLabel: { display: 'block', fontSize: 12.5, fontWeight: 600, color: palette.slate600, marginBottom: 6 } as const,
  input: {
    width: '100%', padding: '11px 14px', borderRadius: 10, border: `1.5px solid ${palette.slate300}`,
    background: palette.slate50, color: palette.navy900, fontSize: 13.5,
  } as const,
  inputWithToggle: {
    width: '100%', padding: '11px 56px 11px 14px', borderRadius: 10, border: `1.5px solid ${palette.slate300}`,
    background: palette.slate50, color: palette.navy900, fontSize: 13.5,
  } as const,
  showToggle: {
    position: 'absolute', top: '50%', right: 12, transform: 'translateY(-50%)', background: 'none',
    border: 'none', color: palette.accent, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', padding: 0,
  } as const,
  hint: { fontSize: 11.5, color: palette.slate500, marginTop: 6 } as const,

  otpRow: { display: 'grid', gridTemplateColumns: `repeat(${OTP_LENGTH}, 1fr)`, gap: 8 } as const,
  otpBox: {
    width: '100%', height: 48, borderRadius: 10, border: `1.5px solid ${palette.slate300}`, background: palette.slate50,
    textAlign: 'center', fontSize: 18, fontWeight: 700, color: palette.navy900, padding: 0, minWidth: 0,
  } as const,
  otpBoxFilled: { borderColor: `${palette.accent}55`, background: palette.white } as const,

  btn: {
    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8,
    padding: '14px 18px', borderRadius: 14, fontSize: 14.5, fontWeight: 700, border: 'none', cursor: 'pointer',
    transition: 'opacity .18s ease, transform .18s ease',
  } as const,
  btnActive: { background: palette.accent, color: palette.white } as const,
  btnDisabled: { background: palette.slate100, color: palette.slate400, cursor: 'not-allowed' } as const,

  linksRow: { marginTop: 16, display: 'flex', justifyContent: 'center', gap: 18, fontSize: 12.5 } as const,
  mutedLink: { color: palette.slate500, fontWeight: 500, textDecoration: 'none', fontSize: 12.5 } as const,
  textBtn: { background: 'none', border: 'none', padding: 0, color: palette.accent, fontWeight: 600, fontSize: 12.5, cursor: 'pointer' } as const,

  errorBanner: {
    background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA',
    borderRadius: 10, padding: '11px 14px', fontSize: 13, marginBottom: 16,
  } as const,
  infoBanner: {
    background: palette.accentWash, color: palette.accent, border: `1px solid ${palette.accent}33`,
    borderRadius: 10, padding: '11px 14px', fontSize: 13, marginBottom: 16,
  } as const,
  successBanner: {
    display: 'flex', gap: 12, background: `${palette.accent}0d`, border: `1px solid ${palette.accent}33`,
    borderRadius: 14, padding: '16px 18px', marginBottom: 18,
  } as const,
  successIcon: {
    width: 22, height: 22, borderRadius: '50%', background: palette.accent, color: palette.white, flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700,
  } as const,

  helperNote: { marginTop: 28, marginBottom: 0, fontSize: 12, color: palette.slate500, textAlign: 'center' } as const,

  footer: { marginTop: 20, fontSize: 12, color: palette.slate500, textAlign: 'center', position: 'relative' } as const,
};
