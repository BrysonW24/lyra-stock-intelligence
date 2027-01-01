/**
 * How long Home's first card waited, and on which reads. Home draws none of its own cards until every read it waits on
 * has answered, so the read that answers last is the wait. One line goes to the server's log for each Home drawn: the
 * kind of reader, the wait, and every read with when it answered, last first. No account, no name and no figure is in it.
 *
 * Every read is in the line, not only the last few: some reads start only when another has answered (the reasons wait
 * for the lists), so the last to answer is not always the slow one, and its parent's time has to be there to tell.
 * A reader whose sign-in could not be read is counted as signed out.
 */
export type HomeReader = 'account' | 'signed out' | 'look around' | 'solo';

export interface HomeWait {
  reader: HomeReader;
  /** From the first read's start to the page being ready to draw its first card, in milliseconds. */
  ms: number;
  /** Every read, last to answer first, each with when it answered, counted from the same start. */
  reads: [name: string, ms: number][];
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
    /** Called once, when every read has answered and the page is ready to draw. */
    done(reader: HomeReader, say: (line: string) => void = console.info): HomeWait {
      const wait: HomeWait = { reader, ms: now() - from, reads: [...answered].sort((a, b) => b[1] - a[1]) };
      say(JSON.stringify({ at: 'home', event: 'wait', ...wait }));
      return wait;
    },
  };
}
