import { z } from "zod";

import { nonEmptyString, objectIdSchema } from "./common";
import { episodeStatusSchema } from "./podcast";
import { ragHistoryMessageSchema } from "./rag";

export const APPROVED_TOOL_NAMES = [
  "searchEpisodes",
  "getEpisodeDetails",
  "searchTranscript",
  "getTranscriptExcerpt",
] as const;

export type ApprovedToolName = (typeof APPROVED_TOOL_NAMES)[number];

export const MAX_TOOL_ITERATIONS = 4;
export const MAX_TOTAL_TOOL_CALLS = 8;

export const searchEpisodesArgsSchema = z.object({
  query: z.string().trim().max(160).optional(),
  podcastId: objectIdSchema.optional(),
  status: episodeStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(15).default(8),
});

export const getEpisodeDetailsArgsSchema = z.object({
  episodeId: objectIdSchema,
});

export const searchTranscriptArgsSchema = z.object({
  query: nonEmptyString(2, 300),
  podcastId: objectIdSchema.optional(),
  episodeId: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(8).default(5),
  minScore: z.coerce.number().min(0).max(1).default(0.45),
});

export const getTranscriptExcerptArgsSchema = z
  .object({
    episodeId: objectIdSchema,
    chunkId: z.string().trim().min(1).max(64).optional(),
    chunkIndex: z.coerce.number().int().min(0).max(5000).optional(),
  })
  .refine(
    (val) => val.chunkId !== undefined || val.chunkIndex !== undefined,
    { message: "Provide either chunkId or chunkIndex." }
  );

export const assistantQueryRequestSchema = z.object({
  question: nonEmptyString(3, 1000),
  podcastId: objectIdSchema.optional(),
  episodeId: objectIdSchema.optional(),
  history: z.array(ragHistoryMessageSchema).max(8).default([]),
  stream: z.boolean().default(true),
});

export type SearchEpisodesArgs = z.infer<typeof searchEpisodesArgsSchema>;
export type GetEpisodeDetailsArgs = z.infer<typeof getEpisodeDetailsArgsSchema>;
export type SearchTranscriptArgs = z.infer<typeof searchTranscriptArgsSchema>;
export type GetTranscriptExcerptArgs = z.infer<
  typeof getTranscriptExcerptArgsSchema
>;
export type AssistantQueryRequest = z.infer<typeof assistantQueryRequestSchema>;

export interface ToolTraceEntry {
  callId: string;
  toolName: string;
  status: "ok" | "invalid_args" | "denied" | "error";
  durationMs: number;
  summary: string;
  errorCode?: string;
}

export interface AssistantSourceExcerpt {
  chunkId: string;
  episodeId: string;
  episodeTitle?: string;
  podcastId: string;
  podcastTitle?: string;
  chunkIndex: number;
  text: string;
  score?: number;
  startTimestamp?: string;
  endTimestamp?: string;
  speaker?: string;
}

export interface AssistantAnswerPayload {
  answer: string;
  model: string;
  generatedAt: string;
  iterations: number;
  toolTrace: ToolTraceEntry[];
  sources: AssistantSourceExcerpt[];
  limitReached?: boolean;
  usage?: {
    promptTokens?: number;
    candidatesTokens?: number;
    totalTokens?: number;
  };
}

export type AssistantStreamEvent =
  | {
      type: "start";
      model: string;
      scope: { podcastId?: string; episodeId?: string };
    }
  | {
      type: "tool_call";
      callId: string;
      toolName: string;
    }
  | {
      type: "tool_result";
      entry: ToolTraceEntry;
    }
  | ({
      type: "done";
    } & AssistantAnswerPayload)
  | {
      type: "error";
      code: string;
      message: string;
      retryable: boolean;
      setupGuide?: string;
    };
