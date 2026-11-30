'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import Assistant from '@/components/Assistant';
import { buildSnapshot } from '@/lib/snapshot';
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
  const [toast, setToast] = useState('');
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

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2200); };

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
  const remove = async (table: string, id: string, set: React.Dispatch<React.SetStateAction<any[]>>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    set((p) => p.filter((x) => x.id !== id));
    await supabase.from(table).delete().eq('id', id);
  };
  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: er } = await supabase.from('expenses').insert({ spent_on: ef.date, category: cat, amount: parseFloat(ef.amount), note: ef.note || null }).select().single();
    if (er || !data) return say('Could not save that expense');
    setExpenses((p) => [data, ...p].sort((a, b) => b.spent_on.localeCompare(a.spent_on)));
    setEf({ ...ef, amount: '', note: '' }); say('Logged 🧾');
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
  if (loading || !s || !plan) return <main className="auth"><p className="soft">Counting your coins…</p></main>;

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
  const src = (d: DebtItem) => (plan.fundedBy[d.id] >= 0 && plan.cuts[plan.fundedBy[d.id]] ? `${fmtDate(plan.cuts[plan.fundedBy[d.id]].date)} cutoff` : 'cash on hand');
  const [mood, label, msg] = plan.shortfalls.length
    ? ['😰', 'Needs attention', `Heads up! You’re ${php(plan.shortfalls[0].amount)} short on ${fmtDate(plan.shortfalls[0].date)}.`]
    : floatNow > 0 ? ['😅', 'Tight but doable', `I’ll float ${php(floatNow)} from savings and pay it back on payday.`]
    : ['🥰', 'On track', `Every bill is covered with ${php(safe)} to spare. Proud of you!`];
  const fresh = n(s.salary_per_cutoff) === 0 && debts.length === 0;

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
        <button className="nav-link ai-link" onClick={() => { setChat(true); setMenu(false); }}><i aria-hidden="true">✨</i>Ask assistant</button>
        <div className="side-foot">
          <div className="who">Signed in as<br /><b>{email}</b></div>
          <button className="btn ghost" onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <div className="wrap">

      {tab === 'overview' && (
        <section className="sec">
          {fresh && <div className="card cream"><h2>Welcome! Let’s set up your plan</h2><p className="soft" style={{ fontSize: '.9rem', margin: '6px 0 0' }}>Open <b>Settings</b> to add your salary, paydays and balances, then add your bills and debts under <b>Bills &amp; debts</b>.</p></div>}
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
          <div><h2 style={{ marginBottom: 8 }}>Cutoff roadmap</h2>
            <div className="road">
              <div className="card sm cream"><div className="num" style={{ fontSize: '1.05rem' }}>Starting cash</div>
                <Row l="In hand today" v={php(n(s.cash_on_hand))} />
                {debts.filter((d) => plan.fundedBy[d.id] === -1).map((d) => <Row key={d.id} l={d.title} v={`−${php(tot(d))}`} c={`t ${d.is_paid ? 'paid' : ''}`} />)}
              </div>
              {plan.cuts.map((c, i) => (
                <div key={c.date} className={`card sm ${c.endWallet < 0 ? 'pink' : c.borrowed > 0 ? 'cream' : 'mint'}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><div className="num" style={{ fontSize: '1.05rem' }}>{fmtDate(c.date)} cutoff</div>{i === plan.currentIdx && <span className="chip">now</span>}</div>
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
                <input className="inp" type="number" step="0.01" min="0.01" placeholder="₱ Amount" aria-label="Amount" required value={ef.amount} onChange={(e) => setEf({ ...ef, amount: e.target.value })} />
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
          <div className="card"><h2>Recent expenses</h2>
            {expenses.length === 0 && <p className="soft" style={{ fontSize: '.88rem' }}>No expenses yet. Log your first coffee ☕</p>}
            {expenses.slice(0, 20).map((x) => { const c = CATS.find((k) => k.key === x.category) ?? CATS[3]; return (
              <div key={x.id} className="item"><span>{c.emoji}</span><div className="grow"><b>{x.note || c.label}</b><span className="tiny soft">{fmtDate(x.spent_on)} · {c.label}</span></div><b>−{php(n(x.amount))}</b><Del label="Delete expense" onClick={() => remove('expenses', x.id, setExpenses)} /></div>); })}
          </div>
        </section>
      )}

      {tab === 'bills' && (
        <section className="sec"><div className="card">
          <h2>Bills &amp; debts</h2>
          <p className="tiny soft" style={{ margin: '2px 0 8px' }}>Paid {php(debts.filter((d) => d.is_paid).reduce((t, d) => t + tot(d), 0))} · Still to pay {php(plan.unpaidTotal)}</p>
          {debts.length === 0 && <p className="soft" style={{ fontSize: '.88rem' }}>Nothing here yet. Add your first bill or debt below.</p>}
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
              <Del label="Delete" onClick={() => remove('debts', d.id, setDebts)} /></span></div>
            </div>
          ))}
          <form className="f4" onSubmit={addBill}>
            <input className="inp full" placeholder="Bill or debt name" aria-label="Name" required value={bf.title} onChange={(e) => setBf({ ...bf, title: e.target.value })} />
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
              {extras.length === 0 && <p className="soft" style={{ fontSize: '.88rem', margin: '10px 0 0' }}>No extra income yet.</p>}
              {extras.map((x) => <div key={x.id} className="item"><span>💰</span><div className="grow"><b>{x.source}</b><span className="tiny soft">{fmtDate(x.received_on)}</span></div><b className="pos">+{php(n(x.amount))}</b><Del label="Delete income" onClick={() => remove('extra_income', x.id, setExtras)} /></div>)}
              <form onSubmit={addExtra}>
                <input className="inp" type="date" aria-label="Date" required value={xf.date} onChange={(e) => setXf({ ...xf, date: e.target.value })} />
                <input className="inp" type="number" step="0.01" min="0.01" placeholder="₱ Amount" aria-label="Amount" required value={xf.amount} onChange={(e) => setXf({ ...xf, amount: e.target.value })} />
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
            {goals.length === 0 && <p className="soft" style={{ fontSize: '.88rem' }}>No goals yet. Add one below.</p>}
            {goals.map((g) => { const pc = Math.min(100, (n(g.saved) / (n(g.target) || 1)) * 100); return (
              <div key={g.id} style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><b>{g.name}</b><span style={{ fontSize: '.85rem', fontWeight: 600 }}>{php(n(g.saved))} / {php(n(g.target))}</span></div>
                <div className="bar"><i style={{ width: `${pc}%` }} /></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><span className="tiny soft">{Math.round(pc)}% there</span>
                  <span><button className="chip" onClick={() => topUp(g, 500)}>+500</button> <button className="chip" onClick={() => topUp(g, 1000)}>+1,000</button> <Del label="Delete goal" onClick={() => remove('goals', g.id, setGoals)} /></span></div>
              </div>); })}
            <form className="f3" onSubmit={addGoal}>
              <input className="inp" placeholder="Goal name" aria-label="Goal name" required value={gf.name} onChange={(e) => setGf({ ...gf, name: e.target.value })} />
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
        </section>
      )}
      {toast && <div className="toast show" role="status">{toast}</div>}
      </div>
      <Assistant open={chat} setOpen={setChat} tab={tab} tabLabel={TABS.find((t) => t[0] === tab)?.[1] ?? 'Overview'}
        getSnapshot={() => buildSnapshot({
          s, debts, expenses, extras, goals, plan, today, tabLabel: TABS.find((t) => t[0] === tab)?.[1] ?? 'Overview',
          status: { label, message: msg }, remaining, daysLeft, safe, debtTotal, debtPaid,
          lastDebtDue: lastDebt?.due_date ?? null, fits: fits ? { title: fits.title, total: tot(fits) } : null,
        })} />
    </div>
  );
}
