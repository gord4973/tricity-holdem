const KEY = 'deckcraft-dual-youtube'

export function isHandheldBrowser() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const iPadDesktop = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  const appleMobile = /iPad|iPhone|iPod/.test(ua)
  const android = /Android/i.test(ua)
  const mobile = /Mobi|Mobile|Tablet/i.test(ua)
  return iPadDesktop || appleMobile || android || mobile
}

export function readDualYoutubePlay() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'on') return true
    if (saved === 'off') return false
  } catch {
    /* storage can be blocked */
  }
  return !isHandheldBrowser()
}

export function saveDualYoutubePlay(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* storage can be blocked */
  }
}
