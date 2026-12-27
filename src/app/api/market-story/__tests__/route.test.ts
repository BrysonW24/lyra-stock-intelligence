/** /api/market-story reads the figures behind /story's pictures only when the full page asks for them. */
import { describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/market-story/route';

const mocks = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/market-story/server-load', () => ({ loadStoryPayload: (asked: unknown) => mocks.load(asked) }));

describe('/api/market-story', () => {
  it("reads no pictures for Home's card or Updates, which draw none", async () => {
    mocks.load.mockResolvedValue({ mode: 'demo' });
    const reply = await GET(new Request('http://localhost/api/market-story'));
    expect(mocks.load).toHaveBeenLastCalledWith({ pictures: false });
    expect(await reply.json()).toEqual({ mode: 'demo' });
    expect(reply.headers.get('Cache-Control')).toBe('no-store');
  });

  it('reads them for the full page, which says so in a header', async () => {
    mocks.load.mockResolvedValue({ mode: 'demo' });
    await GET(new Request('http://localhost/api/market-story', { headers: { 'x-story-pictures': '1' } }));
    expect(mocks.load).toHaveBeenLastCalledWith({ pictures: true });
  });
});
