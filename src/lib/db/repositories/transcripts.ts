import "server-only";

import type { Db } from "mongodb";

import { MONGODB_COLLECTIONS } from "@/lib/db/collections";
import { DatabaseError } from "@/lib/db/errors";
import {
  parseObjectId,
  serializeTranscript,
  type EpisodeDocument,
  type PodcastDocument,
  type TranscriptDocument,
  type TranscriptDto,
} from "@/lib/db/models";
import { getInitializedDatabase } from "@/lib/db/mongodb";
import { analyzeTranscriptText } from "@/lib/transcripts/parse";
import type {
  CreateTranscriptInput,
  UpdateTranscriptInput,
} from "@/lib/validation";

async function resolveDb(db?: Db): Promise<Db> {
  return db ?? (await getInitializedDatabase());
}

export async function listTranscripts(
  options?: { episodeId?: string; podcastId?: string; ownerId?: string },
  db?: Db
): Promise<TranscriptDto[]> {
  const database = await resolveDb(db);
  const filter: Record<string, unknown> = {};
  if (options?.episodeId) {
    filter.episodeId = parseObjectId(options.episodeId, "episodeId");
  }
  if (options?.podcastId) {
    filter.podcastId = parseObjectId(options.podcastId, "podcastId");
  }
  if (options?.ownerId) {
    filter.ownerId = options.ownerId;
  }

  const transcripts = await database
    .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
    .find(filter)
    .sort({ updatedAt: -1 })
    .toArray();

  if (transcripts.length === 0) return [];

  const episodeIds = [
    ...new Map(
      transcripts.map((t) => [t.episodeId.toHexString(), t.episodeId])
    ).values(),
  ];
  const podcastIds = [
    ...new Map(
      transcripts.map((t) => [t.podcastId.toHexString(), t.podcastId])
    ).values(),
  ];

  const [episodes, podcasts] = await Promise.all([
    database
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .find({ _id: { $in: episodeIds } }, { projection: { title: 1 } })
      .toArray(),
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .find({ _id: { $in: podcastIds } }, { projection: { title: 1 } })
      .toArray(),
  ]);

  const episodeTitles = new Map(
    episodes.map((e) => [e._id.toHexString(), e.title])
  );
  const podcastTitles = new Map(
    podcasts.map((p) => [p._id.toHexString(), p.title])
  );

  return transcripts.map((doc) =>
    serializeTranscript(doc, {
      episodeTitle: episodeTitles.get(doc.episodeId.toHexString()),
      podcastTitle: podcastTitles.get(doc.podcastId.toHexString()),
    })
  );
}

export async function getTranscriptById(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<TranscriptDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "transcriptId");

  const doc = await database
    .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
    .findOne(ownerId ? { _id: objectId, ownerId } : { _id: objectId });

  if (!doc) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Transcript not found.",
    });
  }

  const [episode, podcast] = await Promise.all([
    database
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .findOne({ _id: doc.episodeId }, { projection: { title: 1 } }),
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .findOne({ _id: doc.podcastId }, { projection: { title: 1 } }),
  ]);

  return serializeTranscript(doc, {
    episodeTitle: episode?.title,
    podcastTitle: podcast?.title,
  });
}

export async function getTranscriptByEpisodeId(
  episodeId: string,
  db?: Db,
  ownerId?: string
): Promise<TranscriptDto | null> {
  const database = await resolveDb(db);
  const episodeObjectId = parseObjectId(episodeId, "episodeId");

  const doc = await database
    .collection<TranscriptDocument>(MONGODB_COLLECTIONS.transcripts)
    .findOne(
      ownerId
        ? { episodeId: episodeObjectId, ownerId }
        : { episodeId: episodeObjectId }
    );

  if (!doc) return null;

  const [episode, podcast] = await Promise.all([
    database
      .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
      .findOne({ _id: doc.episodeId }, { projection: { title: 1 } }),
    database
      .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
      .findOne({ _id: doc.podcastId }, { projection: { title: 1 } }),
  ]);

  return serializeTranscript(doc, {
    episodeTitle: episode?.title,
    podcastTitle: podcast?.title,
  });
}

/**
 * Creates a transcript for an episode, or replaces the existing one (1 active transcript per episode).
 * Preserves rawText and timestamps verbatim and updates draft episode status to "transcribed".
 */
export async function upsertTranscript(
  input: CreateTranscriptInput,
  db?: Db,
  ownerId?: string
): Promise<{ transcript: TranscriptDto; created: boolean }> {
  const database = await resolveDb(db);
  const episodeObjectId = parseObjectId(input.episodeId, "episodeId");

  const episodesCol = database.collection<EpisodeDocument>(
    MONGODB_COLLECTIONS.episodes
  );
  const episode = await episodesCol.findOne(
    ownerId ? { _id: episodeObjectId, ownerId } : { _id: episodeObjectId }
  );

  if (!episode) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Parent episode not found.",
    });
  }

  const analysis = analyzeTranscriptText(input.rawText, input.sourceFormat);
  const now = new Date();
  const transcriptsCol = database.collection<TranscriptDocument>(
    MONGODB_COLLECTIONS.transcripts
  );
  const existing = await transcriptsCol.findOne({ episodeId: episodeObjectId });

  let savedDoc: TranscriptDocument;
  let created = false;

  if (existing) {
    const textChanged = existing.rawText !== input.rawText;
    const $set: Record<string, unknown> = {
      podcastId: episode.podcastId,
      sourceFormat: input.sourceFormat,
      rawText: input.rawText,
      language: input.language,
      hasTimestamps: analysis.hasTimestamps,
      speakerLabelsIncluded: analysis.speakerLabelsIncluded,
      wordCount: analysis.wordCount,
      charCount: analysis.charCount,
      ...(textChanged ? { indexingStatus: "pending" } : {}),
      updatedAt: now,
    };
    const updateOps: Record<string, unknown> = { $set };
    const $unset: Record<string, ""> = {};
    if (!input.originalFilename) {
      $unset.originalFilename = "";
    } else {
      $set.originalFilename = input.originalFilename;
    }
    if (textChanged) {
      $unset.indexingError = "";
    }
    if (Object.keys($unset).length > 0) {
      updateOps.$unset = $unset;
    }

    const updated = await transcriptsCol.findOneAndUpdate(
      { _id: existing._id },
      updateOps,
      { returnDocument: "after" }
    );
    savedDoc = updated ?? { ...existing, ...($set as Partial<TranscriptDocument>) };
  } else {
    const doc: Omit<TranscriptDocument, "_id"> = {
      episodeId: episodeObjectId,
      podcastId: episode.podcastId,
      ...(ownerId ? { ownerId } : {}),
      sourceFormat: input.sourceFormat,
      ...(input.originalFilename
        ? { originalFilename: input.originalFilename }
        : {}),
      rawText: input.rawText,
      hasTimestamps: analysis.hasTimestamps,
      speakerLabelsIncluded: analysis.speakerLabelsIncluded,
      language: input.language,
      wordCount: analysis.wordCount,
      charCount: analysis.charCount,
      createdAt: now,
      updatedAt: now,
    };
    const result = await database
      .collection<Omit<TranscriptDocument, "_id">>(
        MONGODB_COLLECTIONS.transcripts
      )
      .insertOne(doc);
    savedDoc = { ...doc, _id: result.insertedId };
    created = true;
  }

  if (episode.status === "draft") {
    await episodesCol.updateOne(
      { _id: episodeObjectId },
      { $set: { status: "transcribed", updatedAt: now } }
    );
  }

  const podcast = await database
    .collection<PodcastDocument>(MONGODB_COLLECTIONS.podcasts)
    .findOne({ _id: episode.podcastId }, { projection: { title: 1 } });

  return {
    transcript: serializeTranscript(savedDoc, {
      episodeTitle: episode.title,
      podcastTitle: podcast?.title,
    }),
    created,
  };
}

export async function updateTranscript(
  id: string,
  input: UpdateTranscriptInput,
  db?: Db,
  ownerId?: string
): Promise<TranscriptDto> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "transcriptId");

  const transcriptsCol = database.collection<TranscriptDocument>(
    MONGODB_COLLECTIONS.transcripts
  );
  const existing = await transcriptsCol.findOne(
    ownerId ? { _id: objectId, ownerId } : { _id: objectId }
  );

  if (!existing) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Transcript not found.",
    });
  }

  const nextFormat = input.sourceFormat ?? existing.sourceFormat;
  const nextText = input.rawText ?? existing.rawText;
  const analysis = analyzeTranscriptText(nextText, nextFormat);

  const textChanged = nextText !== existing.rawText;
  const $set: Record<string, unknown> = {
    sourceFormat: nextFormat,
    rawText: nextText,
    hasTimestamps: analysis.hasTimestamps,
    speakerLabelsIncluded: analysis.speakerLabelsIncluded,
    wordCount: analysis.wordCount,
    charCount: analysis.charCount,
    ...(textChanged ? { indexingStatus: "pending" } : {}),
    updatedAt: new Date(),
  };
  const $unset: Record<string, ""> = {};
  if (textChanged) {
    $unset.indexingError = "";
  }

  if (input.language !== undefined) {
    $set.language = input.language;
  }
  if (input.originalFilename !== undefined) {
    if (input.originalFilename === null || input.originalFilename === "") {
      $unset.originalFilename = "";
    } else {
      $set.originalFilename = input.originalFilename;
    }
  }

  const updateOps: Record<string, unknown> = { $set };
  if (Object.keys($unset).length > 0) {
    updateOps.$unset = $unset;
  }

  const updated = await transcriptsCol.findOneAndUpdate(
    { _id: objectId },
    updateOps,
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Transcript not found.",
    });
  }

  return getTranscriptById(updated._id.toHexString(), database, ownerId);
}

export async function deleteTranscript(
  id: string,
  db?: Db,
  ownerId?: string
): Promise<{ deletedTranscriptId: string; episodeId: string }> {
  const database = await resolveDb(db);
  const objectId = parseObjectId(id, "transcriptId");
  const filter = ownerId ? { _id: objectId, ownerId } : { _id: objectId };

  const transcriptsCol = database.collection<TranscriptDocument>(
    MONGODB_COLLECTIONS.transcripts
  );
  const existing = await transcriptsCol.findOne(filter);
  if (!existing) {
    throw new DatabaseError({
      code: "NOT_FOUND",
      status: 404,
      message: "Transcript not found.",
    });
  }

  await Promise.all([
    transcriptsCol.deleteOne(filter),
    database
      .collection(MONGODB_COLLECTIONS.transcriptChunks)
      .deleteMany(
        ownerId
          ? { transcriptId: objectId, ownerId }
          : { transcriptId: objectId }
      ),
  ]);

  // Revert episode status from "transcribed" or "indexed" -> "draft" (preserve "published").
  await database
    .collection<EpisodeDocument>(MONGODB_COLLECTIONS.episodes)
    .updateOne(
      { _id: existing.episodeId, status: { $in: ["transcribed", "indexed"] } },
      { $set: { status: "draft", updatedAt: new Date() } }
    );

  return {
    deletedTranscriptId: id,
    episodeId: existing.episodeId.toHexString(),
  };
}
