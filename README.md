# CastCraft — AI Podcast Content Production Assistant

> **Production-architected, multi-tenant AI SaaS application** that transforms raw podcast transcripts into grounded, publish-ready content assets, semantic vector search, citation-backed RAG Q&A, and controlled Gemini function calling.

Built incrementally across **8 disciplined engineering stages** using **Next.js 16 App Router**, **TypeScript**, **Tailwind CSS v4**, **Google Gemini (`@google/genai`)**, **Zod v4**, **MongoDB Atlas**, and **MongoDB Atlas Vector Search**.

![Next.js](https://img.shields.io/badge/Next.js-16_App_Router-111827?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5_Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Gemini-@google%2Fgenai-4338CA?style=flat-square&logo=google&logoColor=white)
![MongoDB Atlas](https://img.shields.io/badge/MongoDB_Atlas-Vector_Search-00684A?style=flat-square&logo=mongodb&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-v4_Schemas-3068B7?style=flat-square)
![Tests](https://img.shields.io/badge/Tests-64%2F64_Passing-15803D?style=flat-square)
![Evals](https://img.shields.io/badge/AI_Evals-9%2F9_(100%25)-15803D?style=flat-square)

---

## Why This Project Stands Out

Most AI demos stop at a single prompt glued to a client component. **CastCraft** is engineered the way real AI products ship in production:

- **Single-source-of-truth structured outputs:** Zod v4 schemas simultaneously validate HTTP payloads, compile into Gemini `responseJsonSchema` contracts, and enforce strict runtime parsing on streamed responses.
- **Empirical vector embedding engineering:** Uses Google's current **`gemini-embedding-001`** (`text-embedding-004` was shut down Jan 14, 2026) with **Matryoshka Representation Learning (MRL)** truncation (`outputDimensionality: 768`) and **explicit L2 normalization** — verified live after measuring raw truncated norm `0.5807`.
- **Anti-hallucination RAG pipeline:** Sentence-boundary chunking with overlap, deterministic SHA-256 content addressing, Jaccard overlap deduplication, context & history token budgeting, follow-up query rewriting, inline `[1]..[N]` citations, and **fast-exit refusal** (zero LLM call when retrieval yields no qualifying evidence).
- **Controlled tool use (function calling):** Static 4-tool allowlist (`searchEpisodes`, `getEpisodeDetails`, `searchTranscript`, `getTranscriptExcerpt`), Zod argument validation, server-side ownership & scope enforcement, `thoughtSignature` preservation across multi-turn Gemini calls, and deterministic loop termination (`FunctionCallingConfigMode.NONE`).
- **Defense-in-depth security & multi-tenancy:** Zero-dependency `scrypt` password hashing, SHA-256 hashed opaque session tokens stored in MongoDB with TTL expiry, `HttpOnly`/`SameSite=Lax`/`Secure` cookies, server-only SDK boundaries, XML prompt-injection delimiter neutralization, secret scrubbing, and `ownerId` isolation on **both** CRUD queries **and** Atlas `$vectorSearch` pre-filters.
- **Measurable quality & observability:** Repeatable offline evaluation harness (`npm run eval`) scoring 8 quality dimensions across 9 categories, opt-in LLM-as-a-Judge with documented biases, privacy-safe p95 latency/error/cost telemetry, and a developer `/monitoring` dashboard.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Next.js 16 Client (React 19 + Tailwind v4)"]
    UI["Dashboard · Podcasts · Transcripts · Generate · Search · Ask AI · Monitoring"]
  end

  subgraph Server["Server Boundary (server-only + Security Headers)"]
    AUTH["Auth & Sessions<br/>(scrypt + SHA-256 TTL)"]
    API["App Router API Routes<br/>(Zod · Rate Limit · Body Caps)"]
    GEN["Structured Gen Service<br/>(NDJSON Streaming · Retries)"]
    EMB["Chunking & Embedding<br/>(MRL 768d + L2 Norm)"]
    RAG["Grounded RAG Engine<br/>(Dedup · Token Budget · Citations)"]
    TOOLS["Function-Calling Agent<br/>(Allowlist · Scope Guards)"]
    OBS["Observability Store<br/>(p95 Latency · Tokens · Cost)"]
  end

  subgraph Cloud["External Services"]
    GEMINI["Google Gemini API<br/>(gemini-3.5-flash-lite & gemini-embedding-001)"]
    ATLAS["MongoDB Atlas<br/>(7 Collections + $vectorSearch)"]
  end

  UI -->|HttpOnly Cookie| API
  API --> AUTH
  API --> GEN
  API --> EMB
  API --> RAG
  API --> TOOLS
  GEN & EMB & RAG & TOOLS --> GEMINI
  AUTH & GEN & EMB & RAG & TOOLS --> ATLAS
  API --> OBS
```

### Controlled Function-Calling & RAG Execution Loop

```mermaid
sequenceDiagram
  actor User
  participant API as POST /api/assistant
  participant Agent as Tool Orchestrator
  participant Gemini as @google/genai
  participant Guard as Allowlist + Zod + Auth
  participant DB as MongoDB Atlas / $vectorSearch

  User->>API: Natural-language question
  API->>API: Verify HttpOnly session & derive ownerId
  API->>Agent: Question + scoped context + history
  Agent->>Gemini: Prompt + 4 FunctionDeclarations (mode: AUTO)
  Gemini-->>Agent: FunctionCall(s) + thoughtSignature
  loop Up to MAX_TOOL_ITERATIONS (4) / MAX_TOTAL_TOOL_CALLS (8)
    Agent->>Guard: Validate tool name, Zod args, ownerId & scope
    Guard-->>DB: Scoped read-only query / vector search
    DB-->>Agent: Sanitized metadata & excerpts (no embeddings)
    Agent->>Gemini: createPartFromFunctionResponse (untrusted data)
    Gemini-->>Agent: Next tool call OR grounded final answer
  end
  Agent-->>User: NDJSON stream (tool trace + sources + final answer)
```

---

## Key Features

| Module | Route / Endpoint | Highlights |
| --- | --- | --- |
| **Auth & Sessions** | `/login`, `/register`, `/api/auth/*` | `scrypt` hashing (16-byte salt, `timingSafeEqual`), 256-bit opaque session tokens stored SHA-256 hashed with MongoDB TTL expiry, revocation on logout |
| **Podcast & Episode CRUD** | `/podcasts`, `/podcasts/[id]`, `/episodes/[id]` | Full lifecycle CRUD, cascading deletes (show → episodes → transcripts → chunks → assets), denormalized `podcastId` sync on move |
| **Transcript Library** | `/transcripts`, `/api/transcripts/*` | Paste or upload `.txt`, `.srt`, `.vtt`, `.json` (max `2 MB`), MIME/extension/JSON validation, verbatim timestamp & speaker preservation |
| **AI Content Generation** | `/generate`, `POST /api/generate` | Summaries, YouTube titles, YouTube descriptions (verified-only chapters), social captions (LinkedIn/X/Instagram/TikTok), verbatim quotes, short-form clip ideas; NDJSON streaming + Zod validation + Save to Episode |
| **Embeddings & Vector Search** | `/search`, `POST /api/search`, `/api/transcripts/[id]/index` | Configurable sentence-boundary chunking & overlap, SHA-256 duplicate prevention, partial chunk embedding reuse, safe replace-after-embed failure recovery, Atlas `$vectorSearch` with `ownerId`/`podcastId`/`episodeId` pre-filters |
| **Grounded RAG Q&A** | `/ask` (Direct RAG), `POST /api/ask` | Follow-up query rewriting, Jaccard overlap deduplication, `12k`-char context cap, inline `[1]..[N]` citations, zero-evidence refusal without LLM call |
| **Controlled Tool Calling** | `/ask` (Auto Tools), `POST /api/assistant` | 4 allowlisted read-only tools, Zod arg validation, ownership/scope guards, live tool trace badges (`toolName • durationMs`) |
| **Monitoring & Evals** | `/monitoring`, `GET /api/monitoring`, `npm run eval` | Privacy-safe latency (avg/p95), error categories, token usage, estimated USD cost, and repeatable evaluation results |

---

## What I Learned Building CastCraft

This project pushed me well beyond calling an LLM SDK. Here are the concrete AI, backend, and security lessons I solved along the way:

1. **Verifying live model APIs instead of trusting outdated docs:**
   - Researching before coding caught that Google's `text-embedding-004` was deprecated and shut down on **January 14, 2026**, requiring migration to **`gemini-embedding-001`**.
   - Live API smoke testing caught that `gemini-2.5-flash` returned `404` for newer API keys — updating cleanly to **`gemini-3.5-flash-lite`**.
2. **Matryoshka embedding truncation requires L2 normalization:**
   - Calling `gemini-embedding-001` with `outputDimensionality: 768` returned a raw vector norm of **`0.5807`** (not `1.0`). Implementing explicit **`l2Normalize()`** guarantees accurate cosine/dot-product ranking inside MongoDB Atlas Vector Search.
3. **Streaming and structured outputs don't conflict if you validate at the boundary:**
   - Using **NDJSON streaming** lets users see live generation progress immediately while the UI promotes raw deltas into rich structured cards **only** after the complete JSON passes strict Zod validation. Malformed output emits a typed `INVALID_RESPONSE` event instead of broken UI.
4. **Preventing hallucinations is an architectural problem, not just a prompt tweak:**
   - Separating factual fields from creative suggestion fields, making `timestamp`/`speaker` strictly optional, short-circuiting RAG with `0` hits before invoking Gemini, verifying verbatim quotes with substring matching, and escaping XML delimiters (`</evidence_chunk>`) all work together as structural guardrails.
5. **Gemini 3.x function calling requires preserving model `content` parts:**
   - Passing back the exact `candidate.content` (including `thoughtSignature` when emitted) keeps multi-turn tool-calling round-trips compliant with `@google/genai` v3. Paired with a static allowlist, Zod validation, `FunctionCallingConfigMode.NONE` on the final turn, and `ownerId` checks, the model can never execute arbitrary code or read unauthorized records.
6. **Tenant isolation must extend into vector search indexes:**
   - Filtering MongoDB CRUD by `ownerId` isn't enough if `$vectorSearch` returns another user's chunks. Adding `ownerId` as an explicit **Atlas Vector Search pre-filter field** ensures isolation at the index layer before scoring.
7. **Deterministic evals catch regressions that vibes miss:**
   - Building an offline evaluation suite (`npm run eval`) caught an actual ranking tie (`0.875` MRR → fixed cleanly to `1.000`) without burning paid API tokens. And separating deterministic metrics from opt-in **LLM-as-a-Judge** keeps evaluation honest about self-preference and verbosity biases.
8. **Next.js 16 `cacheComponents` & security hygiene:**
   - Wrapping `usePathname()` hooks and server-side session redirects (`ProtectedPageGate`) inside `<Suspense>` enabled partial prerendering (`◐`) across protected routes without leaking protected markup to unauthenticated visitors.

---

## AI Engineering Vocabulary & Patterns Applied

- **Retrieval-Augmented Generation (RAG)** with asymmetric embeddings (`RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY`)
- **Matryoshka Representation Learning (MRL)** dimension truncation + explicit **L2 normalization**
- **Content-addressable chunking** (SHA-256 `transcriptHash` & `contentHash`) for idempotent indexing & incremental embedding reuse
- **Jaccard similarity deduplication** for overlapping sliding-window retrieval chunks
- **Token-budgeted context engineering** & conversational follow-up query rewriting
- **Structured Outputs** via single-source-of-truth Zod → JSON Schema compilation (`responseJsonSchema`)
- **Controlled Function Calling / Agentic Tool Loop** with static allowlisting, `thoughtSignature` preservation, and iteration caps
- **Prompt-Injection Defense** via XML delimiter isolation, closing-tag neutralization, and untrusted-data framing
- **LLM-as-a-Judge** (opt-in) paired with deterministic evaluation metrics (**MRR**, **verbatim substring groundedness**, **citation validity**)
- **Exponential backoff with jitter**, `AbortController` timeouts, request-size caps, and secret scrubbing

---

## Verification & Evaluation Results

Every stage passed automated verification before committing:

| Suite | Command | Result |
| --- | --- | --- |
| Unit, Integration, Security & API Tests | `npm test` | **64/64 passed** across 20 suites |
| Offline AI Evaluation Suite | `npm run eval` | **9/9 passed (100%)** across all 9 categories |
| TypeScript Strict Check | `npx tsc --noEmit` | **0 errors** |
| ESLint | `npm run lint` | **0 errors, 0 warnings** |
| Next.js Production Build | `npm run build` | **31/31 routes compiled** (Turbopack) |

Latest offline evaluation report (`evals/latest-report.json`):
- **Factual Accuracy:** `100%` · **Relevance:** `100%` · **Groundedness:** `100%` · **Completeness:** `100%`
- **Output Format Compliance:** `100%` · **Hallucination Resistance:** `100%` · **Retrieval Relevance (MRR):** `100%` · **Tool Correctness:** `100%`

> **Honest note on offline evals:** Deterministic evals prove structural guardrails, Zod contracts, refusal logic, prompt-injection escaping, and ranking math without calling paid APIs. They do **not** replace human review or live end-to-end quality benchmarks on unseen podcasts. Opt in to live LLM judging with `EVAL_LIVE_GEMINI=true`.

---

## Staged Git Commit History

Each milestone was built, verified, and committed cleanly in sequence:

```text
cfb0890 feat(auth): add secure session auth, tenant isolation, and production hardening
a08ccfd feat(eval): add AI evaluation harness, observability telemetry, and monitoring view
3372794 feat(tools): add controlled Gemini function calling with Zod validation and auth guards
7c8e726 feat(rag): build grounded transcript Q&A assistant with citations and streaming
284bdc4 feat(search): add Gemini embeddings, chunking pipeline, and Atlas Vector Search
e466d8b feat(db): implement MongoDB Atlas CRUD for podcasts, episodes, transcripts, and assets
701c2b8 feat(ai): integrate server-side Gemini generation, grounded prompts, and streaming
ad2cbcd chore(foundation): scaffold Next.js workspace, design system, and UI primitives
```

---

## Local Setup & Environment Variables

```bash
git clone https://github.com/Nasir-Yousuf/ai-content-production-assistant.git
cd ai-content-production-assistant
npm install
cp .env.example .env.local   # On PowerShell: Copy-Item .env.example .env.local
npm run dev
```

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | — | Google Gemini API key (server-side only; never `NEXT_PUBLIC_`) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Text generation & tool-calling model |
| `GEMINI_EMBEDDING_MODEL` | No | `gemini-embedding-001` | Embedding model |
| `GEMINI_EMBEDDING_DIMENSIONS` | No | `768` | Matryoshka truncated dimensions (`128–3072`) |
| `MONGODB_URI` | Yes | — | MongoDB Atlas SRV connection string |
| `MONGODB_DB_NAME` | No | `castcraft` | Target MongoDB database |
| `MONGODB_VECTOR_INDEX_NAME` | No | `transcript_vector_index` | Atlas Vector Search index name |
| `AUTH_SESSION_TTL_DAYS` | No | `7` | Session expiry duration (`1–30` days) |
| `ADMIN_EMAILS` | No | — | Comma-separated emails allowed to access `/monitoring` |
| `NEXT_PUBLIC_APP_URL` | No | `http://localhost:3000` | Canonical application URL |

### MongoDB Atlas Vector Search Index (`transcript_chunks`)

Index name: **`transcript_vector_index`**

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "ownerId"
    },
    {
      "type": "filter",
      "path": "podcastId"
    },
    {
      "type": "filter",
      "path": "episodeId"
    }
  ]
}
```

---

## Vercel Deployment Guide

1. Push the repository to GitHub (verify `.env` / `.env.local` are ignored).
2. Import into **Vercel** (`Framework Preset: Next.js`, Build Command: `npm run build`).
3. Configure the environment variables listed above in **Vercel → Project Settings → Environment Variables**.
4. In **MongoDB Atlas → Network Access**, allow Vercel egress (`0.0.0.0/0` for dynamic serverless IPs or Private Link on Enterprise).
5. `vercel.json` sets `maxDuration: 60` for `/api/generate`, `/api/ask`, `/api/assistant`, and `/api/transcripts/[id]/index`.
6. After deploy, verify `GET /api/health` returns `status: "ok"`, `phase: 8`, `gemini.configured: true`, `mongodb.configured: true`, and `auth.enabled: true`.

---

## Known Trade-Offs & Production Roadmap

Being transparent about what would evolve next for enterprise scale:

1. **Distributed rate limiting & observability:** Current sliding-window rate limits and the telemetry ring buffer run in per-instance memory. Replace with **Upstash Redis / Vercel WAF** and **OpenTelemetry / Axiom / Sentry** for multi-region consistency.
2. **Account lifecycle:** Add email verification, password-reset tokens, and OAuth/MFA (or integrate Auth.js/Clerk) before onboarding external customers.
3. **Nonce-based CSP:** `next.config.ts` enforces `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`. Add a strict nonce-based `Content-Security-Policy` once final deployment domains are locked.
4. **Live evaluation corpus:** Expand `evals/dataset.ts` with real anonymized podcast episodes and periodic live `EVAL_LIVE_GEMINI=true` regression runs in CI.

---

## Scripts

```bash
npm run dev        # Start local Next.js dev server
npm test           # Run 64 unit, integration, security & API tests
npm run eval       # Run repeatable offline AI evaluation suite
npx tsc --noEmit   # Strict TypeScript check
npm run lint       # ESLint check
npm run build      # Production Turbopack build
```

---

## License

Built as a portfolio full-stack AI engineering project by [Nasir Yousuf](https://github.com/Nasir-Yousuf).
