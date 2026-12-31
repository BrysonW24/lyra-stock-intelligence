/** A read of insiders' trades older than this says little about the last 90 days. */
const INSIDERS_FRESH_DAYS = 14;

/** Whether a read is recent enough to speak for the last 90 days. One whose day cannot be read is not. */
export const insidersFresh = (readAt: string, now: Date) => (now.getTime() - Date.parse(readAt)) / 86_400_000 <= INSIDERS_FRESH_DAYS;
