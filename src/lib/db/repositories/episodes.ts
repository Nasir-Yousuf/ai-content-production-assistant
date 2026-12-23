import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { DatabaseError } from "@/lib/db/errors";
import {
  parseObjectId,
  serializeEpisode,
  type EpisodeDocument,
  type EpisodeDto,
  type GeneratedAssetDocument,
  type PodcastDocument,
  type TranscriptDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import type { CreateEpisodeInput, UpdateEpisodeInput } from "@/lib/validation";

async function resolveDb(db?: Db): Promise<Db> {
  return db ?? (await getInitializedDatabase());
}

export async function listEpisodes(
  options?: { podcastId?: string; ownerId?: string },
  db?: Db
): Promise<EpisodeDto[]> {
  const database = await resolveDb(db);
  const filter: Record<string, unknown> = {};
  if (options?.podcastId) {
    filter.podcastId = parseObjectId(options.podcastId, "podcastId");
  }
  if (options?.ownerId) {
    filter.ownerId = options.ownerId;
  }

  const episodes = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .find(filter)
    .sort({ createdAt: -1 })
    .toArray();

  if (episodes.length === 0) return [];

  const episodeIds = episodes.map((e) => e._id);
  const podcastIds = [...new Map(episodes.map((e) => [e.podcastId.toHexString(), e.podcastId])).values()];

  const [podcasts, transcripts, assets] = await Promise.all([
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .find({ _id: { $in: podcastIds } }, { projection: { title: 1 } })
      .toArray(),
    database
      .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
      .find({ episodeId: { $in: episodeIds } }, { projection: { episodeId: 1 } })
      .toArray(),
    database
      .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
      .find({ episodeId: { $in: episodeIds } }, { projection: { episodeId: 1 } })
      .toArray(),
  ]);

  const podcastTitles = new Map(
    podcasts.map((p) => [p._id.toHexString(), p.title])
  );
  const transcriptByEpisode = new Map(
    transcripts.map((t) => [t.episodeId.toHexString(), t._id.toHexString()])
  );
  const assetCounts = new Map<string, number>();
  for (const asset of assets) {
    const key = asset.episodeId.toHexString();
    assetCounts.set(key, (assetCounts.get(key) ?? 0) + 1);
  }

  return episodes.map((doc) => {
    const id = doc._id.toHexString();
    const transcriptId = transcriptByEpisode.get(id);
    return serializeEpisode(doc, {
      podcastTitle: podcastTitles.get(doc.podcastId.toHexString()),
      hasTranscript: Boolean(transcriptId),
      transcriptId,
      generatedAssetCount: assetCounts.get(id) ?? 0,
    });
  });
}

export async function getEpisodeById(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<EpisodeDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "episodeId");

  const doc = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .findOne(ownerId ? { _id: objectId, ownerId } : { _id: objectId });

  if (!doc) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Episode not found.",
    });
  }

  const [podcast, transcript, assetCount] = await Promise.all([
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .findOne({ _id: doc.podcastId }, { projection: { title: 1 } }),
    database
      .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
      .findOne({ episodeId: objectId }, { projection: { _id: 1 } }),
    database
      .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
      .countDocuments({ episodeId: objectId }),
  ]);

  return serializeEpisode(doc, {
    podcastTitle: podcast?.title,
    hasTranscript: Boolean(transcript),
    transcriptId: transcript?._id.toHexString(),
    generatedAssetCount: assetCount,
  });
}

export async function createEpisode(
  input: CreateEpisodeInput,
  db?: Db,
  ownerId?: string
): Promise<EpisodeDto> {
  const database = await resolveDb(db);
  const podcastObjectId = parseObjectId(input.podcastId, "podcastId");

  const podcast = await database
    .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
    .findOne(
      ownerId
        ? { _id: podcastObjectId, ownerId }
        : { _id: podcastObjectId },
      { projection: { title: 1 } }
    );

  if (!podcast) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Parent podcast not found. Create or select a valid podcast first.",
    });
  }

  const now = new Date();
  const doc: Omit<EpisodeDocument, "_id"> = {
    podcastId: podcastObjectId,
    ...(ownerId ? { ownerId } : {}),
    title: input.title,
    ...(input.episodeNumber !== undefined
      ? { episodeNumber: input.episodeNumber }
      : {}),
    ...(input.seasonNumber !== undefined
      ? { seasonNumber: input.seasonNumber }
      : {}),
    ...(input.description ? { description: input.description } : {}),
    ...(input.durationSeconds !== undefined
      ? { durationSeconds: input.durationSeconds }
      : {}),
    ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
    ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
    status: input.status,
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now,
  };

  const result = await database
    .collection<Omit<EpisodeDocument, "_id">>(MONGODB_COLLECTIONS.episodes)
    .insertOne(doc);

  return serializeEpisode(
    { ...doc, _id: result.insertedId },
    { podcastTitle: podcast.title, hasTranscript: false, generatedAssetCount: 0 }
  );
}

export async function updateEpisode(
  id: string,
  input: UpdateEpisodeInput,
  db?: Db,
  ownerId?: string
): Promise<EpisodeDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "episodeId");

  const $set: Record<string, unknown> = { updatedAt: new Date() };
  const $unset: Record<string, ""> = {};

  let newPodcastObjectId: ReturnType<typeof parseObjectId> | null = null;
  if (input.podcastId !== undefined) {
    newPodcastObjectId = parseObjectId(input.podcastId, "podcastId");
    const targetPodcast = await database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .findOne(
        ownerId
          ? { _id: newPodcastObjectId, ownerId }
          : { _id: newPodcastObjectId },
        { projection: { _id: 1 } }
      );
    if (!targetPodcast) {
      throw new DatabaseError({
        code: "NOT_FOUND",
        status: 404,
        message: "Target podcast not found.",
      });
    }
    $set.podcastId = newPodcastObjectId;
  }

  if (input.title !== undefined) $set.title = input.title;
  if (input.status !== undefined) $set.status = input.status;
  if (input.tags !== undefined) $set.tags = input.tags;

  const nullableFields = [
    ["episodeNumber", input.episodeNumber],
    ["seasonNumber", input.seasonNumber],
    ["description", input.description],
    ["durationSeconds", input.durationSeconds],
    ["publishedAt", input.publishedAt],
    ["sourceUrl", input.sourceUrl],
  ] as const;

  for (const [key, value] of nullableFields) {
    if (value !== undefined) {
      if (value === null || value === "") {
        $unset[key] = "";
      } else {
        $set[key] = value;
      }
    }
  }

  const updateOps: Record<string, unknown> = { $set };
  if (Object.keys($unset).length > 0) {
    updateOps.$unset = $unset;
  }

  const updated = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .findOneAndUpdate(
      ownerId ? { _id: objectId, ownerId } : { _id: objectId },
      updateOps,
      { returnDocument: "after" }
    );

  if (!updated) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Episode not found.",
    });
  }

  // Keep denormalized podcastId synchronized on child transcripts, chunks, and generated assets.
  if (newPodcastObjectId) {
    await Promise.all([
      database
        .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
        .updateMany(
          { episodeId: objectId },
          { $set: { podcastId: newPodcastObjectId } }
        ),
      database
        .collection(MONGODB_COLLECTIONS.transcriptChunks)
        .updateMany(
          { episodeId: objectId },
          { $set: { podcastId: newPodcastObjectId } }
        ),
      database
        .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
        .updateMany(
          { episodeId: objectId },
          { $set: { podcastId: newPodcastObjectId } }
        ),
    ]);
  }

  return getEpisodeById(updated._id.toHexString(), database, ownerId);
}

export async function deleteEpisode(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<{
  deletedEpisodeId: string;
  deletedTranscripts: number;
  deletedChunks: number;
  deletedAssets: number;
}> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "episodeId");
  const filter = ownerId ? { _id: objectId, ownerId } : { _id: objectId };
  const childFilter = ownerId
    ? { episodeId: objectId, ownerId }
    : { episodeId: objectId };

  const episodesCol = database.collection<EpisodeDocument>(
    MONGODB_COLLECTIONS.episodes
  );
  const existing = await episodesCol.findOne(filter);
  if (!existing) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Episode not found.",
    });
  }

  const [assetsResult, chunksResult, transcriptsResult] = await Promise.all([
    database
      .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
      .deleteMany(childFilter),
    database
      .collection(MONGODB_COLLECTIONS.transcriptChunks)
      .deleteMany(childFilter),
    database
      .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
      .deleteMany(childFilter),
  ]);

  await episodesCol.deleteOne(filter);

  return {
    deletedEpisodeId: id,
    deletedTranscripts: transcriptsResult.deletedCount,
    deletedChunks: chunksResult.deletedCount,
    deletedAssets: assetsResult.deletedCount,
  };
}
