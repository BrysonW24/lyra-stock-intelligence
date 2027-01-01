import { describe, expect, it } from 'vitest';
import { besideThePicture, scrollToPicture, shouldAutoOpenProductTour, TOUR_CARD_WIDTH } from '@/lib/product-tour';

describe('shouldAutoOpenProductTour', () => {
  it('opens once for a new visitor and never again once seen', () => {
    expect(shouldAutoOpenProductTour(false)).toBe(true);
    expect(shouldAutoOpenProductTour(true)).toBe(false);
  });
});

describe('where the card stands on a laptop', () => {
  const screen = { width: 1280, height: 800 };

  it('is at the right of a card in the left column, its foot level with that card', () => {
    expect(besideThePicture({ left: 104, top: 130, width: 528, height: 460 }, screen)).toEqual({ left: 648, bottom: 210 });
  });

  it('is at the left of a card in the right column', () => {
    expect(besideThePicture({ left: 648, top: 130, width: 528, height: 300 }, screen)).toEqual({ left: 648 - 16 - TOUR_CARD_WIDTH, bottom: 370 });
  });

  it('starts level with a short card at the top, where level feet would put it off the screen', () => {
    expect(besideThePicture({ left: 104, top: 70, width: 528, height: 110 }, screen)).toEqual({ left: 648, top: 70 });
  });

  it('never goes under the foot of the screen, however tall the card it is about', () => {
    expect(besideThePicture({ left: 104, top: 130, width: 528, height: 2000 }, screen)).toEqual({ left: 648, bottom: 16 });
  });

  it('is under a button, and inside the screen at either edge', () => {
    expect(besideThePicture({ left: 700, top: 10, width: 60, height: 44 }, screen)).toEqual({ left: 510, top: 70 });
    expect(besideThePicture({ left: 4, top: 10, width: 60, height: 44 }, screen)).toEqual({ left: 16, top: 70 });
    expect(besideThePicture({ left: 1210, top: 10, width: 60, height: 44 }, screen)).toEqual({ left: 1280 - 440 - 16, top: 70 });
  });

  it('is over a button at the foot of the screen', () => {
    expect(besideThePicture({ left: 700, top: 740, width: 60, height: 44 }, screen)).toEqual({ left: 510, bottom: 76 });
  });

  it('is under a picture that takes the whole row, or over its foot with no room under it', () => {
    expect(besideThePicture({ left: 104, top: 100, width: 1072, height: 300 }, screen)).toEqual({ left: 420, top: 416 });
    expect(besideThePicture({ left: 104, top: 100, width: 1072, height: 600 }, screen)).toEqual({ left: 420, bottom: 16 });
  });
});

describe('bringing the picture into view', () => {
  const room = { top: 64, bottom: 560 };

  it('leaves Home alone when enough of the picture shows over the card', () => {
    expect(scrollToPicture({ left: 0, top: 140, width: 375, height: 460 }, room)).toBe(0);
    expect(scrollToPicture({ left: 0, top: 480, width: 375, height: 64 }, room)).toBe(0);
  });

  it('brings one from under the card, or from over the header, to just under the header', () => {
    expect(scrollToPicture({ left: 0, top: 700, width: 375, height: 300 }, room)).toBe(624);
    expect(scrollToPicture({ left: 0, top: -300, width: 375, height: 460 }, room)).toBe(-376);
  });
});
