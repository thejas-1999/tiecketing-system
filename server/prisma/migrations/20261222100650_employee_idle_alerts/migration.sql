-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('task_assigned', 'task_overdue', 'task_completed', 'task_updated', 'task_unassigned', 'employee_idle') NOT NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `idle_alerted_at` DATETIME(3) NULL;
