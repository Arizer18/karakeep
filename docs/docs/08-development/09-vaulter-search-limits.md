---
description: How search and list matching work without a search engine, what was measured, and when semantic search is worth trying.
---

# Vaulter: search and matching limits

This page is about running without Meilisearch and without AI. For filters, see
the [search query language](/help/search-query-language).

## Search

Search works without Meilisearch. It then looks in the database, at titles,
URLs, link descriptions, notes, summaries, text bookmarks, file names and tags.

1. Every word has to match.
2. If no bookmark matches them all, it returns those that match at least two
   words, with rarer words counting more. Filters, exclusions and quoted
   phrases still have to hold.

Limits:

- The text of saved pages, PDFs and images isn't searched, nor are authors and
  publishers.
- It compares words, not meaning. "SQL database" doesn't find a page that only
  says PostgreSQL.
- One shared word isn't enough for the second step.
- A sentence can return weak results that happen to share two words.
- The second step uses the first 12 meaningful words, ranks up to 200 bookmarks
  and only drops filler words in English.
- With Meilisearch, page text is searched too, but every word has to match and
  there is no second step.

### Measured before the second step was built

A simulation outside the app, with 27 links and 22 queries:

| Method | 10 keyword queries | 12 natural-language queries |
| --- | --- | --- |
| Every word has to match | 10 found | 0 found |
| The same, plus page text, author and publisher | 10 found | 1 found |
| Any word, ranked by rarity | 10 in the top 3 | 9 in the top 3 |

These numbers only show the direction. 23 of the 27 links were sample data, and
the queries were written by the person measuring, after reading the titles. The
ranking that was built is similar but stricter, as it needs two words.

## Find matches on a list

**Find matches** on a manual list compares the words of the list's description,
or of text you type, with your bookmarks that aren't archived or already in the
list. It shows up to 10 results with the words that matched. Nothing is added
until you click.

It checks the newest 2,000 bookmarks. One word is enough in a title, file name
or tag, elsewhere it takes two. Dismissed results aren't remembered.

Measured with the made-up library and goals in
`packages/trpc/lib/projectMatching.test.ts`:

| | Results that fit | Fitting bookmarks found | Wrong results for goals with no match |
| --- | --- | --- | --- |
| 7 goals used for tuning | 17 of 23 (0.74) | 17 of 19 (0.89) | 1 |
| 7 goals kept apart | 8 of 14 (0.57) | 8 of 12 (0.67) | 1 |

The second row is the fairer one. Expect almost half of the results not to
fit, which is why they are called possible matches. A real library may do
better or worse.

## Why semantic search stays off

Karakeep already has semantic and hybrid search. They need an embedding
provider and a vector store, and neither is set up. The code stays as it is.

The library has about 34 bookmarks and around 30 of them are sample data. A
comparison on that would say nothing about real use.

Before trying it:

- At least 100 or so resources that you really saved.
- About 30 queries that you would really type: keywords, sentences, and some
  with no right answer. Mark the right results before running anything, and
  keep the file out of Git.
- A full [backup](./08-vaulter-resource-model.md#back-up-first).
- A choice between a local model and a hosted one. A hosted one receives the
  text of your saved pages.

Then compare keyword, semantic and hybrid search on the same queries. Turn it
on only if it clearly beats the search described above.
