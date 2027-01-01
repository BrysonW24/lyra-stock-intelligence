/** Reads the counts Radar and Updates print for one market day, and says whether they agree. See scripts/check-session-counts.mjs. */
const DAY = '(?:Mon|Tue|Wed|Thu|Fri) \\d{1,2} [A-Z][a-z]{2}';
const SIDES = ['up', 'down', 'flat'];

/** A page's words, without its tags, scripts or styles. */
export function wordsOf(html) {
  return html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replaceAll('&nbsp;', ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ');
}

const numbers = (match) => match?.slice(1).map(Number);

/** Radar: the day, its own counts, and the side each name's dot is on. Null when the page has no whole strip. */
export function radarCounts(html) {
  const day = wordsOf(html).match(new RegExp(`Movers strip (${DAY}) close`))?.[1];
  const said = numbers(html.match(/aria-label="(\d+) names rose, (\d+) fell, (\d+) flat, (\d+) unread\./));
  const sides = new Map();
  for (const [tag] of html.matchAll(/<i\b[^>]*\bdata-mover="[^>]*>/g)) {
    const symbol = tag.match(/data-mover="([^"]+)"/)?.[1];
    const side = tag.match(/data-side="([^"]+)"/)?.[1];
    if (symbol && SIDES.includes(side)) sides.set(symbol, side);
  }
  if (!day || !said || sides.size === 0) return null;
  return { day, up: said[0], down: said[1], flat: said[2], unread: said[3], sides };
}

/** Updates: the day, how many names were read and its counts. Null when the page shows no read. */
export function updatesCounts(html) {
  const words = wordsOf(html);
  const day = words.match(new RegExp(`US session · (${DAY})`))?.[1];
  const said = numbers(html.match(/aria-label="(\d+) higher, (\d+) lower, (\d+) flat"/));
  const read = Number(words.match(/(\d+) (?:of \d+ )?names read/)?.[1]);
  if (!day || !said || !read) return null;
  return { day, read, up: said[0], down: said[1], flat: said[2] };
}

const tally = (sides) => Object.fromEntries(SIDES.map((side) => [side, sides.filter((item) => item === side).length]));

/**
 * Radar scans more names than Updates lists, so their counts differ on purpose. The same names are counted again from
 * Radar's own dots, and those must be Updates' counts. `comparable` is false when the pages are on different days.
 */
export function matchSession(radar, updates, listed) {
  if (radar.day !== updates.day) return { comparable: false, faults: [`Radar is on ${radar.day} and Updates on ${updates.day}`] };
  const faults = [];
  const dots = tally([...radar.sides.values()]);
  const same = listed.filter((symbol) => radar.sides.has(symbol));
  const again = tally(same.map((symbol) => radar.sides.get(symbol)));
  for (const side of SIDES) {
    if (dots[side] !== radar[side]) faults.push(`Radar says ${radar[side]} ${side} and draws ${dots[side]}`);
    if (again[side] !== updates[side]) faults.push(`Updates says ${updates[side]} ${side} and Radar's dots for the same names say ${again[side]}`);
  }
  if (same.length !== updates.read) faults.push(`Updates read ${updates.read} names and Radar drew ${same.length} of them`);
  return { comparable: true, faults, names: same.length, notOnRadar: listed.filter((symbol) => !radar.sides.has(symbol)) };
}
