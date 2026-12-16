CREATE TABLE `discord_account` (
	`user_id` text PRIMARY KEY NOT NULL,
	`discord_id` text,
	`display_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discord_account_discord_id_unique` ON `discord_account` (`discord_id`);--> statement-breakpoint
CREATE TABLE `external_activity_cycle_status` (
	`provider` text NOT NULL,
	`source_account_id` text NOT NULL,
	`cycle_at` integer NOT NULL,
	`status` text NOT NULL,
	`observed_at` integer NOT NULL,
	`detail` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_activity_cycle_status_uidx` ON `external_activity_cycle_status` (`provider`,`source_account_id`,`cycle_at`);--> statement-breakpoint
CREATE TABLE `external_activity_snapshot` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`provider` text NOT NULL,
	`source_account_id` text,
	`kind` text NOT NULL,
	`external_id` text NOT NULL,
	`cycle_at` integer NOT NULL,
	`observed_at` integer NOT NULL,
	`occurred_at` integer,
	`started_at` integer,
	`ended_at` integer,
	`voice_flags` integer,
	`tracked_count` integer,
	`provenance` text,
	`data` text NOT NULL,
	`imported_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_activity_snapshot_dedupe_uidx` ON `external_activity_snapshot` (`provider`,`source_account_id`,`kind`,`external_id`,`cycle_at`);--> statement-breakpoint
CREATE INDEX `external_activity_snapshot_user_cycle_idx` ON `external_activity_snapshot` (`user_id`,`cycle_at`);--> statement-breakpoint
CREATE INDEX `external_activity_snapshot_provider_cycle_idx` ON `external_activity_snapshot` (`provider`,`cycle_at`);--> statement-breakpoint
CREATE TABLE `gnagstats_import_job` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`source_path` text NOT NULL,
	`mapping_path` text NOT NULL,
	`status` text NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL,
	`report` text NOT NULL,
	`started_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gnagstats_import_job_fingerprint_unique` ON `gnagstats_import_job` (`fingerprint`);--> statement-breakpoint
CREATE TABLE `steam_account` (
	`user_id` text PRIMARY KEY NOT NULL,
	`steam_id` text,
	`display_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `steam_account_steam_id_unique` ON `steam_account` (`steam_id`);