'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckInInput, checkInsFrom, withCheckIn, type CheckIn, type Level } from '@/lib/check-ins';
import { deviceCheckIns, keepOnDevice } from '@/lib/device-check-ins';
import { localDayIso } from '@/lib/local-day';

export type CheckInsRead =
  | { state: 'read'; all: CheckIn[] }
  /** There is nowhere to keep one: no table yet, or a browser that stores nothing. */
  | { state: 'nowhere' }
  /** Could not be read. Never "none". */
  | { state: 'unread' };

export type CheckInSaved =
  | { state: 'saved'; checkIn: CheckIn }
  /** Nothing is kept, and the evidence can still be looked up. */
  | { state: 'nowhere' }
  | { state: 'failed' };

/** Every part of the page that draws check-ins: one saves, and all of them draw the new list. */
const drawing = new Set<(read: (before: CheckInsRead | null) => CheckInsRead | null) => void>();

async function readAccount(): Promise<CheckInsRead> {
  try {
    const response = await fetch('/api/account/check-ins', { cache: 'no-store' });
    const body = (await response.json()) as { ok?: boolean; unavailable?: boolean; checkIns?: unknown };
    if (body.unavailable) return { state: 'nowhere' };
    return response.ok && body.ok ? { state: 'read', all: checkInsFrom(body.checkIns) } : { state: 'unread' };
  } catch {
    return { state: 'unread' };
  }
}

async function saveToAccount(wanted: { symbol: string; level: Level; reason: string }): Promise<CheckInSaved> {
  try {
    const response = await fetch('/api/account/check-ins', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wanted),
    });
    const body = (await response.json()) as { ok?: boolean; unavailable?: boolean; checkIn?: unknown };
    if (body.unavailable) return { state: 'nowhere' };
    const [checkIn] = checkInsFrom([body.checkIn]);
    return response.ok && body.ok && checkIn ? { state: 'saved', checkIn } : { state: 'failed' };
  } catch {
    return { state: 'failed' };
  }
}

function readDevice(): CheckInsRead {
  const all = deviceCheckIns();
  return all ? { state: 'read', all } : { state: 'nowhere' };
}

function saveToDevice(wanted: { symbol: string; level: Level; reason: string }): CheckInSaved {
  if (!deviceCheckIns()) return { state: 'nowhere' };
  const sent = CheckInInput.safeParse(wanted);
  if (!sent.success) return { state: 'failed' };
  const checkIn: CheckIn = { ...sent.data, day: localDayIso(new Date()) };
  return keepOnDevice(checkIn) ? { state: 'saved', checkIn } : { state: 'failed' };
}

/** This browser's own check-ins, for a Home that is nobody's account. Null while they are read, and where none can be kept. */
export function useDeviceCheckIns(): CheckIn[] | null {
  const { checkIns } = useCheckIns(false);
  return checkIns?.state === 'read' ? checkIns.all : null;
}

/**
 * The reader's check-ins, newest first. An account keeps them in Lyra's database; without one they stay in this
 * browser. `on` is false where there are none to have: the sample. Null while they are read.
 */
export function useCheckIns(account: boolean, on = true): {
  checkIns: CheckInsRead | null;
  save: (symbol: string, level: Level, reason: string) => Promise<CheckInSaved>;
  readAgain: () => void;
} {
  const [checkIns, setCheckIns] = useState<CheckInsRead | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    Promise.resolve(account ? readAccount() : readDevice()).then((read) => {
      if (live) setCheckIns(read);
    });
    drawing.add(setCheckIns);
    return () => {
      live = false;
      drawing.delete(setCheckIns);
    };
  }, [account, on, asked]);
  const save = useCallback(async (symbol: string, level: Level, reason: string) => {
    const saved = await (account ? saveToAccount({ symbol, level, reason }) : saveToDevice({ symbol, level, reason }));
    // A list that could not be read stays unread: one saved row is not all of them.
    if (saved.state === 'saved') {
      for (const draw of drawing) draw((before) => (before?.state === 'read' ? { state: 'read', all: withCheckIn(before.all, saved.checkIn) } : before));
    }
    return saved;
  }, [account]);
  const readAgain = useCallback(() => {
    setCheckIns(null);
    setAsked((times) => times + 1);
  }, []);
  return { checkIns, save, readAgain };
}
