// 时光盒子 · 机场翻页钟（磨砂黑翻牌 + 白色油漆字）v1.4.4
//
// 注意：QuickJS 每次调用都是全新运行时，模块级变量不会跨调用保留，
// 当前显示的数字、牌面状态都保存在 ctx.state 里。
//
// 视觉结构（全部是 Image + 动态 Grid 轨道，所以能跟着格子大小等比缩放）：
//   flap/board.png          铺满窗口内容区的底板（不透明方形渐变，由宿主拉伸）
//   flap/tile0..9.png       静止牌面（牌体 + 数字）
//   flap/tXYa/b.gif         全部 90 种数字跳变的专属翻牌 GIF（不再有通用占位图）
//   flap/colon.png          冒号（30x104 单元格里画两个点）
//   flap/uXXXX.png          日期小牌（28x44，按 Unicode 码点烘焙单个字符）
//   flap/roll00a..13b.gif   日期整排翻动（透明末帧，播完露出下面的新日期）
//
// 布局：boardImg 直接以 Stretch 填满窗口内容区；logic.js 读取
// ctx.env.windowWidth / windowHeight 算出缩放系数 s，把时钟行与日期行
// 各 Grid 的 columns / rows 轨道写成 `${s}` 像素，元素本身不设宽高，
// 由单元格拉伸填充。日期牌相对时钟牌更大，缩小后依然可读。
//
// 音效：按「发声时机」设置决定哪些 tick 发声；单牌翻动放 flap.wav 短响，
// 同一 tick 内 >= 2 块牌翻动放 airport_cascade.wav 机场连翻声。

const CHROME = 0;          // 显示类小组件在 Overlay 标题栏模式下内容区 = 整个窗口（标题栏悬浮不占位）
const ROW_GAP = 8;         // 时钟行与日期行的间距
const TILE_W = 57;
const TILE_H = 116;
const GAP_X = 5;
const COLON_W = 30;
const DTILE_W = 28;
const DTILE_H = 48;
const DTILE_GAP = 2;
const MX = 14;             // 左右留白（固定屏幕像素，不随缩放变化）
const MY = 6;              // 上下留白（固定屏幕像素，不随缩放变化）
const SMALLS = 14;
const SLOTS = 6;
const ROLL_MS = 560;       // 日期整排翻动的总时长（最慢一块牌约 558ms，100ms tick 到点即收起遮罩）

// 设计稿内容尺寸（DIP）：时钟行宽 417，日期行宽 418，内容总高 172（宽高比 2.43，与窗口一致）
const CONTENT_W = DTILE_W * SMALLS + DTILE_GAP * (SMALLS - 1);
const CONTENT_H = TILE_H + ROW_GAP + DTILE_H;

const FLAP_WAV = 'flap.wav';
const CASCADE_WAV = 'airport_cascade.wav';

const WEEK_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEK_ZH3 = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEK_ZH1 = ['日', '一', '二', '三', '四', '五', '六'];
const WEEK_EN = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WEEK_EN3 = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const WEEK_EN1 = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const LUNAR_MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '腊月'];
const LUNAR_DAYS = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

function readBool(v, def) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || String(v).toLowerCase() === 'true';
}

function nowMsOf(ctx) {
  const v = ctx.env && ctx.env.nowMs;
  return Number.isFinite(Number(v)) ? Number(v) : Date.now();
}

function tzOffsetMs(ctx) {
  const iso = String((ctx.env && ctx.env.isoDateTime) || '');
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(iso);
  if (!m) return 8 * 3600000; // 中国标准时间
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (parseInt(m[2], 10) * 3600000 + parseInt(m[3], 10) * 60000);
}

function localDateParts(ctx, nowMs) {
  const off = tzOffsetMs(ctx);
  const d = new Date(nowMs + off);
  return {
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds(),
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    da: d.getUTCDate(),
    dow: d.getUTCDay(),
    day: Math.floor((nowMs + off) / 86400000),
  };
}

// ---------------------------------------------------------------- 历法（干支 / 农历）
// 农历与节气按东八区计算；新月在 Meeus 平均新月公式上加主要周期修正项，精度约 1 分钟。

function daysFromCivil(y, m, d) {
  if (m <= 2) y -= 1;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = m + (m > 2 ? -3 : 9);
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468; // days since 1970-01-01
}

function deltaTSeconds(jde) {
  const u = (jde - 2451545.0) / 365.25;
  if (u < 5 || u > 50) return 69;
  return 62.92 + 0.32217 * u + 0.005589 * u * u;
}

function sunLongitude(jde) {
  const n = jde - 2451545.0;
  const g = (357.528 + 0.9856003 * n) * Math.PI / 180;
  let lon = (280.460 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) % 360;
  return lon < 0 ? lon + 360 : lon;
}

function wrap180(x) {
  let d = x % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

// 太阳黄经到达 target 的时刻（本地日序号）
function termDay(ctx, year, target) {
  const start = daysFromCivil(year, 1, 1) + 2440587.5; // 0h UT
  let t = start + ((target - sunLongitude(start) + 360) % 360) / 0.9856;
  for (let i = 0; i < 8; i++) {
    const diff = wrap180(target - sunLongitude(t));
    t += diff / 0.9856;
    if (Math.abs(diff) < 1e-7) break;
  }
  return Math.floor(t - deltaTSeconds(t) / 86400 + tzOffsetMs(ctx) / 86400000 + 0.5) - 2440588;
}

function newMoonJde(k) {
  const T = k / 1236.85;
  const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.000000150 * T * T * T + 0.00000000073 * T * T * T * T;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = (2.5534 + 29.10535670 * k - 0.0000014 * T * T - 0.00000011 * T * T * T) * Math.PI / 180;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T * T * T - 0.000000058 * T * T * T * T) * Math.PI / 180;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T * T * T + 0.000000011 * T * T * T * T) * Math.PI / 180;
  const Om = (124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T * T * T - 0.000000116 * T * T * T * T) * Math.PI / 180;
  const corr = -0.40720 * Math.sin(Mp) + 0.17241 * E * Math.sin(M) + 0.01608 * Math.sin(2 * Mp) + 0.01039 * Math.sin(2 * F)
    + 0.00739 * E * Math.sin(Mp - M) - 0.00514 * E * Math.sin(Mp + M) + 0.00208 * E * E * Math.sin(2 * M) - 0.00111 * Math.sin(Mp - 2 * F)
    - 0.00057 * Math.sin(Mp + 2 * F) + 0.00056 * E * Math.sin(2 * Mp + M) - 0.00042 * Math.sin(3 * Mp) + 0.00042 * E * Math.sin(M + 2 * F)
    + 0.00038 * E * Math.sin(M - 2 * F) - 0.00024 * E * Math.sin(2 * Mp - M) - 0.00017 * Math.sin(Om) - 0.00005 * Math.sin(Mp - M - 2 * F)
    + 0.00004 * Math.sin(2 * Mp + 2 * F) - 0.00004 * Math.sin(Mp + M + 2 * F) + 0.00004 * Math.sin(Mp - 2 * M) + 0.00003 * Math.sin(Mp + M - 2 * F)
    + 0.00003 * Math.sin(Om);
  return jde + corr;
}

function newMoonDay(ctx, k) {
  const jde = newMoonJde(k);
  return Math.floor(jde - deltaTSeconds(jde) / 86400 + tzOffsetMs(ctx) / 86400000 + 0.5) - 2440588;
}

// 朔日：不晚于 day 的最近一次新月所在的本地日序号
function newMoonDayAtOrBefore(ctx, day) {
  let k = Math.floor((day + 2440588 - 2451550.09766) / 29.530588861);
  while (newMoonDay(ctx, k) > day) k--;
  while (newMoonDay(ctx, k + 1) <= day) k++;
  return k;
}

// 一个「岁」的月序表：从包含冬至的十一月（子月）起，到下一个十一月（不含）止。
// 13 个月则置闰：其中第一个不含中气（太阳黄经为 30° 整倍数的节气）的月为闰月，沿用上月月序。
function lunarYearTable(ctx, day) {
  let start = -Infinity;
  let wsYear = yearOfDay(day) - 1;
  for (let y = yearOfDay(day) - 1; y <= yearOfDay(day); y++) {
    const s = newMoonDay(ctx, newMoonDayAtOrBefore(ctx, termDay(ctx, y, 270)));
    if (s <= day && s > start) { start = s; wsYear = y; }
  }
  const k0 = newMoonDayAtOrBefore(ctx, termDay(ctx, wsYear, 270));
  const k1 = newMoonDayAtOrBefore(ctx, termDay(ctx, wsYear + 1, 270));
  const hasLeap = k1 - k0 === 13;
  const majors = [];
  for (let y = wsYear; y <= wsYear + 2; y++) {
    for (let j = 0; j < 12; j++) majors.push(termDay(ctx, y, j * 30));
  }
  const months = [];
  let num = 11;
  let leapUsed = false;
  for (let i = 0; i < k1 - k0; i++) {
    const from = newMoonDay(ctx, k0 + i);
    const end = newMoonDay(ctx, k0 + i + 1);
    let leap = false;
    if (i >= 1 && hasLeap && !leapUsed) {
      let hasMajor = false;
      for (let j = 0; j < majors.length; j++) {
        if (majors[j] >= from && majors[j] < end) { hasMajor = true; break; }
      }
      leap = !hasMajor;
    }
    // 闰月沿用上一个月的月序
    months.push({ start: from, end: end, num: leap ? (num + 10) % 12 + 1 : num, leap: leap });
    if (leap) leapUsed = true;
    else num = num % 12 + 1;
  }
  return months;
}

function yearOfDay(day) {
  return new Date(day * 86400000).getUTCFullYear();
}

function lunarText(ctx, day) {
  const months = lunarYearTable(ctx, day);
  for (let i = 0; i < months.length; i++) {
    const m = months[i];
    if (day >= m.start && day < m.end) {
      const name = (m.leap ? '闰' : '') + LUNAR_MONTHS[m.num - 1];
      const d = day - m.start;
      return name + (d < 30 ? LUNAR_DAYS[d] : '三十');
    }
  }
  return '正月初一';
}

function gzText(ctx, day) {
  const y = yearOfDay(day);
  // 最近一个「节」（立春 315°、惊蛰 345°、清明 15° …… 小寒 285°）
  let bestJ = 0;
  let bestDay = -Infinity;
  for (let yy = y - 1; yy <= y; yy++) {
    for (let j = 0; j < 12; j++) {
      const td = termDay(ctx, yy, (285 + 30 * j) % 360);
      if (td <= day && td > bestDay) { bestDay = td; bestJ = j; }
    }
  }
  const lichun = termDay(ctx, y, 315);
  const gy = day < lichun ? y - 1 : y;
  const yearIdx = ((gy - 4) % 60 + 60) % 60;
  const o = (bestJ + 11) % 12; // 寅月=0 … 丑月=11
  const monthStem = (2 * (yearIdx % 10 % 5) + 2 + o) % 10;
  const gzYear = STEMS[yearIdx % 10] + BRANCHES[yearIdx % 12];
  const gzMonth = STEMS[monthStem] + BRANCHES[(o + 2) % 12];
  const dayIdx = ((day + 17) % 60 + 60) % 60; // 1949-10-01 为甲子日
  return gzYear + gzMonth + STEMS[dayIdx % 10] + BRANCHES[dayIdx % 12];
}

// ---------------------------------------------------------------- 界面

function targetOf(ctx, nowMs) {
  const st = ctx.settings || {};
  const p = localDateParts(ctx, nowMs);
  const is12 = String(st.hourFormat || '24') === '12';
  let h = p.h;
  let ampm = '';
  if (is12) {
    ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
  }
  const hh = pad2(h);
  const mm = pad2(p.mi);
  const ss = pad2(p.s);
  const locale = String((ctx.env && ctx.env.locale) || 'zh-CN');
  const zh = locale.toLowerCase().indexOf('zh') === 0;
  const week = zh ? WEEK_ZH[p.dow] : WEEK_EN[p.dow];
  const dateStr = p.y + '-' + pad2(p.mo) + '-' + pad2(p.da);
  return {
    digits: [hh[0], hh[1], mm[0], mm[1], ss[0], ss[1]],
    ampm: ampm,
    clockHm: hh + ':' + mm,
    dateStr: dateStr,
    week: week,
    dow: p.dow,
    zh: zh,
    is12: is12,
    day: p.day,
    s: p.s,
    mi: p.mi,
  };
}

function flipFile(oldDigit, newDigit, variant) {
  // 全部 90 种数字跳变都有专属 GIF（含 5->0、2->0 这类非顺序进位），
  // 不再回退到通用占位图，避免出现黑底假数字。
  return 'flap/t' + oldDigit + newDigit + variant + '.gif';
}

function glyphFile(ch) {
  const hex = ('0000' + ch.charCodeAt(0).toString(16)).slice(-4);
  return 'flap/u' + hex + '.png';
}

function soundDue(mode, tg) {
  if (mode === 'off') return false;
  if (mode === 'sec10') return tg.s % 10 === 0;
  if (mode === 'sec30') return tg.s % 30 === 0;
  if (mode === 'min1') return tg.s === 0;
  if (mode === 'min10') return tg.s === 0 && tg.mi % 10 === 0;
  if (mode === 'min30') return tg.s === 0 && tg.mi % 30 === 0;
  if (mode === 'hour1') return tg.s === 0 && tg.mi === 0;
  return true;
}

function playSound(ctx, kind) {
  if (!ctx || typeof ctx.dispatch !== 'function') return;
  const st = ctx.settings || {};
  if (!readBool(st.flipSound, true)) return;
  if (String(st.soundMode || 'sec1') === 'off') return;
  let vol = parseInt(st.soundVolume, 10);
  if (!Number.isFinite(vol)) vol = 55;
  vol = Math.max(0, Math.min(100, vol));
  if (vol === 0) return;
  ctx.dispatch(kind === 'cascade'
    ? { type: 'audio.play', trackId: 'cascade', src: CASCADE_WAV, volume: String(vol) }
    : { type: 'audio.play', trackId: 'flap', src: FLAP_WAV, volume: String(vol) });
}

function infoText(ctx, tg) {
  const s = ctx.state || (ctx.state = {});
  const page = s.page === 'lunar' ? 'lunar' : 'solar';
  let text;
  if (page === 'lunar') {
    const key = String(tg.day);
    if (s.gzKey !== key) {
      s.gzKey = key;
      s.gzText = gzText(ctx, tg.day);
      s.lunarText = lunarText(ctx, tg.day);
    }
    const md = s.lunarText || '';
    // 干支 6 字（年月日各 2 字）+ 空格 + 农历；闰月等 6 字时仍不超过 14 格
    text = s.gzText + ' ' + md;
  } else {
    const week3 = tg.zh ? WEEK_ZH3 : WEEK_EN3;
    const week1 = tg.zh ? WEEK_ZH1 : WEEK_EN1;
    text = tg.dateStr + ' ' + (tg.is12 ? tg.ampm + week1[tg.dow] : week3[tg.dow]);
  }
  while (text.length < SMALLS) text += ' ';
  return text.slice(0, SMALLS);
}

// 日期行 14 块小牌：底层是字符牌面（新页面），翻动时上面盖一层 roll GIF
function drawDate(ctx, tg, rolling, rollVar) {
  const c = ctx.computed;
  const text = infoText(ctx, tg);
  const v = rollVar === 'b' ? 'b' : 'a';
  for (let k = 0; k < SMALLS; k++) {
    const n = k + 1;
    c['dt' + n] = glyphFile(text[k]);
    c['rl' + n] = 'flap/roll' + pad2(k) + v + '.gif';
  }
  c.rolling = rolling ? '1' : '0';
}

function px(v) {
  const r = Math.round(v * 100) / 100;
  return (r <= 0 ? 0 : r) + 'px';
}

function joinTracks(list) {
  let out = '';
  for (let i = 0; i < list.length; i++) {
    if (i > 0) out += ',';
    out += px(list[i]);
  }
  return out;
}

function windowSizeOf(ctx) {
  const e = ctx.env || {};
  let w = Number(e.windowWidth);
  let h = Number(e.windowHeight);
  if (!Number.isFinite(w) || w <= 0) w = 464;
  if (!Number.isFinite(h) || h <= 0) h = 191;
  return { w: w, bodyH: Math.max(40, h - CHROME) };
}

// 缩放系数：内容区铺满整个窗口，s = min(宽适配, 高适配)
function scaleOf(ctx, sz) {
  const size = sz || windowSizeOf(ctx);
  const availW = Math.max(80, size.w - MX * 2);
  const availH = Math.max(60, size.bodyH - MY * 2);
  const s = Math.min(availW / CONTENT_W, availH / CONTENT_H);
  return Math.max(0.4, Math.min(3, s));
}

function drawLayout(ctx, showSeconds, sz) {
  const c = ctx.computed;
  const s = scaleOf(ctx, sz);
  // 底板轨道 = 整个窗口内容区，所以底色与控件边缘完全贴合
  c.boardCols = px(sz.w);
  c.boardRows = px(sz.bodyH);

  // 不显示秒时只声明 7 条轨道（时 十 分 冒号）；t5/t6/c2 的 column 越界，由引擎自动折叠
  const cc = showSeconds
    ? [TILE_W, GAP_X, TILE_W, COLON_W, TILE_W, GAP_X, TILE_W, COLON_W, TILE_W, GAP_X, TILE_W]
    : [TILE_W, GAP_X, TILE_W, COLON_W, TILE_W, GAP_X, TILE_W];
  for (let i = 0; i < cc.length; i++) cc[i] = cc[i] * s;
  c.clockCols = joinTracks(cc);
  c.clockRows = px(TILE_H * s) + ',' + px(ROW_GAP * s);

  // 14 条轨道（Grid 上限 24 轨，牌与牌的 2px 间隔用 Grid spacing，不随缩放变化）
  const ic = [];
  for (let k = 0; k < SMALLS; k++) ic.push(DTILE_W * s);
  c.infoCols = joinTracks(ic);
  c.infoRows = px(DTILE_H * s);
}

// 影响画面的全部输入的指纹；100ms tick 下绝大多数 tick 与上次相同，可直接返回
function renderSig(ctx, tg, showSeconds, s, sz) {
  const st = ctx.settings || {};
  return tg.digits.join('') + '|' + tg.dateStr + '|' + tg.week + '|' + tg.ampm +
    '|' + (tg.is12 ? '1' : '0') + (tg.zh ? '1' : '0') +
    '|' + (s.page === 'lunar' ? 'l' : 's') +
    '|' + (showSeconds ? '1' : '0') + (readBool(st.showDateBar, true) ? '1' : '0') +
    '|' + sz.w + 'x' + sz.bodyH;
}

function apply(ctx, nowMs) {
  const st = ctx.settings || {};
  const s = ctx.state || (ctx.state = {});
  const tg = targetOf(ctx, nowMs);
  const showSeconds = readBool(st.showSeconds, true);
  const sz = windowSizeOf(ctx);

  // 翻牌窗口到期：清掉 rolling，让日期牌盖层收起（只露出一层新字符牌）
  const rolling = typeof s.rollUntil === 'number' && s.rollUntil > nowMs;
  if (!rolling && s.rollUntil) {
    s.rollUntil = 0;
    s.sig = '';
  }
  const sig = renderSig(ctx, tg, showSeconds, s, sz);
  if (!rolling && s.sig === sig) return;
  s.sig = sig;

  const c = ctx.computed;

  const dispStr = typeof s.disp === 'string' && s.disp.length === SLOTS ? s.disp : tg.digits.join('');
  const disp = dispStr.split('');
  const vars = typeof s.vars === 'string' && s.vars.length === SLOTS ? s.vars.split('') : ['a', 'a', 'a', 'a', 'a', 'a'];
  const srcs = typeof s.srcs === 'string' && s.srcs.length > 0 ? s.srcs.split(',') : ['', '', '', '', '', ''];

  let stateDirty = false;
  const visibleSlots = showSeconds ? SLOTS : 4;
  let flipped = 0;
  for (let i = 0; i < SLOTS; i++) {
    const tgt = tg.digits[i];
    if (tgt !== disp[i]) {
      const old = disp[i];
      vars[i] = vars[i] === 'a' ? 'b' : 'a';
      srcs[i] = flipFile(old, tgt, vars[i]);
      disp[i] = tgt;
      stateDirty = true;
      if (i < visibleSlots) flipped++;
    } else if (srcs[i] !== '') {
      // 翻牌 GIF 末帧已经是新数字的完整牌面，下一次 tick 换回静止牌面 PNG
      srcs[i] = '';
      stateDirty = true;
    }
  }
  if (typeof s.disp !== 'string') stateDirty = true;
  if (stateDirty) {
    s.disp = disp.join('');
    s.vars = vars.join('');
    s.srcs = srcs.join(',');
  }

  // 翻牌音效：只在「发声时机」到点的 tick 响；页面切换的连翻声在 onTogglePage 里发
  if (flipped > 0 && soundDue(String(st.soundMode || 'sec1'), tg)) {
    playSound(ctx, flipped >= 2 ? 'cascade' : 'flap');
  }

  c.clockHm = tg.clockHm;
  c.ampm = tg.ampm;
  c.dateLabel = tg.dateStr;
  c.weekLabel = tg.week;

  for (let i = 0; i < SLOTS; i++) {
    const n = i + 1;
    c['f' + n] = srcs[i] !== '' ? srcs[i] : 'flap/tile' + disp[i] + '.png';
  }

  drawLayout(ctx, showSeconds, sz);
  drawDate(ctx, tg, rolling, s.rollVar === 'b' ? 'b' : 'a');
}

export function onTogglePage(ctx) {
  const s = ctx.state || (ctx.state = {});
  const nowMs = nowMsOf(ctx);
  // 翻牌进行中忽略连点，避免中途切页把动画打断
  if (typeof s.rollUntil === 'number' && s.rollUntil > nowMs) return;
  s.page = s.page === 'lunar' ? 'solar' : 'lunar';
  s.rollVar = s.rollVar === 'a' ? 'b' : 'a';
  s.rollUntil = nowMs + ROLL_MS;
  s.sig = '';                       // 下一次 tick 必须完整重绘一次，收起翻牌遮罩
  const tg = targetOf(ctx, nowMs);
  const c = ctx.computed;
  // 底层字符立刻换成新页面，翻牌 GIF 盖在上面；翻完后的 tick 收起遮罩即露出新日期
  drawDate(ctx, tg, true, s.rollVar);
  c.clockHm = tg.clockHm;
  c.dateLabel = tg.dateStr;
  c.weekLabel = tg.week;
  playSound(ctx, 'cascade');
}

export function onInit(ctx) {
  // 初始化必须无条件写满全部 computed 键，不能走 tick 的空转早退
  const s = ctx.state || (ctx.state = {});
  s.sig = '';
  apply(ctx, nowMsOf(ctx));
}

export function onTick(ctx) {
  apply(ctx, nowMsOf(ctx));
}
