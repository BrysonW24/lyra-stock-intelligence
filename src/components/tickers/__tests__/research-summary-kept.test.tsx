// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ResearchSummary } from '@/components/tickers/ResearchSummary';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe('a written research summary is kept for the visit', () => {
  it('drops both the claim and citation when the same row switches to an uncached symbol', () => {
    window.sessionStorage.setItem('lyra.researchSummary.v1.FORM', JSON.stringify({
      summary: 'FormFactor described its probe cards.', citations: ['FormFactor supplier award'],
    }));
    const row = render(<ResearchSummary symbol="FORM" />);
    expect(screen.getByText('Sources: FormFactor supplier award')).toBeTruthy();

    row.rerender(<ResearchSummary symbol="BRKR" />);
    expect(screen.getByRole('region', { name: 'Research summary for BRKR' }).textContent).not.toContain('FormFactor');
    expect(screen.getByRole('button', { name: 'Summarise the evidence' })).toBeTruthy();
    expect(window.sessionStorage.getItem('lyra.researchSummary.v1.BRKR')).toBeNull();

    row.rerender(<ResearchSummary symbol="FORM" />);
    expect(screen.getByText('Sources: FormFactor supplier award')).toBeTruthy();
  });

  it('shows it again when the row is shut and opened, with no button to ask again', async () => {
    window.sessionStorage.setItem(
      'lyra.researchSummary.v1.NVDA',
      JSON.stringify({ summary: 'Demand held up.', keyPoints: ['Data centre sales rose'], citations: ['EDGAR 10-Q'], confidence: 'medium' }),
    );
    render(<ResearchSummary symbol="NVDA" />);
    expect(await screen.findByText('Demand held up.')).toBeTruthy();
    expect(screen.queryByText('Summarise the evidence')).toBeNull();
  });

  it('keeps one name apart from another', async () => {
    window.sessionStorage.setItem('lyra.researchSummary.v1.NVDA', JSON.stringify({ summary: 'Demand held up.', keyPoints: [], citations: [], confidence: '' }));
    render(<ResearchSummary symbol="AMD" />);
    expect(screen.getByText('Summarise the evidence')).toBeTruthy();
    expect(screen.queryByText('Demand held up.')).toBeNull();
  });
});
