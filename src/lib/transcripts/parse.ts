import {
  SUPPORTED_TRANSCRIPT_EXTENSIONS,
  TRANSCRIPT_MAX_FILE_BYTES,
  TRANSCRIPT_MAX_STORED_CHARS,
  TRANSCRIPT_MIN_STORED_CHARS,
  type TranscriptSourceFormat,
} from "@/lib/validation/transcript";

export interface TranscriptAnalysis {
  wordCount: number;
  charCount: number;
  hasTimestamps: boolean;
  speakerLabelsIncluded: boolean;
}

const TIMESTAMP_PATTERN =
  /(?:\[\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?\s*\])|(?:\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3})|(?:\b\d{1,2}:\d{2}(?::\d{2})?\b)/;

const JSON_TIMESTAMP_PATTERN =
  /"(?:start|end|startTime|endTime|timestamp|offset|startSeconds|endSeconds)"\s*:/i;

const SPEAKER_LABEL_PATTERN =
  /(?:^|\n)\s*(?:\[\s*\d{1,2}:\d{2}(?::\d{2})?\s*\]\s*)?[A-Z][A-Za-z0-9 ._-]{0,36}(?:\s*\([^)]{1,24}\))?\s*:\s+\S+/m;

const ALLOWED_MIME_TYPES = new Set([
  "text/plain",
  "text/vtt",
  "text/srt",
  "application/x-subrip",
  "application/json",
  "text/json",
  "application/octet-stream", // Some browsers send this for .srt/.vtt
  "",
]);

/**
 * Computes transcript metadata without modifying original text or timestamps.
 */
export function analyzeTranscriptText(
  rawText: string,
  sourceFormat: TranscriptSourceFormat
): TranscriptAnalysis {
  const trimmed = rawText.trim();
  const charCount = trimmed.length;
  const wordCount = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;

  const hasTimestamps =
    sourceFormat === "srt" || sourceFormat === "vtt"
      ? TIMESTAMP_PATTERN.test(trimmed)
      : sourceFormat === "json"
        ? JSON_TIMESTAMP_PATTERN.test(trimmed) || TIMESTAMP_PATTERN.test(trimmed)
        : TIMESTAMP_PATTERN.test(trimmed);

  const speakerLabelsIncluded =
    sourceFormat === "json"
      ? /"speaker"\s*:/i.test(trimmed) || SPEAKER_LABEL_PATTERN.test(trimmed)
      : SPEAKER_LABEL_PATTERN.test(trimmed);

  return {
    wordCount,
    charCount,
    hasTimestamps,
    speakerLabelsIncluded,
  };
}

export interface ValidatedUploadedTranscript {
  sourceFormat: TranscriptSourceFormat;
  originalFilename: string;
  rawText: string;
}

export class TranscriptFileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscriptFileValidationError";
  }
}

function getFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf(".");
  if (lastDot === -1 || lastDot === filename.length - 1) return "";
  return filename.slice(lastDot + 1).toLowerCase();
}

/**
 * Validates an uploaded transcript File (extension, MIME type, size, encoding,
 * and JSON syntax for .json files) while preserving raw text and timestamps verbatim.
 */
export async function validateUploadedTranscriptFile(
  file: File
): Promise<ValidatedUploadedTranscript> {
  const safeName = file.name.replace(/[/\\]/g, "_").trim() || "transcript.txt";
  const ext = getFileExtension(safeName);

  if (
    !SUPPORTED_TRANSCRIPT_EXTENSIONS.includes(
      ext as TranscriptSourceFormat
    )
  ) {
    throw new TranscriptFileValidationError(
      `Unsupported file extension ".${ext || "unknown"}". Allowed formats: ${SUPPORTED_TRANSCRIPT_EXTENSIONS.map((e) => `.${e}`).join(", ")}.`
    );
  }

  const normalizedMime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new TranscriptFileValidationError(
      `Unsupported file MIME type "${normalizedMime}". Upload a plain text, SRT, VTT, or JSON transcript file.`
    );
  }

  if (file.size === 0) {
    throw new TranscriptFileValidationError("The uploaded file is empty.");
  }

  if (file.size > TRANSCRIPT_MAX_FILE_BYTES) {
    throw new TranscriptFileValidationError(
      `File exceeds the maximum allowed size of ${(TRANSCRIPT_MAX_FILE_BYTES / (1024 * 1024)).toFixed(0)} MB.`
    );
  }

  const rawText = (await file.text()).replace(/^\uFEFF/, "").trim();

  if (rawText.length < TRANSCRIPT_MIN_STORED_CHARS) {
    throw new TranscriptFileValidationError(
      `Transcript must contain at least ${TRANSCRIPT_MIN_STORED_CHARS} characters.`
    );
  }

  if (rawText.length > TRANSCRIPT_MAX_STORED_CHARS) {
    throw new TranscriptFileValidationError(
      `Transcript text exceeds the ${TRANSCRIPT_MAX_STORED_CHARS.toLocaleString("en-US")} character limit.`
    );
  }

  const sourceFormat = ext as TranscriptSourceFormat;

  if (sourceFormat === "json") {
    try {
      JSON.parse(rawText);
    } catch {
      throw new TranscriptFileValidationError(
        "The uploaded .json file does not contain valid JSON."
      );
    }
  }

  return {
    sourceFormat,
    originalFilename: safeName,
    rawText,
  };
}
