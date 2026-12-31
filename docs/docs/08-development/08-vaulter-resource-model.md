---
description: "Status, type, freshness, verification and review dates in Vaulter: what they mean, what is stored, and how to upgrade, back up and roll back."
---

# Vaulter: resource model

:::note In development

The value lists and limits on this page exist in
`packages/shared/types/bookmarkMetadata.ts`. The table, API, screens and search
terms are **not merged yet**. This page describes the agreed design and has to
be checked against the code when they land.

:::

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
  bookmark in any app. Saving the same link again also unarchives it.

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
search. Everything else shows Uncertain. Setting freshness back to automatic
removes your value.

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

| Field | Stored or derived | Notes |
| --- | --- | --- |
| Status | Explore, Try, Active and Reference are stored | Inbox and Archived are derived, see above |
| Type | Stored if you choose one | Otherwise derived from the URL, or empty |
| Subject | Stored | One short main category, up to 60 characters. Tags stay the free labels |
| Application | Stored | What you could use it for, up to 500 characters |
| Freshness | Stored if you choose one | Otherwise derived from the last crawl |
| Verification | Stored | |
| Last verified | Stored | Set by Verified and Failed, cleared by Unverified |
| Last reviewed | Stored | Set when you mark the resource reviewed |
| Review due | Stored | Marking it reviewed clears a date that has passed |
| Date added | Already on the bookmark | The API has `createdAt` (last saved) and `firstCreatedAt` (first saved) |

The types are repository, tool, documentation, tutorial, article, paper, video,
workflow, idea, inspiration, note and other. This is not Karakeep's own
bookmark type, which is link, text or asset.

A bookmark you have never edited shows Inbox (or Archived), the type its URL
suggests if any, Uncertain (or Broken) and Unverified. It has no subject,
application or dates.

## AI suggestions

AI is off, and nothing writes suggestions yet. The table keeps them apart from
your values so they can be added safely:

- Suggestions for type, subject and application have their own column. The
  code that writes them can't touch your values.
- They are shown as suggestions and aren't searched. Accepting one is the same
  as entering the value yourself.
- There are no suggestions for status, freshness or verification.

## Privacy

This information is only for the owner of the bookmark. Collaborators on a
shared list, public lists and RSS feeds don't get it. The list's own name and
description are shown there, so don't put private goals in them.

## Adding a type or a field later

**A type:**

1. Add it to `zResourceTypeSchema` in
   `packages/shared/types/bookmarkMetadata.ts`, and add its English label.
2. If URLs can identify it, add a rule to the shared rule table. The same table
   has to serve both display and search, or filters disagree with what is shown.
3. No migration is needed. Don't rename or remove a type that is in use. An
   unknown stored value is read as if it were empty.

**A field:**

1. Check that it can't be derived from what is already there.
2. Add an optional column to `bookmarkMetadata` in `packages/db/schema.ts` and
   generate a [migration](./03-database.md). An empty value has to mean the
   default, so existing rows need no update.
3. Add it to the contract as an optional field, so older clients keep working.
4. Keep it out of what collaborators and public lists get.

## Upgrade, backup and rollback

The table is added by migration 0106. It creates a table and doesn't change
existing ones.

### Back up first

A full backup is the database **and** the assets. The backups under
**Settings > Backups** are not enough. They export links and notes with their title,
tags, lists, note and archive flag. Uploaded files, summaries, favourites and
highlights are missing.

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
