# CastCraft — AI Podcast Content Production Assistant

CastCraft is a full-stack SaaS application built with **Next.js 16 App Router**, **TypeScript**, **Tailwind CSS v4**, **Google Gemini API (`@google/genai`)**, **Zod v4**, **MongoDB Atlas**, and **MongoDB Atlas Vector Search**.

It transforms podcast transcripts into:

- Grounded podcast summaries & key takeaways
- YouTube title suggestions & descriptions (verified-only chapters)
- Platform-adapted social media captions (LinkedIn, X, Instagram, TikTok)
- Verbatim important quotes
- Short-form video clip ideas anchored to transcript excerpts
- Semantic vector search across indexed episodes
- Grounded RAG Q&A chat with inline `[1]..[N]` citations
- Controlled Gemini function calling (`searchEpisodes`, `getEpisodeDetails`, `searchTranscript`, `getTranscriptExcerpt`)

---

## Architecture Summary

| Layer | Implementation |
| --- | --- |
| Frontend | Next.js 16 App Router, React 19, Tailwind CSS v4, responsive sidebar shell, accessible UI primitives |
| Auth & Isolation | `scrypt` password hashing (16-byte random salt, `timingSafeEqual`), 256-bit opaque session tokens stored SHA-256 hashed in MongoDB (`sessions` TTL index), `HttpOnly` `SameSite=Lax` `Secure` cookies, server-side `ownerId` isolation on every query & vector filter |
| Backend APIs | Bounded JSON/multipart body limits, Zod validation, rate limiting, security headers (`next.config.ts`), `Cache-Control: no-store` |
| Database | MongoDB Atlas (`mongodb` v8 driver) with HMR-safe connection pooling across `users`, `sessions`, `podcasts`, `episodes`, `transcripts`, `transcript_chunks`, and `generated_assets` |
| AI Generation | Official `@google/genai` SDK (`gemini-3.5-flash-lite`), Zod-derived `responseJsonSchema`, NDJSON streaming, timeouts, jittered exponential backoff |
| Embeddings & Search | `gemini-embedding-001` (`768` dims, explicit L2 normalization), sentence-boundary chunking with overlap, SHA-256 change detection & reuse, Atlas `$vectorSearch` with `ownerId`/`podcastId`/`episodeId` pre-filters |
| RAG & Tool Calling | Overlap deduplication, context & history token budgeting, insufficient-evidence refusal, XML prompt-injection sanitization, 4-tool static allowlist, max iteration & tool-call caps |
| Evals & Observability | Deterministic offline eval suite (`npm run eval`), opt-in LLM judge (`EVAL_LIVE_GEMINI=true`), privacy-safe metrics store, `/monitoring` dashboard |

---

## Environment Variables

Copy `.env.example` to `.env.local` locally, or configure these in **Vercel → Project Settings → Environment Variables**:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | — | Google Gemini API key (server-side only) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Text generation model |
| `GEMINI_EMBEDDING_MODEL` | No | `gemini-embedding-001` | Embedding model (`text-embedding-004` shut down Jan 14, 2026) |
| `GEMINI_EMBEDDING_DIMENSIONS` | No | `768` | Matryoshka truncated dimensions (`128–3072`) |
| `MONGODB_URI` | Yes | — | MongoDB Atlas SRV connection string |
| `MONGODB_DB_NAME` | No | `castcraft` | Target database name |
| `MONGODB_VECTOR_INDEX_NAME` | No | `transcript_vector_index` | Atlas Vector Search index name |
| `AUTH_SESSION_TTL_DAYS` | No | `7` | Session expiry duration (`1–30` days) |
| `ADMIN_EMAILS` | No | — | Comma-separated emails allowed to access `/monitoring` |
| `NEXT_PUBLIC_APP_URL` | No | `http://localhost:3000` | Production canonical URL |

---

## MongoDB Atlas Vector Search Index

Create the following Search Index named `transcript_vector_index` on collection `transcript_chunks` (or recreate it if upgrading from pre-Phase 8 so the `ownerId` filter field is included!):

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

1. Push your repository to GitHub (confirm `.env` / `.env.local` are **not** committed).
2. Import the repository into **Vercel** (`Framework Preset: Next.js`, default build `npm run build`).
3. Add all required environment variables (`GEMINI_API_KEY`, `MONGODB_URI`, `MONGODB_DB_NAME`, `MONGODB_VECTOR_INDEX_NAME`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_EMBEDDING_DIMENSIONS`, `ADMIN_EMAILS`, `NEXT_PUBLIC_APP_URL`).
4. In **MongoDB Atlas → Network Access**, allow Vercel egress (`0.0.0.0/0` for dynamic serverless IPs or Atlas Private Link/peering on Enterprise).
5. `vercel.json` configures `maxDuration: 60` for `/api/generate`, `/api/ask`, `/api/assistant`, and `/api/transcripts/[id]/index`.
6. Deploy and verify `GET /api/health` returns `status: "ok"`, `phase: 8`, `gemini.configured: true`, `mongodb.configured: true`, `auth.enabled: true`.

---

## Troubleshooting

- **`401 UNAUTHENTICATED` on protected routes:** Sign in at `/login` or register at `/register`. On local HTTP, cookies work automatically (`Secure` flag is enabled only when `NODE_ENV === "production"`).
- **`404` from Gemini model:** Older accounts/new keys may not have `gemini-2.5-flash`; keep `GEMINI_MODEL="gemini-3.5-flash-lite"`.
- **`$vectorSearch` returns 0 hits or index error:** Ensure `transcript_vector_index` is `READY` in Atlas and includes `ownerId`, `podcastId`, and `episodeId` filter fields.
- **MongoDB Atlas timeout on Vercel:** Confirm Atlas Network Access allows connections and `MONGODB_URI` has URL-encoded special characters in the password.

---

## Scripts

```bash
npm run dev        # Start local development server
npm test           # Run unit, integration, security, and API tests
npm run eval       # Run repeatable offline AI evaluation suite
npx tsc --noEmit   # TypeScript type check
npm run lint       # ESLint check
npm run build      # Production build
```
