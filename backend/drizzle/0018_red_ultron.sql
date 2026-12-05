CREATE TABLE `anilist_account` (
	`user_id` text PRIMARY KEY NOT NULL,
	`anilist_user_id` integer,
	`username` text,
	`site_url` text,
	`activity_start_at` integer,
	`activity_watermark_at` integer,
	`last_activity_sync_at` integer,
	`last_stats_sync_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `anilist_account_anilist_user_id_unique` ON `anilist_account` (`anilist_user_id`);--> statement-breakpoint
CREATE INDEX `anilist_account_linked_idx` ON `anilist_account` (`anilist_user_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `anilist_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`anilist_user_id` integer NOT NULL,
	`anilist_activity_id` integer NOT NULL,
	`activity_type` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`site_url` text,
	`media_id` integer,
	`media_type` text,
	`media_title_english` text,
	`media_title_romaji` text,
	`status` text,
	`progress` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `anilist_account`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `anilist_activity_provider_id_uidx` ON `anilist_activity` (`user_id`,`anilist_user_id`,`anilist_activity_id`);--> statement-breakpoint
CREATE INDEX `anilist_activity_feed_idx` ON `anilist_activity` (`user_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `anilist_activity_retention_idx` ON `anilist_activity` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `anilist_user_status_statistic` (
	`user_id` text NOT NULL,
	`anilist_user_id` integer NOT NULL,
	`media_type` text NOT NULL,
	`status` text NOT NULL,
	`count` integer NOT NULL,
	`mean_score` real,
	`minutes_watched` integer,
	`chapters_read` integer,
	`fetched_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `anilist_user_id`, `media_type`, `status`),
	FOREIGN KEY (`user_id`) REFERENCES `anilist_account`(`user_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `anilist_user_status_statistic_user_idx` ON `anilist_user_status_statistic` (`user_id`,`anilist_user_id`);--> statement-breakpoint
CREATE INDEX `anilist_user_status_statistic_retention_idx` ON `anilist_user_status_statistic` (`fetched_at`);