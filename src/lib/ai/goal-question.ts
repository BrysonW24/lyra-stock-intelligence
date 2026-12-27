/**
 * "Where do I set my goal?" has one answer, so Ask gives it in code, before any model: the page and its link.
 * A reader asked this on 27 Dec 2026 after looking on Home and on Account and finding no way in.
 * Only the way in is answered here. "How is my goal going?" is about their figures, and goes on to the model.
 */

/** Verbs about the goal itself. "Make" and "create" are kept apart: "make my goal" means reach it. */
const VERB = '(?:set|add|start|put|enter|change|edit|update|find)\\w*';
const A_GOAL = '(?:(?:a|my|the|your|our)\\s+)?(?:money\\s+|first\\s+|new\\s+)?goals?\\b';
const A_NEW_GOAL = 'a\\s+(?:money\\s+|first\\s+|new\\s+)?goal\\b';
const THE_GOAL = `(?:${VERB}\\s+(?:up\\s+|in\\s+)?${A_GOAL}|(?:make|create)\\s+(?:up\\s+)?${A_NEW_GOAL})`;
/** "How much", "how high", "how long" ask for a figure, never for the way in. */
const HOW = 'how(?!\\s+(?:much|many|high|low|far|long|big|large|small|soon|fast|quickly|often|well|likely|close)\\b)';
/** Who is asking, right before the verb: "how do I", "where can we", "where do I go to", "how to". A few words may stand first ("How in Lyra do I"). */
const ASKS = '(?:to|(?:[^.?!]{0,24}?\\s)?(?:do|can|could|should|would)\\s+(?:i|we|you)(?:\\s+(?:go|look)\\s+to)?)';
/** The question stops at the goal, or names only which part of it or where: "my goal amount", "a goal in Lyra". */
const ENDS = '(?:\\s+(?:amount|date|target|figure))?(?:\\s+(?:in|on|from|inside)\\s+(?:lyra|the\\s+app|this\\s+app|the\\s+site|here|home|my\\s+account|account|settings))?(?:,?\\s+(?:here|now|please|again))?\\s*(?:[.?!]|$)';
/**
 * "Where do I set my goal?", "How do I change my goal?": the asker, then the verb, then the goal, and there it stops.
 * "How would selling NVDA change my goal?" and "How do I change my goal to reach it by 2030?" are about the reader's
 * figures, so they go on to the model.
 */
const HOW_TO = new RegExp(`\\b(?:where|${HOW})\\s+${ASKS}\\s+${THE_GOAL}${ENDS}`, 'i');
const WHERE_IS_IT = new RegExp(`\\bwhere(?:\\s+is|\\s+are|'s|\\u2019s)\\s+(?:my|the|your)\\s+(?:money\\s+)?goals?\\b${ENDS}`, 'i');
const PLAIN_ASK = new RegExp(`^\\s*(?:can i |i want to |i'd like to |let me )?(?:(?:set|add)\\s+(?:up\\s+)?${A_GOAL}|(?:make|create)\\s+(?:up\\s+)?${A_NEW_GOAL})[\\s.!?]*$`, 'i');

/** Whether the message asks where, or how, a goal is set. */
export function asksWhereGoalIsSet(message: string): boolean {
  return PLAIN_ASK.test(message) || WHERE_IS_IT.test(message) || HOW_TO.test(message);
}

export interface GoalWayIn {
  text: string;
  link?: { href: string; label: string };
}

/** The answer for whoever asked: an account sets it, a visitor is told what keeps one, and Solo keeps none. */
export function goalWayIn(reader: { solo: boolean; guest: boolean }): GoalWayIn {
  if (reader.solo) return { text: 'Solo keeps no goal.\nA goal is kept on an account on the main Lyra site.' };
  if (reader.guest) {
    return { text: 'A goal is kept on an account.\nCreate a free account and it is saved there.\nThen set it from Home or from Account.', link: { href: '/auth/signup', label: 'Create a free account' } };
  }
  return {
    text: 'Your goal has its own page.\nGive it an amount or a growth rate, and a date if you want one.\nOnce it is saved, Home shows it under your portfolio.',
    link: { href: '/goal/set', label: 'Set a goal' },
  };
}
