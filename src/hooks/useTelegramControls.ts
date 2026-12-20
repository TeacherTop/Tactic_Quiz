import { useEffect, useEffectEvent } from 'react'
import WebApp from '@twa-dev/sdk'
import { shareTelegramInvite } from '../telegram'

export function useTelegramControls(onMainMenu: () => void, roomCode: string | null, enabled = true): void {
  const goHome = useEffectEvent(onMainMenu)
  useEffect(() => {
    if (!enabled || !WebApp.initData) return
    const handleMenu = () => goHome()
    const share = () => { if (roomCode) shareTelegramInvite(roomCode) }
    const showShare = Boolean(roomCode && WebApp.isVersionAtLeast('7.10') && WebApp.SecondaryButton)
    WebApp.MainButton.setParams({ text: 'Главное меню', is_visible: true })
    WebApp.MainButton.onClick(handleMenu)
    if (showShare) {
      WebApp.SecondaryButton.setParams({ text: 'Поделиться приглашением', position: 'bottom', is_visible: true })
      WebApp.SecondaryButton.onClick(share)
    }
    return () => {
      WebApp.MainButton.offClick(handleMenu)
      WebApp.MainButton.hide()
      if (showShare) {
        WebApp.SecondaryButton.offClick(share)
        WebApp.SecondaryButton.hide()
      }
    }
  }, [enabled, roomCode])
}
