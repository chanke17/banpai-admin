/* 半拍（Banpai）Supabase 真实运营后台 · 零构建 ESM */

const CONFIG_STORAGE_KEY = 'banpai_admin_config_v1';
const DEFAULT_OSS_API_BASE = 'https://banpai-api.zmokk.cn';
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB
const MULTIPART_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB
const VIDEO_OPTIMIZE_TIP_BYTES = 50 * 1024 * 1024; // 50 MB
const MULTIPART_CONCURRENCY = 3;
const MULTIPART_MAX_ATTEMPTS = 3;
const OSS_ALLOWED_FOLDERS = new Set(['tracks', 'covers', 'videos', 'playlists', 'onboarding', 'ambient']);
const PRESET_TAGS = ['治愈', '放松', '助眠', '专注', '安静', '宁静'];
const BUILTIN_SCENES = Object.freeze([
  { id: 'rain', name: '细雨', theme_color: '#AFC3DA', sort_order: 1 },
  { id: 'forest', name: '森林', theme_color: '#F2D29B', sort_order: 2 },
  { id: 'sea', name: '海浪', theme_color: '#C9DED4', sort_order: 3 },
  { id: 'night', name: '夏夜虫鸣', theme_color: '#B9AECF', sort_order: 4 },
  { id: 'stream', name: '溪流', theme_color: '#A9BFA8', sort_order: 5 },
  { id: 'fire', name: '篝火', theme_color: '#F4B89A', sort_order: 6 },
]);
const AUDIO_DURATION_TIMEOUT_MS = 4000;
const DEFAULT_AMBIENT_DUCKING_REDUCE_PERCENT = 55;
const DEFAULT_AUDIO_REVERB_ENABLED = true;
const DEFAULT_AUDIO_REVERB_INTENSITY_PERCENT = 35;

function parseDuckingReducePercent(raw, fallback = DEFAULT_AMBIENT_DUCKING_REDUCE_PERCENT) {
  const safeFallback = Math.max(0, Math.min(90, Math.round(fallback)));
  if (raw === null || raw === undefined || raw === '') return safeFallback;
  const value = raw && typeof raw === 'object' ? raw.reduce_percent : raw;
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return safeFallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return safeFallback;
  return Math.max(0, Math.min(90, Math.round(num)));
}

function parseReverbIntensityPercent(raw, fallback = DEFAULT_AUDIO_REVERB_INTENSITY_PERCENT) {
  const safeFallback = Math.max(0, Math.min(100, Math.round(fallback)));
  if (raw === null || raw === undefined || raw === '') return safeFallback;
  const value = raw && typeof raw === 'object' ? raw.intensity_percent : raw;
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return safeFallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return safeFallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function parseReverbEnabled(raw, fallback = DEFAULT_AUDIO_REVERB_ENABLED) {
  if (raw === null || raw === undefined) return Boolean(fallback);
  const value = raw && typeof raw === 'object' ? raw.enabled : raw;
  if (typeof value === 'boolean') return value;
  return Boolean(fallback);
}

function describeReverbPreset(enabled, pct) {
  const safePct = parseReverbIntensityPercent(pct);
  let stage = '温润房间';
  let feel = '温润空灵回响';
  if (safePct <= 0) {
    stage = '原声无混响';
    feel = '原声无混响';
  } else if (safePct <= 24) {
    stage = '轻柔贴耳';
    feel = '轻柔贴耳微混响';
  } else if (safePct <= 50) {
    stage = '温润房间';
    feel = '温润空灵回响';
  } else if (safePct <= 80) {
    stage = '空谷回响';
    feel = '空谷空间回响';
  } else {
    stage = '静谧大厅';
    feel = '静谧大厅余韵';
  }
  const previewHtml = enabled
    ? `当前混响强弱：<b>${safePct}%</b> · ${feel}（小程序与客户端实时读取，用户也可在播放器内微调）`
    : `默认空间混响已关闭（保留预设强度 <b>${safePct}%</b> · ${stage}，开启后即生效；用户也可在播放器内手动开启）`;
  return { stage, feel, previewHtml };
}

const DEFAULT_VIP_MEMBERSHIP_SETTINGS = {
  enabled: true,
  weapp_billing_enabled: false,
  free_preview_seconds: 15,
  plans: [
    {
      id: 'monthly',
      name: '月度会员',
      price: 19.9,
      price_fen: 1990,
      original_price_fen: 2990,
      duration_days: 30,
      badge: '灵活体验',
      enabled: true,
    },
    {
      id: 'yearly',
      name: '年度会员',
      price: 98,
      price_fen: 9800,
      original_price_fen: 19800,
      duration_days: 365,
      badge: '超值推荐',
      enabled: true,
    },
    {
      id: 'lifetime',
      name: '畅听永久卡',
      price: 168,
      price_fen: 16800,
      original_price_fen: 36800,
      duration_days: 36500,
      badge: '一次解锁',
      enabled: true,
    },
  ],
};

function isTrackFree(track) {
  return track?.is_free !== false;
}

function isAmbientFree(ambient) {
  return ambient?.is_free !== false;
}

function isMissingSchemaError(error, token = '') {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = [error.message, error.details, error.hint].filter(Boolean).join(' ').toLowerCase();
  const status = Number(error.status) || 0;
  const matchesSchema =
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    status === 404 ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the');
  if (!matchesSchema) return false;
  if (!token) return true;
  return msg.includes(String(token).toLowerCase());
}

function fenToYuanStr(fen) {
  const safeFen = Math.max(0, Math.round(Number(fen) || 0));
  return (safeFen / 100).toFixed(2);
}

function yuanInputToFen(raw, { minFen = 1, allowZero = false } = {}) {
  const str = String(raw ?? '').trim();
  if (!str) return allowZero ? 0 : null;
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) return null;
  const fen = Math.round(num * 100);
  if (allowZero && fen === 0) return 0;
  if (fen < minFen) return null;
  return fen;
}

function fmtYuan(fen) {
  const safeFen = Math.max(0, Math.round(Number(fen) || 0));
  return `¥${(safeFen / 100).toFixed(2)}`;
}

function parseVipMembershipSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawPreview = Number(src.free_preview_seconds);
  const freePreviewSeconds = Number.isFinite(rawPreview)
    ? Math.max(0, Math.min(120, Math.round(rawPreview)))
    : DEFAULT_VIP_MEMBERSHIP_SETTINGS.free_preview_seconds;

  const rawPlans = Array.isArray(src.plans) ? src.plans : [];
  const plans = DEFAULT_VIP_MEMBERSHIP_SETTINGS.plans.map((def) => {
    const matched = rawPlans.find((p) => p && p.id === def.id) || {};
    const hasPriceFen =
      matched.price_fen !== undefined &&
      matched.price_fen !== null &&
      matched.price_fen !== '' &&
      Number.isFinite(Number(matched.price_fen)) &&
      Math.round(Number(matched.price_fen)) >= 1;
    const hasPriceYuan =
      matched.price !== undefined &&
      matched.price !== null &&
      matched.price !== '' &&
      Number.isFinite(Number(matched.price)) &&
      Math.round(Number(matched.price) * 100) >= 1;
    const priceFen = hasPriceFen
      ? Math.max(1, Math.round(Number(matched.price_fen)))
      : hasPriceYuan
        ? Math.max(1, Math.round(Number(matched.price) * 100))
        : def.price_fen;
    const origFen = Number.isFinite(Number(matched.original_price_fen))
      ? Math.max(0, Math.round(Number(matched.original_price_fen)))
      : def.original_price_fen;
    const durationDays = Number.isFinite(Number(matched.duration_days))
      ? Math.max(1, Math.round(Number(matched.duration_days)))
      : def.duration_days;
    return {
      id: def.id,
      name: typeof matched.name === 'string' && matched.name.trim() ? matched.name.trim() : def.name,
      price: Number((priceFen / 100).toFixed(2)),
      price_fen: priceFen,
      original_price_fen: origFen,
      duration_days: durationDays,
      badge: typeof matched.badge === 'string' ? matched.badge.trim() : def.badge,
      enabled: typeof matched.enabled === 'boolean' ? matched.enabled : def.enabled,
    };
  });

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_VIP_MEMBERSHIP_SETTINGS.enabled,
    weapp_billing_enabled: typeof src.weapp_billing_enabled === 'boolean' ? src.weapp_billing_enabled : false,
    free_preview_seconds: freePreviewSeconds,
    plans,
  };
}

function generateRedeemCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pickChars = (len) => {
    const out = [];
    if (window.crypto?.getRandomValues) {
      const buf = new Uint32Array(len);
      window.crypto.getRandomValues(buf);
      for (let i = 0; i < len; i += 1) {
        out.push(alphabet[buf[i] % alphabet.length]);
      }
    } else {
      for (let i = 0; i < len; i += 1) {
        out.push(alphabet[Math.floor(Math.random() * alphabet.length)]);
      }
    }
    return out.join('');
  };
  return `BP-${pickChars(4)}-${pickChars(4)}`;
}

async function copyTextToClipboard(text, successMsg = '已复制到剪贴板') {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(successMsg);
  } catch {
    toast('复制失败，请手动选中复制');
  }
}

function maskOpenId(openid) {
  const s = String(openid || '').trim();
  if (!s) return '—';
  if (s.length <= 12) return s;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function wxPayOrderStatusMeta(status) {
  const st = String(status || '').toLowerCase();
  if (st === 'paid' || st === 'success' || st === 'succeeded') {
    return { label: '已支付', cls: 'good' };
  }
  if (st === 'pending' || st === 'created' || st === 'unpaid') {
    return { label: '待支付', cls: 'warn' };
  }
  if (st === 'refunded') {
    return { label: '已退款', cls: 'sky' };
  }
  if (st === 'closed' || st === 'cancelled' || st === 'failed') {
    return { label: st === 'failed' ? '支付失败' : '已关闭', cls: 'bad' };
  }
  return { label: status || '未知', cls: '' };
}

const ICONS = {
  dash: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.8"/><rect x="13.5" y="12.5" width="7" height="8" rx="1.8"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="6" rx="1.8"/>',
  music: '<path d="M9 17.5V6.5l10-2V15"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
  video: '<rect x="3.5" y="6" width="13" height="12" rx="2.5"/><path d="m16.5 10 4-2.5v9l-4-2.5"/>',
  scene: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  playlist: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="3.4"/>',
  quote: '<path d="M9.5 9H5.5v4h3.5a2 2 0 0 1-2 2H6M18.5 9h-4v4H18a2 2 0 0 1-2 2h-1"/>',
  diary: '<path d="M19.5 4.5c-6 0-11.5 4-12.5 11l-2 4.5M7 15.5h6.5c3.5-2 5.5-6 6-11M9.5 12h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.2 4.2"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4.5V9H15"/>',
  edit: '<path d="M14.5 5.5 18.5 9.5M4.5 19.5l1-4.5 10-10 4 4-10 10z"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.4"/><path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/>',
  logout: '<path d="M14 4.5H6.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H14M10 12h10m-3-3.5 3.5 3.5-3.5 3.5"/>',
  gear: '<circle cx="12" cy="12" r="2.8"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6"/>',
  upload: '<path d="M12 16V5m-5 5 5-5 5 5M4.5 19h15"/>',
  check: '<path d="m5.5 12.5 4.2 4.2 8.8-9.2"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  users: '<path d="M16 19v-1.5a4 4 0 0 0-4-4H6.5a4 4 0 0 0-4 4V19"/><circle cx="9.25" cy="7.5" r="3.25"/><path d="M21.5 19v-1.5a3.5 3.5 0 0 0-2.6-3.4M15.8 4.4a3.25 3.25 0 0 1 0 6.2"/>',
  userPlus: '<path d="M15 19v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V19"/><circle cx="8.5" cy="7.5" r="3.25"/><path d="M19 8v6M16 11h6"/>',
  activity: '<path d="M3 12h4l2.5-6.5 4.5 13 2.5-6.5H21"/>',
  spark: '<path d="M12 3.5 14.4 9.6 20.5 12l-6.1 2.4L12 20.5l-2.4-6.1L3.5 12l6.1-2.4Z"/>',
  waves: '<path d="M3 9c2.2 0 2.2-2.5 4.5-2.5S9.8 9 12 9s2.2-2.5 4.5-2.5S18.8 9 21 9M3 15c2.2 0 2.2-2.5 4.5-2.5S9.8 15 12 15s2.2-2.5 4.5-2.5S18.8 15 21 15"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  crown: '<path d="M3.5 17.5 5 8l4.5 4L12 6l2.5 6L19 8l1.5 9.5Z"/><path d="M4 20h16"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.6"/>',
};

const ic = (name, size = 17) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

function isRemoteUrl(url) {
  return typeof url === 'string' && /^https?:\/\/.+/i.test(url.trim());
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function fmtCount(n) {
  const num = Number(n) || 0;
  return num >= 10000 ? `${(num / 10000).toFixed(1)} 万` : num.toLocaleString('zh-CN');
}

function fmtBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

function slugId(prefix = 't') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

let toastTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------------- 配置管理 ---------------- */
function getEffectiveConfig() {
  let saved = null;
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch {
    saved = null;
  }
  const fileCfg = window.BANPAI_ADMIN_CONFIG || {};
  const url = (saved?.supabaseUrl || fileCfg.supabaseUrl || '').trim().replace(/\/+$/, '');
  const anonKey = (saved?.supabaseAnonKey || fileCfg.supabaseAnonKey || '').trim();
  const ossApiBaseUrl = (saved?.ossApiBaseUrl || fileCfg.ossApiBaseUrl || DEFAULT_OSS_API_BASE)
    .trim()
    .replace(/\/+$/, '');
  const source = saved?.supabaseUrl ? 'localStorage' : fileCfg.supabaseUrl ? 'config.local.js' : 'none';
  const valid =
    Boolean(url) &&
    /^https:\/\/.+/i.test(url) &&
    Boolean(anonKey) &&
    !anonKey.includes('replace_with_your_key') &&
    !anonKey.startsWith('sb_secret_');
  return { url, anonKey, ossApiBaseUrl, source, valid };
}

function saveLocalConfig(supabaseUrl, supabaseAnonKey) {
  const cleanUrl = supabaseUrl.trim().replace(/\/+$/, '');
  const cleanKey = supabaseAnonKey.trim();
  if (!/^https:\/\/.+/i.test(cleanUrl)) {
    throw new Error('Supabase URL 必须以 https:// 开头');
  }
  if (!cleanKey) {
    throw new Error('请填写 Publishable Key / Anon Key');
  }
  if (/^sb_secret_/i.test(cleanKey) || cleanKey.includes('service_role')) {
    throw new Error('禁止在浏览器后台中填写 service_role / sb_secret 私钥，请仅使用公开的 Publishable Key');
  }
  localStorage.setItem(
    CONFIG_STORAGE_KEY,
    JSON.stringify({ supabaseUrl: cleanUrl, supabaseAnonKey: cleanKey }),
  );
}

/* ---------------- 全局状态 ---------------- */
let createClientFn = null;
let supabase = null;

const state = {
  config: getEffectiveConfig(),
  session: null,
  profile: null,
  isAdmin: false,
  authTab: 'login',
  authMessage: null,
  authLoading: false,
  route: 'dashboard',
  loadingData: false,
  tracks: [],
  scenes: [],
  playlists: [],
  playlistTracks: [],
  quotes: [],
  diaries: [],
  onboardingVideos: [],
  reports: [],
  ambientSounds: [],
  recommendedCombos: [],
  ambientDuckingReducePercent: DEFAULT_AMBIENT_DUCKING_REDUCE_PERCENT,
  ambientDuckingUpdatedAt: null,
  audioReverbEnabled: DEFAULT_AUDIO_REVERB_ENABLED,
  audioReverbIntensityPercent: DEFAULT_AUDIO_REVERB_INTENSITY_PERCENT,
  audioReverbUpdatedAt: null,
  vipSettings: parseVipMembershipSettings(null),
  vipSettingsUpdatedAt: null,
  vipRedeemCodes: [],
  vipRedeemCodesError: null,
  vipRedeemCodesLoaded: false,
  vipPayOrders: [],
  vipPayOrdersError: null,
  vipPayOrdersLoaded: false,
  vipLoadingRecords: false,
  vipLastGeneratedCodes: [],
  vipTrackSearch: '',
  vipTrackAccessFilter: 'all',
  vipAmbientSearch: '',
  vipAmbientAccessFilter: 'all',
  userMetrics: null,
  userMetricsError: null,
  // Filters
  trackSearch: '',
  trackScene: 'all',
  trackPub: 'all',
  trackAccess: 'all',
  trackVideo: 'all',
  trackSort: 'sort_order',
  ambientCategory: 'all',
  ambientAccess: 'all',
  playlistKind: 'all',
  diaryFilter: 'all',
  diaryTab: 'posts',
  onboardingSlot: 'all',
};

const ROUTES = [
  { group: '总览', items: [['dashboard', '数据概览', 'dash']] },
  {
    group: '内容管理',
    items: [
      ['ambient', '白噪音库', 'waves'],
      ['combos', '推荐组合', 'layers'],
      ['tracks', '歌曲管理', 'music'],
      ['onboarding', '开屏引导', 'video'],
      ['scenes', '首页场景', 'scene'],
      ['playlists', '歌单与专辑', 'playlist'],
      ['quotes', '每日诗句', 'quote'],
    ],
  },
  { group: '运营设置', items: [['vip', '会员与收费', 'crown']] },
  { group: '社区运营', items: [['diary', '半拍小窝', 'diary']] },
];

const ROUTE_TITLES = Object.fromEntries(
  ROUTES.flatMap((g) => g.items.map(([k, label]) => [k, [g.group, label]])),
);

/* ---------------- 加载 @supabase/supabase-js v2 ---------------- */
async function loadSupabaseSdk() {
  if (createClientFn) return createClientFn;
  const sources = [
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
    'https://esm.sh/@supabase/supabase-js@2',
  ];
  let lastErr = null;
  for (const src of sources) {
    try {
      const mod = await import(src);
      if (typeof mod.createClient === 'function') {
        createClientFn = mod.createClient;
        return createClientFn;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('无法加载 @supabase/supabase-js v2');
}

function initSupabaseClient() {
  state.config = getEffectiveConfig();
  if (!state.config.valid || !createClientFn) {
    supabase = null;
    return false;
  }
  supabase = createClientFn(state.config.url, state.config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return true;
}

/* ---------------- 数据拉取 ---------------- */
async function checkAdminStatus() {
  if (!supabase || !state.session?.user) {
    state.profile = null;
    state.isAdmin = false;
    return false;
  }
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nickname, is_admin, avatar_url')
    .eq('id', state.session.user.id)
    .maybeSingle();

  if (error) {
    state.profile = null;
    state.isAdmin = false;
    return false;
  }
  state.profile = data;
  state.isAdmin = Boolean(data?.is_admin);
  return state.isAdmin;
}

async function fetchAllData(showToastOnDone = false) {
  if (!supabase || !state.isAdmin) return;
  state.loadingData = true;
  try {
    const [
      tracksRes,
      scenesRes,
      playlistsRes,
      linksRes,
      quotesRes,
      diariesRes,
      onboardingRes,
      reportsRes,
      ambientRes,
      combosRes,
      appSettingsRes,
      metricsRes,
    ] = await Promise.all([
      supabase.from('tracks').select('*').order('sort_order', { ascending: true }).order('updated_at', { ascending: false }),
      supabase.from('scenes').select('*').order('sort_order', { ascending: true }),
      supabase.from('playlists').select('*').in('kind', ['official', 'album']).order('sort_order', { ascending: true }),
      supabase.from('playlist_tracks').select('*').order('position', { ascending: true }),
      supabase.from('daily_quotes').select('*').order('publish_date', { ascending: false }),
      supabase.from('diary_posts').select('*').order('created_at', { ascending: false }).limit(120),
      supabase
        .from('onboarding_videos')
        .select('*')
        .order('slot', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('content_reports').select('*').order('created_at', { ascending: false }).limit(120),
      supabase.from('ambient_sounds').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
      supabase.from('recommended_combos').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
      supabase.from('app_settings').select('key, value, updated_at').in('key', ['ambient_ducking', 'audio_reverb', 'vip_membership']),
      supabase.rpc('get_admin_user_metrics', { p_days: 14 }),
    ]);

    if (metricsRes.error) {
      state.userMetricsError = metricsRes.error.message || '暂无法拉取用户增长与活跃统计';
    } else {
      state.userMetrics = metricsRes.data || null;
      state.userMetricsError = null;
    }

    const firstError = [tracksRes, scenesRes, playlistsRes, linksRes, quotesRes, diariesRes].find((r) => r.error)?.error;
    if (firstError) {
      toast(`同步失败：${firstError.message}`);
    } else {
      state.tracks = tracksRes.data || [];
      state.scenes = scenesRes.data || [];
      state.playlists = playlistsRes.data || [];
      state.playlistTracks = linksRes.data || [];
      state.quotes = quotesRes.data || [];
      state.diaries = diariesRes.data || [];
      state.onboardingVideos = onboardingRes.error ? [] : onboardingRes.data || [];
      state.reports = reportsRes.error ? [] : reportsRes.data || [];
      state.ambientSounds = ambientRes.error ? [] : ambientRes.data || [];
      state.recommendedCombos = combosRes.error ? [] : combosRes.data || [];
      if (!appSettingsRes.error && Array.isArray(appSettingsRes.data)) {
        const duckingRow = appSettingsRes.data.find((row) => row.key === 'ambient_ducking');
        if (duckingRow) {
          state.ambientDuckingReducePercent = parseDuckingReducePercent(duckingRow.value);
          state.ambientDuckingUpdatedAt = duckingRow.updated_at || null;
        }
        const reverbRow = appSettingsRes.data.find((row) => row.key === 'audio_reverb');
        if (reverbRow) {
          state.audioReverbEnabled = parseReverbEnabled(reverbRow.value);
          state.audioReverbIntensityPercent = parseReverbIntensityPercent(reverbRow.value);
          state.audioReverbUpdatedAt = reverbRow.updated_at || null;
        }
        const vipRow = appSettingsRes.data.find((row) => row.key === 'vip_membership');
        if (vipRow) {
          state.vipSettings = parseVipMembershipSettings(vipRow.value);
          state.vipSettingsUpdatedAt = vipRow.updated_at || null;
        }
      }
      if (state.route === 'vip') {
        await fetchVipRecords(true, false);
      }
      if (showToastOnDone) {
        toast(metricsRes.error ? '内容数据已刷新，用户统计暂不可用' : '已从 Supabase 同步最新线上数据');
      }
    }
  } finally {
    state.loadingData = false;
    renderApp();
  }
}

async function fetchVipRecords(force = false, shouldRender = true) {
  if (!supabase || !state.isAdmin) return;
  if (!force && state.vipRedeemCodesLoaded && state.vipPayOrdersLoaded) return;
  if (state.vipLoadingRecords) return;
  state.vipLoadingRecords = true;
  try {
    const [codesRes, ordersRes] = await Promise.all([
      supabase.from('vip_redeem_codes').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('wx_pay_orders').select('*').order('created_at', { ascending: false }).limit(80),
    ]);

    if (codesRes.error) {
      state.vipRedeemCodes = [];
      state.vipRedeemCodesError = isMissingSchemaError(codesRes.error)
        ? '尚未检测到 vip_redeem_codes 表（请确认已执行 0012_vip_membership_wxpay.sql 迁移）'
        : codesRes.error.message || '暂无法拉取激活码记录';
    } else {
      state.vipRedeemCodes = codesRes.data || [];
      state.vipRedeemCodesError = null;
    }
    state.vipRedeemCodesLoaded = true;

    if (ordersRes.error) {
      state.vipPayOrders = [];
      state.vipPayOrdersError = isMissingSchemaError(ordersRes.error)
        ? '尚未检测到 wx_pay_orders 表（请确认已执行 0012_vip_membership_wxpay.sql 迁移）'
        : ordersRes.error.message || '暂无法拉取微信支付订单';
    } else {
      state.vipPayOrders = ordersRes.data || [];
      state.vipPayOrdersError = null;
    }
    state.vipPayOrdersLoaded = true;
  } finally {
    state.vipLoadingRecords = false;
    if (shouldRender && state.route === 'vip') {
      const view = $('#view');
      if (view) renderVipView(view);
    }
  }
}

async function retryUserMetrics() {
  if (!supabase || !state.isAdmin) return;
  const { data, error } = await supabase.rpc('get_admin_user_metrics', { p_days: 14 });
  if (error) {
    state.userMetricsError = error.message || '暂无法拉取用户增长与活跃统计';
    toast(`用户统计拉取失败：${state.userMetricsError}`);
  } else {
    state.userMetrics = data || null;
    state.userMetricsError = null;
    toast('已刷新用户增长与活跃指标');
  }
  renderApp();
}

/* ---------------- 上传至阿里云 OSS（经 FC 3.0 鉴权签名，前端零密钥） ---------------- */
const MIME_BY_EXT = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  webm: 'video/webm',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

const VALID_MIME_RE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/;

class UploadCancelledError extends Error {
  constructor(message = '已取消上传') {
    super(message);
    this.name = 'UploadCancelledError';
    this.isCancelled = true;
  }
}

function resolveContentType(file, fallbackType = 'application/octet-stream') {
  const rawType = typeof file?.type === 'string' ? file.type.split(';')[0].trim().toLowerCase() : '';
  const normalizedRaw =
    rawType === 'video/x-m4v'
      ? 'video/mp4'
      : rawType === 'audio/mp3'
        ? 'audio/mpeg'
        : rawType;
  if (normalizedRaw && normalizedRaw !== 'application/octet-stream' && VALID_MIME_RE.test(normalizedRaw)) {
    return normalizedRaw;
  }
  const name = String(file?.name || '').trim().toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = name.slice(dotIdx + 1);
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  }
  if (normalizedRaw && VALID_MIME_RE.test(normalizedRaw)) {
    return normalizedRaw;
  }
  return fallbackType;
}

async function getAdminAccessToken() {
  if (!supabase) throw new Error('Supabase 未连接，请先登录管理员账号');
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`获取管理员凭证失败：${error.message}`);
  const token = data?.session?.access_token || state.session?.access_token || '';
  if (!token) throw new Error('管理员登录状态已失效，请重新登录');
  if (data?.session) state.session = data.session;
  return token;
}

async function ossApiPost(endpoint, payload, { keepalive = false } = {}) {
  const token = await getAdminAccessToken();
  const base = (state.config?.ossApiBaseUrl || DEFAULT_OSS_API_BASE).replace(/\/+$/, '');
  const resp = await fetch(`${base}/_banpai/oss/${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    keepalive,
  });

  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }

  if (!resp.ok) {
    if (resp.status === 401) throw new Error('管理员登录凭证已过期，请刷新页面或重新登录');
    if (resp.status === 403) throw new Error('当前账号无管理员上传权限');
    const detail = data?.error || data?.message || `OSS 签名接口异常（HTTP ${resp.status}）`;
    throw new Error(detail);
  }
  return data;
}

function parseOssXmlError(text) {
  const match = String(text || '').match(/<Message>([^<]+)<\/Message>/i);
  return match ? match[1].trim() : '';
}

function xhrPut({ url, body, headers = {}, onProgress, controller }) {
  return new Promise((resolve, reject) => {
    if (controller?.cancelled) {
      reject(new UploadCancelledError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.timeout = 10 * 60 * 1000;

    for (const [k, v] of Object.entries(headers)) {
      if (v !== undefined && v !== null && v !== '') {
        xhr.setRequestHeader(k, v);
      }
    }

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          onProgress(ev.loaded, ev.total);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '';
        resolve({ status: xhr.status, etag });
      } else {
        const xmlMsg = parseOssXmlError(xhr.responseText);
        reject(new Error(`OSS 上传失败（HTTP ${xhr.status}${xmlMsg ? `：${xmlMsg}` : ''}）`));
      }
    };

    xhr.onerror = () => {
      if (controller?.cancelled) reject(new UploadCancelledError());
      else reject(new Error('网络中断或跨域受限，OSS 直传失败'));
    };

    xhr.onabort = () => {
      reject(new UploadCancelledError());
    };

    xhr.ontimeout = () => {
      reject(new Error('上传分片超时，请检查网络连接后重试'));
    };

    controller?.trackXhr(xhr);
    xhr.send(body);
  });
}

async function abortOssMultipart(key, uploadId) {
  if (!key || !uploadId) return;
  try {
    await ossApiPost('multipart/abort', { key, uploadId }, { keepalive: true });
  } catch {
    // Best-effort cleanup of incomplete multipart state
  }
}

function createUploadController() {
  let cancelled = false;
  const activeXhrs = new Set();
  const listeners = new Set();
  return {
    get cancelled() {
      return cancelled;
    },
    trackXhr(xhr) {
      activeXhrs.add(xhr);
      const cleanup = () => activeXhrs.delete(xhr);
      xhr.addEventListener('loadend', cleanup, { once: true });
      if (cancelled) {
        try {
          xhr.abort();
        } catch {
          // ignore
        }
      }
      return cleanup;
    },
    onCancel(fn) {
      if (cancelled) {
        fn();
        return () => {};
      }
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      for (const xhr of Array.from(activeXhrs)) {
        try {
          xhr.abort();
        } catch {
          // ignore
        }
      }
      activeXhrs.clear();
      for (const fn of Array.from(listeners)) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
      listeners.clear();
    },
  };
}

const activeDrawerUploads = new Map();

function beginSlotUpload(slotKey) {
  const prev = activeDrawerUploads.get(slotKey);
  if (prev) prev.cancel();
  const controller = createUploadController();
  activeDrawerUploads.set(slotKey, controller);
  const done = () => {
    if (activeDrawerUploads.get(slotKey) === controller) {
      activeDrawerUploads.delete(slotKey);
    }
  };
  return { controller, done };
}

function cancelAllDrawerUploads() {
  for (const controller of Array.from(activeDrawerUploads.values())) {
    controller.cancel();
  }
  activeDrawerUploads.clear();
}

function hasActiveDrawerUploads() {
  return activeDrawerUploads.size > 0;
}

function sleepWithCancel(ms, controller) {
  return new Promise((resolve, reject) => {
    if (controller?.cancelled) {
      reject(new UploadCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      off();
      resolve();
    }, ms);
    const off = controller
      ? controller.onCancel(() => {
          clearTimeout(timer);
          reject(new UploadCancelledError());
        })
      : () => {};
  });
}

/**
 * 统一阿里云 OSS 直传引擎：
 * - <= 10 MB：调用 /_banpai/oss/presign + XHR PUT（实时进度）
 * - > 10 MB（最大 500 MB）：调用 /_banpai/oss/multipart/* 分片直传（并发 3、单片重试 3 次、支持取消 abort）
 */
async function uploadToOss({ folder, file, fallbackContentType = 'application/octet-stream', onProgress, controller }) {
  if (!OSS_ALLOWED_FOLDERS.has(folder)) {
    throw new Error(`不支持的 OSS 目录：${folder}`);
  }
  if (!file) {
    throw new Error('未选择要上传的文件');
  }
  if (file.size <= 0) {
    throw new Error('所选文件为空（0 B），无法上传');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`文件体积 ${fmtBytes(file.size)} 超出 500MB 上限，请压缩后再上传`);
  }

  const contentType = resolveContentType(file, fallbackContentType);
  const filename = file.name || `media-${Date.now()}`;
  const totalBytes = file.size;

  const emitProgress = (info) => {
    if (typeof onProgress === 'function') {
      const loaded = Math.min(totalBytes, Math.max(0, info.loadedBytes || 0));
      const pct = totalBytes > 0 ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0;
      onProgress({
        mode: info.mode,
        stage: info.stage || 'uploading',
        loadedBytes: loaded,
        totalBytes,
        percent: pct,
        completedParts: info.completedParts || 0,
        totalParts: info.totalParts || 1,
      });
    }
  };

  // 1) 小文件（<= 10 MB）：单请求预签名 PUT
  if (totalBytes <= MULTIPART_THRESHOLD_BYTES) {
    emitProgress({ mode: 'single', stage: 'signing', loadedBytes: 0, totalParts: 1 });
    if (controller?.cancelled) throw new UploadCancelledError();

    const presign = await ossApiPost('presign', {
      folder,
      filename,
      contentType,
      size: totalBytes,
    });

    if (controller?.cancelled) throw new UploadCancelledError();

    // 严格只附带 FC /_banpai/oss/presign 返回的已签名 headers（当前仅 Content-Type），
    // 不在浏览器端私自追加 Cache-Control 等额外请求头，确保与 OSS V1 预签名和 CORS 100% 一致
    await xhrPut({
      url: presign.uploadUrl,
      body: file,
      headers: presign.headers || { 'Content-Type': contentType },
      controller,
      onProgress: (loaded) => {
        emitProgress({ mode: 'single', stage: 'uploading', loadedBytes: loaded, totalParts: 1 });
      },
    });

    emitProgress({ mode: 'single', stage: 'done', loadedBytes: totalBytes, completedParts: 1, totalParts: 1 });
    return {
      key: presign.key,
      publicUrl: presign.publicUrl,
      mode: 'single',
    };
  }

  // 2) 大文件（> 10 MB，支持最大 500 MB）：OSS 分片直传
  emitProgress({ mode: 'multipart', stage: 'init', loadedBytes: 0, completedParts: 0, totalParts: 0 });
  if (controller?.cancelled) throw new UploadCancelledError();

  const initData = await ossApiPost('multipart/init', {
    folder,
    filename,
    contentType,
    size: totalBytes,
  });

  const { uploadId, key } = initData;
  const partSize = Math.max(5 * 1024 * 1024, Number(initData.partSize) || 5 * 1024 * 1024);
  const totalParts = Math.ceil(totalBytes / partSize);
  const partLoaded = new Array(totalParts).fill(0);
  const uploadedParts = new Array(totalParts);
  let completedParts = 0;
  let abortedOnServer = false;

  const ensureAborted = async () => {
    if (abortedOnServer) return;
    abortedOnServer = true;
    await abortOssMultipart(key, uploadId);
  };

  const emitMultipartProgress = (stage = 'uploading') => {
    const sumLoaded = partLoaded.reduce((acc, n) => acc + n, 0);
    emitProgress({
      mode: 'multipart',
      stage,
      loadedBytes: sumLoaded,
      completedParts,
      totalParts,
    });
  };

  emitMultipartProgress('uploading');

  let nextIdx = 0;
  let fatalError = null;

  const uploadSinglePart = async (partIdx) => {
    const partNumber = partIdx + 1;
    const start = partIdx * partSize;
    const end = Math.min(totalBytes, start + partSize);
    // 明确设置空 MIME，确保 XHR PUT 分片不附带 Content-Type（与服务端空 contentType 签名一致）
    const chunk = file.slice(start, end, '');

    let lastErr = null;
    for (let attempt = 1; attempt <= MULTIPART_MAX_ATTEMPTS; attempt += 1) {
      if (controller?.cancelled) throw new UploadCancelledError();
      partLoaded[partIdx] = 0;
      emitMultipartProgress('uploading');

      try {
        const signed = await ossApiPost('multipart/sign-part', {
          key,
          uploadId,
          partNumber,
        });

        if (controller?.cancelled) throw new UploadCancelledError();

        const putRes = await xhrPut({
          url: signed.uploadUrl,
          body: chunk,
          headers: {},
          controller,
          onProgress: (loaded) => {
            partLoaded[partIdx] = Math.min(chunk.size, loaded);
            emitMultipartProgress('uploading');
          },
        });

        const etag = String(putRes.etag || '').trim();
        if (!etag) {
          throw new Error(`第 ${partNumber} 分片上传后未读取到 ETag（请检查 OSS CORS ExposeHeader 配置）`);
        }

        partLoaded[partIdx] = chunk.size;
        uploadedParts[partIdx] = { partNumber, etag };
        completedParts += 1;
        emitMultipartProgress('uploading');
        return;
      } catch (err) {
        if (err?.isCancelled || controller?.cancelled) {
          throw new UploadCancelledError();
        }
        lastErr = err;
        partLoaded[partIdx] = 0;
        emitMultipartProgress('uploading');
        if (attempt < MULTIPART_MAX_ATTEMPTS) {
          await sleepWithCancel(600 * attempt, controller);
        }
      }
    }
    throw lastErr || new Error(`第 ${partNumber} 分片上传失败`);
  };

  try {
    const workers = Array.from({ length: Math.min(MULTIPART_CONCURRENCY, totalParts) }, async () => {
      while (!fatalError && !controller?.cancelled) {
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= totalParts) break;
        try {
          await uploadSinglePart(idx);
        } catch (err) {
          if (!fatalError) fatalError = err;
          controller?.cancel();
          break;
        }
      }
    });

    await Promise.all(workers);

    if (controller?.cancelled && (!fatalError || fatalError.isCancelled)) {
      throw new UploadCancelledError();
    }
    if (fatalError) {
      throw fatalError;
    }

    emitMultipartProgress('completing');
    const completeRes = await ossApiPost('multipart/complete', {
      key,
      uploadId,
      parts: uploadedParts,
    });

    emitProgress({
      mode: 'multipart',
      stage: 'done',
      loadedBytes: totalBytes,
      completedParts: totalParts,
      totalParts,
    });

    return {
      key: completeRes.key || key,
      publicUrl: completeRes.publicUrl || initData.publicUrl,
      etag: completeRes.etag || '',
      mode: 'multipart',
      totalParts,
    };
  } catch (err) {
    await ensureAborted();
    throw err;
  }
}

function createProgressRenderer(statusEl, fileName, onCancel) {
  let refs = null;
  return (prog) => {
    if (!statusEl || !document.body.contains(statusEl)) return;
    if (!refs) {
      statusEl.innerHTML = `
        <div class="upload-progress-card">
          <div class="upload-progress-head">
            <span class="upload-progress-label"></span>
            <span class="upload-progress-pct num">0%</span>
          </div>
          <div class="upload-progress-track">
            <div class="upload-progress-fill"></div>
          </div>
          <div class="upload-progress-foot">
            <span class="upload-progress-bytes num">准备上传…</span>
            <button type="button" class="btn ghost sm bad upload-cancel-btn">取消上传</button>
          </div>
        </div>
      `;
      refs = {
        label: $('.upload-progress-label', statusEl),
        pct: $('.upload-progress-pct', statusEl),
        fill: $('.upload-progress-fill', statusEl),
        bytes: $('.upload-progress-bytes', statusEl),
        cancelBtn: $('.upload-cancel-btn', statusEl),
      };
      refs.cancelBtn.onclick = () => {
        refs.cancelBtn.disabled = true;
        refs.cancelBtn.textContent = '正在取消…';
        onCancel();
      };
    }

    const modeTag = prog.mode === 'multipart' ? 'OSS 分片直传' : 'OSS 直传';
    let stageText = '';
    if (prog.stage === 'init' || prog.stage === 'signing') {
      stageText = '正在签名…';
    } else if (prog.stage === 'completing') {
      stageText = '正在合并分片…';
    } else if (prog.mode === 'multipart' && prog.totalParts > 1) {
      stageText = `已完成 ${prog.completedParts}/${prog.totalParts} 片`;
    }

    refs.label.textContent = `${modeTag} · ${fileName}${stageText ? `（${stageText}）` : ''}`;
    refs.pct.textContent = `${prog.percent}%`;
    refs.fill.style.width = `${prog.percent}%`;
    refs.bytes.textContent = `${fmtBytes(prog.loadedBytes)} / ${fmtBytes(prog.totalBytes)}`;
    if (prog.stage === 'completing') {
      refs.cancelBtn.disabled = true;
    }
  };
}

function renderVideoOptimizeTip(tipEl, file) {
  if (!tipEl) return;
  if (file && file.size > VIDEO_OPTIMIZE_TIP_BYTES) {
    tipEl.innerHTML = `<div class="upload-tip-banner">优化建议：当前视频体积为 <b>${fmtBytes(file.size)}</b>（超过 50MB），仍支持直接分片上传至最大 500MB。推荐 1080p 竖屏 H.264 MP4，8–25MB 秒开最流畅；支持 .mp4 / .mov。</div>`;
  } else {
    tipEl.innerHTML = '';
  }
}

function wireDropzone(dzSel, inputSel, onFile) {
  const dz = $(dzSel);
  const input = $(inputSel);
  if (!dz || !input) return;
  ['dragenter', 'dragover'].forEach((evt) =>
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    }),
  );
  ['dragleave', 'drop'].forEach((evt) =>
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
    }),
  );
  dz.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) onFile(file);
  });
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) onFile(file);
    input.value = '';
  };
}

function readAudioDurationSec(file, timeoutMs = AUDIO_DURATION_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let settled = false;
    let timerId = null;

    const finish = (sec) => {
      if (settled) return;
      settled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      audio.onloadedmetadata = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // ignore cleanup errors on detached audio element
      }
      URL.revokeObjectURL(url);
      resolve(sec);
    };

    const safeTimeout = Math.max(200, Number(timeoutMs) || AUDIO_DURATION_TIMEOUT_MS);
    timerId = setTimeout(() => finish(0), safeTimeout);

    audio.onloadedmetadata = () => {
      const sec = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : 0;
      finish(sec);
    };
    audio.onerror = () => {
      finish(0);
    };
    audio.src = url;
  });
}

function deriveFrameBaseName(rawNameOrUrl, fallback = 'video') {
  let token = String(rawNameOrUrl || '').trim();
  if (/^https?:\/\//i.test(token)) {
    try {
      const pathname = new URL(token).pathname;
      token = pathname.slice(pathname.lastIndexOf('/') + 1);
    } catch {
      // ignore invalid URL
    }
  }
  token = token.replace(/\.[^.]+$/, '');
  token = token
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 60);
  return token || fallback;
}

function captureFrameFromVideoElement({ src, isRemote = false, seekSec = 0.05, maxHeight = 1280, quality = 0.86, timeoutMs = 12000 }) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.preload = 'auto';
    if (isRemote) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    let seekAttempted = false;
    const cleanup = () => {
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore cleanup error
      }
    };
    const succeed = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(result);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err || '无法提取视频首帧')));
    };

    const timer = setTimeout(() => {
      fail(new Error('提取视频首帧超时，请检查视频编码（推荐 H.264 MP4）或网络连接'));
    }, timeoutMs);

    const drawCurrentFrame = () => {
      try {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h) {
          fail(new Error('浏览器未能解码该视频画面（请确认使用 H.264 MP4 编码）'));
          return;
        }
        const scale = h > maxHeight ? maxHeight / h : 1;
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fail(new Error('无法创建 Canvas 2D 上下文'));
          return;
        }
        ctx.drawImage(video, 0, 0, cw, ch);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size <= 0) {
              fail(new Error('视频首帧导出 JPEG 失败'));
              return;
            }
            succeed({ blob, width: cw, height: ch });
          },
          'image/jpeg',
          quality,
        );
      } catch (err) {
        if (err?.name === 'SecurityError') {
          fail(new Error('视频域名未允许跨域读取（CORS），无法从远程 URL 截帧'));
        } else {
          fail(err);
        }
      }
    };

    const captureWhenReady = () => {
      if (video.readyState >= 2) {
        drawCurrentFrame();
      } else {
        video.addEventListener('canplay', drawCurrentFrame, { once: true });
      }
    };

    video.onloadeddata = () => {
      try {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        const target = dur > 0 ? Math.min(seekSec, Math.max(0, dur - 0.02)) : seekSec;
        if (!seekAttempted && target > 0 && Math.abs(video.currentTime - target) > 0.01) {
          seekAttempted = true;
          video.currentTime = target;
          return;
        }
        captureWhenReady();
      } catch {
        captureWhenReady();
      }
    };

    video.onseeked = () => {
      captureWhenReady();
    };

    video.onerror = () => {
      fail(new Error(isRemote ? '远程视频加载或跨域读取失败，请确认视频 URL 可访问且支持 CORS' : '浏览器无法解码该视频文件'));
    };

    video.src = src;
  });
}

async function extractVideoFirstFrameBlob(source, options = {}) {
  const { seekSec = 0.05, maxHeight = 1280, quality = 0.86, timeoutMs = 12000 } = options;

  if (source instanceof Blob) {
    const objectUrl = URL.createObjectURL(source);
    try {
      return await captureFrameFromVideoElement({
        src: objectUrl,
        isRemote: false,
        seekSec,
        maxHeight,
        quality,
        timeoutMs,
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  if (typeof source === 'string' && isRemoteUrl(source)) {
    const trimmed = source.trim();
    const hasSignedQuery = /[?&](Signature|Expires|OSSAccessKeyId)=/i.test(trimmed);
    const corsSafeUrl = hasSignedQuery
      ? trimmed
      : `${trimmed}${trimmed.includes('?') ? '&' : '?'}_frame_cb=${Date.now()}`;

    try {
      return await captureFrameFromVideoElement({
        src: corsSafeUrl,
        isRemote: true,
        seekSec,
        maxHeight,
        quality,
        timeoutMs,
      });
    } catch (directErr) {
      // 兜底：部分 CDN / 浏览器缓存可能干扰带 crossOrigin 的直连 <video>，改用 CORS fetch 转本地 Blob 再抽帧
      try {
        const resp = await fetch(trimmed, { mode: 'cors', cache: 'no-store' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          return await captureFrameFromVideoElement({
            src: objectUrl,
            isRemote: false,
            seekSec,
            maxHeight,
            quality,
            timeoutMs,
          });
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      } catch {
        throw directErr;
      }
    }
  }

  throw new Error('无效的视频来源，请上传本地视频或提供 https:// 视频地址');
}

async function uploadVideoFrameCover({ source, baseName, controller, seekSec = 0.05, maxHeight = 1280, quality = 0.86 }) {
  const frame = await extractVideoFirstFrameBlob(source, { seekSec, maxHeight, quality });
  if (controller?.cancelled) throw new UploadCancelledError();
  const safeBase = deriveFrameBaseName(baseName, 'video');
  const frameFile = new File([frame.blob], `${safeBase}-frame1.jpg`, { type: 'image/jpeg' });
  const uploadRes = await uploadToOss({
    folder: 'covers',
    file: frameFile,
    fallbackContentType: 'image/jpeg',
    controller,
  });
  return {
    publicUrl: uploadRes.publicUrl,
    key: uploadRes.key,
    width: frame.width,
    height: frame.height,
    size: frame.blob.size,
  };
}

async function extractVideoPosterBlob(file) {
  try {
    const frame = await extractVideoFirstFrameBlob(file, {
      seekSec: 0.05,
      maxHeight: 1280,
      quality: 0.86,
      timeoutMs: 8000,
    });
    return frame.blob;
  } catch {
    return null;
  }
}

function openVideoLightbox(v) {
  const modal = $('#modal');
  const mask = $('#modal-mask');
  const slotText = v.slot === 'act3_preview' ? '第 3 幕 · 实拍氛围画报' : '第 2 幕 · 自然声景轮播';
  modal.innerHTML = `
    <h3>${esc(v.title || '引导视频预览')}</h3>
    <p style="margin-bottom:12px">${esc(slotText)}${v.subtitle ? ` · ${esc(v.subtitle)}` : ''} · 轮播 ${v.duration_sec || 5} 秒</p>
    <div class="video-lightbox-box">
      <video src="${esc(v.video_url)}" ${isRemoteUrl(v.poster_url) ? `poster="${esc(v.poster_url)}"` : ''} controls autoplay loop muted playsinline></video>
    </div>
    <div class="modal-foot">
      <button class="btn primary" type="button" id="modal-close-vid">关闭预览</button>
    </div>
  `;
  const close = () => {
    const vid = $('video', modal);
    if (vid) vid.pause();
    modal.classList.remove('open');
    mask.classList.remove('open');
  };
  modal.classList.add('open');
  mask.classList.add('open');
  $('#modal-close-vid').onclick = close;
  mask.onclick = close;
}

/* ---------------- 抽屉 & 弹窗控制 ---------------- */
function openDrawer(title, bodyHtml, footerHtml) {
  cancelAllDrawerUploads();
  const drawer = $('#drawer');
  const mask = $('#mask');
  drawer.innerHTML = `
    <header>
      <h3>${esc(title)}</h3>
      <button class="btn ghost sm" type="button" id="drawer-close" aria-label="关闭抽屉">${ic('x', 18)}</button>
    </header>
    <div class="body">${bodyHtml}</div>
    <footer>${footerHtml}</footer>
  `;
  drawer.classList.add('open');
  mask.classList.add('open');
  $('#drawer-close').onclick = closeDrawer;
  mask.onclick = closeDrawer;
}

function closeDrawer() {
  cancelAllDrawerUploads();
  $('#drawer').classList.remove('open');
  $('#mask').classList.remove('open');
}

function openConfirm({ title, message, confirmLabel = '确认删除', danger = true, onConfirm }) {
  const modal = $('#modal');
  const mask = $('#modal-mask');
  modal.innerHTML = `
    <h3>${esc(title)}</h3>
    <p>${esc(message)}</p>
    <div class="modal-foot">
      <button class="btn" type="button" id="modal-cancel">取消</button>
      <button class="btn ${danger ? 'accent' : 'primary'}" type="button" id="modal-ok">${esc(confirmLabel)}</button>
    </div>
  `;
  const close = () => {
    modal.classList.remove('open');
    mask.classList.remove('open');
  };
  modal.classList.add('open');
  mask.classList.add('open');
  $('#modal-cancel').onclick = close;
  mask.onclick = close;
  $('#modal-ok').onclick = async () => {
    const btn = $('#modal-ok');
    btn.disabled = true;
    btn.textContent = '处理中…';
    try {
      await onConfirm();
      close();
    } catch (err) {
      toast(err.message || '操作失败');
      btn.disabled = false;
      btn.textContent = confirmLabel;
    }
  };
}

function openConfigDrawer() {
  const cfg = getEffectiveConfig();
  openDrawer(
    'Supabase 连接配置',
    `
      <div class="auth-alert info">
        仅需填写项目 URL 与公开的 <b>Publishable Key / Anon Key</b>，配置保存在当前浏览器 <code>localStorage</code>。切勿填写 <code>service_role</code> 或 <code>sb_secret_*</code> 私钥。
      </div>
      <div class="form-row">
        <label>Supabase Project URL</label>
        <input type="url" id="cfg-url" value="${esc(cfg.url)}" placeholder="https://fbxmpgwoazeqyjhebyja.supabase.co" />
      </div>
      <div class="form-row">
        <label>Publishable Key (Anon Key)</label>
        <input type="text" id="cfg-key" value="${esc(cfg.anonKey)}" placeholder="sb_publishable_..." />
      </div>
      <div class="muted" style="font-size:12px">当前配置来源：${esc(cfg.source)} · OSS 签名服务：<code>${esc(cfg.ossApiBaseUrl)}</code></div>
    `,
    `
      <button class="btn ghost" type="button" id="cfg-reset">恢复默认文件配置</button>
      <button class="btn" type="button" id="cfg-cancel">取消</button>
      <button class="btn primary" type="button" id="cfg-save">保存并重新连接</button>
    `,
  );

  $('#cfg-cancel').onclick = closeDrawer;
  $('#cfg-reset').onclick = () => {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
    closeDrawer();
    toast('已清除浏览器自定义配置');
    bootstrap();
  };
  $('#cfg-save').onclick = () => {
    try {
      saveLocalConfig($('#cfg-url').value, $('#cfg-key').value);
      closeDrawer();
      toast('Supabase 配置已保存');
      bootstrap();
    } catch (err) {
      toast(err.message);
    }
  };
}

/* ---------------- 缩略图工具 ---------------- */
function renderThumb(url, label = '音', bg = '') {
  if (isRemoteUrl(url)) {
    return `<img class="thumb" src="${esc(url)}" alt="" loading="lazy" />`;
  }
  const char = (label || '音').trim().slice(0, 1);
  const style = bg ? `background:linear-gradient(135deg, ${esc(bg)}55 0%, ${esc(bg)}cc 100%)` : '';
  return `<div class="thumb-placeholder" style="${style}" title="本地内置资源">${esc(char)}</div>`;
}

function getResilientSceneCatalog(extraSceneIds = []) {
  const seen = new Set();
  const catalog = [];

  for (const s of state.scenes) {
    const id = String(s?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    catalog.push({
      id,
      name: String(s?.name || '').trim() || id,
      theme_color: s?.theme_color || '#C8DFD8',
    });
  }

  for (const s of BUILTIN_SCENES) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    catalog.push({
      id: s.id,
      name: s.name,
      theme_color: s.theme_color,
    });
  }

  for (const rawId of extraSceneIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    catalog.push({
      id,
      name: id,
      theme_color: '#C8DFD8',
    });
  }

  return catalog;
}

function sceneNameById(sceneId) {
  if (!sceneId) return '未分配';
  return (
    state.scenes.find((s) => s.id === sceneId)?.name ||
    BUILTIN_SCENES.find((s) => s.id === sceneId)?.name ||
    sceneId
  );
}

function sceneColorById(sceneId) {
  return (
    state.scenes.find((s) => s.id === sceneId)?.theme_color ||
    BUILTIN_SCENES.find((s) => s.id === sceneId)?.theme_color ||
    '#C8DFD8'
  );
}

function isHttpsUrl(url) {
  return typeof url === 'string' && /^https:\/\/.+/i.test(url.trim());
}

/* ---------------- 视图 1：登录 / 非管理员提示 ---------------- */
function renderAuthPage() {
  const root = $('#root');
  const cfg = state.config;

  if (!cfg.valid) {
    root.innerHTML = `
      <div class="auth-page">
        <div class="auth-card">
          <div class="auth-brand">
            <div class="brand-orb"></div>
            <div>
              <h1>半拍</h1>
              <small>Supabase 运营后台 · 首次配置</small>
            </div>
          </div>
          <div class="auth-alert warn">
            未检测到有效的 Supabase 配置。请填写项目的公开 URL 与 Publishable Key，或复制 <code>admin/config.example.js</code> 为 <code>admin/config.local.js</code>。
          </div>
          <form id="setup-form" style="display:grid;gap:14px">
            <div class="form-row">
              <label>Supabase Project URL</label>
              <input type="url" id="setup-url" value="${esc(cfg.url || 'https://fbxmpgwoazeqyjhebyja.supabase.co')}" required />
            </div>
            <div class="form-row">
              <label>Publishable Key (Anon Key)</label>
              <input type="text" id="setup-key" value="${esc(cfg.anonKey)}" placeholder="sb_publishable_..." required />
            </div>
            <button class="btn primary full" type="submit">保存配置并进入登录</button>
          </form>
        </div>
      </div>
    `;
    $('#setup-form').onsubmit = (e) => {
      e.preventDefault();
      try {
        saveLocalConfig($('#setup-url').value, $('#setup-key').value);
        toast('配置已保存，正在连接 Supabase…');
        bootstrap();
      } catch (err) {
        toast(err.message);
      }
    };
    return;
  }

  const alertHtml = state.authMessage
    ? `<div class="auth-alert ${esc(state.authMessage.type)}">${esc(state.authMessage.text)}</div>`
    : '';

  root.innerHTML = `
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <div class="brand-orb"></div>
          <div>
            <h1>半拍</h1>
            <small>内容与氛围视频运营后台 · V3</small>
          </div>
        </div>

        <div class="auth-tabs" role="tablist">
          <button type="button" class="${state.authTab === 'login' ? 'on' : ''}" data-auth-tab="login">管理员登录</button>
          <button type="button" class="${state.authTab === 'signup' ? 'on' : ''}" data-auth-tab="signup">注册账号</button>
        </div>

        ${alertHtml}

        <form id="auth-form" style="display:grid;gap:14px">
          <div class="form-row">
            <label>管理员邮箱</label>
            <input type="email" id="auth-email" placeholder="admin@banpai.app" autocomplete="email" required />
          </div>
          <div class="form-row">
            <label>密码</label>
            <input type="password" id="auth-password" placeholder="${state.authTab === 'signup' ? '至少 6 位密码' : '输入登录密码'}" autocomplete="${state.authTab === 'signup' ? 'new-password' : 'current-password'}" minlength="6" required />
          </div>
          ${
            state.authTab === 'signup'
              ? '<div class="muted" style="font-size:12px;line-height:1.6">注册成功后，系统会提示一条赋权 SQL，在 Supabase SQL Editor 执行一次即可获得管理员权限。</div>'
              : ''
          }
          <button class="btn primary full" type="submit" ${state.authLoading ? 'disabled' : ''}>
            ${state.authLoading ? '正在验证…' : state.authTab === 'login' ? '登录运营后台' : '注册并检查权限'}
          </button>
        </form>

        <div class="auth-footer">
          <span title="${esc(cfg.url)}">已连接：${esc(cfg.url.replace(/^https:\/\//, '').split('.')[0])}</span>
          <button type="button" class="link-btn" id="btn-open-cfg">更改连接配置</button>
        </div>
      </div>
    </div>
  `;

  $$('[data-auth-tab]').forEach((btn) => {
    btn.onclick = () => {
      state.authTab = btn.dataset.authTab;
      state.authMessage = null;
      renderAuthPage();
    };
  });

  $('#btn-open-cfg').onclick = openConfigDrawer;

  $('#auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = $('#auth-email').value.trim();
    const password = $('#auth-password').value;
    state.authLoading = true;
    state.authMessage = null;
    renderAuthPage();
    $('#auth-email').value = email;

    try {
      if (state.authTab === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        state.session = data.session;
        await checkAdminStatus();
        state.authLoading = false;
        if (state.isAdmin) {
          await fetchAllData();
        } else {
          renderApp();
        }
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        state.authLoading = false;
        if (data.session) {
          state.session = data.session;
          await checkAdminStatus();
          renderApp();
        } else {
          state.authTab = 'login';
          state.authMessage = {
            type: 'good',
            text: `账号 ${email} 已提交注册。如项目开启了邮箱验证，请先点击确认邮件后再登录，并在 Supabase SQL Editor 赋予管理员权限。`,
          };
          renderAuthPage();
        }
      }
    } catch (err) {
      state.authLoading = false;
      state.authMessage = { type: 'error', text: err.message || '认证失败，请检查邮箱与密码' };
      renderAuthPage();
      $('#auth-email').value = email;
    }
  };
}

function renderNonAdminGate() {
  const email = state.session?.user?.email || 'your-email@example.com';
  const sql = `update public.profiles\nset is_admin = true\nwhere id = (select id from auth.users where email = '${email}');`;

  $('#root').innerHTML = `
    <div class="auth-page">
      <div class="auth-card wide">
        <div class="auth-brand">
          <div class="brand-orb"></div>
          <div>
            <h1>当前账号非管理员</h1>
            <small>已安全拦截管理台写权限 · RLS 已生效</small>
          </div>
        </div>

        <div class="auth-alert warn">
          当前已登录账号 <b>${esc(email)}</b> 尚未授予 <code>profiles.is_admin = true</code> 权限。为保障线上曲库与存储桶安全，只有管理员账号才能进入后台读写数据。
        </div>

        <div style="font-size:13px;color:var(--ink-2)">
          请在 Supabase Dashboard → <b>SQL Editor</b> 中执行以下一行 SQL 完成赋权：
        </div>
        <pre class="sql-box" id="grant-sql">${esc(sql)}</pre>

        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn primary" id="btn-copy-sql">${ic('copy', 15)} 复制赋权 SQL</button>
          <button type="button" class="btn" id="btn-recheck">${ic('refresh', 15)} 我已赋权，重新校验</button>
          <button type="button" class="btn ghost" id="btn-signout-gate">${ic('logout', 15)} 退出登录</button>
        </div>

        <div class="auth-footer">
          <span>项目：${esc(state.config.url)}</span>
          <button type="button" class="link-btn" id="btn-cfg-gate">连接设置</button>
        </div>
      </div>
    </div>
  `;

  $('#btn-copy-sql').onclick = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      toast('赋权 SQL 已复制到剪贴板');
    } catch {
      toast('请手动选中上方 SQL 复制');
    }
  };

  $('#btn-recheck').onclick = async () => {
    const ok = await checkAdminStatus();
    if (ok) {
      toast('管理员权限已生效，欢迎回来');
      await fetchAllData();
    } else {
      toast('仍未检测到 is_admin = true，请确认 SQL 已执行成功');
    }
  };

  $('#btn-signout-gate').onclick = handleSignOut;
  $('#btn-cfg-gate').onclick = openConfigDrawer;
}

async function handleSignOut() {
  if (supabase) await supabase.auth.signOut();
  state.session = null;
  state.profile = null;
  state.isAdmin = false;
  state.userMetrics = null;
  state.userMetricsError = null;
  state.authMessage = { type: 'info', text: '已安全退出登录' };
  renderApp();
}

/* ---------------- 主工作台骨架 ---------------- */
function renderWorkspace() {
  const cur = ROUTE_TITLES[state.route] ? state.route : 'dashboard';
  const [group, title] = ROUTE_TITLES[cur];
  const email = state.session?.user?.email || '';
  const nick = state.profile?.nickname || email.split('@')[0] || '管理员';
  const pendingDiaries = state.diaries.filter((d) => d.moderation_status === 'pending').length;
  const pendingReports = state.reports.filter((r) => r.status === 'pending').length;
  const activeOnboardingCount = state.onboardingVideos.filter((v) => v.is_active).length;
  const activeAmbientCount = state.ambientSounds.filter((a) => a.is_active).length;
  const activeCombosCount = state.recommendedCombos.filter((c) => c.is_active).length;
  const vipTrackCount = state.tracks.filter((t) => !isTrackFree(t)).length;
  const vipAmbientCount = state.ambientSounds.filter((a) => !isAmbientFree(a)).length;
  const totalVipItemCount = vipTrackCount + vipAmbientCount;

  const navHtml = ROUTES.map(
    (g) => `
      <div class="nav-group">
        <span>${esc(g.group)}</span>
        ${g.items
          .map(([key, label, icon]) => {
            let badge = '';
            if (key === 'ambient') badge = `<span class="count">${activeAmbientCount}</span>`;
            if (key === 'combos') badge = `<span class="count">${activeCombosCount}</span>`;
            if (key === 'tracks') badge = `<span class="count">${state.tracks.length}</span>`;
            if (key === 'onboarding') badge = `<span class="count">${activeOnboardingCount}</span>`;
            if (key === 'vip') {
              const vipLabel = !state.vipSettings.weapp_billing_enabled
                ? '提审隐藏'
                : state.vipSettings.enabled
                  ? totalVipItemCount > 0
                    ? `VIP ${totalVipItemCount}`
                    : '收款中'
                  : '已关闭';
              badge = `<span class="count">${vipLabel}</span>`;
            }
            if (key === 'diary' && pendingDiaries + pendingReports > 0) {
              badge = `<span class="count">${pendingDiaries + pendingReports}</span>`;
            }
            return `<a href="#/${key}" class="${key === cur ? 'on' : ''}" data-route="${key}">${ic(icon, 16)}<span>${esc(label)}</span>${badge}</a>`;
          })
          .join('')}
      </div>
    `,
  ).join('');

  $('#root').innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand">
          <div class="brand-orb" aria-hidden="true"></div>
          <div>
            <b>半拍</b>
            <small>Supabase 运营后台</small>
          </div>
        </div>
        <nav class="nav" aria-label="主导航">${navHtml}</nav>
        <div class="side-foot">
          <div class="env-pill"><span class="dot"></span> 线上已直连</div>
          <div class="muted" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(state.config.url)}">
            ${esc(state.config.url.replace(/^https:\/\//, ''))}
          </div>
          <div style="margin-top:8px;display:flex;gap:12px">
            <button type="button" class="link-btn" id="side-cfg">连接配置</button>
            <button type="button" class="link-btn" id="side-logout">退出登录</button>
          </div>
          <div style="margin-top:8px;display:flex;gap:12px;font-size:11.5px">
            <a class="link-btn" href="./privacy.html" target="_blank" rel="noopener">隐私政策</a>
            <a class="link-btn" href="./terms.html" target="_blank" rel="noopener">用户协议</a>
          </div>
        </div>
      </aside>

      <div class="main">
        <header class="top">
          <div>
            <div class="crumb">半拍运营台 / ${esc(group)}</div>
            <h1>${esc(title)}</h1>
          </div>
          <div class="grow"></div>
          <button type="button" class="btn sm" id="btn-sync-all" ${state.loadingData ? 'disabled' : ''}>
            ${ic('refresh', 14)} ${state.loadingData ? '同步中…' : '刷新线上数据'}
          </button>
          <button type="button" class="btn primary sm" id="btn-quick-new-track">
            ${ic('plus', 14)} 新增曲目
          </button>
          <div class="account-chip" title="${esc(email)}">
            <div class="account-avatar">${esc(nick.slice(0, 1).toUpperCase())}</div>
            <div>
              <div style="font-weight:500;line-height:1.2">${esc(nick)}</div>
              <div class="muted" style="font-size:11px;line-height:1.2">管理员</div>
            </div>
          </div>
        </header>

        <main class="content" id="view" tabindex="-1"></main>
      </div>
    </div>
  `;

  $$('[data-route]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      const target = a.dataset.route;
      location.hash = `#/${target}`;
      state.route = target;
      renderWorkspace();
    };
  });

  $('#side-cfg').onclick = openConfigDrawer;
  $('#side-logout').onclick = handleSignOut;
  $('#btn-sync-all').onclick = () => fetchAllData(true);
  $('#btn-quick-new-track').onclick = () => openTrackDrawer(null);

  const view = $('#view');
  if (cur === 'dashboard') renderDashboard(view);
  else if (cur === 'ambient') renderAmbientView(view);
  else if (cur === 'combos') renderCombosView(view);
  else if (cur === 'tracks') renderTracksView(view);
  else if (cur === 'onboarding') renderOnboardingView(view);
  else if (cur === 'scenes') renderScenesView(view);
  else if (cur === 'playlists') renderPlaylistsView(view);
  else if (cur === 'quotes') renderQuotesView(view);
  else if (cur === 'vip') {
    renderVipView(view);
    if (!state.vipRedeemCodesLoaded && !state.vipLoadingRecords) {
      fetchVipRecords(false, true);
    }
  }
  else if (cur === 'diary') renderDiaryView(view);
}

/* ---------------- 页面 1：数据概览 ---------------- */
function formatShortDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}/${parts[2]}`;
}

function computeNiceMax(rawMax) {
  const n = Math.max(1, Number(rawMax) || 0);
  if (n <= 4) return 4;
  if (n <= 8) return 8;
  const exp = Math.pow(10, Math.floor(Math.log10(n)));
  const frac = n / exp;
  const niceFrac = frac <= 1.2 ? 1.2 : frac <= 1.5 ? 1.5 : frac <= 2 ? 2 : frac <= 3 ? 3 : frac <= 4 ? 4 : frac <= 5 ? 5 : frac <= 8 ? 8 : 10;
  return Math.ceil(niceFrac * exp);
}

function renderTrendChartHtml(metrics) {
  const series = Array.isArray(metrics?.daily_series) ? metrics.daily_series : [];
  if (!series.length) {
    return '<div class="analytics-empty">暂无近 14 日活跃与新增趋势记录</div>';
  }

  const width = 760;
  const height = 228;
  const pad = { top: 20, right: 18, bottom: 34, left: 40 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const rawMax = Math.max(
    1,
    ...series.map((d) => Math.max(Number(d.dau) || 0, Number(d.new_users) || 0)),
  );
  const yMax = computeNiceMax(rawMax);
  const ySteps = 4;

  const n = series.length;
  const slotW = plotW / n;
  const barW = Math.min(20, Math.max(8, slotW * 0.36));

  const xAt = (i) => pad.left + slotW * (i + 0.5);
  const yAt = (val) => pad.top + plotH - (Math.max(0, Number(val) || 0) / yMax) * plotH;

  const gridLines = [];
  for (let s = 0; s <= ySteps; s += 1) {
    const val = (yMax / ySteps) * s;
    const y = yAt(val);
    const label = Number.isInteger(val) ? String(val) : val.toFixed(1);
    gridLines.push(`
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" class="chart-grid-line ${s === 0 ? 'base' : ''}" />
      <text x="${pad.left - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" class="chart-axis-y">${label}</text>
    `);
  }

  const dauPoints = series.map((d, i) => ({
    x: xAt(i),
    y: yAt(d.dau),
    dau: Number(d.dau) || 0,
    newUsers: Number(d.new_users) || 0,
    date: d.date,
    short: formatShortDate(d.date),
  }));

  const linePath = dauPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const baseY = yAt(0);
  const areaPath = `${linePath} L ${dauPoints[dauPoints.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${dauPoints[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;

  const barsHtml = dauPoints
    .map((pt, i) => {
      const topY = yAt(pt.newUsers);
      const h = Math.max(pt.newUsers > 0 ? 3 : 0, baseY - topY);
      const x = pt.x - barW / 2;
      const y = baseY - h;
      return `
        <rect
          class="chart-bar"
          data-idx="${i}"
          x="${x.toFixed(1)}"
          y="${y.toFixed(1)}"
          width="${barW.toFixed(1)}"
          height="${h.toFixed(1)}"
          rx="4"
        >
          <title>${esc(pt.date)} · 新增用户 ${pt.newUsers} · 日活 DAU ${pt.dau}</title>
        </rect>
      `;
    })
    .join('');

  const dotsHtml = dauPoints
    .map(
      (pt, i) => `
      <circle class="chart-dot" data-idx="${i}" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.6">
        <title>${esc(pt.date)} · 日活 DAU ${pt.dau} · 新增用户 ${pt.newUsers}</title>
      </circle>
    `,
    )
    .join('');

  const xLabelsHtml = dauPoints
    .map((pt, i) => {
      const isLast = i === dauPoints.length - 1;
      const showLabel = n <= 16 || i % Math.ceil(n / 12) === 0 || isLast;
      if (!showLabel) return '';
      return `
        <text
          x="${pt.x.toFixed(1)}"
          y="${height - 10}"
          text-anchor="middle"
          class="chart-axis-x ${isLast ? 'today' : ''}"
        >${isLast ? '今日' : esc(pt.short)}</text>
      `;
    })
    .join('');

  const hitTargetsHtml = dauPoints
    .map((pt, i) => {
      const x = pad.left + slotW * i;
      const isLast = i === dauPoints.length - 1;
      return `
        <rect
          class="chart-hit"
          data-chart-idx="${i}"
          data-date="${esc(pt.date)}"
          data-dau="${pt.dau}"
          data-new="${pt.newUsers}"
          data-today="${isLast ? '1' : '0'}"
          data-x-pct="${((pt.x / width) * 100).toFixed(2)}"
          x="${x.toFixed(1)}"
          y="${pad.top}"
          width="${slotW.toFixed(1)}"
          height="${plotH.toFixed(1)}"
          tabindex="0"
          role="button"
          aria-label="${esc(pt.date)}，日活 ${pt.dau} 人，新增 ${pt.newUsers} 人"
        />
      `;
    })
    .join('');

  return `
    <div class="analytics-chart-stage" id="analytics-chart-stage">
      <svg class="analytics-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="近 14 日新增用户与日活 DAU 趋势图">
        <defs>
          <linearGradient id="banpaiDauArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#18191c" stop-opacity="0.11" />
            <stop offset="100%" stop-color="#18191c" stop-opacity="0.005" />
          </linearGradient>
        </defs>
        ${gridLines.join('')}
        <line id="chart-hover-guide" class="chart-hover-guide" x1="0" y1="${pad.top}" x2="0" y2="${baseY.toFixed(1)}" />
        <path d="${areaPath}" fill="url(#banpaiDauArea)" />
        ${barsHtml}
        <path d="${linePath}" class="chart-line" />
        ${dotsHtml}
        ${xLabelsHtml}
        ${hitTargetsHtml}
      </svg>
      <div class="chart-tooltip" id="analytics-chart-tooltip" aria-hidden="true"></div>
    </div>
  `;
}

function renderUserGrowthSection() {
  const m = state.userMetrics;
  const err = state.userMetricsError;
  const tzLabel = m?.timezone || 'Asia/Shanghai';
  const genTime = m?.generated_at ? fmtDateTime(m.generated_at) : '';

  if (!m && err) {
    return `
      <section class="analytics-section" aria-label="用户增长与活跃">
        <div class="section-head">
          <div class="section-head-left">
            <h2>用户增长与活跃</h2>
            <span class="pill">UTC+8 · ${esc(tzLabel)}</span>
          </div>
          <span class="pill warn">统计接口暂不可用</span>
        </div>
        <div class="card analytics-fallback">
          <div>
            <b>未能获取线上用户增长指标</b>
            <p>${esc(err)}。请确认已在 Supabase 执行迁移 <code>0006_admin_analytics_metrics.sql</code>，或稍后重试。</p>
          </div>
          <button type="button" class="btn sm primary" id="btn-retry-metrics">${ic('refresh', 14)} 重试拉取</button>
        </div>
      </section>
    `;
  }

  if (!m) {
    return `
      <section class="analytics-section" aria-label="用户增长与活跃">
        <div class="section-head">
          <div class="section-head-left">
            <h2>用户增长与活跃</h2>
            <span class="pill">UTC+8 · Asia/Shanghai</span>
          </div>
          <span class="muted" style="font-size:12px">正在同步用户指标…</span>
        </div>
        <div class="grid g-4">
          <div class="card kpi kpi-user"><div class="label"><span>累计注册用户</span>${ic('users', 15)}</div><div class="value num">—</div><div class="meta">正在加载…</div></div>
          <div class="card kpi kpi-user"><div class="label"><span>今日新增用户</span>${ic('userPlus', 15)}</div><div class="value num">—</div><div class="meta">正在加载…</div></div>
          <div class="card kpi kpi-user"><div class="label"><span>日活 DAU</span>${ic('activity', 15)}</div><div class="value num">—</div><div class="meta">正在加载…</div></div>
          <div class="card kpi kpi-user"><div class="label"><span>月活 MAU</span>${ic('spark', 15)}</div><div class="value num">—</div><div class="meta">正在加载…</div></div>
        </div>
      </section>
    `;
  }

  const totalUsers = Number(m.total_users) || 0;
  const newToday = Number(m.new_users_today) || 0;
  const newYesterday = Number(m.new_users_yesterday) || 0;
  const new7d = Number(m.new_users_7d) || 0;
  const new30d = Number(m.new_users_30d) || 0;
  const dauToday = Number(m.dau_today) || 0;
  const dauYesterday = Number(m.dau_yesterday) || 0;
  const wau7d = Number(m.wau_7d) || 0;
  const mau30d = Number(m.mau_30d) || 0;
  const stickiness = Number(m.dau_mau_ratio ?? 0);

  const newDelta = newToday - newYesterday;
  const deltaClass = newDelta > 0 ? 'good' : newDelta < 0 ? 'bad' : '';
  const deltaText = newDelta > 0 ? `较昨日 +${newDelta}` : newDelta < 0 ? `较昨日 ${newDelta}` : '与昨日持平';

  const seriesDays = Array.isArray(m.daily_series) ? m.daily_series.length : 14;

  return `
    <section class="analytics-section" aria-label="用户增长与活跃">
      <div class="section-head">
        <div class="section-head-left">
          <h2>用户增长与活跃</h2>
          <span class="pill">UTC+8 · ${esc(tzLabel)}</span>
          ${err ? `<span class="pill warn" title="${esc(err)}">最近刷新失败，显示上次快照</span>` : ''}
        </div>
        <div class="section-head-right">
          ${genTime ? `<span class="muted num" style="font-size:12px">实时口径 · 更新于 ${esc(genTime)}</span>` : ''}
        </div>
      </div>

      <div class="grid g-4">
        <div class="card kpi kpi-user">
          <div class="label"><span>累计注册用户</span>${ic('users', 15)}</div>
          <div class="value num">${fmtCount(totalUsers)}</div>
          <div class="meta num">近 7 日 +${fmtCount(new7d)} · 近 30 日 +${fmtCount(new30d)}</div>
        </div>
        <div class="card kpi kpi-user">
          <div class="label">
            <span>今日新增用户</span>
            <span class="pill ${deltaClass}">${esc(deltaText)}</span>
          </div>
          <div class="value num">${fmtCount(newToday)}</div>
          <div class="meta num">昨日新增 ${fmtCount(newYesterday)} · 近 7 日累计 ${fmtCount(new7d)}</div>
        </div>
        <div class="card kpi kpi-user">
          <div class="label"><span>日活 DAU</span>${ic('activity', 15)}</div>
          <div class="value num">${fmtCount(dauToday)}</div>
          <div class="meta num">昨日 DAU ${fmtCount(dauYesterday)} · 7 日 WAU ${fmtCount(wau7d)}</div>
        </div>
        <div class="card kpi kpi-user">
          <div class="label">
            <span>月活 MAU</span>
            <span class="pill coral num">粘性 ${stickiness.toFixed(1)}%</span>
          </div>
          <div class="value num">${fmtCount(mau30d)}</div>
          <div class="meta num">DAU / MAU 留存粘性 ${stickiness.toFixed(1)}%（30 日去重）</div>
        </div>
      </div>

      <div class="card analytics-chart-card mt">
        <div class="card-h analytics-chart-head">
          <div>
            <h2>近 ${seriesDays} 日活跃与新增趋势</h2>
            <span class="sub">每日去重活跃用户（DAU）折线与每日新增注册用户柱状分布</span>
          </div>
          <div class="grow"></div>
          <div class="chart-legend" aria-label="图例">
            <span class="legend-item"><i class="legend-swatch dau"></i>日活 DAU</span>
            <span class="legend-item"><i class="legend-swatch new"></i>新增用户</span>
          </div>
        </div>
        <div class="card-b" style="padding-top:12px">
          ${renderTrendChartHtml(m)}
          <div class="analytics-footnote">
            <span>口径说明：所有日期与去重窗口均基于东八区（UTC+8 / ${esc(tzLabel)}）自然日，综合账号注册、活跃心跳、听歌记录、半拍小窝与收藏行为计算。</span>
          </div>
        </div>
      </div>
    </section>
  `;
}

function bindUserGrowthInteractions(el) {
  const retryBtn = $('#btn-retry-metrics', el);
  if (retryBtn) {
    retryBtn.onclick = () => retryUserMetrics();
  }

  const stage = $('#analytics-chart-stage', el);
  const tooltip = $('#analytics-chart-tooltip', el);
  const guide = $('#chart-hover-guide', el);
  if (!stage || !tooltip) return;

  const hits = $$('.chart-hit', stage);
  const dots = $$('.chart-dot', stage);
  const bars = $$('.chart-bar', stage);

  const clearActive = () => {
    tooltip.classList.remove('show');
    tooltip.setAttribute('aria-hidden', 'true');
    if (guide) guide.classList.remove('show');
    dots.forEach((d) => d.classList.remove('active'));
    bars.forEach((b) => b.classList.remove('active'));
  };

  const showAt = (hit) => {
    const idx = Number(hit.dataset.chartIdx);
    const date = hit.dataset.date || '';
    const dau = Number(hit.dataset.dau) || 0;
    const newUsers = Number(hit.dataset.new) || 0;
    const isToday = hit.dataset.today === '1';
    const xPct = Number(hit.dataset.xPct) || 50;

    dots.forEach((d, i) => d.classList.toggle('active', i === idx));
    bars.forEach((b, i) => b.classList.toggle('active', i === idx));

    const dot = dots[idx];
    if (guide && dot) {
      const cx = dot.getAttribute('cx');
      guide.setAttribute('x1', cx);
      guide.setAttribute('x2', cx);
      guide.classList.add('show');
    }

    tooltip.innerHTML = `
      <div class="chart-tip-date num">${esc(date)}${isToday ? ' · 今日' : ''}</div>
      <div class="chart-tip-row"><span><i class="legend-swatch dau"></i>日活 DAU</span><b class="num">${dau.toLocaleString('zh-CN')}</b></div>
      <div class="chart-tip-row"><span><i class="legend-swatch new"></i>新增用户</span><b class="num">${newUsers.toLocaleString('zh-CN')}</b></div>
    `;
    const clampedPct = Math.min(88, Math.max(12, xPct));
    tooltip.style.left = `${clampedPct}%`;
    tooltip.classList.add('show');
    tooltip.setAttribute('aria-hidden', 'false');
  };

  hits.forEach((hit) => {
    hit.addEventListener('mouseenter', () => showAt(hit));
    hit.addEventListener('focus', () => showAt(hit));
    hit.addEventListener('click', () => showAt(hit));
  });
  stage.addEventListener('mouseleave', clearActive);
}

function renderDashboard(el) {
  const totalTracks = state.tracks.length;
  const videoTracks = state.tracks.filter((t) => isRemoteUrl(t.video_url)).length;
  const publishedTracks = state.tracks.filter((t) => t.is_published !== false && t.status === 'published').length;
  const featuredTracks = state.tracks.filter((t) => t.is_featured).length;
  const enabledScenes = state.scenes.filter((s) => s.is_enabled).length;
  const totalPlaylists = state.playlists.length;
  const totalDiaries = state.diaries.length;
  const pendingDiaries = state.diaries.filter((d) => d.moderation_status === 'pending').length;

  const recentTracks = [...state.tracks]
    .sort((a, b) => Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0))
    .slice(0, 6);

  const recentDiaries = state.diaries.slice(0, 4);

  el.innerHTML = `
    ${renderUserGrowthSection()}

    <div class="section-head mt-lg">
      <div class="section-head-left">
        <h2>内容库与社区</h2>
        <span class="muted" style="font-size:12px">线上曲目、白噪音库、推荐组合与半拍小窝实时概览</span>
      </div>
    </div>

    <div class="grid g-6">
      <div class="card kpi clickable" data-go="ambient">
        <div class="label"><span>白噪音库</span>${ic('waves', 15)}</div>
        <div class="value">${state.ambientSounds.filter((a) => a.is_active).length}</div>
        <div class="meta">哄睡专用 ${state.ambientSounds.filter((a) => a.category === 'baby').length} · 自然声景 ${state.ambientSounds.filter((a) => a.category === 'nature').length} · 动态视频 ${state.ambientSounds.filter((a) => isRemoteUrl(a.video_url)).length}</div>
      </div>
      <div class="card kpi clickable" data-go="combos">
        <div class="label"><span>推荐组合</span>${ic('layers', 15)}</div>
        <div class="value">${state.recommendedCombos.filter((c) => c.is_active).length}</div>
        <div class="meta">共 ${state.recommendedCombos.length} 组首页哄睡固定搭配</div>
      </div>
      <div class="card kpi clickable" data-go="tracks">
        <div class="label"><span>线上曲目总数</span>${ic('music', 15)}</div>
        <div class="value">${totalTracks}</div>
        <div class="meta">已上架 ${publishedTracks} · 氛围视频 ${videoTracks}</div>
      </div>
      <div class="card kpi clickable" data-go="scenes">
        <div class="label"><span>首页沉浸场景</span>${ic('scene', 15)}</div>
        <div class="value">${state.scenes.length}</div>
        <div class="meta">当前启用 ${enabledScenes} 个</div>
      </div>
      <div class="card kpi clickable" data-go="playlists">
        <div class="label"><span>歌单与专辑</span>${ic('playlist', 15)}</div>
        <div class="value">${totalPlaylists}</div>
        <div class="meta">官方 ${state.playlists.filter((p) => p.kind === 'official').length} · 专辑 ${state.playlists.filter((p) => p.kind === 'album').length}</div>
      </div>
      <div class="card kpi clickable" data-go="diary">
        <div class="label"><span>半拍小窝</span>${ic('diary', 15)}</div>
        <div class="value">${totalDiaries}</div>
        <div class="meta">${pendingDiaries > 0 ? `待审核 ${pendingDiaries} 条` : `公开 ${state.diaries.filter((d) => d.is_public !== false && d.visibility !== 'private').length} 条`}</div>
      </div>
    </div>

    <div class="grid g-2-1 mt">
      <section class="card">
        <div class="card-h">
          <h2>最近更新曲目</h2>
          <span class="sub">点击任意行直接进入编辑与上传氛围视频</span>
          <div class="grow"></div>
          <button type="button" class="btn sm" data-go="tracks">查看全部曲库</button>
        </div>
        <div class="card-b table-wrap">
          <table>
            <thead>
              <tr>
                <th>曲目</th>
                <th>场景</th>
                <th>媒体状态</th>
                <th>上架</th>
                <th class="r">操作</th>
              </tr>
            </thead>
            <tbody>
              ${recentTracks
                .map(
                  (t) => `
                  <tr>
                    <td>
                      <div class="cell-media">
                        ${renderThumb(t.cover_url, t.title, sceneColorById(t.scene_id))}
                        <div>
                          <b>${esc(t.title)}</b>
                          <small>${esc(t.artist)}${t.instrument ? ` · ${esc(t.instrument)}` : ''}</small>
                        </div>
                      </div>
                    </td>
                    <td><span class="pill">${esc(sceneNameById(t.scene_id))}</span></td>
                    <td>
                      <div class="badges">
                        ${isRemoteUrl(t.video_url) ? `<span class="pill dark">${ic('video', 11)} 动态视频</span>` : '<span class="pill">无视频</span>'}
                        ${t.is_featured ? '<span class="pill coral">精选</span>' : ''}
                        ${!isTrackFree(t) ? '<span class="pill warn">VIP 会员</span>' : '<span class="pill good">免费</span>'}
                      </div>
                    </td>
                    <td>
                      ${t.is_published !== false && t.status === 'published' ? '<span class="pill good">已上架</span>' : '<span class="pill">已下架</span>'}
                    </td>
                    <td class="r">
                      <button type="button" class="btn ghost sm" data-edit-track="${esc(t.id)}">${ic('edit', 14)} 编辑</button>
                    </td>
                  </tr>
                `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          <h2>最新半拍小窝</h2>
          <div class="grow"></div>
          <button type="button" class="btn sm" data-go="diary">前往管理</button>
        </div>
        <div class="card-b" style="padding-top:8px">
          ${
            recentDiaries.length
              ? recentDiaries
                  .map(
                    (d) => {
                      const isPrivate = d.is_public === false || d.visibility === 'private';
                      return `
                <div style="padding:12px 0;border-bottom:1px solid var(--line)">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                    <b style="font-size:13.5px">${esc(d.author_name)}</b>
                    <div style="display:flex;gap:6px;align-items:center">
                      <span class="pill ${isPrivate ? 'dark' : 'good'}">${isPrivate ? '私密' : '公开'}</span>
                      <span class="pill ${d.moderation_status === 'approved' ? 'good' : d.moderation_status === 'pending' ? 'warn' : 'bad'}">${esc(diaryStatusLabel(d.moderation_status))}</span>
                    </div>
                  </div>
                  <div style="margin-top:5px;font-size:13px;color:var(--ink-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(d.content)}</div>
                  <div class="muted" style="font-size:11.5px;margin-top:5px">${esc(d.topic_tag || d.mood)}${d.baby_age_label ? ` · ${esc(d.baby_age_label)}` : ''} · ${fmtDateTime(d.created_at)}</div>
                </div>
              `;
                    },
                  )
                  .join('')
              : '<div class="empty">暂无半拍小窝内容</div>'
          }
        </div>
      </section>
    </div>
  `;

  bindUserGrowthInteractions(el);

  $$('[data-go]', el).forEach((node) => {
    node.onclick = () => {
      state.route = node.dataset.go;
      location.hash = `#/${state.route}`;
      renderWorkspace();
    };
  });
  $$('[data-edit-track]', el).forEach((btn) => {
    btn.onclick = () => {
      const t = state.tracks.find((item) => item.id === btn.dataset.editTrack);
      if (t) openTrackDrawer(t);
    };
  });
}

/* ---------------- 页面 2：歌曲管理（核心模块） ---------------- */
function renderAccessTogglePillHtml(track, compact = false) {
  const free = isTrackFree(track);
  const freeLabel = compact ? '免费' : '免费畅听';
  const vipLabel = compact ? 'VIP 会员' : '会员专享 VIP';
  return `
    <div class="access-pill-seg ${compact ? 'compact' : ''}" role="group" aria-label="设置《${esc(track.title)}》收费权限">
      <button
        type="button"
        class="access-pill-btn free ${free ? 'on' : ''}"
        data-set-track-free="${esc(track.id)}"
        data-free-val="true"
        aria-pressed="${free ? 'true' : 'false'}"
        title="设为免费畅听（所有用户免费听全曲）"
      >${freeLabel}</button>
      <button
        type="button"
        class="access-pill-btn vip ${!free ? 'on' : ''}"
        data-set-track-free="${esc(track.id)}"
        data-free-val="false"
        aria-pressed="${!free ? 'true' : 'false'}"
        title="设为会员专享 VIP（非会员试听后弹开通会员）"
      >${vipLabel}</button>
    </div>
  `;
}

async function toggleTrackFreeStatus(trackId, nextIsFree, triggerBtn) {
  const track = state.tracks.find((item) => item.id === trackId);
  if (!track) return;
  const curIsFree = isTrackFree(track);
  if (curIsFree === nextIsFree) return;

  const group = triggerBtn?.closest('.access-pill-seg');
  const groupBtns = group ? $$('button', group) : triggerBtn ? [triggerBtn] : [];
  groupBtns.forEach((b) => {
    b.disabled = true;
  });

  try {
    const { error } = await supabase
      .from('tracks')
      .update({ is_free: nextIsFree, is_member_only: !nextIsFree })
      .eq('id', trackId);
    if (error) {
      if (isMissingSchemaError(error, 'is_free')) {
        toast('请先在 Supabase 执行 0012_vip_membership_wxpay.sql 迁移以启用 tracks.is_free 字段');
      } else {
        toast(`切换收费权限失败：${error.message}`);
      }
      groupBtns.forEach((b) => {
        b.disabled = false;
      });
      return;
    }
    track.is_free = nextIsFree;
    track.is_member_only = !nextIsFree;
    toast(`《${track.title}》已设为${nextIsFree ? '免费畅听' : '会员专享 VIP'}`);
    renderWorkspace();
  } catch (err) {
    toast(`切换收费权限失败：${err?.message || err}`);
    groupBtns.forEach((b) => {
      b.disabled = false;
    });
  }
}

function getFilteredTracks() {
  const kw = state.trackSearch.trim().toLowerCase();
  let list = state.tracks.filter((t) => {
    if (kw) {
      const hay = [t.title, t.subtitle, t.artist, t.instrument, ...(t.tags || [])].join(' ').toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    if (state.trackScene !== 'all' && (t.scene_id || '') !== state.trackScene) return false;
    const isPub = t.is_published !== false && t.status === 'published';
    if (state.trackPub === 'published' && !isPub) return false;
    if (state.trackPub === 'draft' && isPub) return false;
    const free = isTrackFree(t);
    if (state.trackAccess === 'free' && !free) return false;
    if (state.trackAccess === 'vip' && free) return false;
    const hasVideo = isRemoteUrl(t.video_url);
    if (state.trackVideo === 'with_video' && !hasVideo) return false;
    if (state.trackVideo === 'no_video' && hasVideo) return false;
    return true;
  });

  if (state.trackSort === 'updated_at') {
    list = [...list].sort((a, b) => Date.parse(b.updated_at || 0) - Date.parse(a.updated_at || 0));
  } else if (state.trackSort === 'play_count') {
    list = [...list].sort((a, b) => (Number(b.play_count) || 0) - (Number(a.play_count) || 0));
  } else {
    list = [...list].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }
  return list;
}

function renderReverbSettingsCardHtml(scope = 'tracks') {
  const enabled = parseReverbEnabled(state.audioReverbEnabled);
  const pct = parseReverbIntensityPercent(state.audioReverbIntensityPercent);
  const dryPct = 100 - pct;
  const info = describeReverbPreset(enabled, pct);
  const presets = [
    { val: 0, label: '0% 原声' },
    { val: 35, label: '35% 推荐' },
    { val: 65, label: '65% 空谷' },
    { val: 100, label: '100% 大厅' },
  ];

  return `
    <div class="card reverb-card ${enabled ? '' : 'is-disabled'}" id="${scope}-reverb-card">
      <div class="card-h ducking-card-head">
        <div>
          <h2>空间混响音效设置（进度条控制混响强弱）</h2>
          <div class="sub" id="${scope}-reverb-preview">${info.previewHtml}</div>
        </div>
        <div class="grow"></div>
        <span class="pill sky">全局生效 · App / 小程序实时读取</span>
      </div>
      <div class="card-b reverb-card-body">
        <div class="reverb-top-row">
          <div class="reverb-toggle-wrap">
            <button
              type="button"
              class="switch ${enabled ? 'on' : ''}"
              id="${scope}-reverb-toggle"
              role="switch"
              aria-checked="${enabled ? 'true' : 'false'}"
              aria-label="启用默认空间混响"
            ></button>
            <label for="${scope}-reverb-toggle" class="reverb-toggle-label">启用默认空间混响</label>
            <span class="pill ${enabled ? 'good' : ''}" id="${scope}-reverb-status-pill">${enabled ? '已开启' : '已关闭'}</span>
          </div>
          <div class="reverb-presets" role="group" aria-label="快捷混响档位">
            ${presets
              .map(
                (p) =>
                  `<button type="button" class="reverb-preset-btn ${pct === p.val ? 'on' : ''}" data-reverb-preset="${p.val}">${p.label}</button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="ducking-controls">
          <div class="ducking-slider-wrap">
            <div class="reverb-scale">
              <span>0%（原声无混响）</span>
              <span>推荐 35%（温润房间）</span>
              <span>65%（空谷回响）</span>
              <span>100%（静谧大厅）</span>
            </div>
            <input
              type="range"
              id="${scope}-reverb-range"
              class="ducking-range reverb-range"
              min="0"
              max="100"
              step="1"
              value="${pct}"
              aria-label="空间混响强弱进度条"
            />
            <div class="reverb-meter" aria-hidden="true">
              <div class="reverb-meter-wet" id="${scope}-reverb-meter-wet" style="width:${pct}%"></div>
              <div class="reverb-meter-dry" id="${scope}-reverb-meter-dry" style="width:${dryPct}%"></div>
              <span class="reverb-meter-tick" style="left:35%"></span>
              <span class="reverb-meter-tick" style="left:65%"></span>
            </div>
            <div class="ducking-meter-legend">
              <span>混响强弱 <b class="num" id="${scope}-reverb-wet-val">${pct}%</b> · <b id="${scope}-reverb-stage-val">${esc(info.stage)}</b></span>
              <span>原声直达 <b class="num" id="${scope}-reverb-dry-val">${dryPct}%</b></span>
            </div>
          </div>

          <div class="ducking-input-group">
            <label for="${scope}-reverb-number">混响强弱</label>
            <div class="ducking-num-box">
              <input
                type="number"
                id="${scope}-reverb-number"
                min="0"
                max="100"
                step="1"
                value="${pct}"
                aria-label="混响强弱百分比数值"
              />
              <span>%</span>
            </div>
          </div>

          <div class="ducking-actions">
            <button type="button" class="btn primary" id="${scope}-btn-save-reverb">${ic('check', 14)} 保存混响设置</button>
            <div class="muted ducking-updated" id="${scope}-reverb-updated">
              ${
                state.audioReverbUpdatedAt
                  ? `最近保存：${esc(fmtDateTime(state.audioReverbUpdatedAt))}`
                  : '默认开启 · 推荐 35%'
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function bindReverbSettingsCard(el, scope = 'tracks') {
  const card = $(`#${scope}-reverb-card`, el);
  if (!card) return;
  const toggleBtn = $(`#${scope}-reverb-toggle`, card);
  const statusPill = $(`#${scope}-reverb-status-pill`, card);
  const previewEl = $(`#${scope}-reverb-preview`, card);
  const rangeEl = $(`#${scope}-reverb-range`, card);
  const numberEl = $(`#${scope}-reverb-number`, card);
  const wetBar = $(`#${scope}-reverb-meter-wet`, card);
  const dryBar = $(`#${scope}-reverb-meter-dry`, card);
  const wetVal = $(`#${scope}-reverb-wet-val`, card);
  const dryVal = $(`#${scope}-reverb-dry-val`, card);
  const stageVal = $(`#${scope}-reverb-stage-val`, card);
  const saveBtn = $(`#${scope}-btn-save-reverb`, card);
  const updatedEl = $(`#${scope}-reverb-updated`, card);
  const presetBtns = $$('[data-reverb-preset]', card);

  let pendingEnabled = parseReverbEnabled(state.audioReverbEnabled);
  let pendingPct = parseReverbIntensityPercent(state.audioReverbIntensityPercent);

  const syncUi = (nextEnabled, rawPct, syncNumberInput = true) => {
    pendingEnabled = Boolean(nextEnabled);
    pendingPct = parseReverbIntensityPercent(rawPct, pendingPct);
    const dryPct = 100 - pendingPct;
    const info = describeReverbPreset(pendingEnabled, pendingPct);

    card.classList.toggle('is-disabled', !pendingEnabled);
    if (toggleBtn) {
      toggleBtn.classList.toggle('on', pendingEnabled);
      toggleBtn.setAttribute('aria-checked', pendingEnabled ? 'true' : 'false');
    }
    if (statusPill) {
      statusPill.textContent = pendingEnabled ? '已开启' : '已关闭';
      statusPill.className = `pill ${pendingEnabled ? 'good' : ''}`;
    }
    if (previewEl) previewEl.innerHTML = info.previewHtml;
    if (rangeEl) rangeEl.value = String(pendingPct);
    if (numberEl && syncNumberInput) numberEl.value = String(pendingPct);
    if (wetBar) wetBar.style.width = `${pendingPct}%`;
    if (dryBar) dryBar.style.width = `${dryPct}%`;
    if (wetVal) wetVal.textContent = `${pendingPct}%`;
    if (dryVal) dryVal.textContent = `${dryPct}%`;
    if (stageVal) stageVal.textContent = info.stage;
    presetBtns.forEach((btn) => {
      btn.classList.toggle('on', Number(btn.dataset.reverbPreset) === pendingPct);
    });
  };

  if (toggleBtn) {
    toggleBtn.onclick = () => syncUi(!pendingEnabled, pendingPct, true);
  }
  if (rangeEl) {
    rangeEl.oninput = () => syncUi(pendingEnabled, rangeEl.value, true);
  }
  if (numberEl) {
    numberEl.oninput = () => {
      if (numberEl.value === '') return;
      syncUi(pendingEnabled, numberEl.value, false);
    };
    numberEl.onchange = () => syncUi(pendingEnabled, numberEl.value, true);
    numberEl.onblur = () => syncUi(pendingEnabled, numberEl.value, true);
  }
  presetBtns.forEach((btn) => {
    btn.onclick = () => {
      const targetVal = Number(btn.dataset.reverbPreset);
      syncUi(targetVal > 0 ? true : pendingEnabled, targetVal, true);
    };
  });

  if (saveBtn) {
    saveBtn.onclick = async () => {
      const nextEnabled = pendingEnabled;
      const nextPct = parseReverbIntensityPercent(numberEl ? numberEl.value : pendingPct, pendingPct);
      syncUi(nextEnabled, nextPct, true);
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
      try {
        const nowIso = new Date().toISOString();
        const { data, error } = await supabase
          .from('app_settings')
          .upsert(
            {
              key: 'audio_reverb',
              value: { enabled: nextEnabled, intensity_percent: nextPct },
              updated_at: nowIso,
            },
            { onConflict: 'key' },
          )
          .select('key, value, updated_at')
          .single();
        if (error) {
          toast(`保存混响设置失败：${error.message}`);
          return;
        }
        state.audioReverbEnabled = parseReverbEnabled(data?.value, nextEnabled);
        state.audioReverbIntensityPercent = parseReverbIntensityPercent(data?.value, nextPct);
        state.audioReverbUpdatedAt = data?.updated_at || nowIso;
        const savedInfo = describeReverbPreset(state.audioReverbEnabled, state.audioReverbIntensityPercent);
        if (updatedEl) {
          updatedEl.textContent = `最近保存：${fmtDateTime(state.audioReverbUpdatedAt)}`;
        }
        toast(
          state.audioReverbEnabled
            ? `混响设置已保存：强弱 ${state.audioReverbIntensityPercent}%（${savedInfo.stage}）`
            : `混响设置已保存：已关闭默认空间混响（预设 ${state.audioReverbIntensityPercent}%）`,
        );
      } catch (err) {
        toast(`保存混响设置失败：${err?.message || err}`);
      } finally {
        if (saveBtn.isConnected) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = `${ic('check', 14)} 保存混响设置`;
        }
      }
    };
  }
}

function renderTracksView(el) {
  const list = getFilteredTracks();

  el.innerHTML = `
    ${renderReverbSettingsCardHtml('tracks')}
    <div class="card">
      <div class="card-b">
        <div class="toolbar">
          <label class="field">
            ${ic('search', 15)}
            <input type="text" id="trk-search" value="${esc(state.trackSearch)}" placeholder="搜索歌名、歌手、乐器…" />
          </label>
          <label class="field">
            <span class="muted">场景</span>
            <select id="trk-scene">
              <option value="all" ${state.trackScene === 'all' ? 'selected' : ''}>全部场景</option>
              ${getResilientSceneCatalog(state.tracks.map((t) => t.scene_id))
                .map((s) => `<option value="${esc(s.id)}" ${state.trackScene === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
                .join('')}
            </select>
          </label>
          <label class="field">
            <span class="muted">状态</span>
            <select id="trk-pub">
              <option value="all" ${state.trackPub === 'all' ? 'selected' : ''}>全部状态</option>
              <option value="published" ${state.trackPub === 'published' ? 'selected' : ''}>已上架</option>
              <option value="draft" ${state.trackPub === 'draft' ? 'selected' : ''}>已下架</option>
            </select>
          </label>
          <label class="field">
            <span class="muted">收费权限</span>
            <select id="trk-access">
              <option value="all" ${state.trackAccess === 'all' ? 'selected' : ''}>全部权限</option>
              <option value="free" ${state.trackAccess === 'free' ? 'selected' : ''}>免费畅听</option>
              <option value="vip" ${state.trackAccess === 'vip' ? 'selected' : ''}>会员专享 VIP</option>
            </select>
          </label>
          <label class="field">
            <span class="muted">动态视频</span>
            <select id="trk-video">
              <option value="all" ${state.trackVideo === 'all' ? 'selected' : ''}>全部</option>
              <option value="with_video" ${state.trackVideo === 'with_video' ? 'selected' : ''}>已有动态视频</option>
              <option value="no_video" ${state.trackVideo === 'no_video' ? 'selected' : ''}>未配视频</option>
            </select>
          </label>
          <label class="field">
            <span class="muted">排序</span>
            <select id="trk-sort">
              <option value="sort_order" ${state.trackSort === 'sort_order' ? 'selected' : ''}>排序权重</option>
              <option value="updated_at" ${state.trackSort === 'updated_at' ? 'selected' : ''}>最近更新</option>
              <option value="play_count" ${state.trackSort === 'play_count' ? 'selected' : ''}>播放量</option>
            </select>
          </label>
          <div class="grow"></div>
          <button type="button" class="btn primary" id="trk-add">${ic('plus', 15)} 新建歌曲</button>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>曲目与副标题</th>
                <th>创作者 / 乐器</th>
                <th>所属场景</th>
                <th>时长</th>
                <th>心情标签</th>
                <th>收费权限</th>
                <th>标识</th>
                <th>权重</th>
                <th>上架</th>
                <th class="r">操作</th>
              </tr>
            </thead>
            <tbody>
              ${
                list.length
                  ? list
                      .map((t) => {
                        const isPub = t.is_published !== false && t.status === 'published';
                        const hasVideo = isRemoteUrl(t.video_url);
                        return `
                        <tr>
                          <td>
                            <div class="cell-media">
                              ${renderThumb(t.cover_url, t.title, sceneColorById(t.scene_id))}
                              <div>
                                <b>${esc(t.title)}</b>
                                <small>${esc(t.subtitle || t.description || '—')}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div style="font-weight:500">${esc(t.artist || '—')}</div>
                            <div class="muted" style="font-size:12px">${esc(t.instrument || '—')}</div>
                          </td>
                          <td><span class="pill">${esc(sceneNameById(t.scene_id))}</span></td>
                          <td class="num">${fmtTime(t.duration_sec)}</td>
                          <td>
                            <div class="badges">
                              ${(t.tags || []).map((tag) => `<span class="pill sky">${esc(tag)}</span>`).join('') || '<span class="muted">—</span>'}
                            </div>
                          </td>
                          <td>
                            ${renderAccessTogglePillHtml(t, true)}
                          </td>
                          <td>
                            <div class="badges">
                              ${hasVideo ? `<span class="pill dark">${ic('video', 11)} 动态视频</span>` : ''}
                              ${t.is_featured ? '<span class="pill coral">精选</span>' : ''}
                              ${!hasVideo && !t.is_featured ? '<span class="muted" style="font-size:12px">普通</span>' : ''}
                            </div>
                          </td>
                          <td class="num muted">${t.sort_order ?? 0}</td>
                          <td>
                            <button
                              type="button"
                              class="switch ${isPub ? 'on' : ''}"
                              data-toggle-pub="${esc(t.id)}"
                              aria-label="切换上架状态"
                              title="${isPub ? '点击下架' : '点击上架'}"
                            ></button>
                          </td>
                          <td class="r">
                            <div class="row-acts">
                              <button type="button" class="btn ghost sm" data-edit-track="${esc(t.id)}">${ic('edit', 14)} 编辑</button>
                              <button type="button" class="btn ghost sm bad" data-del-track="${esc(t.id)}">${ic('trash', 14)}</button>
                            </div>
                          </td>
                        </tr>
                      `;
                      })
                      .join('')
                  : '<tr><td colspan="10"><div class="empty"><b>没有符合条件的曲目</b>试试调整筛选条件或点击右上角新建歌曲</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  bindReverbSettingsCard(el, 'tracks');

  $('#trk-search').oninput = (e) => {
    state.trackSearch = e.target.value;
    renderTracksView(el);
    const input = $('#trk-search');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };
  $('#trk-scene').onchange = (e) => {
    state.trackScene = e.target.value;
    renderTracksView(el);
  };
  $('#trk-pub').onchange = (e) => {
    state.trackPub = e.target.value;
    renderTracksView(el);
  };
  $('#trk-access').onchange = (e) => {
    state.trackAccess = e.target.value;
    renderTracksView(el);
  };
  $('#trk-video').onchange = (e) => {
    state.trackVideo = e.target.value;
    renderTracksView(el);
  };
  $('#trk-sort').onchange = (e) => {
    state.trackSort = e.target.value;
    renderTracksView(el);
  };
  $('#trk-add').onclick = () => openTrackDrawer(null);

  $$('[data-set-track-free]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.setTrackFree;
      const nextIsFree = btn.dataset.freeVal === 'true';
      toggleTrackFreeStatus(id, nextIsFree, btn);
    };
  });

  $$('[data-toggle-pub]', el).forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.togglePub;
      const track = state.tracks.find((item) => item.id === id);
      if (!track) return;
      const nextPub = !(track.is_published !== false && track.status === 'published');
      btn.disabled = true;
      const { error } = await supabase
        .from('tracks')
        .update({ is_published: nextPub, status: nextPub ? 'published' : 'draft' })
        .eq('id', id);
      if (error) {
        toast(`切换失败：${error.message}`);
        btn.disabled = false;
        return;
      }
      track.is_published = nextPub;
      track.status = nextPub ? 'published' : 'draft';
      toast(`《${track.title}》已${nextPub ? '上架' : '下架'}`);
      renderTracksView(el);
    };
  });

  $$('[data-edit-track]', el).forEach((btn) => {
    btn.onclick = () => {
      const track = state.tracks.find((item) => item.id === btn.dataset.editTrack);
      if (track) openTrackDrawer(track);
    };
  });

  $$('[data-del-track]', el).forEach((btn) => {
    btn.onclick = () => {
      const track = state.tracks.find((item) => item.id === btn.dataset.delTrack);
      if (!track) return;
      const affectedCombos = state.recommendedCombos.filter((c) => c.primary_track_id === track.id);
      const comboRefText = formatComboRefList(affectedCombos);
      const message =
        affectedCombos.length > 0
          ? `该曲目正被${comboRefText}推荐组合引用，删除后对应组合将自动下架并保留卡片信息，稍后可在「推荐组合」中重新绑定新曲目。此操作同时会永久删除该曲目及其歌单关联。`
          : '此操作将从线上 Supabase 数据库永久删除该曲目及其歌单关联，App 下次同步后将不再显示。';
      openConfirm({
        title: `删除曲目《${track.title}》？`,
        message,
        onConfirm: async () => {
          const { error } = await supabase.from('tracks').delete().eq('id', track.id);
          if (error) throw error;
          state.tracks = state.tracks.filter((item) => item.id !== track.id);
          state.scenes = state.scenes.map((s) =>
            s.default_track_id === track.id ? { ...s, default_track_id: null } : s,
          );
          if (affectedCombos.length > 0) {
            state.recommendedCombos = state.recommendedCombos.map((c) =>
              c.primary_track_id === track.id
                ? {
                    ...c,
                    primary_track_id: null,
                    is_active: c.primary_kind === 'track' ? false : c.is_active,
                  }
                : c,
            );
            toast(`已删除《${track.title}》，${comboRefText}推荐组合已自动下架，可在「推荐组合」重新绑定新曲目`);
          } else {
            toast(`已删除《${track.title}》`);
          }
          renderWorkspace();
        },
      });
    };
  });
}

/* ---------------- 新建 / 编辑歌曲抽屉 ---------------- */
function openTrackDrawer(existing) {
  const isEdit = Boolean(existing);
  const resilientScenes = getResilientSceneCatalog(existing?.scene_id ? [existing.scene_id] : []);
  const draft = {
    id: existing?.id || slugId('t'),
    title: existing?.title || '',
    subtitle: existing?.subtitle || '',
    artist: existing?.artist || '',
    instrument: existing?.instrument || '',
    scene_id: isEdit ? existing?.scene_id || '' : state.scenes[0]?.id || BUILTIN_SCENES[0].id,
    tags: Array.isArray(existing?.tags) ? [...existing.tags] : ['治愈'],
    duration_sec: existing?.duration_sec ?? 240,
    sort_order: existing?.sort_order ?? state.tracks.length + 1,
    is_free: existing ? isTrackFree(existing) : true,
    is_member_only: existing ? !isTrackFree(existing) : false,
    is_featured: Boolean(existing?.is_featured),
    is_published: existing ? existing.is_published !== false && existing.status === 'published' : true,
    description: existing?.description || '',
    audio_url: existing?.audio_url || '',
    cover_url: existing?.cover_url || '',
    video_url: existing?.video_url || '',
    video_poster_url: existing?.video_poster_url || '',
  };

  const renderTagsChips = () => {
    const allTags = Array.from(new Set([...PRESET_TAGS, ...draft.tags]));
    return allTags
      .map(
        (tag) =>
          `<button type="button" class="chip ${draft.tags.includes(tag) ? 'on' : ''}" data-tag-chip="${esc(tag)}">${esc(tag)}</button>`,
      )
      .join('');
  };

  openDrawer(
    isEdit ? `编辑歌曲 · ${existing.title}` : '新建疗愈曲目',
    `
      <div class="form-section">
        <div class="form-section-title">基础信息</div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>歌名 <span class="muted">必填</span></label>
            <input type="text" id="f-title" value="${esc(draft.title)}" placeholder="例如：暮色湖畔" />
          </div>
          <div class="form-row">
            <label>曲目 ID ${isEdit ? '<span class="muted">只读</span>' : '<span class="muted">可自定义</span>'}</label>
            <input type="text" id="f-id" value="${esc(draft.id)}" ${isEdit ? 'readonly style="background:var(--surface-muted);color:var(--ink-3)"' : ''} />
          </div>
        </div>
        <div class="form-row">
          <label>副标题 / 一句短语</label>
          <input type="text" id="f-subtitle" value="${esc(draft.subtitle)}" placeholder="例如：手碟独奏 · 林川" />
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>歌手 / 创作者</label>
            <input type="text" id="f-artist" value="${esc(draft.artist)}" placeholder="例如：林川" />
          </div>
          <div class="form-row">
            <label>乐器标签</label>
            <input type="text" id="f-instrument" value="${esc(draft.instrument)}" placeholder="例如：手碟独奏、钢琴与海浪" />
          </div>
        </div>
        <div class="form-grid-3">
          <div class="form-row">
            <label>所属场景</label>
            <select id="f-scene">
              <option value="">未分配</option>
              ${resilientScenes
                .map((s) => `<option value="${esc(s.id)}" ${draft.scene_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-row">
            <label>时长（秒） <span class="muted num" id="f-dur-fmt">${fmtTime(draft.duration_sec)}</span></label>
            <input type="number" id="f-dur" min="0" value="${draft.duration_sec}" />
          </div>
          <div class="form-row">
            <label>排序权重</label>
            <input type="number" id="f-sort" value="${draft.sort_order}" />
          </div>
        </div>

        <div class="form-row">
          <label>心情标签（可多选或添加自定义标签）</label>
          <div class="chips" id="f-tags-wrap">${renderTagsChips()}</div>
          <div class="chip-custom-row">
            <input type="text" id="f-tag-input" placeholder="输入自定义标签后点击添加" />
            <button type="button" class="btn sm" id="f-tag-add">添加标签</button>
          </div>
        </div>

        <div class="form-row">
          <label>收听权限 <span class="muted" id="f-access-hint">${draft.is_free ? '所有用户免费听全曲' : '非会员试听后引导开通会员'}</span></label>
          <div class="access-drawer-seg" id="f-access-seg" role="group" aria-label="收听权限">
            <button type="button" class="access-drawer-btn free ${draft.is_free ? 'on' : ''}" data-drawer-free="true">
              ${ic('unlock', 14)} 免费畅听
            </button>
            <button type="button" class="access-drawer-btn vip ${!draft.is_free ? 'on' : ''}" data-drawer-free="false">
              ${ic('crown', 14)} 会员专享 VIP
            </button>
          </div>
        </div>

        <div class="toggle-bar">
          <div class="toggle-card">
            <span>立即上架</span>
            <button type="button" class="switch ${draft.is_published ? 'on' : ''}" id="sw-pub" aria-label="上架开关"></button>
          </div>
          <div class="toggle-card">
            <span>今日精选</span>
            <button type="button" class="switch ${draft.is_featured ? 'on' : ''}" id="sw-feat" aria-label="精选开关"></button>
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">歌曲详情介绍 / 创作故事</div>
        <div class="form-row">
          <label>将在 App 歌曲详情页 / 播放器完整呈现</label>
          <textarea id="f-desc" placeholder="写下这首作品的录制背景、乐器质感与适合聆听的时刻…">${esc(draft.description)}</textarea>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">
          <span>音频文件（阿里云 OSS · tracks）</span>
          <span class="muted" style="font-size:11.5px;font-family:var(--sans)">上传后自动识别真实时长</span>
        </div>
        <div class="dropzone" id="dz-audio">
          <input type="file" id="up-audio" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/flac,.mp3,.m4a,.wav,.aac,.ogg,.flac" />
          <div class="dropzone-title">${ic('upload', 15)} 拖拽或点击上传音频（MP3 / M4A / WAV / FLAC）</div>
          <div class="dropzone-sub">支持最大 500MB（阿里云 OSS 分片直传）· 自动写入 banpai-media.zmokk.cn</div>
        </div>
        <div id="st-audio"></div>
        <div class="url-input-row">
          <input type="text" id="f-audio-url" value="${esc(draft.audio_url)}" placeholder="https://banpai-media.zmokk.cn/tracks/... 或内置资源路径" />
          <button type="button" class="btn sm ghost" id="clr-audio">清空</button>
        </div>
        <div id="pv-audio"></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">封面图（阿里云 OSS · covers）</div>
        <div class="dropzone" id="dz-cover">
          <input type="file" id="up-cover" accept="image/jpeg,image/png,image/webp,image/avif" />
          <div class="dropzone-title">${ic('upload', 15)} 拖拽或点击上传封面图（JPG / PNG / WebP）</div>
          <div class="dropzone-sub">支持最大 500MB（阿里云 OSS 分片直传）· 建议正方形高清图</div>
        </div>
        <div id="st-cover"></div>
        <div class="url-input-row">
          <input type="text" id="f-cover-url" value="${esc(draft.cover_url)}" placeholder="https://banpai-media.zmokk.cn/covers/... 或内置资源路径" />
          <button type="button" class="btn sm ghost" id="clr-cover">清空</button>
        </div>
        <div id="pv-cover"></div>
      </div>

      <div class="form-section form-section-highlight">
        <div class="form-section-title">
          <span>动态背景视频（首页与播放器全屏静音循环）</span>
          <span class="pill dark">${ic('video', 11)} 阿里云 OSS · videos</span>
        </div>
        <div class="dropzone" id="dz-video">
          <input type="file" id="up-video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" />
          <div class="dropzone-title">${ic('video', 15)} 拖拽或点击上传动态背景视频（MP4 / MOV / M4V / WebM）</div>
          <div class="dropzone-sub">上传后将自动截取视频首帧（Frame 1）并同步为封面图 · 推荐 720p/1080p 竖屏 H.264 MP4（最大 500MB OSS 分片直传）</div>
        </div>
        <div id="st-video"></div>
        <div id="tip-video"></div>
        <div class="url-input-row url-input-row-wrap">
          <input type="text" id="f-video-url" value="${esc(draft.video_url)}" placeholder="https://banpai-media.zmokk.cn/videos/..." />
          <button type="button" class="btn sm frame-extract-btn" id="btn-trk-extract-frame" title="从当前视频 URL 截取首帧并上传覆盖封面图">📸 提取视频首帧作为封面</button>
          <button type="button" class="btn sm ghost" id="clr-video">清除视频</button>
        </div>
        <div id="pv-video"></div>

        <div class="form-row" style="margin-top:6px">
          <label>视频首帧兜底封面图 URL（可选，留空自动使用歌曲封面）</label>
          <div class="url-input-row">
            <input type="text" id="f-poster-url" value="${esc(draft.video_poster_url)}" placeholder="https://banpai-media.zmokk.cn/covers/...（可选）" />
            <label class="btn sm" style="position:relative;overflow:hidden;cursor:pointer">
              上传
              <input type="file" id="up-poster" accept="image/jpeg,image/png,image/webp,image/avif" style="position:absolute;inset:0;opacity:0;cursor:pointer" />
            </label>
            <button type="button" class="btn sm ghost" id="clr-poster">清空</button>
          </div>
          <div id="st-poster"></div>
        </div>
      </div>
    `,
    `
      <button type="button" class="btn" id="trk-cancel">取消</button>
      <button type="button" class="btn primary" id="trk-save">${isEdit ? '保存并同步到线上' : '创建并发布'}</button>
    `,
  );

  // Safeguard: guarantee custom/existing scene_id is present & selected in #f-scene
  const sceneSelectEl = $('#f-scene');
  if (sceneSelectEl && draft.scene_id) {
    const hasOpt = Array.from(sceneSelectEl.options).some((opt) => opt.value === draft.scene_id);
    if (!hasOpt) {
      const opt = document.createElement('option');
      opt.value = draft.scene_id;
      opt.textContent = sceneNameById(draft.scene_id);
      sceneSelectEl.appendChild(opt);
    }
    sceneSelectEl.value = draft.scene_id;
  }

  // Sync helpers
  const refreshAudioPreview = () => {
    const url = $('#f-audio-url').value.trim();
    $('#pv-audio').innerHTML = isRemoteUrl(url)
      ? `<audio class="audio-preview" controls preload="metadata" src="${esc(url)}"></audio>`
      : url
        ? `<div class="muted" style="font-size:12px">当前使用内置资源：<code>${esc(url)}</code>（上传新音频后可在线试听）</div>`
        : '';
  };

  const refreshCoverPreview = () => {
    const url = $('#f-cover-url').value.trim();
    $('#pv-cover').innerHTML = isRemoteUrl(url)
      ? `<div class="media-preview-row"><img class="cover-preview-box" src="${esc(url)}" alt="封面预览" /><div class="muted" style="font-size:12px;word-break:break-all">线上高清封面已就绪</div></div>`
      : url
        ? `<div class="muted" style="font-size:12px">内置封面路径：<code>${esc(url)}</code></div>`
        : '';
  };

  const refreshVideoPreview = () => {
    const url = $('#f-video-url').value.trim();
    const poster = $('#f-poster-url').value.trim() || $('#f-cover-url').value.trim();
    const title = $('#f-title').value.trim() || '未命名曲目';
    const artist = $('#f-artist').value.trim() || '半拍音乐人';
    if (isRemoteUrl(url)) {
      $('#pv-video').innerHTML = `
        <div class="ambient-video-stage">
          <video autoplay muted loop playsinline ${isRemoteUrl(poster) ? `poster="${esc(poster)}"` : ''} src="${esc(url)}"></video>
          <span class="ambient-video-badge">静音循环预览 · App 效果</span>
          <div class="ambient-video-caption">
            <b>${esc(title)}</b>
            <small>${esc(artist)}</small>
          </div>
        </div>
      `;
    } else {
      $('#pv-video').innerHTML = '<div class="muted" style="font-size:12px">未配置氛围视频时，App 歌曲详情页将优雅展示静态高清封面。</div>';
    }
  };

  const bindTagEvents = () => {
    $$('[data-tag-chip]', $('#f-tags-wrap')).forEach((chip) => {
      chip.onclick = () => {
        const tag = chip.dataset.tagChip;
        if (draft.tags.includes(tag)) {
          draft.tags = draft.tags.filter((t) => t !== tag);
        } else {
          draft.tags.push(tag);
        }
        $('#f-tags-wrap').innerHTML = renderTagsChips();
        bindTagEvents();
      };
    });
  };
  bindTagEvents();

  $('#f-tag-add').onclick = () => {
    const val = $('#f-tag-input').value.trim();
    if (!val) return;
    if (!draft.tags.includes(val)) draft.tags.push(val);
    $('#f-tag-input').value = '';
    $('#f-tags-wrap').innerHTML = renderTagsChips();
    bindTagEvents();
  };

  $('#f-dur').oninput = () => {
    $('#f-dur-fmt').textContent = fmtTime($('#f-dur').value);
  };

  const bindToggle = (id, key) => {
    const btn = $(id);
    btn.onclick = () => {
      draft[key] = !draft[key];
      btn.classList.toggle('on', draft[key]);
    };
  };
  bindToggle('#sw-pub', 'is_published');
  bindToggle('#sw-feat', 'is_featured');

  $$('[data-drawer-free]', $('#f-access-seg')).forEach((btn) => {
    btn.onclick = () => {
      draft.is_free = btn.dataset.drawerFree === 'true';
      draft.is_member_only = !draft.is_free;
      $$('[data-drawer-free]', $('#f-access-seg')).forEach((b) => {
        b.classList.toggle('on', (b.dataset.drawerFree === 'true') === draft.is_free);
      });
      const hint = $('#f-access-hint');
      if (hint) {
        hint.textContent = draft.is_free ? '所有用户免费听全曲' : '非会员试听后引导开通会员';
      }
    };
  });

  wireDropzone('#dz-audio', '#up-audio', async (file) => {
    const statusEl = $('#st-audio');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">音频体积 ${fmtBytes(file.size)} 超出 500MB 上限（阿里云 OSS 分片直传），请压缩后再上传</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('track-audio');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const [sec, uploadRes] = await Promise.all([
        readAudioDurationSec(file),
        uploadToOss({
          folder: 'tracks',
          file,
          fallbackContentType: 'audio/mpeg',
          onProgress,
          controller,
        }),
      ]);
      if (sec > 0) {
        $('#f-dur').value = sec;
        $('#f-dur-fmt').textContent = fmtTime(sec);
      }
      $('#f-audio-url').value = uploadRes.publicUrl;
      const modeLabel = uploadRes.mode === 'multipart' ? `（OSS 分片直传 ${uploadRes.totalParts} 片）` : '（OSS 直传）';
      if (sec > 0) {
        statusEl.innerHTML = `<div class="upload-status ok">音频上传成功${modeLabel}，已自动回填时长 ${fmtTime(sec)}</div>`;
      } else {
        statusEl.innerHTML = `<div class="upload-status warn">音频已上传成功${modeLabel}，但浏览器未能自动识别时长，请手动核对时长（秒）</div>`;
        toast('音频已上传成功，但浏览器未能自动识别时长，请手动核对时长（秒）');
      }
      refreshAudioPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消音频上传，分片缓存已清理</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });

  wireDropzone('#dz-cover', '#up-cover', async (file) => {
    const statusEl = $('#st-cover');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">封面体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('track-cover');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'covers',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#f-cover-url').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">封面已直传至阿里云 OSS</div>';
      refreshCoverPreview();
      refreshVideoPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消封面上传</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });

  wireDropzone('#dz-video', '#up-video', async (file) => {
    const statusEl = $('#st-video');
    const tipEl = $('#tip-video');
    if (file.size > MAX_UPLOAD_BYTES) {
      tipEl.innerHTML = '';
      statusEl.innerHTML = `<div class="upload-status err">视频体积 ${fmtBytes(file.size)} 超出 500MB 上限（支持最大 500MB 阿里云 OSS 分片直传），请先压缩后再上传</div>`;
      return;
    }
    renderVideoOptimizeTip(tipEl, file);
    const { controller, done } = beginSlotUpload('track-video');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const [uploadRes, frameResult] = await Promise.all([
        uploadToOss({
          folder: 'videos',
          file,
          fallbackContentType: 'video/mp4',
          onProgress,
          controller,
        }),
        extractVideoFirstFrameBlob(file, { seekSec: 0.05, maxHeight: 1280, quality: 0.86 }).catch((err) => ({
          error: err,
        })),
      ]);
      if (controller.cancelled) throw new UploadCancelledError();
      $('#f-video-url').value = uploadRes.publicUrl;

      let coverNote = '';
      if (frameResult?.blob) {
        try {
          const safeBase = deriveFrameBaseName(file.name || $('#f-id').value.trim(), 'track-video');
          const frameFile = new File([frameResult.blob], `${safeBase}-frame1.jpg`, { type: 'image/jpeg' });
          const coverRes = await uploadToOss({
            folder: 'covers',
            file: frameFile,
            fallbackContentType: 'image/jpeg',
            controller,
          });
          $('#f-cover-url').value = coverRes.publicUrl;
          $('#f-poster-url').value = coverRes.publicUrl;
          const dimText = `${frameResult.width}×${frameResult.height} · ${fmtBytes(frameResult.blob.size)}`;
          $('#st-cover').innerHTML = `<div class="upload-status ok">已自动提取视频首帧并同步为封面图（${dimText}）</div>`;
          $('#st-poster').innerHTML = `<div class="upload-status ok">已同步视频首帧兜底封面（${dimText}）</div>`;
          refreshCoverPreview();
          coverNote = '，并已自动提取首帧同步封面';
        } catch (cErr) {
          if (!cErr?.isCancelled) {
            $('#st-cover').innerHTML = `<div class="upload-status warn">首帧封面上传失败（可点击「📸 提取视频首帧作为封面」重试）：${esc(cErr.message)}</div>`;
          }
        }
      } else if (frameResult?.error) {
        $('#st-cover').innerHTML = `<div class="upload-status warn">未能自动提取视频首帧（${esc(frameResult.error.message)}），可点击「📸 提取视频首帧作为封面」重试或手动上传封面</div>`;
      }

      const modeLabel = uploadRes.mode === 'multipart' ? `，OSS 分片 ${uploadRes.totalParts} 片完成` : '';
      statusEl.innerHTML = `<div class="upload-status ok">氛围视频上传成功（${fmtBytes(file.size)}${modeLabel}）${coverNote}，下方已开启静音循环预览</div>`;
      refreshVideoPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消氛围视频上传，OSS 分片缓存已清理</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });

  $('#btn-trk-extract-frame').onclick = async () => {
    const videoUrl = $('#f-video-url').value.trim();
    if (!isRemoteUrl(videoUrl)) {
      toast('请先上传视频或填写有效的 https:// 视频 URL');
      return;
    }
    const btn = $('#btn-trk-extract-frame');
    const coverStatusEl = $('#st-cover');
    const posterStatusEl = $('#st-poster');
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提取首帧中…';
    const { controller, done } = beginSlotUpload('track-video-frame');
    try {
      const coverRes = await uploadVideoFrameCover({
        source: videoUrl,
        baseName: $('#f-id').value.trim() || videoUrl,
        controller,
      });
      $('#f-cover-url').value = coverRes.publicUrl;
      $('#f-poster-url').value = coverRes.publicUrl;
      const dimText = `${coverRes.width}×${coverRes.height} · ${fmtBytes(coverRes.size)}`;
      coverStatusEl.innerHTML = `<div class="upload-status ok">已从视频提取首帧并同步为封面图（${dimText}）</div>`;
      posterStatusEl.innerHTML = `<div class="upload-status ok">已同步视频首帧兜底封面（${dimText}）</div>`;
      refreshCoverPreview();
      refreshVideoPreview();
      toast('已提取视频首帧并更新封面图');
    } catch (err) {
      if (err?.isCancelled) {
        coverStatusEl.innerHTML = '<div class="upload-status warn">已取消首帧提取</div>';
      } else {
        coverStatusEl.innerHTML = `<div class="upload-status err">首帧提取失败：${esc(err.message)}</div>`;
        toast(`首帧提取失败：${err.message}`);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
      done();
    }
  };

  $('#up-poster').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const statusEl = $('#st-poster');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">首帧图体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('track-poster');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'covers',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#f-poster-url').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">首帧图已直传至阿里云 OSS</div>';
      refreshVideoPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消首帧图上传</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  };

  $('#f-audio-url').oninput = refreshAudioPreview;
  $('#f-cover-url').oninput = () => {
    refreshCoverPreview();
    refreshVideoPreview();
  };
  $('#f-video-url').oninput = refreshVideoPreview;
  $('#f-poster-url').oninput = refreshVideoPreview;
  $('#f-title').oninput = refreshVideoPreview;
  $('#f-artist').oninput = refreshVideoPreview;

  $('#clr-audio').onclick = () => {
    $('#f-audio-url').value = '';
    refreshAudioPreview();
  };
  $('#clr-cover').onclick = () => {
    $('#f-cover-url').value = '';
    refreshCoverPreview();
    refreshVideoPreview();
  };
  $('#clr-video').onclick = () => {
    $('#f-video-url').value = '';
    $('#st-video').innerHTML = '';
    $('#tip-video').innerHTML = '';
    refreshVideoPreview();
  };
  $('#clr-poster').onclick = () => {
    $('#f-poster-url').value = '';
    refreshVideoPreview();
  };

  refreshAudioPreview();
  refreshCoverPreview();
  refreshVideoPreview();

  $('#trk-cancel').onclick = closeDrawer;
  $('#trk-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('仍有媒体文件正在上传，请等待完成或先取消上传');
      return;
    }
    const title = $('#f-title').value.trim();
    const id = $('#f-id').value.trim();
    if (!title) {
      toast('请填写歌名');
      $('#f-title').focus();
      return;
    }
    if (!id) {
      toast('请填写曲目 ID');
      return;
    }

    const payload = {
      id,
      title,
      subtitle: $('#f-subtitle').value.trim(),
      artist: $('#f-artist').value.trim(),
      instrument: $('#f-instrument').value.trim(),
      scene_id: $('#f-scene').value || null,
      tags: draft.tags,
      duration_sec: Math.max(0, Number.parseInt($('#f-dur').value, 10) || 0),
      sort_order: Number.parseInt($('#f-sort').value, 10) || 0,
      is_free: draft.is_free,
      is_member_only: !draft.is_free,
      is_featured: draft.is_featured,
      is_published: draft.is_published,
      status: draft.is_published ? 'published' : 'draft',
      description: $('#f-desc').value.trim(),
      audio_url: $('#f-audio-url').value.trim() || null,
      cover_url: $('#f-cover-url').value.trim() || null,
      video_url: $('#f-video-url').value.trim() || null,
      video_poster_url: $('#f-poster-url').value.trim() || null,
    };

    const btn = $('#trk-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      let res = isEdit
        ? await supabase.from('tracks').update(payload).eq('id', existing.id).select().single()
        : await supabase.from('tracks').insert(payload).select().single();
      let omittedIsFree = false;
      if (res.error && isMissingSchemaError(res.error, 'is_free')) {
        const { is_free: _ignored, ...fallbackPayload } = payload;
        res = isEdit
          ? await supabase.from('tracks').update(fallbackPayload).eq('id', existing.id).select().single()
          : await supabase.from('tracks').insert(fallbackPayload).select().single();
        omittedIsFree = true;
      }
      if (res.error) throw res.error;
      closeDrawer();
      toast(
        omittedIsFree
          ? `《${title}》已保存（数据库尚未迁移 tracks.is_free，已跳过该字段）`
          : isEdit
            ? `《${title}》已更新并同步至线上`
            : `《${title}》已创建`,
      );
      await fetchAllData();
    } catch (err) {
      toast(`保存失败：${err.message}`);
      btn.disabled = false;
      btn.textContent = isEdit ? '保存并同步到线上' : '创建并发布';
    }
  };
}

/* ---------------- 页面 3：首页场景管理 ---------------- */
function renderScenesView(el) {
  el.innerHTML = `
    <div class="scene-grid">
      ${state.scenes
        .map((s) => {
          const defTrack = state.tracks.find((t) => t.id === s.default_track_id);
          const bgStyle = isRemoteUrl(s.cover_url)
            ? `background-image:url('${esc(s.cover_url)}')`
            : `background:linear-gradient(135deg, ${esc(s.theme_color || '#C8DFD8')} 0%, #3a4654 100%)`;
          return `
            <article class="card scene-card">
              <div class="scene-banner" style="${bgStyle}">
                <div class="scene-banner-top">
                  <span class="pill" style="background:rgba(255,255,255,0.88);color:#141518">
                    <span class="scene-color-dot" style="background:${esc(s.theme_color || '#C8DFD8')}"></span>
                    ${esc(s.theme_color || '#C8DFD8')}
                  </span>
                  <span class="pill ${s.is_enabled ? 'good' : ''}">${s.is_enabled ? '已启用' : '已停用'}</span>
                </div>
                <h3>${esc(s.name)} <span style="font-size:12px;opacity:0.75;font-family:var(--sans)">#${s.sort_order}</span></h3>
              </div>
              <div class="scene-body">
                <p class="scene-poem">${(s.poem || []).map((line) => esc(line)).join('<br />') || '<span class="muted">暂无诗句</span>'}</p>
                <div class="muted" style="font-size:12px">
                  默认曲目：<b>${esc(defTrack ? defTrack.title : s.default_track_id || '未设置')}</b>
                </div>
                <div class="scene-foot">
                  <span class="muted" style="font-size:11.5px">环境声键：<code>${esc(s.ambient_key)}</code></span>
                  <button type="button" class="btn sm" data-edit-scene="${esc(s.id)}">${ic('edit', 13)} 编辑场景</button>
                </div>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  $$('[data-edit-scene]', el).forEach((btn) => {
    btn.onclick = () => {
      const scene = state.scenes.find((s) => s.id === btn.dataset.editScene);
      if (scene) openSceneDrawer(scene);
    };
  });
}

function openSceneDrawer(scene) {
  let enabled = Boolean(scene.is_enabled);
  openDrawer(
    `编辑场景 · ${scene.name}`,
    `
      <div class="form-section">
        <div class="form-grid-2">
          <div class="form-row">
            <label>场景名称</label>
            <input type="text" id="sc-name" value="${esc(scene.name)}" />
          </div>
          <div class="form-row">
            <label>排序权重</label>
            <input type="number" id="sc-sort" value="${scene.sort_order ?? 0}" />
          </div>
        </div>
        <div class="form-row">
          <label>场景诗句（每行一句，建议 2 行）</label>
          <textarea id="sc-poem">${esc((scene.poem || []).join('\n'))}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>主题色</label>
            <div style="display:flex;gap:8px;align-items:center">
              <input type="color" id="sc-color-pick" value="${esc(scene.theme_color || '#C8DFD8')}" style="width:42px;height:38px;border:1px solid var(--line-2);border-radius:10px;padding:2px;background:#fff;cursor:pointer" />
              <input type="text" id="sc-color" value="${esc(scene.theme_color || '#C8DFD8')}" />
            </div>
          </div>
          <div class="form-row">
            <label>默认关联歌曲</label>
            <select id="sc-track">
              <option value="">未关联</option>
              ${state.tracks
                .map((t) => `<option value="${esc(t.id)}" ${scene.default_track_id === t.id ? 'selected' : ''}>${esc(t.title)} · ${esc(t.artist)}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="toggle-card">
          <span>首页启用展示</span>
          <button type="button" class="switch ${enabled ? 'on' : ''}" id="sc-enabled"></button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">场景背景图（阿里云 OSS · covers）</div>
        <div class="dropzone" id="dz-scene-bg">
          <input type="file" id="up-scene-bg" accept="image/jpeg,image/png,image/webp,image/avif" />
          <div class="dropzone-title">${ic('upload', 15)} 点击或拖拽上传场景高清背景图</div>
          <div class="dropzone-sub">支持最大 500MB（阿里云 OSS 分片直传）· JPG / PNG / WebP</div>
        </div>
        <div id="st-scene-bg"></div>
        <div class="url-input-row">
          <input type="text" id="sc-cover" value="${esc(scene.cover_url || '')}" placeholder="https://banpai-media.zmokk.cn/covers/... 或内置路径" />
          <button type="button" class="btn sm ghost" id="clr-sc-cover">清空</button>
        </div>
        <div id="pv-sc-cover"></div>
      </div>
    `,
    `
      <button type="button" class="btn" id="sc-cancel">取消</button>
      <button type="button" class="btn primary" id="sc-save">保存场景</button>
    `,
  );

  $('#sc-enabled').onclick = () => {
    enabled = !enabled;
    $('#sc-enabled').classList.toggle('on', enabled);
  };
  $('#sc-color-pick').oninput = (e) => ($('#sc-color').value = e.target.value);
  $('#sc-color').oninput = (e) => {
    if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) $('#sc-color-pick').value = e.target.value;
  };

  const renderPreview = () => {
    const url = $('#sc-cover').value.trim();
    $('#pv-sc-cover').innerHTML = isRemoteUrl(url)
      ? `<img src="${esc(url)}" style="width:100%;max-height:160px;object-fit:cover;border-radius:14px;border:1px solid var(--line)" alt="场景背景预览" />`
      : url
        ? `<div class="muted" style="font-size:12px">当前内置路径：<code>${esc(url)}</code></div>`
        : '';
  };
  renderPreview();
  $('#sc-cover').oninput = renderPreview;
  $('#clr-sc-cover').onclick = () => {
    $('#sc-cover').value = '';
    renderPreview();
  };

  wireDropzone('#dz-scene-bg', '#up-scene-bg', async (file) => {
    const statusEl = $('#st-scene-bg');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">背景图体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('scene-bg');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'covers',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#sc-cover').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">背景图已直传至阿里云 OSS</div>';
      renderPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消背景图上传</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });

  $('#sc-cancel').onclick = closeDrawer;
  $('#sc-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('背景图仍在上传中，请等待完成或先取消上传');
      return;
    }
    const poem = $('#sc-poem')
      .value.split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const btn = $('#sc-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    const { error } = await supabase
      .from('scenes')
      .update({
        name: $('#sc-name').value.trim() || scene.name,
        poem,
        theme_color: $('#sc-color').value.trim() || '#C8DFD8',
        default_track_id: $('#sc-track').value || null,
        cover_url: $('#sc-cover').value.trim() || null,
        sort_order: Number.parseInt($('#sc-sort').value, 10) || 0,
        is_enabled: enabled,
      })
      .eq('id', scene.id);

    if (error) {
      toast(`保存失败：${error.message}`);
      btn.disabled = false;
      btn.textContent = '保存场景';
      return;
    }
    closeDrawer();
    toast(`场景「${$('#sc-name').value.trim()}」已更新`);
    await fetchAllData();
  };
}

/* ---------------- 页面 4：歌单与专辑管理 ---------------- */
function tracksForPlaylist(playlistId) {
  return state.playlistTracks
    .filter((l) => l.playlist_id === playlistId)
    .sort((a, b) => a.position - b.position)
    .map((l) => l.track_id);
}

function renderPlaylistsView(el) {
  const list = state.playlists.filter((p) => state.playlistKind === 'all' || p.kind === state.playlistKind);

  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">
        <button type="button" class="${state.playlistKind === 'all' ? 'on' : ''}" data-pkind="all">全部 (${state.playlists.length})</button>
        <button type="button" class="${state.playlistKind === 'official' ? 'on' : ''}" data-pkind="official">官方歌单</button>
        <button type="button" class="${state.playlistKind === 'album' ? 'on' : ''}" data-pkind="album">精选专辑</button>
      </div>
      <div class="grow"></div>
      <button type="button" class="btn primary" id="pl-add">${ic('plus', 15)} 新建歌单 / 专辑</button>
    </div>

    <div class="playlist-grid">
      ${list
        .map((p) => {
          const trackIds = tracksForPlaylist(p.id);
          const isEmpty = trackIds.length === 0;
          const coverUrl = String(p.cover_url || '').trim();
          const hasHttpsCover = isHttpsUrl(coverUrl);
          const hasBrokenCover = Boolean(coverUrl) && !hasHttpsCover;
          const hasMissingCover = !coverUrl;
          const warnings = [];
          if (isEmpty) {
            warnings.push(
              `<span class="pill bad" data-playlist-warn="empty">${p.is_public ? '⚠ 公开但 0 首曲目' : '⚠ 0 首曲目（空歌单）'}</span>`,
            );
          }
          if (hasBrokenCover) {
            warnings.push('<span class="pill warn" data-playlist-warn="invalid-cover">⚠ 封面非 https://（无法加载）</span>');
          } else if (hasMissingCover) {
            warnings.push('<span class="pill warn" data-playlist-warn="missing-cover">⚠ 缺少封面图</span>');
          }
          return `
            <article class="card playlist-tile ${warnings.length ? 'playlist-tile-warn' : ''}">
              <div class="playlist-cover" style="${hasHttpsCover ? `background-image:url('${esc(coverUrl)}')` : 'background:linear-gradient(135deg,#e7eef6,#dfece6)'}">
                ${hasHttpsCover ? '' : `<div class="playlist-cover-label">${esc(p.title.slice(0, 2))}</div>`}
                <span class="pill" style="background:rgba(255,255,255,0.9);color:#141518">${p.kind === 'album' ? '专辑' : '官方歌单'}</span>
                <span class="pill ${p.is_public ? 'good' : ''}">${p.is_public ? '公开' : '隐藏'}</span>
              </div>
              <div class="body">
                <h3>${esc(p.title)}</h3>
                ${warnings.length ? `<div class="playlist-warnings">${warnings.join('')}</div>` : ''}
                <p class="desc">${esc(p.description || p.suits || '暂无简介')}</p>
                <div class="muted" style="font-size:12px">包含 ${trackIds.length} 首曲目 · 收藏 ${fmtCount(p.save_count)}</div>
                <div class="foot">
                  <button type="button" class="btn sm" data-edit-pl="${esc(p.id)}">${ic('edit', 13)} 编辑与排曲</button>
                  <button type="button" class="btn ghost sm bad" data-del-pl="${esc(p.id)}">${ic('trash', 14)}</button>
                </div>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  $$('[data-pkind]', el).forEach((btn) => {
    btn.onclick = () => {
      state.playlistKind = btn.dataset.pkind;
      renderPlaylistsView(el);
    };
  });
  $('#pl-add').onclick = () => openPlaylistDrawer(null);
  $$('[data-edit-pl]', el).forEach((btn) => {
    btn.onclick = () => {
      const p = state.playlists.find((item) => item.id === btn.dataset.editPl);
      if (p) openPlaylistDrawer(p);
    };
  });
  $$('[data-del-pl]', el).forEach((btn) => {
    btn.onclick = () => {
      const p = state.playlists.find((item) => item.id === btn.dataset.delPl);
      if (!p) return;
      openConfirm({
        title: `删除「${p.title}」？`,
        message: '将同时移除该歌单的曲目关联（不会删除歌曲本体）。',
        onConfirm: async () => {
          const { error } = await supabase.from('playlists').delete().eq('id', p.id);
          if (error) throw error;
          toast(`已删除「${p.title}」`);
          await fetchAllData();
        },
      });
    };
  });
}

function openPlaylistDrawer(existing) {
  const isEdit = Boolean(existing);
  let selectedIds = existing ? [...tracksForPlaylist(existing.id)] : [];
  let isPublic = existing ? Boolean(existing.is_public) : true;

  openDrawer(
    isEdit ? `编辑歌单 · ${existing.title}` : '新建歌单 / 专辑',
    `
      <div class="form-section">
        <div class="form-grid-2">
          <div class="form-row">
            <label>名称</label>
            <input type="text" id="pl-title" value="${esc(existing?.title || '')}" placeholder="例如：午后咖啡馆的雨" />
          </div>
          <div class="form-row">
            <label>类型</label>
            <select id="pl-kind">
              <option value="official" ${(existing?.kind || 'official') === 'official' ? 'selected' : ''}>官方歌单 (official)</option>
              <option value="album" ${existing?.kind === 'album' ? 'selected' : ''}>精选专辑 (album)</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>创作者（专辑可填）</label>
            <input type="text" id="pl-artist" value="${esc(existing?.artist || '')}" placeholder="可选" />
          </div>
          <div class="form-row">
            <label>排序权重</label>
            <input type="number" id="pl-sort" value="${existing?.sort_order ?? state.playlists.length + 1}" />
          </div>
        </div>
        <div class="form-row">
          <label>适用场景标签</label>
          <input type="text" id="pl-suits" value="${esc(existing?.suits || '')}" placeholder="例如：睡前 · 阅读 · 独处" />
        </div>
        <div class="form-row">
          <label>简介</label>
          <textarea id="pl-desc">${esc(existing?.description || '')}</textarea>
        </div>
        <div class="toggle-card">
          <span>在 App 公开展示</span>
          <button type="button" class="switch ${isPublic ? 'on' : ''}" id="pl-public"></button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">歌单封面（阿里云 OSS · playlists）</div>
        <div class="dropzone" id="dz-pl-cover">
          <input type="file" id="up-pl-cover" accept="image/jpeg,image/png,image/webp,image/avif" />
          <div class="dropzone-title">${ic('upload', 15)} 点击或拖拽上传歌单封面</div>
          <div class="dropzone-sub">支持最大 500MB（阿里云 OSS 分片直传）· JPG / PNG / WebP</div>
        </div>
        <div id="st-pl-cover"></div>
        <div class="url-input-row">
          <input type="text" id="pl-cover" value="${esc(existing?.cover_url || '')}" placeholder="https://banpai-media.zmokk.cn/playlists/... 或内置路径" />
          <button type="button" class="btn sm ghost" id="clr-pl-cover">清空</button>
        </div>
        <div id="pv-pl-cover"></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">
          <span>歌单内曲目与排序</span>
          <span class="muted" style="font-size:12px;font-family:var(--sans)" id="pl-count"></span>
        </div>
        <div id="pl-selected-wrap" class="track-picker"></div>
        <div class="muted" style="font-size:12px">点击下方曲目加入歌单：</div>
        <div id="pl-pool-wrap" class="track-picker"></div>
      </div>
    `,
    `
      <button type="button" class="btn" id="pl-cancel">取消</button>
      <button type="button" class="btn primary" id="pl-save">保存歌单与曲目</button>
    `,
  );

  $('#pl-public').onclick = () => {
    isPublic = !isPublic;
    $('#pl-public').classList.toggle('on', isPublic);
  };

  const renderPlaylistCoverPreview = () => {
    const url = $('#pl-cover').value.trim();
    $('#pv-pl-cover').innerHTML = isHttpsUrl(url)
      ? `<div class="media-preview-row"><img class="cover-preview-box" src="${esc(url)}" alt="歌单封面预览" /><div class="muted" style="font-size:12px;word-break:break-all">线上高清封面已就绪</div></div>`
      : url
        ? `<div class="upload-status warn">当前封面地址非 <code>https://</code> 链接（<code>${esc(url)}</code>），小程序与 App 无法加载，请上传阿里云 OSS 封面</div>`
        : '';
  };
  renderPlaylistCoverPreview();
  $('#pl-cover').oninput = renderPlaylistCoverPreview;

  wireDropzone('#dz-pl-cover', '#up-pl-cover', async (file) => {
    const statusEl = $('#st-pl-cover');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">封面体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('playlist-cover');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'playlists',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#pl-cover').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">封面已直传至阿里云 OSS</div>';
      renderPlaylistCoverPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消封面上传</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });
  $('#clr-pl-cover').onclick = () => {
    $('#pl-cover').value = '';
    renderPlaylistCoverPreview();
  };

  const renderTrackSelectors = () => {
    $('#pl-count').textContent = `已选 ${selectedIds.length} 首`;
    const selectedWrap = $('#pl-selected-wrap');
    if (selectedIds.length === 0) {
      selectedWrap.innerHTML = '<div class="muted" style="padding:14px;text-align:center;font-size:12.5px">尚未加入任何曲目</div>';
    } else {
      selectedWrap.innerHTML = selectedIds
        .map((id, idx) => {
          const t = state.tracks.find((item) => item.id === id);
          return `
            <div class="track-picker-row">
              <span class="num muted" style="width:20px">${idx + 1}</span>
              <div class="meta">
                <b>${esc(t?.title || id)}</b>
                <small>${esc(t?.artist || '')}</small>
              </div>
              <button type="button" class="btn ghost sm" data-mv-up="${idx}" ${idx === 0 ? 'disabled' : ''}>${ic('up', 13)}</button>
              <button type="button" class="btn ghost sm" data-mv-dn="${idx}" ${idx === selectedIds.length - 1 ? 'disabled' : ''}>${ic('down', 13)}</button>
              <button type="button" class="btn ghost sm bad" data-rm-tr="${esc(id)}">${ic('x', 13)}</button>
            </div>
          `;
        })
        .join('');
    }

    const pool = state.tracks.filter((t) => !selectedIds.includes(t.id));
    $('#pl-pool-wrap').innerHTML = pool.length
      ? pool
          .map(
            (t) => `
          <div class="track-picker-row">
            <div class="meta">
              <b>${esc(t.title)}</b>
              <small>${esc(t.artist)} · ${esc(t.instrument)}</small>
            </div>
            <button type="button" class="btn sm" data-add-tr="${esc(t.id)}">${ic('plus', 13)} 添加</button>
          </div>
        `,
          )
          .join('')
      : '<div class="muted" style="padding:14px;text-align:center;font-size:12.5px">全部曲目均已加入</div>';

    $$('[data-mv-up]', selectedWrap).forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.mvUp);
        if (i > 0) {
          [selectedIds[i - 1], selectedIds[i]] = [selectedIds[i], selectedIds[i - 1]];
          renderTrackSelectors();
        }
      };
    });
    $$('[data-mv-dn]', selectedWrap).forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.mvDn);
        if (i < selectedIds.length - 1) {
          [selectedIds[i], selectedIds[i + 1]] = [selectedIds[i + 1], selectedIds[i]];
          renderTrackSelectors();
        }
      };
    });
    $$('[data-rm-tr]', selectedWrap).forEach((b) => {
      b.onclick = () => {
        selectedIds = selectedIds.filter((x) => x !== b.dataset.rmTr);
        renderTrackSelectors();
      };
    });
    $$('[data-add-tr]', $('#pl-pool-wrap')).forEach((b) => {
      b.onclick = () => {
        selectedIds.push(b.dataset.addTr);
        renderTrackSelectors();
      };
    });
  };
  renderTrackSelectors();

  $('#pl-cancel').onclick = closeDrawer;
  $('#pl-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('封面仍在上传中，请等待完成或先取消上传');
      return;
    }
    const title = $('#pl-title').value.trim();
    if (!title) {
      toast('请填写歌单名称');
      return;
    }
    const id = existing?.id || slugId($('#pl-kind').value === 'album' ? 'a' : 'p');
    const payload = {
      id,
      title,
      kind: $('#pl-kind').value,
      artist: $('#pl-artist').value.trim() || null,
      suits: $('#pl-suits').value.trim(),
      description: $('#pl-desc').value.trim(),
      cover_url: $('#pl-cover').value.trim() || null,
      sort_order: Number.parseInt($('#pl-sort').value, 10) || 0,
      is_public: isPublic,
    };

    const btn = $('#pl-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const res = isEdit
        ? await supabase.from('playlists').update(payload).eq('id', existing.id)
        : await supabase.from('playlists').insert(payload);
      if (res.error) throw res.error;

      const delLinks = await supabase.from('playlist_tracks').delete().eq('playlist_id', id);
      if (delLinks.error) throw delLinks.error;

      if (selectedIds.length > 0) {
        const rows = selectedIds.map((trackId, index) => ({
          playlist_id: id,
          track_id: trackId,
          position: index + 1,
        }));
        const insLinks = await supabase.from('playlist_tracks').insert(rows);
        if (insLinks.error) throw insLinks.error;
      }

      closeDrawer();
      toast(`歌单「${title}」已保存`);
      await fetchAllData();
    } catch (err) {
      toast(`保存失败：${err.message}`);
      btn.disabled = false;
      btn.textContent = '保存歌单与曲目';
    }
  };
}

/* ---------------- 页面 5：每日诗句 ---------------- */
function renderQuotesView(el) {
  el.innerHTML = `
    <div class="toolbar">
      <div class="muted">共 ${state.quotes.length} 条排期诗句 · App 首页每日按发布日期自动展示最新一条</div>
      <div class="grow"></div>
      <button type="button" class="btn primary" id="qt-add">${ic('plus', 15)} 新增每日诗句</button>
    </div>

    <div class="quote-grid">
      ${
        state.quotes.length
          ? state.quotes
              .map(
                (q) => `
              <article class="quote-card style-${esc(q.poster_style || 'warm')}">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span class="pill">${esc(q.publish_date)}</span>
                  <span class="muted" style="font-size:11.5px">${esc(q.poster_style || 'warm')}</span>
                </div>
                <q>${(q.lines || []).map((l) => esc(l)).join('<br />')}</q>
                <div class="muted" style="font-size:12px">
                  ${esc(q.author || '半拍')}${q.lunar_label ? ` · ${esc(q.lunar_label)}` : ''}
                </div>
                <div class="foot">
                  <button type="button" class="btn sm" data-edit-qt="${esc(q.id)}">${ic('edit', 13)} 编辑</button>
                  <button type="button" class="btn ghost sm bad" data-del-qt="${esc(q.id)}">${ic('trash', 14)}</button>
                </div>
              </article>
            `,
              )
              .join('')
          : '<div class="empty"><b>暂无每日诗句</b>点击右上角新增第一条</div>'
      }
    </div>
  `;

  $('#qt-add').onclick = () => openQuoteDrawer(null);
  $$('[data-edit-qt]', el).forEach((btn) => {
    btn.onclick = () => {
      const q = state.quotes.find((item) => item.id === btn.dataset.editQt);
      if (q) openQuoteDrawer(q);
    };
  });
  $$('[data-del-qt]', el).forEach((btn) => {
    btn.onclick = () => {
      const q = state.quotes.find((item) => item.id === btn.dataset.delQt);
      if (!q) return;
      openConfirm({
        title: '删除这条每日诗句？',
        message: (q.lines || []).join(' '),
        onConfirm: async () => {
          const { error } = await supabase.from('daily_quotes').delete().eq('id', q.id);
          if (error) throw error;
          toast('诗句已删除');
          await fetchAllData();
        },
      });
    };
  });
}

function openQuoteDrawer(existing) {
  const isEdit = Boolean(existing);
  const today = new Date().toISOString().slice(0, 10);

  openDrawer(
    isEdit ? '编辑每日诗句' : '新增每日诗句',
    `
      <div class="form-section">
        <div class="form-row">
          <label>诗句正文（每行一句，建议 2 行）</label>
          <textarea id="qt-lines" placeholder="把今天过得慢一点，&#10;也是一种勇气。">${esc((existing?.lines || []).join('\n'))}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>出处 / 作者</label>
            <input type="text" id="qt-author" value="${esc(existing?.author || '半拍')}" />
          </div>
          <div class="form-row">
            <label>发布日期（唯一）</label>
            <input type="date" id="qt-date" value="${esc(existing?.publish_date || today)}" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>节气 / 农历副标</label>
            <input type="text" id="qt-lunar" value="${esc(existing?.lunar_label || '')}" placeholder="例如：冬月十五 · 周六" />
          </div>
          <div class="form-row">
            <label>卡片风格</label>
            <select id="qt-style">
              <option value="warm" ${(existing?.poster_style || 'warm') === 'warm' ? 'selected' : ''}>暖杏微光 (warm)</option>
              <option value="mist" ${existing?.poster_style === 'mist' ? 'selected' : ''}>冷雾浅蓝 (mist)</option>
              <option value="night" ${existing?.poster_style === 'night' ? 'selected' : ''}>深蓝夜潮 (night)</option>
            </select>
          </div>
        </div>
      </div>
    `,
    `
      <button type="button" class="btn" id="qt-cancel">取消</button>
      <button type="button" class="btn primary" id="qt-save">保存诗句</button>
    `,
  );

  $('#qt-cancel').onclick = closeDrawer;
  $('#qt-save').onclick = async () => {
    const lines = $('#qt-lines')
      .value.split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) {
      toast('请至少输入一行诗句');
      return;
    }
    const payload = {
      lines,
      author: $('#qt-author').value.trim() || '半拍',
      lunar_label: $('#qt-lunar').value.trim(),
      publish_date: $('#qt-date').value,
      poster_style: $('#qt-style').value,
    };
    const btn = $('#qt-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    const res = isEdit
      ? await supabase.from('daily_quotes').update(payload).eq('id', existing.id)
      : await supabase.from('daily_quotes').insert({ id: slugId('q'), ...payload });
    if (res.error) {
      toast(`保存失败：${res.error.message}`);
      btn.disabled = false;
      btn.textContent = '保存诗句';
      return;
    }
    closeDrawer();
    toast('每日诗句已保存');
    await fetchAllData();
  };
}

/* ---------------- 页面 2.5：开屏引导高清视频管理 ---------------- */
function onboardingSlotLabel(slot) {
  return slot === 'act3_preview' ? '第 3 幕 · 实拍氛围画报' : '第 2 幕 · 自然声景轮播';
}

function renderOnboardingView(el) {
  const all = [...state.onboardingVideos].sort(
    (a, b) => (a.slot === b.slot ? (a.sort_order ?? 0) - (b.sort_order ?? 0) : a.slot.localeCompare(b.slot)),
  );
  const act2Count = all.filter((v) => v.slot === 'act2_nature').length;
  const act3Count = all.filter((v) => v.slot === 'act3_preview').length;
  const list = all.filter((v) => state.onboardingSlot === 'all' || v.slot === state.onboardingSlot);

  el.innerHTML = `
    <div class="toolbar">
      <div class="seg">
        <button type="button" class="${state.onboardingSlot === 'all' ? 'on' : ''}" data-ob-slot="all">全部 (${all.length})</button>
        <button type="button" class="${state.onboardingSlot === 'act2_nature' ? 'on' : ''}" data-ob-slot="act2_nature">第 2 幕 · 自然声景轮播 (${act2Count})</button>
        <button type="button" class="${state.onboardingSlot === 'act3_preview' ? 'on' : ''}" data-ob-slot="act3_preview">第 3 幕 · 实拍氛围画报 (${act3Count})</button>
      </div>
      <div class="grow"></div>
      <button type="button" class="btn primary" id="ob-add">${ic('plus', 15)} 上传引导视频</button>
    </div>

    ${
      list.length
        ? `<div class="ob-grid">
            ${list
              .map((v) => {
                const isAct3 = v.slot === 'act3_preview';
                return `
                  <article class="ob-card ${v.is_active ? '' : 'inactive'}">
                    <div class="ob-preview-box" data-ob-zoom="${esc(v.id)}" title="点击放大预播">
                      ${
                        isRemoteUrl(v.video_url)
                          ? `<video src="${esc(v.video_url)}" ${isRemoteUrl(v.poster_url) ? `poster="${esc(v.poster_url)}"` : ''} muted loop playsinline autoplay preload="metadata"></video>`
                          : isRemoteUrl(v.poster_url)
                            ? `<img src="${esc(v.poster_url)}" alt="" />`
                            : ''
                      }
                      <div class="ob-preview-scrim"></div>
                      <div class="ob-preview-top">
                        <span class="ob-slot-badge ${isAct3 ? 'act3' : ''}">${esc(isAct3 ? '第 3 幕 · 实拍画报' : '第 2 幕 · 自然轮播')}</span>
                        <span class="ob-dur-badge">${v.duration_sec || 5}s</span>
                      </div>
                      <div class="ob-preview-bottom">
                        <h3>${esc(v.title)}</h3>
                        <p>${esc(v.subtitle || '未填写副文案')}</p>
                      </div>
                      <span class="ob-zoom-hint">放大预播</span>
                    </div>
                    <div class="ob-card-body">
                      <div class="ob-meta-row">
                        <div class="ob-sort-group">
                          <span class="muted">权重 #${v.sort_order ?? 0}</span>
                          <button type="button" class="btn ghost sm" data-ob-move="${esc(v.id)}" data-dir="-1" title="上移权重">${ic('up', 13)}</button>
                          <button type="button" class="btn ghost sm" data-ob-move="${esc(v.id)}" data-dir="1" title="下移权重">${ic('down', 13)}</button>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px">
                          <span class="muted" style="font-size:11.5px">${v.is_active ? '已启用' : '已停用'}</span>
                          <button type="button" class="switch ${v.is_active ? 'on' : ''}" data-ob-toggle="${esc(v.id)}" aria-label="启用或停用"></button>
                        </div>
                      </div>
                      <div class="ob-card-foot">
                        <span class="muted" style="font-size:11.5px">${fmtDateTime(v.updated_at || v.created_at)}</span>
                        <div style="display:flex;gap:6px">
                          <button type="button" class="btn sm" data-ob-edit="${esc(v.id)}">${ic('edit', 13)} 编辑</button>
                          <button type="button" class="btn ghost sm bad" data-ob-del="${esc(v.id)}">${ic('trash', 14)}</button>
                        </div>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
        : '<div class="card"><div class="empty"><b>当前幕次暂无引导视频</b>点击右上角「上传引导视频」，上传高清竖屏 MP4/MOV/WebM 即可在 App 开屏实时生效</div></div>'
    }
  `;

  $$('[data-ob-slot]', el).forEach((btn) => {
    btn.onclick = () => {
      state.onboardingSlot = btn.dataset.obSlot;
      renderOnboardingView(el);
    };
  });

  $('#ob-add').onclick = () => openOnboardingDrawer(null);

  $$('[data-ob-zoom]', el).forEach((box) => {
    box.onclick = () => {
      const v = state.onboardingVideos.find((item) => item.id === box.dataset.obZoom);
      if (v && isRemoteUrl(v.video_url)) openVideoLightbox(v);
    };
  });

  $$('[data-ob-edit]', el).forEach((btn) => {
    btn.onclick = () => {
      const v = state.onboardingVideos.find((item) => item.id === btn.dataset.obEdit);
      if (v) openOnboardingDrawer(v);
    };
  });

  $$('[data-ob-toggle]', el).forEach((btn) => {
    btn.onclick = async () => {
      const v = state.onboardingVideos.find((item) => item.id === btn.dataset.obToggle);
      if (!v) return;
      const next = !v.is_active;
      btn.disabled = true;
      const { error } = await supabase
        .from('onboarding_videos')
        .update({ is_active: next })
        .eq('id', v.id);
      if (error) {
        toast(`更新失败：${error.message}`);
        btn.disabled = false;
        return;
      }
      v.is_active = next;
      toast(next ? `「${v.title}」已启用并下发至 App` : `「${v.title}」已停用`);
      renderWorkspace();
    };
  });

  $$('[data-ob-move]', el).forEach((btn) => {
    btn.onclick = async () => {
      const v = state.onboardingVideos.find((item) => item.id === btn.dataset.obMove);
      if (!v) return;
      const dir = Number(btn.dataset.dir) || 0;
      const nextOrder = Math.max(0, (Number(v.sort_order) || 0) + dir);
      btn.disabled = true;
      const { error } = await supabase
        .from('onboarding_videos')
        .update({ sort_order: nextOrder })
        .eq('id', v.id);
      if (error) {
        toast(`调整权重失败：${error.message}`);
        btn.disabled = false;
        return;
      }
      v.sort_order = nextOrder;
      toast(`「${v.title}」排序权重已调整为 #${nextOrder}`);
      renderOnboardingView(el);
    };
  });

  $$('[data-ob-del]', el).forEach((btn) => {
    btn.onclick = () => {
      const v = state.onboardingVideos.find((item) => item.id === btn.dataset.obDel);
      if (!v) return;
      openConfirm({
        title: `删除开屏引导视频「${v.title}」？`,
        message: '删除后该视频将立刻从 App 开屏引导轮播中移除，此操作不可撤销。',
        onConfirm: async () => {
          const { error } = await supabase.from('onboarding_videos').delete().eq('id', v.id);
          if (error) throw error;
          state.onboardingVideos = state.onboardingVideos.filter((item) => item.id !== v.id);
          toast(`「${v.title}」已删除`);
          renderWorkspace();
        },
      });
    };
  });
}

function openOnboardingDrawer(existing) {
  const isEdit = Boolean(existing);
  const defaultSlot = existing?.slot || (state.onboardingSlot === 'act3_preview' ? 'act3_preview' : 'act2_nature');
  const nextSortDefault =
    existing?.sort_order ??
    (state.onboardingVideos.filter((v) => v.slot === defaultSlot).reduce((m, v) => Math.max(m, v.sort_order || 0), 0) + 1);
  let isActive = existing ? Boolean(existing.is_active) : true;

  openDrawer(
    isEdit ? `编辑开屏视频 · ${existing.title}` : '上传开屏引导视频',
    `
      <div class="form-section">
        <div class="form-section-title">投放配置</div>
        <div class="form-row">
          <label>投放幕次</label>
          <select id="ob-slot">
            <option value="act2_nature" ${defaultSlot === 'act2_nature' ? 'selected' : ''}>第 2 幕 · 自然声景轮播（全出血高清轮播）</option>
            <option value="act3_preview" ${defaultSlot === 'act3_preview' ? 'selected' : ''}>第 3 幕 · 实拍氛围画报（产品展示主卡）</option>
          </select>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>标题 *</label>
            <input type="text" id="ob-title" value="${esc(existing?.title || '')}" placeholder="例如：深海水母" />
          </div>
          <div class="form-row">
            <label>副文案</label>
            <input type="text" id="ob-subtitle" value="${esc(existing?.subtitle || '')}" placeholder="例如：深海失重频率" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>单条轮播秒数（2–60 秒）</label>
            <input type="number" id="ob-dur" min="2" max="60" value="${existing?.duration_sec ?? 5}" />
          </div>
          <div class="form-row">
            <label>排序权重（越小越靠前）</label>
            <input type="number" id="ob-sort" value="${nextSortDefault}" />
          </div>
        </div>
        <div class="toggle-card">
          <span>上线启用（App 开屏实时拉取）</span>
          <button type="button" class="switch ${isActive ? 'on' : ''}" id="ob-active"></button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">高清视频直传（阿里云 OSS · onboarding）</div>
        <div class="dropzone" id="dz-ob-video">
          <input type="file" id="up-ob-video" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" />
          <div class="dropzone-title">${ic('upload', 15)} 点击或拖拽上传竖屏高清视频（MP4 / MOV / WebM）</div>
          <div class="dropzone-sub">支持最大 500MB（阿里云 OSS 分片直传）· 上传后将自动截取高清首帧作为海报图</div>
        </div>
        <div id="st-ob-video"></div>
        <div id="tip-ob-video"></div>
        <div class="url-input-row">
          <input type="url" id="ob-video-url" value="${esc(existing?.video_url || '')}" placeholder="https://banpai-media.zmokk.cn/onboarding/..." />
          <button type="button" class="btn sm ghost" id="clr-ob-video">清空</button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">视频首帧海报图（自动抽帧，支持手动替换）</div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
          <label class="btn sm" style="cursor:pointer">
            ${ic('upload', 13)} 手动上传封面图
            <input type="file" id="up-ob-poster" accept="image/jpeg,image/png,image/webp,image/avif" style="display:none" />
          </label>
          <span class="muted" style="font-size:11.5px">首帧缓冲期间先显海报，确保零黑屏</span>
        </div>
        <div id="st-ob-poster"></div>
        <div class="url-input-row">
          <input type="url" id="ob-poster-url" value="${esc(existing?.poster_url || '')}" placeholder="https://banpai-media.zmokk.cn/onboarding/..." />
          <button type="button" class="btn sm ghost" id="clr-ob-poster">清空</button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">竖屏静音循环实时效果预览</div>
        <div id="pv-ob-phone"></div>
      </div>
    `,
    `
      <button type="button" class="btn" id="ob-cancel">取消</button>
      <button type="button" class="btn primary" id="ob-save">${isEdit ? '保存并同步到 App' : '发布至开屏引导'}</button>
    `,
  );

  $('#ob-active').onclick = () => {
    isActive = !isActive;
    $('#ob-active').classList.toggle('on', isActive);
  };

  const renderPhonePreview = () => {
    const vUrl = $('#ob-video-url').value.trim();
    const pUrl = $('#ob-poster-url').value.trim();
    const title = $('#ob-title').value.trim() || '自然声景';
    const sub = $('#ob-subtitle').value.trim();
    const slot = $('#ob-slot').value;
    const headline = slot === 'act3_preview' ? '看得见的平静，陪你慢半拍' : '让精神，回归自然';
    const mediaHtml = isRemoteUrl(vUrl)
      ? `<video src="${esc(vUrl)}" ${isRemoteUrl(pUrl) ? `poster="${esc(pUrl)}"` : ''} muted loop playsinline autoplay></video>`
      : isRemoteUrl(pUrl)
        ? `<img src="${esc(pUrl)}" alt="" />`
        : '<div style="width:100%;height:100%;display:grid;place-items:center;color:#9aa4b2;font-size:12px;padding:16px;text-align:center">上传视频后将在此静音循环预览竖屏效果</div>';

    $('#pv-ob-phone').innerHTML = `
      <div class="ob-drawer-phone">
        ${mediaHtml}
        <div class="ob-drawer-phone-scrim"></div>
        <div class="ob-drawer-phone-copy">
          <small>• ${esc(title)}${sub ? ` · ${esc(sub)}` : ''}</small>
          <b>${esc(headline)}</b>
        </div>
      </div>
    `;
  };

  const handleVideoFile = async (file) => {
    const statusEl = $('#st-ob-video');
    const tipEl = $('#tip-ob-video');
    if (file.size > MAX_UPLOAD_BYTES) {
      tipEl.innerHTML = '';
      statusEl.innerHTML = `<div class="upload-status err">视频体积 ${fmtBytes(file.size)} 超过 500MB 上限（支持最大 500MB 阿里云 OSS 分片直传），请先压缩后上传</div>`;
      return;
    }
    renderVideoOptimizeTip(tipEl, file);
    const { controller, done } = beginSlotUpload('ob-video');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const [uploadRes, posterBlob] = await Promise.all([
        uploadToOss({
          folder: 'onboarding',
          file,
          fallbackContentType: 'video/mp4',
          onProgress,
          controller,
        }),
        extractVideoPosterBlob(file),
      ]);
      if (controller.cancelled) throw new UploadCancelledError();
      $('#ob-video-url').value = uploadRes.publicUrl;
      let posterNote = '';
      if (posterBlob) {
        try {
          const posterFile = new File([posterBlob], `${file.name.replace(/\.[^.]+$/, '')}-poster.jpg`, {
            type: 'image/jpeg',
          });
          const posterRes = await uploadToOss({
            folder: 'onboarding',
            file: posterFile,
            fallbackContentType: 'image/jpeg',
            controller,
          });
          $('#ob-poster-url').value = posterRes.publicUrl;
          $('#st-ob-poster').innerHTML = '<div class="upload-status ok">已自动截取高清首帧并直传至阿里云 OSS</div>';
          posterNote = '，并已自动生成高清首帧图';
        } catch (pErr) {
          if (!pErr?.isCancelled) {
            $('#st-ob-poster').innerHTML = `<div class="upload-status err">首帧上传失败（可手动补传）：${esc(pErr.message)}</div>`;
          }
        }
      }
      const modeLabel = uploadRes.mode === 'multipart' ? `，OSS 分片 ${uploadRes.totalParts} 片完成` : '';
      statusEl.innerHTML = `<div class="upload-status ok">高清视频上传成功（${fmtBytes(file.size)}${modeLabel}）${posterNote}</div>`;
      renderPhonePreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消引导视频上传，OSS 分片缓存已清理</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  };

  wireDropzone('#dz-ob-video', '#up-ob-video', handleVideoFile);

  $('#up-ob-poster').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const statusEl = $('#st-ob-poster');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">首帧封面体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('ob-poster');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'onboarding',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#ob-poster-url').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">首帧封面已直传至阿里云 OSS</div>';
      renderPhonePreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消首帧封面上传</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  };

  ['#ob-video-url', '#ob-poster-url', '#ob-title', '#ob-subtitle', '#ob-slot'].forEach((sel) => {
    $(sel).oninput = renderPhonePreview;
    $(sel).onchange = renderPhonePreview;
  });
  $('#clr-ob-video').onclick = () => {
    $('#ob-video-url').value = '';
    $('#tip-ob-video').innerHTML = '';
    renderPhonePreview();
  };
  $('#clr-ob-poster').onclick = () => {
    $('#ob-poster-url').value = '';
    renderPhonePreview();
  };

  renderPhonePreview();

  $('#ob-cancel').onclick = closeDrawer;
  $('#ob-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('视频或海报仍在上传中，请等待完成或先取消上传');
      return;
    }
    const title = $('#ob-title').value.trim();
    const videoUrl = $('#ob-video-url').value.trim();
    const dur = Math.max(2, Math.min(60, Number.parseInt($('#ob-dur').value, 10) || 5));
    const sortOrder = Number.parseInt($('#ob-sort').value, 10) || 0;

    if (!title) {
      toast('请填写视频标题');
      $('#ob-title').focus();
      return;
    }
    if (!isRemoteUrl(videoUrl)) {
      toast('请先上传视频或填写有效的 https:// 视频链接');
      $('#ob-video-url').focus();
      return;
    }

    const payload = {
      slot: $('#ob-slot').value,
      title,
      subtitle: $('#ob-subtitle').value.trim(),
      video_url: videoUrl,
      poster_url: $('#ob-poster-url').value.trim() || null,
      duration_sec: dur,
      sort_order: sortOrder,
      is_active: isActive,
    };

    const btn = $('#ob-save');
    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      const res = isEdit
        ? await supabase.from('onboarding_videos').update(payload).eq('id', existing.id).select().single()
        : await supabase.from('onboarding_videos').insert(payload).select().single();
      if (res.error) throw res.error;
      closeDrawer();
      toast(isEdit ? `「${title}」已更新并实时下发` : `「${title}」已上线至开屏引导`);
      await fetchAllData();
    } catch (err) {
      toast(`保存失败：${err.message}`);
      btn.disabled = false;
      btn.textContent = isEdit ? '保存并同步到 App' : '发布至开屏引导';
    }
  };
}

/* ---------------- 页面 6：半拍小窝审核 & 用户举报 ---------------- */
function diaryStatusLabel(status) {
  return (
    {
      approved: '已通过',
      pending: '待审核',
      rejected: '已拒绝',
      self_only: '仅本人可见',
    }[status] || status
  );
}

function reportStatusLabel(status) {
  return (
    {
      pending: '待处理',
      reviewed: '已处理',
      dismissed: '已忽略',
    }[status] || status
  );
}

function reportTargetLabel(type) {
  return (
    {
      diary_post: '半拍小窝',
      diary_comment: '评论',
      user: '用户',
    }[type] || type
  );
}

/* ---------------- 页面：白噪音库（public.ambient_sounds） ---------------- */
function ambientCategoryLabel(cat) {
  return cat === 'baby' ? '哄睡专用' : '自然声景';
}

function ambientNameById(id) {
  if (!id) return '未绑定';
  return state.ambientSounds.find((a) => a.id === id)?.name || id;
}

function trackTitleById(id) {
  if (!id) return '未绑定';
  return state.tracks.find((t) => t.id === id)?.title || id;
}

function formatComboRefList(combos) {
  if (!Array.isArray(combos) || combos.length === 0) return '';
  if (combos.length === 1) return `「${combos[0].title}」`;
  const preview = combos
    .slice(0, 2)
    .map((c) => `「${c.title}」`)
    .join('');
  return `${preview}等 ${combos.length} 个`;
}

function getComboBindingIssues(c) {
  const missingPrimaryTrack =
    c.primary_kind === 'track' &&
    (!c.primary_track_id || !state.tracks.some((t) => t.id === c.primary_track_id));
  const missingPrimaryAmbient =
    c.primary_kind === 'ambient' &&
    (!c.primary_ambient_id || !state.ambientSounds.some((a) => a.id === c.primary_ambient_id));
  const missingSecondaryAmbient =
    !c.secondary_ambient_id || !state.ambientSounds.some((a) => a.id === c.secondary_ambient_id);

  const missingParts = [];
  if (missingPrimaryTrack) missingParts.push('待绑定曲目');
  if (missingPrimaryAmbient) missingParts.push('待绑定主白噪音');
  if (missingSecondaryAmbient) missingParts.push('待绑定辅白噪音');

  const hasIssue = missingParts.length > 0;
  let badgeText = '';
  if (hasIssue) {
    const suffix = c.is_active ? '（请尽快重绑）' : '（已自动下架）';
    badgeText = `${missingParts.join(' / ')}${suffix}`;
  }

  return {
    missingPrimaryTrack,
    missingPrimaryAmbient,
    missingSecondaryAmbient,
    hasIssue,
    badgeText,
  };
}

function fmtPct(v) {
  const num = Math.max(0, Math.min(1, Number(v) || 0));
  return `${Math.round(num * 100)}%`;
}

function renderAmbientAccessTogglePillHtml(ambient, compact = false) {
  const free = isAmbientFree(ambient);
  const freeLabel = compact ? '免费' : '免费开放';
  const vipLabel = 'VIP 专属';
  return `
    <div class="access-pill-seg ${compact ? 'compact' : ''}" role="group" aria-label="设置白噪音「${esc(ambient.name)}」收费权限">
      <button
        type="button"
        class="access-pill-btn free ${free ? 'on' : ''}"
        data-set-ambient-free="${esc(ambient.id)}"
        data-free-val="true"
        aria-pressed="${free ? 'true' : 'false'}"
        title="${free ? '当前为免费开放' : '切换为免费（所有用户可听）'}"
      >${freeLabel}</button>
      <button
        type="button"
        class="access-pill-btn vip vip-warm ${!free ? 'on' : ''}"
        data-set-ambient-free="${esc(ambient.id)}"
        data-free-val="false"
        aria-pressed="${!free ? 'true' : 'false'}"
        title="${!free ? '当前为 VIP 会员专属' : '切换为 VIP 会员专属'}"
      >${ic('crown', compact ? 11 : 12)} ${vipLabel}</button>
    </div>
  `;
}

async function toggleAmbientFreeStatus(ambientId, nextIsFree, triggerBtn) {
  const item = state.ambientSounds.find((a) => a.id === ambientId);
  if (!item) return;
  const curIsFree = isAmbientFree(item);
  if (curIsFree === nextIsFree) return;

  const group = triggerBtn?.closest('.access-pill-seg');
  const groupBtns = group ? $$('button', group) : triggerBtn ? [triggerBtn] : [];
  groupBtns.forEach((b) => {
    b.disabled = true;
  });

  try {
    const { error } = await supabase
      .from('ambient_sounds')
      .update({ is_free: nextIsFree })
      .eq('id', ambientId);
    if (error) {
      if (isMissingSchemaError(error, 'is_free')) {
        toast('请先在 Supabase 执行 0014_ambient_sounds_is_free.sql 迁移以启用 ambient_sounds.is_free 字段');
      } else {
        toast(`切换白噪音权限失败：${error.message}`);
      }
      groupBtns.forEach((b) => {
        b.disabled = false;
      });
      return;
    }
    item.is_free = nextIsFree;
    toast(`白噪音「${item.name}」已设为 ${nextIsFree ? '免费开放' : 'VIP 会员专属'}`);
    renderWorkspace();
  } catch (err) {
    toast(`切换白噪音权限失败：${err?.message || err}`);
    groupBtns.forEach((b) => {
      b.disabled = false;
    });
  }
}

function renderAmbientView(el) {
  const babyCount = state.ambientSounds.filter((a) => a.category === 'baby').length;
  const natureCount = state.ambientSounds.filter((a) => a.category === 'nature').length;
  const freeAmbientCount = state.ambientSounds.filter((a) => isAmbientFree(a)).length;
  const vipAmbientCount = state.ambientSounds.length - freeAmbientCount;
  const duckPct = parseDuckingReducePercent(state.ambientDuckingReducePercent);
  const keepPct = 100 - duckPct;
  const list = state.ambientSounds
    .filter((a) => {
      if (state.ambientCategory !== 'all' && a.category !== state.ambientCategory) return false;
      const free = isAmbientFree(a);
      if (state.ambientAccess === 'free' && !free) return false;
      if (state.ambientAccess === 'vip' && free) return false;
      return true;
    })
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)));

  el.innerHTML = `
    <div class="card ducking-card">
      <div class="card-h ducking-card-head">
        <div>
          <h2>混音自动压低音乐音量</h2>
          <div class="sub" id="ducking-preview-text">
            白噪音开启时，歌曲音量自动降低 <b>${duckPct}%</b>（保留 <b>${keepPct}%</b> 音量），暂停白噪音后恢复原音量
          </div>
        </div>
        <div class="grow"></div>
        <span class="pill sky">全局生效 · App / 小程序实时读取</span>
      </div>
      <div class="card-b ducking-card-body">
        <div class="ducking-controls">
          <div class="ducking-slider-wrap">
            <div class="ducking-scale">
              <span>0%（不降低）</span>
              <span>推荐 55%</span>
              <span>90%（最大压低）</span>
            </div>
            <input
              type="range"
              id="ducking-range"
              class="ducking-range"
              min="0"
              max="90"
              step="1"
              value="${duckPct}"
              aria-label="同时播放时歌曲音量降低百分比"
            />
            <div class="ducking-meter" aria-hidden="true">
              <div class="ducking-meter-keep" id="ducking-meter-keep" style="width:${keepPct}%"></div>
              <div class="ducking-meter-cut" id="ducking-meter-cut" style="width:${duckPct}%"></div>
            </div>
            <div class="ducking-meter-legend">
              <span>歌曲保留 <b class="num" id="ducking-keep-val">${keepPct}%</b></span>
              <span>自动压低 <b class="num" id="ducking-cut-val">${duckPct}%</b></span>
            </div>
          </div>
          <div class="ducking-input-group">
            <label for="ducking-number">降低幅度</label>
            <div class="ducking-num-box">
              <input
                type="number"
                id="ducking-number"
                min="0"
                max="90"
                step="1"
                value="${duckPct}"
                aria-label="降低百分比数值"
              />
              <span>%</span>
            </div>
          </div>
          <div class="ducking-actions">
            <button type="button" class="btn primary" id="btn-save-ducking">${ic('check', 14)} 保存混音设置</button>
            ${
              state.ambientDuckingUpdatedAt
                ? `<div class="muted ducking-updated">最近保存：${esc(fmtDateTime(state.ambientDuckingUpdatedAt))}</div>`
                : '<div class="muted ducking-updated">默认降低 55%</div>'
            }
          </div>
        </div>
      </div>
    </div>

    ${renderReverbSettingsCardHtml('ambient')}

    <div class="toolbar">
      <div class="seg">
        <button type="button" class="${state.ambientCategory === 'all' ? 'on' : ''}" data-acat="all">全部 (${state.ambientSounds.length})</button>
        <button type="button" class="${state.ambientCategory === 'baby' ? 'on' : ''}" data-acat="baby">哄睡专用 (${babyCount})</button>
        <button type="button" class="${state.ambientCategory === 'nature' ? 'on' : ''}" data-acat="nature">自然声景 (${natureCount})</button>
      </div>
      <label class="field">
        <span class="muted">收费权限</span>
        <select id="amb-access">
          <option value="all" ${state.ambientAccess === 'all' ? 'selected' : ''}>全部权限</option>
          <option value="free" ${state.ambientAccess === 'free' ? 'selected' : ''}>免费开放 (${freeAmbientCount})</option>
          <option value="vip" ${state.ambientAccess === 'vip' ? 'selected' : ''}>VIP 专属 (${vipAmbientCount})</option>
        </select>
      </label>
      <div class="grow"></div>
      <span class="muted" style="font-size:12px">已启用 ${state.ambientSounds.filter((a) => a.is_active).length} / ${state.ambientSounds.length} · 免费 ${freeAmbientCount} · VIP ${vipAmbientCount} · 动态视频 ${state.ambientSounds.filter((a) => isRemoteUrl(a.video_url)).length}</span>
      <button type="button" class="btn primary sm" id="btn-new-ambient">${ic('plus', 14)} 新增白噪音</button>
    </div>

    <div class="card">
      <div class="card-b table-wrap">
        ${
          list.length
            ? `
          <table>
            <thead>
              <tr>
                <th>白噪音</th>
                <th>分类</th>
                <th>收费权限（点击切换）</th>
                <th>线上试听（OSS）</th>
                <th>混音参数</th>
                <th>排序</th>
                <th>启用</th>
                <th class="r">操作</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((a) => {
                  const free = isAmbientFree(a);
                  return `
                <tr>
                  <td>
                    <div class="cell-media">
                      ${renderThumb(a.cover_url, a.name, a.category === 'baby' ? '#F3E5DE' : '#DCEBE4')}
                      <div>
                        <div class="cell-title-row">
                          <b>${esc(a.name)}</b>
                          ${
                            free
                              ? '<span class="pill good pill-inline">免费</span>'
                              : `<span class="pill vip-warm pill-inline">${ic('crown', 11)} VIP 专属</span>`
                          }
                          ${isRemoteUrl(a.video_url) ? `<span class="pill dark pill-inline">${ic('video', 11)} 动态视频</span>` : ''}
                        </div>
                        <small>${esc(a.subtitle || '—')} · <code>${esc(a.id)}</code></small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="pill ${a.category === 'baby' ? 'coral' : 'sky'}">${esc(ambientCategoryLabel(a.category))}</span>
                  </td>
                  <td>
                    ${renderAmbientAccessTogglePillHtml(a, true)}
                  </td>
                  <td>
                    ${
                      isRemoteUrl(a.audio_url)
                        ? `<audio class="ambient-inline-audio" controls preload="none" loop src="${esc(a.audio_url)}"></audio>`
                        : '<span class="pill warn">未配置音频</span>'
                    }
                  </td>
                  <td>
                    <div class="vol-meter-stack">
                      <div class="vol-meter-row">
                        <div class="vol-meter-head"><span>默认音量</span><b class="num">${fmtPct(a.default_volume)}</b></div>
                        <div class="vol-meter-track"><div class="vol-meter-fill" style="width:${fmtPct(a.default_volume)}"></div></div>
                      </div>
                      <div class="vol-meter-row">
                        <div class="vol-meter-head"><span>叠放音乐压低</span><b class="num">${fmtPct(a.music_duck_ratio)}</b></div>
                        <div class="vol-meter-track"><div class="vol-meter-fill secondary" style="width:${fmtPct(a.music_duck_ratio)}"></div></div>
                      </div>
                    </div>
                  </td>
                  <td class="num">${a.sort_order ?? 0}</td>
                  <td>
                    <button type="button" class="switch ${a.is_active ? 'on' : ''}" data-amb-toggle="${esc(a.id)}" aria-label="切换启用状态"></button>
                  </td>
                  <td class="r">
                    <div style="display:inline-flex;gap:6px;align-items:center">
                      <button type="button" class="btn ghost sm" data-edit-amb="${esc(a.id)}">${ic('edit', 14)} 编辑</button>
                      <button type="button" class="btn ghost sm bad" data-del-amb="${esc(a.id)}">${ic('trash', 14)}</button>
                    </div>
                  </td>
                </tr>
              `;
                })
                .join('')}
            </tbody>
          </table>
        `
            : '<div class="empty"><b>当前筛选条件下暂无白噪音</b>调整分类/权限筛选或点击右上角「新增白噪音」上传 MP3 循环声景</div>'
        }
      </div>
    </div>
  `;

  const duckRange = $('#ducking-range', el);
  const duckNumber = $('#ducking-number', el);
  const duckPreview = $('#ducking-preview-text', el);
  const duckKeepBar = $('#ducking-meter-keep', el);
  const duckCutBar = $('#ducking-meter-cut', el);
  const duckKeepVal = $('#ducking-keep-val', el);
  const duckCutVal = $('#ducking-cut-val', el);
  const saveDuckBtn = $('#btn-save-ducking', el);

  let pendingDuckPct = duckPct;
  const syncDuckUi = (rawValue, syncNumberInput = true) => {
    const pct = parseDuckingReducePercent(rawValue, pendingDuckPct);
    pendingDuckPct = pct;
    const keep = 100 - pct;
    if (duckRange) duckRange.value = String(pct);
    if (duckNumber && syncNumberInput) duckNumber.value = String(pct);
    if (duckPreview) {
      duckPreview.innerHTML = `白噪音开启时，歌曲音量自动降低 <b>${pct}%</b>（保留 <b>${keep}%</b> 音量），暂停白噪音后恢复原音量`;
    }
    if (duckKeepBar) duckKeepBar.style.width = `${keep}%`;
    if (duckCutBar) duckCutBar.style.width = `${pct}%`;
    if (duckKeepVal) duckKeepVal.textContent = `${keep}%`;
    if (duckCutVal) duckCutVal.textContent = `${pct}%`;
  };

  if (duckRange) {
    duckRange.oninput = () => syncDuckUi(duckRange.value, true);
  }
  if (duckNumber) {
    duckNumber.oninput = () => {
      if (duckNumber.value === '') return;
      syncDuckUi(duckNumber.value, false);
    };
    duckNumber.onchange = () => syncDuckUi(duckNumber.value, true);
    duckNumber.onblur = () => syncDuckUi(duckNumber.value, true);
  }
  if (saveDuckBtn) {
    saveDuckBtn.onclick = async () => {
      const nextPct = parseDuckingReducePercent(duckNumber ? duckNumber.value : pendingDuckPct);
      syncDuckUi(nextPct, true);
      saveDuckBtn.disabled = true;
      saveDuckBtn.textContent = '保存中…';
      try {
        const { data, error } = await supabase
          .from('app_settings')
          .upsert(
            {
              key: 'ambient_ducking',
              value: { reduce_percent: nextPct },
            },
            { onConflict: 'key' },
          )
          .select('key, value, updated_at')
          .single();
        if (error) {
          toast(`保存混音设置失败：${error.message}`);
          return;
        }
        state.ambientDuckingReducePercent = parseDuckingReducePercent(data?.value, nextPct);
        state.ambientDuckingUpdatedAt = data?.updated_at || new Date().toISOString();
        toast(`混音设置已保存：白噪音开启时歌曲音量降低 ${state.ambientDuckingReducePercent}%（保留 ${100 - state.ambientDuckingReducePercent}%）`);
        renderAmbientView(el);
      } catch (err) {
        toast(`保存混音设置失败：${err?.message || err}`);
      } finally {
        if (saveDuckBtn.isConnected) {
          saveDuckBtn.disabled = false;
          saveDuckBtn.innerHTML = `${ic('check', 14)} 保存混音设置`;
        }
      }
    };
  }

  bindReverbSettingsCard(el, 'ambient');

  $$('[data-acat]', el).forEach((btn) => {
    btn.onclick = () => {
      state.ambientCategory = btn.dataset.acat;
      renderAmbientView(el);
    };
  });

  const ambAccessSelect = $('#amb-access', el);
  if (ambAccessSelect) {
    ambAccessSelect.onchange = (e) => {
      state.ambientAccess = e.target.value;
      renderAmbientView(el);
    };
  }

  $$('[data-set-ambient-free]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.setAmbientFree;
      const nextIsFree = btn.dataset.freeVal === 'true';
      toggleAmbientFreeStatus(id, nextIsFree, btn);
    };
  });

  $('#btn-new-ambient', el).onclick = () => openAmbientDrawer(null);

  $$('[data-amb-toggle]', el).forEach((sw) => {
    sw.onclick = async () => {
      const id = sw.dataset.ambToggle;
      const item = state.ambientSounds.find((a) => a.id === id);
      if (!item) return;
      const next = !item.is_active;
      sw.disabled = true;
      const { error } = await supabase.from('ambient_sounds').update({ is_active: next }).eq('id', id);
      sw.disabled = false;
      if (error) {
        toast(`更新状态失败：${error.message}`);
        return;
      }
      item.is_active = next;
      toast(`「${item.name}」已${next ? '启用' : '停用'}`);
      renderWorkspace();
    };
  });

  $$('[data-edit-amb]', el).forEach((btn) => {
    btn.onclick = () => {
      const item = state.ambientSounds.find((a) => a.id === btn.dataset.editAmb);
      if (item) openAmbientDrawer(item);
    };
  });

  $$('[data-del-amb]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.delAmb;
      const item = state.ambientSounds.find((a) => a.id === id);
      if (!item) return;
      const affectedCombos = state.recommendedCombos.filter(
        (c) => c.secondary_ambient_id === id || c.primary_ambient_id === id,
      );
      const comboRefText = formatComboRefList(affectedCombos);
      const message =
        affectedCombos.length > 0
          ? `该白噪音正被${comboRefText}推荐组合引用，删除后对应组合将自动下架并保留卡片信息，稍后可在「推荐组合」中重新绑定白噪音。删除后 App 与小程序将不再拉取该白噪音，此操作不可撤销。`
          : '删除后 App 与小程序将不再拉取该白噪音，此操作不可撤销。';
      openConfirm({
        title: `删除白噪音「${item.name}」？`,
        message,
        onConfirm: async () => {
          const { error } = await supabase.from('ambient_sounds').delete().eq('id', id);
          if (error) throw error;
          state.ambientSounds = state.ambientSounds.filter((a) => a.id !== id);
          if (affectedCombos.length > 0) {
            state.recommendedCombos = state.recommendedCombos.map((c) => {
              if (c.primary_ambient_id !== id && c.secondary_ambient_id !== id) return c;
              const detachedPrimary = c.primary_ambient_id === id;
              const detachedSecondary = c.secondary_ambient_id === id;
              return {
                ...c,
                primary_ambient_id: detachedPrimary ? null : c.primary_ambient_id,
                secondary_ambient_id: detachedSecondary ? null : c.secondary_ambient_id,
                is_active:
                  (c.primary_kind === 'ambient' && detachedPrimary) || detachedSecondary
                    ? false
                    : c.is_active,
              };
            });
            toast(`已删除白噪音「${item.name}」，${comboRefText}推荐组合已自动下架，可在「推荐组合」重新绑定`);
          } else {
            toast(`已删除白噪音「${item.name}」`);
          }
          renderWorkspace();
        },
      });
    };
  });
}

function openAmbientDrawer(existing) {
  const isEdit = Boolean(existing);
  const maxSort = state.ambientSounds.reduce((m, a) => Math.max(m, Number(a.sort_order) || 0), 0);
  const draft = {
    id: existing?.id || slugId('amb'),
    name: existing?.name || '',
    subtitle: existing?.subtitle || '',
    category: existing?.category === 'baby' ? 'baby' : 'nature',
    audio_url: existing?.audio_url || '',
    cover_url: existing?.cover_url || '',
    video_url: existing?.video_url || '',
    default_volume: existing?.default_volume != null ? Number(existing.default_volume) : 0.6,
    music_duck_ratio: existing?.music_duck_ratio != null ? Number(existing.music_duck_ratio) : 0.38,
    sort_order: existing?.sort_order ?? maxSort + 10,
    is_active: existing ? existing.is_active !== false : true,
    is_free: existing ? isAmbientFree(existing) : true,
  };

  openDrawer(
    isEdit ? `编辑白噪音 · ${existing.name}` : '新增白噪音',
    `
      <div class="form-section">
        <div class="form-section-title">基础信息</div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>名称 <span class="muted">必填</span></label>
            <input type="text" id="a-name" value="${esc(draft.name)}" placeholder="例如：胎内声 / 风扇声" />
          </div>
          <div class="form-row">
            <label>标识 ID ${isEdit ? '<span class="muted">只读</span>' : '<span class="muted">英文唯一键</span>'}</label>
            <input type="text" id="a-id" value="${esc(draft.id)}" ${isEdit ? 'readonly style="background:var(--surface-muted);color:var(--ink-3)"' : ''} />
          </div>
        </div>
        <div class="form-row">
          <label>副标题 / 听感说明</label>
          <input type="text" id="a-sub" value="${esc(draft.subtitle)}" placeholder="例如：温柔包裹 · 模拟胎内安全感" />
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>分类</label>
            <select id="a-cat">
              <option value="baby" ${draft.category === 'baby' ? 'selected' : ''}>哄睡专用 (baby)</option>
              <option value="nature" ${draft.category === 'nature' ? 'selected' : ''}>自然声景 (nature)</option>
            </select>
          </div>
          <div class="form-row">
            <label>排序权重 <span class="muted">越小越靠前</span></label>
            <input type="number" id="a-sort" value="${draft.sort_order}" />
          </div>
        </div>
        <div class="form-row">
          <label>收听权限（免费 / VIP 专属） <span class="muted" id="a-access-hint">${draft.is_free ? '所有用户免费收听与混音' : '仅 VIP 会员可完整使用'}</span></label>
          <div class="access-drawer-seg" id="a-access-seg" role="group" aria-label="收听权限（免费 / VIP 专属）">
            <button type="button" class="access-drawer-btn free ${draft.is_free ? 'on' : ''}" data-amb-drawer-free="true">
              ${ic('unlock', 14)} 免费开放（所有用户可听）
            </button>
            <button type="button" class="access-drawer-btn vip ${!draft.is_free ? 'on' : ''}" data-amb-drawer-free="false">
              ${ic('crown', 14)} VIP 会员专属
            </button>
          </div>
        </div>
        <div class="toggle-bar">
          <div class="toggle-card">
            <span>线上启用（对 App 与小程序可见）</span>
            <button type="button" class="switch ${draft.is_active ? 'on' : ''}" id="a-sw-active" aria-label="启用开关"></button>
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">混音比例配置</div>
        <div class="form-grid-2">
          <div class="range-field">
            <label style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-2)">
              <span>默认播放音量</span>
              <b class="num" id="a-vol-label">${fmtPct(draft.default_volume)}</b>
            </label>
            <input type="range" id="a-vol" min="0" max="100" step="1" value="${Math.round(draft.default_volume * 100)}" />
          </div>
          <div class="range-field">
            <label style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-2)">
              <span>叠加时主音乐压低比例</span>
              <b class="num" id="a-duck-label">${fmtPct(draft.music_duck_ratio)}</b>
            </label>
            <input type="range" id="a-duck" min="0" max="100" step="1" value="${Math.round(draft.music_duck_ratio * 100)}" />
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">
          <span>无缝循环音频（阿里云 OSS · ambient）</span>
          <span class="pill">推荐 128kbps MP3</span>
        </div>
        <div class="dropzone" id="dz-amb-audio">
          <input type="file" id="up-amb-audio" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,.mp3,.m4a,.wav,.aac" />
          <div class="dropzone-title">${ic('upload', 15)} 拖拽或点击上传 / 替换白噪音 MP3</div>
          <div class="dropzone-sub">直传阿里云 OSS（ambient 目录）· 自动写入 banpai-media.zmokk.cn</div>
        </div>
        <div id="st-amb-audio"></div>
        <div class="url-input-row">
          <input type="text" id="a-audio-url" value="${esc(draft.audio_url)}" placeholder="https://banpai-media.zmokk.cn/ambient/..." />
          <button type="button" class="btn sm ghost" id="clr-amb-audio">清空</button>
        </div>
        <div id="pv-amb-audio"></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">封面图（可选 · 阿里云 OSS · covers）</div>
        <div class="dropzone" id="dz-amb-cover">
          <input type="file" id="up-amb-cover" accept="image/jpeg,image/png,image/webp,image/avif" />
          <div class="dropzone-title">${ic('upload', 15)} 拖拽或点击上传可选封面图</div>
          <div class="dropzone-sub">JPG / PNG / WebP · 留空时客户端使用柔和渐变卡片</div>
        </div>
        <div id="st-amb-cover"></div>
        <div class="url-input-row">
          <input type="text" id="a-cover-url" value="${esc(draft.cover_url)}" placeholder="https://banpai-media.zmokk.cn/covers/...（可选）" />
          <button type="button" class="btn sm ghost" id="clr-amb-cover">清空</button>
        </div>
        <div id="pv-amb-cover"></div>
      </div>

      <div class="form-section form-section-highlight">
        <div class="form-section-title">
          <span>动态背景视频（首页全屏静音循环）</span>
          <span class="pill dark">${ic('video', 11)} 阿里云 OSS · videos</span>
        </div>
        <div class="dropzone" id="dz-amb-video">
          <input type="file" id="up-amb-video" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" />
          <div class="dropzone-title">${ic('video', 15)} 拖拽或点击上传动态背景视频（MP4 / MOV / M4V）</div>
          <div class="dropzone-sub">上传后将自动截取视频首帧（Frame 1）并同步为封面图，避免滑动切换闪旧图 · 推荐 720p 竖屏 H.264 MP4（最大 500MB OSS 分片直传）</div>
        </div>
        <div id="st-amb-video"></div>
        <div id="tip-amb-video"></div>
        <div class="url-input-row url-input-row-wrap">
          <input type="text" id="a-video-url" value="${esc(draft.video_url)}" placeholder="https://banpai-media.zmokk.cn/videos/...（可选，留空回退静态封面）" />
          <button type="button" class="btn sm frame-extract-btn" id="btn-amb-extract-frame" title="从当前视频 URL 截取首帧并上传覆盖封面图">📸 提取视频首帧作为封面</button>
          <button type="button" class="btn sm ghost" id="clr-amb-video">清除视频</button>
        </div>
        <div id="pv-amb-video"></div>
      </div>
    `,
    `
      <button type="button" class="btn" id="dr-cancel">取消</button>
      <button type="button" class="btn primary" id="dr-save">${isEdit ? '保存修改' : '创建白噪音'}</button>
    `,
  );

  const refreshAudioPreview = () => {
    const url = $('#a-audio-url').value.trim();
    $('#pv-amb-audio').innerHTML = isRemoteUrl(url)
      ? `<audio class="audio-preview" controls loop src="${esc(url)}"></audio>`
      : '<div class="muted" style="font-size:12px">请上传 MP3 文件或填写有效的线上音频 URL</div>';
  };

  const refreshCoverPreview = () => {
    const url = $('#a-cover-url').value.trim();
    $('#pv-amb-cover').innerHTML = isRemoteUrl(url)
      ? `<div class="media-preview-row"><img class="cover-preview-box" src="${esc(url)}" alt="封面预览" /><div class="muted" style="font-size:12px;word-break:break-all">${esc(url)}</div></div>`
      : '<div class="muted" style="font-size:12px">未设置封面图（可选）</div>';
  };

  const refreshVideoPreview = () => {
    const url = $('#a-video-url').value.trim();
    const poster = $('#a-cover-url').value.trim();
    const name = $('#a-name').value.trim() || '未命名白噪音';
    const sub = $('#a-sub').value.trim() || '首页全屏动态背景';
    if (isRemoteUrl(url)) {
      $('#pv-amb-video').innerHTML = `
        <div class="ambient-video-stage portrait">
          <video autoplay muted loop playsinline ${isRemoteUrl(poster) ? `poster="${esc(poster)}"` : ''} src="${esc(url)}"></video>
          <span class="ambient-video-badge">静音循环预览 · 首页背景</span>
          <div class="ambient-video-caption">
            <b>${esc(name)}</b>
            <small>${esc(sub)}</small>
          </div>
        </div>
      `;
    } else {
      $('#pv-amb-video').innerHTML = '<div class="muted" style="font-size:12px">未配置动态背景视频时，首页选中该白噪音将优雅展示上方静态封面图。</div>';
    }
  };

  refreshAudioPreview();
  refreshCoverPreview();
  refreshVideoPreview();

  $('#a-audio-url').oninput = refreshAudioPreview;
  $('#a-cover-url').oninput = () => {
    refreshCoverPreview();
    refreshVideoPreview();
  };
  $('#a-video-url').oninput = refreshVideoPreview;
  $('#a-name').oninput = refreshVideoPreview;
  $('#a-sub').oninput = refreshVideoPreview;
  $('#clr-amb-audio').onclick = () => {
    $('#a-audio-url').value = '';
    refreshAudioPreview();
  };
  $('#clr-amb-cover').onclick = () => {
    $('#a-cover-url').value = '';
    refreshCoverPreview();
    refreshVideoPreview();
  };
  $('#clr-amb-video').onclick = () => {
    $('#a-video-url').value = '';
    $('#st-amb-video').innerHTML = '';
    $('#tip-amb-video').innerHTML = '';
    refreshVideoPreview();
  };

  $('#a-vol').oninput = () => {
    $('#a-vol-label').textContent = `${$('#a-vol').value}%`;
  };
  $('#a-duck').oninput = () => {
    $('#a-duck-label').textContent = `${$('#a-duck').value}%`;
  };

  $$('[data-amb-drawer-free]').forEach((btn) => {
    btn.onclick = () => {
      draft.is_free = btn.dataset.ambDrawerFree === 'true';
      $$('[data-amb-drawer-free]').forEach((b) => {
        b.classList.toggle('on', (b.dataset.ambDrawerFree === 'true') === draft.is_free);
      });
      const hint = $('#a-access-hint');
      if (hint) {
        hint.textContent = draft.is_free ? '所有用户免费收听与混音' : '仅 VIP 会员可完整使用';
      }
    };
  });

  $('#a-sw-active').onclick = () => {
    draft.is_active = !draft.is_active;
    $('#a-sw-active').classList.toggle('on', draft.is_active);
  };

  wireDropzone('#dz-amb-audio', '#up-amb-audio', async (file) => {
    const statusEl = $('#st-amb-audio');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">音频体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('ambient-audio');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const uploadRes = await uploadToOss({
        folder: 'ambient',
        file,
        fallbackContentType: 'audio/mpeg',
        onProgress,
        controller,
      });
      $('#a-audio-url').value = uploadRes.publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">白噪音音频已直传至阿里云 OSS，下方可直接循环试听</div>';
      refreshAudioPreview();
    } catch (err) {
      statusEl.innerHTML = err?.isCancelled
        ? '<div class="upload-status warn">已取消上传</div>'
        : `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
    } finally {
      done();
    }
  });

  wireDropzone('#dz-amb-cover', '#up-amb-cover', async (file) => {
    const statusEl = $('#st-amb-cover');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">封面体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('ambient-cover');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'covers',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#a-cover-url').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">封面已直传至阿里云 OSS</div>';
      refreshCoverPreview();
      refreshVideoPreview();
    } catch (err) {
      statusEl.innerHTML = err?.isCancelled
        ? '<div class="upload-status warn">已取消上传</div>'
        : `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
    } finally {
      done();
    }
  });

  wireDropzone('#dz-amb-video', '#up-amb-video', async (file) => {
    const statusEl = $('#st-amb-video');
    const tipEl = $('#tip-amb-video');
    if (file.size > MAX_UPLOAD_BYTES) {
      tipEl.innerHTML = '';
      statusEl.innerHTML = `<div class="upload-status err">视频体积 ${fmtBytes(file.size)} 超出 500MB 上限（支持最大 500MB 阿里云 OSS 分片直传），请先压缩后再上传</div>`;
      return;
    }
    renderVideoOptimizeTip(tipEl, file);
    const { controller, done } = beginSlotUpload('ambient-video');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const [uploadRes, frameResult] = await Promise.all([
        uploadToOss({
          folder: 'videos',
          file,
          fallbackContentType: 'video/mp4',
          onProgress,
          controller,
        }),
        extractVideoFirstFrameBlob(file, { seekSec: 0.05, maxHeight: 1280, quality: 0.86 }).catch((err) => ({
          error: err,
        })),
      ]);
      if (controller.cancelled) throw new UploadCancelledError();
      $('#a-video-url').value = uploadRes.publicUrl;

      let coverNote = '';
      if (frameResult?.blob) {
        try {
          const safeBase = deriveFrameBaseName(file.name || $('#a-id').value.trim(), 'ambient-video');
          const frameFile = new File([frameResult.blob], `${safeBase}-frame1.jpg`, { type: 'image/jpeg' });
          const coverRes = await uploadToOss({
            folder: 'covers',
            file: frameFile,
            fallbackContentType: 'image/jpeg',
            controller,
          });
          $('#a-cover-url').value = coverRes.publicUrl;
          const dimText = `${frameResult.width}×${frameResult.height} · ${fmtBytes(frameResult.blob.size)}`;
          $('#st-amb-cover').innerHTML = `<div class="upload-status ok">已自动提取视频首帧并同步为封面图（${dimText}）</div>`;
          refreshCoverPreview();
          coverNote = '，并已自动提取首帧同步封面';
        } catch (cErr) {
          if (!cErr?.isCancelled) {
            $('#st-amb-cover').innerHTML = `<div class="upload-status warn">首帧封面上传失败（可点击「📸 提取视频首帧作为封面」重试）：${esc(cErr.message)}</div>`;
          }
        }
      } else if (frameResult?.error) {
        $('#st-amb-cover').innerHTML = `<div class="upload-status warn">未能自动提取视频首帧（${esc(frameResult.error.message)}），可点击「📸 提取视频首帧作为封面」重试或手动上传封面</div>`;
      }

      const modeLabel = uploadRes.mode === 'multipart' ? `，OSS 分片 ${uploadRes.totalParts} 片完成` : '';
      statusEl.innerHTML = `<div class="upload-status ok">动态背景视频上传成功（${fmtBytes(file.size)}${modeLabel}）${coverNote}，下方已开启静音循环预览</div>`;
      refreshVideoPreview();
    } catch (err) {
      if (err?.isCancelled) {
        statusEl.innerHTML = '<div class="upload-status warn">已取消动态视频上传，OSS 分片缓存已清理</div>';
      } else {
        statusEl.innerHTML = `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
      }
    } finally {
      done();
    }
  });

  $('#btn-amb-extract-frame').onclick = async () => {
    const videoUrl = $('#a-video-url').value.trim();
    if (!isRemoteUrl(videoUrl)) {
      toast('请先上传视频或填写有效的 https:// 视频 URL');
      return;
    }
    const btn = $('#btn-amb-extract-frame');
    const coverStatusEl = $('#st-amb-cover');
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '提取首帧中…';
    const { controller, done } = beginSlotUpload('ambient-video-frame');
    try {
      const coverRes = await uploadVideoFrameCover({
        source: videoUrl,
        baseName: $('#a-id').value.trim() || videoUrl,
        controller,
      });
      $('#a-cover-url').value = coverRes.publicUrl;
      const dimText = `${coverRes.width}×${coverRes.height} · ${fmtBytes(coverRes.size)}`;
      coverStatusEl.innerHTML = `<div class="upload-status ok">已从视频提取首帧并同步为封面图（${dimText}）</div>`;
      refreshCoverPreview();
      refreshVideoPreview();
      toast('已提取视频首帧并更新封面图');
    } catch (err) {
      if (err?.isCancelled) {
        coverStatusEl.innerHTML = '<div class="upload-status warn">已取消首帧提取</div>';
      } else {
        coverStatusEl.innerHTML = `<div class="upload-status err">首帧提取失败：${esc(err.message)}</div>`;
        toast(`首帧提取失败：${err.message}`);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
      done();
    }
  };

  $('#dr-cancel').onclick = closeDrawer;
  $('#dr-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('仍有媒体正在上传中，请等待完成或先取消');
      return;
    }
    const id = $('#a-id').value.trim();
    const name = $('#a-name').value.trim();
    const audioUrl = $('#a-audio-url').value.trim();
    if (!id) {
      toast('请填写白噪音标识 ID');
      return;
    }
    if (!name) {
      toast('请填写白噪音名称');
      return;
    }
    if (!isRemoteUrl(audioUrl)) {
      toast('请上传音频文件或填写有效的 https:// 音频 URL');
      return;
    }
    const payload = {
      id,
      name,
      subtitle: $('#a-sub').value.trim(),
      category: $('#a-cat').value === 'baby' ? 'baby' : 'nature',
      audio_url: audioUrl,
      cover_url: $('#a-cover-url').value.trim() || null,
      video_url: $('#a-video-url').value.trim() || null,
      default_volume: Number((Number($('#a-vol').value) / 100).toFixed(2)),
      music_duck_ratio: Number((Number($('#a-duck').value) / 100).toFixed(2)),
      sort_order: Math.round(Number($('#a-sort').value) || 0),
      is_active: draft.is_active,
      is_free: Boolean(draft.is_free),
    };

    const saveBtn = $('#dr-save');
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    let res = isEdit
      ? await supabase.from('ambient_sounds').update(payload).eq('id', existing.id).select().single()
      : await supabase.from('ambient_sounds').insert(payload).select().single();
    let omittedIsFree = false;
    if (res.error && isMissingSchemaError(res.error, 'is_free')) {
      const { is_free: _ignored, ...fallbackPayload } = payload;
      res = isEdit
        ? await supabase.from('ambient_sounds').update(fallbackPayload).eq('id', existing.id).select().single()
        : await supabase.from('ambient_sounds').insert(fallbackPayload).select().single();
      omittedIsFree = true;
    }

    const { data, error } = res;
    if (error) {
      toast(`保存失败：${error.message}`);
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? '保存修改' : '创建白噪音';
      return;
    }

    if (isEdit) {
      state.ambientSounds = state.ambientSounds.map((a) => (a.id === data.id ? data : a));
    } else {
      state.ambientSounds = [...state.ambientSounds, data];
    }
    closeDrawer();
    toast(
      omittedIsFree
        ? `白噪音「${data.name}」已保存（数据库尚未执行 0014_ambient_sounds_is_free.sql 迁移，已跳过 VIP 权限字段）`
        : isEdit
          ? `白噪音「${data.name}」已更新`
          : `白噪音「${data.name}」已创建`,
    );
    renderWorkspace();
  };
}

/* ---------------- 页面：推荐组合（public.recommended_combos） ---------------- */
function renderCombosView(el) {
  const list = [...state.recommendedCombos].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)),
  );
  const activeCount = list.filter((c) => c.is_active).length;
  const needsRebindCount = list.filter((c) => getComboBindingIssues(c).hasIssue).length;

  el.innerHTML = `
    <div class="toolbar">
      <span class="muted" style="font-size:12.5px">共 <b>${list.length}</b> 组首页推荐组合 · 当前启用 <b>${activeCount}</b> 组${needsRebindCount > 0 ? ` · <span class="combo-missing-ref">待重绑 <b>${needsRebindCount}</b> 组</span>` : ''}（按排序权重展示）</span>
      <div class="grow"></div>
      <button type="button" class="btn primary sm" id="btn-new-combo">${ic('plus', 14)} 新增推荐组合</button>
    </div>

    <div class="card">
      <div class="card-b table-wrap">
        ${
          list.length
            ? `
          <table>
            <thead>
              <tr>
                <th>组合名称</th>
                <th>场景标签</th>
                <th>双声道配方 & 音量比例</th>
                <th>排序</th>
                <th>启用</th>
                <th class="r">操作</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((c, idx) => {
                  const issues = getComboBindingIssues(c);
                  const primaryHtml =
                    c.primary_kind === 'track'
                      ? issues.missingPrimaryTrack
                        ? '<span class="combo-missing-ref">曲目 · 待绑定（原曲目已删除）</span>'
                        : `曲目 · ${esc(trackTitleById(c.primary_track_id))}`
                      : issues.missingPrimaryAmbient
                        ? '<span class="combo-missing-ref">白噪音 · 待绑定（原白噪音已删除）</span>'
                        : `白噪音 · ${esc(ambientNameById(c.primary_ambient_id))}`;
                  const secondaryHtml = issues.missingSecondaryAmbient
                    ? '<span class="combo-missing-ref">白噪音 · 待绑定（原白噪音已删除）</span>'
                    : `白噪音 · ${esc(ambientNameById(c.secondary_ambient_id))}`;
                  return `
                    <tr>
                      <td>
                        <div class="cell-media">
                          ${renderThumb(c.cover_url, c.title, '#EAE6DF')}
                          <div>
                            <div class="combo-title-row">
                              <b>${esc(c.title)}</b>
                              ${issues.hasIssue ? `<span class="pill warn">${esc(issues.badgeText)}</span>` : ''}
                            </div>
                            <small>${esc(c.subtitle || '—')} · <code>${esc(c.id)}</code></small>
                          </div>
                        </div>
                      </td>
                      <td>
                        ${c.tag ? `<span class="pill coral">${esc(c.tag)}</span>` : '<span class="muted">—</span>'}
                      </td>
                      <td>
                        <div class="vol-meter-stack">
                          <div class="vol-meter-row">
                            <div class="vol-meter-head">
                              <span>主：${primaryHtml}</span>
                              <b class="num">${fmtPct(c.primary_volume)}</b>
                            </div>
                            <div class="vol-meter-track">
                              <div class="vol-meter-fill" style="width:${fmtPct(c.primary_volume)}"></div>
                            </div>
                          </div>
                          <div class="vol-meter-row">
                            <div class="vol-meter-head">
                              <span>辅：${secondaryHtml}</span>
                              <b class="num">${fmtPct(c.secondary_volume)}</b>
                            </div>
                            <div class="vol-meter-track">
                              <div class="vol-meter-fill secondary" style="width:${fmtPct(c.secondary_volume)}"></div>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style="display:inline-flex;align-items:center;gap:4px">
                          <span class="num" style="min-width:24px">${c.sort_order ?? 0}</span>
                          <button type="button" class="btn ghost sm" data-combo-move="${esc(c.id)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="上移">${ic('up', 13)}</button>
                          <button type="button" class="btn ghost sm" data-combo-move="${esc(c.id)}" data-dir="1" ${idx === list.length - 1 ? 'disabled' : ''} title="下移">${ic('down', 13)}</button>
                        </div>
                      </td>
                      <td>
                        <button type="button" class="switch ${c.is_active ? 'on' : ''}" data-combo-toggle="${esc(c.id)}" aria-label="切换启用状态"></button>
                      </td>
                      <td class="r">
                        <div style="display:inline-flex;gap:6px;align-items:center">
                          <button type="button" class="btn ${issues.hasIssue ? 'sm' : 'ghost sm'}" data-edit-combo="${esc(c.id)}">${ic('edit', 14)} ${issues.hasIssue ? '重新绑定' : '编辑'}</button>
                          <button type="button" class="btn ghost sm bad" data-del-combo="${esc(c.id)}">${ic('trash', 14)}</button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        `
            : '<div class="empty"><b>暂无推荐组合</b>点击右上角「新增推荐组合」配置双声道固定搭配</div>'
        }
      </div>
    </div>
  `;

  $('#btn-new-combo', el).onclick = () => openComboDrawer(null);

  $$('[data-combo-toggle]', el).forEach((sw) => {
    sw.onclick = async () => {
      const id = sw.dataset.comboToggle;
      const item = state.recommendedCombos.find((c) => c.id === id);
      if (!item) return;
      const next = !item.is_active;
      if (next && getComboBindingIssues(item).hasIssue) {
        toast(`「${item.title}」缺少绑定声源，请先重新绑定曲目/白噪音后再启用`);
        openComboDrawer(item);
        return;
      }
      sw.disabled = true;
      const { error } = await supabase.from('recommended_combos').update({ is_active: next }).eq('id', id);
      sw.disabled = false;
      if (error) {
        toast(`更新状态失败：${error.message}`);
        return;
      }
      item.is_active = next;
      toast(`推荐组合「${item.title}」已${next ? '启用' : '停用'}`);
      renderWorkspace();
    };
  });

  $$('[data-combo-move]', el).forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.comboMove;
      const dir = Number(btn.dataset.dir);
      const curIdx = list.findIndex((c) => c.id === id);
      const targetIdx = curIdx + dir;
      if (curIdx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
      const a = list[curIdx];
      const b = list[targetIdx];
      let aSort = Number(a.sort_order) || 0;
      let bSort = Number(b.sort_order) || 0;
      if (aSort === bSort) {
        bSort = aSort + (dir > 0 ? 10 : -10);
      }
      btn.disabled = true;
      const [r1, r2] = await Promise.all([
        supabase.from('recommended_combos').update({ sort_order: bSort }).eq('id', a.id),
        supabase.from('recommended_combos').update({ sort_order: aSort }).eq('id', b.id),
      ]);
      if (r1.error || r2.error) {
        toast(`排序更新失败：${(r1.error || r2.error).message}`);
        btn.disabled = false;
        return;
      }
      a.sort_order = bSort;
      b.sort_order = aSort;
      toast('推荐组合顺序已更新');
      renderCombosView(el);
    };
  });

  $$('[data-edit-combo]', el).forEach((btn) => {
    btn.onclick = () => {
      const item = state.recommendedCombos.find((c) => c.id === btn.dataset.editCombo);
      if (item) openComboDrawer(item);
    };
  });

  $$('[data-del-combo]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.delCombo;
      const item = state.recommendedCombos.find((c) => c.id === id);
      if (!item) return;
      openConfirm({
        title: `删除推荐组合「${item.title}」？`,
        message: '删除后首页将不再展示该固定哄睡组合。',
        onConfirm: async () => {
          const { error } = await supabase.from('recommended_combos').delete().eq('id', id);
          if (error) throw error;
          state.recommendedCombos = state.recommendedCombos.filter((c) => c.id !== id);
          toast(`已删除推荐组合「${item.title}」`);
          renderWorkspace();
        },
      });
    };
  });
}

function openComboDrawer(existing) {
  const isEdit = Boolean(existing);
  const existingIssues = existing ? getComboBindingIssues(existing) : null;
  const maxSort = state.recommendedCombos.reduce((m, c) => Math.max(m, Number(c.sort_order) || 0), 0);
  const sortedAmbients = [...state.ambientSounds].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const sortedTracks = [...state.tracks].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const validExistingTrackId =
    existing?.primary_track_id && state.tracks.some((t) => t.id === existing.primary_track_id)
      ? existing.primary_track_id
      : '';
  const validExistingPrimaryAmbientId =
    existing?.primary_ambient_id && state.ambientSounds.some((a) => a.id === existing.primary_ambient_id)
      ? existing.primary_ambient_id
      : '';
  const validExistingSecondaryAmbientId =
    existing?.secondary_ambient_id && state.ambientSounds.some((a) => a.id === existing.secondary_ambient_id)
      ? existing.secondary_ambient_id
      : '';

  const draft = {
    id: existing?.id || slugId('combo'),
    title: existing?.title || '',
    subtitle: existing?.subtitle || '',
    tag: existing?.tag || '',
    cover_url: existing?.cover_url || '',
    primary_kind: existing?.primary_kind === 'track' ? 'track' : 'ambient',
    primary_track_id: isEdit ? validExistingTrackId : sortedTracks[0]?.id || '',
    primary_ambient_id: isEdit ? validExistingPrimaryAmbientId : sortedAmbients[0]?.id || '',
    primary_volume: existing?.primary_volume != null ? Number(existing.primary_volume) : 0.65,
    secondary_ambient_id: isEdit
      ? validExistingSecondaryAmbientId
      : sortedAmbients[1]?.id || sortedAmbients[0]?.id || '',
    secondary_volume: existing?.secondary_volume != null ? Number(existing.secondary_volume) : 0.55,
    sort_order: existing?.sort_order ?? maxSort + 10,
    is_active: existing ? existing.is_active !== false : true,
  };

  openDrawer(
    isEdit ? `编辑推荐组合 · ${existing.title}` : '新增推荐组合',
    `
      ${
        existingIssues?.hasIssue
          ? `
        <div class="auth-alert warn" style="margin-bottom:14px">
          <b>${esc(existingIssues.badgeText)}：</b>该组合原绑定的曲目或白噪音已被删除，系统已自动将其下架以防客户端播放异常。请在下方重新选择声源，并按需打开「线上启用」后保存。
        </div>
      `
          : ''
      }
      <div class="form-section">
        <div class="form-section-title">基础信息</div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>组合名称 <span class="muted">必填</span></label>
            <input type="text" id="c-title" value="${esc(draft.title)}" placeholder="例如：雨声小憩 / 林间手碟" />
          </div>
          <div class="form-row">
            <label>组合 ID ${isEdit ? '<span class="muted">只读</span>' : '<span class="muted">英文唯一键</span>'}</label>
            <input type="text" id="c-id" value="${esc(draft.id)}" ${isEdit ? 'readonly style="background:var(--surface-muted);color:var(--ink-3)"' : ''} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>副标题（声源摘要）</label>
            <input type="text" id="c-sub" value="${esc(draft.subtitle)}" placeholder="例如：细雨 · 风扇声" />
          </div>
          <div class="form-row">
            <label>场景标签</label>
            <input type="text" id="c-tag" value="${esc(draft.tag)}" placeholder="例如：午睡哄睡 / 夜深安眠" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label>排序权重 <span class="muted">越小越靠前</span></label>
            <input type="number" id="c-sort" value="${draft.sort_order}" />
          </div>
          <div class="toggle-card" style="align-self:end;min-height:38px">
            <span>线上启用</span>
            <button type="button" class="switch ${draft.is_active ? 'on' : ''}" id="c-sw-active" aria-label="启用开关"></button>
          </div>
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">双声道配方设置</div>
        <div class="form-row">
          <label>主声道类型</label>
          <div class="seg" id="c-kind-seg">
            <button type="button" class="${draft.primary_kind === 'ambient' ? 'on' : ''}" data-ckind="ambient">白噪音（双白噪音叠放）</button>
            <button type="button" class="${draft.primary_kind === 'track' ? 'on' : ''}" data-ckind="track">疗愈曲目（曲目 + 白噪音）</button>
          </div>
        </div>

        <div class="form-row" id="c-primary-track-row" style="${draft.primary_kind === 'track' ? '' : 'display:none'}">
          <label>主声道曲目 ${draft.is_active ? '<span class="muted">启用时必填</span>' : ''}</label>
          <select id="c-primary-track">
            <option value="" ${!draft.primary_track_id ? 'selected' : ''}>— 请选择曲目 —</option>
            ${sortedTracks
              .map(
                (t) =>
                  `<option value="${esc(t.id)}" ${draft.primary_track_id === t.id ? 'selected' : ''}>${esc(t.title)} (${esc(t.id)} · ${esc(t.instrument || t.artist || '曲目')})</option>`,
              )
              .join('')}
          </select>
        </div>

        <div class="form-row" id="c-primary-ambient-row" style="${draft.primary_kind === 'ambient' ? '' : 'display:none'}">
          <label>主声道白噪音 ${draft.is_active ? '<span class="muted">启用时必填</span>' : ''}</label>
          <select id="c-primary-ambient">
            <option value="" ${!draft.primary_ambient_id ? 'selected' : ''}>— 请选择主声道白噪音 —</option>
            ${sortedAmbients
              .map(
                (a) =>
                  `<option value="${esc(a.id)}" ${draft.primary_ambient_id === a.id ? 'selected' : ''}>${esc(a.name)} (${esc(a.id)} · ${esc(ambientCategoryLabel(a.category))})</option>`,
              )
              .join('')}
          </select>
        </div>

        <div class="range-field">
          <label style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-2)">
            <span>主声道音量</span>
            <b class="num" id="c-pvol-label">${fmtPct(draft.primary_volume)}</b>
          </label>
          <input type="range" id="c-pvol" min="0" max="100" step="1" value="${Math.round(draft.primary_volume * 100)}" />
        </div>

        <div class="form-row" style="margin-top:4px">
          <label>辅声道白噪音 <span class="muted">启用时必填</span></label>
          <select id="c-secondary-ambient">
            <option value="" ${!draft.secondary_ambient_id ? 'selected' : ''}>— 请选择辅声道白噪音 —</option>
            ${sortedAmbients
              .map(
                (a) =>
                  `<option value="${esc(a.id)}" ${draft.secondary_ambient_id === a.id ? 'selected' : ''}>${esc(a.name)} (${esc(a.id)} · ${esc(ambientCategoryLabel(a.category))})</option>`,
              )
              .join('')}
          </select>
        </div>

        <div class="range-field">
          <label style="display:flex;justify-content:space-between;font-size:12px;color:var(--ink-2)">
            <span>辅声道音量</span>
            <b class="num" id="c-svol-label">${fmtPct(draft.secondary_volume)}</b>
          </label>
          <input type="range" id="c-svol" min="0" max="100" step="1" value="${Math.round(draft.secondary_volume * 100)}" />
        </div>

        <div class="combo-preview-card" id="c-mix-preview"></div>
      </div>

      <div class="form-section">
        <div class="form-section-title">封面图（阿里云 OSS · covers）</div>
        <div class="dropzone" id="dz-combo-cover">
          <input type="file" id="up-combo-cover" accept="image/jpeg,image/png,image/webp,image/avif" />
          <div class="dropzone-title">${ic('upload', 15)} 拖拽或点击上传组合封面图</div>
          <div class="dropzone-sub">JPG / PNG / WebP · 直传阿里云 OSS（covers 目录）</div>
        </div>
        <div id="st-combo-cover"></div>
        <div class="url-input-row">
          <input type="text" id="c-cover-url" value="${esc(draft.cover_url)}" placeholder="https://banpai-media.zmokk.cn/covers/..." />
          <button type="button" class="btn sm ghost" id="clr-combo-cover">清空</button>
        </div>
        <div id="pv-combo-cover"></div>
      </div>
    `,
    `
      <button type="button" class="btn" id="dr-cancel">取消</button>
      <button type="button" class="btn primary" id="dr-save">${isEdit ? '保存修改' : '创建组合'}</button>
    `,
  );

  const refreshMixPreview = () => {
    const pVol = Number($('#c-pvol').value);
    const sVol = Number($('#c-svol').value);
    $('#c-pvol-label').textContent = `${pVol}%`;
    $('#c-svol-label').textContent = `${sVol}%`;
    const selectedPrimaryTrack = $('#c-primary-track').value.trim();
    const selectedPrimaryAmbient = $('#c-primary-ambient').value.trim();
    const selectedSecondaryAmbient = $('#c-secondary-ambient').value.trim();
    const pName =
      draft.primary_kind === 'track'
        ? `曲目 · ${selectedPrimaryTrack ? trackTitleById(selectedPrimaryTrack) : '待选择'}`
        : `白噪音 · ${selectedPrimaryAmbient ? ambientNameById(selectedPrimaryAmbient) : '待选择'}`;
    const sName = `白噪音 · ${selectedSecondaryAmbient ? ambientNameById(selectedSecondaryAmbient) : '待选择'}`;
    $('#c-mix-preview').innerHTML = `
      <div style="font-size:11.5px;color:var(--ink-3);font-weight:500">双声道实时比例预览</div>
      <div class="vol-meter-row">
        <div class="vol-meter-head"><span>主声道：${esc(pName)}</span><b class="num">${pVol}%</b></div>
        <div class="vol-meter-track"><div class="vol-meter-fill" style="width:${pVol}%"></div></div>
      </div>
      <div class="vol-meter-row">
        <div class="vol-meter-head"><span>辅声道：${esc(sName)}</span><b class="num">${sVol}%</b></div>
        <div class="vol-meter-track"><div class="vol-meter-fill secondary" style="width:${sVol}%"></div></div>
      </div>
    `;
  };

  const refreshCoverPreview = () => {
    const url = $('#c-cover-url').value.trim();
    $('#pv-combo-cover').innerHTML = isRemoteUrl(url)
      ? `<div class="media-preview-row"><img class="cover-preview-box" src="${esc(url)}" alt="组合封面" /><div class="muted" style="font-size:12px;word-break:break-all">${esc(url)}</div></div>`
      : '<div class="muted" style="font-size:12px">建议配置一张柔和的 OSS 封面图</div>';
  };

  refreshMixPreview();
  refreshCoverPreview();

  $$('[data-ckind]', $('#c-kind-seg')).forEach((btn) => {
    btn.onclick = () => {
      draft.primary_kind = btn.dataset.ckind;
      $$('[data-ckind]', $('#c-kind-seg')).forEach((b) => b.classList.toggle('on', b.dataset.ckind === draft.primary_kind));
      $('#c-primary-track-row').style.display = draft.primary_kind === 'track' ? '' : 'none';
      $('#c-primary-ambient-row').style.display = draft.primary_kind === 'ambient' ? '' : 'none';
      refreshMixPreview();
    };
  });

  $('#c-primary-track').onchange = refreshMixPreview;
  $('#c-primary-ambient').onchange = refreshMixPreview;
  $('#c-secondary-ambient').onchange = refreshMixPreview;
  $('#c-pvol').oninput = refreshMixPreview;
  $('#c-svol').oninput = refreshMixPreview;
  $('#c-cover-url').oninput = refreshCoverPreview;
  $('#clr-combo-cover').onclick = () => {
    $('#c-cover-url').value = '';
    refreshCoverPreview();
  };

  $('#c-sw-active').onclick = () => {
    draft.is_active = !draft.is_active;
    $('#c-sw-active').classList.toggle('on', draft.is_active);
  };

  wireDropzone('#dz-combo-cover', '#up-combo-cover', async (file) => {
    const statusEl = $('#st-combo-cover');
    if (file.size > MAX_UPLOAD_BYTES) {
      statusEl.innerHTML = `<div class="upload-status err">封面体积 ${fmtBytes(file.size)} 超出 500MB 上限</div>`;
      return;
    }
    const { controller, done } = beginSlotUpload('combo-cover');
    const onProgress = createProgressRenderer(statusEl, file.name, () => controller.cancel());
    try {
      const { publicUrl } = await uploadToOss({
        folder: 'covers',
        file,
        fallbackContentType: 'image/jpeg',
        onProgress,
        controller,
      });
      $('#c-cover-url').value = publicUrl;
      statusEl.innerHTML = '<div class="upload-status ok">封面已直传至阿里云 OSS</div>';
      refreshCoverPreview();
    } catch (err) {
      statusEl.innerHTML = err?.isCancelled
        ? '<div class="upload-status warn">已取消上传</div>'
        : `<div class="upload-status err">上传失败：${esc(err.message)}</div>`;
    } finally {
      done();
    }
  });

  $('#dr-cancel').onclick = closeDrawer;
  $('#dr-save').onclick = async () => {
    if (hasActiveDrawerUploads()) {
      toast('封面正在上传中，请稍候或先取消');
      return;
    }
    const id = $('#c-id').value.trim();
    const title = $('#c-title').value.trim();
    const secondaryId = $('#c-secondary-ambient').value.trim() || null;
    const primaryTrackId = draft.primary_kind === 'track' ? $('#c-primary-track').value.trim() || null : null;
    const primaryAmbientId = draft.primary_kind === 'ambient' ? $('#c-primary-ambient').value.trim() || null : null;

    if (!id) {
      toast('请填写组合 ID');
      return;
    }
    if (!title) {
      toast('请填写组合名称');
      return;
    }
    if (draft.is_active && draft.primary_kind === 'track' && !primaryTrackId) {
      toast('线上启用前请先选择主声道曲目');
      return;
    }
    if (draft.is_active && draft.primary_kind === 'ambient' && !primaryAmbientId) {
      toast('线上启用前请先选择主声道白噪音');
      return;
    }
    if (draft.is_active && !secondaryId) {
      toast('线上启用前请先选择辅声道白噪音');
      return;
    }

    const payload = {
      id,
      title,
      subtitle: $('#c-sub').value.trim(),
      tag: $('#c-tag').value.trim(),
      cover_url: $('#c-cover-url').value.trim() || null,
      primary_kind: draft.primary_kind,
      primary_track_id: primaryTrackId,
      primary_ambient_id: primaryAmbientId,
      primary_volume: Number((Number($('#c-pvol').value) / 100).toFixed(2)),
      secondary_ambient_id: secondaryId,
      secondary_volume: Number((Number($('#c-svol').value) / 100).toFixed(2)),
      sort_order: Math.round(Number($('#c-sort').value) || 0),
      is_active: draft.is_active,
    };

    const saveBtn = $('#dr-save');
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    const { data, error } = isEdit
      ? await supabase.from('recommended_combos').update(payload).eq('id', existing.id).select().single()
      : await supabase.from('recommended_combos').insert(payload).select().single();

    if (error) {
      toast(`保存失败：${error.message}`);
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? '保存修改' : '创建组合';
      return;
    }

    if (isEdit) {
      state.recommendedCombos = state.recommendedCombos.map((c) => (c.id === data.id ? data : c));
    } else {
      state.recommendedCombos = [...state.recommendedCombos, data];
    }
    closeDrawer();
    toast(isEdit ? `推荐组合「${data.title}」已更新` : `推荐组合「${data.title}」已创建`);
    renderWorkspace();
  };
}

/* ---------------- 页面：会员与收费（app_settings.vip_membership + tracks.is_free + ambient_sounds.is_free） ---------------- */
function renderVipView(el) {
  const vip = parseVipMembershipSettings(state.vipSettings);
  const totalTracks = state.tracks.length;
  const freeTrackCount = state.tracks.filter((t) => isTrackFree(t)).length;
  const vipTrackCount = totalTracks - freeTrackCount;

  const totalAmbients = state.ambientSounds.length;
  const freeAmbientCount = state.ambientSounds.filter((a) => isAmbientFree(a)).length;
  const vipAmbientCount = totalAmbients - freeAmbientCount;

  const kw = state.vipTrackSearch.trim().toLowerCase();
  const filteredTracks = [...state.tracks]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .filter((t) => {
      const free = isTrackFree(t);
      if (state.vipTrackAccessFilter === 'free' && !free) return false;
      if (state.vipTrackAccessFilter === 'vip' && free) return false;
      if (kw) {
        const hay = [t.title, t.artist, t.instrument, sceneNameById(t.scene_id)].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

  const ambKw = state.vipAmbientSearch.trim().toLowerCase();
  const filteredAmbients = [...state.ambientSounds]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)))
    .filter((a) => {
      const free = isAmbientFree(a);
      if (state.vipAmbientAccessFilter === 'free' && !free) return false;
      if (state.vipAmbientAccessFilter === 'vip' && free) return false;
      if (ambKw) {
        const hay = [a.name, a.subtitle, a.id, ambientCategoryLabel(a.category)].join(' ').toLowerCase();
        if (!hay.includes(ambKw)) return false;
      }
      return true;
    });

  const paidOrders = state.vipPayOrders.filter((o) =>
    ['paid', 'success', 'succeeded'].includes(String(o.status || '').toLowerCase()),
  );
  const paidTotalFen = paidOrders.reduce((acc, o) => acc + (Number(o.amount_fen) || 0), 0);
  const unusedCodesCount = state.vipRedeemCodes.filter((c) => !c.is_used).length;
  const previewPresets = [0, 15, 30, 60];

  el.innerHTML = `
    <!-- Top Control Card: 微信小程序会员收费总开关（远程实时生效） -->
    <section
      class="card vip-card vip-remote-switch-card ${vip.weapp_billing_enabled ? 'is-live' : 'is-review-safe'}"
      id="vip-card-weapp-remote-switch"
    >
      <div class="card-h vip-card-head">
        <div>
          <h2>微信小程序会员收费总开关（远程实时生效）</h2>
          <div class="sub">
            远程控制键 <code>app_settings.vip_membership.weapp_billing_enabled</code>（未配置时默认关闭），点击开关立即写入线上并实时生效
          </div>
        </div>
        <div class="grow"></div>
        <span class="pill ${vip.weapp_billing_enabled ? 'vip-warm' : 'good'}" id="vip-weapp-remote-pill">
          ${vip.weapp_billing_enabled ? `${ic('crown', 12)} 线上直接收款模式 · 已开启` : `${ic('unlock', 12)} 提审保护模式 · 已关闭`}
        </span>
      </div>

      <div class="card-b vip-remote-card-body">
        <div class="vip-remote-banner">
          <div class="vip-remote-main">
            <button
              type="button"
              class="switch switch-lg ${vip.weapp_billing_enabled ? 'on' : ''}"
              id="vip-weapp-remote-switch"
              role="switch"
              aria-checked="${vip.weapp_billing_enabled ? 'true' : 'false'}"
              aria-label="微信小程序会员收费总开关（远程实时生效）"
            ></button>
            <div class="vip-remote-copy">
              <div class="vip-remote-headline" id="vip-weapp-remote-title">
                ${vip.weapp_billing_enabled ? '开启态（线上直接收款模式）' : '关闭态（提审保护模式）'}
              </div>
              <div class="vip-remote-desc" id="vip-weapp-remote-desc">
                ${
                  vip.weapp_billing_enabled
                    ? 'iOS 与安卓微信小程序均直接拉起普通微信支付（商户号 1114070340）收款，下方套餐价格随时修改实时生效'
                    : '小程序端隐藏全部会员卡片、VIP 角标与付费弹窗，全站曲目与白噪音免费畅听（提审期间请保持关闭）'
                }
              </div>
            </div>
          </div>

          <div class="vip-remote-meta">
            <span class="pill dark">微信支付商户号 1114070340</span>
            <span class="pill sky">iOS + 安卓直连普通 JSAPI</span>
            <span class="pill">任意改价 · 0ms 生效</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Card A: 套餐实时定价与试听规则 -->
    <section class="card vip-card mt" id="vip-card-pricing">
      <div class="card-h vip-card-head">
        <div>
          <h2>套餐实时定价与试听规则</h2>
          <div class="sub">支持任意金额自由定价（如 0.01、9.9、12.8、19.9、28.88、98、168 元，无苹果档位限制），保存后下一笔微信支付立即生效</div>
        </div>
        <div class="grow"></div>
        <span class="pill ${vip.enabled ? 'coral' : ''}" id="vip-master-pill">${vip.enabled ? '试听拦截已开启' : '全站免费试听'}</span>
      </div>

      <div class="card-b vip-card-body">
        <div class="vip-master-bar">
          <div class="vip-master-toggle">
            <button
              type="button"
              class="switch ${vip.enabled ? 'on' : ''}"
              id="vip-enabled-switch"
              role="switch"
              aria-checked="${vip.enabled ? 'true' : 'false'}"
              aria-label="启用小程序会员收费拦截"
            ></button>
            <div>
              <div class="vip-master-title">启用小程序会员收费拦截</div>
              <div class="muted" style="font-size:12px" id="vip-enabled-desc">
                ${
                  vip.enabled
                    ? '非会员播放标记为「VIP 专属」的歌曲或白噪音时，将按下方试听秒数拦截并弹出会员开通窗'
                    : '已关闭会员拦截：所有曲目与白噪音对全站用户临时免费畅听，保留下方套餐配置'
                }
              </div>
            </div>
          </div>

          <div class="vip-preview-sec-box">
            <div class="vip-preview-sec-head">
              <label for="vip-preview-sec">非会员免费试听时长（秒）</label>
              <div class="vip-sec-presets" role="group" aria-label="快捷试听秒数">
                ${previewPresets
                  .map(
                    (sec) =>
                      `<button type="button" class="reverb-preset-btn ${vip.free_preview_seconds === sec ? 'on' : ''}" data-vip-sec-preset="${sec}">${sec === 0 ? '0s 立即弹窗' : `${sec}s`}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <div class="vip-preview-sec-input-row">
              <div class="ducking-num-box">
                <input
                  type="number"
                  id="vip-preview-sec"
                  min="0"
                  max="120"
                  step="1"
                  value="${vip.free_preview_seconds}"
                  aria-label="非会员免费试听时长（秒）"
                />
                <span>秒</span>
              </div>
              <span class="muted" style="font-size:12px">范围 0–120 秒（默认 15 秒，0 表示点击即弹会员窗）</span>
            </div>
          </div>
        </div>

        <div class="vip-plan-grid">
          ${vip.plans
            .map(
              (plan) => `
            <div class="vip-plan-card ${plan.enabled ? '' : 'is-off'}" data-plan-card="${esc(plan.id)}">
              <div class="vip-plan-top">
                <div class="vip-plan-id-wrap">
                  <span class="pill dark">${esc(plan.id)}</span>
                  <span class="vip-plan-live-price num" data-plan-preview="${esc(plan.id)}">
                    <b>${fmtYuan(plan.price_fen)}</b>
                    ${plan.original_price_fen > plan.price_fen ? `<s>${fmtYuan(plan.original_price_fen)}</s>` : ''}
                    <small>/ ${plan.duration_days} 天</small>
                  </span>
                </div>
                <label class="vip-plan-enable-wrap">
                  <span>上架</span>
                  <button
                    type="button"
                    class="switch ${plan.enabled ? 'on' : ''}"
                    data-plan-enabled="${esc(plan.id)}"
                    role="switch"
                    aria-checked="${plan.enabled ? 'true' : 'false'}"
                    aria-label="是否上架${esc(plan.name)}"
                  ></button>
                </label>
              </div>

              <div class="vip-plan-fields">
                <div class="form-row">
                  <label>套餐名称</label>
                  <input type="text" data-plan-field="name" data-plan-id="${esc(plan.id)}" value="${esc(plan.name)}" placeholder="例如：月度会员" />
                </div>

                <div class="form-grid-2">
                  <div class="form-row">
                    <label>
                      <span>收费价格（元）</span>
                      <span class="muted num" data-plan-fen-hint="${esc(plan.id)}">${plan.price_fen}分${plan.price_fen === 1 ? '·测试' : ''}</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      data-plan-field="price_yuan"
                      data-plan-id="${esc(plan.id)}"
                      value="${fenToYuanStr(plan.price_fen)}"
                      placeholder="19.90"
                    />
                  </div>
                  <div class="form-row">
                    <label>划线原价（元）</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      data-plan-field="original_price_yuan"
                      data-plan-id="${esc(plan.id)}"
                      value="${fenToYuanStr(plan.original_price_fen)}"
                      placeholder="29.90"
                    />
                  </div>
                </div>

                <div class="form-grid-2">
                  <div class="form-row">
                    <label>有效天数</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      data-plan-field="duration_days"
                      data-plan-id="${esc(plan.id)}"
                      value="${plan.duration_days}"
                    />
                  </div>
                  <div class="form-row">
                    <label>推荐角标</label>
                    <input
                      type="text"
                      data-plan-field="badge"
                      data-plan-id="${esc(plan.id)}"
                      value="${esc(plan.badge)}"
                      placeholder="如：超值推荐"
                    />
                  </div>
                </div>
              </div>
            </div>
          `,
            )
            .join('')}
        </div>

        <div class="vip-direct-pay-box">
          <div class="vip-direct-pay-title">
            ${ic('crown', 14)}
            <span>全平台直连普通微信支付（商户号 1114070340 · iOS / 安卓一致体验）</span>
          </div>
          <div class="muted" style="font-size:12.5px;line-height:1.6">
            当顶部「微信小程序会员收费总开关」开启后，iOS 与安卓微信小程序均直接调用商户号 <code>1114070340</code> 发起普通微信支付（JSAPI APIv3），无需配置虚拟支付固定档位；任意修改上方金额（精确到分，最低 ¥0.01）并保存后，前端展示与后台下单金额即刻同步。
          </div>
        </div>

        <div class="vip-save-bar">
          <div class="muted num" style="font-size:12px" id="vip-updated-at">
            ${
              state.vipSettingsUpdatedAt
                ? `最近保存：${esc(fmtDateTime(state.vipSettingsUpdatedAt))} · 配置键 app_settings.vip_membership`
                : '尚未保存自定义价格（当前展示默认推荐方案）· 配置键 app_settings.vip_membership'
            }
          </div>
          <button type="button" class="btn primary" id="btn-save-vip-settings">${ic('check', 15)} 保存会员价格与规则</button>
        </div>
      </div>
    </section>

    <!-- Card B: 曲库免费 / 会员专享快捷勾选 -->
    <section class="card vip-card mt" id="vip-card-tracks">
      <div class="card-h vip-card-head">
        <div>
          <h2>曲库免费 / 会员专享快捷勾选</h2>
          <div class="sub">哪首歌免费、哪首歌仅限会员，一键点击即刻写入线上 <code>tracks.is_free</code></div>
        </div>
        <div class="grow"></div>
        <span class="pill sky num">当前共 ${totalTracks} 首歌曲：免费 ${freeTrackCount} 首 · 会员专享 ${vipTrackCount} 首</span>
      </div>

      <div class="card-b">
        <div class="toolbar">
          <label class="field">
            ${ic('search', 15)}
            <input type="text" id="vip-trk-search" value="${esc(state.vipTrackSearch)}" placeholder="搜索歌名、歌手、场景…" />
          </label>
          <div class="seg" role="tablist" aria-label="按收费权限筛选">
            <button type="button" class="${state.vipTrackAccessFilter === 'all' ? 'on' : ''}" data-vip-trk-filter="all">全部 (${totalTracks})</button>
            <button type="button" class="${state.vipTrackAccessFilter === 'free' ? 'on' : ''}" data-vip-trk-filter="free">免费畅听 (${freeTrackCount})</button>
            <button type="button" class="${state.vipTrackAccessFilter === 'vip' ? 'on' : ''}" data-vip-trk-filter="vip">会员专享 VIP (${vipTrackCount})</button>
          </div>
          <div class="grow"></div>
          ${
            vipTrackCount > 0
              ? `<button type="button" class="btn sm" id="btn-vip-all-free">${ic('unlock', 13)} 一键全部设为免费</button>`
              : ''
          }
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>歌曲</th>
                <th>创作者 / 场景</th>
                <th>时长 / 上架</th>
                <th>收费权限（点击即时生效）</th>
                <th class="r">详情</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredTracks.length
                  ? filteredTracks
                      .map((t) => {
                        const isPub = t.is_published !== false && t.status === 'published';
                        return `
                          <tr>
                            <td>
                              <div class="cell-media">
                                ${renderThumb(t.cover_url, t.title, sceneColorById(t.scene_id))}
                                <div>
                                  <b>${esc(t.title)}</b>
                                  <small>${esc(t.subtitle || t.instrument || '—')}</small>
                                </div>
                              </div>
                            </td>
                            <td>
                              <div style="font-weight:500">${esc(t.artist || '—')}</div>
                              <div class="muted" style="font-size:12px">${esc(sceneNameById(t.scene_id))}</div>
                            </td>
                            <td>
                              <div class="badges">
                                <span class="num muted" style="font-size:12.5px">${fmtTime(t.duration_sec)}</span>
                                <span class="pill ${isPub ? 'good' : ''}">${isPub ? '已上架' : '已下架'}</span>
                              </div>
                            </td>
                            <td>
                              ${renderAccessTogglePillHtml(t, false)}
                            </td>
                            <td class="r">
                              <button type="button" class="btn ghost sm" data-vip-edit-track="${esc(t.id)}">${ic('edit', 13)} 编辑</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
                  : '<tr><td colspan="5"><div class="empty"><b>没有符合条件的歌曲</b>试试清除搜索词或切换筛选标签</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Card B2: 白噪音免费 / VIP 快捷配置 -->
    <section class="card vip-card mt" id="vip-card-ambient">
      <div class="card-h vip-card-head">
        <div>
          <h2>白噪音免费 / VIP 快捷配置</h2>
          <div class="sub">哪款白噪音免费开放、哪款仅限 VIP 会员专属，一键点击即刻写入线上 <code>ambient_sounds.is_free</code></div>
        </div>
        <div class="grow"></div>
        <span class="pill sky num">免费 ${freeAmbientCount} 个 / VIP ${vipAmbientCount} 个（共 ${totalAmbients} 个）</span>
      </div>

      <div class="card-b">
        <div class="toolbar">
          <label class="field">
            ${ic('search', 15)}
            <input type="text" id="vip-amb-search" value="${esc(state.vipAmbientSearch)}" placeholder="搜索白噪音名称、副标题、ID…" />
          </label>
          <div class="seg" role="tablist" aria-label="按白噪音收费权限筛选">
            <button type="button" class="${state.vipAmbientAccessFilter === 'all' ? 'on' : ''}" data-vip-amb-filter="all">全部 (${totalAmbients})</button>
            <button type="button" class="${state.vipAmbientAccessFilter === 'free' ? 'on' : ''}" data-vip-amb-filter="free">免费开放 (${freeAmbientCount})</button>
            <button type="button" class="${state.vipAmbientAccessFilter === 'vip' ? 'on' : ''}" data-vip-amb-filter="vip">VIP 专属 (${vipAmbientCount})</button>
          </div>
          <div class="grow"></div>
          ${
            vipAmbientCount > 0
              ? `<button type="button" class="btn sm" id="btn-vip-amb-all-free">${ic('unlock', 13)} 一键全部设为免费</button>`
              : ''
          }
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>白噪音</th>
                <th>分类</th>
                <th>启用状态</th>
                <th>收费权限（点击即时生效）</th>
                <th class="r">详情</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredAmbients.length
                  ? filteredAmbients
                      .map((a) => {
                        const free = isAmbientFree(a);
                        return `
                          <tr>
                            <td>
                              <div class="cell-media">
                                ${renderThumb(a.cover_url, a.name, a.category === 'baby' ? '#F3E5DE' : '#DCEBE4')}
                                <div>
                                  <div class="cell-title-row">
                                    <b>${esc(a.name)}</b>
                                    ${
                                      free
                                        ? '<span class="pill good pill-inline">免费</span>'
                                        : `<span class="pill vip-warm pill-inline">${ic('crown', 11)} VIP 专属</span>`
                                    }
                                    ${isRemoteUrl(a.video_url) ? `<span class="pill dark pill-inline">${ic('video', 11)} 动态视频</span>` : ''}
                                  </div>
                                  <small>${esc(a.subtitle || '—')} · <code>${esc(a.id)}</code></small>
                                </div>
                              </div>
                            </td>
                            <td>
                              <span class="pill ${a.category === 'baby' ? 'coral' : 'sky'}">${esc(ambientCategoryLabel(a.category))}</span>
                            </td>
                            <td>
                              <span class="pill ${a.is_active ? 'good' : ''}">${a.is_active ? '已启用' : '已停用'}</span>
                            </td>
                            <td>
                              ${renderAmbientAccessTogglePillHtml(a, false)}
                            </td>
                            <td class="r">
                              <button type="button" class="btn ghost sm" data-vip-edit-amb="${esc(a.id)}">${ic('edit', 13)} 编辑</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
                  : '<tr><td colspan="5"><div class="empty"><b>没有符合条件的白噪音</b>试试清除搜索词或切换筛选标签</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Card C: 会员激活码生成与微信支付订单记录 -->
    <section class="card vip-card mt" id="vip-card-codes-orders">
      <div class="card-h vip-card-head">
        <div>
          <h2>会员激活码生成与微信支付订单记录</h2>
          <div class="sub">为活动赠卡或客服渠道批量生成会员激活码，并实时查看 iOS 与安卓端小程序微信支付订单明细</div>
        </div>
        <div class="grow"></div>
        <button type="button" class="btn sm" id="btn-vip-refresh-records" ${state.vipLoadingRecords ? 'disabled' : ''}>
          ${ic('refresh', 13)} ${state.vipLoadingRecords ? '加载中…' : '刷新记录'}
        </button>
      </div>

      <div class="card-b vip-records-stack">
        <!-- C1: 会员激活码 -->
        <div class="vip-subpanel">
          <div class="vip-subpanel-head">
            <div>
              <h3>会员激活码（活动赠卡 / 客服发放）</h3>
              <span class="muted" style="font-size:12px">
                共 ${state.vipRedeemCodes.length} 个最近记录 · 待核销 <b>${unusedCodesCount}</b> 个
              </span>
            </div>
          </div>

          <div class="vip-code-gen-bar">
            <label class="field">
              <span class="muted">套餐</span>
              <select id="vip-gen-plan">
                ${vip.plans
                  .map(
                    (p) =>
                      `<option value="${esc(p.id)}">${esc(p.name)}（${p.duration_days} 天）</option>`,
                  )
                  .join('')}
              </select>
            </label>
            <label class="field">
              <span class="muted">数量</span>
              <select id="vip-gen-qty">
                <option value="1">1 个</option>
                <option value="5" selected>5 个</option>
                <option value="10">10 个</option>
              </select>
            </label>
            <label class="field vip-note-field">
              <span class="muted">备注</span>
              <input type="text" id="vip-gen-note" placeholder="选填，如：活动赠卡 / 客服发放" />
            </label>
            <button type="button" class="btn primary" id="btn-gen-vip-codes">${ic('plus', 14)} 批量生成激活码</button>
          </div>

          ${
            state.vipLastGeneratedCodes.length
              ? `
            <div class="vip-fresh-codes">
              <div class="vip-fresh-codes-head">
                <b>刚刚生成的 ${state.vipLastGeneratedCodes.length} 个激活码（点击即可复制）</b>
                <button type="button" class="btn sm primary" id="btn-copy-all-fresh-codes">${ic('copy', 13)} 一键复制全部</button>
              </div>
              <div class="vip-fresh-codes-list">
                ${state.vipLastGeneratedCodes
                  .map(
                    (code) =>
                      `<button type="button" class="vip-code-chip" data-copy-code="${esc(code)}" title="点击复制">${esc(code)} ${ic('copy', 12)}</button>`,
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          ${
            state.vipRedeemCodesError
              ? `<div class="auth-alert warn" style="margin:0">${esc(state.vipRedeemCodesError)}</div>`
              : !state.vipRedeemCodesLoaded && state.vipLoadingRecords
                ? '<div class="muted" style="padding:18px 4px;font-size:13px">正在拉取激活码记录…</div>'
                : state.vipRedeemCodes.length
                  ? `
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>激活码</th>
                        <th>对应套餐 / 天数</th>
                        <th>状态</th>
                        <th>核销信息</th>
                        <th>备注</th>
                        <th>创建时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${state.vipRedeemCodes
                        .map(
                          (c) => `
                        <tr>
                          <td>
                            <div class="vip-code-cell">
                              <code class="vip-code-mono">${esc(c.code)}</code>
                              <button type="button" class="btn ghost sm" data-copy-code="${esc(c.code)}" title="复制激活码">${ic('copy', 13)} 复制</button>
                            </div>
                          </td>
                          <td>
                            <b>${esc(c.plan_name || c.plan_id || '—')}</b>
                            <span class="muted num" style="font-size:12px"> · ${Number(c.duration_days) || 0} 天</span>
                          </td>
                          <td>
                            <span class="pill ${c.is_used ? '' : 'good'}">${c.is_used ? '已核销' : '未使用'}</span>
                          </td>
                          <td class="muted" style="font-size:12px">
                            ${
                              c.is_used
                                ? `<div title="${esc(c.used_by_subject || '')}">${esc(maskOpenId(c.used_by_subject))}</div><div>${esc(fmtDateTime(c.used_at))}</div>`
                                : '—'
                            }
                          </td>
                          <td class="muted" style="font-size:12.5px">${esc(c.note || '—')}</td>
                          <td class="num muted" style="font-size:12px">${esc(fmtDateTime(c.created_at))}</td>
                        </tr>
                      `,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
                  : '<div class="empty" style="padding:28px 16px"><b>暂无激活码记录</b>选择套餐与数量后点击「批量生成激活码」即可生成</div>'
          }
        </div>

        <!-- C2: 微信支付订单记录 -->
        <div class="vip-subpanel">
          <div class="vip-subpanel-head">
            <div>
              <h3>微信支付订单记录（public.wx_pay_orders）</h3>
              <span class="muted num" style="font-size:12px">
                最近 ${state.vipPayOrders.length} 笔订单 · 已支付 <b>${paidOrders.length}</b> 笔 · 实收合计 <b>${fmtYuan(paidTotalFen)}</b>
              </span>
            </div>
          </div>

          ${
            state.vipPayOrdersError
              ? `<div class="auth-alert warn" style="margin:0">${esc(state.vipPayOrdersError)}</div>`
              : !state.vipPayOrdersLoaded && state.vipLoadingRecords
                ? '<div class="muted" style="padding:18px 4px;font-size:13px">正在拉取微信支付订单…</div>'
                : state.vipPayOrders.length
                  ? `
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>商户订单号</th>
                        <th>微信用户</th>
                        <th>套餐</th>
                        <th>支付金额</th>
                        <th>状态</th>
                        <th>支付时间</th>
                        <th>创建时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${state.vipPayOrders
                        .map((o) => {
                          const st = wxPayOrderStatusMeta(o.status);
                          return `
                            <tr>
                              <td><code class="vip-code-mono">${esc(o.out_trade_no || '—')}</code></td>
                              <td class="muted" style="font-size:12px" title="${esc(o.wx_openid || '')}">${esc(maskOpenId(o.wx_openid))}</td>
                              <td><b>${esc(o.plan_name || '—')}</b></td>
                              <td class="num" style="font-weight:600">${fmtYuan(o.amount_fen)}</td>
                              <td><span class="pill ${st.cls}">${esc(st.label)}</span></td>
                              <td class="num muted" style="font-size:12px">${esc(fmtDateTime(o.paid_at))}</td>
                              <td class="num muted" style="font-size:12px">${esc(fmtDateTime(o.created_at))}</td>
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
                  : '<div class="empty" style="padding:28px 16px"><b>暂无微信支付订单</b>用户在 iOS / 安卓 / 鸿蒙端小程序完成微信支付后，订单将自动同步至此</div>'
          }
        </div>
      </div>
    </section>
  `;

  // ---------- Top Remote Switch + Card A interactions ----------
  const draftVip = parseVipMembershipSettings(state.vipSettings);
  const remoteSwitchBtn = $('#vip-weapp-remote-switch', el);
  const enabledSw = $('#vip-enabled-switch', el);
  const masterPill = $('#vip-master-pill', el);
  const enabledDesc = $('#vip-enabled-desc', el);
  const previewSecInput = $('#vip-preview-sec', el);
  const secPresetBtns = $$('[data-vip-sec-preset]', el);

  const collectVipPayloadFromForm = ({ overrideWeappBillingEnabled } = {}) => {
    const secVal = Number(previewSecInput?.value);
    const freePreviewSeconds = Number.isFinite(secVal)
      ? Math.max(0, Math.min(120, Math.round(secVal)))
      : draftVip.free_preview_seconds;
    const nextPlans = [];
    for (const basePlan of draftVip.plans) {
      const card = $(`[data-plan-card="${basePlan.id}"]`, el);
      const name = $(`[data-plan-field="name"][data-plan-id="${basePlan.id}"]`, card)?.value.trim() || basePlan.name;
      const priceFen = yuanInputToFen(
        $(`[data-plan-field="price_yuan"][data-plan-id="${basePlan.id}"]`, card)?.value,
        { minFen: 1, allowZero: false },
      );
      if (priceFen === null) {
        return {
          error: `套餐「${name}」收费价格无效，请输入不低于 0.01 元的金额`,
          focusEl: $(`[data-plan-field="price_yuan"][data-plan-id="${basePlan.id}"]`, card),
        };
      }
      const origFen = yuanInputToFen(
        $(`[data-plan-field="original_price_yuan"][data-plan-id="${basePlan.id}"]`, card)?.value,
        { minFen: 0, allowZero: true },
      );
      if (origFen === null) {
        return {
          error: `套餐「${name}」划线原价无效，请输入有效金额`,
          focusEl: $(`[data-plan-field="original_price_yuan"][data-plan-id="${basePlan.id}"]`, card),
        };
      }
      const rawDays = Number($(`[data-plan-field="duration_days"][data-plan-id="${basePlan.id}"]`, card)?.value);
      if (!Number.isFinite(rawDays) || Math.round(rawDays) < 1) {
        return {
          error: `套餐「${name}」有效天数必须为大于等于 1 的整数`,
          focusEl: $(`[data-plan-field="duration_days"][data-plan-id="${basePlan.id}"]`, card),
        };
      }
      const badge = $(`[data-plan-field="badge"][data-plan-id="${basePlan.id}"]`, card)?.value.trim() || '';
      const exactPrice = Number((priceFen / 100).toFixed(2));
      nextPlans.push({
        id: basePlan.id,
        name,
        price: exactPrice,
        price_fen: Math.round(Number(exactPrice) * 100),
        original_price_fen: origFen,
        duration_days: Math.round(rawDays),
        badge,
        enabled: Boolean(basePlan.enabled),
      });
    }

    const weappBillingEnabled =
      typeof overrideWeappBillingEnabled === 'boolean'
        ? overrideWeappBillingEnabled
        : Boolean(draftVip.weapp_billing_enabled);

    return {
      value: {
        enabled: Boolean(draftVip.enabled),
        weapp_billing_enabled: weappBillingEnabled,
        free_preview_seconds: freePreviewSeconds,
        plans: nextPlans,
      },
    };
  };

  if (remoteSwitchBtn) {
    remoteSwitchBtn.onclick = async () => {
      const nextWeappEnabled = !draftVip.weapp_billing_enabled;
      const collected = collectVipPayloadFromForm({ overrideWeappBillingEnabled: nextWeappEnabled });
      const nextValue = collected.error
        ? {
            ...parseVipMembershipSettings(state.vipSettings),
            weapp_billing_enabled: nextWeappEnabled,
          }
        : collected.value;

      remoteSwitchBtn.disabled = true;
      try {
        const nowIso = new Date().toISOString();
        const { data, error } = await supabase
          .from('app_settings')
          .upsert(
            {
              key: 'vip_membership',
              value: nextValue,
              updated_at: nowIso,
            },
            { onConflict: 'key' },
          )
          .select('key, value, updated_at')
          .single();
        if (error) {
          toast(`切换远程开关失败：${error.message}`);
          return;
        }
        state.vipSettings = parseVipMembershipSettings(data?.value || nextValue);
        state.vipSettingsUpdatedAt = data?.updated_at || nowIso;
        toast(
          state.vipSettings.weapp_billing_enabled
            ? '已开启线上直接收款模式（iOS / 安卓直连微信支付 1114070340，实时生效）'
            : '已切换为提审保护模式（小程序隐藏全部付费入口，实时生效）',
        );
        renderWorkspace();
      } catch (err) {
        toast(`切换远程开关失败：${err?.message || err}`);
      } finally {
        if (remoteSwitchBtn.isConnected) {
          remoteSwitchBtn.disabled = false;
        }
      }
    };
  }

  const syncMasterUi = () => {
    if (enabledSw) {
      enabledSw.classList.toggle('on', draftVip.enabled);
      enabledSw.setAttribute('aria-checked', draftVip.enabled ? 'true' : 'false');
    }
    if (masterPill) {
      masterPill.textContent = draftVip.enabled ? '试听拦截已开启' : '全站免费试听';
      masterPill.className = `pill ${draftVip.enabled ? 'coral' : ''}`;
    }
    if (enabledDesc) {
      enabledDesc.textContent = draftVip.enabled
        ? '非会员播放标记为「VIP 专属」的歌曲或白噪音时，将按下方试听秒数拦截并弹出会员开通窗'
        : '已关闭会员拦截：所有曲目与白噪音对全站用户临时免费畅听，保留下方套餐配置';
    }
  };

  if (enabledSw) {
    enabledSw.onclick = () => {
      draftVip.enabled = !draftVip.enabled;
      syncMasterUi();
    };
  }

  const syncPreviewSecUi = (val, syncInput = true) => {
    const num = Number(val);
    const clamped = Number.isFinite(num) ? Math.max(0, Math.min(120, Math.round(num))) : draftVip.free_preview_seconds;
    draftVip.free_preview_seconds = clamped;
    if (previewSecInput && syncInput) previewSecInput.value = String(clamped);
    secPresetBtns.forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.vipSecPreset) === clamped);
    });
  };

  if (previewSecInput) {
    previewSecInput.oninput = () => {
      if (previewSecInput.value === '') return;
      syncPreviewSecUi(previewSecInput.value, false);
    };
    previewSecInput.onchange = () => syncPreviewSecUi(previewSecInput.value, true);
    previewSecInput.onblur = () => syncPreviewSecUi(previewSecInput.value, true);
  }
  secPresetBtns.forEach((btn) => {
    btn.onclick = () => syncPreviewSecUi(Number(btn.dataset.vipSecPreset), true);
  });

  const refreshPlanLivePreview = (planId) => {
    const card = $(`[data-plan-card="${planId}"]`, el);
    if (!card) return;
    const priceInput = $(`[data-plan-field="price_yuan"][data-plan-id="${planId}"]`, card);
    const origInput = $(`[data-plan-field="original_price_yuan"][data-plan-id="${planId}"]`, card);
    const daysInput = $(`[data-plan-field="duration_days"][data-plan-id="${planId}"]`, card);
    const previewEl = $(`[data-plan-preview="${planId}"]`, card);
    const fenHintEl = $(`[data-plan-fen-hint="${planId}"]`, card);

    const priceFen = yuanInputToFen(priceInput?.value, { minFen: 1, allowZero: false });
    const origFen = yuanInputToFen(origInput?.value, { minFen: 0, allowZero: true }) ?? 0;
    const days = Math.max(1, Math.round(Number(daysInput?.value) || 1));

    if (fenHintEl) {
      fenHintEl.textContent =
        priceFen !== null ? `${priceFen}分${priceFen === 1 ? '·测试' : ''}` : '≥ 0.01元';
    }
    if (previewEl && priceFen !== null) {
      previewEl.innerHTML = `<b>${fmtYuan(priceFen)}</b>${origFen > priceFen ? ` <s>${fmtYuan(origFen)}</s>` : ''} <small>/ ${days} 天</small>`;
    }
  };

  $$('[data-plan-enabled]', el).forEach((sw) => {
    sw.onclick = () => {
      const planId = sw.dataset.planEnabled;
      const plan = draftVip.plans.find((p) => p.id === planId);
      if (!plan) return;
      plan.enabled = !plan.enabled;
      sw.classList.toggle('on', plan.enabled);
      sw.setAttribute('aria-checked', plan.enabled ? 'true' : 'false');
      const card = $(`[data-plan-card="${planId}"]`, el);
      if (card) card.classList.toggle('is-off', !plan.enabled);
    };
  });

  $$('[data-plan-field]', el).forEach((input) => {
    input.addEventListener('input', () => {
      refreshPlanLivePreview(input.dataset.planId);
    });
  });

  const saveVipBtn = $('#btn-save-vip-settings', el);
  if (saveVipBtn) {
    saveVipBtn.onclick = async () => {
      const collected = collectVipPayloadFromForm();
      if (collected.error) {
        toast(collected.error);
        collected.focusEl?.focus();
        return;
      }
      const nextValue = collected.value;

      saveVipBtn.disabled = true;
      saveVipBtn.textContent = '保存中…';
      try {
        const nowIso = new Date().toISOString();
        const { data, error } = await supabase
          .from('app_settings')
          .upsert(
            {
              key: 'vip_membership',
              value: nextValue,
              updated_at: nowIso,
            },
            { onConflict: 'key' },
          )
          .select('key, value, updated_at')
          .single();
        if (error) {
          toast(`保存会员配置失败：${error.message}`);
          return;
        }
        state.vipSettings = parseVipMembershipSettings(data?.value || nextValue);
        state.vipSettingsUpdatedAt = data?.updated_at || nowIso;
        toast('会员价格与收费规则已保存并实时同步');
        renderWorkspace();
      } catch (err) {
        toast(`保存会员配置失败：${err?.message || err}`);
      } finally {
        if (saveVipBtn.isConnected) {
          saveVipBtn.disabled = false;
          saveVipBtn.innerHTML = `${ic('check', 15)} 保存会员价格与规则`;
        }
      }
    };
  }

  // ---------- Card B interactions ----------
  const vipSearch = $('#vip-trk-search', el);
  if (vipSearch) {
    vipSearch.oninput = (e) => {
      state.vipTrackSearch = e.target.value;
      renderVipView(el);
      const input = $('#vip-trk-search', el);
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    };
  }

  $$('[data-vip-trk-filter]', el).forEach((btn) => {
    btn.onclick = () => {
      state.vipTrackAccessFilter = btn.dataset.vipTrkFilter;
      renderVipView(el);
    };
  });

  $$('[data-set-track-free]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.setTrackFree;
      const nextIsFree = btn.dataset.freeVal === 'true';
      toggleTrackFreeStatus(id, nextIsFree, btn);
    };
  });

  $$('[data-vip-edit-track]', el).forEach((btn) => {
    btn.onclick = () => {
      const track = state.tracks.find((item) => item.id === btn.dataset.vipEditTrack);
      if (track) openTrackDrawer(track);
    };
  });

  const allFreeBtn = $('#btn-vip-all-free', el);
  if (allFreeBtn) {
    allFreeBtn.onclick = () => {
      const lockedIds = state.tracks.filter((t) => !isTrackFree(t)).map((t) => t.id);
      if (!lockedIds.length) return;
      openConfirm({
        title: `将全部 ${lockedIds.length} 首 VIP 歌曲恢复为免费畅听？`,
        message: '执行后所有曲目都将标记为「免费畅听」，小程序用户可直接听全曲。',
        confirmLabel: '确认全部设为免费',
        danger: false,
        onConfirm: async () => {
          const { error } = await supabase
            .from('tracks')
            .update({ is_free: true, is_member_only: false })
            .in('id', lockedIds);
          if (error) throw error;
          state.tracks.forEach((t) => {
            if (lockedIds.includes(t.id)) {
              t.is_free = true;
              t.is_member_only = false;
            }
          });
          toast(`已将 ${lockedIds.length} 首歌曲全部设为免费畅听`);
          renderWorkspace();
        },
      });
    };
  }

  // ---------- Card B2 interactions (白噪音免费 / VIP 快捷配置) ----------
  const vipAmbSearch = $('#vip-amb-search', el);
  if (vipAmbSearch) {
    vipAmbSearch.oninput = (e) => {
      state.vipAmbientSearch = e.target.value;
      renderVipView(el);
      const input = $('#vip-amb-search', el);
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    };
  }

  $$('[data-vip-amb-filter]', el).forEach((btn) => {
    btn.onclick = () => {
      state.vipAmbientAccessFilter = btn.dataset.vipAmbFilter;
      renderVipView(el);
    };
  });

  $$('[data-set-ambient-free]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.setAmbientFree;
      const nextIsFree = btn.dataset.freeVal === 'true';
      toggleAmbientFreeStatus(id, nextIsFree, btn);
    };
  });

  $$('[data-vip-edit-amb]', el).forEach((btn) => {
    btn.onclick = () => {
      const item = state.ambientSounds.find((a) => a.id === btn.dataset.vipEditAmb);
      if (item) openAmbientDrawer(item);
    };
  });

  const allAmbFreeBtn = $('#btn-vip-amb-all-free', el);
  if (allAmbFreeBtn) {
    allAmbFreeBtn.onclick = () => {
      const lockedIds = state.ambientSounds.filter((a) => !isAmbientFree(a)).map((a) => a.id);
      if (!lockedIds.length) return;
      openConfirm({
        title: `将全部 ${lockedIds.length} 个 VIP 白噪音恢复为免费开放？`,
        message: '执行后所有白噪音都将标记为「免费开放」，所有用户可直接收听与混音。',
        confirmLabel: '确认全部设为免费',
        danger: false,
        onConfirm: async () => {
          const { error } = await supabase
            .from('ambient_sounds')
            .update({ is_free: true })
            .in('id', lockedIds);
          if (error) {
            if (isMissingSchemaError(error, 'is_free')) {
              throw new Error('请先在 Supabase 执行 0014_ambient_sounds_is_free.sql 迁移以启用 ambient_sounds.is_free 字段');
            }
            throw error;
          }
          state.ambientSounds.forEach((a) => {
            if (lockedIds.includes(a.id)) {
              a.is_free = true;
            }
          });
          toast(`已将 ${lockedIds.length} 个白噪音全部设为免费开放`);
          renderWorkspace();
        },
      });
    };
  }

  // ---------- Card C interactions ----------
  const refreshRecordsBtn = $('#btn-vip-refresh-records', el);
  if (refreshRecordsBtn) {
    refreshRecordsBtn.onclick = async () => {
      await fetchVipRecords(true, true);
      toast('已刷新激活码与订单记录');
    };
  }

  const genBtn = $('#btn-gen-vip-codes', el);
  if (genBtn) {
    genBtn.onclick = async () => {
      const planId = $('#vip-gen-plan', el)?.value || 'monthly';
      const qty = Math.max(1, Math.min(20, Number.parseInt($('#vip-gen-qty', el)?.value, 10) || 1));
      const note = $('#vip-gen-note', el)?.value.trim() || '';
      const plan =
        vip.plans.find((p) => p.id === planId) ||
        DEFAULT_VIP_MEMBERSHIP_SETTINGS.plans.find((p) => p.id === planId) ||
        vip.plans[0];

      const codeSet = new Set();
      while (codeSet.size < qty) {
        codeSet.add(generateRedeemCode());
      }
      const codes = Array.from(codeSet);
      const rows = codes.map((code) => ({
        code,
        plan_id: plan.id,
        plan_name: plan.name,
        duration_days: plan.duration_days,
        note,
      }));

      genBtn.disabled = true;
      genBtn.textContent = '生成中…';
      try {
        const { data, error } = await supabase.from('vip_redeem_codes').insert(rows).select('*');
        if (error) {
          if (isMissingSchemaError(error)) {
            toast('生成失败：请先在 Supabase 执行 0012_vip_membership_wxpay.sql 迁移创建 vip_redeem_codes 表');
          } else {
            toast(`生成激活码失败：${error.message}`);
          }
          return;
        }
        state.vipLastGeneratedCodes = (data || rows).map((r) => r.code);
        state.vipRedeemCodes = [...(data || []), ...state.vipRedeemCodes];
        state.vipRedeemCodesError = null;
        toast(`已成功生成 ${state.vipLastGeneratedCodes.length} 个「${plan.name}」激活码`);
        renderVipView(el);
      } catch (err) {
        toast(`生成激活码失败：${err?.message || err}`);
      } finally {
        if (genBtn.isConnected) {
          genBtn.disabled = false;
          genBtn.innerHTML = `${ic('plus', 14)} 批量生成激活码`;
        }
      }
    };
  }

  $$('[data-copy-code]', el).forEach((btn) => {
    btn.onclick = () => {
      const code = btn.dataset.copyCode;
      if (code) copyTextToClipboard(code, `激活码 ${code} 已复制`);
    };
  });

  const copyAllBtn = $('#btn-copy-all-fresh-codes', el);
  if (copyAllBtn) {
    copyAllBtn.onclick = () => {
      if (!state.vipLastGeneratedCodes.length) return;
      copyTextToClipboard(
        state.vipLastGeneratedCodes.join('\n'),
        `已复制全部 ${state.vipLastGeneratedCodes.length} 个新激活码`,
      );
    };
  }
}

function renderDiaryView(el) {
  const pendingReports = state.reports.filter((r) => r.status === 'pending').length;
  const list = state.diaries.filter(
    (d) => state.diaryFilter === 'all' || d.moderation_status === state.diaryFilter,
  );

  const tabBar = `
    <div class="toolbar" style="margin-bottom:14px">
      <div class="seg">
        <button type="button" class="${state.diaryTab === 'posts' ? 'on' : ''}" data-dtab="posts">半拍小窝审核 (${state.diaries.length})</button>
        <button type="button" class="${state.diaryTab === 'reports' ? 'on' : ''}" data-dtab="reports">用户举报 (${pendingReports > 0 ? `待处理 ${pendingReports}` : state.reports.length})</button>
      </div>
    </div>
  `;

  if (state.diaryTab === 'reports') {
    el.innerHTML = `
      ${tabBar}
      <div class="card">
        ${
          state.reports.length
            ? state.reports
                .map((r) => {
                  const statusClass =
                    r.status === 'reviewed' ? 'good' : r.status === 'pending' ? 'warn' : '';
                  const relatedPost =
                    r.target_type === 'diary_post' ? state.diaries.find((d) => d.id === r.target_id) : null;
                  return `
                    <div class="report-item">
                      <div>
                        <div class="report-meta">
                          <span class="pill sky">${esc(reportTargetLabel(r.target_type))}</span>
                          <span class="pill ${statusClass}">${esc(reportStatusLabel(r.status))}</span>
                          <b style="color:var(--ink)">理由：${esc(r.reason)}</b>
                          <span>目标 ID：<code>${esc(r.target_id)}</code></span>
                          <span>${fmtDateTime(r.created_at)}</span>
                        </div>
                        ${r.details ? `<p class="report-details">补充说明：${esc(r.details)}</p>` : ''}
                        ${
                          relatedPost
                            ? `<p class="report-details" style="color:var(--ink-3)">对应动态（${esc(relatedPost.author_name)}）：${esc(relatedPost.content.slice(0, 120))}</p>`
                            : ''
                        }
                      </div>
                      <div class="report-acts">
                        ${
                          r.status !== 'reviewed'
                            ? `<button type="button" class="btn sm good" data-rep-id="${esc(r.id)}" data-rep-st="reviewed">标记已处理</button>`
                            : ''
                        }
                        ${
                          r.status !== 'dismissed'
                            ? `<button type="button" class="btn sm" data-rep-id="${esc(r.id)}" data-rep-st="dismissed">忽略</button>`
                            : ''
                        }
                        ${
                          relatedPost && relatedPost.moderation_status !== 'rejected'
                            ? `<button type="button" class="btn sm bad" data-rep-reject-post="${esc(relatedPost.id)}" data-rep-src="${esc(r.id)}">下架该动态</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')
            : '<div class="empty"><b>暂无用户举报记录</b>来自 App 半拍小窝的举报将实时汇总在此，便于 24 小时内响应处置</div>'
        }
      </div>
    `;

    $$('[data-dtab]', el).forEach((btn) => {
      btn.onclick = () => {
        state.diaryTab = btn.dataset.dtab;
        renderDiaryView(el);
      };
    });

    $$('[data-rep-id]', el).forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.repId;
        const status = btn.dataset.repSt;
        btn.disabled = true;
        const { error } = await supabase.from('content_reports').update({ status }).eq('id', id);
        if (error) {
          toast(`更新举报状态失败：${error.message}`);
          btn.disabled = false;
          return;
        }
        const rep = state.reports.find((item) => item.id === id);
        if (rep) rep.status = status;
        toast(`举报已标记为「${reportStatusLabel(status)}」`);
        renderWorkspace();
      };
    });

    $$('[data-rep-reject-post]', el).forEach((btn) => {
      btn.onclick = async () => {
        const postId = btn.dataset.repRejectPost;
        const repId = btn.dataset.repSrc;
        btn.disabled = true;
        const [postRes, repRes] = await Promise.all([
          supabase.from('diary_posts').update({ moderation_status: 'rejected' }).eq('id', postId),
          supabase.from('content_reports').update({ status: 'reviewed' }).eq('id', repId),
        ]);
        if (postRes.error || repRes.error) {
          toast(`处置失败：${(postRes.error || repRes.error).message}`);
          btn.disabled = false;
          return;
        }
        const post = state.diaries.find((d) => d.id === postId);
        if (post) post.moderation_status = 'rejected';
        const rep = state.reports.find((r) => r.id === repId);
        if (rep) rep.status = 'reviewed';
        toast('已下架违规动态并将举报标记为已处理');
        renderWorkspace();
      };
    });
    return;
  }

  el.innerHTML = `
    ${tabBar}
    <div class="toolbar">
      <div class="seg">
        <button type="button" class="${state.diaryFilter === 'all' ? 'on' : ''}" data-df="all">全部 (${state.diaries.length})</button>
        <button type="button" class="${state.diaryFilter === 'pending' ? 'on' : ''}" data-df="pending">待审核</button>
        <button type="button" class="${state.diaryFilter === 'approved' ? 'on' : ''}" data-df="approved">已通过</button>
        <button type="button" class="${state.diaryFilter === 'self_only' ? 'on' : ''}" data-df="self_only">仅本人</button>
        <button type="button" class="${state.diaryFilter === 'rejected' ? 'on' : ''}" data-df="rejected">已拒绝</button>
      </div>
    </div>

    <div class="card">
      ${
        list.length
          ? list
              .map((d) => {
                const track = state.tracks.find((t) => t.id === d.track_id);
                const isPrivate = d.is_public === false || d.visibility === 'private';
                const remoteImgs = Array.isArray(d.images) ? d.images.filter((u) => isRemoteUrl(u)) : [];
                const statusClass =
                  d.moderation_status === 'approved'
                    ? 'good'
                    : d.moderation_status === 'pending'
                      ? 'warn'
                      : 'bad';
                return `
                  <div class="diary-item">
                    ${
                      isRemoteUrl(d.author_avatar_url)
                        ? `<img class="diary-avatar" src="${esc(d.author_avatar_url)}" alt="" />`
                        : `<div class="diary-avatar">${esc((d.author_name || '旅').slice(0, 1))}</div>`
                    }
                    <div>
                      <div class="diary-meta">
                        <b style="color:var(--ink);font-size:13.5px">${esc(d.author_name)}</b>
                        <span class="pill ${isPrivate ? 'dark' : 'good'}">${isPrivate ? '私密' : '公开'}</span>
                        <span class="pill ${statusClass}">${esc(diaryStatusLabel(d.moderation_status))}</span>
                        ${d.topic_tag ? `<span class="pill coral">${esc(d.topic_tag)}</span>` : ''}
                        ${d.baby_age_label ? `<span class="pill">宝宝 ${esc(d.baby_age_label)}</span>` : ''}
                        ${d.mood ? `<span class="pill sky">${esc(d.mood)}</span>` : ''}
                        <span>${fmtDateTime(d.created_at)}</span>
                      </div>
                      <p class="diary-text">${esc(d.content)}</p>
                      ${
                        remoteImgs.length
                          ? `<div class="diary-img-strip">${remoteImgs.map((u) => `<img src="${esc(u)}" alt="动态配图" loading="lazy" />`).join('')}</div>`
                          : ''
                      }
                      <div class="diary-meta">
                        ${track ? `<span class="pill">关联曲目：${esc(track.title)}</span>` : ''}
                        <span>赞 ${d.likes_count ?? 0}</span>
                        <span>评论 ${d.comments_count ?? 0}</span>
                        <span>收藏 ${d.bookmarks_count ?? 0}</span>
                      </div>
                    </div>
                    <div class="diary-acts">
                      ${
                        d.moderation_status !== 'approved'
                          ? `<button type="button" class="btn sm good" data-mod-id="${esc(d.id)}" data-mod-st="approved">通过</button>`
                          : ''
                      }
                      ${
                        d.moderation_status !== 'self_only'
                          ? `<button type="button" class="btn sm" data-mod-id="${esc(d.id)}" data-mod-st="self_only">仅本人</button>`
                          : ''
                      }
                      ${
                        d.moderation_status !== 'rejected'
                          ? `<button type="button" class="btn sm bad" data-mod-id="${esc(d.id)}" data-mod-st="rejected">拒绝</button>`
                          : ''
                      }
                      <button type="button" class="btn ghost sm bad" data-del-diary="${esc(d.id)}">${ic('trash', 14)}</button>
                    </div>
                  </div>
                `;
              })
              .join('')
          : '<div class="empty"><b>当前筛选下暂无半拍小窝动态</b></div>'
      }
    </div>
  `;

  $$('[data-dtab]', el).forEach((btn) => {
    btn.onclick = () => {
      state.diaryTab = btn.dataset.dtab;
      renderDiaryView(el);
    };
  });

  $$('[data-df]', el).forEach((btn) => {
    btn.onclick = () => {
      state.diaryFilter = btn.dataset.df;
      renderDiaryView(el);
    };
  });

  $$('[data-mod-id]', el).forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.modId;
      const status = btn.dataset.modSt;
      btn.disabled = true;
      const { error } = await supabase
        .from('diary_posts')
        .update({ moderation_status: status })
        .eq('id', id);
      if (error) {
        toast(`审核更新失败：${error.message}`);
        btn.disabled = false;
        return;
      }
      const post = state.diaries.find((d) => d.id === id);
      if (post) post.moderation_status = status;
      toast(`已更新为「${diaryStatusLabel(status)}」`);
      renderDiaryView(el);
    };
  });

  $$('[data-del-diary]', el).forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.delDiary;
      openConfirm({
        title: '永久删除这条半拍小窝动态？',
        message: '删除后不可恢复，其下属评论、点赞和收藏也将一并移除。',
        onConfirm: async () => {
          const { error } = await supabase.from('diary_posts').delete().eq('id', id);
          if (error) throw error;
          state.diaries = state.diaries.filter((d) => d.id !== id);
          toast('半拍小窝动态已删除');
          renderWorkspace();
        },
      });
    };
  });
}

/* ---------------- 顶层渲染与启动 ---------------- */
function renderApp() {
  if (!state.config.valid || !state.session) {
    renderAuthPage();
    return;
  }
  if (!state.isAdmin) {
    renderNonAdminGate();
    return;
  }
  renderWorkspace();
}

async function bootstrap() {
  state.route = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
  try {
    await loadSupabaseSdk();
  } catch (err) {
    $('#root').innerHTML = `
      <div class="auth-page">
        <div class="auth-card">
          <div class="auth-brand"><div class="brand-orb"></div><div><h1>半拍</h1><small>SDK 加载失败</small></div></div>
          <div class="auth-alert error">无法加载 Supabase JS 客户端：${esc(err.message)}。请检查网络连接后刷新页面。</div>
        </div>
      </div>
    `;
    return;
  }

  const ready = initSupabaseClient();
  if (!ready) {
    renderAuthPage();
    return;
  }

  const { data } = await supabase.auth.getSession();
  state.session = data?.session || null;

  if (state.session) {
    await checkAdminStatus();
    if (state.isAdmin) {
      await fetchAllData();
      return;
    }
  }
  renderApp();
}

window.addEventListener('hashchange', () => {
  if (state.isAdmin) {
    state.route = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
    renderWorkspace();
  }
});

bootstrap();
