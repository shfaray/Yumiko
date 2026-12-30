CREATE TABLE `cache` (
	`key` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`fetched_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `poster_cache` (
	`url` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`bytes` integer NOT NULL,
	`width` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `titles` (
	`id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`title_en` text,
	`title_orig` text,
	`year` integer,
	`type` text,
	`status` text,
	`description` text DEFAULT '' NOT NULL,
	`episodes_total` integer DEFAULT 0 NOT NULL,
	`poster_small` text NOT NULL,
	`poster_medium` text NOT NULL,
	`poster_big` text NOT NULL,
	`poster_huge` text NOT NULL,
	`ratings_json` text DEFAULT '{}' NOT NULL,
	`genres_json` text DEFAULT '[]' NOT NULL,
	`updated_at` integer NOT NULL
);
