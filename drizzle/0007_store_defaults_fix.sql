-- Earlier default bundles claimed "Most popular" on the 2-piece tier and
-- preselected it, with no sales to back the claim. Editors can't change
-- badges, so these strings can only be our old default: remove them and
-- preselect one piece. Also use Western digits in the default 3-piece label.
UPDATE `stores` SET `draft` = json_set(json_remove(`draft`, '$.bundles.tiers[1].badge'), '$.bundles.defaultTierId', 't1')
WHERE json_extract(`draft`, '$.bundles.tiers[1].badge') IN ('الأكثر طلبًا', 'Most popular');
--> statement-breakpoint
UPDATE `stores` SET `published` = json_set(json_remove(`published`, '$.bundles.tiers[1].badge'), '$.bundles.defaultTierId', 't1')
WHERE `published` IS NOT NULL AND json_extract(`published`, '$.bundles.tiers[1].badge') IN ('الأكثر طلبًا', 'Most popular');
--> statement-breakpoint
UPDATE `stores` SET `draft` = json_set(`draft`, '$.bundles.tiers[2].label', '3 قطع')
WHERE json_extract(`draft`, '$.bundles.tiers[2].label') = '٣ قطع';
--> statement-breakpoint
UPDATE `stores` SET `published` = json_set(`published`, '$.bundles.tiers[2].label', '3 قطع')
WHERE `published` IS NOT NULL AND json_extract(`published`, '$.bundles.tiers[2].label') = '٣ قطع';
