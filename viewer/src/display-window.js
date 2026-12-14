export const desktopWindow = window.rezelosDesktop;
const androidHost = () => window.ReCollectioNAndroid;

export function isFullscreen() {
  if (desktopWindow) return desktopWindow.fullscreen;
  if (androidHost()?.isImmersive) return Boolean(androidHost().isImmersive());
  return !!document.fullscreenElement;
}

export function toggleFullscreen() {
  if (desktopWindow) return desktopWindow.toggleFullscreen();
  if (androidHost()?.setImmersive) {
    androidHost().setImmersive(!isFullscreen());
    return;
  }
  const action = isFullscreen() ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  action?.catch(() => {});
}

export function onFullscreenChange(listener) {
  if (desktopWindow) {
    window.addEventListener('rezelos-display-change', listener);
    return () => window.removeEventListener('rezelos-display-change', listener);
  }
  if (androidHost()?.setImmersive) {
    window.addEventListener('recollection-immersive-change', listener);
    return () => window.removeEventListener('recollection-immersive-change', listener);
  }
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}
