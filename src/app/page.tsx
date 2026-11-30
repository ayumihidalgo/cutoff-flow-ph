'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  CheckCircle2,
  Circle,
  Lock,
  Plus,
  Trash2,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

interface BudgetSettings {
  id: string;
  salary_per_cutoff: number;
  household_per_cutoff: number;
  transpo_per_cutoff: number;
  cash_on_hand: number;
  bank1_td: number;
  bank2_savings: number;
  bank2_td: number;
}

interface DebtItem {
  id: string;
  title: string;
  due_date: string;
  amount: number;
  unposted_buffer: number;
  cutoff_source: string;
  is_paid: boolean;
}

const php = (val: number) =>
  new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(val);

export default function CutoffFlowDashboard() {
  const [settings, setSettings] = useState<BudgetSettings | null>(null);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newDueDate, setNewDueDate] = useState('2027-02-15');
  const [newAmount, setNewAmount] = useState('');
  const [newCutoffSource, setNewCutoffSource] = useState('Feb 15 Cutoff');

  const fetchData = async () => {
    setLoading(true);
    const [{ data: settingsData }, { data: debtsData }] = await Promise.all([
      supabase.from('budget_settings').select('*').eq('profile_key', 'default').single(),
      supabase.from('debts').select('*').order('due_date', { ascending: true }),
    ]);

    if (settingsData) setSettings(settingsData);
    if (debtsData) setDebts(debtsData);
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const toggleDebtPaid = async (debt: DebtItem) => {
    const updatedStatus = !debt.is_paid;
    setDebts((prev) =>
      prev.map((d) => (d.id === debt.id ? { ...d, is_paid: updatedStatus } : d))
    );
    await supabase.from('debts').update({ is_paid: updatedStatus }).eq('id', debt.id);
  };

  const addDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle || !newAmount) return;
    setSaving(true);
    const { data, error } = await supabase
      .from('debts')
      .insert({
        title: newTitle,
        due_date: newDueDate,
        amount: parseFloat(newAmount),
        unposted_buffer: 0,
        cutoff_source: newCutoffSource,
        is_paid: false,
      })
      .select()
      .single();

    if (!error && data) {
      setDebts((prev) =>
        [...prev, data].sort((a, b) => a.due_date.localeCompare(b.due_date))
      );
      setNewTitle('');
      setNewAmount('');
    }
    setSaving(false);
  };

  const deleteDebt = async (id: string) => {
    setDebts((prev) => prev.filter((d) => d.id !== id));
    await supabase.from('debts').delete().eq('id', id);
  };

  const updateAllowance = async (field: keyof BudgetSettings, value: number) => {
    if (!settings) return;
    const updated = { ...settings, [field]: value };
    setSettings(updated);
    await supabase.from('budget_settings').update({ [field]: value }).eq('id', settings.id);
  };

  const summary = useMemo(() => {
    if (!settings) return null;
    const cutoffs = 6;
    const totalSalary = Number(settings.salary_per_cutoff) * cutoffs;
    const totalInflow = totalSalary + Number(settings.cash_on_hand);
    const totalHousehold = Number(settings.household_per_cutoff) * cutoffs;
    const totalTranspo = Number(settings.transpo_per_cutoff) * cutoffs;

    const totalDebts = debts.reduce(
      (sum, d) => sum + Number(d.amount) + Number(d.unposted_buffer),
      0
    );
    const paidDebts = debts
      .filter((d) => d.is_paid)
      .reduce((sum, d) => sum + Number(d.amount) + Number(d.unposted_buffer), 0);

    const totalOutflow = totalHousehold + totalTranspo + totalDebts;
    const netNewSavings = totalInflow - totalOutflow;
    const untouchedBankReserves =
      Number(settings.bank1_td) +
      Number(settings.bank2_savings) +
      Number(settings.bank2_td);

    return {
      totalSalary,
      totalInflow,
      totalHousehold,
      totalTranspo,
      totalDebts,
      paidDebts,
      remainingDebts: totalDebts - paidDebts,
      totalOutflow,
      netNewSavings,
      untouchedBankReserves,
      projectedTotalWealth: untouchedBankReserves + netNewSavings,
    };
  }, [settings, debts]);

  if (loading || !settings || !summary) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600">
        <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Loading Supabase ledger...
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
              <ShieldCheck className="w-3.5 h-3.5" /> Connected to Supabase Postgres
            </span>
            <h1 className="text-2xl font-bold mt-2">CutoffFlow PH — Debt & Savings Tracker</h1>
            <p className="text-sm text-slate-500">
              Nov 28, 2026 – Feb 28, 2027 • Salary-funded payoff with locked bank reserves
            </p>
          </div>
          <div className="text-left md:text-right bg-slate-900 text-white px-5 py-4 rounded-xl">
            <p className="text-xs text-slate-400 uppercase tracking-wider">Projected End-of-Feb Total</p>
            <p className="text-2xl font-bold text-emerald-400">
              {php(summary.projectedTotalWealth)}
            </p>
            <p className="text-xs text-slate-300 mt-0.5">
              {php(summary.untouchedBankReserves)} locked + {php(summary.netNewSavings)} new cash
            </p>
          </div>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>TOTAL INFLOW (+)</span>
              <ArrowUpRight className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-xl font-bold text-emerald-600 mt-2">+{php(summary.totalInflow)}</p>
            <p className="text-xs text-slate-500 mt-1">
              6 cutoffs ({php(summary.totalSalary)}) + {php(settings.cash_on_hand)} cash
            </p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>TOTAL OUTFLOW (−)</span>
              <ArrowDownRight className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-xl font-bold text-rose-600 mt-2">−{php(summary.totalOutflow)}</p>
            <p className="text-xs text-slate-500 mt-1">
              Household + Transpo + All Debts
            </p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>NET NEW CASH SAVED (+)</span>
              <Wallet className="w-4 h-4 text-blue-600" />
            </div>
            <p
              className={`text-xl font-bold mt-2 ${
                summary.netNewSavings >= 0 ? 'text-blue-600' : 'text-rose-600'
              }`}
            >
              {summary.netNewSavings >= 0 ? '+' : ''}
              {php(summary.netNewSavings)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Saved purely from salary surplus</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>LOCKED BANK RESERVES</span>
              <Lock className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-xl font-bold text-slate-900 mt-2">
              {php(summary.untouchedBankReserves)}
            </p>
            <p className="text-xs text-slate-500 mt-1">100% Untouched through Feb 2027</p>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="font-semibold text-base flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600" /> Untouched Bank Reserves
              </h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between p-3 bg-slate-50 rounded-xl">
                  <div>
                    <p className="font-medium">Bank 1 (Time Deposit)</p>
                    <p className="text-xs text-slate-500">₱16,000 − ₱1,130 (2×₱565)</p>
                  </div>
                  <span className="font-semibold">{php(settings.bank1_td)}</span>
                </div>
                <div className="flex justify-between p-3 bg-slate-50 rounded-xl">
                  <div>
                    <p className="font-medium">Bank 2 (Savings)</p>
                    <p className="text-xs text-slate-500">₱1,750 Nov 30 float repaid Dec 15</p>
                  </div>
                  <span className="font-semibold">{php(settings.bank2_savings)}</span>
                </div>
                <div className="flex justify-between p-3 bg-slate-50 rounded-xl">
                  <div>
                    <p className="font-medium">Bank 2 (Time Deposit)</p>
                    <p className="text-xs text-slate-500">Matures Dec 14, 2026</p>
                  </div>
                  <span className="font-semibold">{php(settings.bank2_td)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="font-semibold text-base">Cutoff Allocations (Auto-Saved)</h2>
              <div className="space-y-4 text-sm">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-600">Household Share / Cutoff (−)</span>
                    <span className="font-semibold">−{php(settings.household_per_cutoff)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={6000}
                    step={100}
                    value={settings.household_per_cutoff}
                    onChange={(e) =>
                      updateAllowance('household_per_cutoff', Number(e.target.value))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-slate-600">Work Transpo & Meals / Cutoff (−)</span>
                    <span className="font-semibold">−{php(settings.transpo_per_cutoff)}</span>
                  </div>
                  <input
                    type="range"
                    min={500}
                    max={4000}
                    step={100}
                    value={settings.transpo_per_cutoff}
                    onChange={(e) =>
                      updateAllowance('transpo_per_cutoff', Number(e.target.value))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-lg">Scheduled Debts & Monthly 28th Bills</h2>
                <p className="text-xs text-slate-500">
                  Paid: {php(summary.paidDebts)} • Remaining: {php(summary.remainingDebts)}
                </p>
              </div>
              <span className="text-sm font-semibold text-rose-600 bg-rose-50 px-3 py-1 rounded-full">
                Total Outflow: −{php(summary.totalDebts)}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {debts.map((debt) => {
                const totalItem = Number(debt.amount) + Number(debt.unposted_buffer);
                return (
                  <div
                    key={debt.id}
                    className="py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 px-2 rounded-xl transition"
                  >
                    <button
                      onClick={() => toggleDebtPaid(debt)}
                      className="flex items-start gap-3 text-left flex-1"
                    >
                      {debt.is_paid ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-300 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <p
                          className={`font-medium text-sm ${
                            debt.is_paid ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {debt.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          Due: <span className="font-medium">{debt.due_date}</span> • Source:{' '}
                          {debt.cutoff_source}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-3">
                      <span
                        className={`text-sm font-semibold ${
                          debt.is_paid ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        −{php(totalItem)}
                      </span>
                      <button
                        onClick={() => deleteDebt(debt.id)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="Delete bill"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={addDebt}
              className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <input
                type="text"
                placeholder="Bill / Debt name"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm"
                required
              />
              <input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm"
                required
              />
              <input
                type="number"
                step="0.01"
                placeholder="Amount (₱)"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                className="border border-slate-200 rounded-xl px-3 py-2 text-sm"
                required
              />
              <button
                type="submit"
                disabled={saving}
                className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl px-4 py-2 text-sm font-medium flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Add Bill
              </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}
