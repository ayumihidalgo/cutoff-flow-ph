'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { AlertTriangle, Check, HandCoins, Lock, Pencil, PiggyBank, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  BudgetSettings, CATS, CatKey, DebtItem, Expense, buildPlan, daysBetween, fmtDate, n, normalizeDebt, normalizeSettings, php, toISO,
} from '@/lib/plan';

function isMissingTableOrCol(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return (
    err.code === 'PGRST205' ||
    err.code === 'PGRST204' ||
    err.code === '42P01' ||
    err.code === '42703' ||
    /schema cache|does not exist|Could not find the/i.test(err.message ?? '')
  );
}

function Money({ label, value, onCommit, step = 1 }: { label: string; value: number; onCommit: (v: number) => void; step?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <label className="field">
      {label}
      <input
        type="number" inputMode="decimal" step={step} value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const x = parseFloat(v);
          if (!isNaN(x) && x !== value) onCommit(x); else setV(String(value));
        }}
      />
    </label>
  );
}

export default function Dashboard() {
  const [settings, setSettings] = useState<BudgetSettings | null>(null);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [needsMigration, setNeedsMigration] = useState(false);
  const [toast, setToast] = useState('');
  const [today] = useState(() => toISO(new Date()));
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const [bill, setBill] = useState({ title: '', due: today, amount: '', buffer: '', kind: 'debt' as 'debt' | 'bill' });
  const [exp, setExp] = useState({ amount: '', cat: 'household' as CatKey, note: '', date: today });

  const say = useCallback((m: string) => {
    setToast(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2800);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, d, e] = await Promise.all([
      supabase.from('budget_settings').select('*').eq('profile_key', 'default').single(),
      supabase.from('debts').select('*').order('due_date', { ascending: true }),
      supabase.from('expenses').select('*').order('spent_on', { ascending: false }).order('created_at', { ascending: false }),
    ]);
    const expMissing = isMissingTableOrCol(e.error);
    const err = s.error || d.error || (expMissing ? null : e.error);
    if (err || !s.data) {
      setError(err?.message || 'Could not load budget_settings');
    } else {
      const sRaw = s.data as Partial<BudgetSettings> & { id: string };
      const dRaw = (d.data ?? []) as (Partial<DebtItem> & Pick<DebtItem, 'id' | 'title' | 'due_date' | 'amount'>)[];
      const v2ColsMissing =
        sRaw.plan_start === undefined ||
        sRaw.plan_end === undefined ||
        sRaw.pay_day_1 === undefined ||
        sRaw.wants_per_cutoff === undefined ||
        dRaw.some((x) => x.kind === undefined);
      setNeedsMigration(expMissing || v2ColsMissing);
      setError('');
      setSettings(normalizeSettings(sRaw));
      setDebts(dRaw.map(normalizeDebt));
      setExpenses(expMissing ? [] : (e.data ?? []));
    }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const plan = useMemo(() => (settings ? buildPlan(settings, debts, expenses, today) : null), [settings, debts, expenses, today]);

  const persistSetting = useCallback(async (id: string, field: keyof BudgetSettings, value: number | string) => {
    const { error: er } = await supabase
      .from('budget_settings')
      .update({ [field]: value, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (er) {
      say(isMissingTableOrCol(er) ? 'Run supabase_setup.sql to save v2 settings' : `Could not save ${field}`);
    }
  }, [say]);

  const setSetting = (field: keyof BudgetSettings, value: number | string, debounceMs = 0) => {
    if (!settings) return;
    setSettings({ ...settings, [field]: value });
    if (settingTimers.current[field]) clearTimeout(settingTimers.current[field]);
    if (debounceMs > 0) {
      settingTimers.current[field] = setTimeout(() => persistSetting(settings.id, field, value), debounceMs);
    } else {
      void persistSetting(settings.id, field, value);
    }
  };
  const togglePaid = async (d: DebtItem) => {
    const nextPaid = !d.is_paid;
    setDebts((p) => p.map((x) => (x.id === d.id ? { ...x, is_paid: nextPaid } : x)));
    if (nextPaid) say(`Paid ${d.title} 🎉`);
    const { error: er } = await supabase.from('debts').update({ is_paid: nextPaid }).eq('id', d.id);
    if (er) {
      setDebts((p) => p.map((x) => (x.id === d.id ? { ...x, is_paid: d.is_paid } : x)));
      say('Could not update payment status');
    }
  };
  const editAmount = async (d: DebtItem) => {
    const v = window.prompt(`New amount for "${d.title}"`, String(d.amount));
    const x = v === null ? NaN : parseFloat(v);
    if (isNaN(x) || x < 0) return;
    setDebts((p) => p.map((r) => (r.id === d.id ? { ...r, amount: x } : r)));
    const { error: er } = await supabase.from('debts').update({ amount: x }).eq('id', d.id);
    if (er) {
      setDebts((p) => p.map((r) => (r.id === d.id ? { ...r, amount: d.amount } : r)));
      say('Could not update amount');
    }
  };
  const delDebt = async (id: string) => {
    const prev = debts;
    setDebts((p) => p.filter((x) => x.id !== id));
    const { error: er } = await supabase.from('debts').delete().eq('id', id);
    if (er) { setDebts(prev); say('Could not delete item'); }
  };
  const addBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(bill.amount);
    if (!bill.title.trim() || isNaN(amt) || amt < 0) return say('Enter a valid name and amount');
    const payload = {
      title: bill.title.trim(), due_date: bill.due, amount: amt,
      unposted_buffer: parseFloat(bill.buffer) || 0, kind: bill.kind, cutoff_source: 'auto', is_paid: false,
    };
    let { data, error: er } = await supabase.from('debts').insert(payload).select().single();
    if (er && isMissingTableOrCol(er)) {
      const { kind: _kind, ...v1Payload } = payload;
      void _kind;
      ({ data, error: er } = await supabase.from('debts').insert(v1Payload).select().single());
    }
    if (er || !data) return say('Could not save that bill');
    setDebts((p) => [...p, normalizeDebt({ ...data, kind: data.kind ?? bill.kind })].sort((a, b) => a.due_date.localeCompare(b.due_date)));
    setBill({ ...bill, title: '', amount: '', buffer: '' });
    say('Added to your plan ✨');
  };
  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(exp.amount);
    if (isNaN(amt) || amt <= 0) return say('Enter an amount above ₱0');
    const { data, error: er } = await supabase.from('expenses').insert({
      spent_on: exp.date, category: exp.cat, amount: amt, note: exp.note || null,
    }).select().single();
    if (er || !data) {
      return say(isMissingTableOrCol(er) ? 'Run supabase_setup.sql first to log expenses' : 'Could not save that expense');
    }
    setExpenses((p) => [data, ...p].sort((a, b) => b.spent_on.localeCompare(a.spent_on)));
    setExp({ ...exp, amount: '', note: '' });
    say('Logged 🧾');
  };
  const delExpense = async (id: string) => {
    const prev = expenses;
    setExpenses((p) => p.filter((x) => x.id !== id));
    const { error: er } = await supabase.from('expenses').delete().eq('id', id);
    if (er) { setExpenses(prev); say('Could not delete expense'); }
  };

  if (error)
    return (
      <main className="min-h-screen grid place-items-center p-6">
        <div className="card max-w-md space-y-2">
          <h1 className="text-xl">Can’t reach your ledger 🥺</h1>
          <p className="text-sm soft">{error}</p>
          <p className="text-sm">Check <code>.env.local</code>, then run <code>supabase_setup.sql</code> in the Supabase SQL Editor.</p>
          <button className="btn" onClick={load}><RefreshCw className="w-4 h-4" /> Try again</button>
        </div>
      </main>
    );
  if (loading || !settings || !plan)
    return <main className="min-h-screen grid place-items-center"><p className="font-display text-lg"><RefreshCw className="inline w-5 h-5 animate-spin mr-2" />Counting your coins…</p></main>;

  const cur = plan.cuts[plan.currentIdx];
  const unpaid = debts.filter((d) => !d.is_paid);
  const next = unpaid[0];
  const debtsOnly = debts.filter((d) => d.kind === 'debt');
  const debtTotal = debtsOnly.reduce((t, d) => t + n(d.amount) + n(d.unposted_buffer), 0);
  const debtPaid = debtsOnly.filter((d) => d.is_paid).reduce((t, d) => t + n(d.amount) + n(d.unposted_buffer), 0);
  const lastDebt = [...debtsOnly].reverse().find((d) => !d.is_paid);
  const total = plan.reserves + plan.netNew;
  const floatNow = plan.floats.reduce((t, f) => t + f.amount, 0);

  const remainingBudget = cur ? CATS.reduce((t, c) => t + Math.max(0, cur.budget[c.key] - cur.actual[c.key]), 0) : 0;
  const daysLeft = cur ? Math.max(1, daysBetween(today, cur.end)) : 1;

  const [mood, msg] = plan.shortfalls.length
    ? ['😰', `Heads up! You’re ${php(plan.shortfalls[0].amount)} short on ${fmtDate(plan.shortfalls[0].date)}.`]
    : floatNow > 0
      ? ['😅', `Tight but doable — I’ll float ${php(floatNow)} from savings and pay it back on payday.`]
      : ['🥰', `Every bill is covered with ${php(plan.lowest?.amount ?? 0)} to spare. Proud of you!`];

  return (
    <main className="min-h-screen p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {needsMigration && (
          <div className="card sm cream flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <b>Supabase v2 SQL update needed:</b> run <code>supabase_setup.sql</code> in your Supabase SQL Editor to enable Expense Tracking and saving new Setup fields.
            </span>
            <button className="chip" onClick={load}><RefreshCw className="w-3.5 h-3.5" /> Re-check</button>
          </div>
        )}
        <header className="card pink flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="mascot" aria-hidden>🐷<b>{mood}</b></div>
            <div className="space-y-1.5">
              <h1 className="text-3xl leading-none">CutoffFlow PH</h1>
              <p className="bubble">{msg}</p>
            </div>
          </div>
          <div className="card sm cream md:text-right">
            <p className="tiny font-bold">You’ll have by {fmtDate(settings.plan_end)}</p>
            <p className="num text-2xl">{php(total)}</p>
            <p className="tiny">{php(plan.reserves)} locked + {php(plan.netNew)} new savings</p>
          </div>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="card blue">
            <p className="tiny font-bold">Next up</p>
            {next ? (
              <>
                <p className="num text-xl">{next.title}</p>
                <p className="text-sm font-bold">
                  {php(n(next.amount) + n(next.unposted_buffer))} ·{' '}
                  {next.due_date < today ? `${daysBetween(next.due_date, today)} days overdue` : next.due_date === today ? 'due today' : `due in ${daysBetween(today, next.due_date)} days`}
                </p>
                <p className="tiny">Funded by {plan.fundedBy[next.id] >= 0 && plan.cuts[plan.fundedBy[next.id]] ? `${fmtDate(plan.cuts[plan.fundedBy[next.id]].date)} cutoff` : 'cash on hand'}</p>
              </>
            ) : <p className="num text-xl">Nothing due 🎉</p>}
          </div>
          <div className="card mint">
            <p className="tiny font-bold">Safe to spend today ({cur ? `${fmtDate(cur.start)} cutoff` : 'no active cutoff'})</p>
            <p className="num text-2xl">{php(remainingBudget / daysLeft)}</p>
            <p className="tiny">{cur ? `${php(remainingBudget)} left over ${daysLeft} day${daysLeft > 1 ? 's' : ''}` : 'Adjust plan end date in Setup'}</p>
          </div>
          <div className="card lilac">
            <p className="tiny font-bold">Debt-free date</p>
            <p className="num text-xl">{lastDebt ? fmtDate(lastDebt.due_date) + ', ' + lastDebt.due_date.slice(0, 4) : 'You did it! 🎉'}</p>
            <div className="bar my-1.5"><i style={{ width: `${debtTotal ? (debtPaid / debtTotal) * 100 : 100}%` }} /></div>
            <p className="tiny">{php(debtPaid)} of {php(debtTotal)} debt paid</p>
          </div>
        </section>

        {(plan.shortfalls.length > 0 || plan.floats.length > 0) && (
          <section className="card cream space-y-2">
            <h2 className="text-lg flex items-center gap-2"><AlertTriangle className="w-5 h-5" /> Plan notes</h2>
            {plan.shortfalls.map((s, i) => (
              <p key={i} className="text-sm"><b>{fmtDate(s.date)} · {s.title}</b> is {php(s.amount)} short even after floating savings. Trim about {php(s.fix)} from each cutoff before then, or move the due date.</p>
            ))}
            {plan.floats.map((f, i) => (
              <p key={i} className="text-sm"><HandCoins className="inline w-4 h-4 mr-1" />On {fmtDate(f.date)} borrow {php(f.amount)} from Bank 2 savings{f.repayDate ? `, repaid ${fmtDate(f.repayDate)}` : ', repay on your next payday'}.</p>
            ))}
            {plan.lowest && plan.shortfalls.length === 0 && <p className="tiny">Tightest moment: {php(plan.lowest.amount)} left on {fmtDate(plan.lowest.date)}.</p>}
          </section>
        )}

        <section>
          <h2 className="text-xl mb-2">Cutoff roadmap</h2>
          <div className="roadmap">
            <div className="card sm cream">
              <p className="num text-lg">Starting cash</p>
              <div className="row"><span>In hand today</span><b>{php(n(settings.cash_on_hand))}</b></div>
              {debts.filter((d) => plan.fundedBy[d.id] === -1).map((d) => (
                <div key={d.id} className={`row bill ${d.is_paid ? 'soft line-through' : ''}`}><span>{d.title}</span><b>−{php(n(d.amount) + n(d.unposted_buffer))}</b></div>
              ))}
            </div>
            {plan.cuts.map((c, i) => {
              const items = debts.filter((d) => plan.fundedBy[d.id] === i);
              const tone = c.endWallet < 0 ? 'pink' : c.borrowed > 0 ? 'cream' : 'mint';
              return (
                <div key={c.date} className={`card sm ${tone}`}>
                  <div className="flex items-center justify-between">
                    <p className="num text-lg">{fmtDate(c.date)} cutoff</p>
                    {i === plan.currentIdx && <span className="chip">now</span>}
                  </div>
                  <div className="row"><span>Salary</span><b>+{php(n(settings.salary_per_cutoff))}</b></div>
                  <div className="row"><span>{c.status === 'future' ? 'Spending plan' : 'Spending (plan or actual)'}</span><b>−{php(c.spend)}</b></div>
                  {c.repaid > 0 && <div className="row"><span>Savings float repaid</span><b>−{php(c.repaid)}</b></div>}
                  {items.map((d) => (
                    <div key={d.id} className={`row bill ${d.is_paid ? 'soft line-through' : ''}`}><span>{d.title} <span className="tiny">({fmtDate(d.due_date)})</span></span><b>−{php(n(d.amount) + n(d.unposted_buffer))}</b></div>
                  ))}
                  {c.borrowed > 0 && <div className="row"><span>Float from savings</span><b>+{php(c.borrowed)}</b></div>}
                  <div className="row bill"><span>Left after</span><b className={c.endWallet < 0 ? 'neg' : 'pos'}>{php(c.endWallet)}</b></div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="card space-y-4">
            <h2 className="text-xl">Spending this cutoff <span className="tiny soft">{cur ? `${fmtDate(cur.start)} – ${fmtDate(cur.end)}` : 'no active cutoff'}</span></h2>
            <div className="space-y-2.5">
              {CATS.map((c) => {
                const b = cur ? cur.budget[c.key] : n(c.field ? settings[c.field] : 0);
                const a = cur ? cur.actual[c.key] : 0;
                return (
                  <div key={c.key}>
                    <div className="flex justify-between text-sm font-bold"><span>{c.emoji} {c.label}</span><span className={a > b ? 'neg' : ''}>{php(a)} / {php(b)}</span></div>
                    <div className={`bar ${a > b ? 'over' : ''}`}><i style={{ width: `${b ? Math.min(100, (a / b) * 100) : a ? 100 : 0}%` }} /></div>
                  </div>
                );
              })}
            </div>
            <form onSubmit={addExpense} className="space-y-2 pt-3 border-t-2 border-dashed border-pink-200">
              <div className="flex flex-wrap gap-1.5">
                {CATS.map((c) => (
                  <button type="button" key={c.key} className={`chip ${exp.cat === c.key ? 'on' : ''}`} aria-pressed={exp.cat === c.key} onClick={() => setExp({ ...exp, cat: c.key })}>{c.emoji} {c.label}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input className="inp" type="number" step="0.01" min="0.01" placeholder="₱ Amount" aria-label="Amount" required value={exp.amount} onChange={(e) => setExp({ ...exp, amount: e.target.value })} />
                <input className="inp" type="text" placeholder="What for?" aria-label="Note" value={exp.note} onChange={(e) => setExp({ ...exp, note: e.target.value })} />
                <input className="inp" type="date" aria-label="Date" required value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value })} />
                <button className="btn" type="submit"><Plus className="w-4 h-4" /> Log it</button>
              </div>
            </form>
            <div className="divide">
              {expenses.length === 0 && <p className="text-sm soft py-2">No expenses yet. Log your first coffee ☕</p>}
              {expenses.slice(0, 8).map((x) => {
                const c = CATS.find((k) => k.key === x.category) ?? CATS[3];
                return (
                  <div key={x.id} className="flex items-center justify-between py-1.5 text-sm">
                    <span>{c.emoji} <b>{x.note || c.label}</b> <span className="tiny soft">{fmtDate(x.spent_on)}</span></span>
                    <span className="flex items-center gap-1"><b>−{php(n(x.amount))}</b>
                      <button className="icon-btn" aria-label="Delete expense" onClick={() => delExpense(x.id)}><Trash2 className="w-4 h-4" /></button></span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card space-y-4">
            <div>
              <h2 className="text-xl">Bills & debts</h2>
              <p className="tiny soft">Paid {php(debts.filter((d) => d.is_paid).reduce((t, d) => t + n(d.amount) + n(d.unposted_buffer), 0))} · Still to pay {php(plan.unpaidTotal)}</p>
            </div>
            <div className="divide">
              {debts.map((d) => {
                const f = plan.fundedBy[d.id];
                const overdue = !d.is_paid && d.due_date < today;
                return (
                  <div key={d.id} className="flex items-center gap-2 py-2">
                    <button className="icon-btn" aria-label={d.is_paid ? 'Mark unpaid' : 'Mark paid'} onClick={() => togglePaid(d)}>
                      <span className={`grid place-items-center w-6 h-6 rounded-full border-2 border-[var(--ink)] ${d.is_paid ? 'bg-[var(--matcha)]' : 'bg-white'}`}>{d.is_paid && <Check className="w-4 h-4" />}</span>
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-bold truncate ${d.is_paid ? 'line-through soft' : ''}`}>{d.title}</p>
                      <p className="tiny soft flex flex-wrap gap-1 items-center">
                        <span className="chip">{d.kind === 'debt' ? '💳 debt' : '🧾 bill'}</span>
                        {overdue && <span className="chip pink">overdue</span>}
                        due {fmtDate(d.due_date)} · from {f >= 0 && plan.cuts[f] ? `${fmtDate(plan.cuts[f].date)} cutoff` : 'cash on hand'}
                      </p>
                    </div>
                    <b className={`text-sm ${d.is_paid ? 'pos' : 'neg'}`}>−{php(n(d.amount) + n(d.unposted_buffer))}</b>
                    <button className="icon-btn" aria-label="Edit amount" onClick={() => editAmount(d)}><Pencil className="w-4 h-4" /></button>
                    <button className="icon-btn" aria-label="Delete" onClick={() => delDebt(d.id)}><Trash2 className="w-4 h-4" /></button>
                  </div>
                );
              })}
            </div>
            <form onSubmit={addBill} className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-3 border-t-2 border-dashed border-pink-200">
              <input className="inp col-span-2 sm:col-span-3" placeholder="Bill or debt name" aria-label="Name" required value={bill.title} onChange={(e) => setBill({ ...bill, title: e.target.value })} />
              <input className="inp" type="date" aria-label="Due date" required value={bill.due} onChange={(e) => setBill({ ...bill, due: e.target.value })} />
              <input className="inp" type="number" step="0.01" min="0" placeholder="₱ Amount" aria-label="Amount" required value={bill.amount} onChange={(e) => setBill({ ...bill, amount: e.target.value })} />
              <input className="inp" type="number" step="0.01" min="0" placeholder="₱ Buffer (opt.)" aria-label="Unposted buffer" value={bill.buffer} onChange={(e) => setBill({ ...bill, buffer: e.target.value })} />
              <select className="inp" aria-label="Type" value={bill.kind} onChange={(e) => setBill({ ...bill, kind: e.target.value as 'debt' | 'bill' })}>
                <option value="debt">💳 Debt</option><option value="bill">🧾 Monthly bill</option>
              </select>
              <button className="btn col-span-1 sm:col-span-2" type="submit"><Plus className="w-4 h-4" /> Add to plan</button>
            </form>
          </section>
        </div>

        <section className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl flex items-center gap-2"><PiggyBank className="w-5 h-5" /> Setup</h2>
            <span className="chip"><Lock className="w-3 h-3" /> Reserves {php(plan.reserves)} stay untouched, except Bank 2 savings as a float</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Money label="Salary per cutoff" value={n(settings.salary_per_cutoff)} onCommit={(v) => setSetting('salary_per_cutoff', v)} />
            <Money label="Cash on hand today" value={n(settings.cash_on_hand)} onCommit={(v) => setSetting('cash_on_hand', v)} />
            <Money label="Bank 1 time deposit" value={n(settings.bank1_td)} onCommit={(v) => setSetting('bank1_td', v)} />
            <Money label="Bank 2 savings (float)" value={n(settings.bank2_savings)} onCommit={(v) => setSetting('bank2_savings', v)} />
            <Money label="Bank 2 time deposit" value={n(settings.bank2_td)} onCommit={(v) => setSetting('bank2_td', v)} />
            <Money label="1st payday (day)" value={n(settings.pay_day_1)} onCommit={(v) => setSetting('pay_day_1', Math.min(31, Math.max(1, v)))} />
            <Money label="2nd payday (day)" value={n(settings.pay_day_2)} onCommit={(v) => setSetting('pay_day_2', Math.min(31, Math.max(1, v)))} />
            <label className="field">Plan ends
              <input type="date" value={settings.plan_end} onChange={(e) => e.target.value && setSetting('plan_end', e.target.value)} />
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {CATS.filter((c) => c.field).map((c) => (
              <label key={c.key} className="block text-sm font-bold">
                <span className="flex justify-between">{c.emoji} {c.label} per cutoff <span>{php(n(settings[c.field!]))}</span></span>
                <input type="range" min={0} max={6000} step={100} value={n(settings[c.field!])} onChange={(e) => setSetting(c.field!, Number(e.target.value), 200)} />
              </label>
            ))}
          </div>
        </section>
      </div>
      {toast && <div role="status" className="fixed bottom-5 left-1/2 -translate-x-1/2 card sm cream font-bold">{toast}</div>}
    </main>
  );
}
