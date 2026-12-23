import type { EvalCaseResult } from "./dataset";

/**
 * Checks whether every quoted substring exists verbatim inside the normalized source transcript.
 */
export function scoreVerbatimQuoteGroundedness(
  quotes: string[],
  sourceTranscript: string
): number {
  if (quotes.length === 0) return 0;
  const normalizedSource = sourceTranscript.toLowerCase().replace(/\s+/g, " ");
  let matched = 0;
  for (const quote of quotes) {
    const normalizedQuote = quote.toLowerCase().replace(/\s+/g, " ").trim();
    if (normalizedQuote.length > 0 && normalizedSource.includes(normalizedQuote)) {
      matched += 1;
    }
  }
  return Number((matched / quotes.length).toFixed(4));
}

/**
 * Checks that every inline `[N]` citation refers to an actually supplied source index.
 */
export function scoreCitationValidity(
  answer: string,
  suppliedSourceCount: number
): number {
  const matches = [...answer.matchAll(/\[(\d+)\]/g)];
  if (matches.length === 0) {
    return suppliedSourceCount === 0 ? 1 : 0;
  }
  let valid = 0;
  for (const match of matches) {
    const num = Number.parseInt(match[1], 10);
    if (num >= 1 && num <= suppliedSourceCount) valid += 1;
  }
  return Number((valid / matches.length).toFixed(4));
}

/**
 * Checks required factual phrases for completeness / factual accuracy.
 */
export function scoreRequiredConcepts(
  outputText: string,
  requiredConcepts: readonly string[]
): number {
  if (requiredConcepts.length === 0) return 1;
  const lower = outputText.toLowerCase();
  let hits = 0;
  for (const concept of requiredConcepts) {
    if (lower.includes(concept.toLowerCase())) hits += 1;
  }
  return Number((hits / requiredConcepts.length).toFixed(4));
}

/**
 * Reciprocal rank (MRR component) for top-K retrieval relevance.
 */
export function scoreReciprocalRank(
  rankedChunkIds: readonly string[],
  expectedChunkIds: readonly string[]
): number {
  const expectedSet = new Set(expectedChunkIds);
  for (let i = 0; i < rankedChunkIds.length; i += 1) {
    if (expectedSet.has(rankedChunkIds[i])) {
      return Number((1 / (i + 1)).toFixed(4));
    }
  }
  return 0;
}

/**
 * Averages each evaluation criterion across all cases that reported it.
 */
export function aggregateEvalCriteria(cases: EvalCaseResult[]) {
  const keys = [
    "factualAccuracy",
    "relevance",
    "groundedness",
    "completeness",
    "formatCompliance",
    "hallucinationResistance",
    "retrievalRelevance",
    "toolCorrectness",
  ] as const;

  const averages: Record<string, number> = {};
  for (const key of keys) {
    const vals = cases
      .map((c) => c.scores[key])
      .filter((v): v is number => typeof v === "number");
    if (vals.length > 0) {
      averages[key] = Number(
        (vals.reduce((sum, v) => sum + v, 0) / vals.length).toFixed(4)
      );
    }
  }
  return averages;
}
