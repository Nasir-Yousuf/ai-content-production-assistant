import { z } from "zod";

import { nonEmptyString, objectIdSchema } from "./common";

export const TRANSCRIPT_MIN_CHARS = 50;
export const TRANSCRIPT_MAX_CHARS = 120_000;
export const GENERATE_REQUEST_MAX_BYTES = 512 * 1024; // 512 KB HTTP body guard

export const GENERATION_TASK_TYPES = [
  "summary",
  "youtube_titles",
  "youtube_description",
  "social_captions",
  "key_quotes",
  "video_clip_ideas",
] as const;

export const generationTaskTypeSchema = z.enum(GENERATION_TASK_TYPES);

export const contentOutputTypeSchema = z.enum([
  "summary",
  "youtube_package",
  "social_captions",
  "key_quotes",
  "video_clip_ideas",
  "transcript_qa",
]);

export const contentToneSchema = z.enum([
  "professional",
  "conversational",
  "concise",
  "editorial",
]);

export const socialPlatformSchema = z.enum([
  "linkedin",
  "x",
  "instagram",
  "tiktok",
]);

export const DEFAULT_SOCIAL_PLATFORMS: readonly SocialPlatform[] = [
  "linkedin",
  "x",
  "instagram",
  "tiktok",
];

/**
 * Phase 1 episode-linked generation request schema (preserved for future DB workflows).
 */
export const generateContentRequestSchema = z.object({
  episodeId: objectIdSchema,
  outputType: contentOutputTypeSchema,
  tone: contentToneSchema.default("professional"),
  targetAudience: z.string().trim().max(160).optional(),
  platforms: z.array(socialPlatformSchema).max(4).optional(),
  question: nonEmptyString(4, 500).optional(),
  additionalInstructions: z.string().trim().max(600).optional(),
});

/**
 * Phase 2 direct transcript generation request schema.
 */
export const transcriptGenerationRequestSchema = z.object({
  transcript: z
    .string()
    .trim()
    .min(
      TRANSCRIPT_MIN_CHARS,
      `Transcript must be at least ${TRANSCRIPT_MIN_CHARS} characters long.`
    )
    .max(
      TRANSCRIPT_MAX_CHARS,
      `Transcript must not exceed ${TRANSCRIPT_MAX_CHARS.toLocaleString("en-US")} characters.`
    ),
  generationType: generationTaskTypeSchema,
  tone: contentToneSchema.default("professional"),
  platforms: z.array(socialPlatformSchema).min(1).max(4).optional(),
  targetAudience: z.string().trim().max(160).optional(),
  additionalInstructions: z.string().trim().max(500).optional(),
  stream: z.boolean().default(true),
});

export const summaryOutputSchema = z.object({
  headline: nonEmptyString(5, 160),
  shortSummary: nonEmptyString(20, 600),
  detailedSummary: nonEmptyString(40, 3500),
  keyTakeaways: z.array(nonEmptyString(5, 350)).min(1).max(12),
  topicsCovered: z.array(nonEmptyString(2, 80)).min(1).max(15),
  factsVsSuggestionsNote: z
    .string()
    .trim()
    .max(300)
    .optional(),
});

export const youtubeTitleOptionSchema = z.object({
  title: nonEmptyString(8, 100),
  angle: nonEmptyString(3, 60),
  rationale: nonEmptyString(8, 240),
});

export const youtubeTitlesOutputSchema = z.object({
  titles: z.array(youtubeTitleOptionSchema).min(3).max(10),
  creativeNote: z.string().trim().max(300),
});

export const youtubeChapterSchema = z.object({
  timestamp: nonEmptyString(3, 16),
  title: nonEmptyString(2, 100),
});

export const youtubeDescriptionOutputSchema = z.object({
  description: nonEmptyString(40, 5000),
  keyTopics: z.array(nonEmptyString(2, 100)).min(1).max(15),
  chapters: z.array(youtubeChapterSchema).max(40),
  chaptersNote: z.string().trim().max(240),
  seoTags: z.array(nonEmptyString(2, 50)).min(1).max(25),
  suggestedCta: z.string().trim().max(300),
});

export const youtubePackageOutputSchema = z.object({
  titles: z.array(nonEmptyString(10, 100)).min(1).max(10),
  description: nonEmptyString(40, 5000),
  chapters: z.array(youtubeChapterSchema).max(40),
  seoTags: z.array(nonEmptyString(2, 50)).max(25),
});

export const socialCaptionItemSchema = z.object({
  platform: socialPlatformSchema,
  caption: nonEmptyString(10, 2200),
  hashtags: z.array(nonEmptyString(2, 50)).max(10),
  creativeNote: z.string().trim().max(240),
});

export const socialCaptionsOutputSchema = z.object({
  captions: z.array(socialCaptionItemSchema).min(1).max(4),
});

export const quoteItemSchema = z.object({
  quote: nonEmptyString(10, 600),
  speaker: z.string().trim().max(100).optional(),
  timestamp: z.string().trim().max(16).optional(),
  context: z.string().trim().max(300).optional(),
});

export const keyQuotesOutputSchema = z.object({
  quotes: z.array(quoteItemSchema).min(1).max(12),
  verificationNote: z.string().trim().max(300),
});

export const videoClipIdeaSchema = z.object({
  title: nonEmptyString(4, 100).optional(),
  hook: nonEmptyString(5, 220),
  angle: nonEmptyString(5, 300),
  excerptAnchor: nonEmptyString(8, 300).optional(),
  startTimestamp: z.string().trim().max(16).optional(),
  endTimestamp: z.string().trim().max(16).optional(),
  estimatedDurationSeconds: z.number().int().min(10).max(180),
  editingNote: z.string().trim().max(300).optional(),
});

export const videoClipIdeasOutputSchema = z.object({
  ideas: z.array(videoClipIdeaSchema).min(1).max(10),
  creativeNote: z.string().trim().max(300),
});

export type GenerationTaskType = z.infer<typeof generationTaskTypeSchema>;
export type ContentOutputType = z.infer<typeof contentOutputTypeSchema>;
export type ContentTone = z.infer<typeof contentToneSchema>;
export type SocialPlatform = z.infer<typeof socialPlatformSchema>;
export type GenerateContentRequest = z.infer<
  typeof generateContentRequestSchema
>;
export type TranscriptGenerationRequest = z.infer<
  typeof transcriptGenerationRequestSchema
>;
export type SummaryOutput = z.infer<typeof summaryOutputSchema>;
export type YouTubeTitleOption = z.infer<typeof youtubeTitleOptionSchema>;
export type YouTubeTitlesOutput = z.infer<typeof youtubeTitlesOutputSchema>;
export type YouTubeDescriptionOutput = z.infer<
  typeof youtubeDescriptionOutputSchema
>;
export type YouTubePackageOutput = z.infer<typeof youtubePackageOutputSchema>;
export type SocialCaptionItem = z.infer<typeof socialCaptionItemSchema>;
export type SocialCaptionsOutput = z.infer<typeof socialCaptionsOutputSchema>;
export type QuoteItem = z.infer<typeof quoteItemSchema>;
export type KeyQuotesOutput = z.infer<typeof keyQuotesOutputSchema>;
export type VideoClipIdea = z.infer<typeof videoClipIdeaSchema>;
export type VideoClipIdeasOutput = z.infer<typeof videoClipIdeasOutputSchema>;

export const generationTokenUsageSchema = z.object({
  promptTokens: z.number().int().nonnegative().optional(),
  candidatesTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
});

const OUTPUT_SCHEMA_BY_TASK = {
  summary: summaryOutputSchema,
  youtube_titles: youtubeTitlesOutputSchema,
  youtube_description: youtubeDescriptionOutputSchema,
  social_captions: socialCaptionsOutputSchema,
  key_quotes: keyQuotesOutputSchema,
  video_clip_ideas: videoClipIdeasOutputSchema,
} as const;

export const saveGeneratedAssetSchema = z
  .object({
    episodeId: objectIdSchema,
    transcriptId: objectIdSchema.optional(),
    generationType: generationTaskTypeSchema,
    model: nonEmptyString(1, 120),
    tone: contentToneSchema.default("professional"),
    targetAudience: z.string().trim().max(160).optional(),
    platforms: z.array(socialPlatformSchema).min(1).max(4).optional(),
    additionalInstructions: z.string().trim().max(500).optional(),
    usage: generationTokenUsageSchema.optional(),
    data: z.unknown(),
  })
  .superRefine((value, ctx) => {
    const schema = OUTPUT_SCHEMA_BY_TASK[value.generationType];
    const parsed = schema.safeParse(value.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["data", ...issue.path],
          message: issue.message,
        });
      }
    }
  });

export type SaveGeneratedAssetInput = z.infer<typeof saveGeneratedAssetSchema>;

export interface GenerationOutputMap {
  summary: SummaryOutput;
  youtube_titles: YouTubeTitlesOutput;
  youtube_description: YouTubeDescriptionOutput;
  social_captions: SocialCaptionsOutput;
  key_quotes: KeyQuotesOutput;
  video_clip_ideas: VideoClipIdeasOutput;
}

export type GenerationOutputData = GenerationOutputMap[GenerationTaskType];

export interface GenerationTokenUsage {
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
}

export interface GenerationSuccessPayload<
  T extends GenerationTaskType = GenerationTaskType,
> {
  generationType: T;
  model: string;
  generatedAt: string;
  usage?: GenerationTokenUsage;
  data: GenerationOutputMap[T];
}

export type GenerationStreamEvent =
  | {
      type: "start";
      generationType: GenerationTaskType;
      model: string;
    }
  | {
      type: "chunk";
      text: string;
      totalLength: number;
    }
  | ({
      type: "result";
    } & GenerationSuccessPayload)
  | {
      type: "error";
      code: string;
      message: string;
      retryable: boolean;
      setupGuide?: string;
    };
