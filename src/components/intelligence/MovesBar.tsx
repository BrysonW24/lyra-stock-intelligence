import { RangeBar } from '@/components/ScreenKitPlan';
import type { StoryMoves } from '@/components/intelligence/story-moves';

/**
 * A story's names as one bar, as explore-intelligence-v3.html draws it: green for how many rose, red for how many fell,
 * grey for no change. A name whose move was not read leaves its place empty. `keyed` puts the counts under it; without
 * it the words beside the bar say them. Silent either way: the counts are always in text.
 */
export function MovesBar({ moves, keyed = false }: { moves: StoryMoves; keyed?: boolean }) {
  const { up, down, flat, unread } = moves;
  const names = up + down + flat + unread;
  return (
    <RangeBar
      bare={!keyed}
      fills={[
        { name: 'Up', share: up / names, tone: 'positive', figure: String(up) },
        { name: 'Down', share: down / names, tone: 'negative', figure: String(down) },
        { name: 'Flat', share: flat / names, tone: 'quiet', figure: String(flat) },
      ]}
    />
  );
}
