// A "proposal" is a set of plan changes the AI suggests. The AI can never save anything itself:
// the server validates the proposal, the user previews it, and only the user's tap on "Apply"
// writes it (through the user's own signed-in session, so database rules still apply).

export const SETTING_KEYS = [
  'salary_per_cutoff', 'cash_on_hand', 'household_per_cutoff', 'transpo_per_cutoff', 'wants_per_cutoff',
  'bank1_td', 'bank2_savings', 'bank2_td', 'pay_day_1', 'pay_day_2',
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export const SETTING_LABELS: Record<SettingKey, string> = {
  salary_per_cutoff: 'Salary per cutoff', cash_on_hand: 'Cash on hand today',
  household_per_cutoff: 'Household budget', transpo_per_cutoff: 'Transpo & meals budget', wants_per_cutoff: 'Treats budget',
  bank1_td: 'Bank 1 time deposit', bank2_savings: 'Bank 2 savings (float)', bank2_td: 'Bank 2 time deposit',
  pay_day_1: '1st payday (day of month)', pay_day_2: '2nd payday (day of month)',
};

export type ProposalBill = { title: string; kind: 'bill' | 'debt'; due_date: string; amount: number; unposted_buffer: number };
export type ProposalIncome = { received_on: string; amount: number; source: string };
export type ProposalGoal = { name: string; target: number; saved: number };
export type Proposal = {
  settings?: Partial<Record<SettingKey, number>>;
  bills?: ProposalBill[];
  income?: ProposalIncome[];
  goals?: ProposalGoal[];
};

const MAX = { bills: 30, income: 12, goals: 8 };
const BUDGET_KEYS = new Set<SettingKey>(['household_per_cutoff', 'transpo_per_cutoff', 'wants_per_cutoff']);
const DAY_KEYS = new Set<SettingKey>(['pay_day_1', 'pay_day_2']);

const num = (v: unknown, max = 100_000_000): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[₱,\s]/g, '')) : NaN;
  if (!Number.isFinite(x) || x < 0 || x > max) return null;
  return Math.round(x * 100) / 100;
};
const text = (v: unknown, len = 60): string => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, len);
const date = (v: unknown): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  const y = Number(v.slice(0, 4));
  return y >= 2000 && y <= 2100 ? v : null;
};
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Keep only what is valid. Anything unusable is dropped; if nothing is left, returns null. */
export function sanitizeProposal(raw: unknown): Proposal | null {
  const r = obj(raw);
  if (!r) return null;
  const out: Proposal = {};

  const st = obj(r.settings);
  if (st) {
    const settings: Partial<Record<SettingKey, number>> = {};
    for (const k of SETTING_KEYS) {
      if (!(k in st)) continue;
      let v = num(st[k], BUDGET_KEYS.has(k) ? 10_000 : 100_000_000);
      if (v === null) continue;
      if (DAY_KEYS.has(k)) { v = Math.round(v); if (v < 1 || v > 31) continue; }
      settings[k] = v;
    }
    if (Object.keys(settings).length) out.settings = settings;
  }

  if (Array.isArray(r.bills)) {
    const bills: ProposalBill[] = [];
    for (const b of r.bills.slice(0, MAX.bills)) {
      const o = obj(b); if (!o) continue;
      const title = text(o.title), due = date(o.due_date), amount = num(o.amount);
      if (!title || !due || amount === null || amount <= 0) continue;
      bills.push({ title, kind: o.kind === 'debt' ? 'debt' : 'bill', due_date: due, amount, unposted_buffer: num(o.unposted_buffer) ?? 0 });
    }
    if (bills.length) out.bills = bills;
  }

  if (Array.isArray(r.income)) {
    const income: ProposalIncome[] = [];
    for (const i of r.income.slice(0, MAX.income)) {
      const o = obj(i); if (!o) continue;
      const on = date(o.received_on), amount = num(o.amount);
      if (!on || amount === null || amount <= 0) continue;
      income.push({ received_on: on, amount, source: text(o.source) || 'Extra income' });
    }
    if (income.length) out.income = income;
  }

  if (Array.isArray(r.goals)) {
    const goals: ProposalGoal[] = [];
    for (const g of r.goals.slice(0, MAX.goals)) {
      const o = obj(g); if (!o) continue;
      const name = text(o.name), target = num(o.target);
      if (!name || target === null || target <= 0) continue;
      goals.push({ name, target, saved: Math.min(num(o.saved) ?? 0, target) });
    }
    if (goals.length) out.goals = goals;
  }

  return Object.keys(out).length ? out : null;
}

/** Splits the model's reply into the text people read and the optional machine-readable proposal block. */
export function extractProposal(reply: string): { text: string; proposal: Proposal | null } {
  const m = reply.match(/<<<PLAN([\s\S]*?)PLAN>>>/);
  // also remove an unfinished block (the model ran out of room) so raw JSON never shows in chat
  const cleaned = reply.replace(/<<<PLAN[\s\S]*?PLAN>>>/g, '').replace(/<<<PLAN[\s\S]*$/, '').trim();
  if (!m) return { text: cleaned, proposal: null };
  const body = m[1].trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return { text: cleaned, proposal: sanitizeProposal(JSON.parse(body)) }; }
  catch { return { text: cleaned, proposal: null }; }
}
