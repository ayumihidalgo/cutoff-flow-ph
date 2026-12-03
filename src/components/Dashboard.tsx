'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import Assistant from '@/components/Assistant';
import { buildSnapshot } from '@/lib/snapshot';
import { CashLine, Donut } from '@/components/Charts';
import { SETTING_KEYS, type Proposal } from '@/lib/proposal';
import {
  BudgetSettings, CATS, CatKey, Cutoff, DebtItem, Expense, ExtraIncome, Goal,
  buildPlan, daysBetween, fmtDate, n, php, toISO,
} from '@/lib/plan';

const TABS = [
  ['overview', 'Overview', '📊'], ['expenses', 'Expenses', '🧾'], ['bills', 'Bills & debts', '💳'],
  ['planner', 'Planner', '🗓️'], ['savings', 'Savings', '🌸'], ['settings', 'Settings', '⚙️'],
] as const;
type Tab = (typeof TABS)[number][0];

const Row = ({ l, v, c = '' }: { l: React.ReactNode; v: React.ReactNode; c?: string }) => (
  <div className={`row ${c}`}><span>{l}</span><b>{v}</b></div>
);
const Bar = ({ a, b }: { a: number; b: number }) => (
  <div className={`bar ${a > b ? 'over' : ''}`}><i style={{ width: `${b ? Math.min(100, (a / b) * 100) : a ? 100 : 0}%` }} /></div>
);
const Del = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <button className="ib" aria-label={label} onClick={onClick}>🗑</button>
);

const SHORT: Record<string, string> = { overview: 'Home', expenses: 'Spend', bills: 'Bills', planner: 'Plan', savings: 'Save', settings: 'Settings' };
const DONUT = ['#f27a9d', '#f7d070', '#8fd3b6', '#b9a7f0'];
const Empty = ({ emoji, title, text, action }: { emoji: string; title: string; text: string; action?: { label: string; onClick: () => void } }) => (
  <div className="empty"><div className="empty-ico" aria-hidden="true">{emoji}</div><b>{title}</b><p>{text}</p>{action && <button className="btn" onClick={action.onClick}>{action.label}</button>}</div>
);
const focusId = (id: string) => { const el = document.getElementById(id); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => el?.focus({ preventScroll: true }), 250); };
// spreadsheet apps treat cells starting with = + - @ as formulas, so those get a leading apostrophe
const csvCell = (v: unknown) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const download = (name: string, text: string, mime: string) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const SORT: Record<string, (a: any, b: any) => number> = { // eslint-disable-line @typescript-eslint/no-explicit-any
  expenses: (a, b) => b.spent_on.localeCompare(a.spent_on), debts: (a, b) => a.due_date.localeCompare(b.due_date),
  extra_income: (a, b) => a.received_on.localeCompare(b.received_on),
};

function Money({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <label className="field">{label}
      <input type="number" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)}
        onBlur={() => { const x = parseFloat(v); if (!isNaN(x) && x !== value) onCommit(x); else setV(String(value)); }} />
    </label>
  );
}

export default function Dashboard({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [s, setS] = useState<BudgetSettings | null>(null);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [extras, setExtras] = useState<ExtraIncome[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ m: string; undo?: () => void } | null>(null);
  const tRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const roadRef = useRef<HTMLDivElement>(null);
  const [theme, setThemeState] = useState<'auto' | 'light' | 'dark'>('auto');
  const [name, setName] = useState('');
  const [qa, setQa] = useState(false);
  const [fq, setFq] = useState('');
  const [fcat, setFcat] = useState<'all' | CatKey>('all');
  const [showN, setShowN] = useState(20);
  const [tab, setTab] = useState<Tab>('overview');
  const [menu, setMenu] = useState(false);
  const [chat, setChat] = useState(false);
  const [idle, setIdle] = useState(10);
  const [today] = useState(() => toISO(new Date()));
  const [cat, setCat] = useState<CatKey>('household');
  const [ef, setEf] = useState({ amount: '', note: '', date: today });
  const [bf, setBf] = useState({ title: '', due: today, amount: '', buffer: '', kind: 'debt' as 'debt' | 'bill' });
  const [xf, setXf] = useState({ date: today, amount: '', source: '' });
  const [gf, setGf] = useState({ name: '', target: '' });

  const say = (m: string, undo?: () => void) => {
    clearTimeout(tRef.current); setToast({ m, undo });
    tRef.current = setTimeout(() => setToast(null), undo ? 6000 : 2200);
  };
  const go = (k: Tab) => { window.location.hash = k; setMenu(false); };

  // remembered preferences (this device only)
  useEffect(() => {
    try {
      const t = localStorage.getItem('cf-theme'); if (t === 'light' || t === 'dark') setThemeState(t);
      setName((localStorage.getItem('cf-name') ?? '').slice(0, 24));
    } catch { /* storage can be blocked; defaults are fine */ }
  }, []);
  const setTheme = (t: 'auto' | 'light' | 'dark') => {
    setThemeState(t);
    if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
    try { if (t === 'auto') localStorage.removeItem('cf-theme'); else localStorage.setItem('cf-theme', t); } catch { /* ignore */ }
  };
  const saveName = (v: string) => { const x = v.trim().slice(0, 24); setName(x); try { localStorage.setItem('cf-name', x); } catch { /* ignore */ } };

  // quick-add sheet: Escape closes it
  useEffect(() => {
    if (!qa) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setQa(false);
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [qa]);

  // tabs live in the URL hash so Back/Forward move between tabs
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1);
      setTab((TABS.find((t) => t[0] === h)?.[0] ?? 'overview') as Tab);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  // mobile drawer: Escape closes it, page doesn't scroll behind it, and it resets when the sidebar becomes permanent
  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    const size = () => window.innerWidth >= 1000 && setMenu(false);
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key); window.addEventListener('resize', size);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', key); window.removeEventListener('resize', size); };
  }, [menu]);

  // sign out after inactivity
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const reset = () => { clearTimeout(t); t = setTimeout(onSignOut, idle * 60000); };
    reset();
    const evs = ['pointerdown', 'keydown'];
    evs.forEach((e) => window.addEventListener(e, reset));
    return () => { clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [idle, onSignOut]);

  const load = useCallback(async () => {
    setLoading(true);
    let { data: st, error: e1 } = await supabase.from('budget_settings').select('*').maybeSingle();
    if (!e1 && !st) ({ data: st, error: e1 } = await supabase.from('budget_settings').insert({}).select().single());
    const [d, x, i, g] = await Promise.all([
      supabase.from('debts').select('*').order('due_date'),
      supabase.from('expenses').select('*').order('spent_on', { ascending: false }),
      supabase.from('extra_income').select('*').order('received_on'),
      supabase.from('goals').select('*').order('created_at' as never, { ascending: true }),
    ]);
    const err = e1 || d.error || x.error || i.error || g.error;
    if (err) setError(err.message);
    else { setError(''); setS(st); setDebts(d.data ?? []); setExpenses(x.data ?? []); setExtras(i.data ?? []); setGoals(g.data ?? []); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const plan = useMemo(() => (s ? buildPlan(s, debts, expenses, extras, today) : null), [s, debts, expenses, extras, today]);

  // bring the current cutoff into view when the roadmap opens (only if it is off-screen)
  useEffect(() => {
    if (tab !== 'overview' || loading) return;
    const el = roadRef.current, card = el?.querySelector<HTMLElement>('[data-now]');
    if (!el || !card) return;
    const er = el.getBoundingClientRect(), r = card.getBoundingClientRect();
    if (r.right > er.right || r.left < er.left) el.scrollTo({ left: Math.max(0, r.left - er.left + el.scrollLeft - 12) });
  }, [tab, loading, plan?.currentIdx]);

  const setSetting = async (f: keyof BudgetSettings, v: number | string) => {
    if (!s) return;
    setS({ ...s, [f]: v });
    await supabase.from('budget_settings').update({ [f]: v, updated_at: new Date().toISOString() }).eq('id', s.id);
  };
  const togglePaid = async (d: DebtItem) => {
    setDebts((p) => p.map((x) => (x.id === d.id ? { ...x, is_paid: !d.is_paid } : x)));
    if (!d.is_paid) say(`Paid ${d.title} 🎉`);
    await supabase.from('debts').update({ is_paid: !d.is_paid }).eq('id', d.id);
  };
  const remove = async (table: string, row: { id: string }, set: React.Dispatch<React.SetStateAction<any[]>>, what = 'Item') => { // eslint-disable-line @typescript-eslint/no-explicit-any
    set((p) => p.filter((x) => x.id !== row.id));
    const { error: er } = await supabase.from(table).delete().eq('id', row.id);
    if (er) { set((p) => [...p, row]); return say('Could not delete that'); }
    say(`${what} deleted`, async () => {
      const { error: e2 } = await supabase.from(table).insert(row);
      if (e2) return say('Could not restore it');
      set((p) => (SORT[table] ? [...p, row].sort(SORT[table]) : [...p, row]));
      say('Restored ✨');
    });
  };
  // The assistant only PROPOSES; this runs when the user taps Apply, with their own signed-in session.
  const applyProposal = async (p: Proposal): Promise<{ ok: boolean; note: string }> => {
    if (!s) return { ok: false, note: 'Your plan is still loading. Try again in a moment.' };
    const done: string[] = [], failed: string[] = [], skipped: string[] = [];
    const entries = Object.entries(p.settings ?? {});
    if (entries.length) {
      const { error: er } = await supabase.from('budget_settings').update({ ...p.settings, updated_at: new Date().toISOString() }).eq('id', s.id);
      if (er) failed.push('settings'); else { setS((cur) => (cur ? { ...cur, ...p.settings } : cur)); done.push(`${entries.length} setting${entries.length > 1 ? 's' : ''} updated`); }
    }
    if (p.bills?.length) {
      const have = new Set(debts.map((d) => `${d.title.trim().toLowerCase()}|${d.due_date}`));
      const rows = p.bills.filter((b) => !have.has(`${b.title.trim().toLowerCase()}|${b.due_date}`));
      if (p.bills.length > rows.length) skipped.push(`${p.bills.length - rows.length} bill${p.bills.length - rows.length > 1 ? 's' : ''} already there`);
      if (rows.length) {
        const { data, error: er } = await supabase.from('debts').insert(rows).select();
        if (er || !data) failed.push('bills'); else { setDebts((cur) => [...cur, ...data].sort((a, b) => a.due_date.localeCompare(b.due_date))); done.push(`${rows.length} bill${rows.length > 1 ? 's' : ''} added`); }
      }
    }
    if (p.income?.length) {
      const have = new Set(extras.map((x) => `${x.received_on}|${n(x.amount)}|${(x.source ?? '').toLowerCase()}`));
      const rows = p.income.filter((x) => !have.has(`${x.received_on}|${x.amount}|${x.source.toLowerCase()}`));
      if (p.income.length > rows.length) skipped.push('some income already there');
      if (rows.length) {
        const { data, error: er } = await supabase.from('extra_income').insert(rows).select();
        if (er || !data) failed.push('extra income'); else { setExtras((cur) => [...cur, ...data].sort((a, b) => a.received_on.localeCompare(b.received_on))); done.push(`${rows.length} income entr${rows.length > 1 ? 'ies' : 'y'} added`); }
      }
    }
    if (p.goals?.length) {
      const have = new Set(goals.map((g) => g.name.trim().toLowerCase()));
      const rows = p.goals.filter((g) => !have.has(g.name.trim().toLowerCase()));
      if (p.goals.length > rows.length) skipped.push('some goals already there');
      if (rows.length) {
        const { data, error: er } = await supabase.from('goals').insert(rows).select();
        if (er || !data) failed.push('goals'); else { setGoals((cur) => [...cur, ...data]); done.push(`${rows.length} goal${rows.length > 1 ? 's' : ''} added`); }
      }
    }
    if (done.length) say('Plan updated ✨');
    const note = [done.join(', '), skipped.length ? `Skipped: ${skipped.join(', ')}.` : ''].filter(Boolean).join('. ');
    if (failed.length) return { ok: false, note: `${done.length ? done.join(', ') + '. ' : ''}Could not save: ${failed.join(', ')}. You can tap Try again (items already saved won’t be duplicated).` };
    return { ok: true, note: note || 'Everything was already up to date.' };
  };
  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: er } = await supabase.from('expenses').insert({ spent_on: ef.date, category: cat, amount: parseFloat(ef.amount), note: ef.note || null }).select().single();
    if (er || !data) { say('Could not save that expense'); return false; }
    setExpenses((p) => [data, ...p].sort((a, b) => b.spent_on.localeCompare(a.spent_on)));
    setEf({ ...ef, amount: '', note: '' }); say('Logged 🧾'); return true;
  };
  const addBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: er } = await supabase.from('debts').insert({
      title: bf.title, due_date: bf.due, amount: parseFloat(bf.amount), unposted_buffer: parseFloat(bf.buffer) || 0, kind: bf.kind,
    }).select().single();
    if (er || !data) return say('Could not save that bill');
    setDebts((p) => [...p, data].sort((a, b) => a.due_date.localeCompare(b.due_date)));
    setBf({ ...bf, title: '', amount: '', buffer: '' }); say('Added to your plan ✨');
  };
  const addExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: er } = await supabase.from('extra_income').insert({ received_on: xf.date, amount: parseFloat(xf.amount), source: xf.source }).select().single();
    if (er || !data) return say('Could not save that income');
    setExtras((p) => [...p, data].sort((a, b) => a.received_on.localeCompare(b.received_on)));
    setXf({ ...xf, amount: '', source: '' }); say('Income added 💰');
  };
  const addGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: er } = await supabase.from('goals').insert({ name: gf.name, target: parseFloat(gf.target) }).select().single();
    if (er || !data) return say('Could not save that goal');
    setGoals((p) => [...p, data]); setGf({ name: '', target: '' });
  };
  const topUp = async (g: Goal, amt: number) => {
    const saved = n(g.saved) + amt;
    setGoals((p) => p.map((x) => (x.id === g.id ? { ...x, saved } : x)));
    say(`Saved ${php(amt)} 🌸`);
    await supabase.from('goals').update({ saved }).eq('id', g.id);
  };

  if (error)
    return (
      <main className="auth"><div className="card" style={{ maxWidth: 440, display: 'grid', gap: 10 }}>
        <h2>Can’t load your data</h2><p className="soft" style={{ fontSize: '.9rem', margin: 0 }}>{error}</p>
        <p style={{ fontSize: '.9rem', margin: 0 }}>Run the latest <code>supabase_setup.sql</code> in the Supabase SQL Editor, then try again.</p>
        <button className="btn" onClick={load}>Try again</button>
      </div></main>
    );
  if (loading || !s || !plan) return (
    <main className="skel-page" aria-busy="true" aria-label="Loading your plan">
      <div className="skel hero-s" /><div className="g3"><div className="skel" /><div className="skel" /><div className="skel" /></div><div className="skel tall" />
      <p className="soft tiny" style={{ textAlign: 'center' }}>Counting your coins…</p>
    </main>
  );

  const blank: Cutoff = { date: today, start: today, end: today, status: 'current', budget: { household: 0, transpo: 0, treats: 0, other: 0 }, actual: { household: 0, transpo: 0, treats: 0, other: 0 }, spend: 0, borrowed: 0, repaid: 0, endWallet: 0 };
  const cur = plan.cuts[plan.currentIdx] ?? blank;
  const unpaid = debts.filter((d) => !d.is_paid);
  const next = unpaid[0];
  const debtsOnly = debts.filter((d) => d.kind === 'debt');
  const tot = (d: DebtItem) => n(d.amount) + n(d.unposted_buffer);
  const debtTotal = debtsOnly.reduce((t, d) => t + tot(d), 0);
  const debtPaid = debtsOnly.filter((d) => d.is_paid).reduce((t, d) => t + tot(d), 0);
  const lastDebt = [...debtsOnly].reverse().find((d) => !d.is_paid);
  const floatNow = plan.floats.reduce((t, f) => t + f.amount, 0);
  const remaining = CATS.reduce((t, c) => t + Math.max(0, cur.budget[c.key] - cur.actual[c.key]), 0);
  const daysLeft = Math.max(1, daysBetween(today, cur.end));
  const safe = Math.max(0, plan.lowest?.amount ?? 0);
  const fits = debts.filter((d) => !d.is_paid && d.kind === 'debt' && tot(d) <= safe).sort((a, b) => tot(b) - tot(a))[0];
  const src = (d: DebtItem) => (plan.fundedBy[d.id] >= 0 ? `${fmtDate(plan.cuts[plan.fundedBy[d.id]].date)} cutoff` : 'cash on hand');
  const [mood, label, msg] = plan.shortfalls.length
    ? ['😰', 'Needs attention', `Heads up! You’re ${php(plan.shortfalls[0].amount)} short on ${fmtDate(plan.shortfalls[0].date)}.`]
    : floatNow > 0 ? ['😅', 'Tight but doable', `I’ll float ${php(floatNow)} from savings and pay it back on payday.`]
    : ['🥰', 'On track', `Every bill is covered with ${php(safe)} to spare. Proud of you!`];
  const fresh = n(s.salary_per_cutoff) === 0 && debts.length === 0;
  const spentNow = CATS.reduce((t, c) => t + cur.actual[c.key], 0);
  const budgetNow = CATS.reduce((t, c) => t + cur.budget[c.key], 0);
  const totalDays = Math.max(1, daysBetween(cur.start, cur.end));
  const elapsed = Math.min(totalDays, Math.max(1, daysBetween(cur.start, today) + 1));
  const perDay = spentNow / elapsed, pace = perDay * totalDays;
  const prevCut = plan.cuts[plan.currentIdx - 1];
  const prevSpent = prevCut ? CATS.reduce((t, c) => t + prevCut.actual[c.key], 0) : 0;
  const topCat = [...CATS].sort((a, b) => cur.actual[b.key] - cur.actual[a.key])[0];
  const alerts = CATS.filter((c) => cur.budget[c.key] > 0 && cur.actual[c.key] / cur.budget[c.key] >= 0.8)
    .map((c) => ({ c, pct: Math.round((cur.actual[c.key] / cur.budget[c.key]) * 100) }));
  const upcoming = unpaid.slice(0, 4);
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const goalRate = plan.cuts.length ? plan.netNew / plan.cuts.length : 0;
  const q = fq.trim().toLowerCase();
  const filtered = expenses.filter((x) => (fcat === 'all' || x.category === fcat) && (!q || (x.note || CATS.find((k) => k.key === x.category)!.label).toLowerCase().includes(q)));
  const exportExpenses = () => {
    download(`cutoffflow-expenses-${today}.csv`, ['date,category,amount,note', ...expenses.map((x) => [x.spent_on, x.category, n(x.amount), x.note].map(csvCell).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
    say('Expenses exported ⬇');
  };
  const exportBills = () => {
    download(`cutoffflow-bills-${today}.csv`, ['title,type,due_date,amount,unposted_buffer,paid', ...debts.map((d) => [d.title, d.kind, d.due_date, n(d.amount), n(d.unposted_buffer), d.is_paid ? 'yes' : 'no'].map(csvCell).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
    say('Bills exported ⬇');
  };
  const exportAll = () => {
    download(`cutoffflow-backup-${today}.json`, JSON.stringify({ exportedOn: today, settings: s, debts, expenses, extraIncome: extras, goals }, null, 2), 'application/json');
    say('Backup saved ⬇');
  };

  return (
    <div className="shell">
      <header className="mbar">
        <button className="ib menu-btn" aria-label="Open menu" aria-expanded={menu} aria-controls="sidebar" onClick={() => setMenu(true)}>☰</button>
        <div className="logo">💸 CutoffFlow PH</div>
      </header>
      {menu && <div className="scrim" onClick={() => setMenu(false)} aria-hidden="true" />}
      <aside id="sidebar" className={`side ${menu ? 'open' : ''}`} aria-label="Sidebar">
        <div className="logo"><span>💸 CutoffFlow PH</span><button className="ib side-close" aria-label="Close menu" onClick={() => setMenu(false)}>✕</button></div>
        <nav className="nav" aria-label="Main">
          {TABS.map(([k, l, ic]) => (
            <button key={k} className="nav-link" aria-current={tab === k ? 'page' : undefined} onClick={() => { window.location.hash = k; setMenu(false); }}><i aria-hidden="true">{ic}</i>{l}</button>
          ))}
        </nav>
        <button className="btn qa-btn" onClick={() => { setQa(true); setMenu(false); }}>＋ Quick add expense</button>
        <button className="nav-link ai-link" onClick={() => { setChat(true); setMenu(false); }}><i aria-hidden="true">✨</i>Ask assistant</button>
        <div className="side-foot">
          <div className="who">Signed in as<br /><b>{email}</b></div>
          <button className="btn ghost" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <div className="wrap">

      {tab === 'overview' && (
        <section className="sec">
          {fresh && <div className="card cream"><h2>Welcome! Let’s set up your plan</h2><p className="soft" style={{ fontSize: '.9rem', margin: '6px 0 12px' }}>Open <b>Settings</b> to add your salary, paydays and balances, then add your bills and debts under <b>Bills &amp; debts</b>.</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn" onClick={() => go('settings')}>⚙️ Open Settings</button><button className="btn ghost" onClick={() => go('bills')}>💳 Add bills</button></div></div>}
          <div className="greet"><div><h2>{hello}{name ? `, ${name}` : ''} 👋</h2><span className="tiny soft">{new Date(today + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })} · {fmtDate(cur.start)} – {fmtDate(cur.end)} cutoff, {daysLeft} day{daysLeft > 1 ? 's' : ''} to go</span></div><button className="btn" onClick={() => setQa(true)}>＋ Quick add</button></div>
          <header className="hero">
            <div><span className="pill">{mood} {label}</span><h1>Your cutoff plan</h1><p>{msg}</p></div>
            <div className="glass"><small>You’ll have by {fmtDate(s.plan_end)}</small><b>{php(plan.reserves + plan.netNew)}</b><small>{php(plan.reserves)} locked + {php(plan.netNew)} new savings</small></div>
          </header>
          <div className="g3">
            <div className="card blue"><div className="lbl">Next up</div>
              {next ? <><div className="num big">{next.title}</div>
                <div style={{ fontWeight: 600, fontSize: '.9rem' }}>{php(tot(next))} · {next.due_date < today ? `${daysBetween(next.due_date, today)} days overdue` : next.due_date === today ? 'due today' : `due in ${daysBetween(today, next.due_date)} days`}</div>
                <div className="tiny soft">Funded by {src(next)}</div></> : <div className="num big">Nothing due 🎉</div>}
            </div>
            <div className="card mint"><div className="lbl">Safe to spend today</div><div className="num big">{php(remaining / daysLeft)}</div><div className="tiny soft">{php(remaining)} left over {daysLeft} day{daysLeft > 1 ? 's' : ''}</div></div>
            <div className="card lilac"><div className="lbl">Debt-free date</div>
              <div className="num big">{lastDebt ? `${fmtDate(lastDebt.due_date)}, ${lastDebt.due_date.slice(0, 4)}` : 'You did it! 🎉'}</div>
              <div className="bar"><i style={{ width: `${debtTotal ? (debtPaid / debtTotal) * 100 : 100}%` }} /></div>
              <div className="tiny soft">{php(debtPaid)} of {php(debtTotal)} debt paid</div></div>
          </div>
          {(plan.shortfalls.length > 0 || plan.floats.length > 0) && (
            <div className="card cream"><h2 style={{ marginBottom: 8 }}>Plan notes</h2>
              {plan.shortfalls.map((x, i) => <p key={i} style={{ fontSize: '.88rem', margin: '4px 0' }}><b>{fmtDate(x.date)} · {x.title}</b> is {php(x.amount)} short even after the float. Trim about {php(x.fix)} from each cutoff before then, add income, or move the due date.</p>)}
              {plan.floats.map((f, i) => <p key={i} style={{ fontSize: '.88rem', margin: '4px 0' }}>💸 On <b>{fmtDate(f.date)}</b> borrow {php(f.amount)} from Bank 2 savings{f.repayDate ? `, repaid ${fmtDate(f.repayDate)}` : ''}.</p>)}
            </div>
          )}
          {alerts.length > 0 && (
            <div className="card pink"><h2 style={{ marginBottom: 8 }}>Spending heads-up</h2>
              {alerts.map(({ c, pct }) => <p key={c.key} style={{ fontSize: '.88rem', margin: '4px 0' }}>{c.emoji} <b>{c.label}</b> is at {pct}% of this cutoff’s budget ({php(cur.actual[c.key])} of {php(cur.budget[c.key])}){pct > 100 ? ', so you’re over by ' + php(cur.actual[c.key] - cur.budget[c.key]) + '.' : '.'}</p>)}
            </div>
          )}
          <div className="g2">
            <div className="card"><h2>Cash outlook</h2><p className="tiny soft" style={{ margin: '2px 0 8px' }}>Where your wallet lands after every cutoff</p>
              <CashLine points={plan.cuts.map((c) => ({ date: c.date, value: c.endWallet }))} nowIdx={plan.currentIdx} /></div>
            <div className="card"><h2>Coming up</h2><p className="tiny soft" style={{ margin: '2px 0 6px' }}>Your next unpaid bills and debts</p>
              {upcoming.length === 0 && <Empty emoji="🎉" title="Nothing due" text="Every bill and debt is paid. Add a new one whenever you need to." action={{ label: 'Add a bill', onClick: () => go('bills') }} />}
              {upcoming.map((d) => { const dd = daysBetween(today, d.due_date); return (
                <div key={d.id} className="item"><span>{d.kind === 'debt' ? '💳' : '🧾'}</span><div className="grow"><b>{d.title}</b><span className="tiny soft">{fmtDate(d.due_date)} · from {src(d)}</span></div>
                  <span className={`chip ${dd < 0 ? 'late' : ''}`}>{dd < 0 ? `${-dd}d overdue` : dd === 0 ? 'today' : `in ${dd}d`}</span><b>−{php(tot(d))}</b></div>); })}
            </div>
          </div>
          <div><h2 style={{ marginBottom: 8 }}>Cutoff roadmap</h2>
            <div className="road" ref={roadRef}>
              <div className="card sm cream"><div className="num" style={{ fontSize: '1.05rem' }}>Starting cash</div>
                <Row l="In hand today" v={php(n(s.cash_on_hand))} />
                {debts.filter((d) => plan.fundedBy[d.id] === -1).map((d) => <Row key={d.id} l={d.title} v={`−${php(tot(d))}`} c={`t ${d.is_paid ? 'paid' : ''}`} />)}
              </div>
              {plan.cuts.map((c, i) => (
                <div key={c.date} data-now={i === plan.currentIdx ? '' : undefined} className={`card sm ${c.endWallet < 0 ? 'pink' : c.borrowed > 0 ? 'cream' : 'mint'} ${i === plan.currentIdx ? 'now' : ''}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><div className="num" style={{ fontSize: '1.05rem' }}>{fmtDate(c.date)} cutoff</div>{i === plan.currentIdx && <span className="chip">📍 now</span>}</div>
                  <Row l="Salary" v={`+${php(n(s.salary_per_cutoff))}`} />
                  {extras.filter((x) => plan.cutOf(x.received_on) === i && x.received_on < s.plan_end).map((x) => <Row key={x.id} l={x.source} v={`+${php(n(x.amount))}`} />)}
                  <Row l={c.status === 'future' ? 'Spending plan' : 'Spending (plan or actual)'} v={`−${php(c.spend)}`} />
                  {c.repaid > 0 && <Row l="Savings float repaid" v={`−${php(c.repaid)}`} />}
                  {debts.filter((d) => plan.fundedBy[d.id] === i).map((d) => <Row key={d.id} l={<>{d.title} <span className="tiny">({fmtDate(d.due_date)})</span></>} v={`−${php(tot(d))}`} c={`t ${d.is_paid ? 'paid' : ''}`} />)}
                  {c.borrowed > 0 && <Row l="Float from savings" v={`+${php(c.borrowed)}`} />}
                  <div className="row t"><span>Left after</span><b className={c.endWallet < 0 ? 'neg' : 'pos'}>{php(c.endWallet)}</b></div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {tab === 'expenses' && (
        <section className="sec">
          <div className="g2">
            <div className="card">
              <h2>Spending this cutoff <span className="tiny soft">{fmtDate(cur.start)} – {fmtDate(cur.end)}</span></h2>
              <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
                {CATS.map((c) => (
                  <div key={c.key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: '.88rem', fontWeight: 600 }}><span>{c.emoji} {c.label}</span><span className={cur.actual[c.key] > cur.budget[c.key] ? 'neg' : ''}>{php(cur.actual[c.key])} / {php(cur.budget[c.key])}</span></div>
                    <Bar a={cur.actual[c.key]} b={cur.budget[c.key]} />
                  </div>
                ))}
              </div>
              <form onSubmit={addExpense}>
                <div className="full chips">{CATS.map((c) => <button type="button" key={c.key} className={`chip ${cat === c.key ? 'on' : ''}`} aria-pressed={cat === c.key} onClick={() => setCat(c.key)}>{c.emoji} {c.label}</button>)}</div>
                <input className="inp" type="number" step="0.01" min="0.01" placeholder="₱ Amount" id="exp-amount" aria-label="Amount" required value={ef.amount} onChange={(e) => setEf({ ...ef, amount: e.target.value })} />
                <input className="inp" type="date" aria-label="Date" required value={ef.date} onChange={(e) => setEf({ ...ef, date: e.target.value })} />
                <input className="inp full" placeholder="What for?" aria-label="Note" value={ef.note} onChange={(e) => setEf({ ...ef, note: e.target.value })} />
                <button className="btn full" type="submit">+ Log it</button>
              </form>
            </div>
            <div className="card"><h2>Spending by cutoff</h2><p className="tiny soft" style={{ margin: '2px 0 10px' }}>Actual vs budget for every cutoff</p>
              <div style={{ display: 'grid', gap: 10 }}>
                {plan.cuts.map((c) => {
                  const a = CATS.reduce((t, k) => t + c.actual[k.key], 0), b = CATS.reduce((t, k) => t + c.budget[k.key], 0);
                  return <div key={c.date}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: '.85rem', fontWeight: 600 }}><span>{fmtDate(c.date)} cutoff <span className="tiny soft">{c.status === 'future' ? 'upcoming' : c.status === 'current' ? 'now' : 'closed'}</span></span><span className={a > b ? 'neg' : ''}>{php(a)} / {php(b)}</span></div><Bar a={a} b={b} /></div>;
                })}
              </div>
            </div>
          </div>
          <div className="g2">
            <div className="card"><h2>Where it went</h2><p className="tiny soft" style={{ margin: '2px 0 10px' }}>This cutoff · {fmtDate(cur.start)} – {fmtDate(cur.end)}</p>
              <Donut label="Spent" total={spentNow} parts={CATS.map((c, i) => ({ key: c.key, label: c.label, emoji: c.emoji, value: cur.actual[c.key], color: DONUT[i % DONUT.length] }))} /></div>
            <div className="card"><h2>Insights</h2>
              {spentNow === 0 ? <Empty emoji="💡" title="Insights unlock as you log" text="Log a few expenses and you’ll see your daily average, your pace and how this cutoff compares to the last one." action={{ label: 'Log an expense', onClick: () => focusId('exp-amount') }} /> : (
                <div className="insights">
                  <Row l="Daily average" v={`${php(perDay)} · ${elapsed} day${elapsed > 1 ? 's' : ''}`} />
                  <Row l={`Pace by ${fmtDate(cur.end)}`} v={<span className={budgetNow > 0 && pace > budgetNow ? 'neg' : 'pos'}>{php(pace)}</span>} />
                  <Row l="Budget for this cutoff" v={php(budgetNow)} />
                  <Row l="Biggest category" v={`${topCat.emoji} ${topCat.label}`} />
                  {prevCut && (prevSpent > 0 || spentNow > 0) && <Row l="vs previous cutoff" v={<span className={spentNow > prevSpent ? 'neg' : 'pos'}>{spentNow > prevSpent ? '▲' : '▼'} {php(Math.abs(spentNow - prevSpent))} {spentNow > prevSpent ? 'more' : 'less'}</span>} />}
                  <p className="tiny soft" style={{ margin: '10px 0 0' }}>{budgetNow > 0 && pace > budgetNow ? 'At this pace you’ll go over budget. Ease off a little on the biggest category.' : 'You’re on pace to stay within budget. Keep it up!'}</p>
                </div>
              )}
            </div>
          </div>
          <div className="card"><div className="spread"><h2>Recent expenses</h2>{expenses.length > 0 && <button className="chip" onClick={exportExpenses}>⬇ Export CSV</button>}</div>
            {expenses.length === 0 && <Empty emoji="☕" title="No expenses yet" text="Log your first coffee and it will show up here, in your insights and in your cutoff budget." action={{ label: 'Log an expense', onClick: () => focusId('exp-amount') }} />}
            {expenses.length > 0 && (
              <div className="filters">
                <input className="inp" type="search" placeholder="Search notes…" aria-label="Search expenses" value={fq} onChange={(e) => { setFq(e.target.value); setShowN(20); }} />
                <div className="chips"><button className={`chip ${fcat === 'all' ? 'on' : ''}`} aria-pressed={fcat === 'all'} onClick={() => { setFcat('all'); setShowN(20); }}>All</button>
                  {CATS.map((c) => <button key={c.key} className={`chip ${fcat === c.key ? 'on' : ''}`} aria-pressed={fcat === c.key} onClick={() => { setFcat(c.key); setShowN(20); }}>{c.emoji} {c.label}</button>)}</div>
              </div>
            )}
            {expenses.length > 0 && filtered.length === 0 && <p className="soft" style={{ fontSize: '.88rem' }}>Nothing matches. Try a different search or category.</p>}
            {filtered.slice(0, showN).map((x) => { const c = CATS.find((k) => k.key === x.category)!; return (
              <div key={x.id} className="item"><span>{c.emoji}</span><div className="grow"><b>{x.note || c.label}</b><span className="tiny soft">{fmtDate(x.spent_on)} · {c.label}</span></div><b>−{php(n(x.amount))}</b><Del label="Delete expense" onClick={() => remove('expenses', x, setExpenses, 'Expense')} /></div>); })}
            {filtered.length > showN && <button className="btn ghost" style={{ marginTop: 10, width: '100%' }} onClick={() => setShowN(showN + 20)}>Show more ({filtered.length - showN} left)</button>}
          </div>
        </section>
      )}

      {tab === 'bills' && (
        <section className="sec"><div className="card">
          <div className="spread"><h2>Bills &amp; debts</h2>{debts.length > 0 && <button className="chip" onClick={exportBills}>⬇ Export CSV</button>}</div>
          <p className="tiny soft" style={{ margin: '2px 0 8px' }}>Paid {php(debts.filter((d) => d.is_paid).reduce((t, d) => t + tot(d), 0))} · Still to pay {php(plan.unpaidTotal)}</p>
          {debts.length === 0 && <Empty emoji="💳" title="No bills or debts yet" text="Add your first bill or debt and the plan will show which cutoff pays for it." action={{ label: 'Add one now', onClick: () => focusId('bill-name') }} />}
          {debts.map((d) => (
            <div key={d.id} className="item bill">
              <button className={`chk ${d.is_paid ? 'on' : ''}`} aria-label={d.is_paid ? 'Mark unpaid' : 'Mark paid'} onClick={() => togglePaid(d)}>{d.is_paid ? '✓' : ''}</button>
              <div className="grow"><b style={d.is_paid ? { textDecoration: 'line-through', color: 'var(--soft)' } : undefined}>{d.title}</b>
                <span className="tiny soft"><span className="chip">{d.kind === 'debt' ? '💳 debt' : '🧾 bill'}</span> {!d.is_paid && d.due_date < today && <span className="chip late">overdue</span>} due {fmtDate(d.due_date)} · from {src(d)}</span></div>
              <div className="end"><b className={d.is_paid ? 'pos' : 'neg'}>−{php(tot(d))}</b>
              <span className="acts"><button className="ib" aria-label="Edit amount" onClick={async () => {
                const v = window.prompt(`New amount for "${d.title}"`, String(d.amount)); const x = v === null ? NaN : parseFloat(v);
                if (isNaN(x) || x < 0) return;
                setDebts((p) => p.map((r) => (r.id === d.id ? { ...r, amount: x } : r)));
                await supabase.from('debts').update({ amount: x }).eq('id', d.id);
              }}>✏️</button>
              <Del label="Delete" onClick={() => remove('debts', d, setDebts, d.title)} /></span></div>
            </div>
          ))}
          <form className="f4" onSubmit={addBill}>
            <input className="inp full" id="bill-name" placeholder="Bill or debt name" aria-label="Name" required value={bf.title} onChange={(e) => setBf({ ...bf, title: e.target.value })} />
            <input className="inp" type="date" aria-label="Due date" required value={bf.due} onChange={(e) => setBf({ ...bf, due: e.target.value })} />
            <input className="inp" type="number" step="0.01" min="0" placeholder="₱ Amount" aria-label="Amount" required value={bf.amount} onChange={(e) => setBf({ ...bf, amount: e.target.value })} />
            <input className="inp" type="number" step="0.01" min="0" placeholder="₱ Buffer (opt.)" aria-label="Unposted buffer" value={bf.buffer} onChange={(e) => setBf({ ...bf, buffer: e.target.value })} />
            <select className="inp" aria-label="Type" value={bf.kind} onChange={(e) => setBf({ ...bf, kind: e.target.value as 'debt' | 'bill' })}><option value="debt">💳 Debt</option><option value="bill">🧾 Monthly bill</option></select>
            <button className="btn full" type="submit">+ Add to plan</button>
          </form>
        </div></section>
      )}

      {tab === 'planner' && (
        <section className="sec">
          <div className="card mint">
            {plan.shortfalls.length
              ? <><div className="lbl">Prepay room</div><div className="num big">None right now</div><p className="soft" style={{ margin: 0, fontSize: '.9rem' }}>You’re short on {fmtDate(plan.shortfalls[0].date)}. Fix that first by adding income or trimming spending.</p></>
              : <><div className="lbl">Safe to prepay or set aside</div><div className="num big">{php(safe)}</div><p className="soft" style={{ margin: 0, fontSize: '.9rem' }}>That’s your lowest projected balance{plan.lowest ? ` (${fmtDate(plan.lowest.date)})` : ''}, so using it won’t leave any bill short.{fits && <> Largest debt that fits: <b>{fits.title}</b> ({php(tot(fits))}).</>}</p></>}
          </div>
          <div className="g2">
            <div className="card"><h2>Extra income</h2><p className="tiny soft" style={{ margin: '2px 0 0' }}>13th month, bonuses, side gigs. They count toward the plan on their date.</p>
              {extras.length === 0 && <Empty emoji="💰" title="No extra income yet" text="13th month pay, a bonus or a side gig? Add it and the plan updates on that date." action={{ label: 'Add income', onClick: () => focusId('inc-amount') }} />}
              {extras.map((x) => <div key={x.id} className="item"><span>💰</span><div className="grow"><b>{x.source}</b><span className="tiny soft">{fmtDate(x.received_on)}</span></div><b className="pos">+{php(n(x.amount))}</b><Del label="Delete income" onClick={() => remove('extra_income', x, setExtras, x.source)} /></div>)}
              <form onSubmit={addExtra}>
                <input className="inp" type="date" aria-label="Date" required value={xf.date} onChange={(e) => setXf({ ...xf, date: e.target.value })} />
                <input className="inp" type="number" step="0.01" min="0.01" id="inc-amount" placeholder="₱ Amount" aria-label="Amount" required value={xf.amount} onChange={(e) => setXf({ ...xf, amount: e.target.value })} />
                <input className="inp full" placeholder="Source (e.g. 13th month)" aria-label="Source" required value={xf.source} onChange={(e) => setXf({ ...xf, source: e.target.value })} />
                <button className="btn full" type="submit">+ Add income</button>
              </form>
            </div>
            <div className="card"><h2>Savings float</h2><p className="tiny soft" style={{ margin: '2px 0 10px' }}>When a due date outruns your cash, the plan borrows from Bank 2 savings and repays on payday.</p>
              {plan.floats.length === 0 && <p className="soft" style={{ fontSize: '.88rem' }}>No float needed. Your cash covers every bill.</p>}
              {plan.floats.map((f, i) => <div key={i} className="item"><span>💸</span><div className="grow"><b>{php(f.amount)} on {fmtDate(f.date)}</b><span className="tiny soft">{f.repayDate ? `Repaid ${fmtDate(f.repayDate)}` : 'Repay on next payday'}</span></div></div>)}
            </div>
          </div>
        </section>
      )}

      {tab === 'savings' && (
        <section className="sec">
          <div className="card"><h2>Savings goals</h2>
            {goals.length === 0 && <Empty emoji="🌸" title="No goals yet" text="Save for something that matters: an emergency fund, a trip, a gadget." action={{ label: 'Add a goal', onClick: () => focusId('goal-name') }} />}
            {goals.map((g) => {
              const pc = Math.min(100, (n(g.saved) / (n(g.target) || 1)) * 100), left = Math.max(0, n(g.target) - n(g.saved)), cuts = goalRate > 0 ? Math.ceil(left / goalRate) : 0;
              const eta = left <= 0 ? '🎉 Goal reached!' : goalRate > 0 ? `About ${cuts} cutoff${cuts > 1 ? 's' : ''} (~${Math.max(1, Math.round(cuts / 2))} mo) if all new savings (${php(goalRate)} per cutoff) go here` : 'Add income or trim spending to start saving toward this.';
              return (
              <div key={g.id} style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><b>{g.name}</b><span style={{ fontSize: '.85rem', fontWeight: 600 }}>{php(n(g.saved))} / {php(n(g.target))}</span></div>
                <div className="bar"><i style={{ width: `${pc}%` }} /></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><span className="tiny soft">{Math.round(pc)}% there · {eta}</span>
                  <span><button className="chip" onClick={() => topUp(g, 500)}>+500</button> <button className="chip" onClick={() => topUp(g, 1000)}>+1,000</button> <button className="chip" onClick={() => { const v = window.prompt(`How much to add to "${g.name}"?`, '250'); const x = v === null ? NaN : parseFloat(v); if (!isNaN(x) && x > 0) topUp(g, x); }}>+ Custom</button> <Del label="Delete goal" onClick={() => remove('goals', g, setGoals, g.name)} /></span></div>
              </div>); })}
            <form className="f3" onSubmit={addGoal}>
              <input className="inp" id="goal-name" placeholder="Goal name" aria-label="Goal name" required value={gf.name} onChange={(e) => setGf({ ...gf, name: e.target.value })} />
              <input className="inp" type="number" min="1" placeholder="₱ Target" aria-label="Target" required value={gf.target} onChange={(e) => setGf({ ...gf, target: e.target.value })} />
              <button className="btn" type="submit">+ Add</button>
            </form>
          </div>
          <div className="card pink"><h2>Locked reserves</h2>
            <Row l="Bank 1 time deposit" v={php(n(s.bank1_td))} /><Row l="Bank 2 savings (float)" v={php(n(s.bank2_savings))} /><Row l="Bank 2 time deposit" v={php(n(s.bank2_td))} /><Row l="Total locked" v={php(plan.reserves)} c="t" />
            <p className="tiny soft" style={{ margin: '8px 0 0' }}>Projected {php(plan.reserves + plan.netNew)} by {fmtDate(s.plan_end)}.</p>
          </div>
        </section>
      )}

      {tab === 'settings' && (
        <section className="sec">
          <div className="card"><h2 style={{ marginBottom: 14 }}>Plan setup</h2>
            <div className="setup pair">
              <Money label="Salary per cutoff" value={n(s.salary_per_cutoff)} onCommit={(v) => setSetting('salary_per_cutoff', v)} />
              <Money label="Cash on hand today" value={n(s.cash_on_hand)} onCommit={(v) => setSetting('cash_on_hand', v)} />
              <Money label="Bank 1 time deposit" value={n(s.bank1_td)} onCommit={(v) => setSetting('bank1_td', v)} />
              <Money label="Bank 2 savings (float)" value={n(s.bank2_savings)} onCommit={(v) => setSetting('bank2_savings', v)} />
              <Money label="Bank 2 time deposit" value={n(s.bank2_td)} onCommit={(v) => setSetting('bank2_td', v)} />
              <Money label="1st payday (day of month)" value={n(s.pay_day_1)} onCommit={(v) => setSetting('pay_day_1', Math.min(31, Math.max(1, v)))} />
              <Money label="2nd payday (day of month)" value={n(s.pay_day_2)} onCommit={(v) => setSetting('pay_day_2', Math.min(31, Math.max(1, v)))} />
              <label className="field">Plan starts<input type="date" value={s.plan_start} onChange={(e) => e.target.value && setSetting('plan_start', e.target.value)} /></label>
              <label className="field">Plan ends<input type="date" value={s.plan_end} onChange={(e) => e.target.value && setSetting('plan_end', e.target.value)} /></label>
            </div>
            <div className="setup sl" style={{ marginTop: 18 }}>
              {CATS.filter((c) => c.field).map((c) => (
                <label key={c.key} className="field"><span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>{c.emoji} {c.label} per cutoff <span>{php(n(s[c.field!]))}</span></span>
                  <input type="range" min={0} max={10000} step={100} value={n(s[c.field!])} onChange={(e) => setSetting(c.field!, Number(e.target.value))} /></label>
              ))}
            </div>
            <p className="tiny soft" style={{ margin: '14px 0 0' }}>Paydays before the end date count toward the plan. Day 30 becomes the last day in shorter months.</p>
          </div>
          <div className="card"><h2>Account &amp; security</h2>
            <p className="soft" style={{ fontSize: '.9rem', margin: '6px 0 14px' }}>Signed in as <b>{email}</b></p>
            <div className="setup" style={{ alignItems: 'end' }}>
              <label className="field">Sign out when idle
                <select className="inp" value={idle} onChange={(e) => setIdle(Number(e.target.value))}><option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={30}>30 minutes</option></select></label>
              <button className="btn" onClick={onSignOut}>Sign out</button>
            </div>
            <p className="tiny soft" style={{ margin: '14px 0 0' }}>Your data is private to your account. Signing out clears it from the page.</p>
          </div>
          <div className="card"><h2>Appearance</h2>
            <div className="setup" style={{ marginTop: 12, alignItems: 'end' }}>
              <label className="field">Your name (for the greeting, saved on this device)
                <input key={name} defaultValue={name} maxLength={24} placeholder="e.g. Yumi" onBlur={(e) => saveName(e.target.value)} /></label>
              <div className="field">Theme
                <div className="chips" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {([['auto', '🖥️ Auto'], ['light', '☀️ Light'], ['dark', '🌙 Dark']] as const).map(([k, l]) => <button key={k} className={`chip ${theme === k ? 'on' : ''}`} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}
                </div></div>
            </div>
          </div>
          <div className="card"><h2>Your data</h2>
            <p className="soft" style={{ fontSize: '.9rem', margin: '6px 0 12px' }}>Download a copy of what you’ve entered. Spreadsheets open the CSV files, and the backup keeps everything in one file.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn ghost" onClick={exportExpenses} disabled={expenses.length === 0}>⬇ Expenses (CSV)</button>
              <button className="btn ghost" onClick={exportBills} disabled={debts.length === 0}>⬇ Bills &amp; debts (CSV)</button>
              <button className="btn ghost" onClick={exportAll}>⬇ Full backup (JSON)</button>
            </div>
          </div>
        </section>
      )}
      {toast && <div className="toast show" role="status"><span>{toast.m}</span>{toast.undo && <button className="toast-undo" onClick={() => { const u = toast.undo; setToast(null); u?.(); }}>Undo</button>}</div>}
      </div>
      <nav className="bnav" aria-label="Quick navigation">
        {TABS.filter((t) => t[0] !== 'settings').slice(0, 2).map(([k, , ic]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}><i aria-hidden="true">{ic}</i><span>{SHORT[k]}</span></button>)}
        <button className="bnav-add" aria-label="Quick add expense" onClick={() => setQa(true)}><i aria-hidden="true">＋</i></button>
        {TABS.filter((t) => t[0] !== 'settings').slice(2, 4).map(([k, , ic]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}><i aria-hidden="true">{ic}</i><span>{SHORT[k]}</span></button>)}
      </nav>
      {qa && (
        <div className="scrim qa-scrim" onClick={() => setQa(false)}>
          <form className="card qa" role="dialog" aria-label="Quick add expense" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => { if (await addExpense(e)) setQa(false); }}>
            <div className="spread"><h2>Quick add expense</h2><button type="button" className="ib" aria-label="Close" onClick={() => setQa(false)}>✕</button></div>
            <div className="chips" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{CATS.map((c) => <button type="button" key={c.key} className={`chip ${cat === c.key ? 'on' : ''}`} aria-pressed={cat === c.key} onClick={() => setCat(c.key)}>{c.emoji} {c.label}</button>)}</div>
            <input className="inp" type="number" step="0.01" min="0.01" inputMode="decimal" placeholder="₱ Amount" aria-label="Amount" required autoFocus value={ef.amount} onChange={(e) => setEf({ ...ef, amount: e.target.value })} />
            <input className="inp" placeholder="What for? (optional)" aria-label="Note" value={ef.note} onChange={(e) => setEf({ ...ef, note: e.target.value })} />
            <input className="inp" type="date" aria-label="Date" required value={ef.date} onChange={(e) => setEf({ ...ef, date: e.target.value })} />
            <button className="btn" type="submit">+ Log it</button>
          </form>
        </div>
      )}
      <Assistant open={chat} setOpen={setChat} onApply={applyProposal} settingsNow={Object.fromEntries(SETTING_KEYS.map((k) => [k, n(s[k])]))} tab={tab} tabLabel={TABS.find((t) => t[0] === tab)?.[1] ?? 'Overview'}
        getSnapshot={() => buildSnapshot({
          s, debts, expenses, extras, goals, plan, today, tabLabel: TABS.find((t) => t[0] === tab)?.[1] ?? 'Overview',
          status: { label, message: msg }, remaining, daysLeft, safe, debtTotal, debtPaid,
          lastDebtDue: lastDebt?.due_date ?? null, fits: fits ? { title: fits.title, total: tot(fits) } : null,
        })} />
    </div>
  );
}
