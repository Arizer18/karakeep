CREATE TABLE `visualCanvasItems` (
	`id` text PRIMARY KEY NOT NULL,
	`canvasId` text NOT NULL,
	`bookmarkId` text,
	`kind` text NOT NULL,
	`x` real DEFAULT 80 NOT NULL,
	`y` real DEFAULT 80 NOT NULL,
	`width` real DEFAULT 260 NOT NULL,
	`height` real DEFAULT 200 NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`sortOrder` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`canvasId`) REFERENCES `visualCanvases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bookmarkId`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `visualCanvasItems_canvasId_sortOrder_idx` ON `visualCanvasItems` (`canvasId`,`sortOrder`);--> statement-breakpoint
CREATE INDEX `visualCanvasItems_bookmarkId_idx` ON `visualCanvasItems` (`bookmarkId`);--> statement-breakpoint
CREATE TABLE `visualCanvases` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`viewportX` real DEFAULT 0 NOT NULL,
	`viewportY` real DEFAULT 0 NOT NULL,
	`zoom` real DEFAULT 1 NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `visualCanvases_userId_idx` ON `visualCanvases` (`userId`);