# CutoffFlow PH 💸 (v3)

## 1. Database
Run `supabase_setup.sql` in the Supabase SQL Editor. It is safe on a fresh project or over v1/v2 data.

## 2. Auth settings (Supabase dashboard → Authentication)
- **Sign In / Providers → Email:** keep "Allow new users to sign up" ON and **Confirm email** ON. Set the minimum password length to 10 or more.
- **URL Configuration:** set **Site URL** to your app URL (`http://localhost:3000` while developing, your real domain once deployed) and add it to **Redirect URLs**. Confirmation and reset links come back to it.

## 3. Run
```
cp .env.example .env.local   # paste your project URL + publishable key
npm install
npm run dev
```
Open http://localhost:3000 → **Create account** → confirm via the email → sign in.

## 4. AI assistant (optional, free)
The ✨ Ask button explains the user's current plan and answers questions about how each page works and its limits. It runs on Google's **free** Gemini API.
1. Create a free key at https://aistudio.google.com/apikey (no credit card) and put it in `.env.local` as `GEMINI_API_KEY` (server-side only; do NOT prefix it with `NEXT_PUBLIC_`). On your host (e.g. Vercel) add it as an environment variable too.
2. Optional: set `GEMINI_MODELS` to a comma-separated list. The server tries them in order and falls back to the next if one is busy or rate-limited (default `gemini-3.5-flash,gemini-3.1-flash-lite,gemini-2.5-flash`).
- The key stays on the server. `/api/assistant` only answers signed-in users and allows 20 questions per user per 10 minutes (best effort, per server instance).
- Free-tier limits are shared by everyone using your key and can change; when they are hit, the assistant shows a "busy, try again" message and the rest of the app is unaffected.
- Privacy: for each question, a summary of the user's plan (numbers, bill names, recent expense notes) and the chat so far is sent to the Gemini API. **On Google's free tier, this content may be used to improve Google's products**; the paid tier does not do that. Nothing is saved by this app. Mention this to anyone you share the app with, and consider the paid tier if you invite other people.
- **Set up your plan by chatting:** the user can say "Help me set up my plan" and describe their salary, paydays, cash, bills, extra income and goals. The assistant asks for anything missing, then shows a preview card (settings are shown as old → new). **Nothing is saved until the user taps "Apply to my plan".** The AI never writes to the database itself: the server checks and cleans its suggestion (`src/lib/proposal.ts`: numbers, dates, sizes, max 30 bills), and Apply saves through the user's own signed-in session, so your row-level security rules still apply. It only updates the Settings values shown on the card, adds bills/income/goals (skipping duplicates), and never deletes anything or touches plan dates.
- The assistant is not financial advice. If you add or change features, update `src/lib/assistant-kb.ts` so it keeps describing them correctly.
- Without the key, the app works normally and the assistant shows a friendly "not set up" message.

## 5. What's new in v7
- **Overview:** greeting with a ＋ Quick add button, "Spending heads-up" alerts (a category at 80%+ of budget), a **Cash outlook** line chart, a **Coming up** list, and a roadmap that scrolls to and outlines the current cutoff.
- **Expenses:** "Where it went" donut chart, **Insights** (daily average, pace vs budget, comparison with the last cutoff), search and category filters, "Show more", and CSV export.
- **Quick add expense:** from the sidebar, the Overview, or the round ＋ in the phone's bottom bar.
- **Undo:** deleting an expense, bill, income or goal shows an Undo for about 6 seconds.
- **Savings:** a rough "when could I reach this goal" estimate and a **+ Custom** top-up.
- **Settings:** Auto/Light/Dark theme, an optional display name (both saved on this device only), and downloads for CSV and a full JSON backup.
- **Phones:** bottom tab bar, loading skeletons, friendly empty states, and the app can be installed to the home screen ("Add to Home Screen").
- No database changes are needed for v7. Charts are plain SVG (no new libraries). If you add or change features, keep `src/lib/assistant-kb.ts` in sync.

## Keeping your old v1/v2 data
Old rows have no owner, so they're hidden. After creating your account, uncomment and run the "claim" block at the bottom of `supabase_setup.sql` with your email (it covers all five tables: settings, debts, expenses, extra income and goals).

## Security notes
- Row Level Security: every table is locked to `user_id = auth.uid()`; the public (anon) role has no access.
- Never put the `service_role` key in this app. Only the publishable/anon key belongs in `.env.local`.
- The page is served `no-store` and the session is re-checked when the browser restores a page from Back/Forward. Signing out removes your data from the page.
- Idle sign-out defaults to 10 minutes (Settings tab).
