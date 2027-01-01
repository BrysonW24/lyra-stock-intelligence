// @vitest-environment jsdom
/** New evidence (explore-new-evidence-v3.html), pressed through as a reader would, on fixed days. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NewEvidenceError from '@/app/themes/new-evidence/error';
import { NewEvidence } from '@/components/themes/NewEvidence';
import { industriesOf, readEvidenceIndustries } from '@/components/themes/evidence-industries';
import type { ThemeCompany } from '@/lib/world-radar';

const { refresh, database } = vi.hoisted(() => ({ refresh: vi.fn(), database: { now: null as unknown } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {}, refresh }), usePathname: () => '/themes/new-evidence', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => database.now }));

const company = (symbol: string, name: string, theme: string, over: Partial<ThemeCompany> = {}): ThemeCompany => ({
  symbol, name, theme, nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: '', evidence: 0, evidenceSummary: `${name} said so.`,
  financialQuality: 0, liquidity: 0, crowding: 0, hypeRisk: 0, dilutionRisk: 0, risks: [], ...over,
});
const from = (sourceDate: string) => ({ sourceDate, sourceUrl: 'https://www.sec.gov/Archives/example/report.htm' });
const COMPANIES = [
  company('XAAA', 'Alder', 'cybersecurity', { ...from('2026-11-30'), evidenceSummary: 'Alder reported US$2 million in sales.' }),
  company('XBBB', 'Birch', 'cybersecurity', from('2026-12-02')),
  company('XCCC', 'Cedar', 'power-grid', from('2026-12-02')),
  company('XDDD', 'Dogwood', 'power-grid', { ...from('2026-03-10'), openQuestion: 'Is the plant built?' }),
  company('XEEE', 'Elm', 'power-grid', from('2024-12-04')),
  company('XFFF', 'Fir', 'power-grid'),
  company('XGGG', 'Gum', 'cybersecurity', from('2026-01-22')),
];

beforeEach(() => {
  window.history.replaceState(null, '');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T01:00:00Z') });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function draw(today: string, industries: Record<string, string> | 'none' | null = {}) {
  await act(async () => void render(<NewEvidence today={today} industries={Promise.resolve(industries)} companies={COMPANIES} />));
}
const region = (name: string) => within(screen.getByRole('region', { name }));
const press = (within_: { getByRole: typeof screen.getByRole }, name: RegExp | string) => act(async () => void fireEvent.click(within_.getByRole('button', { name })));

it('counts each company once and says what came out on which day', async () => {
  await draw('2026-12-03');
  expect(screen.getByText('Seven days to Thu 3 Dec 2026')).toBeTruthy();
  expect(['New', 'To check'].map((label) => screen.getAllByText(label)[0]!.parentElement!.textContent)).toEqual(['3 New', '2 To check']);
  // Only the count that opens something carries an arrow.
  expect(screen.getByRole('button', { name: '1 Question' }).querySelector('svg')).toBeTruthy();
  for (const label of ['New', 'To check']) expect(screen.getAllByText(label)[0]!.parentElement!.querySelector('svg')).toBeNull();

  const days = region('Day by day').getAllByRole('listitem');
  expect(days.map((day) => day.textContent!.slice(0, 5))).toEqual(['Fri27', 'Sat28', 'Sun29', 'Mon30', 'Tue1N', 'Wed2X', 'Thu3N']);
  expect(days[6]!.getAttribute('aria-current')).toBe('date');
  expect(region('What came out').getAllByRole('button').map((row) => row.querySelector('time')!.textContent)).toEqual(['Mon 30', 'Wed 2', 'Wed 2']);
  expect(screen.queryByText('Nothing new this week')).toBeNull();
});

it('opens a source with its day, its theme, when to check it and the link', async () => {
  await draw('2026-12-03');
  await press(region('What came out'), /^XAAA|Alder/);
  const sheet = within(screen.getByRole('dialog', { name: 'Alder' }));
  expect(sheet.getByText('Alder reported US$2 million in sales.')).toBeTruthy();
  expect(sheet.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Came outMon 30 Nov 2026, filed with the SEC', 'Backs its place inCybersecurity', 'Check again by30 Nov 2027']);
  expect(sheet.getByRole('link', { name: /Open the source/ }).getAttribute('href')).toBe('https://www.sec.gov/Archives/example/report.htm');
});

it('lists a day that brought more than one, and goes back to it', async () => {
  await draw('2026-12-03');
  await press(region('Day by day'), /Birch, Cedar/);
  await press(within(screen.getByRole('dialog', { name: 'Came out Wed 2 Dec' })), /Cedar/);
  await press(within(screen.getByRole('dialog', { name: 'Cedar' })), 'Back');
  expect(screen.getByRole('dialog', { name: 'Came out Wed 2 Dec' })).toBeTruthy();
});

it('never makes up a day or a link for a company with no source', async () => {
  await draw('2026-12-03');
  await press(region('One square, one company'), /Power Grid/);
  await press(region('How old is each source?'), /XFFF/);
  const sheet = within(screen.getByRole('dialog', { name: 'Fir' }));
  expect(sheet.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Came outNo dated source', 'Backs its place inPower Grid']);
  expect(sheet.queryByRole('link')).toBeNull();
});

it('draws a square for every company in a theme, and how old each source is', async () => {
  await draw('2026-12-03');
  const themes = region('One square, one company');
  expect(themes.getAllByRole('img').map((strip) => strip.getAttribute('aria-label'))).toEqual(['2 new, 1 under a year old', '1 new, 1 open question, 1 over a year old, 1 no source']);
  await press(themes, /Power Grid/);
  expect(screen.getByText('4 companies: 2 to check, 1 question')).toBeTruthy();
  const rows = region('How old is each source?').getAllByRole('button').map((row) => row.textContent);
  expect(rows).toEqual(['XFFFNone, no source', 'XEEE23 mo, to check', 'XDDD8 mo, open question', 'XCCC0 mo']);
  // Back returns to the week, and the page is not left.
  await press(screen, 'Back');
  expect(await screen.findByRole('region', { name: 'Day by day' })).toBeTruthy();
});

it('opens the questions, and keeps what is open when the reader comes back to the page', async () => {
  await draw('2026-12-03');
  await press(screen, '1 Question');
  const question = within(within(screen.getByTestId('questions-phone')).getByRole('button'));
  expect(question.getByText('Is the plant built?')).toBeTruthy();
  expect(question.getByText('Dogwood · Power Grid')).toBeTruthy();
  await press(region('One square, one company'), /Power Grid/);
  cleanup();
  await draw('2026-12-03');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Power Grid');
});

it('sorts by the industry on the SEC record, and shows a company with none as having none', async () => {
  await draw('2026-12-03', { XAAA: 'Software', XBBB: 'Software', XCCC: 'Utilities', XEEE: 'Machinery' });
  await act(async () => void fireEvent.click(screen.getByRole('radio', { name: 'By industry' })));
  const card = region('New, or with a question');
  expect(card.getAllByRole('heading', { level: 3 }).map((name) => name.textContent)).toEqual(['Software', 'Utilities', 'No industry on file']);
  const names = (industry: string) => within(card.getByRole('region', { name: industry })).getAllByRole('button').map((one) => one.textContent);
  expect(names('Software')).toEqual(['XAAAAlder', 'XBBBBirch']);
  expect(names('No industry on file')).toEqual(['XDDDDogwood']);
  expect(within(card.getByRole('region', { name: 'No industry on file' })).getByRole('img', { name: 'Question' })).toBeTruthy();
});

it('says when the industries could not be read, and never draws the companies as having none', async () => {
  await draw('2026-12-03', null);
  await act(async () => void fireEvent.click(screen.getByRole('radio', { name: 'By industry' })));
  expect(screen.getByRole('alert').textContent).toContain('The industries did not load');
  expect(screen.queryByText('No industry on file')).toBeNull();
});

it('says a quiet week is quiet, and which sources turn a year old next', async () => {
  await draw('2026-12-31');
  expect(screen.getByText('Nothing new this week')).toBeTruthy();
  expect(screen.getByText('The last one was Birch, Wed 2 Dec.')).toBeTruthy();
  expect(region('Turns a year old next').getAllByRole('button').map((one) => one.textContent)[0]).toBe('XGGGGum22 Jan');
  expect(screen.queryByRole('region', { name: 'What came out' })).toBeNull();
});

it('asks for the industries again where it is, and draws them on the same tab once they are in', async () => {
  const page = (industries: Record<string, string> | null) => <NewEvidence today="2026-12-03" industries={Promise.resolve(industries)} companies={COMPANIES} />;
  let view!: ReturnType<typeof render>;
  await act(async () => void (view = render(page(null))));
  await act(async () => void fireEvent.click(screen.getByRole('radio', { name: 'By industry' })));
  refresh.mockClear();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(refresh).toHaveBeenCalledTimes(1);
  await act(async () => view.rerender(page({ XAAA: 'Software' })));
  expect(screen.getByRole('region', { name: 'Software' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('says there are no industries where there is no database, with nothing to ask again', async () => {
  await draw('2026-12-03', 'none');
  await act(async () => void fireEvent.click(screen.getByRole('radio', { name: 'By industry' })));
  expect(screen.getByText('Industries are not connected on this site.')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('tells no database from a read that failed', async () => {
  database.now = null;
  expect(await readEvidenceIndustries(['XAAA'])).toBe('none');
  const answer = (result: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => result }) }) }) });
  database.now = answer({ data: null, error: { message: 'down' } });
  expect(await readEvidenceIndustries(['XAAA'])).toBeNull();
  database.now = answer({ data: [], error: null });
  expect(await readEvidenceIndustries(['XAAA'])).toEqual({});
  database.now = null;
});

it('takes an industry only from a code read lately, and says why a company with a code has none', () => {
  const row = (symbol: string, sic: unknown, read_at = '2026-12-20T00:00:00Z') => ({ symbol, value: { sic }, read_at });
  const rows = [row('XAAA', '7372'), row('XBBB', '4911', '2026-11-01T00:00:00Z'), row('XCCC', '6770'), row('XDDD', undefined), row('XZZZ', '7372')];
  expect(industriesOf(rows, ['XAAA', 'XBBB', 'XCCC', 'XDDD'], new Date('2026-12-31T01:00:00Z'))).toEqual({
    XAAA: 'Software', XBBB: 'Industry last read over 35 days ago', XCCC: "In none of Lyra's industry groups",
  });
});

it('keeps an old code, a code in no group and no code apart, after the industries', async () => {
  await draw('2026-12-03', { XAAA: 'Software', XBBB: 'Industry last read over 35 days ago', XCCC: "In none of Lyra's industry groups" });
  await act(async () => void fireEvent.click(screen.getByRole('radio', { name: 'By industry' })));
  const card = region('New, or with a question');
  expect(card.getAllByRole('heading', { level: 3 }).map((name) => name.textContent)).toEqual([
    'Software', "In none of Lyra's industry groups", 'Industry last read over 35 days ago', 'No industry on file',
  ]);
  expect(within(card.getByRole('region', { name: 'No industry on file' })).getAllByRole('button')).toHaveLength(1);
});

it('offers another try and the themes when the page did not load', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const reset = vi.fn();
  render(<NewEvidenceError error={new Error('example')} reset={reset} />);
  expect(screen.getByRole('alert').textContent).toContain('The sources did not load');
  expect(screen.getByText('Seven days to Thu 31 Dec 2026')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(reset).toHaveBeenCalledOnce();
  expect(screen.getByRole('link', { name: 'Open the themes' }).getAttribute('href')).toBe('/themes');
});
