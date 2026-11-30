'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import Auth from '@/components/Auth';
import Dashboard from '@/components/Dashboard';

export default function Page() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    const refresh = () => supabase.auth.getSession().then(({ data }) => setSession(data.session)).catch(() => setSession(null));
    refresh();
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    // Back/Forward cache: re-check the session whenever the browser restores this page.
    const onShow = (e: PageTransitionEvent) => e.persisted && refresh();
    window.addEventListener('pageshow', onShow);
    return () => { data.subscription.unsubscribe(); window.removeEventListener('pageshow', onShow); };
  }, []);

  // Signed out: wipe any tab hash so history entries never point at private pages.
  useEffect(() => {
    if (session === null) history.replaceState(null, '', window.location.pathname);
  }, [session]);

  const signOut = useCallback(() => { supabase.auth.signOut(); }, []);

  if (session === undefined) return <main className="auth"><p className="soft">Loading…</p></main>;
  if (!session || recovery) return <Auth recovery={recovery} onDone={() => setRecovery(false)} />;
  return <Dashboard email={session.user.email ?? ''} onSignOut={signOut} />;
}
