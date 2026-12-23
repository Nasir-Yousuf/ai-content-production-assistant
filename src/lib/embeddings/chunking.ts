import { createHash } from "node:crypto";

import {
  DEFAULT_CHUNK_OVERLAP_CHARS,
  DEFAULT_CHUNK_SIZE_CHARS,
  type TranscriptSourceFormat,
} from "@/lib/validation/transcript";

export interface TranscriptSegment {
  text: string;
  startSeconds?: number;
  endSeconds?: number;
  startTimestamp?: string;
  endTimestamp?: string;
  speaker?: string;
}

export interface ChunkingOptions {
  episodeId: string;
  chunkSizeChars?: number;
  chunkOverlapChars?: number;
}

export interface TranscriptChunkDraft {
  chunkId: string;
  chunkIndex: number;
  text: string;
  contentHash: string;
  startSeconds?: number;
  endSeconds?: number;
  startTimestamp?: string;
  endTimestamp?: string;
  speaker?: string;
  tokenCount: number;
}

export interface ChunkedTranscriptResult {
  normalizedText: string;
  transcriptHash: string;
  chunks: TranscriptChunkDraft[];
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function formatSecondsToTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function parseTimestampToSeconds(raw: string): number | undefined {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":").map((part) => Number.parseFloat(part));
  if (parts.some((n) => !Number.isFinite(n))) return undefined;

  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return undefined;
}

function extractSpeakerPrefix(text: string): {
  speaker?: string;
  cleanedText: string;
} {
  const match = text.match(
    /^([A-Z][A-Za-z0-9 ._-]{0,36}(?:\s*\([^)]{1,24}\))?)\s*:\s+([\s\S]+)$/
  );
  if (!match) {
    return { cleanedText: text.trim() };
  }
  return {
    speaker: match[1].trim(),
    cleanedText: match[2].trim(),
  };
}

/**
 * Normalizes transcript line endings and whitespace while preserving meaningful
 * paragraph breaks, timestamps, and speaker attribution.
 */
export function normalizeTranscriptText(rawText: string): string {
  return rawText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseSrtOrVttSegments(normalized: string): TranscriptSegment[] {
  const withoutHeader = normalized.replace(/^WEBVTT[^\n]*\n+/i, "");
  const blocks = withoutHeader.split(/\n{2,}/);
  const segments: TranscriptSegment[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timingIdx = lines.findIndex((line) => line.includes("-->"));
    if (timingIdx === -1) {
      const text = lines.join(" ");
      if (text) segments.push({ text });
      continue;
    }

    const timingLine = lines[timingIdx];
    const [rawStart, rawEndPart] = timingLine.split("-->");
    const startRaw = rawStart?.trim();
    const endRaw = rawEndPart?.trim().split(/\s+/)[0];
    const body = lines.slice(timingIdx + 1).join(" ").trim();
    if (!body) continue;

    const { speaker, cleanedText } = extractSpeakerPrefix(body);
    const startSeconds = startRaw ? parseTimestampToSeconds(startRaw) : undefined;
    const endSeconds = endRaw ? parseTimestampToSeconds(endRaw) : undefined;

    segments.push({
      text: speaker ? `${speaker}: ${cleanedText}` : cleanedText,
      startSeconds,
      endSeconds,
      startTimestamp:
        startSeconds !== undefined
          ? formatSecondsToTimestamp(startSeconds)
          : undefined,
      endTimestamp:
        endSeconds !== undefined
          ? formatSecondsToTimestamp(endSeconds)
          : undefined,
      speaker,
    });
  }

  return segments;
}

function parseJsonSegments(normalized: string): TranscriptSegment[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    return parsePlainTextSegments(normalized);
  }

  const candidateArray = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" &&
        parsed !== null &&
        "segments" in parsed &&
        Array.isArray((parsed as { segments: unknown }).segments)
      ? (parsed as { segments: unknown[] }).segments
      : null;

  if (!candidateArray) {
    return parsePlainTextSegments(normalized);
  }

  const segments: TranscriptSegment[] = [];
  for (const item of candidateArray) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const textVal =
      typeof rec.text === "string"
        ? rec.text.trim()
        : typeof rec.content === "string"
          ? rec.content.trim()
          : "";
    if (!textVal) continue;

    const startVal =
      typeof rec.start === "number"
        ? rec.start
        : typeof rec.startSeconds === "number"
          ? rec.startSeconds
          : typeof rec.start === "string"
            ? parseTimestampToSeconds(rec.start)
            : undefined;
    const endVal =
      typeof rec.end === "number"
        ? rec.end
        : typeof rec.endSeconds === "number"
          ? rec.endSeconds
          : typeof rec.end === "string"
            ? parseTimestampToSeconds(rec.end)
            : undefined;
    const speaker =
      typeof rec.speaker === "string" && rec.speaker.trim()
        ? rec.speaker.trim()
        : undefined;

    segments.push({
      text: speaker && !textVal.startsWith(`${speaker}:`)
        ? `${speaker}: ${textVal}`
        : textVal,
      startSeconds: startVal,
      endSeconds: endVal,
      startTimestamp:
        startVal !== undefined ? formatSecondsToTimestamp(startVal) : undefined,
      endTimestamp:
        endVal !== undefined ? formatSecondsToTimestamp(endVal) : undefined,
      speaker,
    });
  }

  return segments.length > 0 ? segments : parsePlainTextSegments(normalized);
}

function splitIntoSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“'(\[])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text.trim()];
}

function parsePlainTextSegments(normalized: string): TranscriptSegment[] {
  const lines = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const segments: TranscriptSegment[] = [];

  for (const line of lines) {
    const bracketTs = line.match(
      /^\[\s*(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\s*\]\s*([\s\S]+)$/
    );

    if (bracketTs) {
      const startSeconds = parseTimestampToSeconds(bracketTs[1]);
      const rest = bracketTs[2].trim();
      const { speaker, cleanedText } = extractSpeakerPrefix(rest);
      const sentences = splitIntoSentences(cleanedText);

      sentences.forEach((sentence, idx) => {
        segments.push({
          text: idx === 0 && speaker ? `${speaker}: ${sentence}` : sentence,
          startSeconds,
          startTimestamp:
            startSeconds !== undefined
              ? formatSecondsToTimestamp(startSeconds)
              : undefined,
          speaker,
        });
      });
      continue;
    }

    const { speaker, cleanedText } = extractSpeakerPrefix(line);
    const sentences = splitIntoSentences(cleanedText);

    sentences.forEach((sentence, idx) => {
      segments.push({
        text: idx === 0 && speaker ? `${speaker}: ${sentence}` : sentence,
        speaker,
      });
    });
  }

  return segments;
}

export function parseTranscriptSegments(
  rawText: string,
  sourceFormat: TranscriptSourceFormat
): TranscriptSegment[] {
  const normalized = normalizeTranscriptText(rawText);
  if (!normalized) return [];

  if (sourceFormat === "srt" || sourceFormat === "vtt") {
    return parseSrtOrVttSegments(normalized);
  }
  if (sourceFormat === "json") {
    return parseJsonSegments(normalized);
  }
  return parsePlainTextSegments(normalized);
}

function splitOversizedSegment(
  segment: TranscriptSegment,
  maxChars: number
): TranscriptSegment[] {
  if (segment.text.length <= maxChars) return [segment];

  const words = segment.text.split(/\s+/).filter(Boolean);
  const pieces: TranscriptSegment[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      pieces.push({ ...segment, text: current });
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) {
    pieces.push({ ...segment, text: current });
  }
  return pieces;
}

function buildChunkFromSegments(
  episodeId: string,
  chunkIndex: number,
  segments: TranscriptSegment[]
): TranscriptChunkDraft {
  const text = segments.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim();
  const contentHash = sha256Hex(text);
  const chunkId = sha256Hex(`${episodeId}:${chunkIndex}:${contentHash}`).slice(
    0,
    24
  );

  const firstWithStart = segments.find((s) => s.startSeconds !== undefined);
  const lastWithEnd = [...segments]
    .reverse()
    .find((s) => s.endSeconds !== undefined || s.startSeconds !== undefined);
  const uniqueSpeakers = [
    ...new Set(segments.map((s) => s.speaker).filter(Boolean) as string[]),
  ];

  return {
    chunkId,
    chunkIndex,
    text,
    contentHash,
    ...(firstWithStart?.startSeconds !== undefined
      ? { startSeconds: firstWithStart.startSeconds }
      : {}),
    ...(firstWithStart?.startTimestamp
      ? { startTimestamp: firstWithStart.startTimestamp }
      : {}),
    ...(lastWithEnd?.endSeconds !== undefined
      ? { endSeconds: lastWithEnd.endSeconds }
      : {}),
    ...(lastWithEnd?.endTimestamp
      ? { endTimestamp: lastWithEnd.endTimestamp }
      : {}),
    ...(uniqueSpeakers.length > 0
      ? { speaker: uniqueSpeakers.join(", ").slice(0, 120) }
      : {}),
    tokenCount: Math.max(1, Math.ceil(text.length / 4)),
  };
}

/**
 * Splits a podcast transcript into overlapping, sentence/segment-boundary-aware chunks
 * with deterministic chunk IDs and preserved timestamp/speaker metadata.
 */
export function chunkTranscript(
  rawText: string,
  sourceFormat: TranscriptSourceFormat,
  options: ChunkingOptions
): ChunkedTranscriptResult {
  const chunkSizeChars = Math.max(
    200,
    Math.min(4000, options.chunkSizeChars ?? DEFAULT_CHUNK_SIZE_CHARS)
  );
  const chunkOverlapChars = Math.max(
    0,
    Math.min(
      chunkSizeChars - 1,
      options.chunkOverlapChars ?? DEFAULT_CHUNK_OVERLAP_CHARS
    )
  );

  const normalizedText = normalizeTranscriptText(rawText);
  const transcriptHash = sha256Hex(normalizedText);

  const rawSegments = parseTranscriptSegments(normalizedText, sourceFormat);
  const segments = rawSegments.flatMap((seg) =>
    splitOversizedSegment(seg, chunkSizeChars)
  );

  if (segments.length === 0) {
    return { normalizedText, transcriptHash, chunks: [] };
  }

  const chunks: TranscriptChunkDraft[] = [];
  let window: TranscriptSegment[] = [];
  let windowLength = 0;

  for (const segment of segments) {
    const addition = window.length === 0 ? segment.text.length : segment.text.length + 1;

    if (window.length > 0 && windowLength + addition > chunkSizeChars) {
      chunks.push(
        buildChunkFromSegments(options.episodeId, chunks.length, window)
      );

      // Build trailing overlap strictly from complete segments/sentences.
      const overlapWindow: TranscriptSegment[] = [];
      let overlapLen = 0;
      for (let i = window.length - 1; i >= 0; i -= 1) {
        const seg = window[i];
        const nextLen =
          overlapWindow.length === 0
            ? seg.text.length
            : overlapLen + seg.text.length + 1;
        if (nextLen > chunkOverlapChars && overlapWindow.length > 0) {
          break;
        }
        if (overlapLen >= chunkOverlapChars) {
          break;
        }
        overlapWindow.unshift(seg);
        overlapLen = nextLen;
      }

      window = overlapWindow;
      windowLength = overlapWindow.reduce(
        (sum, seg, idx) => sum + seg.text.length + (idx > 0 ? 1 : 0),
        0
      );
    }

    window.push(segment);
    windowLength += window.length === 1 ? segment.text.length : segment.text.length + 1;
  }

  if (window.length > 0) {
    chunks.push(
      buildChunkFromSegments(options.episodeId, chunks.length, window)
    );
  }

  return {
    normalizedText,
    transcriptHash,
    chunks,
  };
}
