import type { EpisodeStatus } from "@/lib/validation";

export interface PodcastRecord {
  id: string;
  title: string;
  description?: string;
  hostName: string;
  category?: string;
  language: string;
  episodeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EpisodeRecord {
  id: string;
  podcastId: string;
  title: string;
  episodeNumber?: number;
  seasonNumber?: number;
  durationSeconds?: number;
  status: EpisodeStatus;
  hasTranscript: boolean;
  generatedAssetCount: number;
  createdAt: string;
  updatedAt: string;
}
