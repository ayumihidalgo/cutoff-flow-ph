import { BudgetSettings, CATS, DebtItem, Expense, ExtraIncome, Goal, Plan, daysBetween, n } from './plan';

const r2 = (v: number) => Math.round(v * 100) / 100;
const clip = (v: string | null | undefined, max = 60) => (v ?? '').slice(0, max);

export interface SnapshotInput {
  s: BudgetSettings;
  debts: DebtItem[];
  expenses: Expense[];
  extras: ExtraIncome[];
  goals: Goal[];
  plan: Plan;
  today: string;
  tabLabel: string;
  // values the Dashboard already computes, passed in so the assistant never disagrees with the screen
  status: { label: string; message: string };
  remaining: number;
  daysLeft: number;
  safe: number;
  debtTotal: number;
  debtPaid: number;
  lastDebtDue: string | null;
  fits: { title: string; total: number } | null;
}

/** Compact JSON describing what the user currently sees. Capped so the request stays small. */
export function buildSnapshot(i: SnapshotInput) {
  const { s, plan, today } = i;
  const tot = (d: DebtItem) => n(d.amount) + n(d.unposted_buffer);
  const fundedBy = (d: DebtItem) => (plan.fundedBy[d.id] >= 0 && plan.cuts[plan.fundedBy[d.id]] ? plan.cuts[plan.fundedBy[d.id]].date : 'cash on hand');
  const cur = plan.cuts[plan.currentIdx];

  const item = (d: DebtItem) => ({
    title: clip(d.title, 50), type: d.kind, due: d.due_date, amount: r2(n(d.amount)), buffer: r2(n(d.unposted_buffer)),
    total: r2(tot(d)), paid: d.is_paid, overdue: !d.is_paid && d.due_date < today, fundedBy: fundedBy(d),
  });
  const unpaid = i.debts.filter((d) => !d.is_paid);
  const paid = i.debts.filter((d) => d.is_paid);
  const from = Math.max(0, plan.currentIdx - 1);

  return {
    today,
    currentPage: i.tabLabel,
    status: i.status,
    settings: {
      salaryPerCutoff: r2(n(s.salary_per_cutoff)), cashOnHand: r2(n(s.cash_on_hand)),
      bank1TimeDeposit: r2(n(s.bank1_td)), bank2Savings: r2(n(s.bank2_savings)), bank2TimeDeposit: r2(n(s.bank2_td)),
      paydays: [n(s.pay_day_1), n(s.pay_day_2)], planStarts: s.plan_start, planEnds: s.plan_end,
      budgetPerCutoff: { household: r2(n(s.household_per_cutoff)), transpo: r2(n(s.transpo_per_cutoff)), treats: r2(n(s.wants_per_cutoff)), other: 0 },
    },
    headline: {
      lockedReserves: r2(plan.reserves), projectedNewSavings: r2(plan.netNew), projectedTotalByPlanEnd: r2(plan.reserves + plan.netNew),
      safeToPrepayOrSetAside: plan.shortfalls.length ? 0 : r2(i.safe),
      lowestBalance: plan.lowest ? { amount: r2(plan.lowest.amount), date: plan.lowest.date } : null,
      safeToSpendToday: r2(i.remaining / i.daysLeft), budgetLeftThisCutoff: r2(i.remaining), daysLeftInCutoff: i.daysLeft,
      largestDebtThatFits: i.fits ? { title: clip(i.fits.title, 50), total: r2(i.fits.total) } : null,
      unpaidTotal: r2(plan.unpaidTotal),
      debt: { total: r2(i.debtTotal), paid: r2(i.debtPaid), debtFreeDate: i.lastDebtDue },
    },
    nextUp: unpaid[0] ? { ...item(unpaid[0]), daysUntilDue: daysBetween(today, unpaid[0].due_date) } : null,
    shortfalls: plan.shortfalls.slice(0, 5).map((x) => ({ date: x.date, item: clip(x.title, 50), short: r2(x.amount), trimPerCutoffToFix: r2(x.fix) })),
    floats: plan.floats.slice(0, 8).map((f) => ({ date: f.date, borrowed: r2(f.amount), repaidOn: f.repayDate ?? 'next payday' })),
    currentCutoff: cur ? {
      start: cur.start, end: cur.end,
      categories: CATS.map((c) => ({ category: c.label, spent: r2(cur.actual[c.key]), budget: r2(cur.budget[c.key]), over: cur.actual[c.key] > cur.budget[c.key] })),
    } : null,
    cutoffs: {
      totalInPlan: plan.cuts.length, shownFrom: plan.cuts[from]?.date ?? null,
      list: plan.cuts.slice(from, from + 14).map((c) => ({
        date: c.date, status: c.status, spendReserved: r2(c.spend),
        spentLogged: r2(CATS.reduce((t, k) => t + c.actual[k.key], 0)), budget: r2(CATS.reduce((t, k) => t + c.budget[k.key], 0)),
        borrowed: r2(c.borrowed), repaid: r2(c.repaid), leftAfter: r2(c.endWallet),
      })),
    },
    items: { unpaid: unpaid.slice(0, 30).map(item), recentlyPaid: paid.slice(-8).map(item), counts: { unpaid: unpaid.length, paid: paid.length } },
    extraIncome: i.extras.slice(0, 10).map((x) => ({ date: x.received_on, amount: r2(n(x.amount)), source: clip(x.source, 40), insidePlan: x.received_on >= s.plan_start && x.received_on < s.plan_end })),
    goals: i.goals.slice(0, 10).map((g) => ({ name: clip(g.name, 40), saved: r2(n(g.saved)), target: r2(n(g.target)) })),
    recentExpenses: i.expenses.slice(0, 10).map((e) => ({ date: e.spent_on, category: e.category, amount: r2(n(e.amount)), note: clip(e.note, 50) })),
    totals: { expensesLogged: i.expenses.length, salaryInPlan: r2(plan.totalSalary), extraIncomeInPlan: r2(plan.extraTotal), plannedSpendInPlan: r2(plan.totalSpend) },
  };
}
