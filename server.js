'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const RAW_APP_URL = (process.env.WEB_APP_URL || process.env.RENDER_EXTERNAL_URL || '').trim();
const WEB_APP_URL = RAW_APP_URL ? RAW_APP_URL.replace(/\/+$/, '') : '';
const MINI_APP_LINK = (process.env.MINI_APP_LINK || '').trim();
const BOT_MODE = (process.env.BOT_MODE || 'auto').trim().toLowerCase();
const KEEP_ALIVE = (process.env.KEEP_ALIVE || 'true').trim().toLowerCase() !== 'false';
const KEEP_ALIVE_INTERVAL_MS = Math.max(60_000, Number(process.env.KEEP_ALIVE_INTERVAL_MS || 10 * 60 * 1000));
const WEBHOOK_PATH = '/webhook';
const MAX_BODY_BYTES = 1024 * 1024;

const WEBHOOK_SECRET = BOT_TOKEN
  ? (process.env.WEBHOOK_SECRET || crypto.createHmac('sha256', BOT_TOKEN).update('sabina-rose-webhook').digest('hex').slice(0, 48))
  : '';

const INDEX_PATH = path.join(__dirname, 'public', 'index.html');
const indexHtml = fs.readFileSync(INDEX_PATH);

let botUsername = '';
let pollingActive = false;
let pollingTimer = null;
let keepAliveTimer = null;
let updateOffset = 0;

function isHttpsUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveMode() {
  if (BOT_MODE === 'webhook' || BOT_MODE === 'polling') return BOT_MODE;
  return isHttpsUrl(WEB_APP_URL) ? 'webhook' : 'polling';
}

async function tgCall(method, payload = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!data.ok) {
      throw new Error(`Telegram API ${method} failed: ${data.error_code} ${data.description}`);
    }
    return data.result;
  } finally {
    clearTimeout(timer);
  }
}

const APP_SHORT_NAME = (process.env.APP_SHORT_NAME || 'rose').trim();

const MODES = {
  rose: {
    label: '🌹 Роза',
    title: '🌹 Роза для Сабины',
    defaultText: '🌹 Для тебя расцвела роза.\nНажми на кнопку ниже, чтобы открыть ✨',
  },
  heart: {
    label: '💗 Сердце',
    title: '💗 Сердце для Сабины',
    defaultText: '💗 Для тебя кое-что есть.\nНажми на кнопку ниже, чтобы открыть ✨',
  },
  tulips: {
    label: '🌷 Тюльпаны',
    title: '🌷 Тюльпаны для Сабины',
    defaultText: '🌷 Букет тюльпанов для тебя.\nНажми на кнопку ниже, чтобы открыть ✨',
  },
  '67': {
    label: '🔥 67',
    title: '🔥 67',
    defaultText: '🔥 67!\nНажми на кнопку ниже, чтобы открыть ✨',
  },
};

function buildInlineLaunchUrl(mode = 'rose') {
  const safeMode = MODES[mode] ? mode : 'rose';
  if (MINI_APP_LINK) {
    const sep = MINI_APP_LINK.includes('?') ? '&' : '?';
    return `${MINI_APP_LINK}${sep}startapp=${safeMode}`;
  }
  if (botUsername && APP_SHORT_NAME) {
    return `https://t.me/${botUsername}/${APP_SHORT_NAME}?startapp=${safeMode}`;
  }
  if (botUsername) return `https://t.me/${botUsername}?start=${safeMode}`;
  return WEB_APP_URL ? `${WEB_APP_URL}/?type=${safeMode}` : '';
}

function buildWebAppUrl(mode = 'rose') {
  const safeMode = MODES[mode] ? mode : 'rose';
  const sep = WEB_APP_URL.includes('?') ? '&' : '?';
  return `${WEB_APP_URL}${sep}type=${safeMode}`;
}

async function handleMessage(message) {
  const chatId = message?.chat?.id;
  if (!chatId) return;

  const isPrivate = message.chat.type === 'private';

  if (isPrivate && isHttpsUrl(WEB_APP_URL)) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: '✨ Выбери, что открыть для Сабины.\n\nКоснись экрана внутри мини-аппа, чтобы анимация началась заново.',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🌹 Роза', web_app: { url: buildWebAppUrl('rose') } },
            { text: '💗 Сердце', web_app: { url: buildWebAppUrl('heart') } },
          ],
          [
            { text: '🌷 Тюльпаны', web_app: { url: buildWebAppUrl('tulips') } },
            { text: '🔥 67', web_app: { url: buildWebAppUrl('67') } },
          ],
        ],
      },
    });
    return;
  }

  // In groups/non-private chats Telegram forbids web_app buttons, so use direct Mini App links.
  const roseUrl = buildInlineLaunchUrl('rose');
  if (roseUrl) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: '✨ Выбери, что открыть:',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '🌹 Роза', url: roseUrl },
            { text: '💗 Сердце', url: buildInlineLaunchUrl('heart') },
          ],
          [
            { text: '🌷 Тюльпаны', url: buildInlineLaunchUrl('tulips') },
            { text: '🔥 67', url: buildInlineLaunchUrl('67') },
          ],
        ],
      },
    });
    return;
  }

  await tgCall('sendMessage', {
    chat_id: chatId,
    text: '⚠️ Переменная WEB_APP_URL (https://...) ещё не задана на сервере.',
  });
}

async function handleInlineQuery(inlineQuery) {
  const id = inlineQuery?.id;
  if (!id) return;

  if (!buildInlineLaunchUrl('rose')) {
    await tgCall('answerInlineQuery', { inline_query_id: id, results: [], cache_time: 10 });
    return;
  }

  const customText = (inlineQuery.query || '').trim().slice(0, 4000);
  const hint = customText
    ? 'Отправить твой текст с кнопкой «Открыть»'
    : `Можно написать свой текст после @${botUsername || 'бота'}`;

  const results = Object.entries(MODES).map(([key, info]) => {
    const messageText = customText || info.defaultText;
    const hash = crypto.createHash('sha1').update(`${key}:${messageText}`).digest('hex').slice(0, 14);
    return {
      type: 'article',
      id: `${key}-${hash}`,
      title: customText ? `${info.label} — ${customText.slice(0, 48)}` : info.title,
      description: hint,
      input_message_content: {
        message_text: messageText,
      },
      reply_markup: {
        inline_keyboard: [[{ text: 'Открыть', url: buildInlineLaunchUrl(key) }]],
      },
    };
  });

  await tgCall('answerInlineQuery', {
    inline_query_id: id,
    cache_time: 1,
    results,
  });
}

const ALLOWED_UPDATES = ['message', 'inline_query', 'business_connection', 'business_message'];
const BUSINESS_TRIGGER_RE = /^\.(роза|rose|r|сердце|heart|h|тюльпаны|тюльпан|tulips|tulip|t|67|sixseven)(?:\s+([\s\S]+))?$/i;
const businessConnections = new Map();

function mapTriggerToMode(word) {
  const w = String(word || '').toLowerCase();
  if (w === 'сердце' || w === 'heart' || w === 'h') return 'heart';
  if (w === 'тюльпаны' || w === 'тюльпан' || w === 'tulips' || w === 'tulip' || w === 't') return 'tulips';
  if (w === '67' || w === 'sixseven') return '67';
  return 'rose';
}

function normalizeBusinessConnection(conn) {
  return {
    id: conn.id,
    userId: conn.user?.id || null,
    isEnabled: Boolean(conn.is_enabled),
    canReply: Boolean(conn.rights?.can_reply ?? conn.can_reply),
    canDeleteOutgoing: Boolean(conn.rights?.can_delete_outgoing_messages || conn.rights?.can_delete_all_messages),
  };
}

function handleBusinessConnection(conn) {
  if (!conn?.id) return;
  const info = normalizeBusinessConnection(conn);
  businessConnections.set(conn.id, info);
  console.log(`[business] connection ${conn.id} enabled=${info.isEnabled} canReply=${info.canReply}`);
}

async function getBusinessConnectionInfo(id) {
  if (!id) return null;
  if (businessConnections.has(id)) return businessConnections.get(id);
  try {
    const conn = await tgCall('getBusinessConnection', { business_connection_id: id });
    const info = normalizeBusinessConnection(conn);
    businessConnections.set(id, info);
    return info;
  } catch (err) {
    console.warn('[business] getBusinessConnection failed:', err.message);
    return null;
  }
}

async function handleBusinessMessage(message) {
  const connectionId = message?.business_connection_id;
  const chatId = message?.chat?.id;
  const text = (message?.text || '').trim();
  if (!connectionId || !chatId || !text) return;

  const match = text.match(BUSINESS_TRIGGER_RE);
  if (!match) return;

  const conn = await getBusinessConnectionInfo(connectionId);
  if (!conn || !conn.isEnabled || !conn.canReply) return;

  // Only react to messages sent by the Business account owner themselves.
  if (!conn.userId || message.from?.id !== conn.userId) return;

  const mode = mapTriggerToMode(match[1]);
  const launchUrl = buildInlineLaunchUrl(mode);
  if (!launchUrl) return;

  const customText = (match[2] || '').trim().slice(0, 4000);
  const messageText = customText || MODES[mode].defaultText;
  const replyMarkup = {
    inline_keyboard: [[{ text: 'Открыть', url: launchUrl }]],
  };

  try {
    await tgCall('editMessageText', {
      business_connection_id: connectionId,
      chat_id: chatId,
      message_id: message.message_id,
      text: messageText,
      reply_markup: replyMarkup,
    });
    return;
  } catch (editErr) {
    console.warn('[business] editMessageText fallback:', editErr.message);
  }

  await tgCall('sendMessage', {
    business_connection_id: connectionId,
    chat_id: chatId,
    text: messageText,
    reply_markup: replyMarkup,
  });

  if (conn.canDeleteOutgoing) {
    try {
      await tgCall('deleteBusinessMessages', {
        business_connection_id: connectionId,
        message_ids: [message.message_id],
      });
    } catch (delErr) {
      console.warn('[business] deleteBusinessMessages warning:', delErr.message);
    }
  }
}

async function handleUpdate(update) {
  try {
    if (update.message) {
      await handleMessage(update.message);
    } else if (update.inline_query) {
      await handleInlineQuery(update.inline_query);
    } else if (update.business_connection) {
      handleBusinessConnection(update.business_connection);
    } else if (update.business_message) {
      await handleBusinessMessage(update.business_message);
    }
  } catch (err) {
    console.error('[bot] update error:', err.message);
  }
}

async function configureBotProfile() {
  const me = await tgCall('getMe');
  botUsername = me.username || '';
  console.log(`[bot] authorized as @${botUsername}`);

  try {
    await tgCall('setMyCommands', {
      commands: [{ command: 'start', description: 'Открыть розу для Сабины' }],
    });
  } catch (err) {
    console.warn('[bot] setMyCommands warning:', err.message);
  }

  if (isHttpsUrl(WEB_APP_URL)) {
    try {
      await tgCall('setChatMenuButton', {
        menu_button: {
          type: 'web_app',
          text: '🌹 Роза',
          web_app: { url: WEB_APP_URL },
        },
      });
    } catch (err) {
      console.warn('[bot] setChatMenuButton warning:', err.message);
    }
  }
}

async function startPolling() {
  try {
    await tgCall('deleteWebhook', { drop_pending_updates: false });
  } catch (err) {
    console.warn('[bot] deleteWebhook warning:', err.message);
  }

  pollingActive = true;
  console.log('[bot] running in polling mode');

  const loop = async () => {
    if (!pollingActive) return;
    try {
      const updates = await tgCall(
        'getUpdates',
        {
          offset: updateOffset,
          timeout: 25,
          allowed_updates: ALLOWED_UPDATES,
        },
        35_000,
      );
      for (const update of updates) {
        updateOffset = update.update_id + 1;
        await handleUpdate(update);
      }
      if (pollingActive) pollingTimer = setTimeout(loop, 200);
    } catch (err) {
      console.error('[bot] polling error:', err.message);
      if (pollingActive) pollingTimer = setTimeout(loop, 3000);
    }
  };

  loop();
}

async function startWebhook() {
  const webhookUrl = `${WEB_APP_URL}${WEBHOOK_PATH}`;
  await tgCall('setWebhook', {
    url: webhookUrl,
    secret_token: WEBHOOK_SECRET,
    allowed_updates: ALLOWED_UPDATES,
    drop_pending_updates: false,
  });
  console.log(`[bot] running in webhook mode (${webhookUrl})`);
}

function startKeepAlive() {
  if (!KEEP_ALIVE || !isHttpsUrl(WEB_APP_URL)) return;
  const pingUrl = `${WEB_APP_URL}/health`;
  console.log(`[keep-alive] pinging ${pingUrl} every ${Math.round(KEEP_ALIVE_INTERVAL_MS / 60000)} min`);
  keepAliveTimer = setInterval(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(pingUrl, { signal: controller.signal });
      console.log(`[keep-alive] ${res.status} ${new Date().toISOString()}`);
    } catch (err) {
      console.warn('[keep-alive] ping failed:', err.message);
    } finally {
      clearTimeout(timer);
    }
  }, KEEP_ALIVE_INTERVAL_MS);
  if (keepAliveTimer.unref) keepAliveTimer.unref();
}

function verifySecretToken(headerValue) {
  if (!WEBHOOK_SECRET || typeof headerValue !== 'string') return false;
  const expected = Buffer.from(WEBHOOK_SECRET);
  const received = Buffer.from(headerValue);
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(expected, received);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/health' || pathname === '/ping')) {
    const payload = JSON.stringify({
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      bot: botUsername || null,
      timestamp: new Date().toISOString(),
    });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : payload);
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/' || pathname === '/index.html' || pathname === '/rose' || pathname === '/heart' || pathname === '/tulips' || pathname === '/67')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : indexHtml);
    return;
  }

  if (req.method === 'POST' && pathname === WEBHOOK_PATH) {
    if (!BOT_TOKEN) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bot not configured');
      return;
    }
    if (!verifySecretToken(req.headers['x-telegram-bot-api-secret-token'])) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    try {
      const update = await readJsonBody(req);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      handleUpdate(update);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

async function initBot() {
  if (!BOT_TOKEN) {
    console.warn('[bot] BOT_TOKEN is not set. Serving Mini App HTML only.');
    return;
  }
  await configureBotProfile();
  const mode = resolveMode();
  if (mode === 'webhook' && isHttpsUrl(WEB_APP_URL)) {
    await startWebhook();
  } else {
    if (mode === 'webhook') {
      console.warn('[bot] WEB_APP_URL is missing or not HTTPS; falling back to polling mode.');
    }
    await startPolling();
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[server] listening on port ${PORT}`);
  if (WEB_APP_URL) console.log(`[server] WEB_APP_URL=${WEB_APP_URL}`);
  startKeepAlive();
  initBot().catch((err) => {
    console.error('[bot] initialization error:', err.message);
  });
});

function shutdown() {
  pollingActive = false;
  if (pollingTimer) clearTimeout(pollingTimer);
  if (keepAliveTimer) clearInterval(keepAliveTimer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
