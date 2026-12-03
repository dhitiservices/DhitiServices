import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, m as motion, useAnimationControls } from "framer-motion";
import { ArrowLeft, Info, RotateCw, Lock, Eye, EyeOff } from "lucide-react";
import { AppMark, Button, Spinner, cx } from "../components/ui.jsx";
import { AmbientShapes } from "../components/Ambient.jsx";
import { usePointerLight } from "../lib/pointer.js";
import { DEMO_AVAILABLE } from "../lib/config.js";
import { ease } from "../lib/motion.js";
import {
  CODE_LENGTH, RESEND_SECONDS, NEUTRAL_SENT, validEmail, classifySendError, verifyErrorText, savePending, loadPending, clearPending,
} from "../lib/session.js";

/* ------------------------------------------------------------------------------------------------ code boxes */

/**
 * Six one-digit boxes that behave like one field: typing advances, Backspace steps back, arrows move, a pasted or
 * autofilled code (iOS/Android "From Messages/Mail", autocomplete="one-time-code") fills every box at once, and the
 * sixth digit submits.
 */
function CodeInput({ value, onChange, onComplete, disabled, invalid }) {
  const refs = useRef([]);
  const digits = Array.from({ length: CODE_LENGTH }, (_, i) => value[i] || "");
  const focus = (i) => { const el = refs.current[Math.max(0, Math.min(CODE_LENGTH - 1, i))]; el?.focus(); el?.select?.(); };

  const fill = (start, text) => {
    const incoming = text.replace(/\D/g, "");
    if (!incoming) return;
    const next = digits.slice();
    // A whole code (paste or autofill) always starts at the first box.
    const from = incoming.length >= CODE_LENGTH ? 0 : start;
    for (let k = 0; k < incoming.length && from + k < CODE_LENGTH; k++) next[from + k] = incoming[k];
    const joined = next.join("");
    onChange(joined);
    const firstEmpty = next.findIndex((d) => !d);
    if (firstEmpty === -1) {
      refs.current[CODE_LENGTH - 1]?.blur();
      onComplete(joined);
    } else focus(Math.min(firstEmpty, from + incoming.length));
  };

  const onKeyDown = (i, e) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const next = digits.slice();
      if (next[i]) { next[i] = ""; onChange(next.join("")); }
      else if (i > 0) { next[i - 1] = ""; onChange(next.join("")); focus(i - 1); }
    } else if (e.key === "Delete") {
      e.preventDefault();
      const next = digits.slice(); next[i] = ""; onChange(next.join(""));
    } else if (e.key === "ArrowLeft") { e.preventDefault(); focus(i - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); focus(i + 1); }
    else if (e.key === "Home") { e.preventDefault(); focus(0); }
    else if (e.key === "End") { e.preventDefault(); focus(CODE_LENGTH - 1); }
    else if (e.key.length === 1 && !/\d/.test(e.key) && !e.metaKey && !e.ctrlKey) e.preventDefault();
  };

  useEffect(() => { if (!disabled) focus(Math.max(0, digits.findIndex((d) => !d))); }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex items-center justify-center gap-1 sm:gap-2" role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <Fragment key={i}>
          {i === CODE_LENGTH / 2 && <span className="h-[2px] w-2 shrink-0 rounded-full bg-ink/25 sm:w-2.5" aria-hidden />}
          <input
            ref={(el) => (refs.current[i] = el)}
            value={d}
            disabled={disabled}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            enterKeyHint={i === CODE_LENGTH - 1 ? "done" : "next"}
            aria-label={`Digit ${i + 1} of ${CODE_LENGTH}`}
            aria-invalid={invalid || undefined}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => onKeyDown(i, e)}
            onPaste={(e) => { e.preventDefault(); fill(i, e.clipboardData.getData("text")); }}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "");
              if (!v) return;
              // Typing over a filled box gives two characters: keep the new one.
              fill(i, v.length === 2 && d ? v.replace(d, "") || v[1] : v);
            }}
            className={cx(
              "code-box num num-tab h-14 w-full min-w-[44px] max-w-[46px] rounded-control bg-surface text-center text-[28px] leading-8 text-ink caret-ink outline-none transition-colors duration-150 dark:bg-fill lg:h-[60px] lg:max-w-[52px]",
              invalid ? "code-box-invalid" : d ? "code-box-filled" : "",
              disabled && "opacity-60",
            )}
          />
        </Fragment>
      ))}
    </div>
  );
}

function Notice({ tone = "info", children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "flex items-start gap-2.5 rounded-control px-4 py-3 text-callout font-medium text-left",
        tone === "error" ? "bg-danger-tint text-danger" : "bg-fill text-ink-soft",
      )}
    >
      <Info className="mt-px h-4 w-4 shrink-0 opacity-80" strokeWidth={2.2} />
      <span>{children}</span>
    </motion.div>
  );
}

const secondsLeft = (sentAt) => Math.max(0, Math.ceil(RESEND_SECONDS - (Date.now() - sentAt) / 1000));

/* ------------------------------------------------------------------------------------------------ login */

/**
 * Step 1: email -> signInWithOtp (shouldCreateUser; the database turns away anyone not on the allowlist).
 * Every address sees the same neutral message. Step 2: the 6-digit code -> verifyOtp. The emailed link works too
 * (handled by the Supabase client on load). The app shell appears only after the allowlist check in App.jsx.
 */
export function Login({ backend, notice, verifying, onDemo, onLeaveDemo }) {
  const pending = useRef(loadPending()).current;
  const [step, setStep] = useState(pending ? "code" : "email");
  const [email, setEmail] = useState(pending?.email || "");
  const [sentAt, setSentAt] = useState(pending?.sentAt || 0);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [left, setLeft] = useState(() => (pending ? secondsLeft(pending.sentAt) : 0));
  const shake = useAnimationControls();
  const emailRef = useRef(null);
  const demo = DEMO_AVAILABLE && backend.kind === "demo";

  useEffect(() => {
    if (step !== "code") return undefined;
    setLeft(secondsLeft(sentAt));
    const id = setInterval(() => setLeft(secondsLeft(sentAt)), 1000);
    return () => clearInterval(id);
  }, [step, sentAt]);

  // A notice from the gate (signed out for inactivity, access denied, expired link) always returns to step 1.
  useEffect(() => { if (notice) { setStep("email"); setCode(""); } }, [notice]);

  const send = useCallback(async (addr, { resend } = {}) => {
    setError(null);
    setInfo(null);
    setBusy(true);
    let res;
    try { await backend.auth.sendCode(addr); res = { kind: "sent" }; }
    catch (e) { res = classifySendError(e); }
    setBusy(false);
    if (res.kind !== "sent") { setError(res.text); return false; }
    // "wait" = a code for this address was requested moments ago: it is already in the inbox, so treat it as sent.
    const at = res.wait ? Date.now() - (RESEND_SECONDS - res.wait) * 1000 : Date.now();
    setSentAt(at);
    savePending(addr, at);
    setCode("");
    setStep("code");
    if (resend) setInfo(res.wait ? `You can ask for another code in ${res.wait} s.` : "If this email has access, a new code is on its way.");
    return true;
  }, [backend]);

  const submitEmail = (e) => {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!validEmail(addr)) { setError("Enter a valid email address."); emailRef.current?.focus(); return; }
    setEmail(addr);
    if (password && backend.auth.signInWithPassword) {
      setError(null); setInfo(null); setBusy(true);
      backend.auth.signInWithPassword(addr, password)
        .then(() => setPassword(""))
        .catch(() => { setBusy(false); setError("Email or password is not right. Try again, or leave the password empty to get an email code."); });
      return;
    }
    send(addr);
  };

  const verify = async (token) => {
    if (busy || verifying) return;
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await backend.auth.verifyCode(email, token);
      // App.jsx takes it from here (allowlist check, then the app). Keep the busy state until it does.
    } catch (e) {
      setBusy(false);
      setError(verifyErrorText(e));
      setCode("");
      shake.start({ x: [0, -10, 9, -6, 4, 0], transition: { duration: 0.42, ease: "easeOut" } });
    }
  };
  useEffect(() => { if (!verifying) setBusy(false); }, [verifying]);

  const differentEmail = () => {
    clearPending();
    setStep("email");
    setCode("");
    setError(null);
    setInfo(null);
    setTimeout(() => emailRef.current?.focus(), 50);
  };

  const signingIn = busy && step === "code";

  const [showPw, setShowPw] = useState(false);
  const card = useRef(null);
  usePointerLight(card, { tilt: 1.5 });
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  // UI-SPEC E.1 + DESIGN-V7 6.1: get in fast. The owner's video, translated: soft orbs and a glass token drifting
  // behind one card (real glass on desktop, solid on phones), the website's red eyebrow and red full stop.
  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden">
      <AmbientShapes variant="auth" />
      <main className="relative flex flex-1 flex-col items-center px-4 pb-8 pt-[calc(40px+env(safe-area-inset-top))] lg:justify-center lg:py-12">
        <div
          ref={card}
          className="relative w-full max-w-[440px] rounded-sheet bg-surface p-6 shadow-hair-lg glass-blur-lg lg:rounded-hero lg:p-10"
        >
          <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden><span className="pointer-light" /></span>
          <div className="relative">
          <AnimatePresence mode="wait" initial={false}>
            {step === "email" ? (
              <motion.div key="email" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16, ease }}>
                <AppMark size={56} elevated />
                <div className="mt-6 text-eyebrow font-semibold text-tint">DHITI STUDIO</div>
                <h1 className="mt-2 font-display text-display-m text-ink lg:text-display-xl">
                  Sign in to Studio<span className="text-brand" aria-hidden>.</span>
                </h1>
                <p className="mt-3 text-body text-ink-mute">
                  {backend.auth.signInWithPassword ? "Use your password, or leave it empty and we'll email you a code." : "We'll email you a 6-digit code."}
                </p>
                <form onSubmit={submitEmail} className="mt-7 space-y-3" noValidate>
                  <AnimatePresence initial={false}>{notice && !error && <Notice key="notice" tone="info">{notice}</Notice>}</AnimatePresence>
                  <label htmlFor="login-email-input" className="block text-footnote font-semibold text-ink-soft">Email</label>
                  <input
                    id="login-email-input"
                    ref={emailRef}
                    type="email"
                    name="email"
                    autoComplete="email"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    placeholder="Email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); if (error) setError(null); }}
                    className="input !mt-1.5 h-[52px] px-4 text-headline"
                    aria-invalid={!!error || undefined}
                  />
                  {backend.auth.signInWithPassword && (
                    <div className="relative">
                      <input
                        type={showPw ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        placeholder="Password (optional)"
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }}
                        className="input h-[52px] pl-4 pr-12 text-headline"
                        aria-label="Password"
                      />
                      <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"} className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-control text-ink-mute hover:text-ink">
                        {showPw ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                      </button>
                    </div>
                  )}
                  <AnimatePresence initial={false}>{error && <Notice key="err" tone="error">{error}</Notice>}</AnimatePresence>
                  <Button type="submit" variant="primary" size="lg" className="!mt-5 w-full" loading={busy}>
                    {busy ? (password ? "Signing in…" : "Sending…") : (password ? "Sign in" : "Email me a code")}
                  </Button>
                  {DEMO_AVAILABLE && !demo && (
                    <Button type="button" variant="secondary" size="lg" className="w-full" onClick={onDemo}>Explore with sample data</Button>
                  )}
                  {demo && (
                    <p className="text-center text-footnote text-ink-mute">
                      Sample data · the code is 123456{onLeaveDemo && <> · <button type="button" onClick={onLeaveDemo} className="hit font-semibold text-ink underline underline-offset-2">Leave demo</button></>}
                    </p>
                  )}
                </form>
              </motion.div>
            ) : (
              <motion.div key="code" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16, ease }}>
                <AppMark size={56} elevated />
                <div className="mt-6 text-eyebrow font-semibold text-tint">DHITI STUDIO</div>
                <h1 className="mt-2 font-display text-display-m text-ink lg:text-display-l">Check your email</h1>
                <p className="mt-3 text-body text-ink-mute">
                  If <span className="font-semibold text-ink" data-testid="login-email">{email}</span> has access, a 6-digit code is on its way. It works for 10 minutes.
                </p>

                <form className="mt-6" onSubmit={(e) => { e.preventDefault(); if (code.length === CODE_LENGTH) verify(code); }} noValidate>
                  <motion.div animate={shake}>
                    <CodeInput value={code} onChange={(v) => { setCode(v); if (error) setError(null); }} onComplete={verify} disabled={signingIn || verifying} invalid={!!error} />
                  </motion.div>
                  <div className="mt-3 min-h-[44px]">
                    <AnimatePresence mode="wait" initial={false}>
                      {signingIn || verifying ? (
                        <motion.div key="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2 py-2.5 text-callout font-medium text-ink-mute" role="status">
                          <Spinner className="h-4 w-4" /> Signing you in…
                        </motion.div>
                      ) : error ? (
                        <Notice key="err" tone="error">{error}</Notice>
                      ) : info ? (
                        <Notice key="info">{info}</Notice>
                      ) : null}
                    </AnimatePresence>
                  </div>
                  <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">Verify code</button>
                </form>

                <div className="mt-1 flex flex-col items-start gap-1">
                  <Button
                    variant="plain"
                    icon={RotateCw}
                    onClick={() => send(email, { resend: true })}
                    disabled={left > 0 || busy || verifying}
                    aria-live="polite"
                    className={cx("-ml-3", left > 0 && !busy && !verifying && "disabled:!opacity-100 disabled:text-ink-mute")}
                  >
                    {left > 0 ? <span>Resend in <span className="tnum">{mmss}</span></span> : "Resend code"}
                  </Button>
                  <Button variant="plain" icon={ArrowLeft} onClick={differentEmail} disabled={signingIn} className="-ml-3">Use a different email</Button>
                </div>

                {backend.auth.verifyLink && (
                  <form
                    className="mt-6"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const link = new FormData(e.currentTarget).get("link");
                      if (!link || busy || verifying) return;
                      setError(null); setInfo(null); setBusy(true);
                      try { await backend.auth.verifyLink(link); }
                      catch (err) { setBusy(false); setError(err?.message?.startsWith("That does not") ? err.message : verifyErrorText(err)); }
                    }}
                  >
                    <label htmlFor="login-link" className="mb-1.5 block text-footnote text-ink-mute">Got a link instead of a code? Press and hold the link in the email, copy it, and paste it here.</label>
                    <div className="flex gap-2">
                      <input id="login-link" name="link" type="url" inputMode="url" autoComplete="off" placeholder="Paste the link from the email" className="input h-11 min-w-0 flex-1" disabled={signingIn || verifying} />
                      <Button type="submit" variant="secondary" disabled={signingIn || verifying} className="h-11">Sign in</Button>
                    </div>
                  </form>
                )}
                {demo && <p className="mt-4 text-footnote font-semibold text-ink-soft">Sample data · the code is 123456</p>}
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        </div>
        <p className="relative mt-6 flex items-center gap-1.5 text-caption text-ink-mute sm:text-footnote">
          <Lock className="h-3.5 w-3.5 shrink-0" /> Private workspace. Only approved accounts can sign in.
        </p>
      </main>
    </div>
  );
}
