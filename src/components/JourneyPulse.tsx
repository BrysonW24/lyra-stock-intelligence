'use client';

import { useRef } from 'react';
import { useAway } from '@/components/Tape';

/**
 * The breathing ring round the next lesson in the Learn journey. It never ends by itself, so it waits while nobody can
 * see the picture: off the screen, or in a hidden tab. The picture is what is watched, not the ring, which changes size.
 */
export function JourneyPulse({ x, y }: { x: number; y: number }) {
  const picture = useRef<SVGSVGElement | null>(null);
  const away = useAway(picture);
  return (
    <circle
      ref={(ring) => { picture.current = ring?.ownerSVGElement ?? null; }}
      cx={x}
      cy={y}
      r={22}
      className="fill-blue-tint [transform-box:fill-box] [transform-origin:center] motion-safe:animate-journey-pulse"
      style={away ? { animationPlayState: 'paused' } : undefined}
    />
  );
}
