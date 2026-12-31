/** Pure policy for the first-run tour, kept separate from the JSX for unit tests. */
export const TOUR_SEEN_KEY = 'lyra.tourSeen';

/** Revisiting setup is an intentional return trip, not a first Home visit. */
export function markProductTourSeen(): void {
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, 'true');
  } catch {
    /* Storage can be unavailable; setup still opens. */
  }
}

export function shouldAutoOpenProductTour(seen: boolean): boolean {
  // Once for every new visitor, whether or not they finished setup; Skip and Finish both mark it seen.
  return !seen;
}

export type Box = { left: number; top: number; width: number; height: number };
type Screen = { width: number; height: number };

/** Between the card and what it points at, and between the card and the edge of the screen. */
const GAP = 16;
/** The card's width on a laptop: about the smaller of Home's two columns, as it is drawn. */
export const TOUR_CARD_WIDTH = 440;
/** Under this a picture is a button, and the card goes under it. */
const BUTTON_HEIGHT = 100;
/** Room for a card of this height, before it has been measured. */
const CARD_HEIGHT = 200;

/**
 * Where the card stands on a laptop: beside the picture it points at, its foot level with the picture's
 * (onboarding-tour-v3.html, Laptop). Under a button, and under a picture that takes the whole row.
 */
export function besideThePicture(spot: Box, screen: Screen): { left: number; top?: number; bottom?: number } {
  const width = Math.min(TOUR_CARD_WIDTH, screen.width - GAP * 2);
  const foot = spot.top + spot.height;
  const right = spot.left + spot.width + GAP;
  const left = spot.left - GAP - width;
  const side = right + width + GAP <= screen.width ? right : left >= GAP ? left : null;
  if (side !== null && spot.height >= BUTTON_HEIGHT) {
    return foot >= CARD_HEIGHT + GAP ? { left: side, bottom: Math.max(GAP, screen.height - foot) } : { left: side, top: Math.max(GAP, spot.top) };
  }
  const across = Math.min(Math.max(GAP, spot.left + spot.width / 2 - width / 2), screen.width - width - GAP);
  if (foot + GAP + CARD_HEIGHT <= screen.height) return { left: across, top: foot + GAP };
  return { left: across, bottom: spot.height < BUTTON_HEIGHT ? screen.height - spot.top + GAP : GAP };
}

/** As much of a picture as has to show for the card to be about something the reader can see. */
const ENOUGH = 200;

/** How far Home scrolls to bring a picture between its header and the card: nothing when enough of it shows already. */
export function scrollToPicture(spot: Box, room: { top: number; bottom: number }): number {
  const shows = spot.top >= room.top && spot.top + Math.min(spot.height, ENOUGH) <= room.bottom;
  return shows ? 0 : Math.round(spot.top - room.top - 12);
}
