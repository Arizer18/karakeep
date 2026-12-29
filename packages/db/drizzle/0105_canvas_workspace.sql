ALTER TABLE `visualCanvasItems` ADD `parentItemId` text;--> statement-breakpoint
ALTER TABLE `visualCanvasItems` ADD `style` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `visualCanvasItems` ADD `data` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `visualCanvases` ADD `parentCanvasId` text REFERENCES visualCanvases(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `visualCanvases_userId_parentCanvasId_idx` ON `visualCanvases` (`userId`,`parentCanvasId`);