/**
 * What every kit link hands next/link. A ticker page waits for the tap: loading it ahead sends the
 * ticker in a web address before anyone chooses it, and the name may be one the reader holds or watches
 * (ticker-link-prefetch.test.ts). Compare opened with a name in its address waits for the same reason. Any other page keeps next/link's own default, and `prefetch` says otherwise.
 */
export const loadsAhead = (href: string, prefetch?: boolean) => prefetch ?? (href.startsWith('/tickers/') || href.startsWith('/comparison?name=') ? false : undefined);
