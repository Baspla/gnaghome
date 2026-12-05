CREATE TABLE `platform_webhook_configuration` (
	`webhook_id` text PRIMARY KEY NOT NULL,
	`url` text,
	`last_triggered_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `platform_webhook_configuration_last_triggered_idx` ON `platform_webhook_configuration` (`last_triggered_at`);