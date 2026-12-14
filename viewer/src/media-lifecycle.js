const mobile = new URLSearchParams(location.search).get('platform') === 'android';
const playing = new Map();
let foreground = true;
let pageActive = true;
let paused = mobile && document.hidden;

function start(media, state) {
  const attempt = ++state.attempt;
  media.play().then(() => {
    if (attempt !== state.attempt) return;
    state.pending?.resolve();
    state.pending = null;
  }, error => {
    if (attempt !== state.attempt) return;
    const pending = state.pending;
    state.pending = null;
    stopTrackingMedia(media);
    pending?.reject(error);
  });
}

// Some sounds and the Pixi video live outside the document. Track them where they start.
export function playMedia(media) {
  if (!mobile) return media.play();
  let state = playing.get(media);
  if (!state) {
    const onEnded = () => {
      // The BGM handler can rewind the same element and start its next loop.
      if (media.ended) stopTrackingMedia(media);
    };
    state = { onEnded, attempt: 0, pending: null };
    playing.set(media, state);
    media.addEventListener('ended', onEnded);
  }
  if (state.pending) return state.pending.promise;
  let resolve, reject;
  const promise = new Promise((done, failed) => { resolve = done; reject = failed; });
  state.pending = { promise, resolve, reject };
  if (!paused) start(media, state);
  return promise;
}

export function stopTrackingMedia(media) {
  const state = playing.get(media);
  if (!state) return;
  playing.delete(media);
  media.removeEventListener('ended', state.onEnded);
  state.attempt++;
  state.pending?.resolve();
}

function syncPlayback() {
  const next = !foreground || !pageActive || document.hidden;
  if (next === paused) return;
  paused = next;
  for (const [media, state] of playing) {
    if (paused) {
      // Pausing can abort a pending play request. Retry it at the same position on return.
      state.attempt++;
      media.pause();
    } else {
      start(media, state);
    }
  }
}

if (mobile) {
  window.recollectionSetForeground = value => {
    foreground = value;
    syncPlayback();
  };
  document.addEventListener('visibilitychange', syncPlayback);
  window.addEventListener('pagehide', () => { pageActive = false; syncPlayback(); });
  window.addEventListener('pageshow', () => { pageActive = true; syncPlayback(); });
}
