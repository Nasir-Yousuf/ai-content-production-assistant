import type { TranscriptSourceFormat } from "@/lib/validation";

export interface TranscriptRecord {
  id: string;
  episodeId: string;
  sourceFormat: TranscriptSourceFormat;
  language: string;
  wordCount: number;
  chunkCount: number;
  speakerLabelsIncluded: boolean;
  indexedAt?: string;
  createdAt: string;
}
