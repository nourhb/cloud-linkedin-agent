import type { GeneratedImageAsset } from '../ai/aiClient.js';
import type { GeneratedPost, PublishResult } from '../types.js';

export interface PublishableImage extends GeneratedImageAsset {
  altText: string;
}

/** Common interface implemented by the real LinkedIn client and the mock client. */
export interface LinkedInPublisher {
  publishPost(post: GeneratedPost, image?: PublishableImage): Promise<PublishResult>;

  /** Posts a comment on an already published post. */
  postFirstComment?(postUrn: string, text: string): Promise<void>;
}

export interface LinkedInUserInfo {
  sub: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
}

export interface LinkedInOAuthTokens {
  access_token: string;
  expires_in?: number;
  scope?: string;
}
