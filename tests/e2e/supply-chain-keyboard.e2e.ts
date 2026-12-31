import { asReturningVisitor, expect, test } from './support';

test.use({ viewport: { width: 375, height: 812 } });

/** A link of a chain opens from the keyboard, and Back returns to the same theme with that link still in view. */
test('a supply chain works from the keyboard, and Back keeps the place', async ({ page, problems }) => {
  await asReturningVisitor(page);
  await page.goto('/supply-chain?theme=power-grid');
  const links = page.getByRole('region', { name: 'Links in this chain' }).getByRole('link');
  const last = links.last();
  const href = await last.getAttribute('href');
  await last.focus();
  await expect(last).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.getByRole('heading', { name: 'What would break this' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/supply-chain\?theme=power-grid$/);
  await expect(last).toHaveAttribute('href', href!);
  await expect(last).toBeInViewport();
  expect(problems).toEqual([]);
});
