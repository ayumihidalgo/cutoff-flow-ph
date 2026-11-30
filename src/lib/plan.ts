export type CatKey = 'household' | 'transpo' | 'treats' | 'other';

export interface BudgetSettings {
  id: string;
  salary_per_cutoff: number;
  household_per_cutoff: number;
  transpo_per_cutoff: number;
  wants_per_cutoff: number;
  cash_on_hand: number;
  bank1_td: number;
  bank2_savings: number;
  bank2_td: number;
  pay_day_1: number;
  pay_day_2: number;
  plan_start: string;
  plan_end: string;
}
export interface DebtItem {
  id: string;
  title: string;
  due_date: string;
  amount: number;
  unposted_buffer: number;
  cutoff_source: string;
  is_paid: boolean;
  kind: 'debt' | 'bill';
}
export interface Expense {
  id: string;
  spent_on: string;
  category: CatKey;
  amount: number;
  note: string | null;
}

export const CATS: { key: CatKey; label: string; emoji: string; field: keyof BudgetSettings | null }[] = [
  { key: 'household', label: 'Household', emoji: '🏠', field: 'household_per_cutoff' },
  { key: 'transpo', label: 'Transpo & meals', emoji: '🚌', field: 'transpo_per_cutoff' },
  { key: 'treats', label: 'Treats', emoji: '🧋', field: 'wants_per_cutoff' },
  { key: 'other', label: 'Other', emoji: '✨', field: null },
];

export const n = (v: unknown) => Number(v) || 0;
export const php = (v: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 }).format(v);
export const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const fmtDate = (s: string) => {
  if (!s) return '—';
  const d = new Date(s + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
};

export const DEFAULT_PLAN_START = '2026-11-30';
export const DEFAULT_PLAN_END = '2027-02-28';

export function normalizeSettings(raw: Partial<BudgetSettings> & { id: string }): BudgetSettings {
  return {
    id: raw.id,
    salary_per_cutoff: n(raw.salary_per_cutoff ?? 8200),
    household_per_cutoff: n(raw.household_per_cutoff ?? 3500),
    transpo_per_cutoff: n(raw.transpo_per_cutoff ?? 1500),
    wants_per_cutoff: n(raw.wants_per_cutoff ?? 0),
    cash_on_hand: n(raw.cash_on_hand ?? 6000),
    bank1_td: n(raw.bank1_td ?? 14870),
    bank2_savings: n(raw.bank2_savings ?? 8500),
    bank2_td: n(raw.bank2_td ?? 30000),
    pay_day_1: Math.min(31, Math.max(1, n(raw.pay_day_1 ?? 15) || 15)),
    pay_day_2: Math.min(31, Math.max(1, n(raw.pay_day_2 ?? 30) || 30)),
    plan_start: raw.plan_start || DEFAULT_PLAN_START,
    plan_end: raw.plan_end || DEFAULT_PLAN_END,
  };
}

export function normalizeDebt(raw: Partial<DebtItem> & Pick<DebtItem, 'id' | 'title' | 'due_date' | 'amount'>): DebtItem {
  const inferredKind: 'debt' | 'bill' = /monthly bill/i.test(raw.title) ? 'bill' : 'debt';
  return {
    id: raw.id,
    title: raw.title,
    due_date: raw.due_date,
    amount: n(raw.amount),
    unposted_buffer: n(raw.unposted_buffer),
    cutoff_source: raw.cutoff_source || 'auto',
    is_paid: Boolean(raw.is_paid),
    kind: raw.kind === 'bill' || raw.kind === 'debt' ? raw.kind : inferredKind,
  };
}

export interface Cutoff {
  date: string;
  start: string;
  end: string;
  status: 'closed' | 'current' | 'future';
  budget: Record<CatKey, number>;
  actual: Record<CatKey, number>;
  spend: number; // what the plan sets aside for this period
  borrowed: number;
  repaid: number;
  endWallet: number;
}
export interface Plan {
  cuts: Cutoff[];
  fundedBy: Record<string, number>; // debt id -> cutoff index (-1 = cash on hand)
  floats: { date: string; amount: number; repayDate?: string }[];
  shortfalls: { date: string; title: string; amount: number; fix: number }[];
  lowest: { amount: number; date: string } | null;
  currentIdx: number;
  totalSalary: number;
  totalSpend: number;
  unpaidTotal: number;
  netNew: number;
  reserves: number;
}

export function buildPlan(s: BudgetSettings, debts: DebtItem[], expenses: Expense[], today: string): Plan {
  const bud: Record<CatKey, number> = {
    household: n(s.household_per_cutoff),
    transpo: n(s.transpo_per_cutoff),
    treats: n(s.wants_per_cutoff),
    other: 0,
  };
  const planStart = /^\d{4}-\d{2}-\d{2}$/.test(s.plan_start) ? s.plan_start : DEFAULT_PLAN_START;
  const planEnd = /^\d{4}-\d{2}-\d{2}$/.test(s.plan_end) ? s.plan_end : DEFAULT_PLAN_END;
  const d1 = Math.min(31, Math.max(1, n(s.pay_day_1) || 15));
  const d2 = Math.min(31, Math.max(1, n(s.pay_day_2) || 30));
  const days = [...new Set([d1, d2])].sort((a, b) => a - b);
  const dates: string[] = [];
  const first = new Date(planStart + 'T00:00:00');
  if (!Number.isNaN(first.getTime()) && planStart < planEnd) {
    for (let i = 0; i < 48; i++) {
      const base = new Date(first.getFullYear(), first.getMonth() + i, 1);
      if (toISO(base) >= planEnd) break;
      const dim = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
      for (const d of days) {
        const iso = toISO(new Date(base.getFullYear(), base.getMonth(), Math.min(d, dim)));
        if (iso >= planStart && iso < planEnd) dates.push(iso);
      }
    }
  }

  const cuts: Cutoff[] = dates.map((date, i) => {
    const end = dates[i + 1] ?? planEnd;
    const actual: Record<CatKey, number> = { household: 0, transpo: 0, treats: 0, other: 0 };
    expenses.forEach((e) => {
      if (e.spent_on >= date && e.spent_on < end) actual[e.category] += n(e.amount);
    });
    const status = end <= today ? 'closed' : date <= today ? 'current' : 'future';
    const budTotal = CATS.reduce((t, c) => t + bud[c.key], 0);
    const actTotal = CATS.reduce((t, c) => t + actual[c.key], 0);
    const spend =
      status === 'closed'
        ? actTotal > 0 ? actTotal : budTotal
        : status === 'current'
          ? CATS.reduce((t, c) => t + Math.max(bud[c.key], actual[c.key]), 0)
          : budTotal;
    return { date, start: date, end, status, budget: bud, actual, spend, borrowed: 0, repaid: 0, endWallet: 0 };
  });

  const idxFor = (iso: string) => {
    let k = -1;
    cuts.forEach((c, i) => { if (c.date <= iso) k = i; });
    return k;
  };

  // Walk the calendar: paydays add salary minus the spending plan, bills take cash,
  // and any gap is floated from Bank 2 savings and repaid on the next payday.
  const fundedBy: Record<string, number> = {};
  type Ev = { date: string; pay: boolean; debt?: DebtItem; cut?: number };
  const events: Ev[] = [
    ...cuts.map((c, i) => ({ date: c.date, pay: true, cut: i })),
    ...debts.map((d) => {
      fundedBy[d.id] = idxFor(d.due_date);
      return { date: d.due_date, pay: false, debt: d };
    }).filter((e) => !e.debt!.is_paid),
  ].sort((a, b) => a.date.localeCompare(b.date) || Number(b.pay) - Number(a.pay));

  let wallet = n(s.cash_on_hand);
  let floatAvail = n(s.bank2_savings);
  let floatOut = 0;
  const floats: Plan['floats'] = [];
  const shortfalls: Plan['shortfalls'] = [];
  let lowest: Plan['lowest'] = null;
  const salary = n(s.salary_per_cutoff);

  for (const ev of events) {
    let title = 'Spending plan';
    if (ev.pay && ev.cut !== undefined) {
      wallet += salary - cuts[ev.cut].spend;
      if (floatOut > 0) {
        wallet -= floatOut;
        cuts[ev.cut].repaid = floatOut;
        floatAvail += floatOut;
        floats.forEach((f) => { if (!f.repayDate) f.repayDate = ev.date; });
        floatOut = 0;
      }
    } else if (ev.debt) {
      wallet -= n(ev.debt.amount) + n(ev.debt.unposted_buffer);
      title = ev.debt.title;
    }
    const k = idxFor(ev.date);
    if (wallet < 0) {
      const take = Math.min(-wallet, floatAvail);
      if (take > 0) {
        wallet += take; floatAvail -= take; floatOut += take;
        floats.push({ date: ev.date, amount: take });
        if (k >= 0) cuts[k].borrowed += take;
      }
      if (wallet < -0.005) {
        const paydaysBefore = Math.max(1, cuts.filter((c) => c.date <= ev.date).length);
        shortfalls.push({ date: ev.date, title, amount: -wallet, fix: Math.ceil(-wallet / paydaysBefore) });
      }
    }
    if (!lowest || wallet < lowest.amount) lowest = { amount: wallet, date: ev.date };
    if (k >= 0) cuts[k].endWallet = wallet;
  }

  const totalSalary = salary * cuts.length;
  const totalSpend = cuts.reduce((t, c) => t + c.spend, 0);
  const unpaidTotal = debts.filter((d) => !d.is_paid).reduce((t, d) => t + n(d.amount) + n(d.unposted_buffer), 0);
  const currentIdx = Math.max(0, cuts.map((c) => c.status).lastIndexOf('current'));
  return {
    cuts, fundedBy, floats, shortfalls, lowest, currentIdx, totalSalary, totalSpend, unpaidTotal,
    netNew: n(s.cash_on_hand) + totalSalary - totalSpend - unpaidTotal,
    reserves: n(s.bank1_td) + n(s.bank2_savings) + n(s.bank2_td),
  };
}
