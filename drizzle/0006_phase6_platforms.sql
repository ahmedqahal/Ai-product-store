CREATE TABLE `integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`merchant_id` text NOT NULL,
	`platform` text NOT NULL,
	`mode` text NOT NULL,
	`shop` text NOT NULL,
	`shop_name` text DEFAULT '' NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`extra_token` text,
	`expires_at` integer,
	`scope` text,
	`settings` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'connected' NOT NULL,
	`last_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `integrations_shop_uq` ON `integrations` (`merchant_id`,`platform`,`shop`);--> statement-breakpoint
CREATE INDEX `integrations_merchant_idx` ON `integrations` (`merchant_id`);--> statement-breakpoint
ALTER TABLE `orders` ADD `sync_status` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `external_order_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `sync_error` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `sync_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `platform_link` text;