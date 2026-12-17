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

  constructor(private readonly config: AppConfig['linkedin']) {}

  private getAuthorUrnCached(): Promise<string> {
    if (!this.authorUrnPromise) {
      const accessToken = this.config.accessToken;
      if (!accessToken) {
        throw new ClassifiedError('LINKEDIN_AUTH_ERROR', 'LINKEDIN_ACCESS_TOKEN is not configured.', {
          retryable: false,
        });
      }
      this.authorUrnPromise = getAuthorUrn(accessToken);
    }
    return this.authorUrnPromise;
  }

  async publishPost(post: GeneratedPost, image?: PublishableImage): Promise<PublishResult> {
    const accessToken = this.config.accessToken;
    if (!accessToken) {
      throw new ClassifiedError('LINKEDIN_AUTH_ERROR', 'LINKEDIN_ACCESS_TOKEN is not configured.', {
        retryable: false,
      });
    }

    const authorUrn = await this.getAuthorUrnCached();
    const commentary = buildCommentary(post);

    let imageUrn: string | undefined;
    if (image) {
      logger.info('Uploading image to LinkedIn');
      const upload = await initializeImageUpload({ accessToken, ownerUrn: authorUrn });
      await uploadImageBytes({ uploadUrl: upload.uploadUrl, bytes: image.bytes, mimeType: image.mimeType });
      imageUrn = upload.imageUrn;
    }

    const result = await createPost({
      accessToken,
      apiVersion: this.config.apiVersion,
      authorUrn,
      commentary,
      imageUrn,
      altText: image?.altText,
    });

    logger.info('LinkedIn post created', { postUrn: result.postUrn });

    return {
      success: true,
      linkedinPostId: result.postUrn,
      linkedinPostUrl: result.postUrl,
      publishedAt: new Date().toISOString(),
    };
  }

  async postFirstComment(postUrn: string, text: string): Promise<void> {
    const accessToken = this.config.accessToken;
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
