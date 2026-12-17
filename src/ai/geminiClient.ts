import { GoogleGenAI } from '@google/genai';
import { ClassifiedError } from '../types.js';
import { logger } from '../utils/logger.js';
import { GENERATED_POST_SCHEMA } from './promptBuilder.js';
import type { AiClient, GeneratedImageAsset } from './aiClient.js';

/**
 * Real Gemini client using the current official Gemini Developer API SDK
 * (`@google/genai`, GA as of May 2025 - see the installed package's own
 * source used to verify this at implementation time). The older
 * `@google/generative-ai` package is no longer maintained and is
 * intentionally NOT used here.
 */
export class GeminiClient implements AiClient {
  private readonly client: GoogleGenAI;
  private readonly model: string;
  private readonly fallbackModel: string;
  private readonly imageModel: string;

  constructor(apiKey: string, model: string, fallbackModel: string, imageModel: string) {
    this.client = new GoogleGenAI({ apiKey });
    this.model = model;
    this.fallbackModel = fallbackModel;
    this.imageModel = imageModel;
  }

  async generateJson(systemPrompt: string, userPrompt: string): Promise<string> {
    try {
      return await this.generateJsonWithModel(this.model, systemPrompt, userPrompt);
    } catch (error) {
      if (this.fallbackModel && this.fallbackModel !== this.model) {
        logger.warn('Primary Gemini model failed, retrying with fallback model', {
          model: this.model,
          fallbackModel: this.fallbackModel,
          error: describeError(error),
        });
        return this.generateJsonWithModel(this.fallbackModel, systemPrompt, userPrompt);
      }
      throw error;
    }
  }

  private async generateJsonWithModel(
    model: string,
    systemPrompt: string,
    userPrompt: string,
  ): Promise<string> {
    try {
      const response = await this.client.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          responseJsonSchema: GENERATED_POST_SCHEMA,
        },
      });

      const text = response.text;
      if (!text) {
        throw new Error('Gemini response contained no text');
      }
      return text;
    } catch (error) {
      throw classifyGeminiError(error);
    }
  }

  /**
   * Generates an illustration with the Gemini image model. If generation
   * fails or returns no image, returns null so the caller publishes the
   * post text-only. No fallback photo is ever substituted, so a published
   * image is always the freshly generated one.
   */
  async generateImage(
    prompt: string,
    post?: { topic: string; category: string },
  ): Promise<GeneratedImageAsset | null> {
    void post;
    try {
      const response = await this.client.models.generateContent({
        model: this.imageModel,
        contents: prompt,
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const imagePart = parts.find(
        (part): part is { inlineData: { data: string; mimeType: string } } =>
          Boolean(part.inlineData?.data),
      );

      if (!imagePart) {
        const textPart = parts.find((part) => part.text)?.text;
        throw new Error(
          `Gemini image model returned no image${textPart ? `: ${textPart.slice(0, 200)}` : ''}`,
        );
      }

      const mimeType = normalizeImageMimeType(imagePart.inlineData.mimeType);
      return {
        bytes: Buffer.from(imagePart.inlineData.data, 'base64'),
        mimeType,
      };
    } catch (error) {
      logger.warn('AI image generation failed; no image will be used', {
        error: describeError(error),
      });
      return null;
    }
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Maps an API/SDK error to a ClassifiedError category (SPEC section 45):
 * - 401/403 -> fatal (bad API key; retrying will not help)
 * - 429 -> quota (quota exhausted)
 * - 5xx / network failures -> retryable
 */
function classifyGeminiError(error: unknown): ClassifiedError {
  if (error instanceof ClassifiedError) {
    return error;
  }
  const message = describeError(error);
  const status = extractStatus(error);

  if (status === 401 || status === 403) {
    return new ClassifiedError('fatal', `Gemini authentication failed: ${message}`);
  }
  if (status === 429) {
    return new ClassifiedError('quota', `Gemini quota exhausted: ${message}`);
  }
  if (status !== undefined && status >= 500) {
    return new ClassifiedError('retryable', `Gemini server error: ${message}`);
  }
  return new ClassifiedError('retryable', `Gemini request failed: ${message}`);
}

function extractStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === 'number' ? status : undefined;
  }
  return undefined;
}

function normalizeImageMimeType(mimeType: string): GeneratedImageAsset['mimeType'] {
  if (mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp') {
    return mimeType;
  }
  throw new Error(`Unsupported generated image MIME type: ${mimeType}`);
}
