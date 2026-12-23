# CastCraft — AI Podcast Content Production Assistant

CastCraft is a SaaS application foundation designed to help podcast creators, video editors, and content marketers turn episode transcripts into structured content assets and searchable knowledge:

- Podcast summaries & key takeaways
- YouTube titles, descriptions, chapters, and SEO tags
- Platform-specific social media captions
- Important verbatim quotes with speaker/timestamp metadata
- Short-form video clip ideas with hooks and editing notes
- Transcript-based Q&A powered by MongoDB Atlas Vector Search

> **Current Stage: Phase 1 (Foundation Only)**
> This phase delivers the Next.js App Router architecture, responsive SaaS dashboard, reusable UI components, Zod validation schemas, and server-only Gemini & MongoDB Atlas client wrappers. Live AI generation, database CRUD, embeddings/RAG, and authentication are intentionally deferred to later phases.

---

## Tech Stack

- **Framework:** Next.js App Router (TypeScript)
- **Styling:** Tailwind CSS v4 with centralized design tokens
- **AI SDK:** Official `@google/genai` SDK (server-only client prepared)
- **Validation:** Zod runtime schemas
- **Database:** MongoDB Atlas (`mongodb` Node.js driver + Vector Search config)
- **Icons:** Lucide React
- **Deployment Target:** Vercel

---

## Project Structure

```text
src/
├── app/                          # Next.js App Router routes & layout
│   ├── api/health/route.ts       # Read-only service readiness endpoint
│   ├── generate/page.tsx         # Generate Content (format contract preview)
│   ├── podcasts/page.tsx         # My Podcasts (empty state + data model)
│   ├── settings/page.tsx         # Settings (server-side env readiness flags)
│   ├── transcripts/page.tsx      # Transcript Library (empty state + index spec)
│   ├── globals.css               # Design tokens & Tailwind v4 @theme config
│   ├── layout.tsx                # Root layout, fonts, metadata, AppShell
│   └── page.tsx                  # Overview dashboard
├── components/
│   ├── layout/                   # AppShell, responsive Sidebar, TopHeader
│   └── ui/                       # Badge, Button/ButtonLink, Card, EmptyState, PageHeader, SectionHeader, StatCard
├── features/
│   ├── generate/                 # Output format definitions & inspector UI
│   ├── overview/                 # Overview dashboard view
│   ├── podcasts/                 # Domain types & My Podcasts view
│   ├── settings/                 # Settings types & readiness view
│   └── transcripts/              # Domain types & Transcript Library view
└── lib/
    ├── ai/                       # Server-only Google Gemini client & defaults
    ├── config/                   # Zod-validated env loader & nav config
    ├── db/                       # Server-only MongoDB Atlas client & collections
    ├── utils/                    # Class-name helper (cn)
    └── validation/               # Zod schemas (common, podcast, transcript, content)
```

---

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Environment variables:

| Variable | Required for Phase 1 | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | No (Phase 2) | Google Gemini API key (server-side only) |
| `GEMINI_MODEL` | No | Generation model override (default: `gemini-2.5-flash`) |
| `GEMINI_EMBEDDING_MODEL` | No | Embedding model override (default: `text-embedding-004`) |
| `MONGODB_URI` | No (Phase 2) | MongoDB Atlas connection string (server-side only) |
| `MONGODB_DB_NAME` | No | Database name (default: `castcraft`) |
| `MONGODB_VECTOR_INDEX_NAME` | No | Atlas Vector Search index name (default: `transcript_vector_index`) |
| `NEXT_PUBLIC_APP_URL` | No | Public base URL (default: `http://localhost:3000`) |

### 3. Run the development server

```bash
npm run dev
```

Visit `http://localhost:3000`. Check `/settings` or `GET /api/health` to verify non-secret server readiness flags.

---

## Verification Commands

```bash
npx tsc --noEmit   # TypeScript type check
npm run lint       # ESLint check
npm run build      # Production build
```

---

## Security Notes

- `src/lib/config/env.ts`, `src/lib/ai/gemini.ts`, and `src/lib/db/mongodb.ts` import `server-only`, preventing accidental bundling into client components.
- Never prefix `GEMINI_API_KEY` or `MONGODB_URI` with `NEXT_PUBLIC_`.
- Both `/settings` and `/api/health` expose only boolean readiness indicators and non-secret model/index names.

---

## Planned Next Steps (Phase 2)

1. MongoDB Atlas CRUD for podcasts, episodes, and transcripts.
2. Transcript upload parsing (`.txt`, `.srt`, `.vtt`, `.json`) and semantic chunking.
3. Gemini embedding pipeline and MongoDB Atlas Vector Search index setup.
4. Server-side Gemini structured generation endpoints using existing Zod contracts.
5. Transcript-based RAG Q&A grounded in retrieved episode chunks.
6. Authentication and multi-tenant workspace isolation.
