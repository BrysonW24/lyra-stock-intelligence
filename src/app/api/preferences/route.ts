import { NextRequest, NextResponse } from 'next/server';
import { checkInOn } from '@/lib/preferences/check-in';
import { recordAnswer } from '@/lib/preferences/floor';
import { z } from 'zod';
import { readSave, SETTINGS_SAVE_BYTES } from '@/lib/api/body';
import { EMPTY_PROFILE, normaliseProfile } from '@/lib/preferences/profile';
import { MAX_OTHER, MAX_READ_THEMES } from '@/lib/preferences/read-tune';
import { HORIZONS } from '@/lib/research/horizons';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * A signed-in person's preference profile (migration 062), through their own session so RLS holds
 * them to their own row. `unavailable` means there is nowhere to keep it yet (demo mode, or the
 * migration is not applied) - a caller carries on without it and never reports that as their failure.
 */
const Change = z
  .object({
    capTiers: z.array(z.string().max(16)).max(12).optional(),
    schedule: z
      .object({
        morning: z.string().max(5).nullable(),
        evening: z.string().max(5).nullable(),
        morningDays: z.array(z.number().int().min(0).max(6)).max(7),
        days: z.array(z.number().int().min(0).max(6)).max(7),
        timezone: z.string().max(64),
        quietStart: z.string().max(5),
        quietEnd: z.string().max(5),
      })
      .optional(),
    checkIn: z.object({ ticks: z.array(z.string().max(16)).max(8) }).optional(),
    marketReads: z.object({ on: z.boolean() }).optional(),
    readTune: z
      .object({
        themes: z.array(z.string().max(32)).max(MAX_READ_THEMES),
        other: z.string().max(MAX_OTHER),
        detail: z.enum(['headlines', 'paragraph']),
        when: z.enum(['morning', 'evening', 'both']),
      })
      .optional(),
    placeView: z.enum(HORIZONS).optional(),
  })
  .refine((change) => change.capTiers !== undefined || change.schedule !== undefined || change.checkIn !== undefined || change.marketReads !== undefined || change.readTune !== undefined || change.placeView !== undefined);

const unavailable = () => NextResponse.json({ ok: false, unavailable: true });
/** Postgres and PostgREST's two ways of saying the table is not there. */
const missingTable = (code: string | undefined) => code === '42P01' || code === 'PGRST205';

async function session() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { supabase: null, userId: null };
  const { data } = await supabase.auth.getUser();
  return { supabase, userId: data.user?.id ?? null };
}

export async function GET() {
  const { supabase, userId } = await session();
  if (!supabase) return unavailable();
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const { data, error } = await supabase.from('preference_profiles').select('profile').eq('user_id', userId).maybeSingle();
  if (error) return missingTable(error.code) ? unavailable() : NextResponse.json({ ok: false }, { status: 500 });
  // `stored` tells the schedule screen whether the times are the person's own or only the starting values. A row can
  // hold other choices and no schedule, and the messages Lyra sends read that the same way (circle/account-reads.ts).
  const own = data?.profile as { schedule?: unknown } | null | undefined;
  return NextResponse.json({ ok: true, stored: Boolean(own?.schedule), profile: data ? normaliseProfile(data.profile) : EMPTY_PROFILE });
}

export async function PUT(request: NextRequest) {
  const { supabase, userId } = await session();
  if (!supabase) return unavailable();
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const sentBody = await readSave(request, SETTINGS_SAVE_BYTES);
  if (sentBody.refusal) return sentBody.refusal;
  const change = Change.safeParse(sentBody.body);
  if (!change.success) return NextResponse.json({ ok: false }, { status: 400 });

  // What is already kept stays; only what was sent changes.
  const current = await supabase.from('preference_profiles').select('profile').eq('user_id', userId).maybeSingle();
  if (current.error) return missingTable(current.error.code) ? unavailable() : NextResponse.json({ ok: false }, { status: 500 });
  const kept = normaliseProfile(current.data?.profile);
  const now = Date.now();
  const { checkIn: sent, marketReads, ...rest } = change.data;
  const checkIn = checkInOn() ? sent : undefined;
  const profile = normaliseProfile({
    ...(current.data?.profile as object | undefined),
    ...rest,
    // Only the switch is the browser's to set; when they were told stays as recorded.
    ...(marketReads ? { marketReads: { ...kept.marketReads, on: marketReads.on } } : {}),
    // Dated here, never by the browser. A tick on "things to look into" is the tapped yes.
    ...(checkIn
      ? { checkIn: { ticks: checkIn.ticks, at: new Date(now).toISOString() }, answers: checkIn.ticks.includes('look') ? recordAnswer(kept.answers, 'cues', 'yes', now) : kept.answers }
      : {}),
  });

  // What a read is built around, and which places a list shows, are written alone. The cleaned profile carries a schedule even for a person who
  // never chose one, and the messages Lyra sends go by a kept schedule: saving this must move none of them.
  const [only, ...others] = Object.keys(change.data);
  const alone = others.length === 0 && (only === 'readTune' || only === 'placeView') ? only : null;
  const written = alone ? { ...(current.data?.profile as object | undefined), [alone]: profile[alone] } : profile;

  const { error } = await supabase
    .from('preference_profiles')
    .upsert({ user_id: userId, profile: written, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return missingTable(error.code) ? unavailable() : NextResponse.json({ ok: false }, { status: 500 });
  return NextResponse.json({ ok: true, profile });
}
