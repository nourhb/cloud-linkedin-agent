export interface GeneratedImageAsset {
  bytes: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif';
}

/** Common interface implemented by both the real Gemini client and the mock client. */
export interface AiClient {
  /**
   * Generates a post as a JSON string conforming to GENERATED_POST_SCHEMA.
   * Throws a ClassifiedError on failure. The returned string is the raw
   * text response (not yet parsed/validated - that happens in postGenerator).
   */
  generateJson(systemPrompt: string, userPrompt: string): Promise<string>;

  /** Generates a LinkedIn-ready photo/illustration for the post. Returns null when no image could be generated. */
  generateImage(
    prompt: string,
    post?: { topic: string; category: string; keywords?: string[] },
  ): Promise<GeneratedImageAsset | null>;
}
