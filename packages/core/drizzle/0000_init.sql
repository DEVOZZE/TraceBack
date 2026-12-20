CREATE TABLE `comparisons` (
	`replay_id` text PRIMARY KEY NOT NULL,
	`identical` integer NOT NULL,
	`status_changed` integer NOT NULL,
	`body_kind` text NOT NULL,
	`added_count` integer NOT NULL,
	`removed_count` integer NOT NULL,
	`changed_count` integer NOT NULL,
	`header_change_count` integer NOT NULL,
	`duration_delta_ms` real,
	`result_json` text NOT NULL,
	FOREIGN KEY (`replay_id`) REFERENCES `replays`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recorded_requests` (
	`recording_id` text PRIMARY KEY NOT NULL,
	`query_json` text NOT NULL,
	`headers_json` text NOT NULL,
	`body` text,
	`body_encoding` text NOT NULL,
	`body_size` integer NOT NULL,
	`body_truncated` integer NOT NULL,
	`content_type` text,
	FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recorded_responses` (
	`recording_id` text PRIMARY KEY NOT NULL,
	`status_code` integer NOT NULL,
	`headers_json` text NOT NULL,
	`body` text,
	`body_encoding` text NOT NULL,
	`body_size` integer NOT NULL,
	`body_truncated` integer NOT NULL,
	`content_type` text,
	FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `recordings` (
	`id` text PRIMARY KEY NOT NULL,
	`method` text NOT NULL,
	`url` text NOT NULL,
	`path` text NOT NULL,
	`target_origin` text,
	`started_at` integer NOT NULL,
	`duration_ms` real,
	`status_code` integer,
	`completed` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recordings_started_at_idx` ON `recordings` (`started_at`);--> statement-breakpoint
CREATE INDEX `recordings_method_idx` ON `recordings` (`method`);--> statement-breakpoint
CREATE INDEX `recordings_status_idx` ON `recordings` (`status_code`);--> statement-breakpoint
CREATE INDEX `recordings_duration_idx` ON `recordings` (`duration_ms`);--> statement-breakpoint
CREATE TABLE `redaction_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`pattern` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `replays` (
	`id` text PRIMARY KEY NOT NULL,
	`recording_id` text NOT NULL,
	`target_url` text NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` real,
	`status_code` integer,
	`error_kind` text,
	`error_message` text,
	`request_headers_json` text NOT NULL,
	`response_headers_json` text,
	`body` text,
	`body_encoding` text,
	`body_size` integer,
	`body_truncated` integer,
	`content_type` text,
	FOREIGN KEY (`recording_id`) REFERENCES `recordings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `replays_recording_idx` ON `replays` (`recording_id`);--> statement-breakpoint
CREATE INDEX `replays_started_at_idx` ON `replays` (`started_at`);