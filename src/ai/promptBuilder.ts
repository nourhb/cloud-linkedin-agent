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

export interface PromptContext {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentPosts: StoredPost[];
  recentTopics: string[];
  formatHint: string;
  /** Quality/validation failure reason from the previous generation attempt. */
  previousRejection?: string;
}

/**
 * Writing formats (SPEC section 13, extended). Each post uses one format;
 * the format rotates so posts do not all share the same structure.
 */
export const WRITING_FORMATS: ReadonlyArray<{ name: string; structure: string }> = [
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
];

export function pickWritingFormat(seedIndex: number): { name: string; structure: string } {
  return WRITING_FORMATS[seedIndex % WRITING_FORMATS.length] ?? WRITING_FORMATS[0];
}

const MAX_RECENT_POSTS_IN_PROMPT = 20;

export function buildUserPrompt(context: PromptContext): string {
  const { strategy, topic, contentType, difficulty, recentPosts, recentTopics, formatHint, previousRejection } =
    context;
  const recentSummaries =
    recentPosts.length > 0
      ? recentPosts
          .slice(0, MAX_RECENT_POSTS_IN_PROMPT)
          .map((post) => `- [${post.category}] ${post.topic}: ${post.hook}`)
          .join('\n')
      : '- (none yet)';
  const recentTopicsBlock =
    recentTopics.length > 0 ? recentTopics.map((t) => `- ${t}`).join('\n') : '- (none yet)';

  const targetLength = Math.round((strategy.quality.minLength + strategy.quality.maxLength) / 2);

  const retryBlock = previousRejection
    ? `\nIMPORTANT: A previous draft was rejected for this reason:\n${previousRejection}\nFix this issue and write a completely new draft.\n`
    : '';

  return `Create one LinkedIn post.

USER PROFILE
- Career goal: ${strategy.profile.careerGoal}
- Experience level: ${strategy.profile.experienceLevel}
- Location: ${strategy.profile.location}

CONTENT STRATEGY
- Language: ${strategy.content.language}
- Main topics: ${strategy.content.mainTopics.join(', ')}
- Secondary topics: ${strategy.content.secondaryTopics.join(', ')}

RECENT POSTS (avoid repeating these ideas):
${recentSummaries}

RECENT TOPICS TO AVOID:
${recentTopicsBlock}

FORBIDDEN PHRASES (never use these):
${FORBIDDEN_PHRASES.map((phrase) => `- ${phrase}`).join('\n')}

CURRENT TOPIC
- Topic: ${topic.topic}
- Category: ${topic.category}
- Keywords to naturally include: ${topic.keywords.join(', ')}

CONTENT TYPE: ${contentType}
DIFFICULTY: ${difficulty}
WRITING FORMAT: ${formatHint}

WRITING RULES
- Write about ${targetLength} characters total (hook + body combined). Hard maximum ${strategy.quality.maxLength} characters.
- Tone: ${strategy.style.tone}
- Technical level: ${strategy.style.technicalLevel}
- Avoid corporate language: ${strategy.style.avoidCorporateLanguage}
- Avoid generic motivation: ${strategy.style.avoidGenericMotivation}
- Avoid clickbait: ${strategy.style.avoidClickbait}
- Use short paragraphs separated by blank lines.
- Include one practical example and one actionable tip.
- End with one thoughtful question that invites discussion.
- Include ${strategy.hashtags.minimum} to ${strategy.hashtags.maximum} hashtags. Prefer these when relevant: ${strategy.hashtags.preferred.join(', ')}.
- Do not use these phrases: ${FORBIDDEN_PHRASES.map((p) => `"${p}"`).join(', ')}.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.
- Do not write domain-like tokens such as "example.com" or "www.example.com" - LinkedIn turns them into clickable links.
${retryBlock}
Return JSON with exactly these fields: topic, category, contentType, hook, body, hashtags, keywords.
The "body" field must contain the post text after the hook (no hashtags inside body; put hashtags in the "hashtags" array).
Do not wrap the JSON in markdown code fences.`;
}

/**
 * JSON schema for structured generation (SPEC section 16).
 * Gemini returns JSON matching this shape so the workflow can validate
 * fields before publishing.
 */
export const GENERATED_POST_SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string' },
    category: { type: 'string' },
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
        'concept_breakdown',
        'interview_concept',
        'mini_case_study',
      ],
    },
    hook: { type: 'string' },
    body: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
  },
  required: ['topic', 'category', 'contentType', 'hook', 'body', 'hashtags', 'keywords'],
} as const;
