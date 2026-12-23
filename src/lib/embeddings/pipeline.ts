import "server-only";

import type { Db } from "mongodb";

import {
  embedDocumentTexts,
  embedSearchQuery,
  getGeminiEmbeddingConfig,
  type EmbedTextOptions,
} from "@/lib/ai/embeddings";
import { scrubSecrets } from "@/lib/ai/errors";
import { getServerEnv } from "@/lib/config/env";
import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { DatabaseError } from "@/lib/db/errors";
import {
  parseObjectId,
  type EpisodeDocument,
  type SearchResultDto,
  type TranscriptChunkDocument,
  type TranscriptDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import {
  searchTranscriptChunksByVector,
  type VectorSearchQueryOptions,
} from "@/lib/db/repositories/chunks";
import { chunkTranscript } from "@/lib/embeddings/chunking";
import type { TranscriptSearchInput } from "@/lib/validation";

export interface IndexTranscriptResult {
  transcriptId: string;
  episodeId: string;
  podcastId: string;
  status: "indexed" | "skipped";
  reason?: "already_indexed";
  transcriptHash: string;
  chunkCount: number;
  embeddedChunks: number;
  reusedChunks: number;
  embeddingModel: string;
  embeddingDimensions: number;
  indexedAt: string;
}

export interface IndexTranscriptParams {
  force?: boolean;
  ownerId?: string;
  chunkSizeChars?: number;
  chunkOverlapChars?: number;
  db?: Db;
  embedOptions?: EmbedTextOptions;
}

/**
 * Reliable, idempotent transcript embedding & indexing workflow:
 * 1. Retrieves saved transcript from MongoDB.
 * 2. Normalizes & chunks text along sentence/segment boundaries with overlap.
 * 3. Skips duplicate work when transcript hash + model + dimensions match (unless `force`).
 * 4. Reuses existing embeddings for unchanged chunks (`contentHash` match).
 * 5. Embeds ALL new chunks FIRST before replacing old chunks (failed runs keep previous index intact).
 * 6. Records indexing status, timestamps, and scrubbed errors for clean recovery.
 */
export async function indexTranscript(
  transcriptId: string,
  params?: IndexTranscriptParams
): Promise<IndexTranscriptResult> {
  const database = params?.db ?? (await getInitializedDatabase());
  const transcriptObjectId = parseObjectId(transcriptId, "transcriptId");

  const transcriptsCol = database.collection<TranscriptDocument>(
    MONGODB_COLLECTIONS.transcripts
  );
  const chunksCol = database.collection<TranscriptChunkDocument>(
    MONGODB_COLLECTIONS.transcriptChunks
  );
  const episodesCol = database.collection<EpisodeDocument>(
    MONGODB_COLLECTIONS.episodes
  );

  const transcript = await transcriptsCol.findOne(
    params?.ownerId
      ? { _id: transcriptObjectId, ownerId: params.ownerId }
      : { _id: transcriptObjectId }
  );
  if (!transcript) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Transcript not found.",
    });
  }

  const embedConfig = {
    model: params?.embedOptions?.model ?? getGeminiEmbeddingConfig().model,
    dimensions:
      params?.embedOptions?.dimensions ?? getGeminiEmbeddingConfig().dimensions,
  };

  const chunked = chunkTranscript(transcript.rawText, transcript.sourceFormat, {
    episodeId: transcript.episodeId.toHexString(),
    chunkSizeChars: params?.chunkSizeChars,
    chunkOverlapChars: params?.chunkOverlapChars,
  });

  if (chunked.chunks.length === 0) {
    throw new DatabaseError({
      code: "INVALID_INPUT",
      status: 400,
      message: "Transcript contains no indexable text after normalization.",
    });
  }

  // Duplicate prevention / changed-transcript detection
  if (
    !params?.force &&
    transcript.indexingStatus === "indexed" &&
    transcript.transcriptHash === chunked.transcriptHash &&
    transcript.embeddingModel === embedConfig.model &&
    transcript.embeddingDimensions === embedConfig.dimensions &&
    (transcript.chunkCount ?? 0) === chunked.chunks.length
  ) {
    return {
      transcriptId: transcript._id.toHexString(),
      episodeId: transcript.episodeId.toHexString(),
      podcastId: transcript.podcastId.toHexString(),
      status: "skipped",
      reason: "already_indexed",
      transcriptHash: chunked.transcriptHash,
      chunkCount: transcript.chunkCount ?? chunked.chunks.length,
      embeddedChunks: 0,
      reusedChunks: transcript.chunkCount ?? chunked.chunks.length,
      embeddingModel: embedConfig.model,
      embeddingDimensions: embedConfig.dimensions,
      indexedAt: (transcript.indexedAt ?? transcript.updatedAt).toISOString(),
    };
  }

  const startedAt = new Date();
  await transcriptsCol.updateOne(
    { _id: transcriptObjectId },
    {
      $set: { indexingStatus: "indexing", updatedAt: startedAt },
      $unset: { indexingError: "" },
    }
  );

  try {
    // Reuse embeddings for any chunk whose contentHash + model + dims match existing records.
    const existingChunks = await chunksCol
      .find({ transcriptId: transcriptObjectId })
      .toArray();
    const reusableEmbeddings = new Map<string, number[]>();
    for (const chunk of existingChunks) {
      if (
        chunk.embeddingModel === embedConfig.model &&
        chunk.embeddingDimensions === embedConfig.dimensions &&
        Array.isArray(chunk.embedding) &&
        chunk.embedding.length === embedConfig.dimensions
      ) {
        reusableEmbeddings.set(chunk.contentHash, chunk.embedding);
      }
    }

    const missingIndices: number[] = [];
    const missingTexts: string[] = [];
    const resolvedVectors: (number[] | null)[] = chunked.chunks.map(
      (draft, idx) => {
        const cached = reusableEmbeddings.get(draft.contentHash);
        if (cached && !params?.force) {
          return cached;
        }
        missingIndices.push(idx);
        missingTexts.push(draft.text);
        return null;
      }
    );

    if (missingTexts.length > 0) {
      const embedded = await embedDocumentTexts(missingTexts, {
        ...params?.embedOptions,
        model: embedConfig.model,
        dimensions: embedConfig.dimensions,
        taskType: "RETRIEVAL_DOCUMENT",
      });

      for (let i = 0; i < missingIndices.length; i += 1) {
        resolvedVectors[missingIndices[i]] = embedded.vectors[i];
      }
    }

    const now = new Date();
    const nextChunkDocs: Omit<TranscriptChunkDocument, "_id">[] =
      chunked.chunks.map((draft, idx) => ({
        chunkId: draft.chunkId,
        transcriptId: transcript._id,
        episodeId: transcript.episodeId,
        podcastId: transcript.podcastId,
        ...(transcript.ownerId ? { ownerId: transcript.ownerId } : {}),
        chunkIndex: draft.chunkIndex,
        text: draft.text,
        contentHash: draft.contentHash,
        transcriptHash: chunked.transcriptHash,
        embedding: resolvedVectors[idx] as number[],
        embeddingModel: embedConfig.model,
        embeddingDimensions: embedConfig.dimensions,
        ...(draft.startSeconds !== undefined
          ? { startSeconds: draft.startSeconds }
          : {}),
        ...(draft.endSeconds !== undefined
          ? { endSeconds: draft.endSeconds }
          : {}),
        ...(draft.startTimestamp ? { startTimestamp: draft.startTimestamp } : {}),
        ...(draft.endTimestamp ? { endTimestamp: draft.endTimestamp } : {}),
        ...(draft.speaker ? { speaker: draft.speaker } : {}),
        tokenCount: draft.tokenCount,
        createdAt: now,
        updatedAt: now,
      }));

    // Safe replacement: all embeddings succeeded BEFORE deleting outdated chunks.
    await chunksCol.deleteMany({ transcriptId: transcriptObjectId });
    await database
      .collection<Omit<TranscriptChunkDocument, "_id">>(
        MONGODB_COLLECTIONS.transcriptChunks
      )
      .insertMany(nextChunkDocs);

    await transcriptsCol.updateOne(
      { _id: transcriptObjectId },
      {
        $set: {
          indexingStatus: "indexed",
          transcriptHash: chunked.transcriptHash,
          chunkCount: nextChunkDocs.length,
          embeddingModel: embedConfig.model,
          embeddingDimensions: embedConfig.dimensions,
          indexedAt: now,
          updatedAt: now,
        },
        $unset: { indexingError: "" },
      }
    );

    // Promote draft/transcribed episodes to "indexed" (never downgrade "published").
    await episodesCol.updateOne(
      {
        _id: transcript.episodeId,
        status: { $in: ["draft", "transcribed"] },
      },
      { $set: { status: "indexed", updatedAt: now } }
    );

    return {
      transcriptId: transcript._id.toHexString(),
      episodeId: transcript.episodeId.toHexString(),
      podcastId: transcript.podcastId.toHexString(),
      status: "indexed",
      transcriptHash: chunked.transcriptHash,
      chunkCount: nextChunkDocs.length,
      embeddedChunks: missingTexts.length,
      reusedChunks: nextChunkDocs.length - missingTexts.length,
      embeddingModel: embedConfig.model,
      embeddingDimensions: embedConfig.dimensions,
      indexedAt: now.toISOString(),
    };
  } catch (error) {
    const safeMessage =
      error instanceof Error
        ? scrubSecrets(error.message).slice(0, 300)
        : "Embedding generation failed.";

    // Restore safe failed state while preserving any previously indexed chunks!
    await transcriptsCol
      .updateOne(
        { _id: transcriptObjectId },
        {
          $set: {
            indexingStatus: "failed",
            indexingError: safeMessage,
            updatedAt: new Date(),
          },
        }
      )
      .catch(() => undefined);

    throw error;
  }
}

export interface SemanticSearchResponse {
  query: string;
  embeddingModel: string;
  embeddingDimensions: number;
  vectorIndexName: string;
  results: SearchResultDto[];
}

export async function semanticSearchTranscripts(
  input: TranscriptSearchInput,
  options?: {
    db?: Db;
    ownerId?: string;
    embedOptions?: EmbedTextOptions;
    vectorIndexName?: string;
    vectorSearchFn?: (
      queryVector: number[],
      opts?: VectorSearchQueryOptions
    ) => Promise<SearchResultDto[]>;
  }
): Promise<SemanticSearchResponse> {
  const vectorIndexName =
    options?.vectorIndexName ?? getServerEnv().MONGODB_VECTOR_INDEX_NAME;

  const { vector, model, dimensions } = await embedSearchQuery(
    input.query,
    options?.embedOptions
  );

  const searchOpts: VectorSearchQueryOptions = {
    vectorIndexName,
    ownerId: options?.ownerId,
    podcastId: input.podcastId,
    episodeId: input.episodeId,
    limit: input.limit,
    minScore: input.minScore,
  };

  const results = options?.vectorSearchFn
    ? await options.vectorSearchFn(vector, searchOpts)
    : await searchTranscriptChunksByVector(vector, searchOpts, options?.db);

  return {
    query: input.query,
    embeddingModel: model,
    embeddingDimensions: dimensions,
    vectorIndexName,
    results,
  };
}
