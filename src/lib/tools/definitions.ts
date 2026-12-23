import "server-only";

import type { FunctionDeclaration } from "@google/genai";
import { ObjectId, type Db } from "mongodb";
import { z } from "zod";

import { embedSearchQuery } from "@/lib/ai/embeddings";
import { zodToGeminiJsonSchema } from "@/lib/ai/schema";
import { getServerEnv } from "@/lib/config/env";
import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import {
  parseObjectId,
  type EpisodeDocument,
  type GeneratedAssetDocument,
  type PodcastDocument,
  type TranscriptChunkDocument,
  type TranscriptDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import { searchTranscriptChunksByVector } from "@/lib/db/repositories/chunks";
import {
  assertDocumentOwnership,
  enforceScopeConstraints,
  ToolSecurityError,
  type ToolExecutionContext,
} from "@/lib/tools/auth";
import {
  getEpisodeDetailsArgsSchema,
  getTranscriptExcerptArgsSchema,
  searchEpisodesArgsSchema,
  searchTranscriptArgsSchema,
  type ApprovedToolName,
  type AssistantSourceExcerpt,
  type GetEpisodeDetailsArgs,
  type GetTranscriptExcerptArgs,
  type SearchEpisodesArgs,
  type SearchTranscriptArgs,
} from "@/lib/validation/tools";

export interface ApprovedToolExecutionResult {
  output: Record<string, unknown>;
  summary: string;
  sources?: AssistantSourceExcerpt[];
}

export interface ApprovedToolDefinition<TArgs = unknown> {
  name: ApprovedToolName;
  description: string;
  argsSchema: z.ZodType<TArgs>;
  execute: (
    args: TArgs,
    context: ToolExecutionContext
  ) => Promise<ApprovedToolExecutionResult>;
}

async function resolveDb(context: ToolExecutionContext): Promise<Db> {
  return context.db ?? (await getInitializedDatabase());
}

/**
 * Escapes user input for safe case-insensitive substring matching without regex injection.
 */
function matchesQuery(text: string | undefined, needleLower: string): boolean {
  if (!text) return false;
  return text.toLowerCase().includes(needleLower);
}

const searchEpisodesTool: ApprovedToolDefinition<SearchEpisodesArgs> = {
  name: "searchEpisodes",
  description:
    "Search saved podcast episodes by optional keyword query, podcastId, or status. Returns concise metadata (no full transcripts).",
  argsSchema: searchEpisodesArgsSchema,
  async execute(args, context) {
    const scoped = enforceScopeConstraints(
      { podcastId: args.podcastId },
      context
    );
    const db = await resolveDb(context);

    const filter: Record<string, unknown> = {};
    if (scoped.podcastId) {
      filter.podcastId = parseObjectId(scoped.podcastId, "podcastId");
    }
    if (scoped.episodeId) {
      filter._id = parseObjectId(scoped.episodeId, "episodeId");
    }
    if (args.status) {
      filter.status = args.status;
    }
    if (context.ownerId !== undefined) {
      filter.ownerId = context.ownerId;
    }

    const rawEpisodes = await db
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    const needle = args.query?.trim().toLowerCase();
    const matched = needle
      ? rawEpisodes.filter(
          (ep) =>
            matchesQuery(ep.title, needle) ||
            matchesQuery(ep.description, needle) ||
            (ep.tags ?? []).some((tag) => matchesQuery(tag, needle))
        )
      : rawEpisodes;

    const sliced = matched.slice(0, args.limit);
    const episodeIds = sliced.map((e) => e._id);
    const podcastIds = [
      ...new Map(
        sliced.map((e) => [e.podcastId.toHexString(), e.podcastId])
      ).values(),
    ];

    const [podcasts, transcripts, assets] =
      sliced.length > 0
        ? await Promise.all([
            db
              .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
              .find({ _id: { $in: podcastIds } }, { projection: { title: 1 } })
              .toArray(),
            db
              .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
              .find(
                { episodeId: { $in: episodeIds } },
                { projection: { episodeId: 1, indexingStatus: 1 } }
              )
              .toArray(),
            db
              .collection<GeneratedAssetDocument>(
                MONGODB_COLLECTIONS.generatedAssets
              )
              .find(
                { episodeId: { $in: episodeIds } },
                { projection: { episodeId: 1 } }
              )
              .toArray(),
          ])
        : [[], [], []];

    const podcastTitles = new Map(
      podcasts.map((p) => [p._id.toHexString(), p.title])
    );
    const transcriptMap = new Map(
      transcripts.map((t) => [t.episodeId.toHexString(), t])
    );
    const assetCounts = new Map<string, number>();
    for (const asset of assets) {
      const key = asset.episodeId.toHexString();
      assetCounts.set(key, (assetCounts.get(key) ?? 0) + 1);
    }

    const episodes = sliced.map((ep) => {
      const id = ep._id.toHexString();
      const tr = transcriptMap.get(id);
      return {
        episodeId: id,
        podcastId: ep.podcastId.toHexString(),
        podcastTitle: podcastTitles.get(ep.podcastId.toHexString()) ?? null,
        title: ep.title,
        episodeNumber: ep.episodeNumber ?? null,
        seasonNumber: ep.seasonNumber ?? null,
        status: ep.status,
        hasTranscript: Boolean(tr),
        transcriptIndexed: tr?.indexingStatus === "indexed",
        savedAssetCount: assetCounts.get(id) ?? 0,
      };
    });

    return {
      output: {
        totalMatched: matched.length,
        episodes,
      },
      summary: `Found ${episodes.length} episode(s)`,
    };
  },
};

const getEpisodeDetailsTool: ApprovedToolDefinition<GetEpisodeDetailsArgs> = {
  name: "getEpisodeDetails",
  description:
    "Retrieve detailed metadata about one specific episode, including its podcast name, transcript stats, and saved generated content types.",
  argsSchema: getEpisodeDetailsArgsSchema,
  async execute(args, context) {
    const scoped = enforceScopeConstraints(
      { episodeId: args.episodeId },
      context
    );
    const db = await resolveDb(context);
    const episodeObjectId = parseObjectId(
      scoped.episodeId ?? args.episodeId,
      "episodeId"
    );

    const episode = await db
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .findOne({ _id: episodeObjectId });

    if (!episode) {
      return {
        output: { found: false, message: "Episode not found." },
        summary: "Episode not found",
      };
    }

    assertDocumentOwnership(episode, context);
    if (
      context.scope?.podcastId &&
      episode.podcastId.toHexString() !== context.scope.podcastId
    ) {
      throw new ToolSecurityError(
        "SCOPE_VIOLATION",
        "Episode belongs to a podcast outside the authorized scope."
      );
    }

    const [podcast, transcript, assets] = await Promise.all([
      db
        .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
        .findOne(
          { _id: episode.podcastId },
          { projection: { title: 1, hostName: 1, ownerId: 1 } }
        ),
      db
        .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
        .findOne(
          { episodeId: episodeObjectId },
          {
            projection: {
              sourceFormat: 1,
              wordCount: 1,
              hasTimestamps: 1,
              speakerLabelsIncluded: 1,
              indexingStatus: 1,
              chunkCount: 1,
              ownerId: 1,
            },
          }
        ),
      db
        .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
        .find(
          { episodeId: episodeObjectId },
          { projection: { generationType: 1, model: 1, createdAt: 1 } }
        )
        .toArray(),
    ]);

    return {
      output: {
        found: true,
        episode: {
          episodeId: episode._id.toHexString(),
          title: episode.title,
          podcastId: episode.podcastId.toHexString(),
          podcastTitle: podcast?.title ?? null,
          hostName: podcast?.hostName ?? null,
          episodeNumber: episode.episodeNumber ?? null,
          seasonNumber: episode.seasonNumber ?? null,
          description: episode.description ?? null,
          durationSeconds: episode.durationSeconds ?? null,
          status: episode.status,
          tags: episode.tags ?? [],
          transcript: transcript
            ? {
                transcriptId: transcript._id.toHexString(),
                sourceFormat: transcript.sourceFormat,
                wordCount: transcript.wordCount,
                hasTimestamps: transcript.hasTimestamps,
                speakerLabelsIncluded: transcript.speakerLabelsIncluded,
                indexingStatus: transcript.indexingStatus ?? "pending",
                chunkCount: transcript.chunkCount ?? 0,
              }
            : null,
          savedAssets: assets.map((a) => ({
            generationType: a.generationType,
            model: a.model,
            createdAt: a.createdAt.toISOString(),
          })),
        },
      },
      summary: `Loaded details for "${episode.title}"`,
    };
  },
};

const searchTranscriptTool: ApprovedToolDefinition<SearchTranscriptArgs> = {
  name: "searchTranscript",
  description:
    "Semantically search indexed podcast transcript chunks using vector embeddings. Use this to find evidence, quotes, or topics inside episodes.",
  argsSchema: searchTranscriptArgsSchema,
  async execute(args, context) {
    const scoped = enforceScopeConstraints(
      { podcastId: args.podcastId, episodeId: args.episodeId },
      context
    );

    const embedding = context.embedFn
      ? await context.embedFn(args.query)
      : await embedSearchQuery(args.query);

    const searchOpts = {
      vectorIndexName: getServerEnv().MONGODB_VECTOR_INDEX_NAME,
      ownerId: context.ownerId,
      podcastId: scoped.podcastId,
      episodeId: scoped.episodeId,
      limit: args.limit,
      minScore: args.minScore,
    };

    const rawHits = context.searchFn
      ? await context.searchFn(embedding.vector, searchOpts)
      : await searchTranscriptChunksByVector(
          embedding.vector,
          searchOpts,
          context.db
        );

    // Strip any unsafe fields & cap excerpt size
    const excerpts: AssistantSourceExcerpt[] = rawHits.map((hit) => ({
      chunkId: hit.chunkId,
      episodeId: hit.episodeId,
      ...(hit.episodeTitle ? { episodeTitle: hit.episodeTitle } : {}),
      podcastId: hit.podcastId,
      ...(hit.podcastTitle ? { podcastTitle: hit.podcastTitle } : {}),
      chunkIndex: hit.chunkIndex,
      text: hit.text.slice(0, 1200),
      score: hit.score,
      ...(hit.startTimestamp ? { startTimestamp: hit.startTimestamp } : {}),
      ...(hit.endTimestamp ? { endTimestamp: hit.endTimestamp } : {}),
      ...(hit.speaker ? { speaker: hit.speaker } : {}),
    }));

    return {
      output: {
        query: args.query,
        matchCount: excerpts.length,
        matches: excerpts,
      },
      summary: `Found ${excerpts.length} transcript excerpt(s)`,
      sources: excerpts,
    };
  },
};

const getTranscriptExcerptTool: ApprovedToolDefinition<GetTranscriptExcerptArgs> =
  {
    name: "getTranscriptExcerpt",
    description:
      "Retrieve a specific transcript excerpt and its metadata (timestamp, speaker, chunk index) by episodeId and either chunkId or chunkIndex.",
    argsSchema: getTranscriptExcerptArgsSchema,
    async execute(args, context) {
      const scoped = enforceScopeConstraints(
        { episodeId: args.episodeId },
        context
      );
      const db = await resolveDb(context);
      const episodeObjectId = parseObjectId(
        scoped.episodeId ?? args.episodeId,
        "episodeId"
      );

      const episode = await db
        .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
        .findOne(
          { _id: episodeObjectId },
          { projection: { title: 1, podcastId: 1, ownerId: 1 } }
        );

      if (!episode) {
        return {
          output: { found: false, message: "Episode not found." },
          summary: "Episode not found",
        };
      }

      assertDocumentOwnership(episode, context);
      if (
        context.scope?.podcastId &&
        episode.podcastId.toHexString() !== context.scope.podcastId
      ) {
        throw new ToolSecurityError(
          "SCOPE_VIOLATION",
          "Transcript excerpt belongs to a podcast outside the authorized scope."
        );
      }

      const chunkFilter: Record<string, unknown> = {
        episodeId: episodeObjectId,
      };
      if (args.chunkId) {
        chunkFilter.chunkId = args.chunkId;
      } else if (args.chunkIndex !== undefined) {
        chunkFilter.chunkIndex = args.chunkIndex;
      }

      const chunk = await db
        .collection<TranscriptChunkDocument>(
          MONGODB_COLLECTIONS.transcriptChunks
        )
        .findOne(chunkFilter);

      if (!chunk) {
        return {
          output: { found: false, message: "Transcript excerpt not found." },
          summary: "Excerpt not found",
        };
      }

      assertDocumentOwnership(chunk, context);

      const podcast = await db
        .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
        .findOne(
          { _id: episode.podcastId },
          { projection: { title: 1 } }
        );

      const excerpt: AssistantSourceExcerpt = {
        chunkId: chunk.chunkId,
        episodeId: episode._id.toHexString(),
        episodeTitle: episode.title,
        podcastId: episode.podcastId.toHexString(),
        ...(podcast?.title ? { podcastTitle: podcast.title } : {}),
        chunkIndex: chunk.chunkIndex,
        text: chunk.text.slice(0, 2000),
        ...(chunk.startTimestamp ? { startTimestamp: chunk.startTimestamp } : {}),
        ...(chunk.endTimestamp ? { endTimestamp: chunk.endTimestamp } : {}),
        ...(chunk.speaker ? { speaker: chunk.speaker } : {}),
      };

      return {
        output: { found: true, excerpt },
        summary: `Retrieved chunk #${chunk.chunkIndex + 1} from "${episode.title}"`,
        sources: [excerpt],
      };
    },
  };

// Explicit static registry — never dynamic property lookup or eval.
export const APPROVED_TOOL_REGISTRY: ReadonlyMap<
  ApprovedToolName,
  ApprovedToolDefinition
> = new Map<ApprovedToolName, ApprovedToolDefinition>([
  [searchEpisodesTool.name, searchEpisodesTool as ApprovedToolDefinition],
  [getEpisodeDetailsTool.name, getEpisodeDetailsTool as ApprovedToolDefinition],
  [searchTranscriptTool.name, searchTranscriptTool as ApprovedToolDefinition],
  [
    getTranscriptExcerptTool.name,
    getTranscriptExcerptTool as ApprovedToolDefinition,
  ],
]);

/**
 * Generates official `@google/genai` FunctionDeclarations strictly from our
 * allowlisted tools and their Zod schemas (single source of truth).
 */
export function getGeminiToolDeclarations(): FunctionDeclaration[] {
  const declarations: FunctionDeclaration[] = [];
  for (const tool of APPROVED_TOOL_REGISTRY.values()) {
    declarations.push({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: zodToGeminiJsonSchema(tool.argsSchema),
    });
  }
  return declarations;
}

export function isValidObjectIdHex(value: string): boolean {
  return ObjectId.isValid(value) && String(new ObjectId(value)) === value.toLowerCase();
}
