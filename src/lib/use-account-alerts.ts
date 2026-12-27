'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { readAccountSnooze } from '@/lib/alert-prefs';
import type { AlertsRead } from '@/lib/alerts-head';
import { createSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';

/** The least time between account reads triggered by focus, reconnect or an auth change. */
const READ_EVERY_MS = 30_000;

/**
 * Reads the account's alert settings onto this device and says how far that got: as the page opens, and again with
 * `refresh` as the bell or a phone's menu opens, since another device may have changed them. `active` is for the one of
 * the two this width shows.
 *
 * Until the account answers, the device's own copy is a guess and may be another account's, so nothing is said from
 * it. 'signed-out' and 'failed' can both change without a reload: signing in, coming back to the tab, or the network
 * returning.
 */
export function useAccountAlerts(active = true): { read: AlertsRead; retry: () => void; refresh: () => void } {
  const solo = !isSupabaseConfigured();
  const [read, setRead] = useState<AlertsRead>(solo ? 'ok' : 'checking');
  const lastRead = useRef(0);
  // The account last read. A different one, or none, drops whatever the last account showed.
  const userRef = useRef<string | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  const check = useCallback(async (force = false) => {
    // Every focus and auth event lands here: at most one read every 30 seconds (Try again, and opening the bell, are forced).
    const now = Date.now();
    if (!force && now - lastRead.current < READ_EVERY_MS) return;
    lastRead.current = now;
    // Signed in only: a signed-out visitor has no account to read, and the call would be a 401.
    const client = isSupabaseConfigured() ? createSupabaseBrowserClient() : null;
    if (!client) return;
    // A failed refresh keeps an answer already in; 'failed' is only for a first read that never came back.
    const failed = () => setRead((current) => (current === 'ok' ? 'ok' : 'failed'));
    try {
      const { data } = await client.auth.getSession();
      if (!data.session) {
        userRef.current = null;
        return setRead('signed-out');
      }
      const id = data.session.user?.id ?? null;
      if (id !== userRef.current) {
        // Another account on this browser: the device's saved mode is the last one's, so say nothing until this one answers.
        userRef.current = id;
        setRead('checking');
      }
      // A failed, offline or demo reply is not an answer.
      if (await readAccountSnooze()) setRead('ok');
      else failed();
    } catch {
      failed();
    }
  }, []);

  useEffect(() => {
    if (solo || !active) return;
    void check();
    const again = () => void check();
    window.addEventListener('focus', again);
    window.addEventListener('online', again);
    const client = createSupabaseBrowserClient();
    // Signing in must show at once, so an auth change is not throttled while nothing has settled yet.
    const sub = client?.auth.onAuthStateChange?.((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        // At once, with no throttle and no read: the last account's mode must not stay on screen.
        userRef.current = null;
        setRead('signed-out');
        return;
      }
      const id = session.user?.id ?? null;
      if (id !== userRef.current) {
        // A different account: say nothing until it answers, and read now whatever the throttle says.
        setRead('checking');
        void check(true);
        return;
      }
      void check(readRef.current !== 'ok');
    });
    return () => {
      window.removeEventListener('focus', again);
      window.removeEventListener('online', again);
      sub?.data?.subscription?.unsubscribe();
    };
  }, [active, check, solo]);

  const retry = useCallback(() => {
    setRead('checking');
    void check(true);
  }, [check]);
  // Quietly: what is on screen stays until the account answers, and stays if it does not.
  const refresh = useCallback(() => void check(true), [check]);
  return { read, retry, refresh };
}
