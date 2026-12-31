---
description: "Status, type, freshness, verification and review dates in Vaulter: what they mean, what is stored, and how to upgrade, back up and roll back."
---

# Vaulter: resource model

You see and edit this information under **Resource** when you open a bookmark in
the web app. To change several at once, select them and choose **Edit details**:
only the fields you change are saved, and subject and use can't be set this way.
In the mobile app and the REST API you can only archive and unarchive.

## One record

The bookmark is the one record of a resource. Extra information goes into the
table `bookmarkMetadata`, with at most one row per bookmark. Deleting the
bookmark deletes the row. A bookmark without a row has the defaults, so
existing bookmarks don't change and nothing is filled in for them.

## Status

Status says what you want to do with a resource.

| Status | Meaning |
| --- | --- |
| **Inbox** | Newly saved, not yet processed |
| **Explore** | Worth investigating |
| **Try** | Something I want to experiment with |
| **Active** | Currently using or implementing it |
| **Reference** | Useful to retain, not necessarily actionable |
| **Archived** | No longer actively relevant |

Inbox and Archived aren't stored as a status:

- **Archived** is Karakeep's own archive flag. Choosing it archives the
  bookmark, and choosing any other status unarchives it.
- **Inbox** is what a bookmark shows when it isn't archived and has no status.
- Archiving keeps the earlier status, so it comes back when you unarchive the
  bookmark with Karakeep's own archive button, in any app. Saving the same link
  again also unarchives it.

## Freshness

Freshness says whether the content still holds up.

| Freshness | Meaning |
| --- | --- |
| **Current** | You consider it up to date |
| **Uncertain** | Nobody has said. This is the default |
| **Outdated** | You consider it out of date |
| **Broken** | The source can't be reached, or you marked it so |

Your own value always wins. Without one, a link shows Broken if its last crawl
failed or got a status code outside 200–299, the same rule as `is:broken` in
search. Everything else shows Uncertain. Choosing **Automatic** removes your
value.

## Verification

Verification says whether someone checked that the resource does what it
claims.

| Verification | Meaning |
| --- | --- |
| **Unverified** | Not checked. This is the default |
| **Verified** | You checked it and it holds |
| **Failed** | You checked it and it doesn't |

A summary written by AI is not a check, and neither is a successful crawl. AI
never sets this field.

## Five things that are easy to mix up

| | Question it answers | Changed by |
| --- | --- | --- |
| Status | What do I want to do with it? | You |
| Freshness | Does it still hold up? | You, or a failed crawl |
| Verification | Did I check that it works? | You |
| Age | How long ago did I save it? | Saving it, or saving it again |
| Last reviewed | When did I last look at it? | You, by marking it reviewed |

They don't change each other. An old resource isn't outdated because of its
age, and reviewing one doesn't verify it.

## Fields

| Label | Stored or derived | Notes |
| --- | --- | --- |
| Status | Explore, Try, Active and Reference are stored | Inbox and Archived are derived, see above |
| Type | Stored if you choose one | Otherwise recognised automatically, or not set |
| Subject | Stored | One short main category, up to 60 characters. Tags stay the free labels |
| Use for | Stored, as `application` | What you could use it for, up to 500 characters |
| Freshness | Stored if you choose one | Otherwise derived from the last crawl |
| Verification | Stored | The date you chose Verified or Failed is stored too. Unverified clears it |
| Reviewed | Stored, as `lastReviewedAt` | Set by **Mark as reviewed** |
| Review on | Stored, as `reviewDueAt` | The date you want to look at it again |

The date added is already on the bookmark. The API has `createdAt` (last saved)
and `firstCreatedAt` (first saved).

A bookmark you have never edited shows Inbox (or Archived), its recognised type
if any, Uncertain (or Broken) and Unverified. It has no subject, use or dates.

### Types

The types are repository, tool, documentation, tutorial, article, paper, video,
workflow, idea, inspiration, note and other. This is not Karakeep's own
bookmark type, which is link, text or asset.

These are recognised without you choosing:

- **Repository:** projects on GitHub, GitLab, Codeberg and Bitbucket, and
  package pages on npm, PyPI and crates.io.
- **Video:** video pages on YouTube, Vimeo, TikTok, Instagram, Twitch,
  Dailymotion and Loom.
- **Paper:** papers on arXiv, OpenReview, ACM, IEEE Xplore, bioRxiv, medRxiv
  and PubMed, and DOI links.
- **Documentation:** addresses starting with `docs.`, `developer.` or
  `developers.`, pages under `/docs` or `/documentation`, and a few known sites. Google Docs isn't
  included.
- **Note:** text bookmarks.

Nothing else is guessed. The type of such a bookmark is not set until you
choose one. The rules are in `packages/shared/utils/resourceType.ts`.

### Reviews

A review is due once the **Review on** date has passed. Archived bookmarks keep
their date but are never due. **Mark as reviewed** clears a date that has passed
and keeps one in the future. There are no reminders: you find due reviews with
`is:reviewdue`.

## On cards and in search

Library cards show a status you chose (Explore, Try, Active or Reference), and
a warning icon if the resource is Outdated or Broken. They show nothing for
Inbox and Archived.

You can filter by all of this except **Use for**. The terms are in the
[search query language](/help/search-query-language#status-type-freshness-verification-subject-and-review),
and the filter button in the search box has menus for them.

## What an edit triggers

Editing these details doesn't change the bookmark's modified date and doesn't
start webhooks, rules or search indexing. Archiving or unarchiving through the
status does what Karakeep's own archive button does: it changes the modified
date, sends the "edited" webhook and updates the search index. Archiving also
runs the rules for archived bookmarks.

## AI suggestions

AI is off, and nothing creates suggestions yet. The place for them exists and
is kept apart from your values:

- Suggestions for type, subject and use have their own column. The function
  that writes it, `saveAiSuggestions`, writes nothing you entered.
- A suggestion is labelled as one, and only shown where you haven't entered a
  value. It isn't searched. Accepting it is the same as entering the value
  yourself.
- There are no suggestions for status, freshness or verification.

## Privacy

This information is only for the owner of the bookmark. Collaborators on a
shared list, public lists and RSS feeds don't get it, and search only covers
your own bookmarks. The list's own name and
description are shown there, so don't put private goals in them.

## Adding a type or a field later

**A type:**

1. Add it to `zResourceTypeSchema` in
   `packages/shared/types/bookmarkMetadata.ts`, and its English label under
   `resource.type` in `translation.json`.
2. If URLs can identify it, add a rule to `RESOURCE_TYPE_RULES` in
   `packages/shared/utils/resourceType.ts`. Both the display and the search
   filter use that table, so they stay in agreement.
3. No migration is needed. Don't rename or remove a type that is in use. An
   unknown stored value is read as if you hadn't chosen one.

**A field:**

1. Check that it can't be derived from what is already there.
2. Add an optional column to `bookmarkMetadata` in `packages/db/schema.ts` and
   generate a [migration](./03-database.md). An empty value has to mean the
   default, so existing rows need no update.
3. Add it to the schemas in `bookmarkMetadata.ts`, optional in the update
   request, and read it in `packages/trpc/lib/bookmarkMetadata.ts`. A bad stored
   value must not stop the bookmark from loading.
4. Check that collaborators and public lists still don't get it.

## Known limits

- The in-app export and backup leave these fields out, and so does the CLI's
  `migrate` command.
- `subject:` matches the whole subject, not a part of it. It ignores case for
  the letters A to Z only, so "Édition" and "édition" are different.
- Text that used to be searched as words can now be a filter: `subject:`
  followed by anything, and `status:`, `type:`, `freshness:` or `verification:`
  followed by one of their values.
- In an older version of the mobile app, a smart list with `status:archived`
  can look empty where one with `is:archived` works. This comes from reading the
  code and wasn't tried.

## Upgrade, backup and rollback

The table is added by migration `0106_add_bookmark_metadata`. It creates one
empty table with two indexes and doesn't change existing ones.

On December 31, 2026 the migration and the removal of the table (see
[Roll back](#roll-back)) were rehearsed on a copy of the live database. All
checks passed, and every existing table kept its rows and values. The live
database was migrated the same day, with the same result.

### Back up first

A full backup is the database **and** the assets. The backups under
**Settings > Backups** are not enough. They export links and notes with their
title, tags, lists, note and archive flag. Uploaded files, summaries, favourites
and highlights are missing.

**The in-app export and backup do not include the fields on this page.** Status,
type, subject, application, freshness, verification and review dates are lost
if you restore from them. Only a copy of the database keeps them.

1. Stop the web app and the workers.
2. Copy the database and check the copy:

   ```sh
   sqlite3 "$DATA_DIR/db.db" ".backup '/path/to/backup/db.db'"
   sqlite3 /path/to/backup/db.db "PRAGMA integrity_check;"
   ```

3. Copy the assets folder. It is `$DATA_DIR/assets` unless `ASSETS_DIR` is
   set. If assets are in S3, back up the bucket.
4. Keep a copy of your environment settings in a safe place. They contain
   secrets.

`queue.db` only holds background jobs, and a Meilisearch index can be rebuilt.

### Upgrade

Run `pnpm db:migrate`, or start the new Docker image, which does it for you.
Try it on a copy of the database first, and compare the number of bookmarks
before and after.

### Roll back

- **Run the older version again.** This is the first choice. It ignores the
  extra table, and your values are still there when you upgrade again.
- **Restore the backup.** Stop everything, delete `db.db-wal` and `db.db-shm`
  if they exist, then put back `db.db` and the assets. Everything saved since
  the backup is lost.
- **Remove only the new table.** You lose the fields on this page and keep
  everything else. Do this only while 0106 is the newest migration. Back up,
  stop everything and start the older version afterwards, because the newer one
  adds the table again:

  ```sh
  sqlite3 "$DATA_DIR/db.db" <<'SQL'
  BEGIN;
  DROP TABLE bookmarkMetadata;
  DELETE FROM __drizzle_migrations WHERE created_at = 1798730916580;
  COMMIT;
  SQL
  ```

  The number is the `when` value of 0106 in
  `packages/db/drizzle/meta/_journal.json`.

The last way was part of the rehearsal. Before the live migration, a full backup
was also restored to a separate folder, where every table and file matched the
original. The app itself was not started on it.

### Migration dates when merging upstream

Drizzle only looks at the newest migration a database has applied, and runs the
ones with a later date. If upstream created a migration **before** our newest
one and we merge it **after**, existing databases skip it without an error. New
databases get it, so tests pass. This was reproduced with a small test database
on Drizzle's SQLite migrator.

At every upstream merge:

1. Compare the `when` values of the incoming migrations in
   `packages/db/drizzle/meta/_journal.json` with the newest `created_at` in the
   `__drizzle_migrations` table of the live database.
2. If an incoming one is older, it won't run. Stop and plan the repair on a
   copy of the database.
3. After migrating, compare the schema of that copy with a new database. They
   should be the same.
