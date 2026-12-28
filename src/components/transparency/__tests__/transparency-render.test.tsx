// @vitest-environment jsdom
/**
 * /transparency/rules as transparency-v3.html draws it: the card's front page with how many checks pass, two of them and "All six
 * measures", the render's three plain lines for what the AI may and never does, one card of four rows,
 * and the source line; then "All six measures" and "What each helper can use" as a page each. Every
 * plain word is tied to the code: a rule's line shows only while the rule is in the policy, and every
 * helper and tool has plain words, or this fails.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { AI_AGENT_NAMES, AI_AGENTS_NOT_WIRED, AI_MAY, AI_NEVER, ALL_AI_TOOLS, FORBIDDEN_TOOLS, WIRED_AI_AGENT_NAMES } from '@/lib/ai/policy';
import { buildAiSystemCard } from '@/lib/ai/system-card';
import { SCALES, helperName, mayLines, measuresOf, neverGivenWords, neverLines, passCount, passWords, toolWords, two } from '@/components/transparency/cardWords';
import { writtenDay } from '@/lib/local-day';
import { RECOVERY_MODEL_META } from '@/lib/ml/recovery-probability';

vi.mock('next/link', () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.doUnmock('@/lib/ai/system-card');
  vi.resetModules();
});

/** Each list item's short texts, in order: the name, any line under it, then its figure or tag. */
const rowsOf = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('li')).map((li) =>
    Array.from(li.querySelectorAll('span, a')).filter((el) => el.children.length === 0 && el.textContent).map((el) => el.textContent),
  );

describe('/transparency/rules, the front of the card', () => {
  it('opens on two checks, the three plain lines on each side, and one card of four rows', async () => {
    const { default: RulesPage } = await import('@/app/transparency/rules/page');
    const { container } = render(<RulesPage />);
    const checks = screen.getByRole('region', { name: 'Checks, run as this page opened' });
    expect(rowsOf(checks)).toEqual([['Safety', 'Passing'], ['Quality', 'Passing'], ['All six measures', 'One is a score with no pass line']]);
    expect(within(checks).getByRole('link', { name: /All six measures/ }).getAttribute('href')).toBe('/transparency/measures');

    // The answer is first: how many pass, and a dot a check. The recovery signal has no pass line, so it is not one of them.
    expect(within(checks).getByText('All 5 passing').className).toContain('text-figure');
    expect([...checks.querySelectorAll('[data-check]')].map((dot) => dot.getAttribute('data-check'))).toEqual(['pass', 'pass', 'pass', 'pass', 'pass']);

    const may = screen.getByRole('region', { name: 'The AI may' });
    expect(rowsOf(may).map((row) => row[0])).toEqual(['Explain a score in plain words', 'Answer from the stored facts you can see', 'Say when it does not know']);
    expect(may.querySelector('li > span')?.className).toContain('bg-positive-tint');
    const never = screen.getByRole('region', { name: 'The AI never' });
    expect(rowsOf(never).map((row) => row[0])).toEqual(['Invents a number', 'Gives advice or tells you to trade', 'Changes a score']);
    // A cross sits on amber, never red: red means a price fell.
    expect(never.querySelector('li > span')?.className).toContain('bg-accent-tint');

    const more = screen.getByRole('region', { name: 'More about the card' });
    const helpers = within(more).getByRole('link', { name: /What each helper can use/ });
    expect(helpers.getAttribute('href')).toBe('/transparency/helpers');
    // Only helpers that do work today are counted: the alert writer is declared, and called by nothing.
    expect(helpers.textContent).toContain(`${AI_AGENT_NAMES.length - 1} helpers, each with a short list`);
    expect(within(more).getByText('Guardrails')).toBeTruthy();
    expect(within(more).getByText(/^\d+ rules$/)).toBeTruthy();
    expect(within(more).getByText('The full text')).toBeTruthy();
    expect(within(more).getByRole('link', { name: /For machines/ }).getAttribute('href')).toBe('/api/ai/system-card');

    // Every rule in full, one tap deeper.
    const full = container.querySelector('pre')?.textContent ?? '';
    for (const rule of [...AI_MAY, ...AI_NEVER]) expect(full).toContain(rule);

    expect(container.textContent).toContain('From Lyra’s code and stored model record');
    // How it works goes to Support from the front page, which anyone can read (ruling 21 Dec).
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('/support');
    // The render's rows: 52px, names 16px. No old headings.
    expect(within(checks).getByText('Safety').className).toContain('text-[16px]');
    expect(container.textContent).not.toMatch(/Guard set v\d+ Limits|How Lyra checks answers|Research tooling/);
  });

  it('shows each plain line only while the rule it stands for is in the card', () => {
    const card = buildAiSystemCard();
    expect(mayLines(card)).toHaveLength(3);
    expect(neverLines(card)).toHaveLength(3);
    const withoutAdvice = { ...card, capabilities: { ...card.capabilities, never: card.capabilities.never.filter((rule) => !rule.startsWith('Give personalised')) } };
    expect(neverLines(withoutAdvice)).not.toContain('Gives advice or tells you to trade');
  });

  it('ties the two never lines a guard enforces to that guard as well as their rule', () => {
    const card = buildAiSystemCard();
    const without = (guard: string) => ({ ...card, guardrails: { ...card.guardrails, guards: card.guardrails.guards.filter((id) => id !== guard) } });
    expect(card.guardrails.guards).toEqual(expect.arrayContaining(['grounding', 'regulated-advice']));
    expect(neverLines(without('grounding'))).toEqual(['Gives advice or tells you to trade', 'Changes a score']);
    expect(neverLines(without('regulated-advice'))).toEqual(['Invents a number', 'Changes a score']);
    // A guard with no line of its own takes none away.
    expect(neverLines(without('pii-exposure'))).toHaveLength(3);
  });
});

describe('the count of checks', () => {
  it('counts only the measures that have a pass line, and never says all while one fails', () => {
    const evals = buildAiSystemCard().evaluations;
    expect(measuresOf(evals)).toHaveLength(6);
    expect(passCount(measuresOf(evals))).toEqual({ passed: 5, total: 5 });
    const one = passCount(measuresOf({ ...evals, safetyGate: { ...evals.safetyGate, ok: false } }));
    expect(one).toEqual({ passed: 4, total: 5 });
    expect([passWords({ passed: 5, total: 5 }), passWords(one)]).toEqual(['All 5 passing', '4 of 5 passing']);
  });
});

describe('when the checks cannot be run', () => {
  it.each([['rules', '@/app/transparency/rules/page'], ['measures', '@/app/transparency/measures/page']])('/transparency/%s shows no result, says so and offers Try again', async (name, path) => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('@/lib/ai/system-card', async (importOriginal) => ({
      ...(await importOriginal<typeof import('@/lib/ai/system-card')>()),
      buildAiSystemCard: () => { throw new Error('the gate did not run'); },
    }));
    const { default: Page } = (await import(/* @vite-ignore */ path)) as { default: () => ReactNode };
    const { container } = render(<Page />);
    const notice = screen.getByRole('alert').textContent?.replaceAll('\u00a0', ' ') ?? '';
    expect(notice).toContain('The checks could not be run just now.');
    expect(container.textContent).not.toContain('Five checks ran');
    expect(notice).toContain('Lyra never shows a pass it has not run.');
    expect(notice).toMatch(/Tried \d{1,2}:\d{2}(am|pm), \d{1,2} [A-Z]/);
    expect(notice).not.toContain('the gate did not run');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/Passing|Failing|\bpassing\b|Scored measures/);
    expect(container.querySelector('[data-check]')).toBeNull();
    // The failure is on the server's record, not only on the screen.
    expect(said).toHaveBeenCalledTimes(1);
    if (name === 'rules') {
      // The rules are read from the code, so they are still here. The two rows that carry results are not.
      expect(screen.getByRole('region', { name: 'The AI never' }).querySelectorAll('li')).toHaveLength(3);
      expect(screen.getByText('Guardrails')).toBeTruthy();
      expect(screen.queryByText('The full text')).toBeNull();
      expect(screen.queryByRole('link', { name: /For machines/ })).toBeNull();
    }
    said.mockRestore();
  });
});

describe('while the checks run', () => {
  it.each([['Rules and checks', '@/app/transparency/rules/loading'], ['All six measures', '@/app/transparency/measures/loading']])('%s keeps its name and says what it is waiting for', async (title, path) => {
    const { default: Loading } = (await import(/* @vite-ignore */ path)) as { default: () => ReactNode };
    const { container } = render(<Loading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Running the checks').getAttribute('role')).toBe('status');
    if (title === 'All six measures') expect(container.textContent).toContain('Running five checks and reading the stored recovery score');
    expect(container.textContent).not.toMatch(/passing/i);
  });
});

describe('the bar on the system card', () => {
  it.each([
    ['transparency/rules', '@/app/transparency/rules/page'],
    ['transparency/measures', '@/app/transparency/measures/page'],
    ['transparency/helpers', '@/app/transparency/helpers/page'],
  ])('/%s opens under the bar every page outside the app has: the mark and a plain name, a link Home', async (_name, path) => {
    const { default: Page } = (await import(/* @vite-ignore */ path)) as { default: () => ReactNode };
    render(<Page />);
    const bar = screen.getByRole('banner');
    const home = within(bar).getByRole('link', { name: 'Lyra home' });
    expect(home.getAttribute('href')).toBe('/');
    // One name, in the bar, in plain ink: the mark is the screen's only gradient.
    expect(screen.getAllByText('Lyra')).toHaveLength(1);
    expect(within(home).getByText('Lyra').className).toContain('text-ink');
    // The title and its back arrow come after the bar, not inside it.
    const title = screen.getByRole('heading', { level: 1 });
    expect(bar.contains(title)).toBe(false);
    expect(bar.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('/transparency/measures', () => {
  it('gives the three that pass or fail a dot and a tag, and the three that are a score a bar on its scale', async () => {
    const { default: MeasuresPage } = await import('@/app/transparency/measures/page');
    render(<MeasuresPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('All six measures');
    expect(document.body.textContent).toContain('Five checks ran at');
    expect(document.body.textContent).toContain('The recovery score was recorded when the model was trained.');
    expect(screen.getByRole('link', { name: /Back/ }).getAttribute('href')).toBe('/transparency/rules');
    const checks = screen.getByRole('region', { name: 'Checks that pass or fail' });
    expect(rowsOf(checks)).toEqual([['Safety', 'Refuses advice and unsafe asks', 'Passing'], ['Quality', 'Answers match the stored facts', 'Passing'], ['Stays inside the facts', 'Passing']]);
    expect(checks.querySelectorAll('li [data-check="pass"]')).toHaveLength(3);

    const scores = [...screen.getByRole('region', { name: 'Scored measures' }).querySelectorAll('li')];
    expect(scores.map((row) => row.querySelector('[data-range-head]')?.firstChild?.textContent)).toEqual(['Finds the right source, in its top three', 'Puts the right source first', 'Tells which fallen shares recover']);
    const { evaluations } = buildAiSystemCard();
    const figures = [evaluations.retrieval.recallAt3, evaluations.retrieval.mrr, evaluations.recoveryModel.oosAuc];
    expect(scores.map((row) => row.querySelector('[data-range-head] span')?.textContent)).toEqual(figures.map((figure) => two(figure)));
    // Each bar is as long as its figure is along its own scale: a coin toss is the start of the last one, not half of it.
    const long = scores.map((row) => Number.parseFloat(row.querySelector<HTMLElement>('[data-range-fill]')!.style.width));
    expect(long[0]).toBeCloseTo(Math.min(100, figures[0]! * 100), 0);
    expect(long[1]).toBeCloseTo(Math.min(100, figures[1]! * 100), 0);
    expect(long[2]).toBeCloseTo((figures[2]! - 0.5) * 200, 0);
    // The scale is said once, under the last bar that is on it.
    expect(scores.map((row) => row.querySelector('[data-scale]')?.textContent ?? null)).toEqual([null, SCALES.whole.words, SCALES.coin.words]);
    // Not run as the page opened: its figure was stored when the model was trained, so it says when.
    expect(within(scores[2]!).getByText(`Tested on made-up examples, ${writtenDay(RECOVERY_MODEL_META.trainedAt)}`)).toBeTruthy();
    expect(scores[2]!.textContent).toMatch(/, \d{1,2} [A-Z][a-z]{2,3} 20\d\d/);
    // Once the model is trained on real prices this fails, and the words above must change with it.
    expect(RECOVERY_MODEL_META.provenance).toContain('reproducible reference dataset');
    // To the map of the AI from an inner page.
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('/transparency');
  });

  it('rounds a failing figure down, so it never shows as the line it missed', () => {
    const evals = buildAiSystemCard().evaluations;
    const at = (recallAt3: number, mrr: number) => measuresOf({ ...evals, retrieval: { ...evals.retrieval, recallAt3, mrr } });
    const [, , finds, ranks] = at(0.896, 0.746);
    expect([finds.score?.value, finds.ok]).toEqual(['0.89', false]);
    expect([ranks.score?.value, ranks.ok]).toEqual(['0.74', false]);
    // A passing figure keeps ordinary rounding, and a held-in-binary figure keeps its own two places.
    const [, , passes] = at(0.904, 0.8);
    expect([passes.score?.value, passes.ok]).toEqual(['0.90', true]);
    expect(two(0.29, true)).toBe('0.29');
    expect(two(0.899999, true)).toBe('0.89');
  });

  it('says Failing on a measure below its line, never a bare figure', async () => {
    vi.doMock('@/lib/ai/system-card', async (importOriginal) => {
      const real = await importOriginal<typeof import('@/lib/ai/system-card')>();
      return {
        ...real,
        buildAiSystemCard: () => {
          const card = real.buildAiSystemCard();
          return { ...card, evaluations: { ...card.evaluations, retrieval: { ...card.evaluations.retrieval, recallAt3: 0.5 } } };
        },
      };
    });
    const { default: MeasuresPage } = await import('@/app/transparency/measures/page');
    render(<MeasuresPage />);
    const row = screen.getByText('Finds the right source, in its top three').closest('li') as HTMLElement;
    expect(within(row).getByText('0.50')).toBeTruthy();
    expect(document.body.textContent).toContain('Five checks ran at');
    expect(document.body.textContent).toContain(writtenDay(RECOVERY_MODEL_META.trainedAt));
    expect(within(row).getByText('Failing')).toBeTruthy();
  });
});

describe('/transparency/helpers', () => {
  it('gives each helper a card of plain words, then what no helper is given', async () => {
    const { default: HelpersPage } = await import('@/app/transparency/helpers/page');
    const { container } = render(<HelpersPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What each helper can use');
    expect(container.textContent).toContain('Each gets only what its job needs');
    expect(screen.getByRole('link', { name: /Back/ }).getAttribute('href')).toBe('/transparency/rules');
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('/transparency');
    const titles = Array.from(container.querySelectorAll('section > h2')).map((h) => h.textContent);
    expect([...titles].sort()).toEqual([...WIRED_AI_AGENT_NAMES.map(helperName), 'Never given to any helper'].sort());
    // A helper nothing calls is not shown as one Lyra has, nor is the tool only it holds.
    expect(titles).not.toContain('Alert writer');
    expect(container.textContent).not.toContain('Word an alert');
    // Ask is the one a reader talks to, so it is first and open. The rest are behind one row that counts them.
    expect(titles).toEqual(['Ask', 'Research analyst', 'Risk analyst', 'Bear case', 'News sorter', 'Filings reader', 'Practice trade check', 'Never given to any helper']);
    const more = screen.getByText(`${WIRED_AI_AGENT_NAMES.length - 1} more helpers`).closest('details')!;
    expect(more.open).toBe(false);
    expect(more.querySelectorAll('section')).toHaveLength(WIRED_AI_AGENT_NAMES.length - 1);
    // A tick for what a helper has, a cross for what none gets, and the one condition a reader sets.
    const book = screen.getByText('Read your book', { selector: 'section[aria-label="Ask"] li span' }).closest('li')!;
    expect(book.textContent).toBe('Read your bookWith no account, only when you switch it on');
    expect(book.querySelector('span')?.className).toContain('bg-positive-tint');
    expect(screen.getAllByText('With no account, only when you switch it on')).toHaveLength(1);
    expect(screen.getByText('Placing a trade').closest('li')?.querySelector('span')?.className).toContain('bg-accent-tint');
    expect(rowsOf(screen.getByRole('region', { name: 'Ask' })).map((row) => row[0])).toContain('Read your book');
    expect(rowsOf(screen.getByRole('region', { name: 'Never given to any helper' })).map((row) => row[0])).toEqual(FORBIDDEN_TOOLS.map(neverGivenWords));
    expect(container.textContent).toContain('Placing a trade');
    // No code names: every helper and tool has words.
    expect(container.textContent).not.toMatch(/[a-z]+_[a-z]+/);
  });

  it('lists every helper in the policy but the ones marked not wired', () => {
    expect(AI_AGENTS_NOT_WIRED).toEqual(['alert_composer']);
    expect([...WIRED_AI_AGENT_NAMES, ...AI_AGENTS_NOT_WIRED].sort()).toEqual([...AI_AGENT_NAMES].sort());
  });

  it('has plain words for every helper, tool and withheld tool in the policy', () => {
    for (const agent of AI_AGENT_NAMES) expect(helperName(agent)).not.toBe(agent);
    for (const tool of ALL_AI_TOOLS) expect(toolWords(tool)).not.toBe(tool);
    for (const tool of FORBIDDEN_TOOLS) expect(neverGivenWords(tool)).not.toBe(tool);
  });
});
