import { ObjectId } from "mongodb";

import { DatabaseError } from "@/lib/db/errors";
import type {
  ContentTone,
  EpisodeStatus,
  GenerationOutputData,
  GenerationTaskType,
  GenerationTokenUsage,
  SocialPlatform,
  TranscriptSourceFormat,
} from "@/lib/validation";

/**
 * MongoDB document shapes (server-side).
 * `ownerId` is reserved as an optional field for future authentication / multi-tenancy.
 */
export interface PodcastDocument {
  _id: ObjectId;
  ownerId?: string;
  title: string;
  description?: string;
  hostName: string;
  category?: string;
  language: string;
  rssFeedUrl?: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface EpisodeDocument {
  _id: ObjectId;
  podcastId: ObjectId;
  ownerId?: string;
  title: string;
  episodeNumber?: number;
  seasonNumber?: number;
  description?: string;
  durationSeconds?: number;
  publishedAt?: Date;
  sourceUrl?: string;
  status: EpisodeStatus;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

export type TranscriptIndexingStatus =
  | "pending"
  | "indexing"
  | "indexed"
  | "failed";

export interface TranscriptDocument {
  _id: ObjectId;
  episodeId: ObjectId;
  podcastId: ObjectId;
  ownerId?: string;
  sourceFormat: TranscriptSourceFormat;
  originalFilename?: string;
  rawText: string;
  hasTimestamps: boolean;
  speakerLabelsIncluded: boolean;
  language: string;
  wordCount: number;
  charCount: number;
  indexingStatus?: TranscriptIndexingStatus;
  transcriptHash?: string;
  chunkCount?: number;
  embeddingModel?: string;
  embeddingDimensions?: number;
  indexedAt?: Date;
  indexingError?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TranscriptChunkDocument {
  _id: ObjectId;
  chunkId: string;
  transcriptId: ObjectId;
  episodeId: ObjectId;
  podcastId: ObjectId;
  ownerId?: string;
  chunkIndex: number;
  text: string;
  contentHash: string;
  transcriptHash: string;
  embedding: number[];
  embeddingModel: string;
  embeddingDimensions: number;
  startSeconds?: number;
  endSeconds?: number;
  startTimestamp?: string;
  endTimestamp?: string;
  speaker?: string;
  tokenCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface GeneratedAssetDocument {
  _id: ObjectId;
  podcastId: ObjectId;
  episodeId: ObjectId;
  transcriptId?: ObjectId;
  ownerId?: string;
  generationType: GenerationTaskType;
  model: string;
  tone: ContentTone;
  targetAudience?: string;
  platforms?: SocialPlatform[];
  additionalInstructions?: string;
  usage?: GenerationTokenUsage;
  data: GenerationOutputData;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Serialized DTO shapes returned by API routes and Server Components.
 */
export interface PodcastDto {
  id: string;
  title: string;
  description?: string;
  hostName: string;
  category?: string;
  language: string;
  rssFeedUrl?: string;
  tags: string[];
  episodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EpisodeDto {
  id: string;
  podcastId: string;
  podcastTitle?: string;
  title: string;
  episodeNumber?: number;
  seasonNumber?: number;
  description?: string;
  durationSeconds?: number;
  publishedAt?: string;
  sourceUrl?: string;
  status: EpisodeStatus;
  tags: string[];
  hasTranscript: boolean;
  transcriptId?: string;
  generatedAssetCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptDto {
  id: string;
  episodeId: string;
  episodeTitle?: string;
  podcastId: string;
  podcastTitle?: string;
  sourceFormat: TranscriptSourceFormat;
  originalFilename?: string;
  rawText: string;
  hasTimestamps: boolean;
  speakerLabelsIncluded: boolean;
  language: string;
  wordCount: number;
  charCount: number;
  indexingStatus: TranscriptIndexingStatus;
  chunkCount: number;
  embeddingModel?: string;
  embeddingDimensions?: number;
  indexedAt?: string;
  indexingError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SearchResultDto {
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
  embeddingModel: string;
}

export interface GeneratedAssetDto {
  id: string;
  podcastId: string;
  episodeId: string;
  episodeTitle?: string;
  transcriptId?: string;
  generationType: GenerationTaskType;
  model: string;
  tone: ContentTone;
  targetAudience?: string;
  platforms?: SocialPlatform[];
  additionalInstructions?: string;
  usage?: GenerationTokenUsage;
  data: GenerationOutputData;
  createdAt: string;
  updatedAt: string;
}

export interface OverviewStatsDto {
  podcasts: number;
  episodes: number;
  transcripts: number;
  generatedAssets: number;
}

export function parseObjectId(id: string, fieldName = "id"): ObjectId {
  if (!ObjectId.isValid(id) || String(new ObjectId(id)) !== id.toLowerCase()) {
    throw new DatabaseError({
      code: "INVALID_ID",
      status: 400,
      message: `Invalid ${fieldName}. Expected a 24-character ObjectId.`,
    });
  }
  return new ObjectId(id);
}

export function serializePodcast(
  doc: PodcastDocument,
  episodeCount = 0
): PodcastDto {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    ...(doc.description ? { description: doc.description } : {}),
    hostName: doc.hostName,
    ...(doc.category ? { category: doc.category } : {}),
    language: doc.language,
    ...(doc.rssFeedUrl ? { rssFeedUrl: doc.rssFeedUrl } : {}),
    tags: doc.tags ?? [],
    episodeCount,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeEpisode(
  doc: EpisodeDocument,
  meta?: {
    podcastTitle?: string;
    hasTranscript?: boolean;
    transcriptId?: string;
    generatedAssetCount?: number;
  }
): EpisodeDto {
  return {
    id: doc._id.toHexString(),
    podcastId: doc.podcastId.toHexString(),
    ...(meta?.podcastTitle ? { podcastTitle: meta.podcastTitle } : {}),
    title: doc.title,
    ...(doc.episodeNumber !== undefined
      ? { episodeNumber: doc.episodeNumber }
      : {}),
    ...(doc.seasonNumber !== undefined
      ? { seasonNumber: doc.seasonNumber }
      : {}),
    ...(doc.description ? { description: doc.description } : {}),
    ...(doc.durationSeconds !== undefined
      ? { durationSeconds: doc.durationSeconds }
      : {}),
    ...(doc.publishedAt ? { publishedAt: doc.publishedAt.toISOString() } : {}),
    ...(doc.sourceUrl ? { sourceUrl: doc.sourceUrl } : {}),
    status: doc.status,
    tags: doc.tags ?? [],
    hasTranscript: meta?.hasTranscript ?? false,
    ...(meta?.transcriptId ? { transcriptId: meta.transcriptId } : {}),
    generatedAssetCount: meta?.generatedAssetCount ?? 0,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeTranscript(
  doc: TranscriptDocument,
  meta?: {
    episodeTitle?: string;
    podcastTitle?: string;
  }
): TranscriptDto {
  return {
    id: doc._id.toHexString(),
    episodeId: doc.episodeId.toHexString(),
    ...(meta?.episodeTitle ? { episodeTitle: meta.episodeTitle } : {}),
    podcastId: doc.podcastId.toHexString(),
    ...(meta?.podcastTitle ? { podcastTitle: meta.podcastTitle } : {}),
    sourceFormat: doc.sourceFormat,
    ...(doc.originalFilename ? { originalFilename: doc.originalFilename } : {}),
    rawText: doc.rawText,
    hasTimestamps: doc.hasTimestamps,
    speakerLabelsIncluded: doc.speakerLabelsIncluded,
    language: doc.language,
    wordCount: doc.wordCount,
    charCount: doc.charCount,
    indexingStatus: doc.indexingStatus ?? "pending",
    chunkCount: doc.chunkCount ?? 0,
    ...(doc.embeddingModel ? { embeddingModel: doc.embeddingModel } : {}),
    ...(doc.embeddingDimensions !== undefined
      ? { embeddingDimensions: doc.embeddingDimensions }
      : {}),
    ...(doc.indexedAt ? { indexedAt: doc.indexedAt.toISOString() } : {}),
    ...(doc.indexingError ? { indexingError: doc.indexingError } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeGeneratedAsset(
  doc: GeneratedAssetDocument,
  meta?: { episodeTitle?: string }
): GeneratedAssetDto {
  return {
    id: doc._id.toHexString(),
    podcastId: doc.podcastId.toHexString(),
    episodeId: doc.episodeId.toHexString(),
    ...(meta?.episodeTitle ? { episodeTitle: meta.episodeTitle } : {}),
    ...(doc.transcriptId
      ? { transcriptId: doc.transcriptId.toHexString() }
      : {}),
    generationType: doc.generationType,
    model: doc.model,
    tone: doc.tone,
    ...(doc.targetAudience ? { targetAudience: doc.targetAudience } : {}),
    ...(doc.platforms ? { platforms: doc.platforms } : {}),
    ...(doc.additionalInstructions
      ? { additionalInstructions: doc.additionalInstructions }
      : {}),
    ...(doc.usage ? { usage: doc.usage } : {}),
    data: doc.data,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}
