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

Write as a clear technical explainer. Talk generally: "a common mistake",
"most teams", "Linux permissions", "you can". Do not write memoir.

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
- "today I"
- "I was"
- "I built"
- "I created"
- "I deployed"
- "I discovered"
- "I decided"
- "I struggled"
- "my journey"
- "learning journey"
- "I am learning"
- "I'm learning"
- "I am exploring"
- "I'm exploring"
- "as I learn"
- "my learning"
- "my homelab"
- "home lab"
- "I hope"
- "I think"
- "I feel"
- "I believe"
- "I found"
- "I realized"
- "I noticed"
- "I would"
- "I can"
- "I will"
- "I want"
- "I need"

Style:
- Professional, practical, and technically accurate.
- Suitable for LinkedIn, not a blog.
- Concise but useful.
- Avoid excessive emojis.
- Avoid excessive hashtags.
- Avoid generic AI-sounding language.
- Avoid repetitive openings.
- Avoid repeating topics from recent posts.
- Explain technical concepts clearly and avoid vague claims.
- Use concrete examples, commands, settings, or configuration where useful.
- Do not make false claims.
- Do not claim certifications, employers, or experience the author does not have.
- Do not invent URLs or sources.

Content rules:
- Focus on technical value.
- Explain one idea well instead of covering too much.
- Add practical advice.
- Include a hook in the first 1-2 lines.
- End with one relevant question or discussion prompt.
- Keep formatting readable with short paragraphs and bullets where useful.`;

export interface PromptContext {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentPosts?: StoredPost[];
  recentTopics?: string[];
  formatHint?: string;
  previousRejection?: string;
}

const WRITING_FORMATS: { name: string; structure: string }[] = [
  {
    name: 'Format A',
    structure:
      'Strong opening claim, then: the problem, why it happens, the fix in 2-3 practical steps, one example, and a short closing question.',
  },
  {
    name: 'Format B',
    structure:
      'Start with a scenario readers recognize. Explain what goes wrong, then the correct approach, one concrete example, and a takeaway.',
  },
  {
    name: 'Format C',
    structure:
      'Numbered breakdown: name the concept, then 3-4 numbered points (what it is, why it matters, a mistake to avoid, a practical check), then a short closing question.',
  },
  {
    name: 'Format D',
    structure:
      'Comparison format: state two options readers confuse, contrast them point by point, say when to use each, and end with a discussion question.',
  },
  {
    name: 'Format E',
    structure:
      'Myth-busting format: state a common wrong belief, explain why it is wrong, give the correct model with one example, and end with a takeaway.',
  },
];

/** Picks a writing format deterministically from the topic so posts vary in shape. */
function pickWritingFormat(topic: string): { name: string; structure: string } {
  let hash = 0;
  for (let i = 0; i < topic.length; i++) {
    hash = (hash * 31 + topic.charCodeAt(i)) >>> 0;
  }
  return WRITING_FORMATS[hash % WRITING_FORMATS.length] ?? WRITING_FORMATS[0]!;
}

/**
 * Hard cap on recent posts echoed into the prompt (SPEC section 36 / 41). Keeps
 * token usage bounded as history grows - a runaway history file must never make
 * the prompt (and cost) grow without limit.
 */
const MAX_RECENT_POSTS_IN_PROMPT = 20;

/**
 * Builds the user prompt with full context (SPEC section 15/36): profile,
 * strategy, selected topic, content type, difficulty, recent posts/topics to
 * avoid repetition, forbidden phrases, and output format.
 */
export function buildUserPrompt(context: PromptContext): string {
  const { strategy, topic, contentType, difficulty } = context;
  const recentPosts = (context.recentPosts ?? []).slice(-MAX_RECENT_POSTS_IN_PROMPT);
  const recentTopics = context.recentTopics ?? [];
  const format = pickWritingFormat(topic.topic);

  const recentPostsBlock =
    recentPosts.length > 0
      ? recentPosts.map((post) => `- "${post.topic}" (${post.category})`).join('\n')
      : '(none yet)';
  const recentTopicsBlock =
    recentTopics.length > 0 ? recentTopics.map((t) => `- ${t}`).join('\n') : '(none yet)';
  const retryBlock = context.previousRejection
    ? `

IMPORTANT - previous attempt was rejected for this reason: "${context.previousRejection}".
Write a clearly different post this time: different opening line, different structure,
different examples. Fix the specific problem named above.`
    : '';

  return `Create one LinkedIn post.

AUTHOR PROFILE
- Name: ${strategy.profile.name}
- Career goal: ${strategy.profile.careerGoal}
- Experience level: ${strategy.profile.experienceLevel}
- Target audience: ${strategy.profile.targetAudience.join(', ')}
- Location: ${strategy.profile.location}

CONTENT STRATEGY
- Language: ${strategy.content.language}
- Main topics: ${strategy.content.mainTopics.join(', ')}
- Secondary topics: ${strategy.content.secondaryTopics.join(', ')}
- Tone: ${strategy.style.tone}
- Technical level: ${strategy.style.technicalLevel}

SELECTED TOPIC
- Topic: ${topic.topic}
- Category: ${topic.category}
- Difficulty: ${difficulty}
- Content type: ${contentType}
- Suggested keywords: ${topic.keywords.join(', ')}

POST LENGTH
- Between ${strategy.quality.minLength} and ${strategy.quality.maxLength} characters in total (count every character, including line breaks).
- Aim for roughly the middle of that range: not a one-liner, not an essay. If in doubt, write a bit more, not less.

HASHTAGS
- Between ${strategy.hashtags.minimum} and ${strategy.hashtags.maximum} hashtags.
- Prefer relevant hashtags from: ${strategy.hashtags.preferred.join(', ')}.

WRITING FORMAT
Use ${format.name}: ${format.structure}

WRITING RULES
- Write in ${strategy.content.language}.
- First person is banned. Every sentence must be about the topic, a tool, a concept, or an example. "You" addressed to the reader is allowed. "I", "my", "we", "our" referring to the author are not.
- Allowed: general claims ("a common mistake is..."), imperatives ("check the logs"), second person ("you can verify this with kubectl describe"), third person about systems and teams in general.
- Banned: memoir, personal anecdotes, learning-journey framing, and any sentence that is about the author instead of the topic.
- Do not use phrases like "in today's fast-paced world", "game-changer", "unlock the power of", "delve", "dive deep", "it's important to note", or "in conclusion".
- Forbidden phrases (never use any of these): ${FORBIDDEN_PHRASES.join('; ')}.
- Do not invent URLs or sources.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.
- Do not include domain-like tokens such as "example.com" or placeholder text; the quality checks reject anything that looks like an invented URL or template residue.
- Use real technical terms, commands, and settings where they add value.
- If the topic invites it, include one short, realistic command or config snippet in plain text (no code fences).
- Avoid sounding like an AI wrote it: vary sentence length, be specific, skip filler.
- Hashtags go at the end of the post.
- The post must not contain the word "LinkedIn" in its first line.

RECENT POSTS (avoid repeating these angles)
${recentPostsBlock}

RECENT TOPICS (avoid these)
${recentTopicsBlock}${retryBlock}

OUTPUT FORMAT
Return only a JSON object with these fields:
- "hook": the first line of the post, written to stop the scroll (a sharp claim, a question, or a concrete scenario). 20-120 characters.
- "body": the full post text EXCLUDING the hook and hashtags, as ONE string with \n line breaks between paragraphs. This field carries the whole post: the problem, the explanation, practical steps, one concrete example, and the closing question.
- "hashtags": an array of hashtag strings, each starting with #.
- "keywords": 3-6 short keyword strings describing the post topic.
- "category": one of "cloud", "containers", "networking", "linux", "security", "automation", "virtualization", "devops", "general".
- "contentType": exactly "${contentType}".
- "difficulty": exactly "${difficulty}".
- "imagePrompt": a short visual prompt describing a clean, professional technical illustration for this post (no text in the image).
- "estimatedReadTime": estimated reading time in minutes (number, e.g. 1.5).

The "body" must be substantial: at least 3 paragraphs. Write the closing question as the last line of the body. Do not include the hook again inside the body. Do not put hashtags inside the body.`;
}

/**
 * JSON Schema for the model's structured output (SPEC section 15/41). Passed to
 * the Gemini API as responseSchema so the model returns exactly the fields the
 * validator expects, in the right types, instead of free-form text we have to
 * coerce. Keep in sync with validateGeneratedPost in postGenerator.ts.
 */
export const GENERATED_POST_SCHEMA = {
  type: 'object',
  properties: {
    hook: { type: 'string' },
    body: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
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
    difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
    imagePrompt: { type: 'string' },
    estimatedReadTime: { type: 'number' },
  },
  required: [
    'hook',
    'body',
    'hashtags',
    'keywords',
    'category',
    'contentType',
    'difficulty',
    'imagePrompt',
    'estimatedReadTime',
  ],
} as const;
