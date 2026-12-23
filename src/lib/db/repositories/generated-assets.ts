import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { DatabaseError } from "@/lib/db/errors";
import {
  parseObjectId,
  serializeGeneratedAsset,
  type EpisodeDocument,
  type GeneratedAssetDocument,
  type GeneratedAssetDto,
  type TranscriptDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import type {
  GenerationOutputData,
  GenerationTaskType,
  SaveGeneratedAssetInput,
} from "@/lib/validation";

async function resolveDb(db?: Db): Promise<Db> {
  return db ?? (await getInitializedDatabase());
}

export async function listGeneratedAssets(
  options?: {
    episodeId?: string;
    podcastId?: string;
    generationType?: GenerationTaskType;
    ownerId?: string;
  },
  db?: Db
): Promise<GeneratedAssetDto[]> {
  const database = await resolveDb(db);
  const filter: Record<string, unknown> = {};
  if (options?.episodeId) {
    filter.episodeId = parseObjectId(options.episodeId, "episodeId");
  }
  if (options?.podcastId) {
    filter.podcastId = parseObjectId(options.podcastId, "podcastId");
  }
  if (options?.generationType) {
    filter.generationType = options.generationType;
  }
  if (options?.ownerId) {
    filter.ownerId = options.ownerId;
  }

  const assets = await database
    .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();

  if (assets.length === 0) return [];

  const episodeIds = [
    ...new Map(assets.map((a) => [a.episodeId.toHexString(), a.episodeId])).values(),
  ];
  const episodes = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .find({ _id: { $in: episodeIds } }, { projection: { title: 1 } })
    .toArray();
  const episodeTitles = new Map(
    episodes.map((e) => [e._id.toHexString(), e.title])
  );

  return assets.map((doc) =>
    serializeGeneratedAsset(doc, {
      episodeTitle: episodeTitles.get(doc.episodeId.toHexString()),
    })
  );
}

export async function createGeneratedAsset(
  input: SaveGeneratedAssetInput,
  db?: Db,
  ownerId?: string
): Promise<GeneratedAssetDto> {
  const database = await resolveDb(db);
  const episodeObjectId = parseObjectId(input.episodeId, "episodeId");

  const episode = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .findOne(
      ownerId ? { _id: episodeObjectId, ownerId } : { _id: episodeObjectId }
    );

  if (!episode) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Episode not found. Select a valid episode before saving.",
    });
  }

  let transcriptObjectId = input.transcriptId
    ? parseObjectId(input.transcriptId, "transcriptId")
    : undefined;

  if (transcriptObjectId) {
    const transcript = await database
      .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
      .findOne({ _id: transcriptObjectId, episodeId: episodeObjectId });
    if (!transcript) {
      transcriptObjectId = undefined;
    }
  }

  const now = new Date();
  const doc: Omit<GeneratedAssetDocument, "_id"> = {
    podcastId: episode.podcastId,
    episodeId: episodeObjectId,
    ...(ownerId ? { ownerId } : {}),
    ...(transcriptObjectId ? { transcriptId: transcriptObjectId } : {}),
    generationType: input.generationType,
    model: input.model,
    tone: input.tone,
    ...(input.targetAudience ? { targetAudience: input.targetAudience } : {}),
    ...(input.platforms ? { platforms: input.platforms } : {}),
    ...(input.additionalInstructions
      ? { additionalInstructions: input.additionalInstructions }
      : {}),
    ...(input.usage ? { usage: input.usage } : {}),
    data: input.data as GenerationOutputData,
    createdAt: now,
    updatedAt: now,
  };

  const result = await database
    .collection<Omit<GeneratedAssetDocument, "_id">>(
      MONGODB_COLLECTIONS.generatedAssets
    )
    .insertOne(doc);

  return serializeGeneratedAsset(
    { ...doc, _id: result.insertedId },
    { episodeTitle: episode.title }
  );
}

export async function deleteGeneratedAsset(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<{ deletedAssetId: string }> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "assetId");

  const result = await database
    .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
    .deleteOne(ownerId ? { _id: objectId, ownerId } : { _id: objectId });

  if (result.deletedCount === 0) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Generated content item not found.",
    });
  }

  return { deletedAssetId: id };
}
