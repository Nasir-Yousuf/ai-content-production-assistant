import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError, type GenerateContentResponse } from "@google/genai";

import {
  BASE_SYSTEM_INSTRUCTION,
  buildSystemInstruction,
  buildUserPrompt,
  classifyGeminiError,
  createRateLimiter,
  generateStructuredContent,
  GeminiServiceError,
  parseAndValidateModelJson,
  scrubSecrets,
  streamStructuredContent,
  TASK_PROMPT_TEMPLATES,
  zodToGeminiJsonSchema,
  type GeminiModelsClient,
} from "../src/lib/ai";
import {
  GENERATION_TASK_TYPES,
  TRANSCRIPT_MAX_CHARS,
  transcriptGenerationRequestSchema,
  type GenerationStreamEvent,
} from "../src/lib/validation/content";

const VALID_TRANSCRIPT =
  "[00:00] Maya: Welcome back. Today we discuss how small podcast teams streamline editing workflows by doing one structured transcript pass right after the rough cut.";

const VALID_SUMMARY_OBJ = {
  headline: "Streamlining Podcast Editing Workflows With One Transcript Pass",
  shortSummary:
    "Maya explains how small podcast teams reduce editing bottlenecks by performing a single structured transcript pass immediately after the rough cut.",
  detailedSummary:
    "In this episode excerpt, Maya highlights a practical workflow for small podcast production teams. Rather than scrambling after publication, teams perform a single structured transcript pass right after finishing the rough cut so all downstream assets stay aligned.",
  keyTakeaways: [
    "Small podcast teams can streamline workflows with one structured transcript pass after the rough cut.",
  ],
  topicsCovered: ["Podcast editing", "Transcript workflows"],
  factsVsSuggestionsNote: "Summary reflects transcript content only.",
};

const VALID_YT_TITLES_OBJ = {
  titles: [
    {
      title: "How Small Podcast Teams Save Time After the Rough Cut",
      angle: "practical",
      rationale: "Directly mirrors Maya's transcript pass recommendation.",
    },
    {
      title: "The One Transcript Step That Streamlines Podcast Editing",
      angle: "curiosity",
      rationale: "Highlights the single structured pass discussed in the clip.",
    },
    {
      title: "Stop Wasting Editing Hours on Podcast Repurposing",
      angle: "outcome",
      rationale: "Frames the workflow benefit raised by the host.",
    },
  ],
  creativeNote: "Titles are creative suggestions grounded in transcript topics.",
};

const VALID_YT_DESC_OBJ = {
  description:
    "Maya discusses how small podcast teams streamline editing workflows by running one structured transcript pass right after the rough cut.",
  keyTopics: ["Podcast editing workflows", "Transcript passes"],
  chapters: [{ timestamp: "00:00", title: "Transcript workflow intro" }],
  chaptersNote: "Timestamp extracted directly from transcript.",
  seoTags: ["podcast editing", "podcast workflow", "content repurposing"],
  suggestedCta: "Subscribe for weekly podcast production lessons.",
};

const VALID_SOCIAL_OBJ = {
  captions: [
    {
      platform: "linkedin",
      caption: "Small podcast teams save time with one structured transcript pass right after the rough cut.",
      hashtags: ["#Podcasting", "#ContentProduction"],
      creativeNote: "Framing is promotional; workflow step comes from the transcript.",
    },
  ],
};

const VALID_QUOTES_OBJ = {
  quotes: [
    {
      quote: "Today we discuss how small podcast teams streamline editing workflows.",
      speaker: "Maya",
      timestamp: "00:00",
      context: "Opening framing for the episode discussion.",
    },
  ],
  verificationNote: "Verify quote punctuation against the original audio.",
};

const VALID_CLIPS_OBJ = {
  ideas: [
    {
      title: "One Transcript Pass Workflow",
      hook: "Doing this one step after your rough cut simplifies everything.",
      angle: "Explain the structured transcript pass workflow for small teams.",
      excerptAnchor: "doing one structured transcript pass right after the rough cut",
      startTimestamp: "00:00",
      estimatedDurationSeconds: 45,
      editingNote: "Use bold kinetic captions for the opening claim.",
    },
  ],
  creativeNote: "Hooks and editing notes are creative suggestions.",
};

function makeResponse(
  text: string,
  extra?: Partial<GenerateContentResponse>
): GenerateContentResponse {
  return {
    text,
    usageMetadata: {
      promptTokenCount: 120,
      candidatesTokenCount: 80,
      totalTokenCount: 200,
    },
    ...extra,
  } as unknown as GenerateContentResponse;
}

function makeAsyncStream<T>(items: T[], errorAfterIndex?: number, err?: Error) {
  return (async function* () {
    for (let i = 0; i < items.length; i += 1) {
      yield items[i];
      if (errorAfterIndex !== undefined && i === errorAfterIndex && err) {
        throw err;
      }
    }
  })();
}

function makeMockClient(
  overrides: Partial<GeminiModelsClient>
): GeminiModelsClient {
  return {
    generateContent:
      overrides.generateContent ??
      (async () => makeResponse(JSON.stringify(VALID_SUMMARY_OBJ))),
    generateContentStream:
      overrides.generateContentStream ??
      (async () =>
        makeAsyncStream([makeResponse(JSON.stringify(VALID_SUMMARY_OBJ))])),
  };
}

describe("Zod request validation", () => {
  it("accepts valid input and applies defaults", () => {
    const parsed = transcriptGenerationRequestSchema.safeParse({
      transcript: VALID_TRANSCRIPT,
      generationType: "summary",
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.tone, "professional");
      assert.equal(parsed.data.stream, true);
    }
  });

  it("rejects empty and too-short transcripts", () => {
    assert.equal(
      transcriptGenerationRequestSchema.safeParse({
        transcript: "   ",
        generationType: "summary",
      }).success,
      false
    );
    assert.equal(
      transcriptGenerationRequestSchema.safeParse({
        transcript: "Too short transcript.",
        generationType: "summary",
      }).success,
      false
    );
  });

  it("rejects oversized transcripts", () => {
    const oversized = "a".repeat(TRANSCRIPT_MAX_CHARS + 1);
    assert.equal(
      transcriptGenerationRequestSchema.safeParse({
        transcript: oversized,
        generationType: "summary",
      }).success,
      false
    );
  });

  it("rejects invalid generation types and tones", () => {
    assert.equal(
      transcriptGenerationRequestSchema.safeParse({
        transcript: VALID_TRANSCRIPT,
        generationType: "invalid_type",
      }).success,
      false
    );
    assert.equal(
      transcriptGenerationRequestSchema.safeParse({
        transcript: VALID_TRANSCRIPT,
        generationType: "summary",
        tone: "shouting",
      }).success,
      false
    );
  });
});

describe("Prompt templates & Gemini JSON schema conversion", () => {
  it("includes anti-fabrication and prompt-injection rules in system instructions", () => {
    assert.match(BASE_SYSTEM_INSTRUCTION, /ONLY factual source/i);
    assert.match(BASE_SYSTEM_INSTRUCTION, /NEVER fabricate quotations/i);
    assert.match(BASE_SYSTEM_INSTRUCTION, /NEVER fabricate timestamps/i);
    assert.match(BASE_SYSTEM_INSTRUCTION, /<transcript>/i);

    for (const task of GENERATION_TASK_TYPES) {
      const instruction = buildSystemInstruction(task);
      assert.ok(instruction.length > BASE_SYSTEM_INSTRUCTION.length);
      const userPrompt = buildUserPrompt(task, {
        transcript: VALID_TRANSCRIPT,
        tone: "concise",
        platforms: ["linkedin"],
        targetAudience: "Indie podcasters",
        additionalInstructions: "Keep it crisp.",
      });
      assert.match(userPrompt, /<transcript>/);
      assert.match(userPrompt, /Indie podcasters/);
      assert.match(userPrompt, /Keep it crisp\./);
    }
  });

  it("strips unsupported JSON Schema keywords for Gemini compatibility", () => {
    for (const task of GENERATION_TASK_TYPES) {
      const schema = zodToGeminiJsonSchema(
        TASK_PROMPT_TEMPLATES[task].outputSchema
      );
      const serialized = JSON.stringify(schema);
      assert.equal(serialized.includes('"$schema"'), false);
      assert.equal(serialized.includes('"minLength"'), false);
      assert.equal(serialized.includes('"maxLength"'), false);
      assert.equal(schema.type, "object");
    }
  });
});

describe("Structured output parsing & validation", () => {
  it("validates all 6 task output schemas", () => {
    assert.deepEqual(
      parseAndValidateModelJson(
        JSON.stringify(VALID_SUMMARY_OBJ),
        TASK_PROMPT_TEMPLATES.summary.outputSchema
      ).headline,
      VALID_SUMMARY_OBJ.headline
    );
    assert.equal(
      parseAndValidateModelJson(
        JSON.stringify(VALID_YT_TITLES_OBJ),
        TASK_PROMPT_TEMPLATES.youtube_titles.outputSchema
      ).titles.length,
      3
    );
    assert.equal(
      parseAndValidateModelJson(
        JSON.stringify(VALID_YT_DESC_OBJ),
        TASK_PROMPT_TEMPLATES.youtube_description.outputSchema
      ).chapters.length,
      1
    );
    assert.equal(
      parseAndValidateModelJson(
        JSON.stringify(VALID_SOCIAL_OBJ),
        TASK_PROMPT_TEMPLATES.social_captions.outputSchema
      ).captions[0].platform,
      "linkedin"
    );
    assert.equal(
      parseAndValidateModelJson(
        JSON.stringify(VALID_QUOTES_OBJ),
        TASK_PROMPT_TEMPLATES.key_quotes.outputSchema
      ).quotes[0].speaker,
      "Maya"
    );
    assert.equal(
      parseAndValidateModelJson(
        JSON.stringify(VALID_CLIPS_OBJ),
        TASK_PROMPT_TEMPLATES.video_clip_ideas.outputSchema
      ).ideas[0].estimatedDurationSeconds,
      45
    );
  });

  it("handles accidental markdown JSON fences cleanly", () => {
    const fenced = "```json\n" + JSON.stringify(VALID_SUMMARY_OBJ) + "\n```";
    const result = parseAndValidateModelJson(
      fenced,
      TASK_PROMPT_TEMPLATES.summary.outputSchema
    );
    assert.equal(result.headline, VALID_SUMMARY_OBJ.headline);
  });

  it("rejects empty text, malformed JSON, and schema mismatches", () => {
    assert.throws(
      () =>
        parseAndValidateModelJson(
          "   ",
          TASK_PROMPT_TEMPLATES.summary.outputSchema
        ),
      (err: unknown) =>
        err instanceof GeminiServiceError && err.code === "INVALID_RESPONSE"
    );

    assert.throws(
      () =>
        parseAndValidateModelJson(
          "{not valid json",
          TASK_PROMPT_TEMPLATES.summary.outputSchema
        ),
      (err: unknown) =>
        err instanceof GeminiServiceError && err.code === "INVALID_RESPONSE"
    );

    assert.throws(
      () =>
        parseAndValidateModelJson(
          JSON.stringify({ headline: "Too short" }),
          TASK_PROMPT_TEMPLATES.summary.outputSchema
        ),
      (err: unknown) =>
        err instanceof GeminiServiceError &&
        err.code === "INVALID_RESPONSE" &&
        Boolean(err.issues && err.issues.length > 0)
    );
  });
});

describe("Error classification & secret scrubbing", () => {
  it("redacts API keys from error messages", () => {
    const scrubbed = scrubSecrets("bad key AIzaSyD1234567890abcdefXYZ in call");
    assert.equal(scrubbed.includes("AIza"), false);
    assert.match(scrubbed, /\[REDACTED\]/);
  });

  it("classifies Gemini ApiError status codes accurately", () => {
    assert.equal(
      classifyGeminiError(new ApiError({ message: "quota", status: 429 })).code,
      "RATE_LIMITED"
    );
    const authErr = classifyGeminiError(
      new ApiError({ message: "bad key", status: 401 })
    );
    assert.equal(authErr.code, "PROVIDER_ERROR");
    assert.equal(authErr.retryable, false);
    assert.ok(authErr.setupGuide);

    const serverErr = classifyGeminiError(
      new ApiError({ message: "overloaded", status: 503 })
    );
    assert.equal(serverErr.code, "PROVIDER_ERROR");
    assert.equal(serverErr.retryable, true);
  });
});

describe("generateStructuredContent service", () => {
  it("throws NOT_CONFIGURED with setup guide when GEMINI_API_KEY is absent", async () => {
    const previous = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await assert.rejects(
        () =>
          generateStructuredContent({
            transcript: VALID_TRANSCRIPT,
            generationType: "summary",
            stream: false,
          }),
        (err: unknown) =>
          err instanceof GeminiServiceError &&
          err.code === "NOT_CONFIGURED" &&
          err.status === 503 &&
          Boolean(err.setupGuide)
      );
    } finally {
      if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
    }
  });

  it("returns validated structured data and token usage on success", async () => {
    const result = await generateStructuredContent<"summary">(
      {
        transcript: VALID_TRANSCRIPT,
        generationType: "summary",
        stream: false,
      },
      {
        model: "gemini-2.5-flash",
        modelsClient: makeMockClient({}),
      }
    );

    assert.equal(result.generationType, "summary");
    assert.equal(result.model, "gemini-2.5-flash");
    assert.equal(result.usage?.totalTokens, 200);
    assert.equal(result.data.headline, VALID_SUMMARY_OBJ.headline);
  });

  it("retries transient 503 errors and succeeds on subsequent attempt", async () => {
    let calls = 0;
    const mock = makeMockClient({
      generateContent: async () => {
        calls += 1;
        if (calls === 1) {
          throw new ApiError({ message: "Temporary outage", status: 503 });
        }
        return makeResponse(JSON.stringify(VALID_SUMMARY_OBJ));
      },
    });

    const result = await generateStructuredContent<"summary">(
      { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: false },
      { model: "gemini-2.5-flash", modelsClient: mock, maxRetries: 2, baseRetryDelayMs: 5 }
    );

    assert.equal(calls, 2);
    assert.equal(result.data.headline, VALID_SUMMARY_OBJ.headline);
  });

  it("does not retry non-retryable 400 errors", async () => {
    let calls = 0;
    const mock = makeMockClient({
      generateContent: async () => {
        calls += 1;
        throw new ApiError({ message: "Bad request", status: 400 });
      },
    });

    await assert.rejects(
      () =>
        generateStructuredContent(
          { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: false },
          { model: "gemini-2.5-flash", modelsClient: mock, maxRetries: 2, baseRetryDelayMs: 5 }
        ),
      (err: unknown) =>
        err instanceof GeminiServiceError &&
        err.code === "PROVIDER_ERROR" &&
        err.retryable === false
    );
    assert.equal(calls, 1);
  });

  it("throws BLOCKED_CONTENT on safety finish reason", async () => {
    const mock = makeMockClient({
      generateContent: async () =>
        makeResponse("", {
          candidates: [
            { finishReason: "SAFETY" } as unknown as NonNullable<
              GenerateContentResponse["candidates"]
            >[number],
          ],
        }),
    });

    await assert.rejects(
      () =>
        generateStructuredContent(
          { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: false },
          { model: "gemini-2.5-flash", modelsClient: mock }
        ),
      (err: unknown) =>
        err instanceof GeminiServiceError && err.code === "BLOCKED_CONTENT"
    );
  });

  it("enforces request timeout with AbortSignal", async () => {
    const mock = makeMockClient({
      generateContent: async (params) => {
        const signal = params.config?.abortSignal;
        await new Promise<void>((_, reject) => {
          const t = setTimeout(() => reject(new Error("never")), 5000);
          signal?.addEventListener("abort", () => {
            clearTimeout(t);
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        });
        return makeResponse("{}");
      },
    });

    await assert.rejects(
      () =>
        generateStructuredContent(
          { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: false },
          { model: "gemini-2.5-flash", modelsClient: mock, timeoutMs: 25, maxRetries: 0 }
        ),
      (err: unknown) => err instanceof GeminiServiceError && err.code === "TIMEOUT"
    );
  });
});

describe("streamStructuredContent service", () => {
  it("streams chunks and emits validated final result", async () => {
    const fullJson = JSON.stringify(VALID_SUMMARY_OBJ);
    const half = Math.floor(fullJson.length / 2);

    const mock = makeMockClient({
      generateContentStream: async () =>
        makeAsyncStream([
          makeResponse(fullJson.slice(0, half)),
          makeResponse(fullJson.slice(half)),
        ]),
    });

    const events: GenerationStreamEvent[] = [];
    for await (const event of streamStructuredContent(
      { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: true },
      { model: "gemini-2.5-flash", modelsClient: mock }
    )) {
      events.push(event);
    }

    assert.equal(events[0]?.type, "start");
    assert.equal(events.filter((e) => e.type === "chunk").length, 2);
    const finalEvent = events[events.length - 1];
    assert.equal(finalEvent?.type, "result");
    if (finalEvent?.type === "result") {
      assert.equal(
        (finalEvent.data as typeof VALID_SUMMARY_OBJ).headline,
        VALID_SUMMARY_OBJ.headline
      );
    }
  });

  it("emits INVALID_RESPONSE error (never fake result) on malformed streamed JSON", async () => {
    const mock = makeMockClient({
      generateContentStream: async () =>
        makeAsyncStream([makeResponse('{"headline": "broken')]),
    });

    const events: GenerationStreamEvent[] = [];
    for await (const event of streamStructuredContent(
      { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: true },
      { model: "gemini-2.5-flash", modelsClient: mock }
    )) {
      events.push(event);
    }

    assert.equal(events.some((e) => e.type === "result"), false);
    const last = events[events.length - 1];
    assert.equal(last?.type, "error");
    if (last?.type === "error") {
      assert.equal(last.code, "INVALID_RESPONSE");
    }
  });

  it("retries transient error before first chunk but not mid-stream", async () => {
    let attempts = 0;
    const mockRetry = makeMockClient({
      generateContentStream: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new ApiError({ message: "Temp error", status: 503 });
        }
        return makeAsyncStream([makeResponse(JSON.stringify(VALID_SUMMARY_OBJ))]);
      },
    });

    const retryEvents: GenerationStreamEvent[] = [];
    for await (const event of streamStructuredContent(
      { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: true },
      { model: "gemini-2.5-flash", modelsClient: mockRetry, maxRetries: 1, baseRetryDelayMs: 5 }
    )) {
      retryEvents.push(event);
    }
    assert.equal(attempts, 2);
    assert.equal(retryEvents[retryEvents.length - 1]?.type, "result");

    let midAttempts = 0;
    const mockMidFail = makeMockClient({
      generateContentStream: async () => {
        midAttempts += 1;
        return makeAsyncStream(
          [makeResponse('{"headline":')],
          0,
          new ApiError({ message: "Dropped mid-stream", status: 503 })
        );
      },
    });

    const midEvents: GenerationStreamEvent[] = [];
    for await (const event of streamStructuredContent(
      { transcript: VALID_TRANSCRIPT, generationType: "summary", stream: true },
      { model: "gemini-2.5-flash", modelsClient: mockMidFail, maxRetries: 2, baseRetryDelayMs: 5 }
    )) {
      midEvents.push(event);
    }
    assert.equal(midAttempts, 1);
    assert.equal(midEvents[midEvents.length - 1]?.type, "error");
  });
});

describe("Rate limiter", () => {
  it("allows up to maxRequests then blocks with retryAfterSeconds", () => {
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 1000 });
    assert.equal(limiter.check("ip-1", 100).allowed, true);
    assert.equal(limiter.check("ip-1", 200).allowed, true);
    const blocked = limiter.check("ip-1", 300);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);
    assert.equal(limiter.check("ip-1", 1200).allowed, true);
  });
});
