/** "How is my portfolio doing?" from a reader who keeps their holdings on the device: code answers, not a model. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSoloDeviceGrounding } from '@/lib/ai/chat-context';
import { ASK_SCAN } from '@/lib/ai/eval/ask-cases';
import { guardProse } from '@/lib/ai/guardrails/prose';
import { asksAboutOwnBook, ownBookReply, SHARE_SWITCH } from '@/lib/ai/own-book-question';

describe('a question only the reader\'s own holdings can answer', () => {
  it.each(['How is my portfolio doing?', "How's my portfolio doing today?", 'how are my holdings going', 'How am I doing?', 'Show my portfolio', 'show me my holdings', 'What are my holdings?', "What's in my portfolio?", 'What is my biggest position?', 'what stocks do I own?', 'What do I hold', 'Am I up or down?', 'am I making money', 'How much have I made?', 'How much is my portfolio worth?', 'How much cash do I have?', 'Can you see my portfolio?', 'do you know what I own?', 'Why is my portfolio down today?', 'Which of my holdings is weakest?', 'What is my total return?', 'Tell me about my portfolio', 'what’s my portfolio value?', 'Show my portfolio risk', 'Hey, how is my book doing?', 'How did my stocks do today?'])('is seen: %s', (question) => expect(asksAboutOwnBook(question)).toBe(true));

  it.each(['How do I add my holdings?', 'How is NVDA doing?', 'Does NVDA fit my portfolio?', 'How is my NVDA holding doing?', 'How do I share my portfolio with a friend?', 'What does the score mean?', 'Should I sell my holdings?', 'Add AMD to my portfolio', 'How are my alerts going?', 'What is on my watchlist?', 'Where do I see my portfolio?', 'What is a portfolio?', 'How is the market doing?', 'How do I turn on Include my book?', 'What would happen to my portfolio if rates rise?', 'I bought 10 shares of AMD at $90', 'Log my trade', 'How is my portfolio score worked out?'])('is not seen in: %s', (question) => expect(asksAboutOwnBook(question)).toBe(false));
});

describe('what the reader is told', () => {
  const { text } = ownBookReply();

  it('is that Ask cannot see their holdings, and which switch shares them', () => {
    expect(text).toContain("I can't see your holdings in this chat");
    expect(text).toContain(`Switch on "${SHARE_SWITCH}" under the message box`);
    expect(text).not.toMatch(/\d/);
    expect(guardProse(text, [text]).ok).toBe(true);
  });

  // The switch has one name. Whoever renames it on the screen is stopped here until this answer and the model's line follow.
  it('names the switch as the screen does, and as a model is told', () => {
    expect(readFileSync('src/components/chat/ChatWidget.tsx', 'utf8')).toContain(`name="${SHARE_SWITCH}"`);
    expect(buildSoloDeviceGrounding({ withheld: true, holdings: [], watchlist: [] }, ASK_SCAN)).toContain(`"${SHARE_SWITCH}" under the message box`);
  });
});
