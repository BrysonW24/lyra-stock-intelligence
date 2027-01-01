// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { ModelVerdict } from '../ModelVerdict';
import { CALIBRATION_LINE, loadModelEvidence, normaliseModelEvidence } from '@/lib/models/evidence';
import record from '../../../../lyra-evals/model-registry.json';

/**
 * The Model Verdict is the post-run reveal - the light-glass "does this model predict success?"
 * surface. It is also the product's proof layer, so these pins protect the honesty contract exactly
 * as the prior evidence surface did: the deployed champion reads promoted and beats chance, the
 * hand-designed reference reads refuted, the survivor-bias caveat travels with the numbers, all six
 * report-card dimensions render, dead data domains are shown unbuilt rather than faked, the leakage
 * decomposition renders in order, and a stripped/absent artifact degrades rather than crashing.
 */

afterEach(cleanup);

describe('ModelVerdict (post-run evidence surface)', () => {
  it('leads with the deployed champion, promoted, and shows the refuted reference', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);

    const ch = ev.verdict.find((v) => v.model === 'champion' && v.split === 'holdout');
    const ref = ev.verdict.find((v) => v.model === 'reference_scorecard' && v.split === 'holdout');
    expect(ch).toBeTruthy();
    expect(ch!.status).toBe('promoted');
    expect(ref).toBeTruthy();

    // Role legend + status framing visible (chips read promoted / held / refuted).
    expect(screen.getAllByText(/promoted/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/refuted/i).length).toBeGreaterThanOrEqual(1);
    // Data-driven marks: the champion lift and the reference row both render.
    expect(screen.getAllByText(`${ch!.lift.toFixed(2)}×`).length).toBeGreaterThanOrEqual(1);
    // Reference appears on both splits (holdout + dev) in the verdict chart.
    expect(screen.getAllByText('reference scorecard').length).toBeGreaterThanOrEqual(1);
  });

  it('says of the ranges only what the figures bear out', () => {
    const row = (model: string, split: string, lift: number, ci90: [number, number]) => ({ model, split, label: model, status: 'promoted', lift, ci90 });
    const words = (...verdict: ReturnType<typeof row>[]) => {
      cleanup();
      render(<ModelVerdict evidence={normaliseModelEvidence({ verdict })} />);
      return [...screen.getByText(first).parentElement!.children].map((line) => line.textContent);
    };
    const references = [row('reference_scorecard', 'holdout', 0.9, [0.61, 1.2]), row('reference_scorecard', 'dev', 0.76, [0.6, 0.92])];
    const first = 'Right of the chance line beats random selection.';
    const champion = "The champion's whole range is above 1.0.";
    const reference = "The reference scorecard's two results are below it, though one range crosses the line.";
    expect(words(row('champion', 'holdout', 1.69, [1.39, 2.1]), ...references)).toEqual([first, champion, reference]);
    expect(words(row('champion', 'holdout', 1.2, [0.95, 1.6]), ...references)).toEqual([first, reference]);
    expect(words(row('champion', 'holdout', 1.69, [1.39, 2.1]), references[1]!)).toEqual([first, champion]);
  });

  it('says a chart slides until the card is as wide as that chart, not as wide as another', () => {
    const { container } = render(<ModelVerdict />);
    const notes = [...container.querySelectorAll('[data-slides-under]')];
    expect(notes).toHaveLength(container.querySelectorAll('svg[role="img"]').length);
    for (const note of notes) {
      const drawing = note.parentElement!.querySelector('svg')!;
      expect(note.getAttribute('data-slides-under')).toBe(drawing.getAttribute('viewBox')!.split(' ')[2]);
    }
  });

  it('shows the first chart whole in a small laptop\'s card, every figure inside it', () => {
    render(<ModelVerdict />);
    const chart = screen.getByRole('img', { name: /^Lift over chance by model and split/ });
    const wide = Number(chart.getAttribute('viewBox')!.split(' ')[2]);
    expect(wide).toBeLessThanOrEqual(688);
    const lifts = [...chart.querySelectorAll('g > circle + text')];
    expect(lifts).toHaveLength(loadModelEvidence().verdict.length);
    // Each figure is about 36 wide at this size, from where it starts.
    for (const lift of lifts) expect(Number(lift.getAttribute('x')) + 36, lift.textContent!).toBeLessThanOrEqual(wide);
  });

  it('renders the full survivor-bias caveat from the artifact', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    expect(ev.caveat).toBeTruthy();
    expect(screen.getByText(ev.caveat!)).toBeTruthy();
  });

  it('renders every report-card dimension (six in the current artifact)', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    expect(ev.grades?.dimensions.length).toBe(6);
    for (const d of ev.grades!.dimensions) {
      expect(screen.getByText(d.dimension)).toBeTruthy();
      expect(screen.getByText(d.why)).toBeTruthy();
    }
  });

  it('gives each grade its reason without lab words', () => {
    for (const d of loadModelEvidence().grades!.dimensions) {
      expect(d.why, d.dimension).not.toMatch(/\bCI\b|CI90|\bECE\b|\bnull\b|gen-\d|holdout|paired|must-beat|incumbent|cohort|walk-forward|\bdev\b|slope|artifact/i);
    }
  });

  it('shows dead data domains as unbuilt, never a faked bar, and keeps the honesty note', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    const zeros = ev.weights!.current.filter((w) => w === 0).length;
    expect(zeros).toBeGreaterThan(0);
    // The legend states the zero-weight meaning in plain language.
    expect(screen.getAllByText(/pipeline unbuilt/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(ev.weights!.note!)).toBeTruthy();
  });

  it('renders the leakage decomposition in order, ending on the confirmed number', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    expect(ev.leakage.length).toBeGreaterThanOrEqual(2);
    // The full step labels live in the SVG <title>s; assert their order via the block text content.
    const block = screen.getByText('How the number was earned').parentElement!;
    const text = block.textContent ?? '';
    let last = -1;
    for (const step of ev.leakage) {
      const idx = text.indexOf(step.label);
      expect(idx).toBeGreaterThan(last);
      last = idx;
    }
  });

  it('shows the leakage chart whole in a small laptop\'s card, no label cut off or touching the next', () => {
    render(<ModelVerdict />);
    const chart = screen.getByRole('img', { name: /^Leakage decomposition/ });
    const wide = Number(chart.getAttribute('viewBox')!.split(' ')[2]);
    expect(wide).toBeLessThanOrEqual(688);
    // The first line under each bar, middle first: a letter is about 7.2 wide at this size.
    const labels = [...chart.querySelectorAll('g > rect')].map((bar) => {
      const words = [...bar.parentElement!.querySelectorAll('text[font-size="12"]')][0]!;
      const half = (words.textContent!.length * 7.2) / 2;
      return { from: Number(words.getAttribute('x')) - half, to: Number(words.getAttribute('x')) + half };
    });
    expect(labels).toHaveLength(loadModelEvidence().leakage!.length);
    labels.forEach(({ to }, i) => expect(to).toBeLessThan(labels[i + 1]?.from ?? wide));
  });

  it('hides the promotion justification behind a disclosure and reveals the recorded reason', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    expect(screen.queryByText(ev.promotion!.reason!)).toBeNull();
    fireEvent.click(screen.getByText('Promotion justification'));
    expect(screen.getByText(ev.promotion!.reason!)).toBeTruthy();
  });

  it('says calibration fails when its error is over the record\'s line, and gives the letter when it is not', () => {
    const line = record.north_star.guardrails.find((rule) => rule.id === 'ece')!;
    expect(CALIBRATION_LINE).toBe(line.threshold);
    const ev = loadModelEvidence();
    const letter = ev.grades!.dimensions.find((d) => d.dimension === 'Calibration')!.grade;
    const show = (ece: number) => {
      cleanup();
      const { container } = render(<ModelVerdict evidence={{ ...ev, verdict: ev.verdict.map((v) => (v.model === 'champion' ? { ...v, ece } : v)) }} />);
      const card = screen.getByText('Calibration').closest('.terminal-panel')!;
      return { card: card.textContent!, page: container.textContent! };
    };
    const over = show(0.084);
    expect(over.card).toMatch(/^CalibrationFails0\.084 is over the record's line of 0\.05\./);
    expect(over.card).toContain(`The report card gave it ${letter}`);
    expect(over.page).toContain("Over the record's line of 0.05, so calibration fails.");
    const within = show(0.05);
    expect(within.card.startsWith(`Calibration${letter}`)).toBe(true);
    expect(within.page).not.toContain('calibration fails');
    // The figure on the page today is the one the record marks as failing.
    expect(ev.verdict.find((v) => v.model === 'champion' && v.split === 'holdout')!.ece! > CALIBRATION_LINE).toBe(true);
  });

  it('dates the promotion note and names the newer test the figures at the top are from', () => {
    render(<ModelVerdict />);
    fireEvent.click(screen.getByText('Promotion justification'));
    expect(screen.getByText('Written when this model was trained, on 31 July 2026.')).toBeTruthy();
    expect(screen.getByText('The figures at the top are from a newer test, on 3 Aug 2026: 1.69×, ECE 0.084.')).toBeTruthy();
  });

  it('says which stocks each base rate is of', () => {
    const { container } = render(<ModelVerdict />);
    expect(container.textContent).toContain('22.7% doublers vs 13.4% random, in the test period from 1 Jan 2024');
    expect(container.textContent).toContain('10.2%base rate · all rows');
  });

  it('footers the corpus provenance and evidence docs as plain code text', () => {
    const ev = loadModelEvidence();
    render(<ModelVerdict />);
    const sha12 = ev.generatedFromCorpus!.sha256!.slice(0, 12);
    expect(screen.getByText(new RegExp(`corpus ${sha12}`))).toBeTruthy();
    for (const doc of ev.evidenceDocs) {
      const el = screen.getByText(doc);
      expect(el.tagName.toLowerCase()).toBe('code');
      expect(el.closest('a')).toBeNull();
    }
  });

  it('does not crash on a minimal artifact and omits the blocks it has no data for', () => {
    const minimal = normaliseModelEvidence({
      verdict: [
        {
          model: 'real_v1',
          label: 'real-v1 (trained on real outcomes)',
          split: 'holdout',
          status: 'promoted',
          lift: 1.5,
          ci90: [1.2, 1.8],
        },
      ],
    });
    render(<ModelVerdict evidence={minimal} />);
    expect(screen.getByText(/Does this model genuinely predict success/i)).toBeTruthy();
    expect(screen.queryByText(/report card/i)).toBeNull();
    expect(screen.queryByText(/What real data taught the model/i)).toBeNull();
  });

  it('renders an honest empty state when the artifact is entirely absent', () => {
    render(<ModelVerdict evidence={normaliseModelEvidence(null)} />);
    expect(screen.getByText(/No evidence artifact is available yet/i)).toBeTruthy();
  });
});
