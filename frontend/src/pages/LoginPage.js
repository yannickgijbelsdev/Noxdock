import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../contexts/AuthContext';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Loader2 } from '../lib/icons';
import { api, errText } from '../lib/api';

// Same layout as the Clara and VDC login: rotating brand panel left, form right.
const HIGHLIGHTS = [
  { title: 'One queue for Koodh Support.', text: 'Tickets from Clara, Clara Campaigns and VDC land in one place.' },
  { title: 'Pick up, live.', text: 'Customers chat or call you straight from Clara — in the browser.' },
  { title: 'Rights only when needed.', text: 'Admin rights on a customer for as long as their ticket is open. Logged, every step.' },
  { title: 'Locked down.', text: 'Only over KOODH AUTH VPN, with your own account and mandatory 2FA.' },
];

export const fieldClass = 'h-12 rounded-2xl text-[15px] bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-[#7380b6] focus-visible:border-[#7380b6]';
export const primaryBtn = 'w-full h-12 text-[15px] rounded-2xl bg-[#7380b6] hover:bg-[#5f6ca3] text-white font-semibold';

const swap = {
  initial: { opacity: 0, y: 14, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -10, filter: 'blur(4px)', transition: { duration: 0.2 } },
};

function ErrorNote({ text }) {
  if (!text) return null;
  return <div data-testid="login-error" className="mb-5 rounded-2xl bg-rose-500/10 px-4 py-3 text-sm text-rose-700">{text}</div>;
}

export function AuthFrame({ children }) {
  const [highlight, setHighlight] = useState(0);
  useEffect(() => { const id = setInterval(() => setHighlight((i) => (i + 1) % HIGHLIGHTS.length), 4200); return () => clearInterval(id); }, []);
  const current = HIGHLIGHTS[highlight];
  return (
    <div className="min-h-screen clara-canvas-bg flex items-stretch p-3 sm:p-4" data-testid="login-page">
      <div className="w-full grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-3 sm:gap-4">
        <div className="relative hidden lg:flex flex-col justify-between overflow-hidden rounded-[32px] clara-aurora p-10 xl:p-14">
          <div className="flex items-center gap-3">
            <img src="/koodh-beak.png" alt="" className="h-7 w-auto object-contain" draggable="false" />
            <span className="h-6 w-px bg-zinc-900/15" />
            <span className="font-display text-lg font-bold text-zinc-900 tracking-tight">Noxdock</span>
          </div>
          <div className="max-w-md">
            <AnimatePresence mode="wait">
              <motion.div key={highlight} {...swap}>
                <p className="font-display text-[44px] xl:text-[52px] leading-[1.02] font-semibold tracking-[-0.03em] text-zinc-900">{current.title}</p>
                <p className="mt-4 text-[17px] text-zinc-600 leading-relaxed">{current.text}</p>
              </motion.div>
            </AnimatePresence>
            <div className="mt-8 flex gap-1.5">
              {HIGHLIGHTS.map((_, i) => (
                <button key={i} type="button" onClick={() => setHighlight(i)} aria-label={`Show highlight ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-500 ${i === highlight ? 'w-8 bg-[#7380b6]' : 'w-1.5 bg-[#7380b6]/30 hover:bg-[#7380b6]/60'}`} />
              ))}
            </div>
          </div>
          <p className="text-[12px] text-zinc-500">© {new Date().getFullYear()} Koodh · Koodh Support</p>
          <motion.span aria-hidden="true" className="absolute -right-24 -bottom-24 w-[420px] h-[420px] rounded-full border border-white/50"
            animate={{ scale: [1, 1.06, 1], rotate: [0, 8, 0] }} transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }} />
          <motion.span aria-hidden="true" className="absolute -right-6 -bottom-6 w-[260px] h-[260px] rounded-full border border-white/60"
            animate={{ scale: [1, 1.08, 1] }} transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut', delay: 1 }} />
        </div>
        <div className="flex items-center justify-center rounded-[32px] bg-white/70 backdrop-blur-xl lg:bg-white px-6 py-12 sm:px-12">
          <div className="w-full max-w-[380px]">
            <div className="lg:hidden mb-10 flex items-center gap-3">
              <img src="/koodh-beak.png" alt="" className="h-7 w-auto object-contain" draggable="false" />
              <span className="font-display text-lg font-bold text-zinc-900 tracking-tight">Noxdock</span>
            </div>
            <AnimatePresence mode="wait" initial={false}>{children}</AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

const Title = ({ children, sub }) => (
  <>
    <h1 className="font-display text-[34px] leading-tight font-semibold tracking-[-0.02em] text-zinc-900">{children}</h1>
    <p className="text-zinc-500 mt-1.5 mb-9 text-[15px]">{sub}</p>
  </>
);

export default function LoginPage() {
  const { staff, loading, setStaff } = useAuth();
  const [step, setStep] = useState('login');        // login | mfa | setup | first
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [mfaToken, setMfaToken] = useState('');
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.title = 'Noxdock | Sign in'; }, []);
  useEffect(() => { api.get('/setup').then(({ data }) => data.needed && setStep('first')).catch(() => {}); }, []);

  if (loading) return <div className="min-h-screen clara-canvas-bg flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>;
  if (staff) return <Navigate to="/" replace />;

  const run = async (fn) => { setError(''); setBusy(true); try { await fn(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };

  const login = (e) => { e.preventDefault(); run(async () => {
    const { data } = await api.post('/auth/login', { email, password });
    setMfaToken(data.mfa_token); setCode('');
    if (data.setup_required) { const s = await api.get('/auth/mfa/setup', { params: { token: data.mfa_token } }); setQr(s.data); setStep('setup'); }
    else setStep('mfa');
  }); };
  const verify = (e) => { e.preventDefault(); run(async () => {
    const { data } = await api.post(step === 'setup' ? '/auth/mfa/enable' : '/auth/mfa', { token: mfaToken, code });
    setStaff(data.staff);
  }); };
  const first = (e) => { e.preventDefault(); run(async () => {
    await api.post('/setup', { token: setupToken, email, name, password });
    setStep('login');
  }); };

  const otp = (
    <div className="space-y-2">
      <Label htmlFor="totp" className="text-zinc-700 text-sm font-medium">Authenticator code</Label>
      <Input id="totp" data-testid="otp-input" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} autoFocus
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" required className={`${fieldClass} text-center text-2xl tracking-[0.5em] font-mono`} />
    </div>
  );

  return (
    <AuthFrame>
      {step === 'first' && (
        <motion.div key="first" {...swap}>
          <Title sub="Make the first Noxdock account. You need the setup token from the server.">Set up Noxdock</Title>
          <ErrorNote text={error} />
          <form onSubmit={first} className="space-y-4">
            <Input value={setupToken} onChange={(e) => setSetupToken(e.target.value)} placeholder="Setup token" required className={fieldClass} />
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" required className={fieldClass} />
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@koodh.com" required className={fieldClass} />
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (12+ characters)" required autoComplete="new-password" className={fieldClass} />
            <Button type="submit" disabled={busy} className={`${primaryBtn} mt-2`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create account'}</Button>
          </form>
        </motion.div>
      )}
      {step === 'login' && (
        <motion.div key="login" {...swap}>
          <Title sub="Sign in to Koodh Support.">Welcome back</Title>
          <ErrorNote text={error} />
          <form onSubmit={login} className="space-y-5" data-testid="login-form">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-zinc-700 text-sm font-medium">Email</Label>
              <Input id="email" data-testid="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@koodh.com" required className={fieldClass} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-zinc-700 text-sm font-medium">Password</Label>
              <Input id="password" data-testid="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required className={fieldClass} />
            </div>
            <Button type="submit" data-testid="login-submit" disabled={busy} className={`${primaryBtn} mt-2`}>
              {busy ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Signing in…</> : 'Sign in'}
            </Button>
          </form>
        </motion.div>
      )}
      {step === 'mfa' && (
        <motion.div key="mfa" {...swap}>
          <button onClick={() => { setStep('login'); setError(''); }} className="text-[13px] text-zinc-500 hover:text-zinc-900 mb-8 transition-colors">← Back</button>
          <Title sub="Enter the 6-digit code from your authenticator app.">Two-step check</Title>
          <ErrorNote text={error} />
          <form onSubmit={verify} className="space-y-5">
            {otp}
            <Button type="submit" disabled={busy || code.length !== 6} className={primaryBtn}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify'}</Button>
          </form>
        </motion.div>
      )}
      {step === 'setup' && (
        <motion.div key="setup" {...swap}>
          <Title sub="Noxdock always asks for a second step. Scan the code with your authenticator app (Microsoft Authenticator, 1Password, …).">Set up 2FA</Title>
          <ErrorNote text={error} />
          {qr && (
            <div className="mb-6 flex items-center gap-4">
              <div className="w-36 h-36 rounded-2xl bg-white border border-zinc-200 p-2 [&_svg]:w-full [&_svg]:h-full" dangerouslySetInnerHTML={{ __html: qr.qr_svg }} />
              <div className="min-w-0 text-[12px] text-zinc-500">Can't scan? Enter this key:<p className="mt-1 font-mono text-[12.5px] text-zinc-800 break-all">{qr.secret}</p></div>
            </div>
          )}
          <form onSubmit={verify} className="space-y-5">
            {otp}
            <Button type="submit" disabled={busy || code.length !== 6} className={primaryBtn}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Turn on 2FA and sign in'}</Button>
          </form>
        </motion.div>
      )}
    </AuthFrame>
  );
}

export function InvitePage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (password !== again) { setError('The passwords are not the same'); return; }
    setBusy(true);
    try { await api.post('/staff/invite/accept', { token, password }); navigate('/login'); }
    catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  return (
    <AuthFrame>
      <motion.div key="invite" {...swap}>
        <Title sub="Choose a password. After that you sign in and set up 2FA.">Welcome to Noxdock</Title>
        <ErrorNote text={error} />
        <form onSubmit={submit} className="space-y-4">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password (12+ characters)" required autoComplete="new-password" className={fieldClass} />
          <Input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Once more" required autoComplete="new-password" className={fieldClass} />
          <Button type="submit" disabled={busy} className={`${primaryBtn} mt-2`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save password'}</Button>
        </form>
      </motion.div>
    </AuthFrame>
  );
}
