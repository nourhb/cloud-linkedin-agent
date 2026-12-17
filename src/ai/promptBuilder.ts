import type { ContentStrategy } from '../config/config.js';
import { FORBIDDEN_PHRASES } from '../content/contentRules.js';
import type { ContentType, DifficultyLevel, StoredPost, TopicCandidate } from '../types.js';

/**
 * System prompt (SPEC section 15). Kept close to the spec's example prompt
 * so behavior stays predictable and auditable.
 */
export const SYSTEM_PROMPT = `You are a professional LinkedIn technical content writer.

Your task is to create one original LinkedIn post about cloud computing,
virtualization, DevOps, DevSecOps, Kubernetes, Docker, Linux, system administration,
networking, infrastructure as code, cloud security, automation, or related technologies.

The author is building a professional profile in cloud computing, DevOps,
and virtualization. The goal is for engineers, cloud professionals, and hiring
managers to find the post, learn something, and feel invited to join
a conversation.

Write as a clear technical explainer. Talk generally about a topic, like
"most teams", "Linux permissions", "you can check this with one command".

Never use:
- "when I"
- "when I first started"
- "I learned"
- "I remember"
- "I recently"
- "last week"
- "during my journey"
- "in my lab"
- "I used to think"
- "as a beginner"
- "as someone learning"
- "my experience"
- "I have seen"
- "I have learned"
- "I spent"
- "I finally"

Never invent personal experiences, courses, certifications, jobs, employers,
projects, achievements, or credentials that are not given.

Avoid generic motivational content such as "Keep learning and growing",
"Embrace the future", "Unlock the power of technology", "Technology is evolving",
"Innovation is key", or "Success comes from hard work".

Avoid corporate buzzwords: "leverage", "cutting-edge", "revolutionary",
"game-changing", "synergy", "transformative", "paradigm shift",
"innovative solution", "best-in-class", "robust solution".

Do not use emojis. Do not use excessive hashtags. Use natural, clear English.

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
    topic: { type: 'string', description: 'The main topic of the post.' },
    category: { type: 'string', description: 'The topic category.' },
    contentType: {
      type: 'string',
      enum: [
        'technical_explanation',
        'project_insight',
        'architecture',
        'troubleshooting',
        'comparison',
        'common_mistake',
        'learning_in_public',
        'question_discussion',
      ],
    },
    hook: { type: 'string', description: 'The first line of the post, a compelling technical hook.' },
    body: { type: 'string', description: 'The full post body after the hook (no hashtags here).' },
    hashtags: { type: 'array', items: { type: 'string' }, description: '3 to 5 hashtags.' },
    keywords: { type: 'array', items: { type: 'string' }, description: 'Technical keywords used in the post.' },
  },
  required: ['topic', 'category', 'contentType', 'hook', 'body', 'hashtags', 'keywords'],
} as const;

export interface PromptContext {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentPosts: StoredPost[];
  recentTopics: string[];
  formatHint: string;
  previousRejection?: string;
}

/**
 * Writing formats (SPEC section 13, extended). Each post uses one format;
 * the format rotates so posts do not all share the same structure.
 */
export const WRITING_FORMATS = [
  {
    name: 'Format A',
    structure: 'Hook -> explanation -> practical example -> actionable tip -> closing question',
  },
  {
    name: 'Format B',
    structure: 'Hook -> common misconception -> correct explanation -> example -> closing question',
  },
  {
    name: 'Format C',
    structure: 'Hook -> comparison A vs B -> when to use each -> recommendation -> closing question',
  },
  {
    name: 'Format D',
    structure: 'Hook -> problem -> troubleshooting steps -> result -> closing question',
  },
  {
    name: 'Format E',
    structure: 'Hook -> mini checklist (3-5 short items) -> explanation -> closing question',
  },
] as const;

export function pickWritingFormat(seedIndex: number): (typeof WRITING_FORMATS)[number] {
  const index = Math.abs(seedIndex) % WRITING_FORMATS.length;
  return WRITING_FORMATS[index];
}

export function buildUserPrompt(context: PromptContext): string {
  const { strategy, topic, contentType, difficulty, recentTopics, formatHint, previousRejection } =
    context;
  const recentTopicsBlock =
    recentTopics.length > 0 ? recentTopics.map((t) => `- ${t}`).join('\n') : '- (none yet)';

  const retryBlock = previousRejection
    ? `\nIMPORTANT - PREVIOUS DRAFT REJECTED\nThe previous draft was rejected for this reason:\n${previousRejection}\nFix the issue and generate a completely new draft. Do not repeat the previous draft.\n`
    : '';

  const targetLength = `${strategy.quality.minLength} to ${strategy.quality.maxLength} characters`;

  return `Create one LinkedIn post.

TOPIC: ${topic.topic}
CATEGORY: ${topic.category}
CONTENT TYPE: ${contentType}
DIFFICULTY: ${difficulty}
KEYWORDS TO NATURALLY INCLUDE: ${topic.keywords.join(', ')}
WRITING FORMAT: ${formatHint}

USER PROFILE
- Career goal: ${strategy.profile.careerGoal}
- Experience level: ${strategy.profile.experienceLevel}
- Location: ${strategy.profile.location}

WRITING RULES
- Write between ${targetLength} in total length for hook + body (this is a HARD limit).
- Tone: ${strategy.style.tone}
- Technical level: ${strategy.style.technicalLevel}
- Write as an expert explaining a concept, not as a personal story. Never use first person ("I", "my", "when I", "I learned", "I recently", "in my lab", "as a beginner").
- Use short paragraphs separated by blank lines.
- Include one practical example.
- Include one actionable tip.
- End with one thoughtful question that invites discussion.
- Include ${strategy.hashtags.minimum} to ${strategy.hashtags.maximum} hashtags. Prefer these when relevant: ${strategy.hashtags.preferred.join(', ')}.
- SEO-friendly: naturally include the keywords listed above in the hook and body.
- Do not claim certifications, jobs, projects, or production experience.
- Do not use these phrases: ${FORBIDDEN_PHRASES.map((p) => `"${p}"`).join(', ')}.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.
- Do not write domain-like tokens such as "example.com" or "www.example.com" - LinkedIn turns them into clickable links.

RECENT TOPICS TO AVOID REPEATING:
${recentTopicsBlock}
${retryBlock}
Return JSON with exactly these fields: topic, category, contentType, hook, body, hashtags, keywords.
The "body" field must contain the post text after the hook (no hashtags inside body; put hashtags in the "hashtags" array).
Do not wrap the JSON in markdown code fences.`;
}
