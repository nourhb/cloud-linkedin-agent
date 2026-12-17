import { GoogleGenAI } from '@google/genai';
import { ClassifiedError } from '../types.js';
import { logger } from '../utils/logger.js';
import { GENERATED_POST_SCHEMA } from './promptBuilder.js';
import type { AiClient, GeneratedImageAsset } from './aiClient.js';

/**
 * Real Gemini client using the current official Gemini Developer API SDK
 * (`@google/genai`, GA as of May 2025 - see the installed package's own
 * source used to verify this at implementation time). The older
 * `@google/generative-ai` package is deprecated and is intentionally
 * NOT used here.
 */
export class GeminiClient implements AiClient {
  private readonly client: GoogleGenAI;
  private readonly model: string;
  private readonly fallbackModel: string;
  private readonly imageModel: string;

  constructor(apiKey: string, model: string, imageModel: string, fallbackModel = 'gemini-2.0-flash') {
    this.client = new GoogleGenAI({ apiKey });
    this.model = model;
    this.fallbackModel = fallbackModel;
    this.imageModel = imageModel;
  }

  async generateJson(systemPrompt: string, userPrompt: string): Promise<string> {
    try {
      return await this.generateJsonWithModel(this.model, systemPrompt, userPrompt);
    } catch (error) {
      const classified = error instanceof ClassifiedError ? error : classifyGeminiError(error);
      if (
        classified.retryable &&
        this.fallbackModel &&
        this.fallbackModel !== this.model
      ) {
        logger.warn(
          `Primary model ${this.model} failed (${classified.category}); retrying with fallback model ${this.fallbackModel}.`,
        );
        return await this.generateJsonWithModel(this.fallbackModel, systemPrompt, userPrompt);
      }
      throw classified;
    }
  }

  private async generateJsonWithModel(
    model: string,
    systemPrompt: string,
    userPrompt: string,
  ): Promise<string> {
    const response = await this.client.models.generateContent({
      model,
      contents: userPrompt,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema: GENERATED_POST_SCHEMA,
        temperature: 0.7,
      },
    });

    const text = response.text;
    if (!text) {
      throw new ClassifiedError('AI_GENERATION_ERROR', 'Gemini returned an empty response.', {
        retryable: true,
      });
    }
    return text;
  }

  async generateImage(imagePrompt: string, post?: { topic: string; keywords?: string[] }): Promise<GeneratedImageAsset | null> {
    void post;
    const topic = post?.topic ?? 'cloud infrastructure';
    try {
      return await this.generateWithGeminiImage(imagePrompt);
    } catch (error) {
      logger.warn(
        `AI image generation failed for topic "${topic}": ${error instanceof Error ? error.message : String(error)}`,
      );
      logger.warn('AI image generation failed; no image will be used');
      return null;
    }
  }

  private async generateWithGeminiImage(imagePrompt: string): Promise<GeneratedImageAsset> {
    const response = await this.client.models.generateContent({
      model: this.imageModel,
      contents: imagePrompt,
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inlineData = part.inlineData;
      if (inlineData?.data) {
        return {
          data: inlineData.data,
          mimeType: normalizeMimeType(inlineData.mimeType),
        };
      }
    }

    throw new ClassifiedError('AI_GENERATION_ERROR', 'Gemini image model returned no image data.', {
      retryable: true,
    });
  }
}

function normalizeMimeType(mimeType: string | undefined): 'image/png' | 'image/jpeg' | 'image/gif' {
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return 'image/jpeg';
  if (mimeType === 'image/gif') return 'image/gif';
  return 'image/png';
}

function classifyGeminiError(error: unknown): ClassifiedError {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return new ClassifiedError('AI_RATE_LIMIT', `Gemini rate limit: ${message}`, {
      retryable: true,
      cause: error,
    });
  }

  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return new ClassifiedError('AI_GENERATION_ERROR', `Gemini unavailable: ${message}`, {
      retryable: true,
      cause: error,
    });
  }

  if (lower.includes('401') || lower.includes('403') || lower.includes('api key') || lower.includes('unauthorized')) {
    return new ClassifiedError('AI_AUTH_ERROR', `Gemini authentication error: ${message}`, {
      retryable: false,
      cause: error,
    });
  }

  if (lower.includes('network') || lower.includes('fetch failed') || lower.includes('econnreset') || lower.includes('timeout')) {
    return new ClassifiedError('AI_NETWORK_ERROR', `Gemini network error: ${message}`, {
      retryable: true,
      cause: error,
    });
  }

  return new ClassifiedError('UNKNOWN_ERROR', `Gemini error: ${message}`, {
    retryable: true,
    cause: error,
  });
}
