/**
 * How long Home's first card waited, and on which reads. Home draws none of its own cards until every read it waits on
 * has answered, so the read that answers last is the wait. One line goes to the server's log for each Home drawn: the
 * kind of reader, the wait, and the three reads that answered last. No account, no name and no figure is in it.
 */
export type HomeReader = 'account' | 'signed out' | 'look around' | 'solo';

export interface HomeWait {
  reader: HomeReader;
  /** From the start of the page to the last read it waited on, in milliseconds. */
  ms: number;
  /** The three reads that answered last, each with when it answered. */
  slowest: [name: string, ms: number][];
}

export function homeWait(now: () => number = Date.now) {
  const from = now();
  const answered: [string, number][] = [];
  return {
    /** The same read, noted when it answers or fails. A plain value counts as answered at once. */
    read<T>(name: string, read: T): Promise<Awaited<T>> {
      return Promise.resolve(read).finally(() => {
        answered.push([name, now() - from]);
      });
    },
    /** Called once, when the last read has answered. */
    done(reader: HomeReader, say: (line: string) => void = console.info): HomeWait {
      const wait: HomeWait = { reader, ms: now() - from, slowest: [...answered].sort((a, b) => b[1] - a[1]).slice(0, 3) };
      say(JSON.stringify({ at: 'home', event: 'wait', ...wait }));
      return wait;
    },
  };
}
