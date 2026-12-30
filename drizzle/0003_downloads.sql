CREATE TABLE `downloads` (
	`id` text PRIMARY KEY NOT NULL,
	`title_id` integer NOT NULL,
	`episode_number` real NOT NULL,
	`dub` text NOT NULL,
	`player_id` integer,
	`quality` text NOT NULL,
	`title` text NOT NULL,
	`poster` text,
	`state` text NOT NULL,
	`bytes_done` integer DEFAULT 0 NOT NULL,
	`bytes_total` integer,
	`segments_done` integer DEFAULT 0 NOT NULL,
	`segments_total` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `downloads_episode_quality` ON `downloads` (`title_id`,`episode_number`,`dub`,`quality`);