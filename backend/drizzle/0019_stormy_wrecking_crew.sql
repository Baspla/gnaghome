ALTER TABLE `anilist_activity` ADD `media_site_url` text;--> statement-breakpoint
UPDATE `anilist_activity`
SET `media_site_url` = 'https://anilist.co/' || lower(`media_type`) || '/' || `media_id`
WHERE `media_id` IS NOT NULL AND `media_type` IN ('ANIME', 'MANGA');