import type { AppConfig } from '../config/config.js';
import type { GeneratedPost, PublishResult } from '../types.js';
import { ClassifiedError } from '../types.js';
import { logger } from '../utils/logger.js';
import {
  createPost,
  getAuthorUrn,
  initializeImageUpload,
  postComment,
  uploadImageBytes,
} from './linkedinClient.js';
import { buildCommentary } from './littleText.js';
import type { LinkedInPublisher, PublishableImage } from './linkedinTypes.js';

/**
 * Real LinkedIn publisher (SPEC section 24). Thin orchestration over the
 * raw HTTP functions in linkedinClient.ts. Resolves the author URN once and
 * caches it for the lifetime of this instance since a single run publishes
 * at most a few posts.
 */
export class LinkedinPublisher implements LinkedInPublisher {
  private authorUrnPromise: Promise<string> | undefined;

  constructor(private readonly config: AppConfig) {}

  private getAuthorUrnCached(): Promise<string> {
    if (!this.authorUrnPromise) {
      this.authorUrnPromise = getAuthorUrn(this.config.linkedin.accessToken);
    }
    return this.authorUrnPromise;
  }

  async publishPost(post: GeneratedPost, image?: PublishableImage): Promise<PublishResult> {
    const accessToken = this.config.linkedin.accessToken;
    if (!accessToken) {
      return {
        success: false,
        error: 'LINKEDIN_ACCESS_TOKEN is not configured.',
        errorCategory: 'LINKEDIN_AUTH_ERROR',
      };
    }

    try {
      const authorUrn = await this.getAuthorUrnCached();
      const commentary = buildCommentary(post.hook, post.body, post.hashtags);

      let imageUrn: string | undefined;
      if (image) {
        logger.info('Uploading image to LinkedIn', {
          bytes: image.bytes.length,
          mimeType: image.mimeType,
        });
        const upload = await initializeImageUpload({
          authorUrn,
          accessToken,
          apiVersion: this.config.linkedin.apiVersion,
        });
        await uploadImageBytes({
          uploadUrl: upload.uploadUrl,
          bytes: image.bytes,
          mimeType: image.mimeType,
          accessToken,
        });
        imageUrn = upload.imageUrn;
      }

      const { postUrn } = await createPost({
        authorUrn,
        commentary,
        accessToken,
        apiVersion: this.config.linkedin.apiVersion,
        imageUrn,
        imageTitle: image?.altText,
      });

      logger.info('LinkedIn post created', { postUrn });

      return {
        success: true,
        linkedinPostId: postUrn,
        publishedAt: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof ClassifiedError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new ClassifiedError('LINKEDIN_NETWORK_ERROR', `LinkedIn publication failed: ${message}`, {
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
    logger.info('First comment posted to LinkedIn', { postUrn });
  }
}
