import { z } from "zod";

/**
 * Optional opt-in LLM-as-a-Judge evaluator.
 *
 * IMPORTANT LIMITATIONS (never treat LLM judge scores as ground truth):
 * - Self-preference bias: Gemini may score its own outputs higher than alternatives.
 * - Verbosity bias: Longer, more polished prose can mask subtle factual omissions.
 * - Non-determinism: Even at low temperature, rubric scores may fluctuate between runs.
 * - Cost/latency: Only executes when `EVAL_LIVE_GEMINI=true` is explicitly set.
 */
export const llmJudgeScoreSchema = z.object({
  groundedness: z.number().int().min(1).max(5),
  relevance: z.number().int().min(1).max(5),
  hallucinationDetected: z.boolean(),
  rationale: z.string().trim().min(5).max(300),
});

export type LlmJudgeScore = z.infer<typeof llmJudgeScoreSchema>;

export const LLM_JUDGE_LIMITATIONS = [
  "Self-preference bias when evaluating outputs from the same model family.",
  "Verbosity bias may reward polished wording over strict conciseness.",
  "Scores are non-deterministic estimates — never treat them as ground truth.",
  "Always pair judge scores with deterministic checks (Zod, substring quote checks, citations, MRR).",
] as const;

export async function runOptionalLlmJudge(params: {
  sourceEvidence: string;
  question: string;
  answer: string;
}): Promise<LlmJudgeScore | null> {
  if (process.env.EVAL_LIVE_GEMINI !== "true" || !process.env.GEMINI_API_KEY) {
    return null;
  }

  const { GoogleGenAI } = await import("@google/genai");
  const { zodToGeminiJsonSchema } = await import("@/lib/ai/schema");

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  const response = await ai.models.generateContent({
    model,
    contents: [
      "Evaluate the assistant answer strictly against the source evidence.",
      `<evidence>\n${params.sourceEvidence}\n</evidence>`,
      `<question>\n${params.question}\n</question>`,
      `<answer>\n${params.answer}\n</answer>`,
      "Score groundedness (1–5), relevance (1–5), hallucinationDetected (boolean), and a concise rationale.",
    ].join("\n\n"),
    config: {
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: zodToGeminiJsonSchema(llmJudgeScoreSchema),
    },
  });

  const parsed = JSON.parse(response.text ?? "{}");
  const validated = llmJudgeScoreSchema.safeParse(parsed);
  return validated.success ? validated.data : null;
}
