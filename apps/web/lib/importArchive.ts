import { inflateSync } from "fflate";

/**
 * Reads the files an import needs out of an export archive (ZIP) without
 * loading the archive: exports can be several GB of media. Only the central
 * directory at the end and the matching entries are read from the file, and
 * each entry is inflated on its own.
 */

export type ArchiveEntryProblem =
  | "encrypted"
  | "unsupported_compression"
  | "too_large"
  | "corrupt";

export class ImportArchiveError extends Error {
  constructor(public reason: "not_a_zip" | "corrupt") {
    super(`Can't read the archive: ${reason}`);
  }
}

export interface ImportArchiveContents {
  files: { name: string; text: string }[];
  /** Matching entries that couldn't be read. */
  problems: { name: string; reason: ArchiveEntryProblem }[];
}

// Larger than any saved-items file, smaller than what a tab can hold twice.
const MAX_ENTRY_BYTES = 256 * 1024 * 1024;
const MAX_CENTRAL_DIRECTORY_BYTES = 64 * 1024 * 1024;
const EOCD_SIZE = 22;
const MAX_COMMENT_SIZE = 0xffff;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;

async function read(blob: Blob, offset: number, length: number) {
  if (offset < 0 || length < 0 || offset + length > blob.size) {
    throw new ImportArchiveError("corrupt");
  }
  const buffer = await blob.slice(offset, offset + length).arrayBuffer();
  return new DataView(buffer);
}

const u64 = (view: DataView, offset: number) =>
  Number(view.getBigUint64(offset, true));

async function readCentralDirectoryLocation(blob: Blob) {
  if (blob.size < EOCD_SIZE) {
    throw new ImportArchiveError("not_a_zip");
  }
  const tailLength = Math.min(blob.size, EOCD_SIZE + MAX_COMMENT_SIZE);
  const tailOffset = blob.size - tailLength;
  const tail = await read(blob, tailOffset, tailLength);
  let eocd = -1;
  for (let i = tailLength - EOCD_SIZE; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new ImportArchiveError("not_a_zip");
  }

  let entries = tail.getUint16(eocd + 10, true);
  let size = tail.getUint32(eocd + 12, true);
  let offset = tail.getUint32(eocd + 16, true);
  // Zip64: the real values are in a record that the locator points to.
  const locator = eocd - 20;
  if (locator >= 0 && tail.getUint32(locator, true) === SIG_ZIP64_LOCATOR) {
    const record = await read(blob, u64(tail, locator + 8), 56);
    if (record.getUint32(0, true) !== SIG_ZIP64_EOCD) {
      throw new ImportArchiveError("corrupt");
    }
    entries = u64(record, 32);
    size = u64(record, 40);
    offset = u64(record, 48);
  } else if (size === 0xffffffff || offset === 0xffffffff) {
    throw new ImportArchiveError("corrupt");
  }
  if (size > MAX_CENTRAL_DIRECTORY_BYTES) {
    throw new ImportArchiveError("corrupt");
  }
  return { entries, size, offset };
}

interface CentralEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
}

function* centralEntries(view: DataView, count: number) {
  const decoder = new TextDecoder();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > view.byteLength || view.getUint32(p, true) !== SIG_CENTRAL) {
      throw new ImportArchiveError("corrupt");
    }
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    if (p + 46 + nameLength + extraLength > view.byteLength) {
      throw new ImportArchiveError("corrupt");
    }
    const entry: CentralEntry = {
      name: decoder.decode(
        new Uint8Array(view.buffer, view.byteOffset + p + 46, nameLength),
      ),
      flags: view.getUint16(p + 8, true),
      method: view.getUint16(p + 10, true),
      compressedSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      localHeaderOffset: view.getUint32(p + 42, true),
    };
    // Zip64 extra field: the values that didn't fit, in this order.
    let e = p + 46 + nameLength;
    const extraEnd = e + extraLength;
    while (e + 4 <= extraEnd) {
      const id = view.getUint16(e, true);
      const length = view.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        for (const key of [
          "size",
          "compressedSize",
          "localHeaderOffset",
        ] as const) {
          if (entry[key] === 0xffffffff && q + 8 <= e + 4 + length) {
            entry[key] = u64(view, q);
            q += 8;
          }
        }
      }
      e += 4 + length;
    }
    p = extraEnd + commentLength;
    yield entry;
  }
}

async function readEntry(blob: Blob, entry: CentralEntry): Promise<Uint8Array> {
  const header = await read(blob, entry.localHeaderOffset, 30);
  if (header.getUint32(0, true) !== SIG_LOCAL) {
    throw new ImportArchiveError("corrupt");
  }
  const dataOffset =
    entry.localHeaderOffset +
    30 +
    header.getUint16(26, true) +
    header.getUint16(28, true);
  const data = new Uint8Array(
    (await read(blob, dataOffset, entry.compressedSize)).buffer,
  );
  if (entry.method === 0) {
    return data;
  }
  const out = inflateSync(data, { out: new Uint8Array(entry.size) });
  if (out.length !== entry.size) {
    throw new ImportArchiveError("corrupt");
  }
  return out;
}

/** The text of the entries of `blob` whose path matches `pattern`. */
export async function readImportArchive(
  blob: Blob,
  pattern: RegExp,
): Promise<ImportArchiveContents> {
  const location = await readCentralDirectoryLocation(blob);
  const directory = await read(blob, location.offset, location.size);
  const contents: ImportArchiveContents = { files: [], problems: [] };
  const decoder = new TextDecoder();

  for (const entry of centralEntries(directory, location.entries)) {
    if (entry.name.endsWith("/") || !pattern.test(entry.name)) {
      continue;
    }
    const problem: ArchiveEntryProblem | undefined =
      entry.flags & 0x1
        ? "encrypted"
        : entry.method !== 0 && entry.method !== 8
          ? "unsupported_compression"
          : entry.size > MAX_ENTRY_BYTES
            ? "too_large"
            : undefined;
    if (problem) {
      contents.problems.push({ name: entry.name, reason: problem });
      continue;
    }
    try {
      contents.files.push({
        name: entry.name,
        text: decoder.decode(await readEntry(blob, entry)),
      });
    } catch {
      contents.problems.push({ name: entry.name, reason: "corrupt" });
    }
  }
  return contents;
}

export function isZipFile(file: File) {
  return (
    file.name.toLowerCase().endsWith(".zip") ||
    file.type === "application/zip" ||
    file.type === "application/x-zip-compressed"
  );
}
