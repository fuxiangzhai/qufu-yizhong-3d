// Retry a failed read, including a connection dropped partway through the body.
// Cancellation from the opening screen must stop both fetches and backoff.
export async function retryRead<T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    try {
      return await read()
    } catch (error) {
      signal?.throwIfAborted()
      if (attempt >= 2) throw error
      await new Promise<void>((resolve, reject) => {
        function cancel() {
          clearTimeout(timer)
          reject(signal?.reason)
        }
        const timer = setTimeout(
          () => {
            signal?.removeEventListener('abort', cancel)
            resolve()
          },
          attempt === 0 ? 350 : 1100,
        )
        signal?.addEventListener('abort', cancel, { once: true })
      })
    }
  }
}
