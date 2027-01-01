import { ChartKeys, SplitBar } from '@/components/ScreenKitCharts';

/**
 * Where the pretend money sits, one bar split into what is free, what is in shares, what waiting orders keep back and
 * what is behind a short (practice-account-orders-v3.html, frame 1). Each part keeps its colour whichever others are drawn. An amount of
 * nothing has no part and no key. Under zero there is no bar, since a bar can't show it: a holding's cost is counted
 * at today's exchange rate, so a move in the rate can take what is free below nothing.
 */
export function WhereItSits({ free, shares, waiting = 0, behind = 0, shorts = 1, money }: { free: number; shares: number; waiting?: number; /** What is set aside behind the open shorts, with what they have made or lost. */ behind?: number; /** How many there are. */ shorts?: number; money: (amount: number) => string }) {
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  const parts = [{ name: 'Free', amount: cents(free), slot: 0 }, { name: 'Shares', amount: cents(shares), slot: 2 }, { name: 'Waiting', amount: cents(waiting), slot: 1 }, { name: shorts === 1 ? 'Behind the short' : 'Behind the shorts', amount: cents(behind), slot: 3 }].filter(({ amount }) => amount !== 0);
  if (parts.length === 0 || parts.some(({ amount }) => amount < 0)) return null;
  const said = ['Where the pretend money sits', ...parts.map(({ name, amount }) => `${name} ${money(amount)}`)].map((line) => `${line}.`).join(' ');
  return (
    <section aria-label="Where it sits" data-where-it-sits className="terminal-panel grid gap-[12px] rounded-panel p-4">
      <h2 className="text-body font-[650] text-ink">Where it sits</h2>
      <SplitBar size="medium" label={said} parts={parts.map(({ name, amount, slot }) => ({ name, share: amount, tone: slot }))} />
      <ChartKeys label="Where the pretend money sits" keys={parts.map(({ name, amount, slot }) => ({ name, value: money(amount), slot }))} />
    </section>
  );
}
