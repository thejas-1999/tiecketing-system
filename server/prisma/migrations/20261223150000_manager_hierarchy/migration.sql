-- Managers may or may not manage people (add / edit / deactivate / reset passwords)
ALTER TABLE `users` ADD COLUMN `can_manage_people` BOOLEAN NOT NULL DEFAULT true;

-- The chain of managers who passed a task on (Ravi -> Anu -> Priya -> employee)
CREATE TABLE `task_handovers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `task_id` INTEGER NOT NULL,
    `from_id` INTEGER NOT NULL,
    `to_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `task_handovers_task_id_from_id_key`(`task_id`, `from_id`),
    INDEX `task_handovers_from_id_idx`(`from_id`),
    INDEX `task_handovers_to_id_idx`(`to_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `task_handovers` ADD CONSTRAINT `task_handovers_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `task_handovers` ADD CONSTRAINT `task_handovers_from_id_fkey` FOREIGN KEY (`from_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `task_handovers` ADD CONSTRAINT `task_handovers_to_id_fkey` FOREIGN KEY (`to_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Tasks that were already passed on keep their (single) step
INSERT INTO `task_handovers` (`task_id`, `from_id`, `to_id`, `created_at`)
SELECT `id`, `delegated_by`, `assigned_to`, `updated_at` FROM `tasks`
WHERE `delegated_by` IS NOT NULL AND `delegated_by` <> `assigned_to`;
