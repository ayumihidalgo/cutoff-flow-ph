'use client';

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

type Mode = 'login' | 'signup' | 'forgot' | 'reset';
const TITLES: Record<Mode, [string, string]> = {
  login: ['Welcome back', 'Sign in to your CutoffFlow PH planner.'],
  signup: ['Create your account', 'Your data stays private to you.'],
  forgot: ['Reset your password', 'We’ll email you a reset link.'],
  reset: ['Choose a new password', 'Use at least 10 characters.'],
};

export default function Auth({ recovery, onDone }: { recovery: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(recovery ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const fails = useRef(0);
  const lock = useRef(0);

  useEffect(() => { if (recovery) setMode('reset'); }, [recovery]);
  const go = (m: Mode) => { setMode(m); setMsg(''); setOk(''); setPw(''); setPw2(''); setShow(false); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setOk('');
    if (Date.now() < lock.current) return setMsg(`Too many attempts. Try again in ${Math.ceil((lock.current - Date.now()) / 1000)}s.`);
    const needsNew = mode === 'signup' || mode === 'reset';
    if (needsNew && pw.length < 10) return setMsg('Use at least 10 characters.');
    if (needsNew && pw !== pw2) return setMsg('Passwords don’t match.');
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
        if (error) {
          setPw('');
          if (++fails.current >= 5) { fails.current = 0; lock.current = Date.now() + 30000; setMsg('Too many attempts. Locked for 30 seconds.'); }
          else setMsg(/confirm/i.test(error.message) ? 'Please confirm your email first. Check your inbox.' : 'Email or password is incorrect.');
        }
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: window.location.origin } });
        if (error) setMsg(error.message);
        else if (!data.session) { setOk('Check your email to confirm your account, then sign in.'); setPw(''); setPw2(''); }
      } else if (mode === 'forgot') {
        await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        setOk('If that email has an account, a reset link is on its way.');
      } else {
        const { error } = await supabase.auth.updateUser({ password: pw });
        if (error) setMsg(error.message); else onDone();
      }
    } finally { setBusy(false); }
  };

  const [title, sub] = TITLES[mode];
  const pwInput = (label: string, v: string, set: (s: string) => void, auto: string) => (
    <label className="field">{label}
      <span className="pw">
        <input type={show ? 'text' : 'password'} value={v} onChange={(e) => set(e.target.value)} autoComplete={auto} minLength={mode === 'login' ? undefined : 10} required />
        <button type="button" className="ib" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
      </span>
    </label>
  );

  return (
    <main className="auth">
      <form className="card" onSubmit={submit} style={{ gridTemplateColumns: '1fr', margin: 0 }}>
        <div className="logo-mark" aria-hidden="true">💸</div>
        <div><h1 style={{ fontSize: '1.6rem' }}>{title}</h1><p className="soft" style={{ margin: '4px 0 0', fontSize: '.9rem' }}>{sub}</p></div>
        {mode !== 'reset' && (
          <label className="field">Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" required />
          </label>
        )}
        {mode === 'login' && pwInput('Password', pw, setPw, 'current-password')}
        {(mode === 'signup' || mode === 'reset') && <>{pwInput('Password', pw, setPw, 'new-password')}{pwInput('Confirm password', pw2, setPw2, 'new-password')}</>}
        <p className="err" role="alert">{msg}</p>
        {ok && <p className="tiny" style={{ margin: 0, fontWeight: 600 }} role="status">{ok}</p>}
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'One moment…' : { login: 'Sign in', signup: 'Create account', forgot: 'Send reset link', reset: 'Save new password' }[mode]}
        </button>
        <div className="tiny soft" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          {mode === 'login' && <><button type="button" className="ib" onClick={() => go('signup')}>Create account</button><button type="button" className="ib" onClick={() => go('forgot')}>Forgot password?</button></>}
          {mode !== 'login' && mode !== 'reset' && <button type="button" className="ib" onClick={() => go('login')}>Back to sign in</button>}
        </div>
      </form>
    </main>
  );
}
