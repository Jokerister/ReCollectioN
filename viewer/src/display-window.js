export const desktopWindow = window.rezelosDesktop;

export function isFullscreen() {
  return desktopWindow ? desktopWindow.fullscreen : !!document.fullscreenElement;
}

export function toggleFullscreen() {
  if (desktopWindow) return desktopWindow.toggleFullscreen();
  const action = isFullscreen() ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  action?.catch(() => {});
}

export function onFullscreenChange(listener) {
  const target = desktopWindow ? window : document;
  const event = desktopWindow ? 'rezelos-display-change' : 'fullscreenchange';
  target.addEventListener(event, listener);
  return () => target.removeEventListener(event, listener);
}
