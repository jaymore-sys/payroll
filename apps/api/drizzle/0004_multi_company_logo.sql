CREATE TABLE `company_member` (
	`id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`company_id` varchar(36) NOT NULL,
	`created_at` timestamp(3) NOT NULL DEFAULT (now()),
	`updated_at` timestamp(3) NOT NULL DEFAULT (now()),
	CONSTRAINT `company_member_id` PRIMARY KEY(`id`),
	CONSTRAINT `company_member_user_id_company_id_uq` UNIQUE(`user_id`,`company_id`)
);
--> statement-breakpoint
ALTER TABLE `company` ADD `logo` mediumtext;--> statement-breakpoint
ALTER TABLE `app_user` ADD `current_company_id` varchar(36);--> statement-breakpoint
ALTER TABLE `company_member` ADD CONSTRAINT `company_member_user_id_app_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `app_user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_member` ADD CONSTRAINT `company_member_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE cascade ON UPDATE no action;