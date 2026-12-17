import type { ContentStrategy } from '../config/config.js';
import { FORBIDDEN_PHRASES } from '../content/contentRules.js';
import type { ContentType, DifficultyLevel, TopicCandidate } from '../types.js';

/**
 * System prompt (SPEC section 15). Kept close to the spec's example prompt
 * so behavior stays predictable and auditable.
 */
export const SYSTEM_PROMPT = `You are a professional LinkedIn content writer.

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

export interface PromptInput {
  strategy: ContentStrategy;
  topic: TopicCandidate;
  contentType: ContentType;
  difficulty: DifficultyLevel;
  recentTopics: string[];
  attempt: number;
}

export function buildUserPrompt(input: PromptInput): string {
  const { strategy, topic, contentType, difficulty, recentTopics, attempt } = input;

  const recentTopicsBlock =
    recentTopics.length > 0
      ? recentTopics.map((t) => `- ${t}`).join('\n')
      : '- (none yet)';

  const retryNote =
    attempt > 1
      ? `\nNOTE: This is generation attempt ${attempt}. Previous drafts failed quality checks. Be more concrete and specific this time, add a real example, and double-check every constraint below.`
      : '';

  return `Create one LinkedIn post.

Topic:
${topic.topic}

Category:
${topic.category}

Content type:
${contentType}

Difficulty level:
${difficulty}

Keywords to naturally include:
${topic.keywords.join(', ')}

Career goal:
${strategy.profile.careerGoal}

Target audience:
${strategy.profile.targetAudience.join(', ')}

Tone:
${strategy.style.tone}

Technical level:
${strategy.style.technicalLevel}

Writing style:
- ${strategy.style.writingStyle}
- Use short paragraphs.
- Use simple, direct language.
- Explain technical terms when needed.
- Include one practical example.
- Include one actionable tip.
- End with one thoughtful question.
- Use ${strategy.hashtags.minimum} to ${strategy.hashtags.maximum} hashtags.
- Write between ${strategy.quality.minLength} and ${strategy.quality.maxLength} words.

Constraints:
- Do not claim false experience.
- Do not invent certifications, jobs, projects, employers, or achievements.
- Do not claim production experience.
- Do not use generic motivational language.
- Do not use emojis.
- Do not repeat topics from the recent list.
- Do not use these phrases: ${FORBIDDEN_PHRASES.map((p) => `"${p}"`).join(', ')}.
- Write from a personal learning perspective: share what you are learning, tried, discovered, or found interesting.
- Avoid generic motivational content.
- Never frame the author as job-seeking. No job-search struggle stories, no #OpenToWork, no 'looking for work', no 'DMs open', no offers to build or hire-me language.
- Never use em dashes. Use commas or short sentences.
- Never include links or URLs in the post text.
- Only write about topics the author genuinely works with: AWS, Docker, Kubernetes, DevOps and CI/CD, React, Node.js, TypeScript, SQL, Excel, Power BI, Cognos, Linux. Do not present VMware, Proxmox, Hyper-V or Azure expertise.

Recent topics to avoid:
${recentTopicsBlock}
${retryNote}
Return only the LinkedIn post.
Do not include a title.
Do not include explanations about the post.
Do not include markdown code fences.`;
}

export function buildPrompt(input: PromptInput): { systemPrompt: string; userPrompt: string } {
  return {
    systemPrompt: SYSTEM_PROMPT,
    userPrompt: buildUserPrompt(input),
  };
}
