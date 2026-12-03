'use client';

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fmtDate, php } from '@/lib/plan';
import { SETTING_KEYS, SETTING_LABELS, type Proposal, type SettingKey } from '@/lib/proposal';

type PState = 'pending' | 'applying' | 'applied' | 'failed' | 'dismissed';
type Msg = { role: 'user' | 'assistant'; content: string; proposal?: Proposal; pstate?: PState; note?: string };
type ApplyResult = { ok: boolean; note: string };

const SUGGEST: Record<string, string[]> = {
  overview: ['What do the cards on this page mean?', 'Why is my status what it is?', 'What should I do first?'],
  expenses: ['How does the Expenses page work, and what are its limits?', 'Am I overspending this cutoff?', 'What happens if I don’t log my expenses?'],
  bills: ['How do Bills & debts work, and what are the limits?', 'What is the unposted buffer?', 'What happens when I mark something paid?'],
  planner: ['How much can I safely prepay?', 'What is the savings float?', 'How does extra income work?'],
  savings: ['How do savings goals work?', 'What are locked reserves?', 'Do my goals affect the plan?'],
  settings: ['What does each setting do?', 'How should I set my paydays?', 'What are the limits of the plan setup?'],
};

// Tiny, safe renderer for the formatting the assistant uses: paragraphs, "- " lists, numbered lists, **bold**. No raw HTML.
const inline = (t: string) =>
  t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.length > 4 && p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <React.Fragment key={i}>{p}</React.Fragment>));

function Md({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flushPara = () => { if (para.length) out.push(<p key={out.length}>{inline(para.join(' '))}</p>); para = []; };
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    out.push(<Tag key={out.length}>{list.items.map((x, i) => <li key={i}>{inline(x)}</li>)}</Tag>);
    list = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const b = line.match(/^\s*[-•*]\s+(.*)/), o = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (b || o) {
      flushPara();
      const ordered = !!o;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((b ?? o)![1]);
    } else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line.replace(/^#{1,6}\s+/, '').trim()); }
  }
  flushPara(); flushList();
  return <>{out}</>;
}

const isDay = (k: SettingKey) => k === 'pay_day_1' || k === 'pay_day_2';
const fmtSetting = (k: SettingKey, v: number) => (isDay(k) ? `Day ${v}` : php(v));

function ProposalCard({ m, now, onApply, onDismiss }: { m: Msg; now: Partial<Record<SettingKey, number>>; onApply: () => void; onDismiss: () => void }) {
  const p = m.proposal!;
  const rows = SETTING_KEYS.filter((k) => p.settings?.[k] !== undefined);
  const st = m.pstate ?? 'pending';
  return (
    <div className="proposal" role="group" aria-label="Proposed plan changes">
      <b>📝 Proposed changes</b>
      {rows.length > 0 && (
        <div className="p-sec"><span className="tiny soft">Settings</span>
          {rows.map((k) => { const to = p.settings![k]!, from = now[k];
            return <div key={k} className="p-row"><span>{SETTING_LABELS[k]}</span><b>{from !== undefined && from !== to ? <><s className="soft">{fmtSetting(k, from)}</s> → </> : null}{fmtSetting(k, to)}</b></div>; })}
        </div>
      )}
      {p.bills && (
        <div className="p-sec"><span className="tiny soft">Bills &amp; debts to add</span>
          {p.bills.map((b, i) => <div key={i} className="p-row"><span>{b.kind === 'debt' ? '💳' : '🧾'} {b.title} · due {fmtDate(b.due_date)}</span><b>{php(b.amount + b.unposted_buffer)}</b></div>)}
        </div>
      )}
      {p.income && (
        <div className="p-sec"><span className="tiny soft">Extra income to add</span>
          {p.income.map((x, i) => <div key={i} className="p-row"><span>💰 {x.source} · {fmtDate(x.received_on)}</span><b>+{php(x.amount)}</b></div>)}
        </div>
      )}
      {p.goals && (
        <div className="p-sec"><span className="tiny soft">Savings goals to add</span>
          {p.goals.map((g, i) => <div key={i} className="p-row"><span>🌸 {g.name}</span><b>{php(g.saved)} / {php(g.target)}</b></div>)}
        </div>
      )}
      {(st === 'pending' || st === 'applying' || st === 'failed') && (
        <>
          {st === 'failed' && <p className="err" role="alert" style={{ margin: '6px 0 0' }}>{m.note}</p>}
          <div className="p-actions">
            <button className="btn" onClick={onApply} disabled={st === 'applying'}>{st === 'applying' ? 'Applying…' : st === 'failed' ? 'Try again' : 'Apply to my plan'}</button>
            <button className="btn ghost" onClick={onDismiss} disabled={st === 'applying'}>Not now</button>
          </div>
          <p className="tiny soft" style={{ margin: '6px 0 0' }}>Nothing changes until you tap Apply. Existing bills are never deleted.</p>
        </>
      )}
      {st === 'applied' && <p className="p-done">✅ Applied. {m.note}</p>}
      {st === 'dismissed' && <p className="tiny soft" style={{ margin: '8px 0 0' }}>Dismissed. Nothing was changed.</p>}
    </div>
  );
}

export default function Assistant({ open, setOpen, tab, tabLabel, getSnapshot, onApply, settingsNow }: {
  open: boolean; setOpen: (v: boolean) => void; tab: string; tabLabel: string; getSnapshot: () => object;
  onApply: (p: Proposal) => Promise<ApplyResult>; settingsNow: Partial<Record<SettingKey, number>>;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy, err, open]);

  useEffect(() => {
    if (!open) return;
    taRef.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', key);
    const lock = window.innerWidth < 600;
    if (lock) document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); if (lock) document.body.style.overflow = ''; };
  }, [open, setOpen]);

  const send = async (text: string) => {
    const q = text.trim().slice(0, 2000);
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(next); setInput(''); setBusy(true); setErr('');
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Please sign in again.');
      const r = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: next.slice(-10).map((m) => ({ role: m.role, content: m.content })), snapshot: getSnapshot() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.reply) throw new Error(j.error || 'The assistant could not answer right now.');
      setMsgs([...next, { role: 'assistant', content: j.reply, ...(j.proposal ? { proposal: j.proposal as Proposal, pstate: 'pending' as PState } : {}) }]);
    } catch (e) {
      setMsgs(msgs); setInput(q); // put the question back so nothing is lost
      setErr(e instanceof Error ? e.message : 'The assistant could not answer right now.');
    } finally { setBusy(false); }
  };

  const setP = (i: number, pstate: PState, note?: string) => setMsgs((ms) => ms.map((m, j) => (j === i ? { ...m, pstate, note } : m)));
  const apply = async (i: number) => {
    const p = msgs[i]?.proposal;
    if (!p) return;
    setP(i, 'applying');
    try { const r = await onApply(p); setP(i, r.ok ? 'applied' : 'failed', r.note); }
    catch { setP(i, 'failed', 'Something went wrong while saving. Nothing was lost, so you can try again.'); }
  };

  const chips = ['Help me set up my plan', 'Explain my current situation', ...(SUGGEST[tab] ?? [])];

  if (!open)
    return <button className="ai-fab" onClick={() => setOpen(true)} aria-label="Open assistant"><span aria-hidden="true">✨</span> Ask</button>;

  return (
    <section className="ai-panel" role="dialog" aria-label="Assistant">
      <header className="ai-head">
        <div className="grow"><b>✨ Assistant</b><span className="tiny soft">You’re on: {tabLabel}</span></div>
        {msgs.length > 0 && <button className="ib" onClick={() => { setMsgs([]); setErr(''); }} aria-label="Start a new chat" title="New chat">↺</button>}
        <button className="ib" onClick={() => setOpen(false)} aria-label="Close assistant">✕</button>
      </header>

      <div className="ai-body" aria-live="polite">
        {msgs.length === 0 && (
          <div className="ai-msg a">
            <p>Hi! I can explain your plan in plain language, tell you how any page works, and <b>set up your plan from a chat</b>: tell me your salary, paydays, bills and goals, and I’ll prepare it for you to review.</p>
            <p className="soft">Pick a question or type your own:</p>
          </div>
        )}
        {msgs.map((m, i) => (
          <React.Fragment key={i}>
            <div className={`ai-msg ${m.role === 'user' ? 'u' : 'a'}`}>{m.role === 'user' ? m.content : <Md text={m.content} />}</div>
            {m.proposal && <ProposalCard m={m} now={settingsNow} onApply={() => apply(i)} onDismiss={() => setP(i, 'dismissed')} />}
          </React.Fragment>
        ))}
        {busy && <div className="ai-msg a ai-typing" aria-label="Assistant is typing"><i /><i /><i /></div>}
        {err && <p className="err" role="alert">{err}</p>}
        {msgs.length === 0 && (
          <div className="ai-chips">
            {chips.map((c) => <button key={c} className="chip" onClick={() => send(c)}>{c}</button>)}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="ai-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea ref={taRef} className="inp" rows={1} maxLength={2000} placeholder="Ask a question, or tell me your situation…" aria-label="Your question"
          value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <button className="btn" type="submit" disabled={busy || !input.trim()}>Send</button>
      </form>
      <p className="ai-note tiny soft">AI can make mistakes, so double-check key numbers on the page. To answer, a summary of your plan is sent to Google’s free Gemini service, which may use it to improve its products. Chats aren’t saved by this app.</p>
    </section>
  );
}
