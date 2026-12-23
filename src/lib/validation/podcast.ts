import { z } from "zod";

import { nonEmptyString, objectIdSchema, tagsSchema } from "./common";

export const episodeStatusSchema = z.enum([
  "draft",
  "transcribed",
  "indexed",
  "published",
]);

const optionalUrlSchema = z
  .string()
  .trim()
  .url("Expected a valid URL")
  .or(z.literal(""))
  .transform((val) => (val === "" ? undefined : val))
  .optional();

export const createPodcastSchema = z.object({
  title: nonEmptyString(2, 140),
  description: z.string().trim().max(1000).optional(),
  hostName: nonEmptyString(2, 100),
  category: z.string().trim().max(80).optional(),
  language: z.string().trim().min(2).max(16).default("en"),
  rssFeedUrl: optionalUrlSchema,
  tags: tagsSchema,
});

export const updatePodcastSchema = z
  .object({
    title: nonEmptyString(2, 140).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    hostName: nonEmptyString(2, 100).optional(),
    category: z.string().trim().max(80).nullable().optional(),
    language: z.string().trim().min(2).max(16).optional(),
    rssFeedUrl: z
      .string()
      .trim()
      .url("Expected a valid URL")
      .or(z.literal(""))
      .nullable()
      .transform((val) => (val === "" ? null : val))
      .optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export const createEpisodeSchema = z.object({
  podcastId: objectIdSchema,
  title: nonEmptyString(2, 180),
  episodeNumber: z.coerce.number().int().positive().optional(),
  seasonNumber: z.coerce.number().int().positive().optional(),
  description: z.string().trim().max(2000).optional(),
  durationSeconds: z.coerce.number().int().positive().max(86400).optional(),
  publishedAt: z.coerce.date().optional(),
  sourceUrl: optionalUrlSchema,
  status: episodeStatusSchema.default("draft"),
  tags: tagsSchema,
});

export const updateEpisodeSchema = z
  .object({
    podcastId: objectIdSchema.optional(),
    title: nonEmptyString(2, 180).optional(),
    episodeNumber: z.coerce.number().int().positive().nullable().optional(),
    seasonNumber: z.coerce.number().int().positive().nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    durationSeconds: z.coerce
      .number()
      .int()
      .positive()
      .max(86400)
      .nullable()
      .optional(),
    publishedAt: z.coerce.date().nullable().optional(),
    sourceUrl: z
      .string()
      .trim()
      .url("Expected a valid URL")
      .or(z.literal(""))
      .nullable()
      .transform((val) => (val === "" ? null : val))
      .optional(),
    status: episodeStatusSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

export type EpisodeStatus = z.infer<typeof episodeStatusSchema>;
export type CreatePodcastInput = z.infer<typeof createPodcastSchema>;
export type UpdatePodcastInput = z.infer<typeof updatePodcastSchema>;
export type CreateEpisodeInput = z.infer<typeof createEpisodeSchema>;
export type UpdateEpisodeInput = z.infer<typeof updateEpisodeSchema>;
