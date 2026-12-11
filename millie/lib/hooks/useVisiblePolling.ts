'use client'

import { useEffect, useRef } from 'react'

export type VisiblePollingReason = 'initial' | 'interval' | 'visible'

export function useVisiblePolling(callback: (reason: VisiblePollingReason) => void | Promise<void>, intervalMs: number, enabled = true) {
  const callbackRef = useRef(callback)

  useEffect(() => {
    callbackRef.current = callback
  }, [callback])

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setInterval> | undefined
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = undefined
    }
    let started = false
    const start = () => {
      stop()
      if (document.visibilityState !== 'visible') return
      const reason = started ? 'visible' : 'initial'
      started = true
      void Promise.resolve(callbackRef.current(reason)).catch(() => {})
      timer = setInterval(() => void Promise.resolve(callbackRef.current('interval')).catch(() => {}), intervalMs)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', start)
    }
  }, [enabled, intervalMs])
}
