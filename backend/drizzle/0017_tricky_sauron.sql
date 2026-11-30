CREATE TABLE `expense_attachment` (
	`transaction_id` text NOT NULL,
	`file_id` text NOT NULL,
	`uploaded_by_user_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`transaction_id`, `file_id`),
	FOREIGN KEY (`transaction_id`) REFERENCES `expense_transaction`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`file_id`) REFERENCES `stored_file`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expense_attachment_file_idx` ON `expense_attachment` (`file_id`);