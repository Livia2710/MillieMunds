'use client'

import { useCallback, useState } from 'react'
import { useVisiblePolling } from '@/lib/hooks/useVisiblePolling'
import { getPendingTarotReading } from '@/app/actions/tarot'

type PendingDraw = {
  id: string
  readingType: 'COMUM' | 'PROFUNDA'
  question: string
  status: string
}

export function useTarotPolling(characterId: string | null) {
  const [pendingDraw, setPendingDraw] = useState<PendingDraw | null>(null)

  const refresh = useCallback(async () => {
    if (!characterId) return
    const draw = await getPendingTarotReading(characterId)
    if (draw && draw.status === 'pendente') setPendingDraw(draw as PendingDraw)
    else setPendingDraw(null)
  }, [characterId])
  useVisiblePolling(refresh, 3000, !!characterId)

  return { pendingDraw, clearPending: () => setPendingDraw(null) }
}