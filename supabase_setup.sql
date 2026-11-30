-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard/project/_/sql)

-- 1. Financial Profile & Bank Reserves
CREATE TABLE IF NOT EXISTS budget_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_key TEXT UNIQUE NOT NULL DEFAULT 'default',
  salary_per_cutoff NUMERIC(10, 2) NOT NULL DEFAULT 8200.00,
  household_per_cutoff NUMERIC(10, 2) NOT NULL DEFAULT 3500.00,
  transpo_per_cutoff NUMERIC(10, 2) NOT NULL DEFAULT 1500.00,
  cash_on_hand NUMERIC(10, 2) NOT NULL DEFAULT 6000.00,
  bank1_td NUMERIC(10, 2) NOT NULL DEFAULT 14870.00,
  bank2_savings NUMERIC(10, 2) NOT NULL DEFAULT 8500.00,
  bank2_td NUMERIC(10, 2) NOT NULL DEFAULT 30000.00,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Debts & Recurring Monthly Bills
CREATE TABLE IF NOT EXISTS debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(10, 2) NOT NULL,
  unposted_buffer NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  cutoff_source TEXT NOT NULL,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed Your Exact Starting Profile
INSERT INTO budget_settings (
  profile_key, salary_per_cutoff, household_per_cutoff, transpo_per_cutoff,
  cash_on_hand, bank1_td, bank2_savings, bank2_td
) VALUES (
  'default', 8200.00, 3500.00, 1500.00,
  6000.00, 14870.00, 8500.00, 30000.00
) ON CONFLICT (profile_key) DO NOTHING;

-- Seed Your Exact Centavo Debts & Monthly 28th Bills
INSERT INTO debts (title, due_date, amount, unposted_buffer, cutoff_source, is_paid) VALUES
  ('Nov Monthly Bill (28th)', '2026-11-28', 1085.00, 0.00, 'Cash on Hand', FALSE),
  ('Debt 2 (Dec 5)', '2026-12-05', 4928.01, 0.00, 'Cash on Hand + Nov 30 Cutoff', FALSE),
  ('Debt 1 (Dec 7)', '2026-12-07', 4928.00, 0.00, 'Nov 30 Cutoff', FALSE),
  ('Dec Monthly Bill (28th)', '2026-12-28', 1085.00, 0.00, 'Dec 15 Hold / Dec 30 Cutoff', FALSE),
  ('Debt 3 (Jan 5 + Unposted Buffer)', '2027-01-05', 2477.70, 500.00, 'Dec 30 Cutoff', FALSE),
  ('Jan Monthly Bill (28th)', '2027-01-28', 1085.00, 0.00, 'Jan 15 Hold / Jan 30 Cutoff', FALSE),
  ('Debt 4 (Feb 5)', '2027-02-05', 1305.92, 0.00, 'Jan 30 Cutoff', FALSE),
  ('Feb Monthly Bill (28th)', '2027-02-28', 1085.00, 0.00, 'Feb 15 Hold', FALSE);
