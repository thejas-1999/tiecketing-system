import { useState } from 'react'
import { api, ApiError, errorMessage } from '../../lib/api'
import { STATUS_LABEL } from '../../lib/format'
import { useToast } from '../../lib/toast'
import type { Task, TaskStatus } from '../../types'

// Status change + delete, with toasts. `onChanged` reloads the list afterwards.
export function useTaskActions(onChanged: () => void) {
  const toast = useToast()
  const [busyId, setBusyId] = useState<number | null>(null)

  async function changeStatus(task: Task, status: TaskStatus) {
    setBusyId(task.id)
    try {
      await api.patch(`/tasks/${task.id}/status`, { status })
      toast.show(`"${task.title}" → ${STATUS_LABEL[status]}`)
      onChanged()
    } catch (err) {
      toast.show(errorMessage(err), 'error')
      // 409 = someone else changed it a moment ago; 404 = it was deleted → show the latest list
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) onChanged()
    } finally {
      setBusyId(null)
    }
  }

  async function remove(task: Task, everyone = false) {
    setBusyId(task.id)
    try {
      await api.delete(`/tasks/${task.id}${everyone ? '?all=true' : ''}`)
      toast.show(`Deleted "${task.title}"${everyone ? ' for everyone' : ''}`)
      onChanged()
      return true
    } catch (err) {
      toast.show(errorMessage(err), 'error')
      return false
    } finally {
      setBusyId(null)
    }
  }

  // Manager: pass a task they were given to a team member (or take it back with their own id)
  async function passOn(task: Task, toUserId: number, toName: string) {
    setBusyId(task.id)
    try {
      await api.post(`/tasks/${task.id}/delegate`, { assignedToId: toUserId })
      toast.show(toName === 'you' ? `You took back "${task.title}"` : `Passed "${task.title}" to ${toName}`)
      onChanged()
      return true
    } catch (err) {
      toast.show(errorMessage(err), 'error')
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) onChanged()
      return false
    } finally {
      setBusyId(null)
    }
  }

  return { changeStatus, remove, passOn, busyId }
}
