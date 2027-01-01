// @vitest-environment jsdom
/** The support address goes onto a second line after its @, and is still one address to read, copy and search for. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import TermsPage from '@/app/terms/page';
import { CopyAddress } from '../CopyAddress';
import { SUPPORT_EMAIL } from '../rows';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);

const places = (box: Element) => [...box.querySelectorAll('wbr')].map((gap) => [gap.previousSibling?.textContent, gap.nextSibling?.textContent]);

it('may break only after the @, under the button that copies it', () => {
  render(<CopyAddress />);
  const address = screen.getByText(SUPPORT_EMAIL, { selector: 'p' });
  expect(address.textContent).toBe(SUPPORT_EMAIL);
  expect(places(address)).toEqual([['support@', 'vivacityai.com.au']]);
});

it('does the same in the Terms, in the link that opens your mail', () => {
  const { container } = render(<TermsPage />);
  const link = container.querySelector(`a[href="mailto:${SUPPORT_EMAIL}"]`)!;
  expect(link.textContent).toBe(SUPPORT_EMAIL);
  expect(places(link)).toEqual([['support@', 'vivacityai.com.au']]);
});
