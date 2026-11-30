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

## Keeping your old v1/v2 data
Old rows have no owner, so they're hidden. After creating your account, uncomment and run the "claim" block at the bottom of `supabase_setup.sql` with your email.

## Security notes
- Row Level Security: every table is locked to `user_id = auth.uid()`; the public (anon) role has no access.
- Never put the `service_role` key in this app. Only the publishable/anon key belongs in `.env.local`.
- The page is served `no-store` and the session is re-checked when the browser restores a page from Back/Forward. Signing out removes your data from the page.
- Idle sign-out defaults to 10 minutes (Settings tab).
