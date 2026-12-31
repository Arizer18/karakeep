CREATE TABLE `bookmarkMetadata` (
	`bookmarkId` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`status` text,
	`resourceType` text,
	`subject` text,
	`application` text,
	`freshness` text,
	`verification` text,
	`lastReviewedAt` integer,
	`lastVerifiedAt` integer,
	`reviewDueAt` integer,
	`aiSuggestions` text,
	`aiVersion` text,
	`aiSuggestedAt` integer,
	`modifiedAt` integer,
	FOREIGN KEY (`bookmarkId`) REFERENCES `bookmarks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bookmarkMetadata_userId_status_bookmarkId_idx` ON `bookmarkMetadata` (`userId`,`status`,`bookmarkId`);--> statement-breakpoint
CREATE INDEX `bookmarkMetadata_userId_reviewDueAt_bookmarkId_idx` ON `bookmarkMetadata` (`userId`,`reviewDueAt`,`bookmarkId`);