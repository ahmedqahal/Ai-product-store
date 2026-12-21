CREATE TABLE `brand_kits` (
	`merchant_id` text PRIMARY KEY NOT NULL,
	`kit` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
