// @vitest-environment jsdom
/**
 * The row with a bell, or one that opens in place, which is how Watchlist and Portfolio list a name. Its figure keeps its
 * width in a column that may shrink, so at a larger text size on a phone the price was drawn over the ticker.
 *
 * The mend is a rule in globals.css that counts on the marks checked here: the row says whether it has a bell, the figure
 * and the bell are each marked once, and everything else after the mark and the symbol is marked to go under them.
 * How the row is laid out at each size is seen in a browser, not here: this environment draws no layout.
 *
 * The companies, prices and words are made up for the test.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AlertBell, KeyValueLine, TickerRow } from '@/components/ScreenKit';

afterEach(cleanup);

const bell = <AlertBell on label="Alerts on for ZZZT" onClick={() => undefined} />;

/** The row's own parts, in order, leaving out the button laid over a row that opens. */
const partsOf = (container: HTMLElement) => {
  const row = container.querySelector('li')!;
  return { row, parts: [...row.children].filter((one) => one.tagName !== 'BUTTON') };
};

/** Which of a row's parts carry each mark. */
const marked = (parts: Element[], mark: string) => parts.filter((one) => one.hasAttribute(mark));

describe('a row with a bell, for the larger-text rule', () => {
  it('says it has a bell, and marks its figure and its bell once each', () => {
    const { row, parts } = partsOf(
      render(
        <ul>
          <TickerRow symbol="ZZZT" company="Zed Test Co · Made up" href="/tickers/ZZZT" prefetch={false} value="US$312.80" sub="+1.9% Thu" subTone="up" below={<p>Made-up words under the row</p>} bell={bell} />
        </ul>,
      ).container,
    );
    expect(row.getAttribute('data-figure-row')).toBe('bell');
    expect(parts[1]?.textContent).toBe('ZZZT');
    const figures = marked(parts, 'data-row-figure');
    expect(figures).toHaveLength(1);
    expect(figures[0]?.textContent).toBe('US$312.80+1.9% Thu');
    const bells = marked(parts, 'data-row-bell');
    expect(bells).toHaveLength(1);
    expect(bells[0]?.querySelector('button')?.getAttribute('aria-label')).toBe('Alerts on for ZZZT');
  });

  it('marks every other part after the mark and the symbol to go under them', () => {
    const { parts } = partsOf(
      render(
        <ul>
          <TickerRow
            symbol="ZZZT"
            company="Zed Test Co · Made up"
            href="/tickers/ZZZT"
            prefetch={false}
            value="US$312.80"
            sub="+1.9% Thu"
            subTone="up"
            facts={[{ text: 'Level US$300.00' }]}
            below={<p>Made-up words under the row</p>}
            bell={bell}
            opened={<KeyValueLine label="Made-up label" value="48" />}
          />
        </ul>,
      ).container,
    );
    const rest = parts.slice(2).filter((one) => !one.hasAttribute('data-row-figure') && !one.hasAttribute('data-row-bell'));
    // The company, the line of figures, what is under the row, and what the row opens.
    expect(rest).toHaveLength(4);
    expect(marked(rest, 'data-row-under')).toHaveLength(4);
    // The first two parts, the mark and the symbol, stay on the first line.
    expect(marked(parts.slice(0, 2), 'data-row-under')).toHaveLength(0);
  });

  it('marks a score as the figure, once, when the row shows one', () => {
    const { parts } = partsOf(
      render(
        <ul>
          <TickerRow symbol="ZZZT" company="Zed Test Co · Made up" href="/tickers/ZZZT" prefetch={false} score={68} bell={bell} />
        </ul>,
      ).container,
    );
    expect(marked(parts, 'data-row-figure')).toHaveLength(1);
    expect(marked(parts, 'data-row-bell')).toHaveLength(1);
  });
});

describe('a row that opens in place with no bell', () => {
  it('carries the mark with no bell in it, so the figure keeps no room for one', () => {
    const { row, parts } = partsOf(
      render(
        <ul>
          <TickerRow symbol="ZZOP" company="Zed Opens · Made up" href="/tickers/ZZOP" prefetch={false} value="US$312.80" sub="+1.9% Thu" subTone="up" opened={<p>Made-up words</p>} />
        </ul>,
      ).container,
    );
    expect(row.getAttribute('data-figure-row')).toBe('');
    expect(marked(parts, 'data-row-bell')).toHaveLength(0);
    expect(marked(parts, 'data-row-figure')).toHaveLength(1);
    // The company, and what the row opens.
    expect(marked(parts, 'data-row-under')).toHaveLength(2);
  });
});

describe('a row with neither', () => {
  it('is not this kind of row and carries none of its marks', () => {
    const { container } = render(
      <ul>
        <TickerRow symbol="ZZPL" company="Zed Plain · Made up" href="/tickers/ZZPL" prefetch={false} value="US$312.80" />
      </ul>,
    );
    for (const mark of ['data-figure-row', 'data-row-figure', 'data-row-bell', 'data-row-under']) expect(container.querySelector(`[${mark}]`)).toBeNull();
  });
});
