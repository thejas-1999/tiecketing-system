import { AlertIcon } from '../../components/icons'
import { Badge } from '../../components/ui'
import { STATUS_LABEL } from '../../lib/format'
import { PRIORITY_TONE, STATUS_TONE } from '../../lib/styles'
import type { Task } from '../../types'

export function PriorityBadge({ priority }: { priority: Task['priority'] }) {
  return <Badge tone={PRIORITY_TONE[priority]}>{priority[0].toUpperCase() + priority.slice(1)}</Badge>
}

export function StatusBadge({ status }: { status: Task['status'] }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
}

// The red badge the employee sees when the deadline has passed and the task isn't done
export function OverdueBadge() {
  return <Badge tone="rose"><AlertIcon className="size-3" />Deadline passed</Badge>
}
