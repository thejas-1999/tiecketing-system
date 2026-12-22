import { ApiError, errorMessage, tokenStore } from './api'

// Download a CSV report (opens in Excel). A plain <a href> can't send the login token,
// so fetch it, then hand the file to the browser. Uses the file name the server chose.
export async function downloadFile(path: string, fallbackName = 'report.csv') {
  let res: Response
  try {
    const token = tokenStore.get()
    res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running and you are on the office network.')
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new ApiError(res.status, body.message || `Download failed (${res.status})`)
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}

export { errorMessage }
