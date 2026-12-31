---
description: What Vaulter is, how it relates to Karakeep, which of its six areas exist today, and what is deliberately left out.
---

# Vaulter: product direction

Vaulter is a personal resource library built on Karakeep. You save things you
come across, Vaulter helps you decide what they are good for, and over time it
should help you act on them and keep them up to date.

## Relationship to Karakeep

Vaulter is a fork of [Karakeep](https://github.com/karakeep-app/karakeep), not
a rewrite.

- Vaulter is the product name in the fork's own pages and new labels. Packages,
  the database, Docker images, environment variables, apps and existing text
  keep the Karakeep name.
- Bookmarks, lists, tags, search, the crawler, AI features and the API are
  Karakeep's. Existing clients should keep working.
- Changes from upstream are merged regularly, so additions go into new files
  and new tables where possible.
- The license is Karakeep's, AGPL-3.0.

The other pages of this site describe Karakeep and apply to Vaulter too. The
fork's own pages are this one, the [resource model](./08-vaulter-resource-model.md),
[search limits](./09-vaulter-search-limits.md), the
[V1 foundation](./05-personal-reference-library-v1-foundation.md) and the
[iPhone share setup](./06-iphone-share-setup.md).

## The six areas

| Area | Purpose | State |
| --- | --- | --- |
| **Library** | Collect and store resources | **Exists.** Karakeep's library, plus canvases and matching of duplicate links |
| **Intelligence** | Understand, classify, summarise and connect resources | **Started.** You can record and search status, type, subject, use, freshness and verification, see the [resource model](./08-vaulter-resource-model.md). Only the type and broken links are recognised automatically. Karakeep's AI tagging and summaries exist but are off |
| **Projects** | Connect goals to relevant resources and find knowledge gaps | **Not built.** A manual list can look for [possible matches](./09-vaulter-search-limits.md#find-matches-on-a-list) |
| **Actions** | Turn opportunities into work | **Not built** |
| **Execution** | Hand selected work to Claude Code and Codex, and receive results | **Not built.** You can export selected bookmarks with **Export for agent** and pass the file on by hand. Nothing comes back automatically |
| **Maintenance** | Review, verify and retire outdated resources | **Started.** You can set a review date, mark a resource as reviewed, and search for due reviews and for outdated or broken resources. There are no reminders, scheduled checks or review queue |

The resource model came first because the other areas depend on it.

## Left out on purpose

- **A generic task manager.** Actions will belong to a resource. They won't
  have subtasks, priorities or boards.
- **A second AI pipeline.** Karakeep already has tagging, summaries,
  embeddings and hybrid search. Those get configured and improved, not
  duplicated.
- **The bridge to local agents, for now.** Exported packs have to prove useful
  by hand first.
- **The Design Intelligence Lab.** It is a separate idea and not part of this
  codebase.

## Principles

- A resource is one bookmark. Nothing copies it to add information.
- Everything works with AI turned off.
- What you enter wins over anything a machine suggests.
- Nothing is deleted automatically because it is old or its link is broken.
