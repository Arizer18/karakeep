import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import {
  bookmarks,
  VISUAL_CANVAS_ITEM_KINDS,
  visualCanvasItems,
  visualCanvases,
} from "@karakeep/db/schema";

import type { AuthedContext } from "../index";
import { createScopedAuthedProcedure, router } from "../index";

// Canvases have their own scope: bookmark-only API keys don't reach them.
const proc = createScopedAuthedProcedure("canvases");

const zCanvasName = z.string().trim().min(1).max(100);

// Nesting and copying limits, so a single request stays cheap.
const MAX_DEPTH = 50;
const MAX_COPY_CANVASES = 100;
const MAX_COPY_ITEMS = 10000;
// Rich text (Lexical JSON) and sketches (up to 1000 strokes) are big.
const MAX_DATA_CHARS = 768_000;
// All of a canvas's data together, per save.
const MAX_SAVE_DATA_CHARS = 16_000_000;

type Kind = (typeof VISUAL_CANVAS_ITEM_KINDS)[number];
type Json = Record<string, unknown>;
type ItemRow = typeof visualCanvasItems.$inferSelect;

const zColor = z.string().max(32);
const zFinite = z.number().finite();

const zStyle = z
  .object({
    color: zColor.optional(),
    locked: z.boolean().optional(),
    collapsed: z.boolean().optional(),
    rotation: zFinite.min(-360).max(360).optional(),
    hide: z
      .object({
        image: z.boolean().optional(),
        title: z.boolean().optional(),
        url: z.boolean().optional(),
        description: z.boolean().optional(),
        source: z.boolean().optional(),
      })
      .optional(),
    caption: z.string().max(2000).optional(),
  })
  .passthrough()
  .refine((s) => JSON.stringify(s).length <= 4000, "Style is too large");

const zEnd = z
  .object({
    itemId: z.string().max(64).optional(),
    anchor: z
      .object({ x: zFinite.min(0).max(1), y: zFinite.min(0).max(1) })
      .optional(),
    point: z.object({ x: zFinite, y: zFinite }).optional(),
  })
  .refine(
    (end) => !!end.itemId || !!end.point,
    "A line end needs a card or a point",
  );

// Each kind's payload. Unknown keys are kept (card bodies may add their own
// presentation data); the whole payload is size-limited.
const zDataByKind: Record<Kind, z.ZodTypeAny> = {
  bookmark: z.object({}).passthrough(),
  note: z
    .object({ doc: z.unknown().optional(), longForm: z.boolean().optional() })
    .passthrough(),
  column: z.object({}).passthrough(),
  board: z.object({ canvasId: z.string().min(1).max(64) }).passthrough(),
  connector: z
    .object({
      from: zEnd,
      to: zEnd,
      curve: z.object({ x: zFinite, y: zFinite }).nullable().optional(),
      arrowStart: z.boolean().optional(),
      arrowEnd: z.boolean().optional(),
      label: z.string().max(500).optional(),
      color: zColor.optional(),
      weight: zFinite.min(0.5).max(20).optional(),
    })
    .passthrough(),
  todo: z
    .object({
      title: z.string().max(500).optional(),
      items: z
        .array(
          z.object({
            id: z.string().max(64),
            text: z.string().max(2000),
            done: z.boolean(),
          }),
        )
        .max(500),
    })
    .passthrough(),
  table: z
    .object({
      rows: z.array(z.array(z.string().max(2000)).max(50)).max(200),
    })
    .passthrough(),
  sketch: z
    .object({
      strokes: z
        .array(
          z.object({
            points: z.array(z.array(zFinite).min(2).max(3)).max(5000),
            color: zColor,
            size: zFinite.min(0.1).max(200),
          }),
        )
        .max(1000),
    })
    .passthrough(),
};

const itemInput = z
  .object({
    id: z.string().max(64).optional(),
    bookmarkId: z.string().nullable(),
    kind: z.enum(VISUAL_CANVAS_ITEM_KINDS),
    x: zFinite,
    y: zFinite,
    // Lines are only as big as their bounding box, which can be flat.
    width: zFinite.min(0).max(20000),
    height: zFinite.min(0).max(20000),
    content: z.string().max(20000),
    // Left out (by clients that predate them): keep what's stored.
    parentItemId: z.string().max(64).nullable().optional(),
    style: zStyle.optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((item, ctx) => {
    if ((item.kind === "bookmark") !== (item.bookmarkId !== null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Canvas item kind and bookmark reference must match",
      });
    }
    const min = item.kind === "connector" ? 0 : 20;
    if (item.width < min || item.height < min) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Canvas item is too small",
      });
    }
    if (item.data === undefined) return;
    if (JSON.stringify(item.data).length > MAX_DATA_CHARS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Canvas item data is too large",
      });
      return;
    }
    const parsed = zDataByKind[item.kind].safeParse(item.data);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue.message,
          path: ["data", ...issue.path],
        });
      }
    }
  });

async function getOwnedCanvas(ctx: AuthedContext, canvasId: string) {
  const [canvas] = await ctx.db
    .select()
    .from(visualCanvases)
    .where(
      and(
        eq(visualCanvases.id, canvasId),
        eq(visualCanvases.userId, ctx.user.id),
      ),
    );
  if (!canvas) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Canvas not found" });
  }
  return canvas;
}

/** The canvas and its ancestors, nearest first. */
async function getAncestry(ctx: AuthedContext, canvasId: string) {
  const path: { id: string; name: string; parentCanvasId: string | null }[] =
    [];
  let id: string | null = canvasId;
  while (id && path.length <= MAX_DEPTH) {
    if (path.some((c) => c.id === id)) break; // Defensive: no cycles.
    const [row] = await ctx.db
      .select({
        id: visualCanvases.id,
        name: visualCanvases.name,
        parentCanvasId: visualCanvases.parentCanvasId,
      })
      .from(visualCanvases)
      .where(
        and(eq(visualCanvases.id, id), eq(visualCanvases.userId, ctx.user.id)),
      );
    if (!row) break;
    path.push(row);
    id = row.parentCanvasId;
  }
  return path;
}

/**
 * Board cards may only show the user's own canvases, and never a canvas that
 * contains (or is) the canvas they're on.
 */
async function checkBoardRefs(
  ctx: AuthedContext,
  canvasId: string,
  childIds: string[],
) {
  if (!childIds.length) return;
  const owned = await ctx.db
    .select({ id: visualCanvases.id })
    .from(visualCanvases)
    .where(
      and(
        eq(visualCanvases.userId, ctx.user.id),
        inArray(visualCanvases.id, childIds),
      ),
    );
  const ownedIds = new Set(owned.map((row) => row.id));
  if (childIds.some((id) => !ownedIds.has(id))) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Board not found" });
  }
  const ancestors = new Set(
    (await getAncestry(ctx, canvasId)).map((c) => c.id),
  );
  if (childIds.some((id) => ancestors.has(id))) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A board can't be placed inside itself",
    });
  }
}

async function checkBookmarkRefs(ctx: AuthedContext, ids: string[]) {
  if (!ids.length) return;
  const owned = await ctx.db
    .select({ id: bookmarks.id })
    .from(bookmarks)
    .where(and(eq(bookmarks.userId, ctx.user.id), inArray(bookmarks.id, ids)));
  const ownedIds = new Set(owned.map((row) => row.id));
  if (ids.some((id) => !ownedIds.has(id))) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Bookmark not found" });
  }
}

interface Point {
  x: number;
  y: number;
}
interface End {
  itemId?: string;
  anchor?: Point;
  point?: Point;
}
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Points a line end at `resolve(itemId)`. An end whose card is gone stays
 * where that card was (or at `fallback`), detached.
 */
function remapEnd(
  end: End,
  resolve: (id: string) => string | undefined,
  gone: (id: string) => Box | undefined,
  fallback: Point,
): End {
  if (!end.itemId) return end;
  const id = resolve(end.itemId);
  if (id) return { ...end, itemId: id };
  const box = gone(end.itemId);
  const a = end.anchor ?? { x: 0.5, y: 0.5 };
  return {
    point:
      end.point ??
      (box
        ? { x: box.x + a.x * box.width, y: box.y + a.y * box.height }
        : fallback),
  };
}

/** Rewrites the item references inside a line's payload. */
export function remapConnector(
  data: Json,
  resolve: (id: string) => string | undefined,
  gone: (id: string) => Box | undefined,
  bbox: Box,
): Json {
  const out = { ...data };
  if (data.from) {
    out.from = remapEnd(data.from as End, resolve, gone, {
      x: bbox.x,
      y: bbox.y,
    });
  }
  if (data.to) {
    out.to = remapEnd(data.to as End, resolve, gone, {
      x: bbox.x + bbox.width,
      y: bbox.y + bbox.height,
    });
  }
  return out;
}

const boardChildId = (item: { kind: string; data?: unknown }) => {
  const id = (item.data as Json | null | undefined)?.canvasId;
  return item.kind === "board" && typeof id === "string" ? id : null;
};

// Spelled out: inside a single-table select drizzle leaves columns
// unqualified, which would resolve to the subquery's own table.
const itemCount = sql<number>`(SELECT count(*) FROM "visualCanvasItems" AS "i" WHERE "i"."canvasId" = "visualCanvases"."id")`;

export const canvasesAppRouter = router({
  // Every canvas of the user, nested boards included (`parentCanvasId` tells
  // them apart), with how many items each has.
  list: proc.query(({ ctx }) =>
    ctx.db
      .select({
        id: visualCanvases.id,
        userId: visualCanvases.userId,
        name: visualCanvases.name,
        parentCanvasId: visualCanvases.parentCanvasId,
        viewportX: visualCanvases.viewportX,
        viewportY: visualCanvases.viewportY,
        zoom: visualCanvases.zoom,
        version: visualCanvases.version,
        createdAt: visualCanvases.createdAt,
        itemCount,
      })
      .from(visualCanvases)
      .where(eq(visualCanvases.userId, ctx.user.id))
      .orderBy(asc(visualCanvases.createdAt)),
  ),
  create: proc
    .input(
      z.object({
        name: zCanvasName,
        // Creates a nested board; saving its card in the parent keeps it there.
        parentCanvasId: z.string().nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.parentCanvasId) {
        await getOwnedCanvas(ctx, input.parentCanvasId);
      }
      const [row] = await ctx.db
        .insert(visualCanvases)
        .values({
          userId: ctx.user.id,
          name: input.name,
          parentCanvasId: input.parentCanvasId ?? null,
        })
        .returning();
      return row;
    }),
  rename: proc
    .input(z.object({ canvasId: z.string(), name: zCanvasName }))
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      await ctx.db
        .update(visualCanvases)
        .set({ name: input.name })
        .where(eq(visualCanvases.id, canvas.id));
      return { ok: true };
    }),
  // Deletes one canvas. Boards nested in it are kept, as top-level canvases;
  // its board cards are removed. Bookmarks are untouched.
  delete: proc
    .input(z.object({ canvasId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      ctx.db.transaction((tx) => {
        tx.update(visualCanvases)
          .set({ parentCanvasId: null })
          .where(
            and(
              eq(visualCanvases.userId, ctx.user.id),
              eq(visualCanvases.parentCanvasId, canvas.id),
            ),
          )
          .run();
        const cards = tx
          .delete(visualCanvasItems)
          .where(
            and(
              inArray(
                visualCanvasItems.canvasId,
                tx
                  .select({ id: visualCanvases.id })
                  .from(visualCanvases)
                  .where(eq(visualCanvases.userId, ctx.user.id)),
              ),
              eq(visualCanvasItems.kind, "board"),
              sql`json_extract(${visualCanvasItems.data}, '$.canvasId') = ${canvas.id}`,
            ),
          )
          .returning({ canvasId: visualCanvasItems.canvasId })
          .all();
        const touched = [
          ...new Set(
            cards.map((c) => c.canvasId).filter((id) => id !== canvas.id),
          ),
        ];
        if (touched.length) {
          // Their items changed: open copies must notice.
          tx.update(visualCanvases)
            .set({ version: sql`${visualCanvases.version} + 1` })
            .where(inArray(visualCanvases.id, touched))
            .run();
        }
        // Items cascade.
        tx.delete(visualCanvases).where(eq(visualCanvases.id, canvas.id)).run();
      });
      return { ok: true };
    }),
  get: proc
    .input(z.object({ canvasId: z.string() }))
    .query(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      const items = await ctx.db
        .select()
        .from(visualCanvasItems)
        .where(eq(visualCanvasItems.canvasId, canvas.id))
        .orderBy(asc(visualCanvasItems.sortOrder));
      return { canvas, items };
    }),
  // The path from the top-level canvas down to this one.
  breadcrumbs: proc
    .input(z.object({ canvasId: z.string() }))
    .query(async ({ ctx, input }) => {
      await getOwnedCanvas(ctx, input.canvasId);
      return (await getAncestry(ctx, input.canvasId))
        .reverse()
        .map(({ id, name }) => ({ id, name }));
    }),
  saveViewport: proc
    .input(
      z.object({
        canvasId: z.string(),
        viewportX: z.number().finite(),
        viewportY: z.number().finite(),
        zoom: z.number().finite().min(0.1).max(4),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      await ctx.db
        .update(visualCanvases)
        .set({
          viewportX: input.viewportX,
          viewportY: input.viewportY,
          zoom: input.zoom,
        })
        .where(eq(visualCanvases.id, canvas.id));
      return { ok: true };
    }),
  save: proc
    .input(
      z.object({
        canvasId: z.string(),
        items: z
          .array(itemInput)
          .max(1000)
          .refine(
            (items) =>
              items.reduce(
                (n, i) => n + (i.data ? JSON.stringify(i.data).length : 0),
                0,
              ) <= MAX_SAVE_DATA_CHARS,
            "The canvas is too large",
          ),
        // The version the client's items are based on. When given, the save is
        // rejected if the canvas changed since; without it the last write wins.
        baseVersion: z.number().int().nonnegative().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      await checkBookmarkRefs(ctx, [
        ...new Set(
          input.items.flatMap((item) =>
            item.bookmarkId ? [item.bookmarkId] : [],
          ),
        ),
      ]);
      await checkBoardRefs(ctx, canvas.id, [
        ...new Set(input.items.flatMap((item) => boardChildId(item) ?? [])),
      ]);
      // better-sqlite3 transactions are synchronous: every statement must be
      // executed explicitly with .run()/.all()/.get().
      return ctx.db.transaction((tx) => {
        const [bumped] = tx
          .update(visualCanvases)
          .set({ version: sql`${visualCanvases.version} + 1` })
          .where(
            and(
              eq(visualCanvases.id, canvas.id),
              input.baseVersion === undefined
                ? undefined
                : eq(visualCanvases.version, input.baseVersion),
            ),
          )
          .returning({ version: visualCanvases.version })
          .all();
        if (!bumped) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "The canvas was changed elsewhere",
          });
        }

        // Items keep their ids across saves. An id is only reused if it is an
        // item of this canvas; anything else is a new item with a new id.
        const existing = new Map(
          tx
            .select()
            .from(visualCanvasItems)
            .where(eq(visualCanvasItems.canvasId, canvas.id))
            .all()
            .map((row) => [row.id, row]),
        );
        const kept = new Set<string>();
        const plan = input.items.map(({ id, ...item }, sortOrder) => {
          const reuse = !!id && existing.has(id) && !kept.has(id);
          if (reuse) kept.add(id);
          const prev = reuse ? existing.get(id) : undefined;
          return {
            id: reuse ? id : undefined,
            // References inside the payload use the client's ids.
            ref: id,
            row: {
              bookmarkId: item.bookmarkId,
              kind: item.kind,
              x: item.x,
              y: item.y,
              width: item.width,
              height: item.height,
              content: item.content,
              sortOrder,
              // Fields an older client doesn't send keep their stored value.
              parentItemId:
                item.parentItemId === undefined
                  ? (prev?.parentItemId ?? null)
                  : item.parentItemId,
              style: (item.style ?? prev?.style ?? {}) as Json,
              data: (item.data ?? prev?.data ?? {}) as Json,
            },
          };
        });
        // A kept payload can't make a board card point at another canvas, but
        // a card whose kind changed may carry another kind's data.
        for (const p of plan) {
          if (p.row.kind === "board" && !boardChildId(p.row)) p.row.data = {};
        }

        tx.delete(visualCanvasItems)
          .where(
            and(
              eq(visualCanvasItems.canvasId, canvas.id),
              kept.size
                ? notInArray(visualCanvasItems.id, [...kept])
                : undefined,
            ),
          )
          .run();
        const itemIds = plan.map(
          ({ id, row }) =>
            id ??
            tx
              .insert(visualCanvasItems)
              .values({ ...row, parentItemId: null, canvasId: canvas.id })
              .returning({ id: visualCanvasItems.id })
              .get().id,
        );

        // Column membership and line ends reference items by payload id: point
        // them at the saved ids, and drop references to anything else.
        const byRef = new Map<string, string>();
        plan.forEach((p, i) => {
          if (p.ref && !byRef.has(p.ref)) byRef.set(p.ref, itemIds[i]!);
        });
        const finalIds = new Set(itemIds);
        const resolve = (ref: string) =>
          byRef.get(ref) ?? (finalIds.has(ref) ? ref : undefined);
        const gone = (ref: string) =>
          finalIds.has(ref) ? undefined : existing.get(ref);
        const kindOf = new Map(plan.map((p, i) => [itemIds[i]!, p.row.kind]));

        plan.forEach((p, i) => {
          const id = itemIds[i]!;
          const row = p.row;
          if (row.parentItemId) {
            const parent = resolve(row.parentItemId);
            row.parentItemId =
              parent && parent !== id && kindOf.get(parent) === "column"
                ? parent
                : null;
          }
          if (row.kind === "connector") {
            row.data = remapConnector(row.data, resolve, gone, row);
          }
          if (!p.id) {
            if (row.parentItemId || row.kind === "connector") {
              tx.update(visualCanvasItems)
                .set({ parentItemId: row.parentItemId, data: row.data })
                .where(eq(visualCanvasItems.id, id))
                .run();
            }
            return;
          }
          const prev = existing.get(id)!;
          const changed = (Object.keys(row) as (keyof typeof row)[]).some(
            (k) =>
              k === "style" || k === "data"
                ? JSON.stringify(prev[k]) !== JSON.stringify(row[k])
                : prev[k] !== row[k],
          );
          if (changed) {
            tx.update(visualCanvasItems)
              .set(row)
              .where(eq(visualCanvasItems.id, id))
              .run();
          }
        });

        // Nested boards follow their cards: a board whose card is here belongs
        // to this canvas; one whose card was removed from here becomes a
        // top-level canvas (never deleted silently).
        const children = new Set(
          plan.flatMap((p) => boardChildId(p.row) ?? []),
        );
        if (children.size) {
          tx.update(visualCanvases)
            .set({ parentCanvasId: canvas.id })
            .where(
              and(
                eq(visualCanvases.userId, ctx.user.id),
                inArray(visualCanvases.id, [...children]),
                sql`${visualCanvases.parentCanvasId} IS NOT ${canvas.id}`,
              ),
            )
            .run();
        }
        const orphaned = [...existing.values()].flatMap((row) => {
          const child = boardChildId(row);
          return child && !children.has(child) ? [child] : [];
        });
        if (orphaned.length) {
          tx.update(visualCanvases)
            .set({ parentCanvasId: null })
            .where(
              and(
                eq(visualCanvases.userId, ctx.user.id),
                inArray(visualCanvases.id, orphaned),
                eq(visualCanvases.parentCanvasId, canvas.id),
              ),
            )
            .run();
        }

        // Array order is the stacking order (last item on top); itemIds
        // follows the input order.
        return { ok: true as const, version: bumped.version, itemIds };
      });
    }),
  // Moves items to another of the user's canvases, keeping their ids. A
  // column takes its cards along, lines between moved items move with them,
  // and lines to items that stay are detached where the moved card was.
  moveItemsToBoard: proc
    .input(
      z.object({
        canvasId: z.string(),
        itemIds: z.array(z.string()).min(1).max(1000),
        targetCanvasId: z.string(),
        baseVersion: z.number().int().nonnegative().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const source = await getOwnedCanvas(ctx, input.canvasId);
      const target = await getOwnedCanvas(ctx, input.targetCanvasId);
      if (source.id === target.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The items are already on this canvas",
        });
      }
      const sourceItems = await ctx.db
        .select()
        .from(visualCanvasItems)
        .where(eq(visualCanvasItems.canvasId, source.id))
        .orderBy(asc(visualCanvasItems.sortOrder));
      const known = new Set(sourceItems.map((i) => i.id));
      const moved = new Set(input.itemIds.filter((id) => known.has(id)));
      if (!moved.size) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Item not found" });
      }
      for (const item of sourceItems) {
        if (item.parentItemId && moved.has(item.parentItemId)) {
          moved.add(item.id);
        }
      }
      const endsOf = (item: ItemRow) => {
        const d = item.data as { from?: End; to?: End };
        return [d.from?.itemId, d.to?.itemId].filter(
          (id): id is string => !!id,
        );
      };
      for (const item of sourceItems) {
        if (item.kind !== "connector") continue;
        const ends = endsOf(item);
        if (ends.length && ends.every((id) => moved.has(id))) {
          moved.add(item.id);
        }
      }
      const movedItems = sourceItems.filter((i) => moved.has(i.id));
      const movedBoards = movedItems.flatMap((i) => boardChildId(i) ?? []);
      await checkBoardRefs(ctx, target.id, movedBoards);

      // Placed at the top left of the target's last viewport.
      // (Cards in a moved column move with it; a line's box follows its ends.)
      const outer = movedItems.filter(
        (i) => !(i.parentItemId && moved.has(i.parentItemId)),
      );
      const cards = outer.filter((i) => i.kind !== "connector");
      const placed = cards.length ? cards : outer;
      const dx =
        -target.viewportX / target.zoom +
        40 -
        Math.min(...placed.map((i) => i.x));
      const dy =
        -target.viewportY / target.zoom +
        40 -
        Math.min(...placed.map((i) => i.y));
      const shift = (p: Point) => ({ x: p.x + dx, y: p.y + dy });

      return ctx.db.transaction((tx) => {
        const [bumped] = tx
          .update(visualCanvases)
          .set({ version: sql`${visualCanvases.version} + 1` })
          .where(
            and(
              eq(visualCanvases.id, source.id),
              input.baseVersion === undefined
                ? undefined
                : eq(visualCanvases.version, input.baseVersion),
            ),
          )
          .returning({ version: visualCanvases.version })
          .all();
        if (!bumped) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "The canvas was changed elsewhere",
          });
        }
        const [targetBumped] = tx
          .update(visualCanvases)
          .set({ version: sql`${visualCanvases.version} + 1` })
          .where(eq(visualCanvases.id, target.id))
          .returning({ version: visualCanvases.version })
          .all();
        const top =
          tx
            .select({
              max: sql<number | null>`max(${visualCanvasItems.sortOrder})`,
            })
            .from(visualCanvasItems)
            .where(eq(visualCanvasItems.canvasId, target.id))
            .get()?.max ?? -1;

        movedItems.forEach((item, n) => {
          let data = item.data;
          if (item.kind === "connector") {
            const d = data as { from?: End; to?: End; curve?: Point | null };
            data = {
              ...data,
              ...(d.from?.point
                ? { from: { ...d.from, point: shift(d.from.point) } }
                : {}),
              ...(d.to?.point
                ? { to: { ...d.to, point: shift(d.to.point) } }
                : {}),
              ...(d.curve ? { curve: shift(d.curve) } : {}),
            };
          }
          tx.update(visualCanvasItems)
            .set({
              canvasId: target.id,
              ...shift(item),
              sortOrder: top + 1 + n,
              parentItemId:
                item.parentItemId && moved.has(item.parentItemId)
                  ? item.parentItemId
                  : null,
              data,
            })
            .where(eq(visualCanvasItems.id, item.id))
            .run();
        });

        const byId = new Map(sourceItems.map((i) => [i.id, i]));
        for (const item of sourceItems) {
          if (item.kind !== "connector" || moved.has(item.id)) continue;
          if (!endsOf(item).some((id) => moved.has(id))) continue;
          tx.update(visualCanvasItems)
            .set({
              data: remapConnector(
                item.data,
                (id) => (moved.has(id) ? undefined : id),
                (id) => byId.get(id),
                item,
              ),
            })
            .where(eq(visualCanvasItems.id, item.id))
            .run();
        }
        if (movedBoards.length) {
          tx.update(visualCanvases)
            .set({ parentCanvasId: target.id })
            .where(
              and(
                eq(visualCanvases.userId, ctx.user.id),
                inArray(visualCanvases.id, movedBoards),
              ),
            )
            .run();
        }
        return {
          ok: true as const,
          version: bumped.version,
          targetVersion: targetBumped!.version,
          movedIds: movedItems.map((i) => i.id),
        };
      });
    }),
  // A deep copy of a canvas: its items and, recursively, the boards in it.
  // Bookmarks are referenced, not copied.
  duplicate: proc
    .input(
      z.object({
        canvasId: z.string(),
        name: zCanvasName.optional(),
        // Where the copy goes; left out or null: top level.
        parentCanvasId: z.string().nullish(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const root = await getOwnedCanvas(ctx, input.canvasId);
      if (input.parentCanvasId) {
        await getOwnedCanvas(ctx, input.parentCanvasId);
      }
      // Read the subtree first, then write the copy in one transaction.
      const canvases: (typeof root)[] = [];
      const itemsOf = new Map<string, ItemRow[]>();
      const pending = [root];
      let total = 0;
      while (pending.length) {
        const canvas = pending.shift()!;
        if (itemsOf.has(canvas.id)) continue;
        canvases.push(canvas);
        const items = await ctx.db
          .select()
          .from(visualCanvasItems)
          .where(eq(visualCanvasItems.canvasId, canvas.id))
          .orderBy(asc(visualCanvasItems.sortOrder));
        itemsOf.set(canvas.id, items);
        total += items.length;
        if (canvases.length > MAX_COPY_CANVASES || total > MAX_COPY_ITEMS) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This board is too large to duplicate",
          });
        }
        const childIds = items.flatMap((i) => boardChildId(i) ?? []);
        if (childIds.length) {
          pending.push(
            ...(await ctx.db
              .select()
              .from(visualCanvases)
              .where(
                and(
                  eq(visualCanvases.userId, ctx.user.id),
                  inArray(visualCanvases.id, childIds),
                ),
              )),
          );
        }
      }

      return ctx.db.transaction((tx) => {
        const copyOf = new Map<string, string>();
        for (const canvas of canvases) {
          const isRoot = canvas === root;
          const row = tx
            .insert(visualCanvases)
            .values({
              userId: ctx.user.id,
              name: isRoot ? (input.name ?? canvas.name) : canvas.name,
              viewportX: canvas.viewportX,
              viewportY: canvas.viewportY,
              zoom: canvas.zoom,
              parentCanvasId: isRoot ? (input.parentCanvasId ?? null) : null,
            })
            .returning({ id: visualCanvases.id })
            .get();
          copyOf.set(canvas.id, row.id);
        }
        for (const canvas of canvases) {
          const canvasId = copyOf.get(canvas.id)!;
          const items = itemsOf.get(canvas.id)!;
          const itemCopy = new Map<string, string>();
          for (const item of items) {
            const { id: _id, canvasId: _canvasId, ...rest } = item;
            const child = boardChildId(item);
            const inserted = tx
              .insert(visualCanvasItems)
              .values({
                ...rest,
                canvasId,
                parentItemId: null,
                data: child
                  ? { ...item.data, canvasId: copyOf.get(child) ?? child }
                  : item.data,
              })
              .returning({ id: visualCanvasItems.id })
              .get();
            itemCopy.set(item.id, inserted.id);
          }
          for (const item of items) {
            const parent = item.parentItemId
              ? itemCopy.get(item.parentItemId)
              : undefined;
            if (!parent && item.kind !== "connector") continue;
            tx.update(visualCanvasItems)
              .set({
                parentItemId: parent ?? null,
                ...(item.kind === "connector"
                  ? {
                      data: remapConnector(
                        item.data,
                        (ref) => itemCopy.get(ref),
                        () => undefined,
                        item,
                      ),
                    }
                  : {}),
              })
              .where(eq(visualCanvasItems.id, itemCopy.get(item.id)!))
              .run();
          }
          // Copied boards nest in the copy that shows their card.
          const children = items.flatMap((i) => {
            const child = boardChildId(i);
            return child && child !== root.id && copyOf.has(child)
              ? [copyOf.get(child)!]
              : [];
          });
          if (children.length) {
            tx.update(visualCanvases)
              .set({ parentCanvasId: canvasId })
              .where(inArray(visualCanvases.id, children))
              .run();
          }
        }
        return tx
          .select()
          .from(visualCanvases)
          .where(eq(visualCanvases.id, copyOf.get(root.id)!))
          .get()!;
      });
    }),
});
