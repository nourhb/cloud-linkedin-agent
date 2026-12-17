import type { AppConfig } from '../config/config.js';
import type { GeneratedPost, PublishResult } from '../types.js';
import { ClassifiedError } from '../types.js';
import { logger } from '../utils/logger.js';
import { createPost, getAuthorUrn, initializeImageUpload, postComment, uploadImageBytes } from './linkedinClient.js';
import { buildCommentary } from './littleText.js';
import type { LinkedInPublisher, PublishableImage } from './linkedinTypes.js';

/**
 * Real LinkedIn publisher (SPEC section 24) using the current Posts API
 * (see linkedinClient.ts). Resolves the author URN lazily and caches it for
 * the lifetime of this instance since a single run only ever publishes one
 * post.
 */
export class LinkedinPublisher implements LinkedInPublisher {
  private authorUrnPromise: Promise<string> | undefined;

  constructor(private readonly config: AppConfig) {}

  private getAuthorUrnCached(): Promise<string> {
    if (!this.config.linkedin.accessToken) {
      throw new ClassifiedError('LINKEDIN_AUTH_ERROR', 'LINKEDIN_ACCESS_TOKEN is not configured.', {
        retryable: false,
      });
    }
    if (!this.authorUrnPromise) {
      this.authorUrnPromise = getAuthorUrn(this.config.linkedin.accessToken);
    }
    return this.authorUrnPromise;
  }

  async publishPost(post: GeneratedPost, image?: PublishableImage): Promise<PublishResult> {
    const accessToken = this.config.linkedin.accessToken;
    if (!accessToken) {
      throw new ClassifiedError('LINKEDIN_AUTH_ERROR', 'LINKEDIN_ACCESS_TOKEN is not configured.', {
        retryable: false,
      });
    }

    try {
      const authorUrn = await this.getAuthorUrnCached();
      let imageUrn: string | undefined;

      if (image) {
        logger.info('Uploading post image to LinkedIn');
        const initialized = await initializeImageUpload({
          accessToken,
          ownerUrn: authorUrn,
          version: this.config.linkedin.version,
        });
        await uploadImageBytes({
          uploadUrl: initialized.uploadUrl,
          accessToken,
          data: image.data,
          mimeType: image.mimeType,
        });
        imageUrn = initialized.imageUrn;
      }

      const result = await createPost({
        accessToken,
        authorUrn,
        commentary: buildCommentary(post),
        version: this.config.linkedin.version,
        ...(imageUrn ? { imageUrn } : {}),
      });

      return {
        linkedinPostId: result.postUrn,
        publishedAt: new Date().toISOString(),
        imageUsed: Boolean(imageUrn),
      };
    } catch (error) {
      if (error instanceof ClassifiedError) {
        logger.error('LinkedIn publish attempt failed', { category: error.category, message: error.message });
        throw error;
      }
      throw new ClassifiedError('UNKNOWN_ERROR', `Unexpected LinkedIn publish error: ${(error as Error).message}`, {
        retryable: true,
        cause: error,
      });
    }
  }

  async postFirstComment(postUrn: string, text: string): Promise<void> {
    const accessToken = this.config.linkedin.accessToken;
    if (!accessToken) {
      throw new ClassifiedError('LINKEDIN_AUTH_ERROR', 'LINKEDIN_ACCESS_TOKEN is not configured.', {
        retryable: false,
      });
    }
    const authorUrn = await this.getAuthorUrnCached();
    await postComment({ accessToken, authorUrn, postUrn, text });
  }
}
