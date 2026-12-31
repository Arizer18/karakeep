# Vaulter: V1 foundation

This page was written on December 22, 2026, when the project was called the
Personal Reference Library.  It is now called Vaulter.  The plan and the video
proposal below are kept as a record.  For what exists and what comes next, see
the [product direction](./07-vaulter-product-direction.md).

## Baseline

This project starts from Karakeep without replacing its records, SQLite
database, queue, Meilisearch index, or vector-store abstraction.  The canonical
reference remains the `bookmarks` row and its type-specific relation.  This
document records the inspected baseline before product UI work begins.

The local verification environment was started with `pnpm dev:worktree` on
December 22, 2026.  The seeded admin created
`https://example.com/karakeep-foundation-verification`, saw it in the Home
library, and reopened its preview.  The preview resolved the page title to
"Example Domain".  That record exists only in the ignored local seed data, not
in source control.

## Architecture overview

Karakeep is a pnpm/Turborepo monorepo.  The web client is Next.js/React;
business operations are tRPC procedures also exposed through Hono REST routes;
Drizzle persists to SQLite.  A SQLite-backed queue dispatches background work.
The worker process runs crawling, inference, embeddings, search indexing,
assets, imports, feeds, rules, webhooks, backups, and video download workers.

```text
Web / mobile / extension / CLI / MCP
              |
        Hono REST + tRPC
              |
    tRPC models and procedures
              |
 SQLite canonical data + filesystem/S3 assets
              |
       SQLite job queues
      /       |        \\
Crawler   Inference   Search / embeddings
      |       |        /
  metadata + assets   Meilisearch / vector-store plugin
              |
          Web library UI
```

## Component map

| Concern | Primary implementation | Notes |
| --- | --- | --- |
| Bookmark creation and ingestion | `packages/trpc/routers/bookmarks.ts`, `packages/trpc/models/bookmarks.ts`; REST in `packages/api/routes/bookmarks.ts`; UI composer in `apps/web/components/dashboard/NewItemButton.tsx` | Handles link, text, and asset bookmarks; deduplicates links per user; sends jobs and webhook events. Import, feed, extension, CLI, mobile, and MCP clients feed the same model. |
| Canonical schema | `packages/db/schema.ts` | `bookmarks` holds shared state; `bookmarkLinks`, `bookmarkTexts`, `bookmarkAssets`, `assets`, tags, and list join tables hold the type-specific and relational data. Migrations are in `packages/db/drizzle/`. |
| Metadata extraction | `apps/workers/workers/crawlerWorker.ts`, `crawler/localCrawler.ts`, `utils/html/*` | Link jobs crawl through Chromium when configured, or a browserless fallback; extracted title, description, favicon, images, readable content, screenshots, PDFs, and provider-specific metadata are associated with the existing bookmark. |
| AI tagging and summaries | `apps/workers/workers/inference/inferenceWorker.ts`, `tagging.ts`, `summarize.ts` | OpenAI-compatible inference is optional. User settings, custom prompts, status fields, and reindexing are already implemented. |
| Search and embeddings | `packages/trpc/lib/search.ts`, bookmark `searchBookmarks`; `apps/workers/workers/searchWorker.ts`, `embeddingsWorker.ts` | Full text uses the search plugin: Meilisearch or Turbopuffer if configured, otherwise the database itself ([limits](./09-vaulter-search-limits.md)). Semantic/hybrid retrieval uses the vector-store abstraction and reciprocal-rank fusion; neither requires changing bookmark records. |
| Library presentation | `apps/web/app/dashboard/*`, `apps/web/components/dashboard/bookmarks/*`, `BookmarksGrid.tsx`, `BookmarkCard.tsx`, `LinkCard.tsx`, `AssetCard.tsx`, `TextCard.tsx` | The dashboard already distinguishes card types, has responsive grid behavior, a preview route/modal, hover-capable action controls, and view options. |
| Lists and collections | `packages/trpc/routers/lists.ts`, `packages/trpc/models/lists.ts`, `apps/web/components/dashboard/lists/*` | Supports normal, smart, collaborative, and public lists through `bookmarkLists` plus `bookmarksInLists`; preserve this structure for collections. |
| Worker orchestration | `apps/workers/index.ts` | Registers queues independently and allows workers to be enabled/disabled via configuration. |
| Existing video support | `apps/workers/workers/videoWorker.ts` | It is an on-demand/automatic link-video downloader that stores an MP4 asset. It is not a transcription or enrichment pipeline. |

## Local development setup

### Recommended isolated setup

1. Install Node and pnpm in the versions the repository pins in `.nvmrc` and
   `package.json`.
2. Clone the repository and create a feature branch.
3. Run `pnpm dev:worktree` from the repository root.  The script installs
   dependencies, creates `.env` with an isolated `DATA_DIR` and secret,
   applies the seed snapshot, migrates both databases, and starts web and
   workers on the first available port from 3100–3199.
4. Open the printed `/signin` URL and use `test1@example.com` / `test1234`.
   It has a representative set of 24 bookmarks, assets, lists, tags, and
   metadata.

This machine was configured with Homebrew Node 26 and the pinned pnpm was
downloaded by Corepack.  Its active baseline is at
`http://localhost:3100`; Karakeep selected port 3100 for this checkout.

### Optional full integrations

Docker is required for the one-command `./start-dev.sh` workflow and the
Docker Compose development stack.  It provides Meilisearch and headless
Chrome.  Without Docker, `pnpm dev:worktree` remains useful with seeded data,
but without `MEILI_ADDR` search uses the database and doesn't cover the text of
saved pages ([limits](./09-vaulter-search-limits.md)), and new-link crawling
runs without a configured remote Chrome.  Configure an inference API key only
when testing AI features.

## Proposed UI customization plan

Canvases were added after this plan was written, so its last word on them in
step 5 no longer holds.

1. **Baseline visual mode:** add an opt-in library display mode at the web
   card/grid layer, without changing queries, routes, APIs, or schema.  Favor
   `CardImage` and existing image/video assets; use a robust favicon/gradient
   fallback when media is absent.
2. **Progressive disclosure:** keep title as the minimum accessible label;
   hide source, tags, dates, descriptions, and actions visually until
   hover/focus.  Use the existing preview/modal and action bar rather than
   duplicate controls.  Keyboard focus must reveal equivalent information;
   touch taps should select/reveal controls before following the item action.
3. **Responsive grid:** adapt the current `BookmarksGrid` breakpoints and
   masonry/card sizing, while preserving pagination, selection, drag-to-list,
   archive/favorite, and empty/loading states.
4. **Search and filters:** retain the existing search page/query language and
   search-mode selector.  Move advanced filters into view options or a compact
   overlay instead of removing them.
5. **Collections:** retain ordinary and smart lists as the collection system;
   refine their presentation after the primary library mode is stable.  Do not
   build an infinite canvas in V1.
6. **Validation:** add focused component tests, test the seeded library in
   browser at desktop and phone widths/light and dark themes, and capture
   before/after screenshots for each visual increment.

## Video-processing integration proposal (not implemented)

Treat an external processor as an **optional enrichment service**, not a
source of truth or a replacement media/search stack.

1. Add a provider interface behind a feature flag, e.g.
   `VIDEO_ENRICHMENT_PROVIDER=vts`, base URL, auth token, timeouts, and a
   disabled-by-default setting.
2. Add a Karakeep queue job triggered explicitly from a link bookmark or by a
   future rule.  The job submits the original URL and a Karakeep correlation
   ID; it records only external job/recording IDs and status in a new,
   bookmark-owned enrichment table.  It must be idempotent and retry-safe.
3. On completion, ingest an immutable enrichment payload: transcript, summary,
   chapter/key-moment timecodes, language, thumbnail/frame references, and a
   deep link.  Store derived text as a bookmark-associated asset or dedicated
   enrichment record; never overwrite `bookmarkLinks.url`, manually edited
   title, note, tags, or Karakeep summary.
4. Reuse Karakeep's `triggerSearchReindex` and embedding pipeline for a
   concise searchable transcript representation.  Preserve the provider’s
   timecodes for preview/reader rendering; do not query the provider at every
   library search.
5. Prototype only after a contract test fixture exists.  Verify cancellation,
   deletion propagation, quota behavior, user isolation, failed jobs, and
   provider unavailability.  No VTS/YTK code, containers, schema, or UI are
   integrated in V1 foundation.

VTS is a suitable future *service boundary*: it accepts URLs/files, exposes
status/transcript/summary operations, provides timestamped semantic search,
and describes its API as stable enough to depend on but not formally versioned.
Its separate Postgres/pgvector/Redis and local model runtime should remain
isolated from Karakeep’s SQLite/Meilisearch architecture.  YTK is useful as a
product reference for inspectable transcripts, thumbnails, frames, timecoded
moments, and local semantic search; its Markdown-vault/ChromaDB persistence is
not proposed for Karakeep.

## Known technical and licensing constraints

- **License:** Karakeep is AGPL-3.0.  VTS is AGPL-3.0-only (its delivery
  contract is MIT); YTK is MIT.  A modified Karakeep/VTS network service must
  satisfy the respective source-availability obligations.  Confirm the
  intended deployment and distribution model with counsel before adding VTS
  code or shipping a combined service.
- **VTS readiness:** its API is not formally versioned, so integration must
  pin a tested version and use contract tests.  It requires substantial
  operational dependencies (Docker/Podman, Postgres + pgvector, Redis/Valkey,
  yt-dlp, ffmpeg, Whisper, model runtime; optional diarization) and may need a
  multi-gigabyte local model.
- **Security/privacy:** saved URLs, videos, transcripts, prompts, and derived
  text can be personal data.  Send data to an enrichment service only after
  explicit opt-in, bind credentials per deployment, and delete or redact
  derived data when its canonical bookmark is deleted.
- **Media rights:** downloading and retaining video can violate site terms,
  copyright, or user expectations.  Keep processing explicit, respect
  jurisdiction/platform terms, and retain source attribution.
- **Crawling/search:** headless Chrome and Meilisearch are optional in local
  development but needed to validate complete link-ingestion and page-text
  search.  AI tagging/summarization and embeddings also require configured
  providers.
- **Compatibility:** existing mobile and extension clients consume the same
  tRPC/API contracts.  UI-first changes should remain server-compatible and
  feature-gated where client behavior could vary.

## External references

- [Karakeep repository](https://github.com/karakeep-app/karakeep)
- [VTS repository and architecture](https://github.com/gorynychzmey/vts)
- [YTK repository](https://github.com/pablomoli/ytk)
