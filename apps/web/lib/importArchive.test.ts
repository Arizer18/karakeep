import fs from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  IMPORT_ARCHIVE_ENTRIES,
  parseImportFiles,
} from "@karakeep/shared/import-export";

import { ImportArchiveError, readImportArchive } from "./importArchive";

const INSTAGRAM = IMPORT_ARCHIVE_ENTRIES["instagram-saved"]!;

const fixture = (name: string) =>
  fs.readFileSync(
    path.join(
      __dirname,
      "../../../packages/shared/import-export/fixtures/instagram",
      name,
    ),
    "utf-8",
  );

const zip = (files: Record<string, string | Uint8Array>) =>
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, content]) => [
        name,
        typeof content === "string" ? strToU8(content) : content,
      ]),
    ),
  );

/** Counts the bytes read, to check that unrelated entries aren't. */
class CountingBlob extends Blob {
  bytesRead = 0;
  slice(start?: number, end?: number, contentType?: string): Blob {
    this.bytesRead += (end ?? this.size) - (start ?? 0);
    return super.slice(start, end, contentType);
  }
}

const SAVED = "your_instagram_activity/saved";

describe("readImportArchive", () => {
  it("reads the matching entries, also in a nested folder", async () => {
    const archive = zip({
      [`instagram-user-2026/${SAVED}/saved_posts.json`]:
        fixture("saved_posts.json"),
      [`instagram-user-2026/${SAVED}/saved_collections.json`]: fixture(
        "saved_collections.json",
      ),
      [`instagram-user-2026/${SAVED}/saved_music.json`]: "{}",
      "instagram-user-2026/your_instagram_activity/threads/saved_threads.json":
        "[]",
      "instagram-user-2026/media/posts/202301/photo.jpg": new Uint8Array(10),
    });

    const contents = await readImportArchive(new Blob([archive]), INSTAGRAM);

    expect(contents.files.map((f) => f.name)).toEqual([
      `instagram-user-2026/${SAVED}/saved_posts.json`,
      `instagram-user-2026/${SAVED}/saved_collections.json`,
    ]);
    expect(contents.files[0].text).toBe(fixture("saved_posts.json"));
    expect(contents.problems).toEqual([]);
  });

  it("doesn't read the media of the export", async () => {
    const media = new Uint8Array(4 * 1024 * 1024).map((_, i) => i % 251);
    const archive = zipSync({
      [`${SAVED}/saved_posts.json`]: strToU8(fixture("saved_posts.json")),
      "media/reels/202301/video.mp4": [media, { level: 0 }],
    });
    const blob = new CountingBlob([archive]);

    await readImportArchive(blob, INSTAGRAM);

    expect(archive.length).toBeGreaterThan(media.length);
    expect(blob.bytesRead).toBeLessThan(100_000);
  });

  it("parses an export with HTML and JSON once", async () => {
    const archive = zip({
      [`${SAVED}/saved_posts.html`]: fixture("saved_posts.html"),
      [`${SAVED}/saved_posts.json`]: fixture("saved_posts.json"),
      [`${SAVED}/saved_collections.json`]: fixture("saved_collections.json"),
    });
    const { files } = await readImportArchive(new Blob([archive]), INSTAGRAM);

    const parsed = parseImportFiles("instagram-saved", files);
    expect(parsed.bookmarks).toHaveLength(4);
    expect(parsed.ignoredFiles).toEqual([
      { name: `${SAVED}/saved_posts.html`, reason: "json_preferred" },
    ]);
  });

  it("returns nothing for an archive without saved files", async () => {
    const archive = zip({
      "personal_information/account_information.json": "{}",
    });
    expect(await readImportArchive(new Blob([archive]), INSTAGRAM)).toEqual({
      files: [],
      problems: [],
    });
  });

  it("rejects a file that isn't a ZIP", async () => {
    await expect(
      readImportArchive(new Blob([fixture("saved_posts.json")]), INSTAGRAM),
    ).rejects.toEqual(new ImportArchiveError("not_a_zip"));
    await expect(
      readImportArchive(new Blob([]), INSTAGRAM),
    ).rejects.toBeInstanceOf(ImportArchiveError);
  });

  it("rejects a truncated archive", async () => {
    const archive = zip({ [`${SAVED}/saved_posts.json`]: "{}" });
    // The end of central directory is still there, the directory isn't.
    const truncated = new Uint8Array([
      ...archive.slice(0, 10),
      ...archive.slice(archive.length - 22),
    ]);
    await expect(
      readImportArchive(new Blob([truncated]), INSTAGRAM),
    ).rejects.toEqual(new ImportArchiveError("corrupt"));
  });

  it("reports an entry with damaged data", async () => {
    const archive = zip({
      [`${SAVED}/saved_posts.json`]: fixture("saved_posts.json"),
    });
    // Overwrite the start of the compressed data, after the local header.
    const damaged = archive.slice();
    const dataStart = 30 + `${SAVED}/saved_posts.json`.length;
    damaged.fill(0xff, dataStart, dataStart + 16);

    const contents = await readImportArchive(new Blob([damaged]), INSTAGRAM);
    expect(contents.files).toEqual([]);
    expect(contents.problems).toEqual([
      { name: `${SAVED}/saved_posts.json`, reason: "corrupt" },
    ]);
  });

  it("reports encrypted entries and unsupported compression", async () => {
    const archive = zip({
      [`${SAVED}/saved_posts.json`]: fixture("saved_posts.json"),
      [`${SAVED}/saved_collections.json`]: fixture("saved_collections.json"),
    });
    const view = new DataView(archive.buffer);
    const centralOffset = view.getUint32(archive.length - 22 + 16, true);
    // First entry: the encryption flag. Second: method 12 (bzip2).
    view.setUint16(centralOffset + 8, 0x1, true);
    const second =
      centralOffset +
      46 +
      view.getUint16(centralOffset + 28, true) +
      view.getUint16(centralOffset + 30, true) +
      view.getUint16(centralOffset + 32, true);
    view.setUint16(second + 10, 12, true);

    const contents = await readImportArchive(new Blob([archive]), INSTAGRAM);
    expect(contents.files).toEqual([]);
    expect(contents.problems).toEqual([
      { name: `${SAVED}/saved_posts.json`, reason: "encrypted" },
      {
        name: `${SAVED}/saved_collections.json`,
        reason: "unsupported_compression",
      },
    ]);
  });

  it("reads a Zip64 archive", async () => {
    const archive = zip({
      [`${SAVED}/saved_posts.json`]: fixture("saved_posts.json"),
    });
    const eocd = archive.length - 22;
    const view = new DataView(archive.buffer);
    const entries = view.getUint16(eocd + 10, true);
    const size = view.getUint32(eocd + 12, true);
    const offset = view.getUint32(eocd + 16, true);

    const record = new DataView(new ArrayBuffer(56));
    record.setUint32(0, 0x06064b50, true);
    record.setBigUint64(4, 44n, true);
    record.setBigUint64(24, BigInt(entries), true);
    record.setBigUint64(32, BigInt(entries), true);
    record.setBigUint64(40, BigInt(size), true);
    record.setBigUint64(48, BigInt(offset), true);
    const locator = new DataView(new ArrayBuffer(20));
    locator.setUint32(0, 0x07064b50, true);
    locator.setBigUint64(8, BigInt(eocd), true);
    locator.setUint32(16, 1, true);
    const end = new DataView(archive.slice(eocd).buffer);
    end.setUint16(10, 0xffff, true);
    end.setUint32(12, 0xffffffff, true);
    end.setUint32(16, 0xffffffff, true);

    const zip64 = new Blob([
      archive.slice(0, eocd),
      record.buffer,
      locator.buffer,
      end.buffer,
    ]);
    const contents = await readImportArchive(zip64, INSTAGRAM);
    expect(contents.files.map((f) => f.text)).toEqual([
      fixture("saved_posts.json"),
    ]);
  });

  it("combines the parts of a split export", async () => {
    const part1 = zip({
      [`${SAVED}/saved_posts.json`]: fixture("saved_posts.json"),
    });
    const part2 = zip({
      [`${SAVED}/saved_collections.json`]: fixture("saved_collections.json"),
      "media/posts/1.jpg": new Uint8Array(5),
    });
    const files = (
      await Promise.all(
        [part1, part2].map((p) => readImportArchive(new Blob([p]), INSTAGRAM)),
      )
    ).flatMap((c) => c.files);

    expect(parseImportFiles("instagram-saved", files).bookmarks).toHaveLength(
      4,
    );
  });
});
