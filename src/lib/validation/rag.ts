import { z } from "zod";

import { nonEmptyString, objectIdSchema } from "./common";

export const RAG_QUESTION_MIN_CHARS = 3;
export const RAG_QUESTION_MAX_CHARS = 1000;
export const RAG_MAX_HISTORY_MESSAGES = 8;
export const RAG_MAX_HISTORY_MESSAGE_CHARS = 2000;
export const RAG_MAX_CONTEXT_CHARS = 12_000;
export const RAG_MAX_HISTORY_CHARS = 3_500;
export const RAG_DEFAULT_TOP_K = 6;
export const RAG_MAX_TOP_K = 12;
export const RAG_DEFAULT_MIN_SCORE = 0.5;

export const ragHistoryMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z
    .string()
    .trim()
    .min(1)
    .max(RAG_MAX_HISTORY_MESSAGE_CHARS),
});

export const ragQueryRequestSchema = z.object({
  question: nonEmptyString(RAG_QUESTION_MIN_CHARS, RAG_QUESTION_MAX_CHARS),
  podcastId: objectIdSchema.optional(),
  episodeId: objectIdSchema.optional(),
  history: z
    .array(ragHistoryMessageSchema)
    .max(RAG_MAX_HISTORY_MESSAGES)
    .default([]),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(RAG_MAX_TOP_K)
    .default(RAG_DEFAULT_TOP_K),
  minScore: z.coerce
    .number()
    .min(0)
    .max(1)
    .default(RAG_DEFAULT_MIN_SCORE),
  stream: z.boolean().default(true),
});

export type RagHistoryMessage = z.infer<typeof ragHistoryMessageSchema>;
export type RagQueryRequest = z.infer<typeof ragQueryRequestSchema>;

export interface RagSourceDto {
  citationNumber: number;
  chunkId: string;
  transcriptId: string;
  episodeId: string;
  episodeTitle?: string;
  podcastId: string;
  podcastTitle?: string;
  chunkIndex: number;
  text: string;
  score: number;
  startSeconds?: number;
  endSeconds?: number;
  startTimestamp?: string;
  endTimestamp?: string;
  speaker?: string;
}

export interface RagContextStats {
  retrievedChunks: number;
  deduplicatedChunks: number;
  usedChunks: number;
  contextChars: number;
  estimatedContextTokens: number;
  historyMessagesUsed: number;
}

export interface RagAnswerPayload {
  answer: string;
  sources: RagSourceDto[];
  insufficientEvidence: boolean;
  model: string;
  generatedAt: string;
  usage?: {
    promptTokens?: number;
    candidatesTokens?: number;
    totalTokens?: number;
  };
  contextStats: RagContextStats;
}

export type RagStreamEvent =
  | {
      type: "start";
      model: string;
      scope: { podcastId?: string; episodeId?: string };
    }
  | {
      type: "sources";
      sources: RagSourceDto[];
      insufficientEvidence: boolean;
      contextStats: RagContextStats;
    }
  | {
      type: "chunk";
      text: string;
    }
  | ({
      type: "done";
    } & RagAnswerPayload)
  | {
      type: "error";
      code: string;
      message: string;
      retryable: boolean;
      setupGuide?: string;
    };
