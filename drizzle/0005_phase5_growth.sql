CREATE TABLE `domains` (
	`domain` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`token` text NOT NULL,
	`verified_at` integer,
	`last_check_at` integer,
	`last_check_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `domains_store_idx` ON `domains` (`store_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` text NOT NULL,
	`type` text NOT NULL,
	`visitor_id` text NOT NULL,
	`day` text NOT NULL,
	`ab_test_id` text,
	`ab_arm` text,
	`utm_source` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_dedupe_uq` ON `events` (`store_id`,`visitor_id`,`type`,`day`);--> statement-breakpoint
CREATE INDEX `events_store_idx` ON `events` (`store_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `events_ab_idx` ON `events` (`ab_test_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`event` text NOT NULL,
	`url` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`response_status` integer,
	`last_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `webhook_store_idx` ON `webhook_deliveries` (`store_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_due_idx` ON `webhook_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
ALTER TABLE `orders` ADD `visitor_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `ab_test_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `ab_arm` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `utm_source` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `utm_campaign` text;--> statement-breakpoint
ALTER TABLE `stores` ADD `subdomain` text;--> statement-breakpoint
ALTER TABLE `stores` ADD `webhook_secret` text;--> statement-breakpoint
CREATE UNIQUE INDEX `stores_subdomain_uq` ON `stores` (`subdomain`);