import type { AppConfig } from './config/config.js';
import { PostRepository } from './storage/postRepository.js';
import { TopicRepository } from './storage/topicRepository.js';
import { RunRepository } from './storage/runRepository.js';
import { selectTopic } from './content/topicEngine.js';
import { generatePost } from './ai/postGenerator.js';
import { buildImageAltText, buildImagePrompt } from './ai/imagePrompt.js';
import { GeminiClient } from './ai/geminiClient.js';
import { MockGeminiClient } from './ai/mockGeminiClient.js';
import { MockLinkedinClient } from './linkedin/mockLinkedinClient.js';
import type { LinkedInPublisher } from './linkedin/linkedinTypes.js';
import type { AiClient } from './ai/aiClient.js';
import { retry } from './utils/retry.js';
import { logger } from './utils/logger.js';
import { ClassifiedError, type FailureCategory, type GeneratedPost, type RunRecord, type StoredPost } from './types.js';

/** Links are shared in a first comment, never inside the post body. */
const FIRST_COMMENT_TEXT = 'Portfolio: https://nour-hb.vercel.app/ | GitHub: https://github.com/nourhb';

export interface WorkflowOptions {
  /** Force dry-run regardless of DRY_RUN env (used by `npm run generate:dry`). */
  forceDryRun?: boolean;
  /** Force real publish attempt regardless of DRY_RUN env (used by `npm run publish`). */
  forcePublish?: boolean;
}

export interface WorkflowResult {
  run: RunRecord;
  generatedPost?: GeneratedPost;
}

function createAiClient(config: AppConfig): AiClient {
  if (config.gemini.mockEnabled) {
    logger.info('Using mock Gemini client (MOCK_GEMINI=true)');
    return new MockGeminiClient();
  }
  return new GeminiClient(
    config.gemini.apiKey,
    config.gemini.model,
    config.gemini.imageModel,
    config.gemini.fallbackModel,
  );
}

async function createPublisher(config: AppConfig, dryRun: boolean): Promise<LinkedInPublisher> {
  if (config.linkedin.mockEnabled || dryRun) {
    logger.info('Using mock LinkedIn publisher (dry run or MOCK_LINKEDIN=true)');
    return new MockLinkedinClient();
  }
  const { LinkedinPublisher } = await import('./linkedin/linkedinPublisher.js');
  return new LinkedinPublisher(config.linkedin);
}

function isRetryableError(error: unknown): boolean {
  return error instanceof ClassifiedError && error.retryable;
}

function errorCategoryOf(error: unknown): FailureCategory {
  return error instanceof ClassifiedError ? error.category : 'UNKNOWN_ERROR';
}

function generateRunId(startedAt: Date): string {
  const stamp = startedAt.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const suffix = Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0');
  return `run_${stamp}_${suffix}`;
}

function generatePostId(createdAt: Date): string {
  const stamp = createdAt.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const suffix = Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0');
  return `post_${stamp}_${suffix}`;
}

/** YYYY-MM-DD in the given IANA timezone. */
export function localDayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function countPublishedOnLocalDay(posts: StoredPost[], timeZone: string, now: Date): number {
  const today = localDayKey(now, timeZone);
  return posts.filter(
    (post) =>
      post.status === 'published' &&
      Boolean(post.publishedAt) &&
      localDayKey(new Date(post.publishedAt as string), timeZone) === today,
  ).length;
}

export async function runDailyWorkflow(
  config: AppConfig,
  options: WorkflowOptions = {},
): Promise<WorkflowResult> {
  const startedAt = new Date();
  const run: RunRecord = {
    id: generateRunId(startedAt),
    startedAt: startedAt.toISOString(),
    status: 'failed',
  };

  const posts = new PostRepository(config.dataDir);
  const topics = new TopicRepository(config.dataDir);
  const runs = new RunRepository(config.dataDir);
  await Promise.all([posts.ensureLoaded(), topics.ensureLoaded(), runs.ensureLoaded()]);

  try {
    const dryRun = options.forcePublish ? false : options.forceDryRun || config.dryRun;
    run.dryRun = dryRun;
    logger.info('Starting daily workflow', { runId: run.id, dryRun });

    const existingPosts = posts.all();

    if (!dryRun) {
      const publishedToday = countPublishedOnLocalDay(existingPosts, config.timezone, startedAt);
      if (publishedToday >= config.postsPerDay) {
        logger.info('Daily post limit already reached, skipping run', {
          publishedToday,
          postsPerDay: config.postsPerDay,
          timezone: config.timezone,
        });
        run.status = 'skipped_daily_limit';
        run.completedAt = new Date().toISOString();
        runs.append(run);
        await runs.save();
        return { run };
      }
    }

    const recentTopics = topics.all();
    const selection = selectTopic(config.strategy, recentTopics);
    run.topic = selection.topic.topic;
    run.category = selection.topic.category;
    run.contentType = selection.contentType;
    run.difficulty = selection.difficulty;
    logger.info('Selected topic', {
      topic: selection.topic.topic,
      category: selection.topic.category,
      contentType: selection.contentType,
      difficulty: selection.difficulty,
    });

    const aiClient = createAiClient(config);
    const generation = await generatePost(aiClient, {
      strategy: config.strategy,
      topic: selection.topic,
      contentType: selection.contentType,
      difficulty: selection.difficulty,
      recentPosts: existingPosts,
    });
    run.attempts = generation.attempts;
    run.qualityScore = generation.quality.score;
    logger.info('Generated post', {
      attempts: generation.attempts,
      qualityScore: generation.quality.score,
      words: generation.quality.wordCount,
      hashtags: generation.post.hashtags.length,
    });

    if (!generation.accepted) {
      run.status = 'rejected';
      run.failureCategory = 'AI_INVALID_RESPONSE';
      run.errorMessage = `Post rejected after ${generation.attempts} attempts: ${generation.quality.issues.join(' ')}`;
      run.completedAt = new Date().toISOString();
      runs.append(run);
      await runs.save();
      return { run, generatedPost: generation.post };
    }

    const post = generation.post;
    const fullText = `${post.hook}\n\n${post.body}`;

    if (dryRun) {
      logger.info('Dry run complete, nothing was published');
      logger.info('Dry run: would post first comment', { text: FIRST_COMMENT_TEXT });
      run.status = 'dry_run';
      run.completedAt = new Date().toISOString();
      runs.append(run);
      await runs.save();
      return { run, generatedPost: post };
    }

    const imagePrompt = buildImagePrompt(post);
    logger.info('Generating post image');
    let publishableImage:
      | { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/gif'; altText: string }
      | undefined;
    try {
      const imageAsset = await retry(
        async () => {
          const asset = await aiClient.generateImage(imagePrompt, post);
          if (!asset) {
            throw new Error('Image generation returned no image');
          }
          return asset;
        },
        { attempts: 2, delaysMs: [5_000], isRetryable: isRetryableError },
      );
      publishableImage = {
        bytes: imageAsset.bytes,
        mimeType: imageAsset.mimeType,
        altText: buildImageAltText(post),
      };
      logger.info('Image generated', { mimeType: imageAsset.mimeType, bytes: imageAsset.bytes.length });
    } catch (error) {
      logger.warn('Continuing without image', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const publisher = await createPublisher(config, dryRun);
    const publishResult = await retry(() => publisher.publishPost(fullText, publishableImage), {
      attempts: 3,
      delaysMs: [5_000, 15_000],
      isRetryable: isRetryableError,
    });
    run.linkedinPostId = publishResult.linkedinPostId;
    run.linkedinPostUrl = publishResult.linkedinPostUrl;
    run.status = 'published';
    run.publishedAt = new Date().toISOString();

    // Post the portfolio/GitHub links as a first comment. A comment failure
    // must not fail the run: the post itself is already published.
    if (publishResult.linkedinPostId && publisher.postFirstComment) {
      try {
        await publisher.postFirstComment(publishResult.linkedinPostId, FIRST_COMMENT_TEXT);
        logger.info('First comment posted');
      } catch (error) {
        logger.warn('First comment failed; post remains published', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const storedPost: StoredPost = {
      id: generatePostId(new Date(run.publishedAt)),
      text: fullText,
      hook: post.hook,
      topic: post.topic,
      category: post.category,
      contentType: post.contentType,
      difficulty: post.difficulty,
      hashtags: post.hashtags,
      qualityScore: generation.quality.score,
      createdAt: startedAt.toISOString(),
      publishedAt: run.publishedAt,
      status: 'published',
      linkedinPostId: publishResult.linkedinPostId,
      linkedinPostUrl: publishResult.linkedinPostUrl,
    };
    posts.append(storedPost);
    topics.append({ topic: post.topic, category: post.category, usedAt: run.publishedAt });
    run.completedAt = new Date().toISOString();
    runs.append(run);
    await Promise.all([posts.save(), topics.save(), runs.save()]);
    logger.info('Post published', { linkedinPostId: run.linkedinPostId });
    return { run, generatedPost: post };
  } catch (error) {
    run.status = 'failed';
    run.failureCategory = errorCategoryOf(error);
    run.errorMessage = error instanceof Error ? error.message : String(error);
    run.completedAt = new Date().toISOString();
    logger.error('Workflow failed', { category: run.failureCategory, error: run.errorMessage });
    runs.append(run);
    await runs.save();
    return { run };
  }
}
