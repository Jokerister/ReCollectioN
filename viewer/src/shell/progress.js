// The game's progression locks in play mode (docs/notes/viewer-locks-chart.md), from data/progression.json
// (viewer/tools/build_data.py, out of the master data) and the shell's progress store:
//
//   progress.cleared[sid]   the section reached an END at least once
//   progress.routes[sid]    the routes it was cleared on: the route_name of the scene the script ended in (本編, 本編：ユリウスVer.)
//   progress.keys[kid]      the choice keys held (AdventureScenarioBranchCondition ids)
//   progress.scenes[sid]    the scene numbers seen in play (shell.lineShown: the flowchart's Complete marks)
//
// Two options in the settings: settings.storyLocks (sections and choice options, on by default, as in the game) and
// settings.chapterLocks (off by default: the game opened a chapter on a main-quest battle, which the viewer has none of).
import { settings } from './ui.js';
import { t, tr } from '../i18n.js';

export class Progression {
  // data: progression.json; story: the playable sections (with .chapter); index: index.json (every section)
  constructor(data, story, index, progress, save) {
    this.data = data || { sections: {}, keys: {}, locks: {}, keyLines: {}, chapters: {} };
    this.story = story;
    this.byId = new Map(story.map(s => [s.id, s]));
    this.all = new Map(index.flatMap(ch => ch.sections.map(s => [s.id, { ...s, chapter: ch }])));
    this.p = progress;
    this.save = save;
    this.p.cleared ||= {};
    this.p.routes ||= {};
    this.p.keys ||= {};
  }

  get storyLocks() { return settings.storyLocks !== false; }
  get chapterLocks() { return !!settings.chapterLocks; }

  // ---- sections ----
  // the section's conditions (all of them; each met by any of its [section, route] references)
  conditions(s) { return this.data.sections[s.id]?.all || []; }

  // a reference to a section the viewer cannot play (未収録) counts as met: it could never be cleared here
  refMet([sid, route]) {
    if (!this.byId.has(sid)) return true;
    if (!this.p.cleared[sid]) return false;
    if (!route) return true;
    // a route the section has no scene on (data the rebuild could not follow) falls back to the section cleared at all
    const sec = this.all.get(sid);
    if (sec && !sec.scenes.some(x => x.route === route)) return true;
    return (this.p.routes[sid] || []).includes(route);
  }

  condMet(c) {
    // 「…の鍵を所持する」: a section key (event or medal exchange). If a choice key has that name, require it;
    // otherwise it came from the medal shop / event exchange which the viewer has none of, so count it as met
    // (the section's other story-route condition still gates it: s4411, s5111, s5211, s5311, s5312).
    if (c.key) {
      const match = Object.entries(this.data.keys).filter(([, k]) => k.name && c.key.includes(k.name));
      return !match.length || match.some(([kid]) => this.p.keys[kid]);
    }
    if (!c.any) return true;
    if (!c.any.length) return true;
    return c.any.some(r => this.refMet(r));
  }

  sectionOpen(s) {
    if (!this.chapterOpen(s.chapter)) return false;
    if (!this.storyLocks) return true;
    return this.conditions(s).every(c => this.condMet(c));
  }

  // how SectionIcon.SetLockView shows a locked section: types 1 and 2 (the episode before) as an unknown section (?),
  // the others as 開放条件 with their text
  lockView(s) {
    const unmet = this.conditions(s).filter(c => !this.condMet(c));
    if (!unmet.length) return null;
    return { unknown: this.conditions(s).some(c => c.type === 1 || c.type === 2), texts: unmet.map(c => tr(c.text)) };
  }

  // ---- chapters ----
  chapterConditions(ch) { return this.data.chapters[ch?.id]?.all || []; }

  // the chapter's condition stands in for the main-quest stage (メインクエスト「1-30」): the story chapter that quest area
  // follows has reached an END (a section with is_end cleared). A chapter the viewer cannot play counts as reached.
  chapterReached(id) {
    const secs = this.story.filter(s => s.chapter.id === id);
    if (!secs.length) return true;
    return secs.some(s => s.end && this.p.cleared[s.id]);
  }

  chapterOpen(ch) {
    if (!ch || !this.chapterLocks) return true;
    const sc = this.data.chapters[ch.id]?.shortcut;
    if (sc && Object.keys(this.p.keys).includes('shortcut_' + ch.id)) return true;
    return this.chapterConditions(ch).every(c => this.chapterReached(c.after));
  }

  chapterLockTexts(ch) {
    const out = this.chapterConditions(ch).filter(c => !this.chapterReached(c.after)).map(c => tr(c.text));
    const sc = this.data.chapters[ch.id]?.shortcut;
    if (out.length && sc) out.push(t('shell_or_obtain', tr(sc.name)));
    return out;
  }

  // ---- choice keys ----
  key(kid) { return this.data.keys[kid]; }
  hasKey(kid) { return !!this.p.keys[kid]; }

  // per option of a choice line: null (open) or { key, name, how, stat } (needs its key; or, for a stat condition such as
  // 「ノリ 75以上で選択可能」, the player's memory points: points[stat[0]] >= stat[1])
  choiceLocks(section, line, points) {
    if (!this.storyLocks || !section) return null;
    const at = this.data.locks[section.id]?.[line.scenario_id];
    if (!at) return null;
    const out = line.branch_list.map((_, i) => {
      if (at[i] == null) return null;
      const ids = [at[i]].flat();     // more than one key on an option: any of them opens it
      const kid = ids.find(id => this.hasKey(id)) ?? ids[0];
      const k = this.key(kid);
      if (k?.stat) return (points?.[k.stat[0]] ?? 0) >= k.stat[1] ? null : { key: kid, name: '', how: k.how || '', stat: k.stat };
      if (this.hasKey(kid)) return null;
      return { key: kid, name: k?.name || '', how: k?.how || '' };
    });
    return out.some(Boolean) ? out : null;
  }

  // a key earned: true when it is new
  grant(kid) {
    if (this.p.keys[kid]) return false;
    this.p.keys[kid] = true;
    this.save();
    return true;
  }

  // a line that announces a key (「…」の鍵を入手): the key is earned there
  onLine(section, line) {
    const kid = this.data.keyLines[section?.id]?.[line.scenario_id];
    return kid != null && this.grant(kid) ? this.key(kid) : null;
  }

  // a section cleared on the route of the scene it ended in. Earns the keys of its challenges (AdventureChallenge prizes;
  // the conditions behind them were the server's, so clearing the section stands in), and the keys with no challenge (medal
  // exchange, a branch taken, ???) whose locked option is in this section. Returns the keys newly earned.
  // the route a section ends on: the route_name of the scene the script ended in, or a more specific one of it the path
  // passed (`played`: the scene numbers of this play, in order). 3021's 本編：True scene 31 runs into scene 40 (本編), its
  // END, and 3042 asks for 3021 cleared on 本編：True. As viewer/tools/build_data.py refine_route
  endRoute(section, lastLine, played = []) {
    const sec = this.all.get(section.id);
    const routeOf = num => (num != null ? sec?.scenes.find(x => x.num === num)?.route : undefined);
    let spec = '';
    for (const num of [...played, lastLine?._src?.scene]) {
      const r = routeOf(num);
      if (r == null) continue;
      if (!(spec && spec !== r && spec.startsWith(r + '：'))) spec = r;
    }
    return spec || sec?.route || '';
  }

  // the section the game goes on to (the chart's NEXT, AdventureSectionListView next_section_id, which the server set; the
  // client offers no choice): of the candidates, the one whose condition names this section cleared on the route it just
  // ended on; else the one naming this section with no route. Null when that does not single one out. Every playable section
  // counts, not only the master data's next list: 1002's next_section_id leaves out 1021, which 1002 cleared on 本編 opens.
  routeNext(section, lastLine, cands, played = []) {
    const route = this.endRoute(section, lastLine, played);
    const names = (x, r) => this.conditions(x).some(c => (c.any || []).some(([sid, rr]) => sid === section.id && rr === r));
    const pool = [...new Set([...cands, ...this.story])];
    for (const r of [route, null]) {
      const hit = pool.filter(x => names(x, r));
      if (hit.length === 1) return hit[0];
      if (hit.length > 1) return null;
    }
    return null;
  }

  onClear(section, lastLine, played = []) {
    const sid = section.id;
    this.p.cleared[sid] = true;
    const route = this.endRoute(section, lastLine, played);
    const routes = this.p.routes[sid] ||= [];
    if (route && !routes.includes(route)) routes.push(route);
    const seen = new Set([...played, lastLine?._src?.scene].filter(x => x != null));
    const got = [];
    for (const [kid, k] of Object.entries(this.data.keys)) {
      let mine = false;
      if (k.challenge) {
        const ch = k.challenge;
        mine = ch.section === sid
          && (ch.scene == null || seen.has(ch.scene))
          && (ch.notScene == null || !seen.has(ch.notScene));
      } else if (k.section === sid && k.type >= 7 && !k.unplaced) {
        // Medal-exchange keys have no shop in the viewer: grant when clearing a run that visited the locked choice's scene.
        const srcScene = k.source ? k.source % 10000 : null;
        mine = srcScene == null || !seen.size || seen.has(srcScene);
      }
      if (mine && !this.p.keys[kid]) { this.p.keys[kid] = true; got.push(k); }
    }
    this.save();
    return got;
  }

  // reset: everything the progression keeps (cleared sections, routes, keys, first viewings); the settings and save slots stay
  reset() {
    for (const k of ['cleared', 'routes', 'keys', 'seen', 'scenes']) this.p[k] = {};
    this.save();
  }
}
