/** One deadline covers both the response and its body. The promise must also
 * settle when a stalled transport ignores cancellation. Callers share the read. */
export async function requestPortfolioJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      controller.abort();
    }, 10_000);
  });
  try {
    const read = fetch(url, { ...init, signal: controller.signal }).then(async response =>
      response.ok && !controller.signal.aborted ? (await response.json()) as T : null,
    );
    return await Promise.race([read, deadline]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
