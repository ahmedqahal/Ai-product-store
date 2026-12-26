CREATE TABLE `ad_events` (
	`id` text PRIMARY KEY NOT NULL,
	`merchant_id` text NOT NULL,
	`order_id` text NOT NULL,
	`platform` text NOT NULL,
	`pixel_id` text NOT NULL,
	`payload` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ad_events_order_uq` ON `ad_events` (`order_id`,`platform`);--> statement-breakpoint
CREATE INDEX `ad_events_due_idx` ON `ad_events` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `ad_tokens` (
	`merchant_id` text NOT NULL,
	`platform` text NOT NULL,
	`pixel_id` text NOT NULL,
	`token` text NOT NULL,
	`last_ok_at` integer,
	`last_error` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`merchant_id`, `platform`, `pixel_id`)
);
