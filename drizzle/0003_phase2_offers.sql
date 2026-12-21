ALTER TABLE `orders` ADD `bump` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `bump_label` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `offer` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `is_gift` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `gift_note` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `upsell_qty` integer DEFAULT 0 NOT NULL;