export interface GeneratedImageAsset {
  bytes: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif';
}

/** Common interface implemented by both the real Gemini client and the mock. */
export interface AiClient {
  /**
   * Sends the system + user prompt to the model and returns the raw JSON
   * text response (not yet parsed/validated).
   */
  generateJson(systemPrompt: string, userPrompt: string): Promise<string>;

  /**
   * Generates a LinkedIn-ready photo/illustration for the given image prompt.
   * Returns null when no image could be generated; callers should then
   * publish the post text-only instead of using a fallback photo.
   */
  generateImage(
    prompt: string,
    post?: { topic: string; category: string; keywords?: string[] },
  ): Promise<GeneratedImageAsset | null>;
}
