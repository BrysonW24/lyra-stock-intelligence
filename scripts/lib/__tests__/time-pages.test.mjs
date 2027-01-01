/** The nightly timing, against a small server that is as slow as each case says. */
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { judge, report, timeAll, timePage } from '../../time-pages.mjs';

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const asked = [];
let server;
let base;
beforeAll(async () => {
  server = createServer(async (request, response) => {
    asked.push({ path: request.url, cookie: request.headers.cookie });
    if (request.url === '/moved') return void response.writeHead(307, { location: '/auth/login' }).end();
    if (request.url === '/broken') return void response.writeHead(500).end('no');
    if (request.url === '/empty') return void response.writeHead(200).end();
    response.writeHead(200, { 'content-type': 'text/html' });
    if (request.url === '/whole') {
      response.write('<html>The page<nav aria-label="Primary"></nav><!--$?--><template id="B:0"></template><!--/$-->');
      await wait(200);
      return void response.end('<div hidden id="S:0">A slow part</div><script>$RC("B:0","S:0")</script></html>');
    }
    response.write('<html><!--$?--><template id="B:0"></template>Loading<!--/$-->');
    // The first loading screen gives way to the page's own one, as on a stock page. The page has not come yet.
    response.write('<div hidden id="S:0"><template id="B:1"></template>Loading the stock</div><script>$RC("B:0","S:0")</script>');
    if (request.url === '/error') return void response.end('This page hit a problem</html>');
    await wait(150);
    // The page in two pieces, its frame in the second. The line that puts it in place is cut in two, as a network may.
    response.write('<div hidden id="S:1">The page<template id="B:2"></template><template id="P:3"></template></div>');
    response.write('<div hidden id="S:3"><nav aria-label="Primary"></nav></div><script>$RS("S:3","P:3")</script><script>$RC("B');
    await wait(100);
    response.write(':1","S:1")</script>');
    await wait(250);
    return void response.end('<div hidden id="S:2">A slow part</div><script>$RC("B:2","S:2")</script></html>');
  });
  await new Promise((up) => { server.listen(0, '127.0.0.1', up); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((down) => { server.close(down); server.closeAllConnections(); }));

describe('one reading', () => {
  it('says when the page itself took the place of its last loading screen, and when the last part came', async () => {
    const reading = await timePage(`${base}/`);
    expect(reading.ok).toBe(true);
    expect(reading.first).toBeLessThan(reading.main);
    // Not when its text came, but when it was put in place.
    expect(reading.main).toBeGreaterThanOrEqual(240);
    // The slow part after it is not the page's own time.
    expect(reading.end - reading.main).toBeGreaterThanOrEqual(200);
  });

  it('takes a page that needed no loading screen as up when it came', async () => {
    const reading = await timePage(`${base}/whole`);
    expect(reading.end - reading.main).toBeGreaterThanOrEqual(150);
  });

  it('is asked for as a visitor in Look around', async () => {
    await timePage(`${base}/`);
    expect(asked.at(-1)).toEqual({ path: '/', cookie: 'lyra_demo=1' });
  });

  it('never takes a page that failed, moved or came empty for a fast one', async () => {
    expect(await timePage(`${base}/broken`)).toEqual({ ok: false, why: 'it answered 500' });
    expect(await timePage(`${base}/moved`)).toEqual({ ok: false, why: 'it answered 307' });
    expect(await timePage(`${base}/empty`)).toEqual({ ok: false, why: 'it answered with an empty page' });
    expect(await timePage(`${base}/error`)).toEqual({ ok: false, why: 'the page itself never came' });
    expect(await timePage('http://127.0.0.1:1/')).toEqual({ ok: false, why: 'it did not answer' });
  });
});

describe('the verdict', () => {
  const at = (main) => ({ ok: true, first: 100, main, end: main + 50 });
  const none = { ok: false, why: 'it answered 500' };
  it('is over only when both visits were, and exactly on the target is within it', () => {
    expect(judge([at(1_500), at(4_000)])).toBe('within');
    expect(judge([at(4_000), at(900)])).toBe('within');
    expect(judge([at(1_501), at(1_600)])).toBe('over');
  });
  it('does not pass a page that could not be timed', () => {
    expect(judge([none, none])).toBe('not timed');
    expect(judge([none, at(4_000)])).toBe('over');
  });
});

describe('a whole run', () => {
  it('asks for each page twice, a round at a time, and says each figure in its row', async () => {
    asked.length = 0;
    const { timed, distance } = await timeAll(base, { pages: [['Home', '/'], ['Broken', '/broken']], pauseMs: 0 });
    expect(asked.map(({ path }) => path).filter((path) => path !== '/api/health')).toEqual(['/', '/broken', '/', '/broken']);
    expect(distance).toBeGreaterThan(0);
    const text = report(timed, distance);
    expect(text).toMatch(/\| Home `\/` \| 0\.\d\d s \| 0\.\d\d s \| 0\.\d\d s, 0\.\d\d s \| \d+ KB \| yes \|/);
    expect(text).toContain('| Broken `/broken` | it answered 500 | it answered 500 | none, none | none | **not timed** |');
  });
});
