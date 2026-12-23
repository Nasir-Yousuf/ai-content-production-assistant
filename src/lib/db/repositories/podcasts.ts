import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { DatabaseError } from "@/lib/db/errors";
import {
  parseObjectId,
  serializePodcast,
  type EpisodeDocument,
  type GeneratedAssetDocument,
  type PodcastDocument,
  type PodcastDto,
  type TranscriptDocument,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import type { CreatePodcastInput, UpdatePodcastInput } from "@/lib/validation";

async function resolveDb(db?: Db): Promise<Db> {
  return db ?? (await getInitializedDatabase());
}

export async function listPodcasts(
  db?: Db,
  ownerId?: string
): Promise<PodcastDto[]> {
  const database = await resolveDb(db);
  const podcastsCol = database.collection<PodcastDocument>(
    MONGODB_COLLECTIONS.podcasts
  );
  const episodesCol = database.collection<EpisodeDocument>(
    MONGODB_COLLECTIONS.episodes
  );

  const ownerFilter = ownerId ? { ownerId } : {};
  const [podcasts, episodes] = await Promise.all([
    podcastsCol.find(ownerFilter).sort({ createdAt: -1 }).toArray(),
    episodesCol.find(ownerFilter, { projection: { podcastId: 1 } }).toArray(),
  ]);

  const counts = new Map<string, number>();
  for (const episode of episodes) {
    const key = episode.podcastId.toHexString();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return podcasts.map((doc) =>
    serializePodcast(doc, counts.get(doc._id.toHexString()) ?? 0)
  );
}

export async function getPodcastById(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<PodcastDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "podcastId");
  const filter = ownerId ? { _id: objectId, ownerId } : { _id: objectId };

  const [doc, episodeCount] = await Promise.all([
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .findOne(filter),
    database
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .countDocuments(
        ownerId ? { podcastId: objectId, ownerId } : { podcastId: objectId }
      ),
  ]);

  if (!doc) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Podcast not found.",
    });
  }

  return serializePodcast(doc, episodeCount);
}

export async function createPodcast(
  input: CreatePodcastInput,
  db?: Db,
  ownerId?: string
): Promise<PodcastDto> {
  const database = await resolveDb(db);
  const now = new Date();

  const doc: Omit<PodcastDocument, "_id"> = {
    ...(ownerId ? { ownerId } : {}),
    title: input.title,
    ...(input.description ? { description: input.description } : {}),
    hostName: input.hostName,
    ...(input.category ? { category: input.category } : {}),
    language: input.language,
    ...(input.rssFeedUrl ? { rssFeedUrl: input.rssFeedUrl } : {}),
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now,
  };

  const result = await database
    .collection<Omit<PodcastDocument, "_id">>(MONGODB_COLLECTIONS.podcasts)
    .insertOne(doc);

  return serializePodcast({ ...doc, _id: result.insertedId }, 0);
}

export async function updatePodcast(
  id: string,
  input: UpdatePodcastInput,
  db?: Db,
  ownerId?: string
): Promise<PodcastDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "podcastId");

  const $set: Record<string, unknown> = { updatedAt: new Date() };
  const $unset: Record<string, ""> = {};

  if (input.title !== undefined) $set.title = input.title;
  if (input.hostName !== undefined) $set.hostName = input.hostName;
  if (input.language !== undefined) $set.language = input.language;
  if (input.tags !== undefined) $set.tags = input.tags;

  if (input.description !== undefined) {
    if (input.description === null || input.description === "") {
      $unset.description = "";
    } else {
      $set.description = input.description;
    }
  }
  if (input.category !== undefined) {
    if (input.category === null || input.category === "") {
      $unset.category = "";
    } else {
      $set.category = input.category;
    }
  }
  if (input.rssFeedUrl !== undefined) {
    if (input.rssFeedUrl === null) {
      $unset.rssFeedUrl = "";
    } else {
      $set.rssFeedUrl = input.rssFeedUrl;
    }
  }

  const updateOps: Record<string, unknown> = { $set };
  if (Object.keys($unset).length > 0) {
    updateOps.$unset = $unset;
  }

  const filter = ownerId ? { _id: objectId, ownerId } : { _id: objectId };
  const updated = await database
    .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
    .findOneAndUpdate(filter, updateOps, {
      returnDocument: "after",
    });

  if (!updated) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Podcast not found.",
    });
  }

  const episodeCount = await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .countDocuments({ podcastId: objectId });

  return serializePodcast(updated, episodeCount);
}

export async function deletePodcast(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<{
  deletedPodcastId: string;
  deletedEpisodes: number;
  deletedTranscripts: number;
  deletedChunks: number;
  deletedAssets: number;
}> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "podcastId");
  const filter = ownerId ? { _id: objectId, ownerId } : { _id: objectId };
  const childFilter = ownerId
    ? { podcastId: objectId, ownerId }
    : { podcastId: objectId };

  const podcastsCol = database.collection<PodcastDocument>(
    MONGODB_COLLECTIONS.podcasts
  );
  const existing = await podcastsCol.findOne(filter);
  if (!existing) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Podcast not found.",
    });
  }

  // Cascade delete related records before deleting parent podcast.
  const [assetsResult, chunksResult, transcriptsResult, episodesResult] =
    await Promise.all([
      database
        .collection<GeneratedAssetDocument>(MONGODB_COLLECTIONS.generatedAssets)
        .deleteMany(childFilter),
      database
        .collection(MONGODB_COLLECTIONS.transcriptChunks)
        .deleteMany(childFilter),
      database
        .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
        .deleteMany(childFilter),
      database
        .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
        .deleteMany(childFilter),
    ]);

  await podcastsCol.deleteOne(filter);

  return {
    deletedPodcastId: id,
    deletedEpisodes: episodesResult.deletedCount,
    deletedTranscripts: transcriptsResult.deletedCount,
    deletedChunks: chunksResult.deletedCount,
    deletedAssets: assetsResult.deletedCount,
  };
}
