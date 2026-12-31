import { z } from "zod";

import { zUpdateBookmarkMetadataRequestSchema } from "@karakeep/shared/types/bookmarkMetadata";

import { createScopedAuthedProcedure, router } from "../index";
import {
  getMetadataSubjects,
  updateBookmarkMetadata,
} from "../models/bookmarkMetadata";

const bookmarksProcedure = createScopedAuthedProcedure("bookmarks");

export const bookmarkMetadataAppRouter = router({
  update: bookmarksProcedure
    .input(zUpdateBookmarkMetadataRequestSchema)
    .mutation(async ({ input, ctx }) => {
      await updateBookmarkMetadata(ctx, input);
    }),
  subjects: bookmarksProcedure
    .output(z.object({ subjects: z.array(z.string()) }))
    .query(async ({ ctx }) => {
      return { subjects: await getMetadataSubjects(ctx) };
    }),
});
