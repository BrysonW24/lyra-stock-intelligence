import type { Page } from '@playwright/test';

/** What a screen reader says by name. A thing hidden from it, or marked as decoration, is not looked for. */
const NAMED = ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'tab', 'dialog', 'img'] as const;

/**
 * What a screen reader could not make sense of on this page: a control or a picture with no name (the browser's own
 * rules decide the name), a name or a note that points at nothing, and a page with no main part or no heading.
 * It does not judge whether a name is a good one, nor the colours. Those need a person.
 */
export async function screenReaderFaults(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const role of NAMED) {
    found.push(...(await page.getByRole(role, { name: /^$/ }).evaluateAll((all, kind) => all.map((one) => `${kind} with no name: ${one.outerHTML.slice(0, 160)}`), role)));
  }
  found.push(...(await page.evaluate(() => {
    const lost: string[] = [];
    for (const attribute of ['aria-labelledby', 'aria-describedby']) {
      for (const one of document.querySelectorAll(`[${attribute}]`)) {
        for (const id of one.getAttribute(attribute)!.split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) lost.push(`${attribute} points at nothing: ${one.outerHTML.slice(0, 160)}`);
      }
    }
    if (!document.documentElement.lang) lost.push('the page does not say its language');
    return lost;
  })));
  if ((await page.getByRole('main').count()) !== 1) found.push(`${await page.getByRole('main').count()} main parts, not one`);
  if ((await page.getByRole('heading', { level: 1 }).count()) === 0) found.push('no main heading');
  return found;
}
