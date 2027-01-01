// @vitest-environment jsdom
/** The kit's second round of row props, each asked for by a screen's lane on 24 Dec 2026. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Smartphone } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeadlineRow, PlainRow, TickerRow } from '@/components/ScreenKit';
import { CheckDots, HoldingTiles } from '@/components/ScreenKitCharts';
import { OpeningRow } from '@/components/ScreenKitForms';

afterEach(cleanup);

describe('PlainRow, on another site', () => {
  it('opens in a new tab, says so, and ends in the arrow out in place of the chevron', () => {
    const { container } = render(<ul><PlainRow tall chevron external name="Source" second="Example prices" href="https://prices.example/x" /></ul>);
    const link = screen.getByRole('link', { name: /Source.*Example prices.*opens in a new tab/ });
    expect(link.getAttribute('href')).toBe('https://prices.example/x');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelectorAll('svg')).toHaveLength(1);
    expect(container.querySelector('svg.lucide-arrow-up-right')).toBeTruthy();
  });

  it('is a plain row with no arrow for an address that is not a web address, or none', () => {
    const { container } = render(<ul><PlainRow external name="Example one" href="javascript:alert(1)" /><PlainRow external chevron name="Example two" /></ul>);
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByText('Example two')).toBeTruthy();
  });
});

describe('TickerRow, scored on a list’s own bands', () => {
  const chip = (container: HTMLElement) => container.querySelector('span.rounded-\\[8px\\]')!;

  it('keeps the chip’s own 75 and 60 when no band is given', () => {
    const { container } = render(<ul><TickerRow symbol="NWR" score={73} /></ul>);
    expect(chip(container).className).toContain('bg-accent-tint');
  });

  it('turns green from the list’s own strong line, in the plain row and in the row that opens', () => {
    const plain = render(<ul><TickerRow symbol="NWR" score={73} strongAt={72} watchAt={58} /></ul>);
    expect(chip(plain.container).className).toContain('bg-positive-tint');
    cleanup();
    const opening = render(<ul><TickerRow symbol="NWR" score={73} sub="Example" strongAt={72} watchAt={58} opened={<p>More</p>} /></ul>);
    expect(chip(opening.container).className).toContain('bg-positive-tint');
  });

  it('turns amber from the list’s own watch line', () => {
    const { container } = render(<ul><TickerRow symbol="NWR" score={59} strongAt={72} watchAt={58} /></ul>);
    expect(chip(container).className).toContain('bg-accent-tint');
  });
});

describe('PlainRow, a note under the value and a picture before it', () => {
  it('draws the note small under the value, and keeps the second line under the name', () => {
    const { container } = render(<ul><PlainRow name="Rate decision" second="United States" value="12:30am" valueNote="Sydney" /></ul>);
    const column = container.querySelector('[data-value-column]')!;
    const [left, right] = Array.from(column.children);
    expect(left.textContent).toBe('Rate decisionUnited States');
    expect(right.textContent).toBe('12:30amSydney');
    expect(screen.getByText('Sydney').className).toContain('text-xs');
    expect(screen.getByText('Sydney').className).toContain('text-ink-3');
  });

  it('draws a picture before the value', () => {
    const { container } = render(<ul><PlainRow name="Health checks" value="4 of 5" mark={<CheckDots passed={4} total={5} />} /></ul>);
    const right = container.querySelector('[data-value-column]')!.lastElementChild!;
    expect(right.firstElementChild).not.toBeNull();
    expect(right.lastElementChild!.textContent).toBe('4 of 5');
    expect(right.firstElementChild).not.toBe(right.lastElementChild);
  });

  it('is the row it always was without them, and draws no note without a value', () => {
    const old = render(<ul><PlainRow name="Example row" value="41" second="Example line" /></ul>);
    expect(old.container.querySelector('[data-value-column]')).toBeNull();
    cleanup();
    const bare = render(<ul><PlainRow name="Example row" valueNote="Sydney" /></ul>);
    expect(bare.container.querySelector('[data-value-column]')).toBeNull();
    expect(screen.queryByText('Sydney')).toBeNull();
  });

  it('draws a picture with no value straight at the end of the row, with no empty box beside it', () => {
    render(<ul><PlainRow name="Hours worked" second="+1.4%" valueNote="Sydney" mark={<span data-testid="mark" />} href="/economy/hoursWorked" chevron /></ul>);
    const column = screen.getByTestId('mark').parentElement!;
    expect(column.hasAttribute('data-value-column')).toBe(true);
    expect(column.children).toHaveLength(2);
    expect(column.firstElementChild!.textContent).toBe('Hours worked+1.4%');
    expect(screen.queryByText('Sydney')).toBeNull();
  });

  it('puts the value mid-row between a tile and an arrow, and says name, second line, value', () => {
    const { container } = render(<ul><PlainRow name="Example choice" second="Example line" value="Off" icon={Smartphone} chevron onClick={() => undefined} /></ul>);
    const column = container.querySelector('[data-value-column]')!;
    expect(column.className).toContain('items-center');
    const [left, right] = Array.from(column.children);
    expect(left.textContent).toBe('Example choiceExample line');
    expect(right.textContent).toBe('Off');
    expect(screen.getByRole('button').textContent).toBe('Example choiceExample lineOff');
  });

  it('keeps the value on the name line with a tile and no arrow, an arrow and no tile, or no second line', () => {
    for (const row of [
      <PlainRow key="tile" name="Example row" second="Example line" value="41" icon={Smartphone} />,
      <PlainRow key="arrow" name="Example row" second="Example line" value="41" chevron onClick={() => undefined} />,
      <PlainRow key="bare" name="Example row" value="41" icon={Smartphone} chevron onClick={() => undefined} />,
    ]) {
      const { container } = render(<ul>{row}</ul>);
      expect(container.querySelector('[data-value-column]')).toBeNull();
      cleanup();
    }
  });
});

describe('HeadlineRow, a figure before the arrow', () => {
  it('draws the figure with its note small under it', () => {
    const { container } = render(<ul><HeadlineRow title="An officer bought" meta="10 Dec" value="US$1.0m" valueNote="5,400 shares" href="/filings" /></ul>);
    const figure = container.querySelector('[data-headline-value]')!;
    expect(figure.textContent).toBe('US$1.0m5,400 shares');
    expect(screen.getByText('5,400 shares').className).toContain('text-xs');
    // Before the arrow: the arrow is the row's last thing.
    expect(figure.nextElementSibling?.tagName.toLowerCase()).toBe('svg');
  });

  it('draws no figure when none is given', () => {
    const { container } = render(<ul><HeadlineRow title="An officer bought" valueNote="5,400 shares" /></ul>);
    expect(container.querySelector('[data-headline-value]')).toBeNull();
    expect(screen.queryByText('5,400 shares')).toBeNull();
  });
});

describe('HeadlineRow about a company, with its price', () => {
  const row = (extra: Partial<Parameters<typeof HeadlineRow>[0]> = {}) =>
    render(<ul><HeadlineRow title="Export rules ease" meta="NWR · Chips" symbol="NWR" value="US$182.40" valueNote="+1.2%" valueNoteTone="up" {...extra} /></ul>).container;

  it('draws the note as a move, green up and red down, and ends on the figure with no arrow', () => {
    const open = row({ onOpen: () => undefined });
    expect(screen.getByText('+1.2%').className).toContain('text-positive');
    expect(open.querySelector('[data-headline-value]')!.nextElementSibling).toBeNull();
    cleanup();
    row({ valueNote: '-0.4%', valueNoteTone: 'down' });
    expect(screen.getByText('-0.4%').className).toContain('text-negative');
  });

  it('gives the logo its own link beside the row’s button, never inside it', () => {
    const onOpen = vi.fn();
    row({ symbolHref: '/tickers/NWR', onOpen });
    const logo = screen.getByRole('link', { name: 'NWR page' });
    expect(logo.getAttribute('href')).toBe('/tickers/NWR');
    expect([...logo.classList]).toEqual(expect.arrayContaining(['min-h-11', 'min-w-11']));
    expect(logo.closest('button')).toBeNull();
    const rest = screen.getByRole('button', { name: /^Export rules ease/ });
    expect(rest.querySelector('a')).toBeNull();
    fireEvent.click(rest);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('says a sheet is coming only when one is', () => {
    row({ onOpen: () => undefined });
    expect(screen.getByRole('button').getAttribute('aria-haspopup')).toBe('dialog');
    cleanup();
    row({ onOpen: () => undefined, opensView: true });
    expect(screen.getByRole('button').getAttribute('aria-haspopup')).toBeNull();
  });
});

describe('OpeningRow, a score and a second line that stays', () => {
  it('draws the score chip in the row’s head, before the chevron', () => {
    const { container } = render(<ul><OpeningRow name="Momentum" score={78}>Detail</OpeningRow></ul>);
    const summary = container.querySelector('summary')!;
    expect(summary.textContent).toBe('MomentumScore 78');
    expect(summary.lastElementChild!.lastElementChild!.tagName.toLowerCase()).toBe('svg');
  });

  it('draws a dash for a factor that is not scored, and no chip when no score is given', () => {
    const none = render(<ul><OpeningRow name="Momentum" score={null}>Detail</OpeningRow></ul>);
    expect(none.container.querySelector('summary')!.textContent).toBe('MomentumScore -');
    cleanup();
    const plain = render(<ul><OpeningRow name="Momentum">Detail</OpeningRow></ul>);
    expect(plain.container.querySelector('summary')!.textContent).toBe('Momentum');
  });

  it('keeps the second line while open only when asked', () => {
    render(<ul><OpeningRow name="Momentum" second="Turning up" secondStays>Detail</OpeningRow></ul>);
    expect(screen.getByText('Turning up').className).not.toContain('group-open/open:hidden');
    cleanup();
    render(<ul><OpeningRow name="Momentum" second="Turning up">Detail</OpeningRow></ul>);
    expect(screen.getByText('Turning up').className).toContain('group-open/open:hidden');
  });
});

describe('HoldingTiles, a tile that opens in place', () => {
  const tile = { symbol: 'NWR', company: 'Northwind Robotics', since: '+4.0%', sinceTone: 'up' as const, price: '$84.10', slot: 0 as const };

  it('is a button named by its symbol, and runs onOpen', () => {
    const onOpen = vi.fn();
    const { container } = render(<HoldingTiles label="Your holdings" tiles={[{ ...tile, onOpen }]} />);
    const button = container.querySelector<HTMLButtonElement>('button[data-open-holding="NWR"]')!;
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws its line in the holding\'s colour, and green or red by its own direction without one', () => {
    const line = (slot?: number, values = [0, 4]) => {
      const { container } = render(<HoldingTiles label="Your holdings" tiles={[{ ...tile, slot, values }]} />);
      return container.querySelector('[data-line]')!.getAttribute('data-line');
    };
    expect([line(0), line(undefined), line(undefined, [0, -4])]).toEqual(['named', 'up', 'down']);
  });

  it('opens in place when given both, with no link', () => {
    const { container } = render(<HoldingTiles label="Your holdings" tiles={[{ ...tile, href: '/portfolio/NWR', onOpen: () => {} }]} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('button[data-open-holding]')).not.toBeNull();
  });

  it('is still a link with only an address', () => {
    const { container } = render(<HoldingTiles label="Your holdings" tiles={[{ ...tile, href: '/portfolio/NWR' }]} />);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/portfolio/NWR');
    expect(container.querySelector('button')).toBeNull();
  });
});
