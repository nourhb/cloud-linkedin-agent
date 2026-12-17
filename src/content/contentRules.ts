import type { ContentType } from '../types.js';

/**
 * Configurable blacklist of generic "AI filler" phrases (SPEC section 17).
 * Kept as a plain exported array (not hidden in application logic) so the
 * user can extend it without touching the quality checker itself
 * (SPEC FR-16: "Allow the user to modify the content strategy without
 * modifying application logic").
 */
export const FORBIDDEN_PHRASES: string[] = [
  "in today's rapidly evolving world",
  "in today's fast-paced world",
  'technology is changing faster than ever',
  "let's dive into",
  'game changer',
  'game-changer',
  'unlock the power of',
  'unlock the potential of',
  'in the ever-evolving landscape',
  'in the world of tech',
  'buckle up',
  'without further ado',
  'the future of',
  'revolutionize',
  'revolutionizing',
  'supercharge',
  "it's no secret that",
  'in conclusion',
  'at the end of the day',
  'when i first started',
  'when i first heard',
  "i've been diving",
  'i used to think',
  '#opentowork',
  'open to work',
  'looking for work',
  'looking for opportunities',
  'dms open',
  'open to opportunities',
  'hire me',
];

/** Generic hashtags to avoid unless truly relevant (SPEC section 61). */
export const GENERIC_HASHTAGS: string[] = [
  '#tech',
  '#technology',
  '#innovation',
  '#success',
  '#motivation',
  '#leadership',
  '#growth',
  '#digitaltransformation',
  '#future',
  '#ai',
];

/**
 * Maps a content type to its preferred writing-format skeleton index (SPEC
 * section 18). Format names live in promptBuilder (Format A-E) so the
 * pairing can be tuned there without touching the pipeline.
 */
export function formatHintForContentType(contentType: ContentType): string {
  switch (contentType) {
    case 'technical_explanation':
      return 'Format A';
    case 'comparison':
      return 'Format C';
    case 'common_mistake':
      return 'Format B';
    case 'architecture':
      return 'Format A';
    case 'troubleshooting':
      return 'Format D';
    case 'learning_in_public':
      return 'Format E';
    case 'project_insight':
      return 'Format A';
    case 'concept_breakdown':
      return 'Format A';
    case 'interview_concept':
      return 'Format B';
    case 'question_discussion':
      return 'Format C';
    case 'mini_case_study':
      return 'Format D';
    default:
      return 'Format A';
  }
}
