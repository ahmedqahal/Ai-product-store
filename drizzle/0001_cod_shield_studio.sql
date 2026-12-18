CREATE TABLE `otp_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`phone` text NOT NULL,
	`channel` text NOT NULL,
	`code_hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`verified_at` integer,
	`consumed_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `otp_phone_idx` ON `otp_challenges` (`store_id`,`phone`,`created_at`);--> statement-breakpoint
ALTER TABLE `orders` ADD `risk_score` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `risk_level` text DEFAULT 'low' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `confirmation_status` text DEFAULT 'unverified' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `updated_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `orders_phone_idx` ON `orders` (`store_id`,`phone`,`created_at`);--> statement-breakpoint
ALTER TABLE `stores` ADD `studio` text;