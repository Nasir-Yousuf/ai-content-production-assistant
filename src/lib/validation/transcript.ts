import { z } from "zod";

import { nonEmptyString, objectIdSchema } from "./common";

export const TRANSCRIPT_MIN_STORED_CHARS = 50;
export const TRANSCRIPT_MAX_STORED_CHARS = 500_000;
export const TRANSCRIPT_MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

export const SUPPORTED_TRANSCRIPT_EXTENSIONS = [
  "txt",
  "srt",
  "vtt",
  "json",
] as const;

export const transcriptSourceFormatSchema = z.enum(
  SUPPORTED_TRANSCRIPT_EXTENSIONS
);

export const transcriptIngestionSchema = z.object({
  episodeId: objectIdSchema,
  sourceFormat: transcriptSourceFormatSchema,
  rawText: z
    .string()
    .trim()
    .min(
      TRANSCRIPT_MIN_STORED_CHARS,
      `Transcript must contain at least ${TRANSCRIPT_MIN_STORED_CHARS} characters`
    )
    .max(
      TRANSCRIPT_MAX_STORED_CHARS,
      "Transcript exceeds maximum supported length"
    ),
  speakerLabelsIncluded: z.boolean().default(false),
  language: z.string().trim().min(2).max(16).default("en"),
});

export const createTranscriptSchema = z.object({
  episodeId: objectIdSchema,
  sourceFormat: transcriptSourceFormatSchema.default("txt"),
  originalFilename: z.string().trim().max(255).optional(),
  rawText: z
    .string()
    .trim()
    .min(
      TRANSCRIPT_MIN_STORED_CHARS,
      `Transcript must contain at least ${TRANSCRIPT_MIN_STORED_CHARS} characters`
    )
    .max(
      TRANSCRIPT_MAX_STORED_CHARS,
      `Transcript exceeds maximum supported length (${TRANSCRIPT_MAX_STORED_CHARS.toLocaleString("en-US")} characters)`
    ),
  language: z.string().trim().min(2).max(16).default("en"),
});

export const updateTranscriptSchema = z
  .object({
    sourceFormat: transcriptSourceFormatSchema.optional(),
    originalFilename: z.string().trim().max(255).nullable().optional(),
    rawText: z
      .string()
      .trim()
      .min(
        TRANSCRIPT_MIN_STORED_CHARS,
        `Transcript must contain at least ${TRANSCRIPT_MIN_STORED_CHARS} characters`
      )
      .max(
        TRANSCRIPT_MAX_STORED_CHARS,
        `Transcript exceeds maximum supported length (${TRANSCRIPT_MAX_STORED_CHARS.toLocaleString("en-US")} characters)`
      )
      .optional(),
    language: z.string().trim().min(2).max(16).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export const DEFAULT_CHUNK_SIZE_CHARS = 1200;
export const DEFAULT_CHUNK_OVERLAP_CHARS = 200;

export const indexTranscriptOptionsSchema = z
  .object({
    force: z.boolean().default(false),
    chunkSizeChars: z.coerce
      .number()
      .int()
      .min(200)
      .max(4000)
      .default(DEFAULT_CHUNK_SIZE_CHARS),
    chunkOverlapChars: z.coerce
      .number()
      .int()
      .min(0)
      .max(1000)
      .default(DEFAULT_CHUNK_OVERLAP_CHARS),
  })
  .refine((val) => val.chunkOverlapChars < val.chunkSizeChars, {
    message: "chunkOverlapChars must be smaller than chunkSizeChars",
    path: ["chunkOverlapChars"],
  });

export const transcriptSearchSchema = z.object({
  query: nonEmptyString(2, 400),
  podcastId: objectIdSchema.optional(),
  episodeId: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(25).default(8),
  minScore: z.coerce.number().min(0).max(1).default(0.45),
});

export const transcriptChunkSchema = z.object({
  episodeId: objectIdSchema,
  chunkIndex: z.number().int().nonnegative(),
  text: nonEmptyString(1, 8000),
  startSeconds: z.number().nonnegative().optional(),
  endSeconds: z.number().nonnegative().optional(),
  speaker: z.string().trim().max(100).optional(),
  tokenCount: z.number().int().positive().optional(),
});

export type TranscriptSourceFormat = z.infer<
  typeof transcriptSourceFormatSchema
>;
export type TranscriptIngestionInput = z.infer<
  typeof transcriptIngestionSchema
>;
export type CreateTranscriptInput = z.infer<typeof createTranscriptSchema>;
export type UpdateTranscriptInput = z.infer<typeof updateTranscriptSchema>;
export type IndexTranscriptOptions = z.infer<
  typeof indexTranscriptOptionsSchema
>;
export type TranscriptSearchInput = z.infer<typeof transcriptSearchSchema>;
export type TranscriptChunkInput = z.infer<typeof transcriptChunkSchema>;
