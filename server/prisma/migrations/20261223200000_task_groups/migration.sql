-- One task given to several people: each person has their own copy, and the copies share a group id
ALTER TABLE `tasks` ADD COLUMN `group_id` VARCHAR(36) NULL;
CREATE INDEX `tasks_group_id_idx` ON `tasks`(`group_id`);
