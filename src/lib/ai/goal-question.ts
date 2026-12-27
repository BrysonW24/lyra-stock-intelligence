/**
 * "Where do I set my goal?" has one answer, so Ask gives it in code, before any model: the page and its link.
 * A reader asked this on 27 Dec 2026 after looking on Home and on Account and finding no way in.
 * Only the way in is answered here. "How is my goal going?" is about their figures, and goes on to the model.
 */

const VERB = '(?:set|add|make|create|start|put|enter|change|edit|update|find)\\w*';
const A_GOAL = '(?:(?:a|my|the|your|our)\\s+)?(?:money\\s+|first\\s+|new\\s+)?goals?\\b';
/** "Where do I set my goal?", "How do I change my goal?": the verb is about the goal itself, with nothing between them. */
const HOW_TO = new RegExp(`\\b(?:where|how)\\b[^.?!]{0,40}\\b${VERB}\\s+(?:up\\s+|in\\s+)?${A_GOAL}`, 'i');
const WHERE_IS_IT = /\bwhere(?:\s+is|\s+are|'s|\u2019s)\s+(?:my|the|your)\s+(?:money\s+)?goals?\b/i;
const PLAIN_ASK = new RegExp(`^\\s*(?:can i |i want to |i'd like to |let me )?(?:set|add|make|create)\\s+(?:up\\s+)?${A_GOAL}\\s*[.!?]*\\s*$`, 'i');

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
