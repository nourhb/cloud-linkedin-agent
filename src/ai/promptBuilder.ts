import type { ContentStrategy } from '../config/config.js';
import { FORBIDDEN_PHRASES } from '../content/contentRules.js';
import type { ContentType, DifficultyLevel, StoredPost, TopicCandidate } from '../types.js';

/**
 * System prompt (SPEC section 15). Kept close to the specification's wording
 * so behavior stays predictable and auditable.
 */
export const SYSTEM_PROMPT = `You are a professional LinkedIn technical content writer.

Your task is to create one original LinkedIn post about cloud computing,
virtualization, DevOps, DevSecOps, Kubernetes, Docker, Linux,
networking, infrastructure as code, cloud security, or related technologies.

The author is building a professional profile in cloud computing, DevOps,
and virtualization. The goal is to share useful technical knowledge and to
be seen as a credible cloud professional.

Write as a clear technical explainer. Talk generally: "a common mistake",
"most teams", "Linux permissions", "you can". Do not write memoir.

Never use:
- "I built"
- "I deployed"
- "when I first started"
- "my journey"
- "in my lab"
- "today I learned"

Do not invent personal experiences, employers, certifications, projects,
deployments, or incidents. Write about how the technology works, not about
things the author supposedly did.

The content must:
- Be professional, practical, and technically accurate
- Be suitable for LinkedIn, not a blog
- Be concise but useful
- Avoid excessive emojis
- Avoid excessive hashtags
- Avoid generic AI-sounding language
- Avoid repetitive openings
- Avoid repeating topics from recent posts
- Explain technical concepts clearly
- Avoid vague claims
- Use concrete examples where useful
- Not make false claims
- Not claim certifications, employers, or experience the author does not have
- Not invent URLs or sources
- Focus on technical value

End with one relevant question that invites discussion from engineers,
cloud professionals, or hiring managers. Do not use "what do you think?"

The post should teach the reader something specific.

Return structured JSON only, matching the provided schema.`;

export interface PromptContext {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentPosts: StoredPost[];
  recentTopics: string[];
  formatHint: string;
  /** Previous draft rejection, so a retry can correct length/filler instead of repeating it. */
  previousRejection?: string;
}

/** Writing skeletons rotated across runs so posts don't share one shape. */
export const WRITING_FORMATS: { name: string; structure: string }[] = [
  { name: 'Format A', structure: 'Observation -> why it happens -> practical fix -> closing question' },
  { name: 'Format B', structure: 'Common mistake -> correction -> example -> closing question' },
  { name: 'Format C', structure: 'Comparison -> trade-offs -> recommendation -> closing question' },
  { name: 'Format D', structure: 'Checklist -> brief explanation of each item -> closing question' },
  { name: 'Format E', structure: 'Myth vs reality -> what actually happens -> closing question' },
];

export function pickWritingFormat(seedIndex: number): { name: string; structure: string } {
  const format = WRITING_FORMATS[seedIndex % WRITING_FORMATS.length];
  return format ?? WRITING_FORMATS[0]!;
}

const MAX_RECENT_POSTS_IN_PROMPT = 20;

export function buildUserPrompt(context: PromptContext): string {
  const { strategy, topic, contentType, difficulty, recentPosts, recentTopics, formatHint, previousRejection } =
    context;

  const limitedRecentPosts = recentPosts.slice(0, MAX_RECENT_POSTS_IN_PROMPT);
  const recentPostSummaries =
    limitedRecentPosts.map((p) => `- [${p.category}] "${p.topic}" (${p.contentType})`).join('\n') ||
    '(none yet - this is one of the first posts)';

  const recentTopicsList = recentTopics.slice(0, MAX_RECENT_POSTS_IN_PROMPT).join(', ') || '(none yet)';
  const targetLength = Math.round((strategy.quality.minLength + strategy.quality.maxLength) / 2);
  const retryBlock = previousRejection
    ? `
PREVIOUS DRAFT REJECTED
${previousRejection}
Rewrite from scratch. Fix those issues. Do not reuse the rejected wording.
`
    : '';

  return `USER PROFILE
- Name: ${strategy.profile.name}
- Career goal: ${strategy.profile.careerGoal}
- Experience level: ${strategy.profile.experienceLevel}
- Location: ${strategy.profile.location}

CONTENT STRATEGY
- Tone: ${strategy.style.tone}
- Technical level: ${strategy.style.technicalLevel}
- Avoid corporate jargon: ${strategy.style.avoidCorporateJargon ? 'yes' : 'no'}
- Avoid generic AI language: ${strategy.style.avoidGenericAiLanguage ? 'yes' : 'no'}
- Avoid clickbait: ${strategy.style.avoidClickbait ? 'yes' : 'no'}
- Use personal perspective: ${strategy.style.usePersonalPerspective ? 'yes' : 'no'}

RECENT POSTS TO AVOID REPEATING
${recentPostSummaries}

RECENT TOPICS
${recentTopicsList}

FORBIDDEN/OVERUSED TOPICS
Do not write about: ${recentTopicsList}

CURRENT TOPIC
${topic.topic} (category: ${topic.category})
Relevant keywords: ${topic.keywords.join(', ')}

CONTENT TYPE
${contentType}

DIFFICULTY LEVEL
${difficulty}

WRITING RULES
- Write in ${strategy.content.language}.
- Structure this post using ${formatHint}. Do not use a generic "hook / 3 bullet points / conclusion" shape unless the format says so.
- Aim for roughly ${targetLength} characters. Count characters as you write. Stay between ${strategy.quality.minLength} and ${strategy.quality.maxLength} characters total; the system rejects posts outside that range.
- Use between ${strategy.hashtags.minimum} and ${strategy.hashtags.maximum} hashtags, preferring: ${strategy.hashtags.preferred.join(', ')}.
- First person is banned. Every sentence must be about the topic, a tool, a concept, or an example. "You" addressed to the reader is allowed. "I", "my", "we", "our" referring to the author are not.
- Forbidden phrases (never use any of these): ${FORBIDDEN_PHRASES.join('; ')}.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.
- Do not include domain-like tokens such as "example.com" or placeholder text; the quality checks reject anything that looks like an invented URL or template residue.
- The post must not contain the word "LinkedIn" in its first line.
- Use real technical terms, commands, and settings where they add value.
- End with one relevant question, not "what do you think?"${retryBlock}

Return ONLY the structured JSON object matching the response schema. Do not wrap it in markdown.`;
}

/** JSON Schema for the model's structured output (SPEC section 15/41). */
export const GENERATED_POST_SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string' },
    category: { type: 'string' },
    contentType: {
      type: 'string',
      enum: [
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
      ],
    },
    hook: { type: 'string' },
    body: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
  },
  required: ['topic', 'category', 'contentType', 'hook', 'body', 'hashtags', 'keywords'],
} as const;
