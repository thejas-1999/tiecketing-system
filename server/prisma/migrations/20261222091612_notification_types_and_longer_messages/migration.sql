-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('task_assigned', 'task_overdue', 'task_completed', 'task_updated', 'task_unassigned') NOT NULL,
    MODIFY `message` VARCHAR(500) NOT NULL;
