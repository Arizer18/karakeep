---
sidebar_position: 9
slug: search-query-language
description: Find any bookmark in Karakeep with search qualifiers for tags, lists, dates, types, and more, and combine them with and, or, and parentheses.
---

# Search Query Language

Karakeep provides a search query language to filter and find bookmarks. Here are all the supported qualifiers and how to use them:

## Basic Syntax

- Use spaces to separate multiple conditions (implicit AND)
- Use `and`/`or` keywords for explicit boolean logic
- Prefix qualifiers with `-` or `!` to negate them (e.g., `-is:archived` or `!is:archived`)
- Use parentheses `()` for grouping conditions (note that groups can't be negated)

## Qualifiers

Here's a comprehensive table of all supported qualifiers:

| Qualifier                        | Description                                                                                                                                                                                               | Example Usage                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `is:fav`                         | Favorited bookmarks                                                                                                                                                                                       | `is:fav`                                     |
| `is:archived`                    | Archived bookmarks                                                                                                                                                                                        | `-is:archived`                               |
| `is:tagged`                      | Bookmarks that has one or more tags                                                                                                                                                                       | `is:tagged`                                  |
| `is:inlist`                      | Bookmarks that are in one or more lists                                                                                                                                                                   | `is:inlist`                                  |
| `is:oncanvas`                    | Bookmarks placed on one or more of your canvases                                                                                                                                                          | `-is:oncanvas`                               |
| `has:notes`                      | Bookmarks that have a non-empty note                                                                                                                                                                      | `has:notes`                                  |
| `has:highlights`                 | Bookmarks that have one or more highlights                                                                                                                                                                | `has:highlights`                             |
| `is:link`, `is:text`, `is:media` | Bookmarks that are of type link, text or media                                                                                                                                                            | `is:link`                                    |
| `is:broken`                      | Bookmarks with broken/failed links (crawl failures or non-2xx status codes)                                                                                                                               | `is:broken`                                  |
| `url:<value>`                    | Match bookmarks with URL substring                                                                                                                                                                        | `url:example.com`                            |
| `title:<value>`                  | Match bookmarks with title substring                                                                                                               | `title:example`                              |
|                                  | Supports quoted strings for titles with spaces                                                                                                   | `title:"my title"`                           |
| `#<tag>` or `tag:<tag>`          | Match bookmarks with specific tag                                                                                                                                                                         | `#important` or `tag:important`              |
|                                  | Supports quoted strings for tags with spaces                                                                                                                                                              | `#"work in progress"` or `tag:"work in progress"` |
| `list:<name>`                    | Match bookmarks in specific list                                                                                                                                                                          | `list:reading`                               |
|                                  | Supports quoted strings for list names with spaces                                                                                                                                                        | `list:"to review"`                           |
| `canvas:<name>`                  | Match bookmarks placed on your canvas with this name. Names are matched ignoring case, and every canvas with the name counts                                                                              | `canvas:moodboard`                           |
|                                  | Supports quoted strings for canvas names with spaces                                                                                                                                                      | `canvas:"mood board"`                        |
| `after:<date>`                   | Bookmarks created on or after date (YYYY-MM-DD)                                                                                                                                                           | `after:2023-01-01`                           |
| `before:<date>`                  | Bookmarks created on or before date (YYYY-MM-DD)                                                                                                                                                          | `before:2023-12-31`                          |
| `feed:<name>`                    | Bookmarks imported from a particular rss feed                                                                                                                                                             | `feed:Hackernews`                            |
| `source:<value>`                 | Match bookmarks from a specific source. Valid values: `api`, `web`, `cli`, `mobile`, `extension`, `singlefile`, `rss`, `import`                                                                          | `source:rss` `-source:web`                   |
| `age:<time-range>`               | Match bookmarks based on how long ago they were created. Use `<` or `>` to indicate the maximum / minimum age of the bookmarks. Supported units: `d` (days), `w` (weeks), `m` (months), `y` (years). | `age:<1d` `age:>2w` `age:<6m` `age:>3y` |
| `status:<value>`                 | Match bookmarks by status. Valid values: `inbox`, `explore`, `try`, `active`, `reference`, `archived`. A bookmark without a status is in the inbox, and `status:archived` is the same as `is:archived` | `status:try` `-status:inbox` |
| `type:<value>`                   | Match bookmarks by resource type, whether you chose it or it follows from the link. Valid values: `repository`, `tool`, `documentation`, `tutorial`, `article`, `paper`, `video`, `workflow`, `idea`, `inspiration`, `note`, `other`. For links, text and media, use `is:link`, `is:text` and `is:media` | `type:article` |
| `freshness:<value>`              | Match bookmarks by freshness. Valid values: `current`, `uncertain`, `outdated`, `broken`. If you haven't set it, it's `broken` when the last crawl failed and `uncertain` otherwise | `freshness:outdated` |
| `verification:<value>`           | Match bookmarks by whether you verified them. Valid values: `unverified`, `verified`, `failed` | `verification:verified` |
| `subject:<name>`                 | Match bookmarks with this subject. The whole subject has to match, ignoring case | `subject:design` |
|                                  | Supports quoted strings for subjects with spaces | `subject:"web design"` |
| `is:reviewdue`                   | Bookmarks whose review date has passed, except archived ones | `is:reviewdue` |

### Status, type, freshness, verification, subject and review

- They match what you see on your own bookmarks. Search only covers your own bookmarks, so in a shared list these filters never reveal another person's status or other details.
- Negating one, such as `-type:article`, also matches bookmarks that have no value.
- A value that isn't in the list, such as `status:done`, is searched as plain text.
- After another qualifier they're part of the name: `#type:article` is the tag "type:article".
- Older versions of the mobile app don't know these qualifiers and show them as plain text. The server still applies them, so searches and smart lists return the right bookmarks.

You don't have to type them: the filter button in the search box and the smart list form have menus for them.

### Examples

```plaintext
# Find favorited bookmarks from 2023 that are tagged "important"
is:fav after:2023-01-01 before:2023-12-31 #important

# Find archived bookmarks that are either in "reading" list or tagged "work"
is:archived and (list:reading or #work)

# Find bookmarks that are not tagged or not in any list
-is:tagged or -is:inlist

# Find bookmarks that have notes but no highlights
has:notes -has:highlights

# Find favourites that aren't on the "mood board" canvas yet
is:fav -canvas:"mood board"

# Find tutorials and articles you want to try
status:try (type:tutorial or type:article)

# Find outdated bookmarks that are due for review
freshness:outdated is:reviewdue

# Find bookmarks with "React" in the title
title:React
```

## Combining Conditions

You can combine multiple conditions using boolean logic:

```plaintext
# Find favorited bookmarks from 2023 that are tagged "important"
is:fav after:2023-01-01 before:2023-12-31 #important

# Find archived bookmarks that are either in "reading" list or tagged "work"
is:archived and (list:reading or #work)

# Find bookmarks that are not favorited and not archived
-is:fav -is:archived

# Using ! as an alias for negation
!is:fav !is:archived

# Using tag: as an alias for #
tag:important tag:"work in progress"
```

## Text Search

Any text not part of a qualifier will be treated as a full-text search:

```plaintext
# Search for "machine learning" in bookmark content
machine learning

# Combine text search with qualifiers
machine learning is:fav
```
