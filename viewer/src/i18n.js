// Non-destructive runtime i18n helper (ja / en / ru / es / fr / pt / vi).
// Base Japanese data files and scenario scripts stay untouched; translations are loaded
// from /i18n/<lang>/ui.json, /i18n/<lang>/data.json, and /i18n/<lang>/scenario/<file>.

export const LANGS = ['ja', 'en', 'ru', 'es', 'fr', 'pt', 'vi'];
export const LANG_LABELS = { ja: '日本語', en: 'English', ru: 'Русский', es: 'Español', fr: 'Français', pt: 'Português', vi: 'Tiếng Việt' };

const SETTINGS_KEY = 'rezelos.settings';
const CJK_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
const CYR_RE = /[\u0400-\u04FF]/;

export const hasCJK = s => CJK_RE.test(String(s || ''));
export const hasCyrillic = s => CYR_RE.test(String(s || ''));

function validLang(l) {
  return LANGS.includes(l) ? l : 'en';
}

function readSavedLang() {
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang')?.toLowerCase() : null;
    if (q && LANGS.includes(q)) {
      if (typeof localStorage !== 'undefined') {
        const prev = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...prev, lang: q }));
      }
      return q;
    }
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    const obj = raw ? JSON.parse(raw) : {};
    return validLang(obj?.lang);
  } catch {
    return 'en';
  }
}

let currentLang = readSavedLang();
let baseText = {};
let initPromise = null;
const uiCache = new Map();
const dataCache = new Map();
const scenarioCache = new Map();
const listeners = new Set();

export function getLang() {
  return currentLang;
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function fetchJson(url) {
  try {
    const r = await fetch(url);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function ensureLangLoaded(lang) {
  if (lang === 'ja') return;
  if (!uiCache.has(lang) || !dataCache.has(lang)) {
    const [ui, data] = await Promise.all([
      uiCache.has(lang) ? uiCache.get(lang) : fetchJson(`/i18n/${lang}/ui.json`),
      dataCache.has(lang) ? dataCache.get(lang) : fetchJson(`/i18n/${lang}/data.json`),
    ]);
    uiCache.set(lang, ui || {});
    dataCache.set(lang, data || { speakers: {}, strings: {} });
  }
}

export function initI18n() {
  if (!initPromise) {
    initPromise = (async () => {
      const [base, jaUi] = await Promise.all([
        fetchJson('/ui/text.json'),
        fetchJson('/i18n/ja/ui.json'),
      ]);
      baseText = { ...(base || {}), ...(jaUi || {}) };
      const lang = currentLang;
      await ensureLangLoaded(lang);
      if (typeof document !== 'undefined') document.documentElement.lang = lang;
    })();
  }
  return initPromise;
}

export async function setLang(nextLang) {
  const lang = validLang(nextLang);
  await ensureLangLoaded(lang);
  if (currentLang === lang) return lang;
  currentLang = lang;
  try {
    if (typeof localStorage !== 'undefined') {
      const prev = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...prev, lang }));
    }
  } catch { /* private window or quota */ }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  for (const fn of [...listeners]) {
    try { await fn(lang); } catch (e) { console.error('onLangChange error', e); }
  }
  return lang;
}

const BUILTIN_FALLBACKS = {
  en: {
    shell_quickload: 'Quick Load',
    shell_quicksave_done_mobile: 'Quick saved',
    shell_mobile_hint: 'Swipe up: Backlog · Swipe down: Hide UI · Back: Menu',
    shell_render_quality: 'Render Quality',
    shell_quality_low: 'Eco (0.75×)',
    shell_quality_std: 'Standard (1×)',
    shell_quality_high: 'High',
    shell_opt_immersive: 'Fullscreen (Immersive)',
    shell_opt_portrait_fit: 'Portrait 9:16 fill on mobile',
    shell_home_show_ui: 'Show UI',
    shell_home_save_pos: 'Save',
    shell_home_reset_pos: 'Reset',
    shell_home_pos_saved: 'Character position saved',
    shell_home_pos_reset: 'Character position reset',
    shell_home_pose_hint_pc: 'Right-drag: Move · Wheel: Zoom · R: Reset',
    shell_home_pose_hint_mobile: 'Drag: Move · Pinch: Zoom',
    shell_opt_hd_movies: 'HD anime videos (1080p)',
    shell_opt_hd_crop: 'Fill screen on HD videos (crop 16:9)',
    movie_hd_skip_hint: 'Click again to skip',
    movie_hd_skip_hint_mobile: 'Tap again to skip',
    movie_hd_fit: '16:9 Fit',
    movie_hd_fill: 'Fill',
    shell_opt_winter_snow: 'Winter snow on Home screen',
    shell_ui_hide: 'Hide UI',
    shell_ui_dialogue_only: 'Dialogue Only',
    shell_ui_hide_all: 'Hide All',
    shell_ui_show_all: 'Full UI',
  },
  ru: {
    shell_quickload: 'Быстрая загр.',
    shell_quicksave_done_mobile: 'Быстрое сохранение готово',
    shell_mobile_hint: 'Свайп вверх: Журнал · Свайп вниз: Скрыть UI · Назад: Меню',
    shell_render_quality: 'Качество графики',
    shell_quality_low: 'Эконом (0.75×)',
    shell_quality_std: 'Стандарт (1×)',
    shell_quality_high: 'Высокое',
    shell_opt_immersive: 'Полный экран (без панелей)',
    shell_opt_portrait_fit: 'Заполнение 9:16 в портретном режиме',
    shell_home_show_ui: 'Показать UI',
    shell_home_save_pos: 'Сохранить',
    shell_home_reset_pos: 'Сброс',
    shell_home_pos_saved: 'Позиция персонажа сохранена',
    shell_home_pos_reset: 'Позиция персонажа сброшена',
    shell_home_pose_hint_pc: 'ПКМ: Двигать · Колесо: Масштаб · R: Сброс',
    shell_home_pose_hint_mobile: 'Перетащить: Двигать · Щипок: Масштаб',
    shell_opt_hd_movies: 'HD-видео из аниме (1080p)',
    shell_opt_hd_crop: 'Заполнять экран в HD-видео (обрезка 16:9)',
    movie_hd_skip_hint: 'Нажмите ещё раз, чтобы пропустить',
    movie_hd_skip_hint_mobile: 'Нажмите ещё раз, чтобы пропустить',
    movie_hd_fit: '16:9',
    movie_hd_fill: 'На весь экран',
    shell_opt_winter_snow: 'Зимний снег на главном экране',
    shell_ui_hide: 'Скрыть UI',
    shell_ui_dialogue_only: 'Только текст',
    shell_ui_hide_all: 'Скрыть всё',
    shell_ui_show_all: 'Весь UI',
  },
  ja: {
    shell_quickload: 'クイックロード',
    shell_quicksave_done_mobile: 'クイックセーブしました',
    shell_mobile_hint: '上スワイプ: ログ · 下スワイプ: UI非表示 · 戻る: メニュー',
    shell_render_quality: '描画品質',
    shell_quality_low: '軽量 (0.75×)',
    shell_quality_std: '標準 (1×)',
    shell_quality_high: '高画質',
    shell_opt_immersive: '全画面 (没入モード)',
    shell_opt_portrait_fit: '縦画面 9:16 フィット表示',
    shell_home_show_ui: 'UI表示',
    shell_home_save_pos: '保存',
    shell_home_reset_pos: 'リセット',
    shell_home_pos_saved: 'キャラクターの位置を保存しました',
    shell_home_pos_reset: 'キャラクターの位置をリセットしました',
    shell_home_pose_hint_pc: '右ドラッグ: 移動 · ホイール: 拡大縮小 · R: リセット',
    shell_home_pose_hint_mobile: 'ドラッグ: 移動 · ピンチ: 拡大縮小',
    shell_opt_hd_movies: 'HDアニメ動画 (1080p)',
    shell_opt_hd_crop: 'HD動画を画面いっぱいに表示 (16:9切り抜き)',
    movie_hd_skip_hint: 'もう一度クリックでスキップ',
    movie_hd_skip_hint_mobile: 'もう一度タップでスキップ',
    movie_hd_fit: '16:9',
    movie_hd_fill: '全画面',
    shell_opt_winter_snow: 'ホーム画面の雪エフェクト',
    shell_ui_hide: 'UI非表示',
    shell_ui_dialogue_only: '会話のみ',
    shell_ui_hide_all: '全非表示',
    shell_ui_show_all: 'UI表示',
  },
  es: {
    shell_quickload: 'Carga rápida',
    shell_quicksave_done_mobile: 'Guardado rápido listo',
    shell_mobile_hint: 'Desliza arriba: Historial · Abajo: Ocultar UI · Atrás: Menú',
    shell_render_quality: 'Calidad gráfica',
    shell_quality_low: 'Eco (0.75×)',
    shell_quality_std: 'Estándar (1×)',
    shell_quality_high: 'Alta',
    shell_opt_immersive: 'Pantalla completa (Inmersivo)',
    shell_opt_portrait_fit: 'Ajuste vertical 9:16 en móvil',
    shell_home_show_ui: 'Mostrar UI',
    shell_home_save_pos: 'Guardar',
    shell_home_reset_pos: 'Restablecer',
    shell_home_pos_saved: 'Posición del personaje guardada',
    shell_home_pos_reset: 'Posición del personaje restablecida',
    shell_home_pose_hint_pc: 'Clic der.: Mover · Rueda: Zoom · R: Restablecer',
    shell_home_pose_hint_mobile: 'Arrastrar: Mover · Pellizcar: Zoom',
    shell_opt_hd_movies: 'Videos anime HD (1080p)',
    shell_opt_hd_crop: 'Llenar pantalla en videos HD (recorte 16:9)',
    movie_hd_skip_hint: 'Haz clic de nuevo para saltar',
    movie_hd_skip_hint_mobile: 'Toca de nuevo para saltar',
    movie_hd_fit: '16:9',
    movie_hd_fill: 'Llenar',
    shell_opt_winter_snow: 'Nieve invernal en la pantalla de inicio',
    shell_ui_hide: 'Ocultar UI',
    shell_ui_dialogue_only: 'Solo diálogo',
    shell_ui_hide_all: 'Ocultar todo',
    shell_ui_show_all: 'Toda la UI',
  },
  fr: {
    shell_quickload: 'Chargement rapide',
    shell_quicksave_done_mobile: 'Sauvegarde rapide prête',
    shell_mobile_hint: 'Glisser haut : Historique · Bas : Masquer UI · Retour : Menu',
    shell_render_quality: 'Qualité graphique',
    shell_quality_low: 'Éco (0,75×)',
    shell_quality_std: 'Standard (1×)',
    shell_quality_high: 'Haute',
    shell_opt_immersive: 'Plein écran (Immersif)',
    shell_opt_portrait_fit: 'Ajustement vertical 9:16 sur mobile',
    shell_home_show_ui: 'Afficher l\'UI',
    shell_home_save_pos: 'Sauvegarder',
    shell_home_reset_pos: 'Réinitialiser',
    shell_home_pos_saved: 'Position du personnage sauvegardée',
    shell_home_pos_reset: 'Position du personnage réinitialisée',
    shell_home_pose_hint_pc: 'Clic droit : Déplacer · Molette : Zoom · R : Réinitialiser',
    shell_home_pose_hint_mobile: 'Glisser : Déplacer · Pincer : Zoom',
    shell_opt_hd_movies: 'Vidéos anime HD (1080p)',
    shell_opt_hd_crop: 'Remplir l\'écran en vidéo HD (recadrage 16:9)',
    movie_hd_skip_hint: 'Clique à nouveau pour passer',
    movie_hd_skip_hint_mobile: 'Touche à nouveau pour passer',
    movie_hd_fit: '16:9',
    movie_hd_fill: 'Remplir',
    shell_opt_winter_snow: "Neige d'hiver sur l'écran d'accueil",
    shell_ui_hide: 'Masquer UI',
    shell_ui_dialogue_only: 'Dialogue seul',
    shell_ui_hide_all: 'Tout masquer',
    shell_ui_show_all: "Toute l'UI",
  },
  pt: {
    shell_quickload: 'Carregamento rápido',
    shell_quicksave_done_mobile: 'Salvamento rápido pronto',
    shell_mobile_hint: 'Deslize para cima: Histórico · Para baixo: Ocultar UI · Voltar: Menu',
    shell_render_quality: 'Qualidade gráfica',
    shell_quality_low: 'Econômica (0.75×)',
    shell_quality_std: 'Padrão (1×)',
    shell_quality_high: 'Alta',
    shell_opt_immersive: 'Tela cheia (Imersivo)',
    shell_opt_portrait_fit: 'Ajuste vertical 9:16 no celular',
    shell_home_show_ui: 'Mostrar UI',
    shell_home_save_pos: 'Salvar',
    shell_home_reset_pos: 'Redefinir',
    shell_home_pos_saved: 'Posição do personagem salva',
    shell_home_pos_reset: 'Posição do personagem redefinida',
    shell_home_pose_hint_pc: 'Clique dir.: Mover · Roda: Zoom · R: Redefinir',
    shell_home_pose_hint_mobile: 'Arrastar: Mover · Pinçar: Zoom',
    shell_opt_hd_movies: 'Vídeos de anime HD (1080p)',
    shell_opt_hd_crop: 'Preencher tela em vídeos HD (corte 16:9)',
    movie_hd_skip_hint: 'Clique de novo para pular',
    movie_hd_skip_hint_mobile: 'Toque de novo para pular',
    movie_hd_fit: '16:9',
    movie_hd_fill: 'Preencher',
    shell_opt_winter_snow: 'Neve de inverno na tela inicial',
    shell_ui_hide: 'Ocultar UI',
    shell_ui_dialogue_only: 'Só diálogo',
    shell_ui_hide_all: 'Ocultar tudo',
    shell_ui_show_all: 'Toda a UI',
  },
  vi: {
    shell_quickload: 'Tải nhanh',
    shell_quicksave_done_mobile: 'Đã lưu nhanh',
    shell_mobile_hint: 'Vuốt lên: Nhật ký · Vuốt xuống: Ẩn UI · Quay lại: Menu',
    shell_render_quality: 'Chất lượng hình ảnh',
    shell_quality_low: 'Tiết kiệm (0.75×)',
    shell_quality_std: 'Tiêu chuẩn (1×)',
    shell_quality_high: 'Cao',
    shell_opt_immersive: 'Toàn màn hình (ẩn thanh hệ thống)',
    shell_opt_portrait_fit: 'Vừa màn hình dọc 9:16 trên điện thoại',
    shell_home_show_ui: 'Hiện UI',
    shell_home_save_pos: 'Lưu',
    shell_home_reset_pos: 'Đặt lại',
    shell_home_pos_saved: 'Đã lưu vị trí nhân vật',
    shell_home_pos_reset: 'Đã đặt lại vị trí nhân vật',
    shell_home_pose_hint_pc: 'Kéo chuột phải: Di chuyển · Cuộn: Phóng to/nhỏ · R: Đặt lại',
    shell_home_pose_hint_mobile: 'Kéo: Di chuyển · Chụm 2 ngón: Phóng to/nhỏ',
    shell_opt_hd_movies: 'Video anime HD (1080p)',
    shell_opt_hd_crop: 'Lấp đầy màn hình khi xem HD (tỉ lệ 16:9)',
    movie_hd_skip_hint: 'Nhấn lần nữa để bỏ qua',
    movie_hd_skip_hint_mobile: 'Chạm lần nữa để bỏ qua',
    movie_hd_fit: 'Tỉ lệ 16:9',
    movie_hd_fill: 'Lấp đầy',
    shell_opt_winter_snow: 'Tuyết rơi ở màn hình chính',
    shell_ui_hide: 'Ẩn UI',
    shell_ui_dialogue_only: 'Chỉ hội thoại',
    shell_ui_hide_all: 'Ẩn hết',
    shell_ui_show_all: 'Hiện đủ UI',
  },
};

export function t(key, ...args) {
  const lang = getLang();
  const s = (lang !== 'ja' ? uiCache.get(lang)?.[key] ?? BUILTIN_FALLBACKS[lang]?.[key] : undefined)
    ?? baseText[key]
    ?? BUILTIN_FALLBACKS[lang]?.[key];
  if (s == null) return key;
  return String(s).replace(/\{(\d+)\}/g, (_, i) => args[+i] ?? '');
}

export function hasText(key) {
  const lang = getLang();
  return (lang !== 'ja' && ((uiCache.get(lang) && key in uiCache.get(lang)) || (BUILTIN_FALLBACKS[lang] && key in BUILTIN_FALLBACKS[lang])))
    || key in baseText;
}

const cleanKey = s => String(s || '').replace(/\[♪\]/g, '').trim();

export function tr(jpStr) {
  if (jpStr == null || jpStr === '') return '';
  const lang = getLang();
  const raw = String(jpStr);
  if (lang === 'ja') return raw;
  const strings = dataCache.get(lang)?.strings;
  if (!strings) return raw;
  if (raw in strings) return strings[raw];
  const cleaned = cleanKey(raw);
  if (cleaned in strings) return strings[cleaned];
  const noNl = cleaned.replace(/\n/g, '');
  if (noNl in strings) return strings[noNl];
  const normWs = cleaned.replace(/\s+/g, ' ');
  if (normWs in strings) return strings[normWs];
  return raw;
}

export function trSpeaker(jpName) {
  if (!jpName) return '';
  const lang = getLang();
  if (jpName === '???' || jpName === '？？？') return lang === 'ja' ? '？？？' : '???';
  if (lang === 'ja') return jpName;
  const data = dataCache.get(lang);
  if (data?.speakers && jpName in data.speakers) return data.speakers[jpName];
  const cleaned = cleanKey(jpName);
  if (data?.speakers && cleaned in data.speakers) return data.speakers[cleaned];
  return tr(jpName);
}

export function trRoute(route) {
  if (!route) return '';
  const lang = getLang();
  if (lang === 'ja') return route;
  if (route === '本編') return t('shell_main_route');
  if (route === '本編ルート') return t('shell_main_route_full');
  const translated = tr(route);
  if (translated !== route) return translated;
  if (route.startsWith('本編：')) {
    const rest = route.slice(3);
    const ver = rest.match(/^(.+?)([Vv]er\.?)$/);
    if (ver) return `${t('shell_main_route')}: ${trSpeaker(ver[1].trim())} ${t('shell_ver_suffix')}`;
    return `${t('shell_main_route')}: ${tr(rest)}`;
  }
  if (route.startsWith('IFルート：')) {
    return `${t('shell_if_route_prefix')}${trSpeaker(route.slice(6))}`;
  }
  return route;
}

export async function loadScenarioOverlay(file) {
  const lang = getLang();
  if (lang === 'ja' || !file) return {};
  const key = `${lang}/${file}`;
  if (!scenarioCache.has(key)) {
    scenarioCache.set(key, fetchJson(`/i18n/${lang}/scenario/${file}`).then(d => d || {}));
  }
  return scenarioCache.get(key);
}

export function trLine(line, overlay) {
  if (!line) return { text: '', speaker: '', branches: [] };
  const lang = getLang();
  if (lang === 'ja') {
    return {
      text: line.msg_text || '',
      speaker: line.msg_character === '???' ? '？？？' : (line.msg_character || ''),
      branches: (line.branch_list || []).map(b => ({
        subject: b.msg_quote_subject || '',
        quote: b.msg_quote || '',
      })),
    };
  }
  const ov = overlay?.[String(line.scenario_id)];
  const rawSpeaker = line.msg_character || '';
  const speaker = ov?.c ?? trSpeaker(rawSpeaker);
  const text = ov?.t ?? tr(line.msg_text || '');
  const branches = (line.branch_list || []).map((b, i) => ({
    subject: ov?.b?.[i]?.[0] || tr(b.msg_quote_subject || ''),
    quote: ov?.b?.[i]?.[1] || tr(b.msg_quote || ''),
  }));
  return { text, speaker, branches };
}
