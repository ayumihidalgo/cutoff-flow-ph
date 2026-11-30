-- CutoffFlow PH v2 — safe to run on a fresh project OR on top of v1 (nothing is deleted).
-- Run in the Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql

CREATE TABLE IF NOT EXISTS budget_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_key TEXT UNIQUE NOT NULL DEFAULT 'default',
  salary_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 8200.00,
  household_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 3500.00,
  transpo_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 1500.00,
  cash_on_hand NUMERIC(10,2) NOT NULL DEFAULT 6000.00,
  bank1_td NUMERIC(10,2) NOT NULL DEFAULT 14870.00,
  bank2_savings NUMERIC(10,2) NOT NULL DEFAULT 8500.00,
  bank2_td NUMERIC(10,2) NOT NULL DEFAULT 30000.00,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  unposted_buffer NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  cutoff_source TEXT NOT NULL DEFAULT 'auto',
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- v2 additions
ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS wants_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS pay_day_1 INT NOT NULL DEFAULT 15;   -- 1st cutoff of the month
ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS pay_day_2 INT NOT NULL DEFAULT 30;   -- 2nd cutoff (clamped to month end, e.g. Feb 28)
ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS plan_start DATE NOT NULL DEFAULT '2026-11-30';
ALTER TABLE budget_settings ADD COLUMN IF NOT EXISTS plan_end DATE NOT NULL DEFAULT '2027-02-28'; -- paydays before this date count
ALTER TABLE debts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'debt' CHECK (kind IN ('debt','bill'));

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  category TEXT NOT NULL CHECK (category IN ('household','transpo','treats','other')),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS expenses_spent_on_idx ON expenses (spent_on DESC);

-- Seed profile + schedule (only if empty)
INSERT INTO budget_settings (profile_key) VALUES ('default') ON CONFLICT (profile_key) DO NOTHING;

INSERT INTO debts (title, due_date, amount, unposted_buffer, kind)
SELECT v.title, v.due_date::date, v.amount::numeric, v.buffer::numeric, v.kind
FROM (VALUES
  ('Nov Monthly Bill (28th)', '2026-11-28', 1085.00, 0.00, 'bill'),
  ('Debt 2 (Dec 5)',          '2026-12-05', 4928.01, 0.00, 'debt'),
  ('Debt 1 (Dec 7)',          '2026-12-07', 4928.00, 0.00, 'debt'),
  ('Dec Monthly Bill (28th)', '2026-12-28', 1085.00, 0.00, 'bill'),
  ('Debt 3 (Jan 5 + Unposted Buffer)', '2027-01-05', 2477.70, 500.00, 'debt'),
  ('Jan Monthly Bill (28th)', '2027-01-28', 1085.00, 0.00, 'bill'),
  ('Debt 4 (Feb 5)',          '2027-02-05', 1305.92, 0.00, 'debt'),
  ('Feb Monthly Bill (28th)', '2027-02-28', 1085.00, 0.00, 'bill')
) AS v(title, due_date, amount, buffer, kind)
WHERE NOT EXISTS (SELECT 1 FROM debts);

-- If you ran v1, tag your existing monthly bills
UPDATE debts SET kind = 'bill' WHERE title ILIKE '%Monthly Bill%';
