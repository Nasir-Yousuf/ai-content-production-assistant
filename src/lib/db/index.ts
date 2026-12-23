import "server-only";

export {
  buildVectorSearchIndexDefinition,
  MONGODB_COLLECTIONS,
  VECTOR_SEARCH_CONFIG,
} from "./collections";
export {
  classifyDatabaseError,
  createDatabaseNotConfiguredError,
  DatabaseError,
  MONGODB_SETUP_GUIDE,
  scrubMongoSecrets,
  type DatabaseErrorCode,
} from "./errors";
export {
  ensureAtlasVectorSearchIndex,
  ensureDatabaseIndexes,
  getAtlasVectorSearchIndexStatus,
  type VectorSearchIndexStatus,
} from "./indexes";
export {
  parseObjectId,
  serializeEpisode,
  serializeGeneratedAsset,
  serializePodcast,
  serializeTranscript,
  type EpisodeDocument,
  type EpisodeDto,
  type GeneratedAssetDocument,
  type GeneratedAssetDto,
  type OverviewStatsDto,
  type PodcastDocument,
  type PodcastDto,
  type SearchResultDto,
  type TranscriptChunkDocument,
  type TranscriptDocument,
  type TranscriptDto,
  type TranscriptIndexingStatus,
} from "./models";
export {
  getDatabase,
  getInitializedDatabase,
  getMongoClient,
  isMongoConfigured,
} from "./mongodb";
export {
  createPodcast,
  deletePodcast,
  getPodcastById,
  listPodcasts,
  updatePodcast,
} from "./repositories/podcasts";
export {
  createEpisode,
  deleteEpisode,
  getEpisodeById,
  listEpisodes,
  updateEpisode,
} from "./repositories/episodes";
export {
  deleteTranscript,
  getTranscriptByEpisodeId,
  getTranscriptById,
  listTranscripts,
  updateTranscript,
  upsertTranscript,
} from "./repositories/transcripts";
export {
  createGeneratedAsset,
  deleteGeneratedAsset,
  listGeneratedAssets,
} from "./repositories/generated-assets";
export { getOverviewStats } from "./repositories/overview";
export {
  listChunksByTranscriptId,
  searchTranscriptChunksByVector,
  type VectorSearchQueryOptions,
} from "./repositories/chunks";
