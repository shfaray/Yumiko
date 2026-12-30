CREATE TABLE `library_entries` (
	`title_id` integer PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `progress` (
	`title_id` integer NOT NULL,
	`episode_number` real NOT NULL,
	`position_seconds` real DEFAULT 0 NOT NULL,
	`duration_seconds` real DEFAULT 0 NOT NULL,
	`completed` integer DEFAULT false NOT NULL,
	`last_dub` text,
	`last_player_id` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`title_id`, `episode_number`)
);
--> statement-breakpoint
CREATE TABLE `watch_history` (
	`title_id` integer NOT NULL,
	`episode_number` real NOT NULL,
	`position_seconds` real DEFAULT 0 NOT NULL,
	`watched_at` integer NOT NULL,
	PRIMARY KEY(`title_id`, `episode_number`)
);
