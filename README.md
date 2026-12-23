# CastCraft — AI Podcast Content Production Assistant

CastCraft is a full-stack SaaS application built with **Next.js App Router**, **TypeScript**, **Tailwind CSS**, **Google Gemini API (`@google/genai`)**, **Zod**, **MongoDB Atlas**, and **MongoDB Atlas Vector Search**.

It helps podcast creators, video editors, and content marketers transform podcast transcripts into:

- Grounded podcast summaries & key takeaways
- YouTube title suggestions & descriptions (with verified-only chapters)
- Platform-adapted social media captions (LinkedIn, X, Instagram, TikTok)
- Verbatim important quotes
- Short-form video clip ideas anchored to transcript excerpts
- Semantic vector search across all saved podcast episodes

---

## Tech Stack

- **Framework:** Next.js 16 App Router (TypeScript, Turbopack)
- **Styling:** Tailwind CSS v4 with centralized design tokens
- **AI SDK:** Official `@google/genai` SDK (`gemini-3.5-flash-lite` for generation, `gemini-embedding-001` at `768` dims for embeddings)
- **Validation:** Zod v4 runtime schemas (single source of truth for API validation & Gemini structured JSON schemas)
- **Database:** MongoDB Atlas (`mongodb` Node.js driver v8) + Atlas Vector Search (`$vectorSearch`)
- **Testing:** Node.js built-in test runner (`node:test`) with zero extra test dependencies

---

## Environment Setup

Copy `.env.example` to `.env.local` (or `.env`) and configure:

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | Google Gemini API key (server-side only) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Text generation model |
| `GEMINI_EMBEDDING_MODEL` | `gemini-embedding-001` | Text embedding model (`text-embedding-004` shut down Jan 14, 2026) |
| `GEMINI_EMBEDDING_DIMENSIONS` | `768` | Matryoshka truncated dimensions (`128–3072`, L2-normalized) |
| `MONGODB_URI` | — | MongoDB Atlas connection string (server-side only) |
| `MONGODB_DB_NAME` | `castcraft` | Database name |
| `MONGODB_VECTOR_INDEX_NAME` | `transcript_vector_index` | Atlas Vector Search index name |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` | Base app URL |

---

## MongoDB Atlas Vector Search Index

CastCraft can create the index programmatically via **Create Index** on `/search` (`POST /api/transcripts/index-status`), or you can create it manually in MongoDB Atlas on the `transcript_chunks` collection:

- **Index name:** `transcript_vector_index`
- **Definition JSON:**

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

## Scripts

```bash
npm run dev        # Start local development server
npm test           # Run all automated tests (generation, CRUD, chunking, embeddings, RAG, tools, API)
npm run eval       # Run repeatable offline AI evaluation suite -> evals/latest-report.json
npx tsc --noEmit   # TypeScript type check
npm run lint       # ESLint check
npm run build      # Production build
```

---

## Key Features by Milestone

- **Phase 1 — Foundation:** Responsive App Router dashboard, design tokens, reusable UI components, server-only config boundaries, Zod schemas.
- **Phase 2 — Gemini Generation:** Server-only `@google/genai` service, grounded anti-hallucination prompts, structured JSON output validated by Zod, NDJSON streaming, retries, timeouts, rate limiting.
- **Phase 3 — MongoDB Atlas Persistence:** Full CRUD for podcasts, episodes, transcripts (`.txt`, `.srt`, `.vtt`, `.json` paste + upload up to 2 MB), and saved generated assets with cascading deletes and status transitions.
- **Phase 4 — Embeddings & Vector Search:** Sentence/segment-boundary chunking with overlap, deterministic chunk IDs, `gemini-embedding-001` (`768` dims, explicit L2 normalization), duplicate prevention via SHA-256 hashing, chunk embedding reuse, safe replace-after-embed recovery, Atlas `$vectorSearch` retrieval with podcast/episode pre-filters, and `/search` UI.
- **Phase 5 — Grounded RAG Assistant:** Conversational `/ask` chat UI and `POST /api/ask` NDJSON streaming endpoint, follow-up query rewriting, Jaccard overlap deduplication, context & history token budgeting, inline `[1]..[N]` citations with clickable source excerpts, insufficient-evidence refusal without hallucination, and prompt-injection tag sanitization.
- **Phase 6 — Controlled Function Calling:** `POST /api/assistant` and Auto Tools mode on `/ask` with 4 strictly allowlisted read-only tools (`searchEpisodes`, `getEpisodeDetails`, `searchTranscript`, `getTranscriptExcerpt`), Zod argument validation, server-side ownership/scope guards, iteration & tool-call caps, secret scrubbing, and live tool trace badges.
- **Phase 7 — Evaluation & Observability:** Repeatable offline evaluation harness (`npm run eval`), synthetic dataset covering all 9 AI/security dimensions, opt-in LLM-as-a-Judge helper (`EVAL_LIVE_GEMINI=true`), privacy-safe in-memory telemetry (latency, error categories, tokens, estimated USD cost), API route tests, and `/monitoring` developer dashboard.

---

## Security Notes

- `GEMINI_API_KEY` and `MONGODB_URI` are strictly server-side (`server-only` guards).
- Error handlers redact API keys (`AIza...`) and MongoDB URIs (`mongodb+srv://...`).
- Transcript text is wrapped inside `<transcript>` tags and treated strictly as untrusted source data during AI generation.
