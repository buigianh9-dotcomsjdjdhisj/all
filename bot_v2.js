// bot_v2.js - Chỉ giữ 5 game: SUNWIN, BETVIP MD5, HITCLUB MD5, B52 MD5, LC79 MD5
'use strict';

/**
 * Telegram Bot TOOL - Node.js 18+
 * Cài thư viện: npm i node-telegram-bot-api
 * Chạy: node bot.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const TelegramBotModule = require('node-telegram-bot-api');
const TelegramBot = TelegramBotModule.TelegramBot || TelegramBotModule.default || TelegramBotModule;

if (typeof TelegramBot !== 'function') {
  console.error('❌ Không tải được class TelegramBot từ node-telegram-bot-api.');
  console.error('Hãy chạy: npm uninstall node-telegram-bot-api && npm install node-telegram-bot-api@latest');
  process.exit(1);
}

// =========================
// CẤU HÌNH
// =========================
const BOT_TOKEN = '8378476992:AAFbBrL_lPgLzJ2MjeeSGYpoMjvPx_FF95E';
const ADMIN_ID = 7383152421;

const AUTO_INTERVAL_MS = 5000;
const REQUEST_TIMEOUT_MS = 10000;
const BANK_CHECK_INTERVAL_MS = 10000;

// Thông tin ngân hàng
const BANK_TOKEN = '01c63b8de6bbc39670db076b6dfc2cae';
const BANK_API_BASE = 'https://thueapibank.vn/historyapimbbankv2';
const BANK_STK = '0345915209';
const BANK_NAME = 'LE QUANG HUNG';
const BANK_BIN = 'MB';

if (!BOT_TOKEN || BOT_TOKEN === 'DAN_TOKEN_BOT_TELEGRAM_VAO_DAY') {
  console.error('❌ Hãy mở bot.js và thay BOT_TOKEN trước khi chạy.');
  process.exit(1);
}

const bot = new TelegramBot(BOT_TOKEN, {
  polling: {
    autoStart: true,
    params: { timeout: 30 },
  },
});

// =========================
// KEY / VIP
// =========================
const DB_FILE = path.join(__dirname, 'tool247_data.json');

const KEY_PLANS = {
  '1d':  { label: '1 ngày',  days: 1,  price: 30000 },
  '3d':  { label: '3 ngày',  days: 3,  price: 50000 },
  '7d':  { label: '7 ngày',  days: 7,  price: 70000 },
  '30d': { label: '1 tháng', days: 30, price: 110000 },
};

const QR_URL = 'https://img.vietqr.io/image/MB-0345915209-compact.png';
const waitingForKey = new Set();

function defaultDb() {
  return { 
    keys: {}, 
    users: {}, 
    pendingPurchases: {},
    processedTransactions: []
  };
}

function loadDb() {
  try {
    if (!fs.existsSync(DB_FILE)) return defaultDb();
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return {
      keys: parsed && typeof parsed.keys === 'object' && parsed.keys ? parsed.keys : {},
      users: parsed && typeof parsed.users === 'object' && parsed.users ? parsed.users : {},
      pendingPurchases: parsed && typeof parsed.pendingPurchases === 'object' && parsed.pendingPurchases ? parsed.pendingPurchases : {},
      processedTransactions: parsed && Array.isArray(parsed.processedTransactions) ? parsed.processedTransactions : [],
    };
  } catch (error) {
    console.error('⚠️ Không đọc được tool247_data.json:', error?.message || error);
    return defaultDb();
  }
}

let db = loadDb();

function saveDb() {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function isAdmin(userId) {
  return Number(userId) === Number(ADMIN_ID);
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString('vi-VN') + 'đ';
}

function formatVnTime(timestamp) {
  if (!timestamp) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp));
}

function normalizePlan(raw) {
  const value = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  const aliases = {
    '1': '1d', '1d': '1d', '1day': '1d', '1ngay': '1d', '1ngày': '1d',
    '3': '3d', '3d': '3d', '3day': '3d', '3ngay': '3d', '3ngày': '3d',
    '7': '7d', '7d': '7d', '7day': '7d', '7ngay': '7d', '7ngày': '7d',
    '30': '30d', '30d': '30d', '30day': '30d', '30ngay': '30d', '30ngày': '30d',
    '1thang': '30d', '1tháng': '30d', '1m': '30d',
  };
  return aliases[value] || null;
}

function generateKey() {
  while (true) {
    const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
    const key = `VIP-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
    if (!db.keys[key]) return key;
  }
}

function createKey(planKey, adminId) {
  const plan = KEY_PLANS[planKey];
  if (!plan) return null;
  const key = generateKey();
  db.keys[key] = {
    plan: planKey,
    label: plan.label,
    days: plan.days,
    price: plan.price,
    createdAt: Date.now(),
    createdBy: Number(adminId),
    usedBy: null,
    usedAt: null,
    expiresAt: null,
  };
  saveDb();
  return { key, ...db.keys[key] };
}

function getUserVip(chatId) {
  const user = db.users[String(chatId)];
  if (!user || !user.expiresAt) return null;
  if (Date.now() >= Number(user.expiresAt)) {
    delete db.users[String(chatId)];
    try { saveDb(); } catch (_) {}
    return null;
  }
  return user;
}

function hasVip(chatId, userId) {
  return isAdmin(userId) || Boolean(getUserVip(chatId));
}

function activateKey(chatId, userId, rawKey) {
  const key = String(rawKey || '').trim().toUpperCase();
  const item = db.keys[key];
  if (!item) return { ok: false, message: '❌ Key không tồn tại.' };

  if (item.usedBy !== null && item.usedBy !== undefined) {
    if (String(item.usedBy) === String(chatId)) {
      const vip = getUserVip(chatId);
      if (vip) {
        return { ok: true, already: true, key, expiresAt: vip.expiresAt, label: item.label };
      }
    }
    return { ok: false, message: '❌ Key này đã được sử dụng.' };
  }

  const now = Date.now();
  const expiresAt = now + Number(item.days) * 24 * 60 * 60 * 1000;
  item.usedBy = String(chatId);
  item.usedAt = now;
  item.expiresAt = expiresAt;
  db.users[String(chatId)] = {
    telegramUserId: Number(userId),
    key,
    plan: item.plan,
    label: item.label,
    activatedAt: now,
    expiresAt,
  };
  saveDb();
  return { ok: true, already: false, key, expiresAt, label: item.label };
}

function priceText() {
  return [
    '💎 <b>BẢNG GIÁ KEY</b>',
    '━━━━━━━━━━━━━━━━━━',
    `• 1 ngày: <b>${formatMoney(KEY_PLANS['1d'].price)}</b>`,
    `• 3 ngày: <b>${formatMoney(KEY_PLANS['3d'].price)}</b>`,
    `• 7 ngày: <b>${formatMoney(KEY_PLANS['7d'].price)}</b>`,
    `• 1 tháng: <b>${formatMoney(KEY_PLANS['30d'].price)}</b>`,
  ].join('\n');
}

function makePurchaseId(chatId) {
  return `KEY_${chatId}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
}

function makeTransferContent() {
  return `KEY${Math.floor(10000 + Math.random() * 90000)}`;
}

function purchaseKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: `📦 1 Ngày - ${formatMoney(KEY_PLANS['1d'].price)}`, callback_data: 'buykey:1d' },
        { text: `📦 3 Ngày - ${formatMoney(KEY_PLANS['3d'].price)}`, callback_data: 'buykey:3d' },
      ],
      [
        { text: `📦 7 Ngày - ${formatMoney(KEY_PLANS['7d'].price)}`, callback_data: 'buykey:7d' },
        { text: `📦 1 Tháng - ${formatMoney(KEY_PLANS['30d'].price)}`, callback_data: 'buykey:30d' },
      ],
      [{ text: '❌ Hủy', callback_data: 'buykey:cancel' }],
    ],
  };
}

// =========================
// THUẬT TOÁN DỰ ĐOÁN CHO TỪNG GAME
// =========================

// Lưu lịch sử kết quả cho từng game
const gameHistory = new Map();

// Thuật toán cho từng game
const GAME_ALGORITHMS = {
  // ===== SUNWIN TÀI XỈU =====
  sunwin_tx: {
    name: 'Thuật toán dựa trên lịch sử gần nhất',
    predict: (history, data) => {
      if (history.length < 3) {
        const result = normalizeSide(firstDefined(data, ['Ket_qua', 'ket_qua', 'actual'], 'XỈU'));
        return { prediction: result === 'TÀI' ? 'XỈU' : 'TÀI', confidence: 65 };
      }

      const recent = history.slice(-3);
      const taiCount = recent.filter(r => r === 'TÀI').length;
      return taiCount >= 2
        ? { prediction: 'XỈU', confidence: 75 }
        : { prediction: 'TÀI', confidence: 75 };
    }
  },

  // ===== BETVIP MD5 =====
  betvip_md5: {
    name: 'Thuật toán xen kẽ',
    predict: (history) => {
      if (history.length === 0) return { prediction: 'TÀI', confidence: 60 };
      const lastResult = history[history.length - 1];
      return {
        prediction: lastResult === 'TÀI' ? 'XỈU' : 'TÀI',
        confidence: 70
      };
    }
  },

  // ===== HITCLUB MD5 =====
  hitclub_md5: {
    name: 'Thuật toán chu kỳ 4 phiên',
    predict: (history) => {
      if (history.length < 4) return { prediction: 'XỈU', confidence: 60 };
      const recent = history.slice(-4);
      const taiCount = recent.filter(r => r === 'TÀI').length;
      if (taiCount >= 3) return { prediction: 'XỈU', confidence: 80 };
      if (taiCount <= 1) return { prediction: 'TÀI', confidence: 80 };
      return { prediction: 'XỈU', confidence: 60 };
    }
  },

  // ===== B52 MD5 =====
  b52_md5: {
    name: 'Thuật toán đa số',
    predict: (history) => {
      if (history.length < 5) return { prediction: 'XỈU', confidence: 60 };
      const recent = history.slice(-5);
      const taiCount = recent.filter(r => r === 'TÀI').length;
      const xiuCount = recent.length - taiCount;
      return {
        prediction: taiCount > xiuCount ? 'TÀI' : 'XỈU',
        confidence: Math.round(50 + Math.abs(taiCount - xiuCount) * 10)
      };
    }
  },

  // ===== LC79 TÀI XỈU MD5 =====
  lc79_md5: {
    name: 'Thuật toán MD5 hash',
    predict: (history, data) => {
      const str = JSON.stringify(data) + Date.now();
      const hash = crypto.createHash('md5').update(str).digest('hex');
      const value = parseInt(hash.slice(0, 8), 16);
      return {
        prediction: value % 2 === 0 ? 'TÀI' : 'XỈU',
        confidence: 70
      };
    }
  }
};

// Lấy thuật toán cho game, nếu không có thì dùng mặc định
function getGameAlgorithm(gameKey) {
  return GAME_ALGORITHMS[gameKey] || {
    name: 'Mặc định',
    predict: (history) => {
      if (history.length === 0) return { prediction: 'XỈU', confidence: 50 };
      const last = history[history.length - 1];
      return {
        prediction: last === 'TÀI' ? 'XỈU' : 'TÀI',
        confidence: 60
      };
    }
  };
}

// =========================
// HÀM TẠO QR CODE TỪ API BANK
// =========================
async function generateBankQR(amount, content) {
  try {
    const url = `${BANK_API_BASE}/${BANK_TOKEN}/qr?amount=${amount}&content=${encodeURIComponent(content)}&bank=${BANK_BIN}&stk=${BANK_STK}&name=${encodeURIComponent(BANK_NAME)}`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'accept': 'application/json',
        'user-agent': 'TOOL-TelegramBot/1.0',
      },
    });

    if (!response.ok) {
      console.warn('⚠️ Bank QR API error, fallback to static QR');
      return QR_URL;
    }

    const data = await response.json();
    if (data.status === 'success' && data.data?.qr) {
      return data.data.qr;
    } else {
      return QR_URL;
    }
  } catch (error) {
    console.error('❌ Lỗi tạo QR từ bank:', error?.message || error);
    return QR_URL;
  }
}

const qrCache = new Map();

async function getQRCode(amount, content) {
  const cacheKey = `${amount}_${content}`;
  if (qrCache.has(cacheKey)) {
    return qrCache.get(cacheKey);
  }

  const qrUrl = await generateBankQR(amount, content);
  qrCache.set(cacheKey, qrUrl);
  
  setTimeout(() => {
    qrCache.delete(cacheKey);
  }, 10 * 60 * 1000);

  return qrUrl;
}

function lockedKeyboard() {
  return {
    keyboard: [
      ['🔑 Nhập Key', '💎 Bảng giá'],
      ['🛒 Mua Key'],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

async function sendLockedMenu(chatId) {
  await bot.sendMessage(chatId, [
    '🔐 <b>TOOL - KÍCH HOẠT VIP</b>',
    '━━━━━━━━━━━━━━━━━━',
    'Bạn cần nhập key còn hạn để sử dụng bot.',
    '',
    'Nhấn <b>🔑 Nhập Key</b> rồi gửi key.',
    'Hoặc dùng: <code>/key VIP-XXXX-XXXX-XXXX</code>',
  ].join('\n'), {
    parse_mode: 'HTML',
    reply_markup: lockedKeyboard(),
  });
}

async function requireVipMessage(msg) {
  const chatId = msg.chat?.id;
  const userId = msg.from?.id;
  if (hasVip(chatId, userId)) return true;
  await sendLockedMenu(chatId);
  return false;
}

// =========================
// DANH SÁCH API
// =========================
const GAMES = {
  sunwin_tx: {
    title: 'SUNWIN TÀI XỈU',
    icon: '☀️',
    url: 'https://sun3-q9w7.onrender.com/predict',
  },
  betvip_md5: {
    title: 'BETVIP MD5',
    icon: '💎',
    url: 'https://bet-1jhf.onrender.com/betvip/md5',
  },
  hitclub_md5: {
    title: 'HITCLUB MD5',
    icon: '🔥',
    url: 'https://hit4.onrender.com/hitclub/md5',
  },
  b52_md5: {
    title: 'B52 MD5',
    icon: '🛩️',
    url: 'https://b52vip.onrender.com/b52/md5',
  },
  lc79_md5: {
    title: 'LC79 TÀI XỈU MD5',
    icon: '🏺',
    url: 'https://lc79-dum7.onrender.com/lc79/taixiumd5',
  },
};

const autoJobs = new Map();

// =========================
// TIỆN ÍCH
// =========================
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function firstDefined(obj, keys, fallback = null) {
  for (const key of keys) {
    if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
      return obj[key];
    }
  }
  return fallback;
}

function normalizeSide(value) {
  if (value === null || value === undefined) return '—';
  const s = String(value).trim();
  const lower = s.toLowerCase();

  if (['t', 'tai', 'tài'].includes(lower)) return 'TÀI';
  if (['x', 'xiu', 'xỉu'].includes(lower)) return 'XỈU';
  return s.toUpperCase();
}

function numberText(value, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
}

function getRoundId(data) {
  return firstDefined(data, [
    'phien_tiep',
    'phien_du_doan',
    'phien_hien_tai',
    'Phien',
    'phien',
  ], 'unknown');
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'accept': 'application/json,text/plain,*/*',
        'user-agent': 'TOOL-TelegramBot/1.0',
      },
      signal: controller.signal,
      cache: 'no-store',
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${raw.slice(0, 150)}`);
    }

    try {
      return JSON.parse(raw);
    } catch {
      const cleaned = raw.replace(/^\uFEFF/, '').trim();
      return JSON.parse(cleaned);
    }
  } finally {
    clearTimeout(timer);
  }
}

function formatPrediction(game, data, gameKey) {
  const currentRound = firstDefined(data, ['Phien', 'phien'], '—');
  const nextRound = firstDefined(data, ['phien_tiep', 'phien_du_doan', 'phien_hien_tai'], '—');
  const actual = normalizeSide(firstDefined(data, ['Ket_qua', 'ket_qua', 'actual'], '—'));
  
  // Cập nhật lịch sử
  if (actual !== '—') {
    if (!gameHistory.has(gameKey)) {
      gameHistory.set(gameKey, []);
    }
    const history = gameHistory.get(gameKey);
    history.push(actual);
    if (history.length > 50) history.shift();
  }

  // Lấy thuật toán cho game
  const algo = getGameAlgorithm(gameKey);
  const history = gameHistory.get(gameKey) || [];
  const prediction = algo.predict(history, data);

  const x1 = firstDefined(data, ['Xuc_xac_1', 'xuc_xac_1'], null);
  const x2 = firstDefined(data, ['Xuc_xac_2', 'xuc_xac_2'], null);
  const x3 = firstDefined(data, ['Xuc_xac_3', 'xuc_xac_3'], null);
  const total = firstDefined(data, ['Tong', 'tong'], '—');

  const lines = [];
  lines.push(`${game.icon} <b>${escapeHtml(game.title)}</b>`);
  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push(`🆔 Phiên kết quả: <b>${escapeHtml(numberText(currentRound))}</b>`);

  if (x1 !== null || x2 !== null || x3 !== null) {
    lines.push(`🎲 Xúc xắc: <b>${escapeHtml(numberText(x1))} - ${escapeHtml(numberText(x2))} - ${escapeHtml(numberText(x3))}</b>`);
  }

  if (total !== '—') {
    lines.push(`➕ Tổng: <b>${escapeHtml(numberText(total))}</b>`);
  }

  lines.push(`📌 Kết quả: <b>${escapeHtml(actual)}</b>`);
  lines.push('');
  lines.push(`🧠 <b>DỰ ĐOÁN</b>`);
  lines.push(`🔮 Thuật toán: <b>${escapeHtml(algo.name)}</b>`);
  lines.push(`🎯 Dự đoán: <b>${escapeHtml(prediction.prediction)}</b>`);
  lines.push(`📊 Độ tin cậy: <b>${Math.min(prediction.confidence, 100)}%</b>`);

  return lines.join('\n');
}

const selectedGames = new Map();
const viewStates = new Map();

const SINGLE_GAME_BUTTONS = {
  '☀️ Sunwin': 'sunwin_tx',
  '💎 BetVip MD5': 'betvip_md5',
  '🔥 HitClub MD5': 'hitclub_md5',
  '🛩️ B52 MD5': 'b52_md5',
  '🏺 LC79 MD5': 'lc79_md5',
};

function mainMenuKeyboard() {
  return {
    keyboard: [
      ['☀️ Sunwin', '💎 BetVip MD5'],
      ['🔥 HitClub MD5', '🛩️ B52 MD5'],
      ['🏺 LC79 MD5'],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function gameControlKeyboard(gameKey) {
  const rows = [
    ['🔄 Cập nhật', '▶️ Auto'],
    ['⏹ Dừng Auto', '⬅️ Quay lại'],
  ];

  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}

async function sendMenu(chatId, userId = chatId) {
  if (!hasVip(chatId, userId)) {
    await sendLockedMenu(chatId);
    return;
  }

  viewStates.set(chatId, { type: 'main' });
  const vip = isAdmin(userId) ? null : getUserVip(chatId);
  const text = [
    '🤖 <b>BOT v5 </b>',
    '━━━━━━━━━━━━━━━━━━',
    'Chọn game ở bàn phím bên dưới ô nhập tin nhắn.',
    '',
    isAdmin(userId) ? '👑 <b>ADMIN</b>' : `🔑 VIP đến: <b>${escapeHtml(formatVnTime(vip?.expiresAt))}</b>`,
  ].join('\n');

  await bot.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    reply_markup: mainMenuKeyboard(),
    disable_web_page_preview: true,
  });
}

async function sendGame(chatId, gameKey, userId = chatId) {
  if (!hasVip(chatId, userId)) {
    await sendLockedMenu(chatId);
    return null;
  }

  const game = GAMES[gameKey];
  if (!game) {
    await bot.sendMessage(chatId, '❌ Game không tồn tại.');
    return null;
  }

  try {
    selectedGames.set(chatId, gameKey);
    viewStates.set(chatId, { type: 'game', gameKey });
    const data = await fetchJson(game.url);
    const text = formatPrediction(game, data, gameKey);
    await bot.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      reply_markup: gameControlKeyboard(gameKey),
      disable_web_page_preview: true,
    });

    return data;
  } catch (error) {
    const message = error?.name === 'AbortError'
      ? 'API phản hồi quá lâu (timeout).'
      : String(error?.message || error);

    await bot.sendMessage(
      chatId,
      `⚠️ <b>Không lấy được API ${escapeHtml(game.title)}</b>\n<code>${escapeHtml(message)}</code>`,
      { parse_mode: 'HTML' }
    );
    return null;
  }
}

function stopAuto(chatId) {
  const job = autoJobs.get(chatId);
  if (!job) return false;
  clearInterval(job.timer);
  autoJobs.delete(chatId);
  return true;
}

async function startAuto(chatId, gameKey, userId = chatId) {
  if (!hasVip(chatId, userId)) {
    await sendLockedMenu(chatId);
    return;
  }

  const game = GAMES[gameKey];
  if (!game) return;

  selectedGames.set(chatId, gameKey);
  viewStates.set(chatId, { type: 'game', gameKey });
  stopAuto(chatId);

  let lastRound = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;

    try {
      if (!hasVip(chatId, userId)) {
        stopAuto(chatId);
        await bot.sendMessage(chatId, '🔒 Key đã hết hạn. Auto đã được dừng.', { reply_markup: lockedKeyboard() });
        return;
      }

      const data = await fetchJson(game.url);
      const round = String(getRoundId(data));

      if (lastRound === null) {
        lastRound = round;
        await bot.sendMessage(
          chatId,
          `▶️ <b>Đã bật Auto ${escapeHtml(game.title)}</b>\nKiểm tra mỗi ${AUTO_INTERVAL_MS / 1000} giây, chỉ gửi khi có phiên mới.`,
          { parse_mode: 'HTML' }
        );
        const text = formatPrediction(game, data, gameKey);
        await bot.sendMessage(chatId, text, {
          parse_mode: 'HTML',
          reply_markup: gameControlKeyboard(gameKey),
        });
        return;
      }

      if (round !== lastRound) {
        lastRound = round;
        const text = formatPrediction(game, data, gameKey);
        await bot.sendMessage(chatId, text, {
          parse_mode: 'HTML',
          reply_markup: gameControlKeyboard(gameKey),
        });
      }
    } catch (error) {
      console.error(`[AUTO ${gameKey}]`, error?.message || error);
    } finally {
      running = false;
    }
  };

  await tick();
  const timer = setInterval(tick, AUTO_INTERVAL_MS);
  autoJobs.set(chatId, { timer, gameKey, lastRound });
}

// =========================
// HÀM KIỂM TRA NGÂN HÀNG TỰ ĐỘNG
// =========================
async function checkBankTransactions() {
  try {
    const url = `${BANK_API_BASE}/${BANK_TOKEN}`;
    const data = await fetchJson(url);
    
    if (data.status !== 'success' || !Array.isArray(data.transactions)) {
      return;
    }

    const newTransactions = data.transactions.filter(tx => {
      if (tx.type !== 'IN') return false;
      const txId = String(tx.transactionID);
      if (db.processedTransactions.includes(txId)) return false;
      return true;
    });

    for (const tx of newTransactions) {
      const txId = String(tx.transactionID);
      const amount = Number(tx.amount);
      const description = String(tx.description || '').toUpperCase();

      let matchedPurchase = null;
      let matchedPurchaseId = null;

      for (const [pId, purchase] of Object.entries(db.pendingPurchases)) {
        if (purchase.status !== 'pending') continue;
        const content = String(purchase.content || '').toUpperCase();
        if (description.includes(content) || content.includes(description)) {
          if (Number(purchase.price) === amount) {
            matchedPurchase = purchase;
            matchedPurchaseId = pId;
            break;
          }
        }
      }

      if (matchedPurchase && matchedPurchaseId) {
        db.processedTransactions.push(txId);
        
        const created = createKey(matchedPurchase.plan, ADMIN_ID);
        matchedPurchase.status = 'approved';
        matchedPurchase.approvedAt = Date.now();
        matchedPurchase.generatedKey = created.key;
        matchedPurchase.autoApproved = true;
        matchedPurchase.transactionId = txId;
        saveDb();

        try {
          await bot.sendMessage(Number(matchedPurchase.userId), [
            '🎉 <b>MUA KEY THÀNH CÔNG! (Tự động)</b>',
            '━━━━━━━━━━━━━━━━━━',
            `📦 Gói: <b>${escapeHtml(created.label)}</b>`,
            `🔑 Key: <code>${escapeHtml(created.key)}</code>`,
            `💳 Số tiền: <b>${formatMoney(amount)}</b>`,
            `🧾 Mã GD: <code>${txId}</code>`,
            `🏦 Ngân hàng: <b>${BANK_BIN}</b>`,
            '',
            'Nhấn <b>🔑 Nhập Key</b> và gửi key trên để kích hoạt.',
          ].join('\n'), { parse_mode: 'HTML', reply_markup: lockedKeyboard() });
        } catch (error) {
          console.error('❌ Không gửi được key tự động:', error?.message || error);
        }

        try {
          await bot.sendMessage(ADMIN_ID, [
            '✅ <b>TỰ ĐỘNG DUYỆT KEY</b>',
            '━━━━━━━━━━━━━━━━━━',
            `👤 ${escapeHtml(matchedPurchase.fullName || 'Người dùng')} (ID: <code>${escapeHtml(matchedPurchase.userId)}</code>)`,
            `📦 Gói: <b>${escapeHtml(created.label)}</b>`,
            `🔑 Key: <code>${escapeHtml(created.key)}</code>`,
            `💳 Số tiền: <b>${formatMoney(amount)}</b>`,
            `🧾 Mã GD: <code>${txId}</code>`,
            `📝 Nội dung CK: <code>${escapeHtml(description)}</code>`,
            `🏦 Ngân hàng: <b>${BANK_BIN}</b>`,
            `💳 STK: <b>${BANK_STK}</b>`,
          ].join('\n'), { parse_mode: 'HTML' });
        } catch (error) {
          console.error('❌ Không gửi được thông báo admin:', error?.message || error);
        }

        delete db.pendingPurchases[matchedPurchaseId];
        saveDb();
      } else {
        db.processedTransactions.push(txId);
        saveDb();
      }
    }

    if (db.processedTransactions.length > 10000) {
      db.processedTransactions = db.processedTransactions.slice(-5000);
      saveDb();
    }

  } catch (error) {
    console.error('❌ Lỗi kiểm tra ngân hàng:', error?.message || error);
  }
}

let bankCheckInterval = setInterval(checkBankTransactions, BANK_CHECK_INTERVAL_MS);

// =========================
// COMMANDS
// =========================
bot.onText(/^\/start(?:\s|$)/i, async (msg) => {
  await sendMenu(msg.chat.id, msg.from?.id);
});

bot.onText(/^\/menu(?:\s|$)/i, async (msg) => {
  await sendMenu(msg.chat.id, msg.from?.id);
});

bot.onText(/^\/id(?:\s|$)/i, async (msg) => {
  await bot.sendMessage(msg.chat.id, `🆔 Telegram ID của bạn: <code>${escapeHtml(msg.from?.id)}</code>`, { parse_mode: 'HTML' });
});

bot.onText(/^\/muakey(?:\s|$)/i, async (msg) => {
  await sendBuyKeyMenu(msg.chat.id, msg.from || {});
});

bot.onText(/^\/checkbank(?:\s|$)/i, async (msg) => {
  if (!isAdmin(msg.from?.id)) return;
  await bot.sendMessage(msg.chat.id, '🔄 Đang kiểm tra giao dịch ngân hàng...');
  await checkBankTransactions();
  await bot.sendMessage(msg.chat.id, '✅ Đã kiểm tra xong!');
});

bot.onText(/^\/key(?:\s+(.+))?$/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const rawKey = String(match?.[1] || '').trim();
  if (!rawKey) {
    waitingForKey.add(chatId);
    await bot.sendMessage(chatId, '🔑 Gửi key của bạn vào tin nhắn tiếp theo.', { reply_markup: lockedKeyboard() });
    return;
  }

  const result = activateKey(chatId, msg.from?.id, rawKey);
  if (!result.ok) {
    await bot.sendMessage(chatId, result.message, { reply_markup: lockedKeyboard() });
    return;
  }

  waitingForKey.delete(chatId);
  await bot.sendMessage(chatId, [
    result.already ? 'ℹ️ <b>Key này đã kích hoạt trên tài khoản của bạn.</b>' : '✅ <b>Kích hoạt key thành công!</b>',
    `🔑 Gói: <b>${escapeHtml(result.label)}</b>`,
    `⏳ Hết hạn: <b>${escapeHtml(formatVnTime(result.expiresAt))}</b>`,
  ].join('\n'), { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() });
  await sendMenu(chatId, msg.from?.id);
});

bot.onText(/^\/taokey(?:\s+(.+))?$/i, async (msg, match) => {
  if (!isAdmin(msg.from?.id)) {
    await bot.sendMessage(msg.chat.id, '⛔ Bạn không có quyền dùng lệnh này.');
    return;
  }

  const planKey = normalizePlan(match?.[1]);
  if (!planKey) {
    await bot.sendMessage(msg.chat.id, [
      '👑 <b>LỆNH TẠO KEY</b>',
      '━━━━━━━━━━━━━━━━━━',
      '<code>/taokey 1d</code> — 1 ngày / 30k',
      '<code>/taokey 3d</code> — 3 ngày / 50k',
      '<code>/taokey 7d</code> — 7 ngày / 70k',
      '<code>/taokey 30d</code> — 1 tháng / 110k',
    ].join('\n'), { parse_mode: 'HTML' });
    return;
  }

  const created = createKey(planKey, msg.from?.id);
  await bot.sendMessage(msg.chat.id, [
    '✅ <b>TẠO KEY THÀNH CÔNG</b>',
    '━━━━━━━━━━━━━━━━━━',
    `🔑 <code>${escapeHtml(created.key)}</code>`,
    `⏱ Gói: <b>${escapeHtml(created.label)}</b>`,
    `💰 Giá: <b>${escapeHtml(formatMoney(created.price))}</b>`,
    '📌 Thời gian bắt đầu tính từ lúc người dùng kích hoạt.',
  ].join('\n'), { parse_mode: 'HTML' });
});

bot.onText(/^\/pendingkey(?:\s|$)/i, async (msg) => {
  if (!isAdmin(msg.from?.id)) return;
  const pending = Object.entries(db.pendingPurchases || {}).filter(([, p]) => p.status === 'pending');
  if (!pending.length) {
    await bot.sendMessage(msg.chat.id, '📭 Không có giao dịch mua key nào đang chờ.');
    return;
  }
  const lines = ['📋 <b>DANH SÁCH MUA KEY CHỜ DUYỆT</b>', '━━━━━━━━━━━━━━━━━━'];
  for (const [id, p] of pending.slice(0, 20)) {
    lines.push(`\n🆔 <code>${escapeHtml(id)}</code>`);
    lines.push(`👤 ${escapeHtml(p.fullName || '')} (${escapeHtml(p.userId)})`);
    lines.push(`📦 ${escapeHtml(p.label)} - <b>${formatMoney(p.price)}</b>`);
    lines.push(`📝 Nội dung CK: <code>${escapeHtml(p.content)}</code>`);
  }
  await bot.sendMessage(msg.chat.id, lines.join('\n'), { parse_mode: 'HTML' });
});

bot.onText(/^\/algorithms(?:\s|$)/i, async (msg) => {
  if (!isAdmin(msg.from?.id)) return;
  
  const lines = [
    '🧠 <b>THUẬT TOÁN DỰ ĐOÁN CHO TỪNG GAME</b>',
    '━━━━━━━━━━━━━━━━━━',
  ];
  
  for (const [key, algo] of Object.entries(GAME_ALGORITHMS)) {
    const game = GAMES[key];
    if (game) {
      lines.push(`\n${game.icon} <b>${game.title}</b>`);
      lines.push(`   📌 ${algo.name}`);
    }
  }
  
  lines.push('\n━━━━━━━━━━━━━━━━━━');
  lines.push('💡 Mỗi game có thuật toán riêng, tự động dự đoán!');
  
  await bot.sendMessage(msg.chat.id, lines.join('\n'), { parse_mode: 'HTML' });
});

bot.onText(/^\/admin(?:\s|$)/i, async (msg) => {
  if (!isAdmin(msg.from?.id)) return;
  await bot.sendMessage(msg.chat.id, [
    '👑 <b>ADMIN TOOL - AUTO BANK</b>',
    '━━━━━━━━━━━━━━━━━━',
    '📦 <b>QUẢN LÝ KEY</b>',
    '<code>/taokey 1d</code> — 30k',
    '<code>/taokey 3d</code> — 50k',
    '<code>/taokey 7d</code> — 70k',
    '<code>/taokey 30d</code> — 110k',
    '<code>/pendingkey</code> — đơn mua key đang chờ',
    '',
    '🏦 <b>NGÂN HÀNG</b>',
    '<code>/checkbank</code> — kiểm tra giao dịch',
    '',
    '🧠 <b>THUẬT TOÁN</b>',
    '<code>/algorithms</code> — xem thuật toán các game',
    '',
    '🔧 <b>KHÁC</b>',
    '<code>/muakey</code> — mở menu mua key',
    '<code>/id</code> — xem Telegram ID',
    '<code>/stop</code> — dừng auto',
    '',
    '🏦 <b>Thông tin ngân hàng:</b>',
    `${BANK_BIN} - ${BANK_STK} - ${BANK_NAME}`,
  ].join('\n'), { parse_mode: 'HTML' });
});

bot.onText(/^\/stop(?:\s|$)/i, async (msg) => {
  const stopped = stopAuto(msg.chat.id);
  await bot.sendMessage(
    msg.chat.id,
    stopped ? '⏹ <b>Đã dừng Auto.</b>' : 'ℹ️ Hiện không có Auto nào đang chạy.',
    { parse_mode: 'HTML' }
  );
});

// =========================
// NÚT Ở DƯỚI Ô NHẬP TIN NHẮN
// =========================
bot.on('message', async (msg) => {
  const chatId = msg.chat?.id;
  const userId = msg.from?.id;
  const text = String(msg.text || '').trim();
  if (!chatId || !text || text.startsWith('/')) return;

  if (text === '🛒 Mua Key') {
    await sendBuyKeyMenu(chatId, msg.from || {});
    return;
  }

  if (text === '💎 Bảng giá') {
    await bot.sendMessage(chatId, priceText(), { parse_mode: 'HTML', reply_markup: hasVip(chatId, userId) ? mainMenuKeyboard() : lockedKeyboard() });
    return;
  }

  if (text === '🔑 Nhập Key') {
    waitingForKey.add(chatId);
    await bot.sendMessage(chatId, '🔑 Gửi key của bạn vào tin nhắn tiếp theo.\nVí dụ: <code>VIP-ABCD-1234-EFGH</code>', { parse_mode: 'HTML', reply_markup: lockedKeyboard() });
    return;
  }

  if (waitingForKey.has(chatId) || /^VIP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(text)) {
    const result = activateKey(chatId, userId, text);
    if (!result.ok) {
      await bot.sendMessage(chatId, `${result.message}\nNhấn <b>🔑 Nhập Key</b> để thử lại.`, { parse_mode: 'HTML', reply_markup: lockedKeyboard() });
      return;
    }

    waitingForKey.delete(chatId);
    await bot.sendMessage(chatId, [
      result.already ? 'ℹ️ <b>Key đã được kích hoạt trên tài khoản này.</b>' : '✅ <b>Kích hoạt key thành công!</b>',
      `🔑 Gói: <b>${escapeHtml(result.label)}</b>`,
      `⏳ Hết hạn: <b>${escapeHtml(formatVnTime(result.expiresAt))}</b>`,
    ].join('\n'), { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() });
    await sendMenu(chatId, userId);
    return;
  }

  if (!hasVip(chatId, userId)) {
    await sendLockedMenu(chatId);
    return;
  }

  if (SINGLE_GAME_BUTTONS[text]) {
    await sendGame(chatId, SINGLE_GAME_BUTTONS[text], userId);
    return;
  }

  if (text === '⬅️ Quay lại') {
    stopAuto(chatId);
    await sendMenu(chatId, userId);
    return;
  }

  if (text === '🔄 Cập nhật') {
    const gameKey = selectedGames.get(chatId);
    if (!gameKey) {
      await bot.sendMessage(chatId, 'ℹ️ Chọn một game trước.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    await sendGame(chatId, gameKey, userId);
    return;
  }

  if (text === '▶️ Auto') {
    const gameKey = selectedGames.get(chatId);
    if (!gameKey) {
      await bot.sendMessage(chatId, 'ℹ️ Chọn một game trước rồi bật Auto.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    await startAuto(chatId, gameKey, userId);
    return;
  }

  if (text === '⏹ Dừng Auto') {
    const stopped = stopAuto(chatId);
    await bot.sendMessage(
      chatId,
      stopped ? '⏹ <b>Đã dừng Auto.</b>' : 'ℹ️ Hiện không có Auto nào đang chạy.',
      { parse_mode: 'HTML', reply_markup: selectedGames.get(chatId) ? gameControlKeyboard(selectedGames.get(chatId)) : mainMenuKeyboard() }
    );
  }
});

// =========================
// XỬ LÝ CALLBACK QUERY (MUA KEY)
// =========================
bot.on('callback_query', async (query) => {
  const chatId = query.message?.chat?.id;
  const userId = query.from?.id;
  const data = query.data || '';
  if (!chatId) return;

  try { await bot.answerCallbackQuery(query.id); } catch (_) {}

  if (data === 'buykey:cancel') {
    try { await bot.deleteMessage(chatId, query.message.message_id); } catch (_) {}
    return;
  }

  if (data.startsWith('buykey:')) {
    const planKey = data.slice('buykey:'.length);
    const plan = KEY_PLANS[planKey];
    if (!plan) return;

    const purchaseId = makePurchaseId(chatId);
    const content = makeTransferContent();
    const fullName = [query.from?.first_name, query.from?.last_name].filter(Boolean).join(' ') || query.from?.username || 'Người dùng';

    db.pendingPurchases[purchaseId] = {
      userId: String(chatId),
      username: query.from?.username || 'No_Username',
      fullName,
      plan: planKey,
      days: plan.days,
      price: plan.price,
      label: plan.label,
      content,
      createdAt: Date.now(),
      status: 'pending',
    };
    saveDb();

    const qrUrl = await getQRCode(plan.price, content);

    const caption = [
      '🧾 <b>HÓA ĐƠN MUA KEY</b>',
      '━━━━━━━━━━━━━━━━━━',
      `📦 Gói: <b>${escapeHtml(plan.label)}</b>`,
      `💰 Số tiền: <b>${formatMoney(plan.price)}</b>`,
      '━━━━━━━━━━━━━━━━━━',
      `🏦 Ngân hàng: <b>${escapeHtml(BANK_BIN)}</b>`,
      `💳 Số TK: <code>${escapeHtml(BANK_STK)}</code>`,
      `👤 Chủ TK: <b>${escapeHtml(BANK_NAME)}</b>`,
      '━━━━━━━━━━━━━━━━━━',
      `💬 NỘI DUNG CK: <code>${escapeHtml(content)}</code>`,
      '━━━━━━━━━━━━━━━━━━',
      '',
      `⚠️ Chuyển <b>ĐÚNG SỐ TIỀN</b> ${formatMoney(plan.price)}`,
      `và nhập <b>ĐÚNG NỘI DUNG</b> <code>${escapeHtml(content)}</code>`,
      '',
      '⚡ <b>HỆ THỐNG TỰ ĐỘNG DUYỆT</b>',
      'Sau khi chuyển khoản, bot sẽ tự kiểm tra và gửi key!',
    ].join('\n');

    await bot.sendPhoto(chatId, qrUrl, {
      caption,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '❌ Hủy đơn', callback_data: `cancelkey:${purchaseId}` }],
        ],
      },
    });
    return;
  }

  if (data.startsWith('cancelkey:')) {
    const purchaseId = data.slice('cancelkey:'.length);
    const purchase = db.pendingPurchases[purchaseId];
    if (purchase && String(purchase.userId) === String(chatId)) {
      delete db.pendingPurchases[purchaseId];
      saveDb();
    }
    try { await bot.deleteMessage(chatId, query.message.message_id); } catch (_) {}
    return;
  }

  if (data === 'menu') {
    await sendMenu(chatId, userId);
    return;
  }
  if (data === 'stop_auto') {
    stopAuto(chatId);
    await bot.sendMessage(chatId, '⏹ <b>Đã dừng Auto.</b>', { parse_mode: 'HTML', reply_markup: selectedGames.get(chatId) ? gameControlKeyboard(selectedGames.get(chatId)) : mainMenuKeyboard() });
    return;
  }
  if (data.startsWith('game:')) {
    await sendGame(chatId, data.slice(5), userId);
    return;
  }
  if (data.startsWith('auto:')) {
    await startAuto(chatId, data.slice(5), userId);
  }
});

// =========================
// HÀM GỬI MENU MUA KEY
// =========================
async function sendBuyKeyMenu(chatId, user = {}) {
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'Người dùng';
  const text = [
    '🛒 <b>MUA KEY</b>',
    '━━━━━━━━━━━━━━━━━━',
    `👤 ${escapeHtml(fullName)}`,
    '',
    '📋 <b>BẢNG GIÁ KEY:</b>',
    `• 1 Ngày: <b>${formatMoney(KEY_PLANS['1d'].price)}</b>`,
    `• 3 Ngày: <b>${formatMoney(KEY_PLANS['3d'].price)}</b>`,
    `• 7 Ngày: <b>${formatMoney(KEY_PLANS['7d'].price)}</b>`,
    `• 1 Tháng: <b>${formatMoney(KEY_PLANS['30d'].price)}</b>`,
    '',
    '💰 <b>THANH TOÁN QUA:</b>',
    `🏦 ${escapeHtml(BANK_BIN)}`,
    `💳 ${escapeHtml(BANK_STK)}`,
    `👤 ${escapeHtml(BANK_NAME)}`,
    '',
    '⚡ <b>HỆ THỐNG TỰ ĐỘNG DUYỆT</b>',
    'Sau khi chuyển khoản, hệ thống sẽ tự kiểm tra và gửi key cho bạn!',
  ].join('\n');

  await bot.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    reply_markup: purchaseKeyboard(),
  });
}

// =========================
// XỬ LÝ LỖI / TẮT BOT
// =========================
bot.on('polling_error', (error) => {
  console.error('⚠️ Telegram polling_error:', error?.message || error);
});

bot.on('webhook_error', (error) => {
  console.error('⚠️ Telegram webhook_error:', error?.message || error);
});

function shutdown(signal) {
  console.log(`\n🛑 Nhận ${signal}, đang dừng bot...`);
  for (const { timer } of autoJobs.values()) clearInterval(timer);
  autoJobs.clear();
  clearInterval(bankCheckInterval);
  bot.stopPolling().finally(() => process.exit(0));
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

if (Number(ADMIN_ID) === 123456789) {
  console.warn('⚠️ ADMIN_ID vẫn đang là 123456789. Gõ /id để lấy ID thật rồi thay vào bot.js.');
}

// In thông tin thuật toán
console.log('🧠 THUẬT TOÁN DỰ ĐOÁN CHO TỪNG GAME:');
for (const [key, algo] of Object.entries(GAME_ALGORITHMS)) {
  const game = GAMES[key];
  if (game) {
    console.log(`   ${game.icon} ${game.title}: ${algo.name}`);
  }
}

console.log('✅ TOOL Telegram Bot - AUTO BANK + THUẬT TOÁN đang chạy...');
console.log(`🏦 Ngân hàng: ${BANK_BIN} - ${BANK_STK} - ${BANK_NAME}`);
console.log(`⏰ Kiểm tra giao dịch mỗi ${BANK_CHECK_INTERVAL_MS/1000} giây`);