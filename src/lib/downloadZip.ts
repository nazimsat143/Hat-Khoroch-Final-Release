export interface DirectDownloadResult {
  ok: boolean
  method: 'blob' | 'fallback'
}

/**
 * Forces a direct file download onto mobile/desktop storage even inside preview
 * iframes or WebViews where plain <a download> attributes are ignored.
 */
export async function triggerDirectFileDownload(
  filePath: string,
  filename: string,
  onProgress?: (percent: number) => void
): Promise<DirectDownloadResult> {
  const separator = filePath.includes('?') ? '&' : '?'
  const cacheBustedUrl = `${filePath}${separator}_dl=${Date.now()}`

  try {
    const response = await fetch(cacheBustedUrl, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    const totalBytes = Number(response.headers.get('Content-Length') || 0)
    let blob: Blob

    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let receivedBytes = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          chunks.push(value)
          receivedBytes += value.byteLength
          if (totalBytes > 0 && onProgress) {
            const pct = Math.min(99, Math.max(1, Math.round((receivedBytes / totalBytes) * 100)))
            onProgress(pct)
          }
        }
      }

      const combined = new Uint8Array(receivedBytes)
      let offset = 0
      for (const chunk of chunks) {
        combined.set(chunk, offset)
        offset += chunk.byteLength
      }
      blob = new Blob([combined], { type: 'application/zip' })
    } else {
      blob = await response.blob()
    }

    onProgress?.(100)

    const blobUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = filename
    link.rel = 'noopener noreferrer'
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    window.setTimeout(() => {
      URL.revokeObjectURL(blobUrl)
    }, 60_000)

    return { ok: true, method: 'blob' }
  } catch {
    const fallbackLink = document.createElement('a')
    fallbackLink.href = cacheBustedUrl
    fallbackLink.download = filename
    fallbackLink.target = '_blank'
    fallbackLink.rel = 'noopener noreferrer'
    fallbackLink.style.display = 'none'
    document.body.appendChild(fallbackLink)
    fallbackLink.click()
    document.body.removeChild(fallbackLink)
    return { ok: false, method: 'fallback' }
  }
}
