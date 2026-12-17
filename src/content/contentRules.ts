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
export const GENERIC_HASHTAG_BLACKLIST: string[] = [
  '#technology',
  '#success',
  '#business',
  '#motivation',
  '#future',
  '#innovation',
  '#hustle',
];

export const ALL_CONTENT_TYPES: ContentType[] = [
  'technical_explanation',
  'comparison',
  'common_mistake',
  'architecture',
  'troubleshooting',
  'learning_in_public',
  'project_insight',
  'concept_breakdown',
  'interview_concept',
  'question_discussion',
  'mini_case_study',
];

/**
 * Patterns suggesting fabricated professional experience. The author is
 * learning cloud/DevOps and must not claim client/production work.
 */
export const FABRICATED_EXPERIENCE_PATTERNS: RegExp[] = [
  /\bi (deployed|built|shipped|managed|led|architected)\b.{0,40}\b(clients?|enterprise|production|customers?)\b/i,
  /\bfor (a|my|our) (client|customer|employer)\b/i,
  /\bwe (deployed|migrated|shipped|implemented)\b.{0,40}\b(production|enterprise|client)\b/i,
  /\b(years of experience|seasoned|veteran)\b/i,
  /\bcertified\b.{0,20}\b(architect|engineer|administrator)\b/i,
];

/**
 * First-person memoir openers that make posts sound like diary entries.
 */
export const FIRST_PERSON_MEMOIR_PATTERNS: RegExp[] = [
  /\bwhen i\b/i,
  /\bi (learned|remember|discovered|realized|noticed)\b/i,
  /\bmy (journey|learning journey|experience|homelab|home lab)\b/i,
  /\b(i am|i'm) (learning|exploring)\b/i,
  /\b(last week|today i|recently i)\b/i,
];
