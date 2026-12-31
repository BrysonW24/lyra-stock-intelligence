import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '../e2e/support';
import { readControls } from './in-page';
import { claim, stopWrites, walkPage, wrongWithAddress, type Walk } from './walker';

/**
 * Proves, on every run, that the walk still catches each kind of fault. A made-up page holds one of each, beside a
 * sound one of the same sort, and the walk must name exactly the broken ones. Without this a walk that had stopped
 * seeing anything would be green every night.
 */
const HOME = '/walk-check';
const page = (body: string, script = '') => `<!doctype html><title>Made up</title><main>${body}</main><script>${script}</script>`;
const back = `<a href="${HOME}">Back to the start</a>`;

// As the app draws its own "Skip to content": clipped away until it has the keyboard. The padding matters. It gives the link
// a box and no room for its words, and then Safari's innerText says it has none.
const skips = `<style>.skip{box-sizing:border-box;position:absolute;width:1px;height:1px;padding:12px 16px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
  .skip.shows:focus{position:fixed;left:12px;top:12px;width:auto;height:auto;overflow:visible;clip:auto;background:#fff}</style>
  <a class="skip shows" href="#content">Skip to the content</a>
  <a class="skip" href="#unseen">Skip to it with a link that never shows</a>
  <a class="skip shows" href="#still">Skip to where the keyboard cannot go</a>
  <p id="content" tabindex="-1">Content</p><p id="unseen" tabindex="-1">Unseen</p><p id="still">Still</p>`;

// As a tape moves. A belt stops under a finger or a mouse, as Lyra's do. `touched` and `letGo` are what the belt itself does then.
const belt = (inside: string, more = '', touched = '', letGo = '') => `<div class="belt" ${more} onpointerdown="if (event.pointerType === 'touch') { this.dataset.held = 'yes'; ${touched} } else if (this.dataset.held) { delete this.dataset.held; ${letGo} }"
  onpointerup="if (this.dataset.held) { delete this.dataset.held; ${letGo} }">${inside}</div>`;
const slides = (name: string, to: string) => `<a class="slides" href="${HOME}/${to}">${name}</a>`;
const moves = `<style>@keyframes slide{to{transform:translateX(90px)}} .slides{display:inline-block;animation:slide 2s linear infinite}
  [data-held] .slides,[data-waits] .slides{animation-play-state:paused} @media (hover:hover){.belt:hover .slides{animation-play-state:paused}}</style>
  ${belt(slides('A moving link that stops for the reader', 'passing'))}
  ${belt('<button class="slides">A dead button that moves</button>')}
  ${belt('<button class="slides">A dead button on a belt that saves</button>', '', "localStorage.touched = Date.now(); localStorage.held = 'yes'; fetch('/api/walk-touch', { method: 'POST' });", 'delete localStorage.held;')}
  <div>${slides('A moving link that never stops', 'running')}</div>
  ${belt(`${slides('A moving link under a cover', 'under')}<div style="position:absolute;inset:0"></div>`, 'style="position:relative"')}
  ${belt(`<span style="display:inline-block;width:600px">The rest of the row</span>${slides('A moving link that never comes into view', 'unseen')}`, 'style="overflow:hidden;width:200px;white-space:nowrap"')}`;
// Far down the page, and still until it is on the screen, as Lyra's tapes are.
const low = `<div style="height:3000px"></div>${belt(slides('A moving link below the first screen', 'low'), 'id="low" data-waits')}`;
const lowWaits = `const low = document.querySelector('#low'); new IntersectionObserver((seen) => low.toggleAttribute('data-waits', !seen.at(-1).isIntersecting)).observe(low)`;

const PAGES: Record<string, string> = {
  [HOME]: page(
    `${skips}<h1>Start</h1>${moves}
     <button onclick="document.querySelector('#out').textContent='Pressed'">Works</button><p id="out"></p>
     <button>Dead button</button>
     <button>Sample button</button>
     <a href="/visual-library">The sample parts</a>
     <div style="position:relative;width:200px;height:40px"><button>Covered button</button><div style="position:absolute;inset:0"></div></div>
     <button onclick="fetch('/api/walk-down').then(() => { document.querySelector('#out').textContent='Read' })">Reads from what is down</button>
     <select aria-label="Dead list"><option>One</option><option>Two</option></select>
     <select aria-label="Working list" onchange="window.chosen=this.value"><option>One</option><option>Two</option></select>
     <input type="checkbox" aria-label="Dead tick"><input type="checkbox" aria-label="Working tick" onchange="window.ticked=this.checked">
     <a href="${HOME}/app" onclick="event.preventDefault(); history.pushState(null, '', this.href); document.title='App'; document.querySelector('h1').textContent='App'">A page that forgets the way back</a>
     <button onclick="throw new Error('made-up fault')">Breaks</button>
     <button onclick="fetch('/api/walk-check', { method: 'POST' })">Keeps it</button>
     <button onclick="document.title='gone'">Delete everything</button>
     <button onclick="document.querySelector('#good').hidden=false">Open a good sheet</button>
     <button onclick="document.querySelector('#bad').hidden=false">Open a stuck sheet</button>
     <button onclick="document.querySelector('#full').hidden=false">Open a sheet over the whole screen</button>
     <button onclick="document.querySelector('#edge').hidden=false">Open a sheet with an edge</button>
     <button onclick="document.querySelector('#deadEdge').hidden=false">Open a sheet with a dead edge</button>
     <button onclick="fetch('${HOME}/slow', { headers: { RSC: '1' } }).then(() => { document.querySelector('#out').textContent='Arrived' })">Waits for its page</button>
     <a href="${HOME}/sound">A sound page</a>
     <a href="${HOME}/missing">A page that is not there</a>
     <a href="${HOME}/alone">A page with no way on</a>
     <a href="${HOME}/reads?name=NVDA">A value that is used</a>
     <a href="${HOME}/deaf?name=NVDA">A value that is ignored</a>
     <a href="${HOME}/sound#nowhere">A place that is not on the page</a>
     <a href="https://example.com/">Somewhere else</a>
     <div role="dialog" aria-label="Good sheet" id="good" hidden><p>Hello</p><button onclick="this.parentElement.hidden=true">Close</button><button>Done</button></div>
     <div role="dialog" aria-label="Stuck sheet" id="bad" hidden><p>Hello</p><button>Close</button></div>
     <div role="dialog" aria-label="Edge" id="edge" hidden style="position:fixed;inset:0">
       <button tabindex="-1" aria-label="Close at the edge" style="position:absolute;inset:0;width:100%;height:100%" onclick="this.parentElement.hidden=true"></button>
       <div style="position:absolute;inset:0 4%;background:#fff"><button onclick="document.querySelector('#edge').hidden=true">Close</button></div></div>
     <div role="dialog" aria-label="Dead edge" id="deadEdge" hidden style="position:fixed;inset:0">
       <button tabindex="-1" aria-label="Close at the edge" style="position:absolute;inset:0;width:100%;height:100%"></button>
       <div style="position:absolute;inset:0 4%;background:#fff"><button onclick="document.querySelector('#deadEdge').hidden=true">Close</button></div></div>
     <div role="dialog" aria-label="Whole screen" id="full" hidden style="position:fixed;inset:0">
       <button aria-label="Close from outside" style="position:absolute;inset:0;width:100%;height:100%" onclick="this.parentElement.hidden=true"></button>
       <div style="position:absolute;inset:0;background:#fff"><p>Hello</p><button onclick="document.querySelector('#full').hidden=true">Close</button>
         <div style="position:relative;width:200px;height:40px"><button>Dismiss</button><div style="position:absolute;inset:0"></div></div></div></div>${low}`, lowWaits,
  ),
  '/visual-library': page(`<h1>Sample parts</h1>${back}`),
  [`${HOME}/app`]: page(`<h1>App</h1>${back}`),
  [`${HOME}/sound`]: page(`<h1>Sound</h1>${back}`),
  ...Object.fromEntries(['passing', 'running', 'under', 'unseen', 'low'].map((name) => [`${HOME}/${name}`, page(`<h1>From ${name}</h1>${back}`)])),
  [`${HOME}/alone`]: page('<h1>Alone</h1>'),
  [`${HOME}/reads`]: page(`<h1>Reads</h1><p id="who"></p>${back}`, `document.querySelector('#who').textContent = new URLSearchParams(location.search).get('name') ?? 'Everyone'`),
  [`${HOME}/deaf`]: page(`<h1>Deaf</h1>${back}`),
};

test('the walk names every kind of fault on a made-up page, and nothing that is sound', async ({ page: tab, problems, browser, baseURL }, info) => {
  const serve = (target: typeof tab) =>
    target.context().route((url) => url.pathname.startsWith(HOME) || ['/visual-library', '/api/walk-down'].includes(url.pathname), async (route) => {
      if (route.request().url().endsWith('/slow')) {
        await new Promise((later) => setTimeout(later, 3_000)); // Longer than a press is watched for.
        return route.fulfill({ contentType: 'text/html', body: page('<h1>Arrived</h1>') });
      }
      if (route.request().url().endsWith('/api/walk-down')) return route.fulfill({ status: 503, json: {} });
      const body = PAGES[new URL(route.request().url()).pathname];
      return route.fulfill({ status: body ? 200 : 404, contentType: 'text/html', body: body ?? page('<h1>That page does not exist</h1>') });
    });
  await serve(tab);
  const writes: string[] = [];
  await stopWrites(tab, writes);
  const walk: Walk = {
    as: 'made up', width: info.project.name, origin: baseURL!, routes: [], problems, writes, browser, finger: info.project.use.hasTouch,
    freshPage: async () => {
      const context = await browser.newContext({ baseURL });
      const fresh = await context.newPage();
      fresh.on('close', () => void context.close());
      await serve(fresh);
      return fresh;
    },
    sample: (_page, control) => control.name === 'Sample button',
    // The made-up pages live in the browser, so the server cannot be asked for them.
    ask: async (url) => (PAGES[url.pathname] ? null : 'is not found'),
  };
  const report = await walkPage(tab, HOME, walk);
  const found = report.faults.map((one) => `${one.what}: ${one.path.slice(1).join(' > ')}`).sort();
  expect(found).toEqual([
    'cannot be pressed: Covered button',
    'cannot be pressed: A moving link that never stops',
    'cannot be pressed: A moving link under a cover',
    'cannot be pressed: A moving link that never comes into view',
    'cannot be pressed: Skip to it with a link that never shows',
    'does nothing: Skip to where the keyboard cannot go',
    'does nothing: Dead button',
    'does nothing: A dead button that moves',
    'does nothing: A dead button on a belt that saves',
    'does nothing: Dead list',
    'does nothing: Dead tick',
    'does nothing: Open a good sheet > Done',
    'does nothing: Open a sheet with a dead edge > Close at the edge',
    'cannot be pressed: Open a sheet over the whole screen > Dismiss',
    'error: Reads from what is down',
    'no way back: A page that forgets the way back',
    'error: Breaks',
    'leads to sample parts: The sample parts',
    'no way back: A page with no way on',
    'no way out: Open a stuck sheet',
    'not found: A page that is not there',
    'value ignored: A place that is not on the page',
    'value ignored: A value that is ignored',
  ].sort());
  // It says what was in the way, so a red can be placed without running the walk again.
  expect(report.faults.find((one) => one.path.at(-1) === 'Covered button')?.waiting).toContain('intercepts pointer events');
  expect(report.followed).toContain(`${HOME}#content`);
  expect(report.pressed).toContain('button "Close at the edge" in "Edge"');
  expect(report.pressed).toContain('button "Close" in "Edge"');
  expect(report.samples).toEqual(['Sample button']);
  const phone = info.project.use.hasTouch === true;
  expect(writes.filter((one) => one !== 'POST /api/walk-touch')).toEqual(['POST /api/walk-check']);
  expect(writes.includes('POST /api/walk-touch'), 'a finger lands on a moving belt, and a mouse only goes over it').toBe(phone);
  // On a phone nothing but the finger stops a belt, so both were pressed that way. A mouse can be over one already.
  if (phone) expect(report.moving).toEqual(expect.arrayContaining(['passing', 'low'].map((to) => expect.stringContaining(`(${HOME}/${to})`))));
  expect(report.skipped).toEqual(expect.arrayContaining([
    { control: 'button "Delete everything"', why: 'deletes or removes' },
    { control: 'link "Somewhere else" (https://example.com/)', why: 'leaves Lyra' },
  ]));
  expect(claim('made up', info.project.name, 'link', `${HOME}/sound`), 'a link is followed once in a run').toBe(false);
});

test('a made-up page the walk has no time for is a fault, not a page with nothing wrong', async ({ page: tab, problems, browser, baseURL }, info) => {
  await tab.context().route((url) => url.pathname.startsWith(HOME), (route) => route.fulfill({ contentType: 'text/html', body: PAGES[`${HOME}/sound`] }));
  const walk: Walk = { as: 'made up', width: info.project.name, origin: baseURL!, routes: [], problems, writes: [], browser, freshPage: async () => tab, minutes: 0 };
  expect((await walkPage(tab, `${HOME}/sound`, walk)).faults).toEqual([{ what: 'not finished', path: [`${HOME}/sound`], detail: `nothing on ${HOME}/sound was reached in 0 minutes` }]);
});

test('a made-up page that sends the reader to the front door is a fault, not a page with nothing on it', async ({ page: tab, problems, browser, baseURL }, info) => {
  await tab.context().route((url) => url.pathname.startsWith(HOME) || url.pathname === '/welcome', (route) =>
    route.fulfill({ contentType: 'text/html', body: page(`<h1>Welcome</h1>${back}`, `if (location.pathname !== '/welcome') location.replace('/welcome')`) }));
  const walk: Walk = { as: 'signed in', width: info.project.name, origin: baseURL!, routes: [], problems, writes: [], browser, freshPage: async () => tab };
  const report = await walkPage(tab, HOME, walk);
  expect(report.faults).toEqual([{ what: 'sent away', path: [HOME], detail: `${HOME} sends the signed in reader to /welcome` }]);
});

test('a made-up server closing a quiet connection is not a fault, and a page that drops its reader is', async ({ page: tab }) => {
  // Resets /asked on a connection that has already carried a request, as a server does when it closes a quiet one just as
  // the next request arrives. Resets /drops every time.
  const used = new WeakSet<object>();
  const server = createServer((request, answer) => {
    const again = used.has(request.socket);
    used.add(request.socket);
    if (request.url === '/drops' || (request.url === '/asked' && again)) return void request.socket.resetAndDestroy();
    answer.setHeader('content-type', 'text/html');
    answer.end(page('<h1>Here</h1>'));
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // Shows the made-up server resets as said. Without this the two passes below could mean nothing.
    await tab.request.get(`${origin}/first`);
    await expect(tab.request.get(`${origin}/asked`)).rejects.toThrow('ECONNRESET');

    await stopWrites(tab, []);
    await tab.goto(`${origin}/`);
    // A page fetched ahead of time goes through the walk as well, and must leave no connection behind it.
    expect(await tab.evaluate(() => fetch('/ahead', { headers: { 'next-router-prefetch': '1' } }).then((answer) => answer.status))).toBe(200);
    expect(await wrongWithAddress(tab, new URL(`${origin}/asked`))).toBeNull();
    expect(await wrongWithAddress(tab, new URL(`${origin}/asked`))).toBeNull();
    expect(await wrongWithAddress(tab, new URL(`${origin}/drops`))).toContain('ECONNRESET');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('a made-up scrolling detail column can repaint without losing the press or hiding faults', async ({ page: tab, problems, browser, baseURL }, info) => {
  const path = `${HOME}/beside`;
  const body = page(
    `<div style="height:180px"></div><div data-beside="true" style="display:grid;grid-template-columns:1fr 1fr;align-items:start">
      <div style="height:1800px">A long list</div>
      <aside aria-label="Opened" style="position:sticky;top:76px;max-height:240px;overflow-y:auto">
        <button onclick="this.disabled=true">Back</button><div style="height:440px"></div>
        <button role="radio" aria-checked="false" onpointerenter="redraw(this)" onclick="this.setAttribute('aria-checked','true');sessionStorage.holdings=this.dataset.drawn">Top holdings</button>
        <div style="height:440px"></div>
        <button onpointerenter="redraw(this)" onclick="sessionStorage.evidence=this.dataset.drawn">Evidence</button>
        <button>Dead detail</button>
        <div style="position:relative"><button>Covered detail</button><div style="position:absolute;inset:0"></div></div>
      </aside>
    </div>`,
    `function redraw(old) {
      const fresh = old.cloneNode(true);
      fresh.removeAttribute('data-walk');
      fresh.removeAttribute('onpointerenter');
      fresh.dataset.drawn = 'again';
      old.replaceWith(fresh);
    }`,
  );
  await tab.context().route((url) => url.pathname === path, (route) => route.fulfill({ contentType: 'text/html', body }));
  const walk: Walk = { as: 'made up', width: info.project.name, origin: baseURL!, routes: [], problems, writes: [], browser, freshPage: async () => tab };
  await stopWrites(tab, walk.writes);
  const report = await walkPage(tab, path, walk);
  expect(await tab.evaluate(() => [sessionStorage.holdings, sessionStorage.evidence])).toEqual(['again', 'again']);
  expect(report.faults.map((one) => [one.what, one.path.at(-1)])).toEqual([
    ['does nothing', 'Dead detail'],
    ['cannot be pressed', 'Covered detail'],
  ]);
});

test('the phone reads the final Portfolio button even if the list first appears after an empty read', async ({ page: tab }) => {
  await tab.setViewportSize({ width: 375, height: 812 });
  await tab.route('**/portfolio', (route) => route.fulfill({ contentType: 'text/html', body: page('') }));
  await tab.goto('/portfolio');
  expect((await tab.evaluate(readControls, true))?.controls).toEqual([]);
  await tab.evaluate(() => {
    document.body.innerHTML = '<div data-holdings-list><ul data-view="list"><li><button aria-expanded="false">ABC details</button></li></ul></div>';
  });
  expect(await tab.evaluate(readControls, true)).toBeNull();
  expect(await tab.locator('[data-walk]').count()).toBe(0);
  expect((await tab.evaluate(readControls, false))?.controls).toMatchObject([{ detailSurface: 'list row' }]);
  // The server row already contains check-in and sale buttons in its collapsed details.
  // Both have a holding ID. Neither opens the holding itself on a phone.
  await tab.evaluate(() => {
    document.querySelector('li')!.innerHTML = `
      <button aria-expanded="false" aria-controls="wide">ABC details</button>
      <div id="wide" hidden><button data-open-holding="check.1">Check in</button>
        <button data-open-holding="sale.1">What if you sold some ABC</button></div>`;
  });
  expect(await tab.evaluate(readControls, true)).toBeNull();
  expect(await tab.locator('[data-walk]').count()).toBe(0);
  await tab.evaluate(() => { document.getElementById('wide')!.hidden = false; });
  expect(await tab.evaluate(readControls, true)).toBeNull();
  expect((await tab.evaluate(readControls, false))?.controls.map((control) => control.name))
    .toEqual(['ABC details', 'Check in', 'What if you sold some ABC']);
  await tab.evaluate(() => {
    document.querySelector('li')!.innerHTML = '<button data-open-holding="lot.1">ABC details</button>';
  });
  const ready = await tab.evaluate(readControls, true);
  expect(ready?.controls).toMatchObject([{ name: 'ABC details', detailSurface: 'holding opener', holding: JSON.stringify([tab.url(), 'lot.1']) }]);
});

test('made-up holding rows can repaint but a changed holding and a covered opener still fail', async ({ page: tab, problems, browser, baseURL }, info) => {
  const path = HOME + '/holdings';
  const body = page(
    `<header style="position:sticky;top:0;z-index:2;height:60px;background:white">Search</header>
      <div style="height:500px"></div>
      <button id="back" onclick="sessionStorage.backPressed='yes';this.disabled=true">Back</button>
      <div data-holdings-list><ul data-view="list">
      <li><button data-open-holding="a" onpointerenter="swap(this, 'a')" onclick="sessionStorage.opened=this.dataset.openHolding;this.disabled=true">Right details</button></li>
      <!-- Give the second redraw its own row kind. Right and Other are already the two sampled plain rows. -->
      <li><button class="redraw-twice" data-open-holding="lot.2" onpointerenter="twice(this)" onclick="sessionStorage.late=this.dataset.openHolding;this.disabled=true">Late details</button></li>
      <li><button data-open-holding="b" onpointerenter="swap(this, 'c')" onclick="sessionStorage.wrong='yes'">Other details</button></li>
      <li style="position:relative"><button class="covered" data-open-holding="d">Covered details</button><div style="position:absolute;inset:0"></div></li>
    </ul></div><div style="height:1600px"></div>`,
    `document.getElementById("back").scrollIntoView();
    function twice(old) {
      if (!old.hasAttribute('data-walk')) return;
      const parent = old.parentElement;
      swap(old, 'lot.2');
      // Redraw once more as soon as the walk marks the replacement. A numeric locator now goes stale.
      const observer = new MutationObserver(() => {
        observer.disconnect();
        swap(parent.firstElementChild, 'lot.2');
      });
      observer.observe(parent.firstElementChild, { attributeFilter: ['data-walk'] });
    }
    function swap(old, key) {
      if (!old.hasAttribute('data-walk')) return;
      const fresh = old.cloneNode(true);
      fresh.removeAttribute('data-walk');
      fresh.removeAttribute('onpointerenter');
      fresh.dataset.openHolding = key;
      old.replaceWith(fresh);
    }`,
  );
  await tab.context().route((url) => url.pathname === path, (route) => route.fulfill({ contentType: 'text/html', body }));
  const walk: Walk = { as: 'made up', width: info.project.name, origin: baseURL!, routes: [], problems, writes: [], browser, freshPage: async () => tab };
  await stopWrites(tab, walk.writes);
  const report = await walkPage(tab, path, walk);
  expect(await tab.evaluate(() => sessionStorage.getItem('backPressed'))).toBe('yes');
  expect(report.alike).toEqual({});
  expect(report.pressed).toEqual(expect.arrayContaining([
    'button "Right details"', 'button "Late details"', 'button "Other details"', 'button "Covered details"',
  ]));
  expect(await tab.evaluate(() => sessionStorage.getItem('late'))).toBe('lot.2');
  expect(await tab.evaluate(() => [sessionStorage.getItem('opened'), sessionStorage.getItem('wrong')])).toEqual(['a', null]);
  expect(report.faults.map((one) => [one.what, one.path.at(-1)])).toEqual([
    ['cannot be pressed', 'Other details'],
    ['cannot be pressed', 'Covered details'],
  ]);
});
