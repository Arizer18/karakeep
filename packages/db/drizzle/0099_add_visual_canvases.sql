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
	FOREIGN KEY (`canvasId`) REFERENCES `visualCanvases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bookmarkId`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `visualCanvases` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
