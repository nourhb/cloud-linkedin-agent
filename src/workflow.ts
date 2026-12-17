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

async function createPublisher(config: AppConfig): Promise<LinkedInPublisher> {
  if (config.linkedin.mockEnabled) {
    logger.info('Using mock LinkedIn publisher (MOCK_LINKEDIN=true)');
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
    runId: generateRunId(startedAt),
    startedAt: startedAt.toISOString(),
    status: 'failed',
    dryRun: options.forcePublish ? false : options.forceDryRun || config.dryRun,
  };

  const postRepo = new PostRepository(config.paths.postHistory);
  const topicRepo = new TopicRepository(config.paths.contentHistory);
  const runRepo = new RunRepository(config.paths.postHistory);
  const imageRepo = new PostRepository(config.paths.imageHistory);
  void imageRepo;

  try {
    logger.info('Starting daily workflow', { runId: run.runId, dryRun: run.dryRun });

    const recentPosts = await postRepo.getAll();

    if (!run.dryRun) {
      const publishedToday = countPublishedOnLocalDay(
        recentPosts,
        config.schedule.timezone,
        startedAt,
      );
      if (publishedToday >= config.maxPostsPerDay) {
        logger.info('Daily post limit already reached, skipping run', {
          publishedToday,
          maxPostsPerDay: config.maxPostsPerDay,
          timezone: config.schedule.timezone,
        });
        run.status = 'skipped';
        run.completedAt = new Date().toISOString();
        await runRepo.add(run);
        return { run };
      }
    }

    const recentTopicUsages = await topicRepo.getRecent(20);
    const selection = selectTopic({
      strategy: config.strategy,
      recentPosts,
      recentTopicUsages,
    });
    run.selectedTopic = selection.topic.topic;
    run.selectedCategory = selection.topic.category;
    run.contentType = selection.contentType;
    run.difficulty = selection.difficulty;
    logger.info('Selected topic', {
      topic: selection.topic.topic,
      category: selection.topic.category,
      contentType: selection.contentType,
      difficulty: selection.difficulty,
    });

    const aiClient = createAiClient(config);
    let generation = await generatePost({
      aiClient,
      strategy: config.strategy,
      topic: selection.topic,
      contentType: selection.contentType,
      difficulty: selection.difficulty,
      recentPosts,
    });

    // If the first topic produced only rejected drafts, try one different topic.
    if (!generation.accepted) {
      logger.warn('All drafts rejected for selected topic, trying a different topic', {
        topic: selection.topic.topic,
        attempts: generation.attempts,
        issues: generation.quality.issues,
      });
      const alternativeSelection = selectTopic({
        strategy: config.strategy,
        recentPosts,
        recentTopicUsages,
        excludeTopics: [selection.topic.topic],
      });
      generation = await generatePost({
        aiClient,
        strategy: config.strategy,
        topic: alternativeSelection.topic,
        contentType: alternativeSelection.contentType,
        difficulty: alternativeSelection.difficulty,
        recentPosts,
      });
      if (generation.accepted) {
        run.selectedTopic = alternativeSelection.topic.topic;
        run.selectedCategory = alternativeSelection.topic.category;
        run.contentType = alternativeSelection.contentType;
        run.difficulty = alternativeSelection.difficulty;
      }
    }

    run.generationAttempts = generation.attempts;
    run.qualityScore = generation.quality.score;
    logger.info('Generated post', {
      attempts: generation.attempts,
      qualityScore: generation.quality.score,
      words: generation.quality.wordCount,
      hashtags: generation.post.hashtags.length,
    });

    if (!generation.accepted) {
      run.status = 'rejected';
      run.errorCategory = 'AI_INVALID_RESPONSE';
      run.error = `Post rejected after ${generation.attempts} attempts: ${generation.quality.issues.join(' ')}`;
      run.completedAt = new Date().toISOString();
      await runRepo.add(run);
      return { run, generatedPost: generation.post };
    }

    if (run.dryRun) {
      logger.info('Workflow completed (dry run, nothing published)');
      logger.info('Dry run: would post first comment', { text: FIRST_COMMENT_TEXT });
      run.status = 'dry_run';
      run.completedAt = new Date().toISOString();
      await runRepo.add(run);
      return { run, generatedPost: generation.post };
    }

    const publisher = await createPublisher(config);
    logger.info('Generating post image');
    let publishableImage:
      | { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/gif'; altText: string }
      | undefined;
    try {
      const imageAsset = await retry(
        async () => {
          const asset = await aiClient.generateImage(
            buildImagePrompt(generation.post),
            generation.post,
          );
          if (!asset) {
            throw new Error('Image generation returned no image');
          }
          return asset;
        },
        {
          attempts: 2,
          delaysMs: [5_000],
          isRetryable: isRetryableError,
        },
      );
      publishableImage = {
        ...imageAsset,
        altText: buildImageAltText(generation.post),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Continuing without image', { error: message });
    }

    logger.info('Publishing post to LinkedIn');
    run.publicationAttempts = 0;
    let publishResult;
    try {
      publishResult = await retry(
        async () => {
          run.publicationAttempts = (run.publicationAttempts ?? 0) + 1;
          return publisher.publishPost(generation.post, publishableImage);
        },
        {
          attempts: 3,
          delaysMs: [5_000, 15_000],
          isRetryable: isRetryableError,
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('LinkedIn publication failed', { error: message });
      const failedPost: StoredPost = {
        id: generatePostId(new Date()),
        content: generation.post.body,
        hook: generation.post.hook,
        topic: generation.post.topic,
        category: generation.post.category,
        contentType: generation.post.contentType,
        hashtags: generation.post.hashtags,
        difficulty: generation.post.difficulty,
        qualityScore: generation.quality.score,
        contentHash: generation.quality.contentHash,
        generatedAt: startedAt.toISOString(),
        status: 'failed',
      };
      await postRepo.add(failedPost);
      throw error;
    }

    run.linkedinPostId = publishResult.linkedinPostId;
    run.linkedinPostUrl = publishResult.linkedinPostUrl;
    run.status = 'published';
    run.publishedAt = new Date().toISOString();
    logger.info('LinkedIn publication successful', { postId: publishResult.linkedinPostId });

    // Post portfolio/GitHub links as a first comment. A comment failure must
    // not fail the run: the post itself is already published.
    if (publisher.postFirstComment) {
      try {
        await publisher.postFirstComment(publishResult.linkedinPostId, FIRST_COMMENT_TEXT);
        logger.info('First comment posted', { postId: publishResult.linkedinPostId });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn('First comment failed; post remains published', { error: message });
      }
    }

    const storedPost: StoredPost = {
      id: generatePostId(new Date(run.publishedAt)),
      content: generation.post.body,
      hook: generation.post.hook,
      topic: generation.post.topic,
      category: generation.post.category,
      contentType: generation.post.contentType,
      hashtags: generation.post.hashtags,
      difficulty: generation.post.difficulty,
      qualityScore: generation.quality.score,
      contentHash: generation.quality.contentHash,
      generatedAt: startedAt.toISOString(),
      publishedAt: run.publishedAt,
      status: 'published',
      linkedinPostId: publishResult.linkedinPostId,
      linkedinPostUrl: publishResult.linkedinPostUrl,
    };
    await postRepo.add(storedPost);
    await topicRepo.recordUsage({
      topic: generation.post.topic,
      category: generation.post.category,
      usedAt: run.publishedAt,
      postId: storedPost.id,
    });

    run.completedAt = new Date().toISOString();
    await runRepo.add(run);
    logger.info('Workflow completed', { runId: run.runId, status: run.status });
    return { run, generatedPost: generation.post };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    run.status = 'failed';
    run.errorCategory = errorCategoryOf(error);
    run.error = message;
    run.completedAt = new Date().toISOString();
    logger.error('Workflow failed', { category: run.errorCategory, error: message });
    try {
      await runRepo.add(run);
    } catch (persistError) {
      logger.error('Failed to persist run record', {
        error: persistError instanceof Error ? persistError.message : String(persistError),
      });
    }
    return { run };
  }
}
