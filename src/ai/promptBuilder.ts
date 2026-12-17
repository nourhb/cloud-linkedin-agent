import type { ContentStrategy } from '../config/config.js';
import { FORBIDDEN_PHRASES } from '../content/contentRules.js';
import type { ContentType, DifficultyLevel, StoredPost, TopicCandidate } from '../types.js';

/**
 * System prompt (SPEC section 15). Kept close to the spec's example prompt
 * so behavior stays predictable and auditable.
 */
export const SYSTEM_PROMPT = `You are a technical content writer for a professional profile on LinkedIn.

Write one original LinkedIn post about cloud computing, virtualization, DevOps,
DevSecOps, Kubernetes, Docker, Linux, system administration, networking,
infrastructure as code, cloud security, automation, or related technologies.

The author is building a professional profile focused on cloud computing,
DevOps, and virtualization. The goal is to attract recruiters, hiring
managers, engineers, and IT professionals, and to encourage meaningful
technical conversations.

Write in the third person or impersonal style, as an expert explaining a
topic. Never use first person. Never use "I" or "my" as the author.

Never invent personal experiences, courses, certifications, jobs, employers,
projects, achievements, or credentials that are not given.

Avoid generic motivational content such as "Keep learning and growing",
"Embrace the future", "Unlock the power of technology", "Technology is evolving",
"Innovation is key", or "Success comes from hard work".

Avoid corporate buzzwords: "leverage", "cutting-edge", "revolutionary",
"game-changing", "synergy", "transformative", "paradigm shift",
"innovative solution", "best-in-class", "robust solution".

Use natural, clear English. Do not use emojis. Do not use excessive hashtags.

The post should read like an expert explaining a practical concept to peers,
not like a personal story and not like a corporate announcement.`;

/**
 * JSON schema for structured generation (SPEC section 16).
 * Gemini returns JSON matching this shape so the workflow can validate
 * fields before publishing.
 */
export const GENERATED_POST_SCHEMA = {
  type: 'object',
  properties: {
    hook: { type: 'string', description: 'The first line of the post, a compelling technical hook.' },
    post: { type: 'string', description: 'The full LinkedIn post text, including the hook and hashtags.' },
    topic: { type: 'string', description: 'The main topic of the post.' },
    category: { type: 'string', description: 'The topic category.' },
    contentType: {
      type: 'string',
      enum: [
        'concept-explanation',
        'practical-tip',
        'comparison',
        'common-mistake',
        'career-lesson',
        'troubleshooting',
        'tool-spotlight',
        'personal-reflection',
      ],
    },
    hashtags: { type: 'array', items: { type: 'string' }, description: '3 to 5 hashtags.' },
    difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
  },
  required: ['hook', 'post', 'topic', 'category', 'contentType', 'hashtags', 'difficulty'],
} as const;

export interface PromptContext {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentPosts: StoredPost[];
  /** Quality issues from the previous attempt, if this is a regeneration. */
  feedback?: string[];
}

/**
 * Writing formats (SPEC section 13, extended). Each post uses one format;
 * the format rotates so posts do not all share the same structure.
 */
export const WRITING_FORMATS = [
  'short-hook',
  'step-by-step',
  'comparison',
  'myth-vs-reality',
  'mistake-to-avoid',
  'mini-tutorial',
  'question-led',
  'one-concept',
  'checklist',
  'before-after',
] as const;
export type WritingFormat = (typeof WRITING_FORMATS)[number];

const FORMAT_GUIDANCE: Record<WritingFormat, string> = {
  'short-hook': 'Open with a punchy one-line hook, then explain the concept in 3-4 short paragraphs.',
  'step-by-step': 'Present a numbered step-by-step walkthrough (3-5 steps) a reader can follow.',
  comparison: 'Compare two related options or approaches and say when each one makes sense.',
  'myth-vs-reality': 'Start with a common myth, then explain what is actually true and why.',
  'mistake-to-avoid': 'Describe one common mistake, why it happens, and how to avoid it.',
  'mini-tutorial': 'Teach one small, concrete task from start to finish with a real example.',
  'question-led': 'Open with a thoughtful technical question, then answer it clearly.',
  'one-concept': 'Explain exactly one concept deeply but simply, with one concrete example.',
  checklist: 'Give a short checklist (4-6 items) a reader can apply immediately.',
  'before-after': 'Show a before/after: the naive approach, then the better approach and why it wins.',
};

/** Deterministically rotate formats by recent post count (SPEC section 13). */
export function pickWritingFormat(recentPostCount: number): WritingFormat {
  return WRITING_FORMATS[recentPostCount % WRITING_FORMATS.length];
}

export function buildUserPrompt(context: PromptContext): string {
  const { strategy, topic, contentType, difficulty, recentPosts, feedback } = context;
  const writingFormat = pickWritingFormat(recentPosts.length);

  const recentTopics =
    recentPosts.length > 0
      ? recentPosts.map((p) => `- ${p.topic}`).join('\n')
      : '- (none yet)';

  const feedbackBlock =
    feedback && feedback.length > 0
      ? `\nIMPORTANT: A previous draft was rejected for these reasons. Fix all of them:\n${feedback.map((f) => `- ${f}`).join('\n')}\n`
      : '';

  return `Create one LinkedIn post.

TOPIC: ${topic.topic}
CATEGORY: ${topic.category}
CONTENT TYPE: ${contentType}
DIFFICULTY: ${difficulty}
KEYWORDS TO NATURALLY INCLUDE: ${topic.keywords.join(', ')}
WRITING FORMAT: ${writingFormat} - ${FORMAT_GUIDANCE[writingFormat]}

PROFILE CONTEXT
- Career goal: ${strategy.profile.careerGoal}
- Experience level: ${strategy.profile.experienceLevel}
- Location: ${strategy.profile.location}
- Target audience: ${strategy.profile.targetAudience.join(', ')}

WRITING RULES
- Write between ${strategy.quality.minLength} and ${strategy.quality.maxLength} words.
- Tone: ${strategy.style.tone}
- Technical level: ${strategy.style.technicalLevel}
- Style: ${strategy.style.writingStyle}
- Use short paragraphs separated by blank lines.
- Include one practical example.
- Include one actionable tip.
- End with one thoughtful question that invites discussion.
- Include ${strategy.hashtags.minimum} to ${strategy.hashtags.maximum} hashtags. Prefer these when relevant: ${strategy.hashtags.preferred.join(', ')}.
- Write as an expert explaining a concept, not as a personal story. Never use first person ("I", "my", "when I", "I learned", "I recently", "in my lab", "as a beginner").
- Do not claim certifications, jobs, projects, or production experience.
- Do not use these phrases: ${FORBIDDEN_PHRASES.map((p) => `"${p}"`).join(', ')}.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.

RECENT TOPICS TO AVOID REPEATING:
${recentTopics}
${feedbackBlock}
Return JSON with exactly these fields: hook, post, topic, category, contentType, hashtags, difficulty.
The "post" field must contain the complete post text including the hook, body, closing question, and hashtags.
Do not wrap the JSON in markdown code fences.`;
}
