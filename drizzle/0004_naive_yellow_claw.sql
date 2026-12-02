CREATE TABLE `course_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`course_id` integer NOT NULL,
	`author_id` integer NOT NULL,
	`parent_id` integer,
	`body` text,
	`removal` text,
	`created_at` text NOT NULL,
	`edited_at` text,
	FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `course_comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "course_comments_content" CHECK(("course_comments"."removal" is null and "course_comments"."body" is not null and length(trim("course_comments"."body")) between 1 and 2000) or ("course_comments"."removal" is not null and "course_comments"."removal" in ('author', 'moderator') and "course_comments"."body" is null))
);
--> statement-breakpoint
CREATE INDEX `course_comments_course_parent_id` ON `course_comments` (`course_id`,`parent_id`,`id`);