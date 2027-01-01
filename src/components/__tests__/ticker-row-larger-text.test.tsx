// @vitest-environment jsdom
/**
 * A row with its reasons under it, which is how Radar lists a name. At twice the text size on a phone its price was
 * broken in two ("US$312" then ".80"): the row's three columns left the price less room than it needs.
 *
 * The mend is a rule in globals.css for a head marked data-head-row, and that rule counts on what is checked here:
 * the mark is on the head, the symbol is the second part, the figure is the last, and the company is a part of its own.
 * How the row is laid out at each size is seen in a browser, not here: this environment draws no layout.
 *
 * The company, the price and the reason are made up for the test.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TickerRow } from '@/components/ScreenKit';

afterEach(cleanup);

const row = (more: Partial<Parameters<typeof TickerRow>[0]> = {}) =>
  render(
    <ul>
      <TickerRow symbol="ZZZT" company="Zed Test Co · Made up" value="US$312.80" sub="+1.9% Thu" subTone="up" onOpen={() => {}} {...(more as object)} />
    </ul>,
  ).container;

describe('a row with reasons, for the larger-text rule', () => {
  it('marks its head, with the symbol second, the figure last and the company a part of its own', () => {
    const head = row({ reasons: ['Made-up reason'] }).querySelector('[data-head-row]');
    expect(head).not.toBeNull();
    const parts = [...head!.children];
    expect(parts[1]?.textContent).toBe('ZZZT');
    expect(parts.at(-1)?.textContent).toBe('US$312.80+1.9% Thu');
    // The company sits between the two, so the rule has to move it under them by its own mark.
    expect(parts[2]?.hasAttribute('data-company')).toBe(true);
    expect(parts[2]?.textContent).toContain('Zed Test Co');
    expect(parts).toHaveLength(4);
  });

  it('keeps the symbol second and the figure last when the row has no company', () => {
    const head = row({ reasons: ['Made-up reason'], company: undefined }).querySelector('[data-head-row]');
    const parts = [...head!.children];
    expect(parts).toHaveLength(3);
    expect(parts[1]?.textContent).toBe('ZZZT');
    expect(parts.at(-1)?.textContent).toContain('US$312.80');
  });

  it('writes the price as one piece of text, so a figure that keeps its width keeps the price whole', () => {
    const head = row({ reasons: ['Made-up reason'] }).querySelector('[data-head-row]');
    const price = [...head!.querySelectorAll('*')].filter((one) => one.childElementCount === 0 && one.textContent === 'US$312.80');
    expect(price).toHaveLength(1);
  });

  it('leaves a row of one line to its own rule: it carries data-name-row and not this mark', () => {
    const plain = row();
    expect(plain.querySelector('[data-head-row]')).toBeNull();
    expect(plain.querySelector('[data-name-row]')).not.toBeNull();
  });
});
