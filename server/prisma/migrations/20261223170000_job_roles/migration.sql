-- Role names the admin chooses ("System Head", "Team Lead", "Accountant"), each with what it may do
CREATE TABLE `job_roles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `access` ENUM('staff', 'lead', 'head') NOT NULL DEFAULT 'staff',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `job_roles_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `users` ADD COLUMN `job_role_id` INTEGER NULL;
CREATE INDEX `users_job_role_id_idx` ON `users`(`job_role_id`);
ALTER TABLE `users` ADD CONSTRAINT `users_job_role_id_fkey` FOREIGN KEY (`job_role_id`) REFERENCES `job_roles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing job titles become roles. The same title used at two levels gets a second role, e.g. "Developer (Lead)"
INSERT IGNORE INTO `job_roles` (`name`, `access`)
SELECT DISTINCT `position`, 'staff' FROM `users` WHERE `role` = 'employee' AND `position` IS NOT NULL AND `position` <> '';
UPDATE `users` u JOIN `job_roles` r ON r.`name` = u.`position` AND r.`access` = 'staff'
SET u.`job_role_id` = r.`id` WHERE u.`role` = 'employee';

INSERT IGNORE INTO `job_roles` (`name`, `access`)
SELECT DISTINCT `position`, 'head' FROM `users` WHERE `role` = 'manager' AND `can_manage_people` = true AND `position` IS NOT NULL AND `position` <> '';
INSERT IGNORE INTO `job_roles` (`name`, `access`)
SELECT DISTINCT `position`, 'lead' FROM `users` WHERE `role` = 'manager' AND `can_manage_people` = false AND `position` IS NOT NULL AND `position` <> '';
UPDATE `users` u JOIN `job_roles` r ON r.`name` = u.`position` AND r.`access` = IF(u.`can_manage_people`, 'head', 'lead')
SET u.`job_role_id` = r.`id` WHERE u.`role` = 'manager';

INSERT IGNORE INTO `job_roles` (`name`, `access`)
SELECT DISTINCT CONCAT(LEFT(`position`, 90), IF(`can_manage_people`, ' (Manager)', ' (Lead)')), IF(`can_manage_people`, 'head', 'lead')
FROM `users` WHERE `role` = 'manager' AND `job_role_id` IS NULL AND `position` IS NOT NULL AND `position` <> '';
UPDATE `users` u JOIN `job_roles` r ON r.`name` = CONCAT(LEFT(u.`position`, 90), IF(u.`can_manage_people`, ' (Manager)', ' (Lead)')) AND r.`access` = IF(u.`can_manage_people`, 'head', 'lead')
SET u.`job_role_id` = r.`id` WHERE u.`role` = 'manager' AND u.`job_role_id` IS NULL;

-- Starting roles, also for a new installation and for people without a job title
INSERT IGNORE INTO `job_roles` (`name`, `access`) VALUES ('Manager', 'head'), ('Team Lead', 'lead'), ('Employee', 'staff');
UPDATE `users` u JOIN `job_roles` r ON r.`name` = 'Employee' AND r.`access` = 'staff'
SET u.`job_role_id` = r.`id` WHERE u.`role` = 'employee' AND u.`job_role_id` IS NULL;
UPDATE `users` u JOIN `job_roles` r ON r.`name` = IF(u.`can_manage_people`, 'Manager', 'Team Lead') AND r.`access` = IF(u.`can_manage_people`, 'head', 'lead')
SET u.`job_role_id` = r.`id` WHERE u.`role` = 'manager' AND u.`job_role_id` IS NULL;

-- The role's name is what people see everywhere
UPDATE `users` u JOIN `job_roles` r ON r.`id` = u.`job_role_id` SET u.`position` = r.`name`;
