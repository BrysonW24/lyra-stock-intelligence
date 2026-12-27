import { aiSystemRules, buildAiSystemCard, type AiSystemCard, type AiSystemRules } from '@/lib/ai/system-card';

/**
 * The card for one page: its rules, which are read from the code and always there, and the whole card with the checks
 * run just now. A check that throws leaves `card` null, so the page says the checks could not run and shows no result.
 */
export function readCard(): { rules: AiSystemRules; card: AiSystemCard | null } {
  const rules = aiSystemRules();
  try {
    return { rules, card: buildAiSystemCard() };
  } catch (error) {
    console.error('The AI system card could not run its checks', error);
    return { rules, card: null };
  }
}
