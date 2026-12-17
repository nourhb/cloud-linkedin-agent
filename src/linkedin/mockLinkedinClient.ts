import type { GeneratedPost, PublishResult } from '../types.js';
import type { LinkedInPublisher, PublishableImage } from './linkedinTypes.js';
import { logger } from '../utils/logger.js';

/**
 * Simulates LinkedIn publication locally (SPEC section 68). Enabled via
 * MOCK_LINKEDIN=true. No network call, no real token required - safe for
 * development and CI.
 */
export class MockLinkedinClient implements LinkedInPublisher {
  async publishPost(post: GeneratedPost, image?: PublishableImage): Promise<PublishResult> {
    const mockId = `mock:${Date.now()}`;
    logger.info('Mock LinkedIn publication successful', {
      postId: mockId,
      topic: post.topic,
      hasImage: Boolean(image),
    });
    return {
      success: true,
      linkedinPostId: mockId,
      publishedAt: new Date().toISOString(),
    };
  }

  async postFirstComment(postUrn: string, text: string): Promise<void> {
    logger.info('Mock first comment (not posted)', { postId: postUrn, text });
  }
}
