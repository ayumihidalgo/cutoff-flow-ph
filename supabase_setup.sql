-- CutoffFlow PH v3 — accounts + private data. Safe to run on a fresh project or over v1/v2 (nothing is deleted).
-- Run in the Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql

CREATE TABLE IF NOT EXISTS budget_settings (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE IF NOT EXISTS debts            (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE IF NOT EXISTS expenses         (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE IF NOT EXISTS extra_income     (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE IF NOT EXISTS goals            (id UUID PRIMARY KEY DEFAULT gen_random_uuid());

-- budget_settings
ALTER TABLE budget_settings
  ADD COLUMN IF NOT EXISTS profile_key TEXT NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS salary_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS household_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transpo_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wants_per_cutoff NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_on_hand NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank1_td NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank2_savings NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank2_td NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pay_day_1 INT NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS pay_day_2 INT NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS plan_start DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS plan_end DATE NOT NULL DEFAULT (CURRENT_DATE + 90),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
-- New accounts start from zero (existing rows keep their values)
ALTER TABLE budget_settings
  ALTER COLUMN salary_per_cutoff SET DEFAULT 0, ALTER COLUMN household_per_cutoff SET DEFAULT 0,
  ALTER COLUMN transpo_per_cutoff SET DEFAULT 0, ALTER COLUMN cash_on_hand SET DEFAULT 0,
  ALTER COLUMN bank1_td SET DEFAULT 0, ALTER COLUMN bank2_savings SET DEFAULT 0, ALTER COLUMN bank2_td SET DEFAULT 0,
  ALTER COLUMN plan_start SET DEFAULT CURRENT_DATE, ALTER COLUMN plan_end SET DEFAULT (CURRENT_DATE + 90);
ALTER TABLE budget_settings DROP CONSTRAINT IF EXISTS budget_settings_profile_key_key;

-- debts
ALTER TABLE debts
  ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unposted_buffer NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutoff_source TEXT NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'debt',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
UPDATE debts SET kind = 'bill' WHERE title ILIKE '%Monthly Bill%' AND kind = 'debt';

-- expenses / extra income / goals
ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS note TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE extra_income
  ADD COLUMN IF NOT EXISTS received_on DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '';
ALTER TABLE goals
  ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS target NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS saved NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Ownership + Row Level Security: every row belongs to one signed-in user and only they can touch it.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['budget_settings','debts','expenses','extra_income','goals'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', t || '_user_idx', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "own rows" ON %I', t);
    EXECUTE format('CREATE POLICY "own rows" ON %I FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid())', t);
    EXECUTE format('REVOKE ALL ON %I FROM anon', t);
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS budget_settings_one_per_user ON budget_settings (user_id);

-- ------------------------------------------------------------------
-- Upgrading from v1/v2? Your old rows have no owner yet, so nobody can see them.
-- After you create your account (Authentication > Users, or sign up on the site), run this ONCE
-- with your email. It claims every ownerless row in all five tables, and it is all-or-nothing:
-- if anything fails, nothing changes.
--
-- DO $$
-- DECLARE uid UUID := (SELECT id FROM auth.users WHERE email = 'you@example.com');
-- BEGIN
--   IF uid IS NULL THEN RAISE EXCEPTION 'No account with that email yet. Create it first.'; END IF;
--   -- The app creates an empty settings row on first login. Replace it with your old one.
--   IF EXISTS (SELECT 1 FROM budget_settings WHERE user_id IS NULL) THEN
--     DELETE FROM budget_settings WHERE user_id = uid;
--     UPDATE budget_settings SET user_id = uid
--       WHERE id = (SELECT id FROM budget_settings WHERE user_id IS NULL ORDER BY updated_at DESC NULLS LAST LIMIT 1);
--   END IF;
--   UPDATE debts        SET user_id = uid WHERE user_id IS NULL;
--   UPDATE expenses     SET user_id = uid WHERE user_id IS NULL;
--   UPDATE extra_income SET user_id = uid WHERE user_id IS NULL;
--   UPDATE goals        SET user_id = uid WHERE user_id IS NULL;
-- END $$;
-- ------------------------------------------------------------------
