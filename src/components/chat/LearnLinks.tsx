import { GraduationCap } from 'lucide-react';
import { NextSteps } from '@/components/ScreenKitCards';
import { learnLinksFor } from '@/lib/ai/learn-links';
import { lessonAt } from '@/lib/learn-nudges';

/**
 * Under an answer: the lesson or topic in Learn that the question touches. At most two, and nothing when none fits.
 * `offered` is a lesson the next steps under this answer already open, so it is not offered twice, nor its topic.
 */
export function LearnLinks({ question, offered }: { question: string | null | undefined; offered?: string }) {
  const links = learnLinksFor(question).filter(({ href }) => !offered || (href !== offered && lessonAt(href)?.href !== offered));
  if (links.length === 0) return null;
  return <NextSteps label="Learn" steps={links.map((link) => ({ kind: 'go' as const, label: `Learn: ${link.title}`, href: link.href, icon: GraduationCap }))} />;
}
