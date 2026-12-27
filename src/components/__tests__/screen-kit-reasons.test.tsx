// @vitest-environment jsdom
/**
 * Why a name is one to watch, as home-v3.html and ticker-v3.html draw it (24 Dec 2026): plain grey tags
 * that are read and never tapped. Under a row they sit inside the row's own link or button, so the whole
 * row is one tap and a screen reader hears the reasons with the name.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertBell, PlainRow, ReasonTags, REASONS_SHOWN, Tag, TickerRow } from '@/components/ScreenKit';

afterEach(cleanup);

describe('the plain tag', () => {
  it('is grey with a hairline round it, not the blue of something to tap', () => {
    render(<Tag kind="plain">Volume 2x usual</Tag>);
    const tag = screen.getByText('Volume 2x usual');
    expect(tag.className).toContain('bg-well');
    expect(tag.className).toContain('text-ink-2');
    expect(tag.className).toContain('ring-line-strong');
    expect(tag.className).not.toContain('blue');
  });
});

describe('ReasonTags', () => {
  it('puts a dot in the picture\'s colour before the words of a reason that has one, and none before the rest', () => {
    const { container } = render(<ReasonTags reasons={[{ short: 'Launch contract', long: 'Launch contract', slot: 1 }, '11 Dec']} />);
    const tags = [...container.querySelectorAll('li')];
    expect(tags.map((tag) => tag.textContent)).toEqual(['Launch contract', '11 Dec']);
    expect(tags.map((tag) => tag.querySelector('[data-series-dot]')?.className.match(/bg-series-\d/)?.[0])).toEqual(['bg-series-2', undefined]);
  });

  it('lists each reason once, in the order given, under a name a screen reader hears', () => {
    render(<ReasonTags label="Why NWR is one to watch" reasons={['Volume 2x usual', 'Above its 50-day average', 'Volume 2x usual']} />);
    const list = screen.getByRole('list', { name: 'Why NWR is one to watch' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Volume 2x usual', 'Above its 50-day average']);
  });

  it('puts a chart\'s own mark before a reason that has one, whether or not it has longer words, and nothing before the rest', () => {
    render(<ReasonTags label="What was filed" reasons={[{ short: 'Bought US$1.2M', long: 'Bought US$1.2M', pin: 'insider' }, { short: 'Sold US$3.4M', long: 'Sold US$3.4M, filed 18 Dec', pin: 'sell' }, 'Volume 2x usual']} />);
    const items = within(screen.getByRole('list', { name: 'What was filed' })).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('[data-shape]')?.getAttribute('data-shape') ?? null)).toEqual(['insider', 'sell', null]);
    // The mark is silent: the words say what it says.
    expect(items[0]!.textContent).toBe('Bought US$1.2M');
    expect(items[0]!.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows three at most, and offers nothing to tap', () => {
    render(<ReasonTags reasons={['One', 'Two', 'Three', 'Four']} />);
    expect(REASONS_SHOWN).toBe(3);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['One', 'Two', 'Three']);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows the short words and is heard as the long ones, once', () => {
    render(<ReasonTags reasons={[{ short: 'Volume 3x usual', long: 'Volume 3 times its 20-day average' }, 'Near its 60-day low']} />);
    const [first, second] = screen.getAllByRole('listitem');
    // The chip is drawn and hidden from a screen reader, which is given the longer words in its place.
    expect(within(first).getByText('Volume 3x usual').closest('[aria-hidden]')).toBeTruthy();
    expect(within(first).getByText('Volume 3 times its 20-day average').closest('[aria-hidden]')).toBeNull();
    // A reason with one form is drawn and heard as it is.
    expect(within(second).getByText('Near its 60-day low').closest('[aria-hidden]')).toBeNull();
    expect(second.textContent).toBe('Near its 60-day low');
  });

  it('counts a reason by its short words, so one said twice is drawn once', () => {
    render(<ReasonTags reasons={[{ short: 'One', long: 'One in full' }, { short: 'One', long: 'One, another way' }, { short: ' ', long: 'No chip' }]} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('colours a status that leads the reasons, and keeps every one after it grey', () => {
    render(<ReasonTags reasons={[{ short: 'New', long: 'New', kind: 'info' }, { short: 'Risk', long: 'Risk', kind: 'caution' }, 'Big contract', 'A fourth']} />);
    expect(screen.getByText('New').className).toContain('text-blue-info');
    expect(screen.getByText('Risk').className).toContain('text-ink-2');
    expect(screen.getByText('Risk').className).not.toContain('text-accent');
    // The status counts as one of the three.
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['New', 'Risk', 'Big contract']);
    cleanup();
    render(<ReasonTags reasons={['', { short: 'Risk', long: 'Risk, a falling score', kind: 'caution' }]} />);
    expect(screen.getByText('Risk').className).toContain('text-accent');
  });

  it('draws nothing when there is no reason, so a card never shows an empty line', () => {
    const { container } = render(<ReasonTags reasons={['', '   ']} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('a row with its reasons', () => {
  it('keeps the whole row one link, with the reasons inside it', () => {
    render(
      <ul>
        <TickerRow symbol="NWR" company="Northwind Robotics" value="US$48.10" sub="+4.1% today" subTone="up" href="/tickers/NWR" prefetch={false} reasons={['Volume 2x usual', 'Above its 50-day average']} />
      </ul>,
    );
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/tickers/NWR');
    expect(within(links[0]).getByText('Volume 2x usual')).toBeTruthy();
    expect(within(links[0]).getByText('Above its 50-day average')).toBeTruthy();
    // The name, the price and the reasons are heard together, in that order.
    const heard = links[0].textContent ?? '';
    expect(heard.indexOf('Northwind Robotics')).toBeGreaterThan(-1);
    expect(heard.indexOf('US$48.10')).toBeGreaterThan(heard.indexOf('Northwind Robotics'));
    expect(heard.indexOf('Volume 2x usual')).toBeGreaterThan(heard.indexOf('+4.1% today'));
  });

  it('gives the company a line of its own, apart from the price, with the small line at its end', () => {
    const { container } = render(
      <ul>
        <TickerRow symbol="NWR" company="Northwind Robotics" value="US$48.10" sub="+4.1% today" subTone="up" href="/tickers/NWR" reasons={['Volume 2x usual']} spark={<svg data-testid="line" />} />
      </ul>,
    );
    const line = container.querySelector('[data-company]');
    expect(line?.textContent).toBe('Northwind Robotics');
    expect(line?.contains(screen.getByTestId('line'))).toBe(true);
    expect(line?.contains(screen.getByText('US$48.10'))).toBe(false);
    expect(screen.getAllByTestId('line')).toHaveLength(1);
  });

  it('keeps the whole row one button when the row opens its own view', () => {
    const open = vi.fn();
    render(
      <ul>
        <TickerRow symbol="KSL" company="Kestrel Launch" value="US$31.20" onOpen={open} reasons={['Near its 60-day low']} />
      </ul>,
    );
    fireEvent.click(screen.getByText('Near its 60-day low'));
    expect(open).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('shows three at most, and a row with none is the row it was', () => {
    const { container } = render(
      <ul>
        <TickerRow symbol="HGD.AX" company="Halcyon Grid" value="A$4.02" href="/tickers/HGD.AX" reasons={['One', 'Two', 'Three', 'Four']} />
        <TickerRow symbol="MSFT" company="Microsoft" value="US$439.91" href="/tickers/MSFT" reasons={[]} />
        <TickerRow symbol="AMD" company="AMD" value="US$120.00" href="/tickers/AMD" />
      </ul>,
    );
    const rows = container.querySelectorAll('li');
    expect([...rows[0].querySelectorAll('[data-reasons] > span')].map((tag) => tag.textContent)).toEqual(['One', 'Two', 'Three']);
    expect(rows[1].querySelector('[data-reasons]')).toBeNull();
    // No reasons, and an empty list of them, draw the same row.
    expect(rows[1].className).toBe(rows[2].className);
    expect(rows[1].querySelector('a')?.className).toBe(rows[2].querySelector('a')?.className);
  });

  it('puts the reasons under the row button of a row with a bell, so a tap on one still opens the row', () => {
    const open = vi.fn();
    const bell = vi.fn();
    const { container } = render(
      <ul>
        <TickerRow symbol="NVDA" company="Nvidia" value="US$141.20" onOpen={open} bell={<AlertBell on label="Alerts on for NVDA" onClick={bell} />} reasons={['Insider bought US$1.2m']} />
      </ul>,
    );
    const reasons = container.querySelector('[data-reasons]');
    expect(reasons?.textContent).toBe('Insider bought US$1.2m');
    // Nothing in the reasons takes a tap of its own or lifts itself above the row's button.
    expect(reasons?.querySelector('button, a')).toBeNull();
    expect(reasons?.closest('.z-10')).toBeNull();
    expect(screen.getByRole('button', { name: 'NVDA details' })).toBeTruthy();
  });
});

describe('a row tied to a picture by its dot', () => {
  const dot = (el: Element) => el.querySelector('[data-series-dot]')?.className.match(/bg-series-\d/)?.[0];

  it('starts the second line with the dot, and the words stay as they were', () => {
    const { container } = render(
      <ul>
        <TickerRow symbol="KSL" company="Earnings · Kestrel" value="US$31.20" sub="+1.2% today" subTone="up" slot={0} onOpen={() => {}} />
        <PlainRow name="CPI, November" second="Economy" value="12:30am" valueNote="Sydney" slot={1} onClick={() => {}} />
        <PlainRow name="Options expiry" second="Options" slot={3} onClick={() => {}} />
      </ul>,
    );
    const rows = [...container.querySelectorAll('button')];
    expect(rows.map(dot)).toEqual(['bg-series-1', 'bg-series-2', 'bg-series-4']);
    expect(rows[0]!.textContent).toBe('KSLEarnings · KestrelUS$31.20+1.2% today');
    // The dot says nothing aloud: the words beside it do.
    for (const row of rows) expect(row.querySelector('[data-series-dot]')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws none without a slot', () => {
    const { container } = render(
      <ul>
        <TickerRow symbol="KSL" company="Kestrel" value="US$31.20" onOpen={() => {}} />
        <PlainRow name="CPI, November" second="Economy" onClick={() => {}} />
      </ul>,
    );
    expect(container.querySelector('[data-series-dot]')).toBeNull();
  });
});
