import { describe, expect, it } from 'vitest';
import { namePlace } from '../name-place';

/** Ten days from a flat score, with some days moved. The plot runs from 0 to 100 and the level is 60. */
const days = (moved: Record<number, number> = {}) => Array.from({ length: 11 }, (_, at) => moved[at] ?? 20);
const at = (points: number[]) => namePlace(points, 60, 100, 0);

describe("where a level's name sits", () => {
  it('stays at the left, as drawn, while the line is clear of it', () => {
    expect(at(days())).toBe('left');
    expect(at(days({ 8: 65, 9: 65 }))).toBe('left');
  });
  it('moves along when the line runs behind it', () => {
    expect(at(days({ 1: 65 }))).toBe('middle');
    expect(at(days({ 1: 65, 5: 65 }))).toBe('right');
  });
  it('counts a line that crosses the name between two days', () => {
    expect(at(days({ 1: 95 }))).toBe('middle');
  });
  it('says when there is no clear place, and never fails on a line too short to draw', () => {
    expect(at(days({ 1: 65, 5: 65, 9: 65 }))).toBeNull();
    expect(at([60])).toBe('left');
  });
});
