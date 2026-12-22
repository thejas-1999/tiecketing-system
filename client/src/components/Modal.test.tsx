import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog, Modal } from './Modal'

describe('Modal', () => {
  it('puts the cursor in the first form field', () => {
    render(<Modal open title="Form" onClose={() => {}}><input aria-label="Name" /></Modal>)
    expect(screen.getByLabelText('Name')).toHaveFocus()
  })

  it('never focuses a dangerous button — Enter does nothing by accident', async () => {
    const onConfirm = vi.fn()
    render(<ConfirmDialog open title="Delete?" message="Sure?" confirmLabel="Delete" onConfirm={onConfirm} onCancel={() => {}} />)
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveFocus()
    expect(screen.getByRole('dialog')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('Escape and the ✕ close it; the page behind cannot scroll meanwhile', async () => {
    const onClose = vi.fn()
    const { unmount } = render(<Modal open title="X" onClose={onClose}>hi</Modal>)
    expect(document.body.style.overflow).toBe('hidden')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
