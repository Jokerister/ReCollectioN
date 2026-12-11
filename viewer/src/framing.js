// How large each recording shows the scene (background + character; the UI keeps its place) relative to
// the viewer, which follows the くりあ recordings and the game's layout. A factor per recording video,
// measured by framing_fit.js (?framing) and stored in archive/detect/framing.json (copied to
// public/data/ by tools/run.mjs, build_data.py). It is FITTED, not derived: the client's card scaling
// (CardScaler, CardViewSpaceBG.CalcDispScale, CardUVSetter) depends on the screen's width and height only, and
// the two kinds of recording have the same aspect (0.754 and 0.75, the same branch of every rule), yet the
// videos differ among themselves (docs/notes/d5-redetect.md).
let table = null;

export async function loadFraming() {
  if (!table) table = await fetch('/data/framing.json').then(r => r.json()).catch(() => ({ videos: {} }));
  return table;
}

// z of a recording video (1 when not measured or not a straightbet video)
export const zoomOf = video => table?.videos?.[video]?.zoom ?? 1;
