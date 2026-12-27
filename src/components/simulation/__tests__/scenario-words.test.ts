import { describe, expect, it } from 'vitest';
import { outcomeEnd, scenarioWords } from '../SimulationLab';

describe('a scenario row in words', () => {
  it('says where the move sits against the stop and target that are set', () => {
    expect(scenarioWords(10, 5, 10)).toBe('at the target');
    expect(scenarioWords(15, 5, 10)).toBe('past the target');
    expect(scenarioWords(-5, 5, 10)).toBe('at the stop');
    expect(scenarioWords(2, 5, 10)).toBe('between them');
  });

  it('never says "between them" when there is nothing to be between', () => {
    expect(scenarioWords(2, 0, 0)).toBe('');
    expect(scenarioWords(2, 0, 10)).toBe('short of the target');
    expect(scenarioWords(2, 5, 0)).toBe('above the stop');
  });
});

describe('how an outcome ends', () => {
  it('ends at the stop, is held past the target, or says nothing', () => {
    expect(outcomeEnd('bear', -5, 5, 10)).toBe('The bear case ends at your stop');
    expect(outcomeEnd('bear', -12, 5, 10)).toBe('The bear case ends at your stop');
    expect(outcomeEnd('bull', 15, 5, 10)).toBe('The bull case is held past your target');
    for (const [move, stop, target] of [[10, 5, 10], [2, 5, 10], [2, 5, 0], [-12, 0, 10], [2, 0, 0]] as const) expect(outcomeEnd('bull', move, stop, target)).toBeNull();
  });
});
