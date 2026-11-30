CREATE TABLE `expense_allocation` (
	`transaction_id` text NOT NULL,
	`user_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	PRIMARY KEY(`transaction_id`, `user_id`),
	FOREIGN KEY (`transaction_id`) REFERENCES `expense_transaction`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `expense_allocation_user_idx` ON `expense_allocation` (`user_id`);--> statement-breakpoint
CREATE TABLE `expense_change` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`actor_user_id` text,
	`action` text NOT NULL,
	`occurred_at` text NOT NULL,
	`before` text,
	`after` text,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `expense_change_order_idx` ON `expense_change` (`occurred_at`,`id`);--> statement-breakpoint
CREATE TABLE `expense_transaction` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`note` text,
	`category` text NOT NULL,
	`occurred_at` text NOT NULL,
	`payer_user_id` text NOT NULL,
	`created_by_user_id` text,
	`amount_cents` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`payer_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `expense_transaction_date_idx` ON `expense_transaction` (`occurred_at`,`id`);