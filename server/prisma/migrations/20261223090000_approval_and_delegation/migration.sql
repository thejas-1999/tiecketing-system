-- Employees added by a manager wait for the admin's approval
ALTER TABLE `users` ADD COLUMN `is_approved` BOOLEAN NOT NULL DEFAULT true;

-- A manager can pass a task they were given on to a team member
ALTER TABLE `tasks` ADD COLUMN `delegated_by` INTEGER NULL;
CREATE INDEX `tasks_delegated_by_idx` ON `tasks`(`delegated_by`);
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_delegated_by_fkey` FOREIGN KEY (`delegated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- New notification type
ALTER TABLE `notifications` MODIFY `type` ENUM('task_assigned', 'task_overdue', 'task_completed', 'task_updated', 'task_unassigned', 'employee_idle', 'user_approval') NOT NULL;
