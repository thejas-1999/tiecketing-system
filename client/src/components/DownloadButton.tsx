import { useState } from 'react'
import { downloadFile, errorMessage } from '../lib/download'
import { useToast } from '../lib/toast'
import { Button } from './ui'

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
)

// "Download Excel" — fetches a ?format=csv report with the login token, then saves it
export default function DownloadButton({ path, label = 'Download Excel (CSV)', disabled }: { path: string; label?: string; disabled?: boolean }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    try {
      const name = await downloadFile(path)
      toast.show(`Downloaded ${name}`)
    } catch (err) {
      toast.show(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="secondary" onClick={go} loading={busy} disabled={disabled}>
      {!busy && <DownloadIcon />}{label}
    </Button>
  )
}
