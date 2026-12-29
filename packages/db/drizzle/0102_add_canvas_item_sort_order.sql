DROP INDEX `visualCanvasItems_canvasId_idx`;--> statement-breakpoint
ALTER TABLE `visualCanvasItems` ADD `sortOrder` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing rows were inserted in stacking order, so rowid preserves it.
UPDATE `visualCanvasItems` SET `sortOrder` = `rowid`;--> statement-breakpoint
CREATE INDEX `visualCanvasItems_canvasId_sortOrder_idx` ON `visualCanvasItems` (`canvasId`,`sortOrder`);
