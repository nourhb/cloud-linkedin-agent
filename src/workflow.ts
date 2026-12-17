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
  if (!config.gemini.apiKey) {
    throw new Error('GEMINI_API_KEY is missing and MOCK_GEMINI is not enabled.');
  }
  return new GeminiClient(
    config.gemini.apiKey,
    config.gemini.model,
    config.gemini.imageModel,
    config.gemini.fallbackModel,
  );
}

/**
 * Selects the LinkedIn publisher implementation. The real client is created
 * lazily via dynamic import so environments without LinkedIn credentials
 * configured (e.g. dry-run-only local dev) never need that module to
 * resolve successfully.
 */
async function createPublisher(config: AppConfig): Promise<LinkedInPublisher> {
  if (config.linkedin.mockEnabled) {
    logger.info('Using mock LinkedIn client (MOCK_LINKEDIN=true)');
    return new MockLinkedinClient();
  }
  const { LinkedinPublisher } = await import('./linkedin/linkedinPublisher.js');
  return new LinkedinPublisher(config);
}

function isRetryableError(error: unknown): boolean {
  if (error instanceof ClassifiedError) return error.retryable;
  return true;
}

function errorCategoryOf(error: unknown): FailureCategory {
  if (error instanceof ClassifiedError) return error.category;
  return 'UNKNOWN_ERROR';
}

function generateRunId(date: Date): string {
  return `run-${date.toISOString().replace(/[:.]/g, '-')}`;
}

function generatePostId(): string {
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `post-${stamp}-${random}`;
}

export function localDayKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const byType: Record<string, string> = {};
  for (const part of parts) byType[part.type] = part.value;
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function countPublishedOnLocalDay(posts: StoredPost[], dayKey: string, timeZone: string): number {
  return posts.filter((post) => post.status === 'published' && localDayKey(new Date(post.publishedAt), timeZone) === dayKey).length;
}

/**
 * Runs the full daily pipeline described in SPEC section 56/78:
 * load config+history -> select topic -> generate -> validate -> dedupe ->
 * publish -> save history.
 */
export async function runDailyWorkflow(config: AppConfig, options: WorkflowOptions = {}): Promise<WorkflowResult> {
  const startedAt = new Date();
  const runId = generateRunId(startedAt);

  const postRepo = new PostRepository(config.paths.postsFile);
  const topicRepo = new TopicRepository(config.paths.topicsFile);
  const runRepo = new RunRepository(config.paths.runsFile);

  const dryRun = options.forcePublish ? false : options.forceDryRun ? true : config.dryRun;
  const strategy = config.strategy;

  let generationAttempts = 0;
  let publicationAttempts = 0;

  logger.info('CloudLinkedIn Agent run started', {
    runId,
    dryRun,
    mockGemini: config.gemini.mockEnabled,
    mockLinkedin: config.linkedin.mockEnabled,
    model: config.gemini.model,
    imageModel: config.gemini.imageModel,
  });

  try {
    const allPosts = postRepo.getAll();
    const recentPosts = postRepo.getRecent(strategy.quality.recentTopicsWindow);
    const topicHistory = topicRepo.getAll();
    const existingHashes = new Set(allPosts.map((p) => p.contentHash));

    // Enforce the per-day cap in the configured posting timezone (SPEC section 42).
    const todayKey = localDayKey(startedAt, config.postTimezone);
    const publishedToday = countPublishedOnLocalDay(allPosts, todayKey, config.postTimezone);
    if (!dryRun && publishedToday >= config.maxPostsPerDay) {
      logger.warn('Daily post limit reached, skipping run', {
        publishedToday,
        maxPostsPerDay: config.maxPostsPerDay,
      });
      const run: RunRecord = {
        runId,
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        status: 'skipped',
        dryRun,
        generationAttempts,
        publicationAttempts,
      };
      runRepo.add(run);
      return { run };
    }

    const aiClient = createAiClient(config);
    const excludedTopics: string[] = [];
    const maxTopicTries = 3;
    let selection: ReturnType<typeof selectTopic> | undefined;
    let generation: Awaited<ReturnType<typeof generatePost>> | undefined;
    for (let topicTry = 0; topicTry < maxTopicTries; topicTry++) {
      selection = selectTopic({ strategy, recentPosts, topicHistory, excludeTopics: excludedTopics });
      logger.info('Selected topic', { topic: selection.topic.topic, reason: selection.reason, topicTry });
      logger.info('Selected category', { category: selection.topic.category, contentType: selection.contentType, difficulty: selection.difficulty });
      try {
        generation = await generatePost({
          strategy,
          topic: selection.topic,
          contentType: selection.contentType,
          difficulty: selection.difficulty,
          recentPosts,
          recentTopics: recentPosts.map((p) => p.topic),
          existingHashes,
          aiClient,
          maxAttempts: config.maxAiRequestsPerRun,
        });
        generationAttempts += generation.attempts;
        break;
      } catch (error) {
        if (error instanceof ClassifiedError) {
          generationAttempts += error.attempts ?? 1;
        } else {
          generationAttempts += 1;
        }
        const category = errorCategoryOf(error);
        const canSwitchTopic = category === 'VALIDATION_ERROR' || category === 'DUPLICATE_CONTENT';
        if (!canSwitchTopic || topicTry === maxTopicTries - 1) throw error;
        logger.warn('Topic failed quality checks, switching topic', {
          topic: selection.topic.topic,
          category,
        });
        excludedTopics.push(selection.topic.topic);
      }
    }
    if (!generation || !selection) {
      throw new ClassifiedError(
        'VALIDATION_ERROR',
        'Failed to generate a valid post after trying multiple topics. Post will NOT be published.',
      );
    }

    const { post } = generation;
    logger.info('Content generated', { attempts: generationAttempts, topic: selection.topic.topic });

    if (dryRun) {
      logger.info('Dry run: post generated but NOT published');
      logger.info('Dry run: would post first comment');
      const run: RunRecord = {
        runId,
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        status: 'dry_run',
        dryRun: true,
        topic: post.topic,
        category: post.category,
        generationAttempts,
        publicationAttempts,
      };
      runRepo.add(run);
      return { run, generatedPost: post };
    }

    const publisher = await createPublisher(config);

    logger.info('Generating post image');

    let publishableImage:
      | { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/gif'; altText: string }
      | undefined;
    try {
      const imageAsset = await retry(
        async () => {
          const asset = await aiClient.generateImage(buildImagePrompt(post), post);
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
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Continuing without image', { error: message });
    }

    logger.info('Publishing to LinkedIn');
    let publishResult;
    try {
      publishResult = await retry(
        () => {
          publicationAttempts += 1;
          return publisher.publishPost(post, publishableImage);
        },
        {
          attempts: 3,
          delaysMs: [5_000, 15_000],
          isRetryable: isRetryableError,
          onRetry: (attempt, error) => {
            const message = error instanceof Error ? error.message : String(error);
            logger.warn('LinkedIn publish attempt failed, retrying', { attempt, error: message });
          },
        },
      );
    } catch (error) {
      const category = errorCategoryOf(error);
      const message = error instanceof Error ? error.message : String(error);
      const run: RunRecord = {
        runId,
        startedAt: startedAt.toISOString(),
        completedAt: new Date().toISOString(),
        status: 'failed',
        dryRun,
        topic: post.topic,
        category: post.category,
        generationAttempts,
        publicationAttempts,
        errorCategory: category,
        errorMessage: message,
      };
      runRepo.add(run);
      throw error;
    }

    logger.info('LinkedIn publication successful', { postId: publishResult.linkedinPostId });

    if (publishResult.linkedinPostId && publisher.postFirstComment) {
      try {
        await publisher.postFirstComment(publishResult.linkedinPostId, FIRST_COMMENT_TEXT);
        logger.info('First comment posted');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn('First comment failed; post remains published', { error: message });
      }
    }

    const publishedPost: StoredPost = {
      id: generatePostId(),
      topic: post.topic,
      category: post.category,
      contentType: post.contentType,
      difficulty: post.difficulty,
      hook: post.hook,
      body: post.body,
      hashtags: post.hashtags,
      content: post.fullText,
      keywords: post.keywords,
      contentHash: generation.contentHash,
      qualityScore: generation.qualityScore,
      linkedinPostId: publishResult.linkedinPostId,
      publishedAt: publishResult.publishedAt,
      imageUsed: publishResult.imageUsed ?? Boolean(publishableImage),
      status: 'published',
    };

    postRepo.add(publishedPost);
    topicRepo.recordUsage(post.topic, post.category, strategy.quality.topicCooldownDays, publishedPost.publishedAt);

    const run: RunRecord = {
      runId,
      startedAt: startedAt.toISOString(),
      completedAt: new Date().toISOString(),
      status: 'success',
      dryRun: false,
      topic: post.topic,
      category: post.category,
      generationAttempts,
      publicationAttempts,
      linkedinPostId: publishResult.linkedinPostId,
    };
    runRepo.add(run);

    logger.info('CloudLinkedIn Agent run completed', { runId, status: 'success' });
    return { run, generatedPost: post };
  } catch (error) {
    const category = errorCategoryOf(error);
    const message = error instanceof Error ? error.message : String(error);
    logger.error('CloudLinkedIn Agent run failed', { runId, category, error: message });
    const run: RunRecord = {
      runId,
      startedAt: startedAt.toISOString(),
      completedAt: new Date().toISOString(),
      status: 'failed',
      dryRun,
      generationAttempts,
      publicationAttempts,
      errorCategory: category,
      errorMessage: message,
    };
    runRepo.add(run);
    throw error;
  }
}
