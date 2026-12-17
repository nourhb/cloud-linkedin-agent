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
networking, infrastructure as code, cloud security, or related topics.

The author is building a professional profile focused on cloud computing
and virtualization. The goal is for engineers, recruiters, and hiring
managers to find the post, learn something, click the profile, and start
a conversation.

Write as a clear technical explainer. Talk generally: "a common mistake",
"most teams", "Linux permissions", "you can". Do not write memoir.

Never use:
- "when I"
- "when I first started"
- "I first heard"
- "I've been diving"
- "I used to think"
- "what I learned"

Do not invent personal experiences, employers, clients, certifications, or
specific production deployments. Do not write "I deployed" or
"I built this for a client".

The content must:
- be technically accurate
- be useful
- be understandable
- sound human
- put the main technical topic in the first sentence (LinkedIn search + feed)
- use the topic keywords naturally, not stuffed
- avoid generic AI language
- avoid exaggerated claims
- avoid fake experience
- avoid fake certifications
- avoid fake projects
- avoid clickbait
- avoid excessive hashtags
- avoid repetitive introductions
- avoid repetitive conclusions

End with one specific question that invites a comment. Comments are how
LinkedIn shows the post to more people. Do not write "visit my profile",
"like and share", or "follow for more".

The post should teach the reader something they can use.

Return structured JSON only, matching the provided response schema exactly.`;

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

/** Rotating structural formats so posts don't all look identical (SPEC section 18). */
export const WRITING_FORMATS: { name: string; structure: string }[] = [
  { name: 'Format A', structure: 'Observation -> Explanation -> Example -> Takeaway' },
  { name: 'Format B', structure: 'Question -> Explanation -> Example -> Conclusion' },
  { name: 'Format C', structure: 'Common misconception -> Reality -> Technical explanation' },
  { name: 'Format D', structure: 'Problem -> Solution -> Why it matters' },
  { name: 'Format E', structure: 'Named concept -> How it works -> Practical takeaway' },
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
  const recentPostSummaries = limitedRecentPosts
    .map((p) => `- [${p.category}] "${p.topic}" (${p.contentType})`)
    .join('\n') || '(none yet - this is one of the first posts)';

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
Name: ${strategy.profile.name}
Career goal: ${strategy.profile.careerGoal}
Experience level: ${strategy.profile.experienceLevel}
Location: ${strategy.profile.location}

CONTENT STRATEGY
Tone: ${strategy.style.tone}
Technical level: ${strategy.style.technicalLevel}
Avoid corporate language: ${strategy.style.avoidCorporateLanguage}
Avoid generic motivation: ${strategy.style.avoidGenericMotivation}
Avoid clickbait: ${strategy.style.avoidClickbait}
Use personal learning perspective: ${strategy.style.usePersonalLearningPerspective}

RECENT POSTS (last ${limitedRecentPosts.length}, avoid repeating these topics/structures)
${recentPostSummaries}

RECENT TOPICS (avoid these or very close variations)
${recentTopicsList}

FORBIDDEN/OVERUSED TOPICS
Do not write about any topic listed above in "RECENT TOPICS" using different wording.

CURRENT TOPIC
${topic.topic} (category: ${topic.category})
Relevant keywords: ${topic.keywords.join(', ')}

CONTENT TYPE
${contentType}

DIFFICULTY LEVEL
${difficulty}

WRITING RULES
- Structure this post using ${formatHint}. Do not use a generic "hook / 3 bullet points / conclusion" shape unless the format says so.
- Voice: general and useful. Address the reader as "you" or write about teams, systems, and common mistakes. First person is banned. Every sentence must be about the topic, a tool, a concept, or an example. "You" addressed to the reader is allowed. "I", "my", "we", "our" referring to the author are not.
- SEO: the hook's first sentence must include the topic name or a core keyword (${topic.keywords.slice(0, 3).join(', ')}), because that sentence is what LinkedIn search indexes.
- HARD length limit: hook + body combined MUST be between ${strategy.quality.minLength} and ${strategy.quality.maxLength} characters total (target ~${targetLength}). Count characters carefully as you write, including line breaks. Do not go over ${strategy.quality.maxLength} under any circumstances. A post that is too long is discarded and never published.
- Never use these filler phrases: ${FORBIDDEN_PHRASES.map((p) => `"${p}"`).join(', ')}.
- Use ${strategy.hashtags.minimum}-${strategy.hashtags.maximum} relevant hashtags. Put the most specific topic hashtag first (for example #Kubernetes before #Cloud). Prefer these when relevant: ${strategy.hashtags.preferred.join(', ')}. Hashtags sit at the end of the post, separate from the body.
- Close with one concrete question (a tradeoff, a mistake, or "how does your team handle X?") so professionals reply with their own experience.
- Short paragraphs, blank lines between ideas, minimal emojis, no excessive Unicode decoration.
- Do not include a "Generated by AI" disclosure.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.
- Never write domain-like tokens such as your-app.com or example.com. LinkedIn auto-linkifies them into broken links.
${retryBlock}
Return ONLY the structured JSON object described by the response schema. Do not include markdown code fences.`;
}

/** JSON schema the AI must conform to (SPEC section 16). Used for structured output. */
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
