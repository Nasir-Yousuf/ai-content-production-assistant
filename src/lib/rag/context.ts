import type { SearchResultDto } from "@/lib/db/models";
import {
  RAG_DEFAULT_MIN_SCORE,
  RAG_DEFAULT_TOP_K,
  RAG_MAX_CONTEXT_CHARS,
  RAG_MAX_HISTORY_CHARS,
  RAG_MAX_HISTORY_MESSAGES,
  type RagContextStats,
  type RagHistoryMessage,
  type RagSourceDto,
} from "@/lib/validation/rag";

export interface ContextSelectionOptions {
  maxChunks?: number;
  minScore?: number;
  maxContextChars?: number;
}

function tokenizeForOverlap(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const word of a) {
    if (b.has(word)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Filters irrelevant chunks, removes exact and near-duplicate overlapping chunks,
 * enforces context character budget, and assigns sequential citation numbers `[1]..[N]`.
 */
export function selectEvidenceChunks(
  rawChunks: SearchResultDto[],
  options?: ContextSelectionOptions
): {
  sources: RagSourceDto[];
  stats: Omit<RagContextStats, "historyMessagesUsed">;
} {
  const maxChunks = options?.maxChunks ?? RAG_DEFAULT_TOP_K;
  const minScore = options?.minScore ?? RAG_DEFAULT_MIN_SCORE;
  const maxContextChars = options?.maxContextChars ?? RAG_MAX_CONTEXT_CHARS;

  const sorted = [...rawChunks]
    .filter((chunk) => chunk.score >= minScore && chunk.text.trim().length > 0)
    .sort((a, b) => b.score - a.score);

  const seenIds = new Set<string>();
  const keptTokenSets: Array<{ episodeId: string; tokens: Set<string> }> = [];
  const deduplicated: SearchResultDto[] = [];

  for (const chunk of sorted) {
    if (seenIds.has(chunk.chunkId)) continue;
    seenIds.add(chunk.chunkId);

    const tokens = tokenizeForOverlap(chunk.text);
    const isNearDuplicate = keptTokenSets.some(
      (existing) =>
        existing.episodeId === chunk.episodeId &&
        jaccardSimilarity(existing.tokens, tokens) >= 0.85
    );
    if (isNearDuplicate) continue;

    keptTokenSets.push({ episodeId: chunk.episodeId, tokens });
    deduplicated.push(chunk);
  }

  const sources: RagSourceDto[] = [];
  let contextChars = 0;

  for (const chunk of deduplicated) {
    if (sources.length >= maxChunks) break;

    const trimmedText = chunk.text.trim();
    const overhead = 140; // XML wrapper & metadata attributes
    const addition = trimmedText.length + overhead;

    if (sources.length > 0 && contextChars + addition > maxContextChars) {
      break;
    }

    const finalText =
      trimmedText.length > maxContextChars
        ? trimmedText.slice(0, maxContextChars)
        : trimmedText;

    contextChars += finalText.length + overhead;
    sources.push({
      citationNumber: sources.length + 1,
      chunkId: chunk.chunkId,
      transcriptId: chunk.transcriptId,
      episodeId: chunk.episodeId,
      ...(chunk.episodeTitle ? { episodeTitle: chunk.episodeTitle } : {}),
      podcastId: chunk.podcastId,
      ...(chunk.podcastTitle ? { podcastTitle: chunk.podcastTitle } : {}),
      chunkIndex: chunk.chunkIndex,
      text: finalText,
      score: chunk.score,
      ...(chunk.startSeconds !== undefined
        ? { startSeconds: chunk.startSeconds }
        : {}),
      ...(chunk.endSeconds !== undefined ? { endSeconds: chunk.endSeconds } : {}),
      ...(chunk.startTimestamp ? { startTimestamp: chunk.startTimestamp } : {}),
      ...(chunk.endTimestamp ? { endTimestamp: chunk.endTimestamp } : {}),
      ...(chunk.speaker ? { speaker: chunk.speaker } : {}),
    });
  }

  return {
    sources,
    stats: {
      retrievedChunks: rawChunks.length,
      deduplicatedChunks: deduplicated.length,
      usedChunks: sources.length,
      contextChars,
      estimatedContextTokens: Math.ceil(contextChars / 4),
    },
  };
}

/**
 * Retains only the most recent conversation turns within message and char budgets.
 */
export function trimConversationHistory(
  history: readonly RagHistoryMessage[],
  maxMessages = RAG_MAX_HISTORY_MESSAGES,
  maxTotalChars = RAG_MAX_HISTORY_CHARS
): RagHistoryMessage[] {
  const kept: RagHistoryMessage[] = [];
  let totalChars = 0;

  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (kept.length >= maxMessages) break;
    const msg = history[i];
    const content = msg.content.trim();
    if (!content) continue;
    if (kept.length > 0 && totalChars + content.length > maxTotalChars) break;
    const bounded =
      content.length > maxTotalChars
        ? content.slice(0, maxTotalChars)
        : content;
    totalChars += bounded.length;
    kept.unshift({ role: msg.role, content: bounded });
  }

  return kept;
}

/**
 * Enriches short follow-up questions with recent user context for better vector retrieval
 * while keeping the query well inside embedding bounds.
 */
export function buildRetrievalQuery(
  question: string,
  history: readonly RagHistoryMessage[]
): string {
  const trimmed = question.trim();
  if (trimmed.length >= 60 || history.length === 0) {
    return trimmed;
  }

  const lastUserTurn = [...history]
    .reverse()
    .find((msg) => msg.role === "user");
  if (!lastUserTurn) {
    return trimmed;
  }

  const contextSnippet = lastUserTurn.content.trim().slice(0, 180);
  return `${contextSnippet} — Follow-up: ${trimmed}`.slice(0, 400);
}

/**
 * Neutralizes XML closing tags inside untrusted transcript text so embedded text
 * cannot escape `<evidence_chunk>` delimiters.
 */
function sanitizeEvidenceText(text: string): string {
  return text.replace(/<\/?(?:evidence_chunk|transcript_evidence|user_question|conversation_history)[^>]*>/gi, "[filtered-tag]");
}

function escapeAttr(value: string): string {
  return value.replace(/"/g, "'").replace(/[\r\n]+/g, " ").trim();
}

export function formatEvidenceBlock(sources: readonly RagSourceDto[]): string {
  return sources
    .map((source) => {
      const attrs = [
        `citation="[${source.citationNumber}]"`,
        `episode="${escapeAttr(source.episodeTitle ?? source.episodeId)}"`,
      ];
      if (source.podcastTitle) {
        attrs.push(`podcast="${escapeAttr(source.podcastTitle)}"`);
      }
      if (source.speaker) {
        attrs.push(`speaker="${escapeAttr(source.speaker)}"`);
      }
      if (source.startTimestamp) {
        const range = source.endTimestamp
          ? `${source.startTimestamp}-${source.endTimestamp}`
          : source.startTimestamp;
        attrs.push(`timestamp="${escapeAttr(range)}"`);
      }

      return `<evidence_chunk ${attrs.join(" ")}>\n${sanitizeEvidenceText(source.text)}\n</evidence_chunk>`;
    })
    .join("\n\n");
}
