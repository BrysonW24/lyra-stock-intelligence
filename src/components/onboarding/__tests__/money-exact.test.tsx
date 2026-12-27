// @vitest-environment jsdom
/** "Your money" as onboarding-money-v3.html draws it: two screens, the boxes, the two pictures, the button and the outcomes. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));

import { CapitalContextForm, MoneyReading } from '@/components/onboarding/CapitalContextForm';
import type { CapitalContext } from '@/lib/onboarding';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Failed = Parameters<typeof CapitalContextForm>[0]['failed'];
function Money({ start = {}, deviceOnly = true, failed, onNext = () => {} }: { start?: CapitalContext; deviceOnly?: boolean; failed?: Failed; onNext?: (capital: CapitalContext) => void }) {
  const [capital, setCapital] = useState<CapitalContext>(start);
  return <CapitalContextForm capital={capital} onChange={setCapital} onNext={() => onNext(capital)} onClose={() => {}} deviceOnly={deviceOnly} failed={failed} />;
}

const RATE = { asOf: '24 Dec', usdPer: { AUD: 0.65 }, source: 'European Central Bank' };
const PARTS = [['CBA.AX', 32_832], ['NVDA', 22_464], ['CSL.AX', 16_416], ['BHP.AX', 14_688]] as const;
/** What the account's own read answers: four made-up holdings worth A$86,400, the largest 38% of them. */
const holds = (book: unknown = { parts: PARTS.map(([symbol, value]) => ({ symbol, value, currency: 'AUD' })), largest: { symbol: 'CBA.AX', share: 38 }, fx: RATE }) =>
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ ok: true, book, fx: RATE }) }));
const onLaptop = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', media: query, addEventListener() {}, removeEventListener() {} }));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

// The kit keeps the last two words of a line together with a no-break space.
const plain = (text: string | null | undefined) => text?.replace(/\u00a0/g, ' ') ?? null;
const source = () => plain(document.querySelector('a[href="/account/how-it-works"]')?.parentElement?.textContent);
const box = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;

describe('1 of 2: How much to invest?', () => {
  it('says it is optional, one sentence to a line, and where it is saved', () => {
    render(<Money />);
    expect(screen.getByRole('heading', { level: 1, name: 'How much to invest?' })).toBeTruthy();
    const sub = document.querySelector('h1 + p');
    expect([...sub!.querySelectorAll('span.block')].map((line) => plain(line.textContent))).toEqual(['Optional.', 'Used for what-if sums only.']);
    expect(source()).toBe('Lyra never moves money · Saved on this device · How it works');
    cleanup();
    render(<Money deviceOnly={false} />);
    expect(source()).toBe('Lyra never moves money · Saved to your account · How it works');
  });

  it('draws an empty box with its example only, and a figure with its currency sign once left', () => {
    render(<Money />);
    expect(document.body.textContent).not.toContain('AUD $');
    expect(box('Added each month').placeholder).toBe('e.g. 500');
    const cash = box('Cash available');
    fireEvent.focus(cash);
    fireEvent.change(cash, { target: { value: '5000' } });
    expect(cash.value).toBe('5000');
    fireEvent.blur(cash);
    expect(cash.value).toBe('A$5,000');
    // Back in the box, the figure is as typed, so nothing changes under the reader's hands.
    fireEvent.focus(cash);
    expect(cash.value).toBe('5000');
  });

  it('follows the account currency', () => {
    render(<Money start={{ baseCurrency: 'USD', monthlyContribution: 500 }} />);
    expect(box('Added each month').value).toBe('US$500');
  });

  it('changes the sign, never the amount, when another currency is chosen', () => {
    render(<Money start={{ baseCurrency: 'AUD', cashAvailable: 80_000, monthlyContribution: 500 }} />);
    expect(box('Added each month').value).toBe('A$500');
    fireEvent.click(screen.getByRole('button', { name: 'USD' }));
    expect(box('Added each month').value).toBe('US$500');
    fireEvent.click(screen.getByRole('button', { name: 'AUD' }));
    expect(box('Added each month').value).toBe('A$500');
  });

  it('says how far along it is, with Close and no Back on the first screen', () => {
    render(<Money />);
    const bars = screen.getByRole('progressbar', { name: 'Your money' });
    expect(bars.textContent).toBe('1 of 2');
    expect([...bars.querySelectorAll('[data-setup-bar]')].map((bar) => bar.getAttribute('data-setup-bar'))).toEqual(['on', 'off']);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    press('Continue');
    expect(bars.textContent).toBe('2 of 2');
    press('Back');
    expect(bars.textContent).toBe('1 of 2');
  });

  it('keeps Continue open and quiet with nothing typed, and quiet and shut while a box is wrong', () => {
    render(<Money />);
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton.className).not.toContain('lyra-brand-gradient');
    expect((continueButton as HTMLButtonElement).disabled).toBe(false);
    const cash = box('Cash available');
    expect(cash.placeholder).toBe('e.g. 5,000');
    fireEvent.focus(cash);
    fireEvent.change(cash, { target: { value: '5000' } });
    expect(continueButton.className).toContain('lyra-brand-gradient');
    fireEvent.change(cash, { target: { value: '5,000 dollars' } });
    expect(screen.getByRole('alert').textContent).toBe('Numbers only.');
    expect(cash.className).toContain('border-[1.5px] border-negative');
    expect(continueButton.className).not.toContain('lyra-brand-gradient');
    expect((continueButton as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the cash beside what is held', () => {
  it('draws each holding in its colour and the cash as the hollow end, once cash is typed', async () => {
    holds();
    render(<Money deviceOnly={false} start={{ baseCurrency: 'AUD', maxPositionSizePct: 15 }} />);
    press('Continue');
    // The holdings are read: the limit's own picture shows it.
    await screen.findByRole('img', { name: 'CBA.AX is 38% of what you hold, past your 15%' });
    press('Back');
    expect(screen.queryByText('Held and cash, together')).toBeNull();
    fireEvent.change(box('Cash available'), { target: { value: '5000' } });
    const card = screen.getByRole('region', { name: 'Held and cash, together' });
    expect(plain(card.textContent)).toContain('A$86,400 held · A$5,000 cash');
    const bar = within(card).getByRole('img', { name: 'CBA.AX 36%, NVDA 25%, CSL.AX 18%, BHP.AX 16%, cash 5%' });
    expect([...bar.children].map((part) => part.getAttribute('data-part'))).toEqual(['CBA.AX', 'NVDA', 'CSL.AX', 'BHP.AX', 'Cash']);
    expect(bar.lastElementChild!.className).toContain('border-line-strong');
    expect(within(card).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['CBA.AX', 'NVDA', 'CSL.AX', 'BHP.AX']);
    expect(within(card).getByText('Cash A$5,000')).toBeTruthy();
    // Every sum is in one currency, so no exchange rate is named.
    expect(card.textContent).not.toContain('Rate,');
  });

  it('says under both pictures whose prices the worth is at, and which close', async () => {
    const words = "Prices: Yahoo Finance, US Wednesday's close, ASX Thursday's close";
    holds({ parts: PARTS.map(([symbol, value]) => ({ symbol, value, currency: 'AUD' })), largest: { symbol: 'CBA.AX', share: 38 }, fx: RATE, prices: words });
    render(<Money deviceOnly={false} start={{ baseCurrency: 'AUD', cashAvailable: 5_000, maxPositionSizePct: 15 }} />);
    const card = await screen.findByRole('region', { name: 'Held and cash, together' });
    expect(card.querySelector('[data-held-prices]')?.textContent).toBe(words);
    press('Continue');
    const track = await screen.findByRole('img', { name: 'CBA.AX is 38% of what you hold, past your 15%' });
    expect(track.closest('section')?.querySelector('[data-held-prices]')?.textContent).toBe(words);
  });

  it('names the exchange rate when the cash is in another currency, and leaves the card out with no rate for it', async () => {
    holds();
    render(<Money deviceOnly={false} start={{ baseCurrency: 'USD', cashAvailable: 5_000 }} />);
    const card = await screen.findByRole('region', { name: 'Held and cash, together' });
    expect(plain(card.textContent)).toContain('US$56,160 held · US$5,000 cash');
    expect(card.textContent).toContain('Rate, 24 Dec: European Central Bank');
    press('4 more');
    fireEvent.click(screen.getByRole('button', { name: /^GBP/ }));
    expect(screen.queryByText('Held and cash, together')).toBeNull();
  });

  it('leaves both pictures out with no holdings, and when they could not be read', async () => {
    const asked = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, book: null, fx: RATE }) }));
    vi.stubGlobal('fetch', asked);
    render(<Money deviceOnly={false} start={{ cashAvailable: 5_000, maxPositionSizePct: 15 }} />);
    await waitFor(() => expect(asked).toHaveBeenCalledWith('/api/account/held', { cache: 'no-store' }));
    expect(screen.queryByText('Held and cash, together')).toBeNull();
    press('Continue');
    expect(screen.queryByRole('img')).toBeNull();
    cleanup();
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    render(<Money deviceOnly={false} start={{ cashAvailable: 5_000 }} />);
    await Promise.resolve();
    expect(screen.queryByText('Held and cash, together')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('2 of 2: The most in one holding?', () => {
  it('asks it in the render\'s words, which are true: Lyra flags a holding past this share', () => {
    render(<Money />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { level: 1, name: 'The most in one holding?' })).toBeTruthy();
    expect(screen.getByText('Lyra flags a holding that grows past this')).toBeTruthy();
    // The source line sits on screen 1 only, as the render draws it.
    expect(source()).toBeNull();
    expect(screen.getAllByRole('button', { pressed: false }).map((chip) => chip.textContent).filter((t) => /%$/.test(t ?? ''))).toEqual(['5%', '10%', '15%', '20%']);
  });

  it('marks the limit against the largest holding: grey until it is past one the reader chose, then amber', async () => {
    holds();
    render(<Money deviceOnly={false} />);
    press('Continue');
    const fill = () => document.querySelector('[data-range-fill]')!;
    await screen.findByRole('img', { name: 'CBA.AX is 38% of what you hold' });
    expect(fill().className).toContain('bg-ink-3');
    expect(document.querySelector('[data-range-mark]')).toBeNull();
    press('15%');
    expect(fill().className).toContain('bg-accent');
    expect((document.querySelector('[data-range-mark]') as HTMLElement).style.left).toBe('15%');
    expect(document.querySelector('[data-range-bar]')!.textContent).toBe('CBA.AX is 38% todayThe mark is your 15%');
  });

  it('has the drawn rows with their icons, one more that readers have saved, and the simulations switch', () => {
    render(<Money />);
    press('Continue');
    const rows = screen.getAllByRole('radio').map((radio) => radio.closest('label')!);
    expect(rows.map((row) => row.textContent)).toEqual([
      'Portfolio growth', 'IncomeFrom trading or dividends', 'Keeping what I have', 'Learning and discipline', 'High-growth tech exposure',
    ]);
    expect(rows.map((row) => [...row.querySelector('svg')!.classList].find((name) => name.startsWith('lucide-')))).toEqual([
      'lucide-trending-up', 'lucide-coins', 'lucide-shield', 'lucide-graduation-cap', 'lucide-cpu',
    ]);
    expect(screen.getByRole('switch', { name: 'Enable portfolio simulations' })).toBeTruthy();
  });

  it('asks which kind of income, and saves nothing until one is chosen', () => {
    const onNext = vi.fn();
    render(<Money onNext={onNext} />);
    press('Continue');
    fireEvent.click(screen.getByRole('radio', { name: 'Income' }));
    expect((screen.getByRole('radio', { name: 'Income' }) as HTMLInputElement).checked).toBe(true);
    const done = screen.getByRole('button', { name: 'Done' });
    expect(done.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(done.getAttribute('aria-describedby')!)!.textContent).toBe('Choose which kind of income');
    fireEvent.click(done);
    expect(onNext).not.toHaveBeenCalled();
    press('Dividends');
    fireEvent.click(done);
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ primaryOutcome: 'dividend_income' }));
  });

  it('opens on the income saved before, and drops the question with another answer', () => {
    render(<Money start={{ primaryOutcome: 'income_from_trading' }} />);
    press('Continue');
    expect((screen.getByRole('radio', { name: 'Income' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Trading' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Keeping what I have' }));
    expect(screen.queryByRole('button', { name: 'Trading' })).toBeNull();
  });
});

describe('on a laptop, while it opens, and when it does not save', () => {
  it('has both screens side by side with one button', () => {
    onLaptop();
    render(<Money />);
    expect(screen.getByRole('heading', { level: 1, name: 'How much to invest?' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'The most in one holding?' })).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Your money' }).textContent).toBe('2 of 2');
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    fireEvent.change(box('Cash available'), { target: { value: 'lots' } });
    expect((screen.getByRole('button', { name: 'Done' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('draws the boxes\' outlines with no figure while the saved answers are read', () => {
    render(<MoneyReading onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'How much to invest?' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Reading your saved answers');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('says the answers are still here and turns Done into Try again', () => {
    const onNext = vi.fn();
    render(<Money onNext={onNext} failed={{ headline: 'That did not save', lines: ['Your answers are still here.'], again: true }} />);
    press('Continue');
    expect(plain(screen.getByRole('alert').textContent)).toMatch(/^That did not save\s*Your answers are still here\.$/);
    press('Try again');
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
