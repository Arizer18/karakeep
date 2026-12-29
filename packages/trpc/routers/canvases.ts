import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";

import {
  bookmarks,
  visualCanvasItems,
  visualCanvases,
} from "@karakeep/db/schema";

import type { AuthedContext } from "../index";
import { createScopedAuthedProcedure, router } from "../index";

// Canvases have their own scope: bookmark-only API keys don't reach them.
const proc = createScopedAuthedProcedure("canvases");

const zCanvasName = z.string().trim().min(1).max(100);

const itemInput = z
  .object({
    id: z.string().optional(),
    bookmarkId: z.string().nullable(),
    kind: z.enum(["bookmark", "note"]),
    x: z.number().finite(),
    y: z.number().finite(),
    width: z.number().finite().min(100).max(5000),
    height: z.number().finite().min(70).max(5000),
    content: z.string().max(20000),
  })
  .refine(
    (item) =>
      item.kind === "note"
        ? item.bookmarkId === null
        : item.bookmarkId !== null,
    "Canvas item kind and bookmark reference must match",
  );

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

export const canvasesAppRouter = router({
  list: proc.query(({ ctx }) =>
    ctx.db
      .select()
      .from(visualCanvases)
      .where(eq(visualCanvases.userId, ctx.user.id))
      .orderBy(asc(visualCanvases.createdAt)),
  ),
  create: proc
    .input(z.object({ name: zCanvasName }))
    .mutation(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .insert(visualCanvases)
        .values({ userId: ctx.user.id, name: input.name })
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
  delete: proc
    .input(z.object({ canvasId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      // Items cascade; the referenced bookmarks are untouched.
      await ctx.db
        .delete(visualCanvases)
        .where(eq(visualCanvases.id, canvas.id));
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
        items: z.array(itemInput).max(1000),
        // The version the client's items are based on. When given, the save is
        // rejected if the canvas changed since; without it the last write wins.
        baseVersion: z.number().int().nonnegative().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const canvas = await getOwnedCanvas(ctx, input.canvasId);
      const ids = [
        ...new Set(
          input.items.flatMap((item) =>
            item.bookmarkId ? [item.bookmarkId] : [],
          ),
        ),
      ];
      if (ids.length) {
        const owned = await ctx.db
          .select({ id: bookmarks.id })
          .from(bookmarks)
          .where(
            and(eq(bookmarks.userId, ctx.user.id), inArray(bookmarks.id, ids)),
          );
        const ownedIds = new Set(owned.map((row) => row.id));
        if (ids.some((id) => !ownedIds.has(id))) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Bookmark not found",
          });
        }
      }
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
          const row = { ...item, sortOrder };
          if (id && existing.has(id) && !kept.has(id)) {
            kept.add(id);
            return { id, row };
          }
          return { id: undefined, row };
        });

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
        const itemIds = plan.map(({ id, row }) => {
          if (id) {
            const prev = existing.get(id)!;
            const changed = (Object.keys(row) as (keyof typeof row)[]).some(
              (k) => prev[k] !== row[k],
            );
            if (changed) {
              tx.update(visualCanvasItems)
                .set(row)
                .where(eq(visualCanvasItems.id, id))
                .run();
            }
            return id;
          }
          return tx
            .insert(visualCanvasItems)
            .values({ ...row, canvasId: canvas.id })
            .returning({ id: visualCanvasItems.id })
            .get().id;
        });
        // Array order is the stacking order (last item on top); itemIds
        // follows the input order.
        return { ok: true as const, version: bumped.version, itemIds };
      });
    }),
});
