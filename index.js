
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const fs = require('fs');
const path = require('path');
const express = require('express');

const {
  number,
  botName,
  prefix: configuredPrefix,
  autoStatusSeen
} = require('./config');

const P = configuredPrefix || '.';
const NUM = String(number || '').replace(/\D/g, '');
const BOT_NAME = botName || 'GHOST XMD BOT';

global.botStartTime = Date.now();

const DATA_DIR = process.env.DATA_DIR ||
  path.join(__dirname, 'sessions');

const MAIN_SESSION_DIR = path.join(DATA_DIR, 'Deva-session');
const PAIR_BASE_DIR = path.join(DATA_DIR, 'pair-sessions');

fs.mkdirSync(MAIN_SESSION_DIR, { recursive: true });
fs.mkdirSync(PAIR_BASE_DIR, { recursive: true });

const logger = pino({ level: 'silent' });

const sessions = new Map();

let mainManager = null;
let serverStarted = false;
let restoring = false;
let mainReconnectCount = 0;

const PORT = process.env.PORT || 3000;

// ----------------------------------
// UTILITIES
// ----------------------------------

const sleep = (ms) =>
  new Promise(resolve => setTimeout(resolve, ms));

function getNumber(value) {
  return String(value || '').replace(/\D/g, '');
}

function extractText(message) {
  if (!message) return '';

  let msg = message;

  for (let i = 0; i < 5; i++) {
    if (msg.ephemeralMessage?.message) {
      msg = msg.ephemeralMessage.message;
    } else if (msg.viewOnceMessage?.message) {
      msg = msg.viewOnceMessage.message;
    } else if (msg.viewOnceMessageV2?.message) {
      msg = msg.viewOnceMessageV2.message;
    } else if (msg.documentWithCaptionMessage?.message) {
      msg = msg.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }

  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    ''
  );
}

function formatUptime() {
  const total = Math.floor(
    (Date.now() - global.botStartTime) / 1000
  );

  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  return [
    days ? `${days} days` : '',
    hours ? `${hours} hours` : '',
    minutes ? `${minutes} minutes` : '',
    `${seconds} seconds`
  ].filter(Boolean).join(' ');
}

function sendText(sock, jid, text, msg) {
  return sock.sendMessage(
    jid,
    { text },
    msg ? { quoted: msg } : {}
  );
}

// ----------------------------------
// COMMANDS
// ----------------------------------

const cmds = {

  async ping(sock, jid, msg) {
    const start = Date.now();

    const sent = await sendText(
      sock,
      jid,
      '🏓 Checking...',
      msg
    );

    const ms = Date.now() - start;

    await sock.sendMessage(jid, {
      text:
        `🏓 *PONG!*\n\n` +
        `⚡ Bot: ${BOT_NAME}\n` +
        `⏱️ Speed: ${ms} ms`,
      edit: sent.key
    });
  },

  async alive(sock, jid, msg) {
    await sendText(
      sock,
      jid,
      `╭━━〔 👻 ${BOT_NAME} 〕━━╮\n` +
      `┃\n` +
      `┃ 🟢 Status: ONLINE\n` +
      `┃ ⏱️ Uptime: ${formatUptime()}\n` +
      `┃ 📱 Platform: WhatsApp\n` +
      `┃\n` +
      `╰━━━━━━━━━━━━━━━━━━╯`,
      msg
    );
  },

  async menu(sock, jid, msg) {
    const user = msg.pushName || 'User';

    const text = `
╭━━━━━━━━━━━━━━━━━━━━╮
       👻 *${BOT_NAME}*
╰━━━━━━━━━━━━━━━━━━━━╯

🖥️ *RYZEN 9 ENGINE*

╭━━〔 SYSTEM INFO 〕━━╮
┃ 👑 Owner : DEVA NAYAK
┃ 👤 User : ${user}
┃ 💻 Platform : Node.js
┃ 🔑 Prefix : ${P}
┃ 🟢 Status : Online
╰━━━━━━━━━━━━━━━━━━╯

╭━━〔 GENERAL MENU 〕━━╮
┃
┃ ➤ ${P}menu
┃ ➤ ${P}ping
┃ ➤ ${P}alive
┃ ➤ ${P}pair 91XXXXXXXXXX
┃
╰━━━━━━━━━━━━━━━━━━╯

💻 *CODED BY DEVA* ❤️
`;

    await sendText(sock, jid, text, msg);
  },

  async pair(sock, jid, msg, args) {
    const targetNum = getNumber(args.join(' '));

    if (targetNum.length < 7 || targetNum.length > 15) {
      return sendText(
        sock,
        jid,
        `⚠️ Country code के साथ नंबर भेजें।\n\n` +
        `Example: ${P}pair 919876543210`,
        msg
      );
    }

    await sendText(
      sock,
      jid,
      `🔐 +${targetNum} के लिए Pairing Code Generate हो रहा है...`,
      msg
    );

    try {
      const code = await startPairingSession(targetNum);

      if (code) {
        await sendText(
          sock,
          jid,
          `╭━━〔 🔐 PAIRING CODE 〕━━╮\n` +
          `┃ 📱 Number: +${targetNum}\n` +
          `┃ 🔑 Code: *${code}*\n` +
          `┣━━━━━━━━━━━━━━━━━━┫\n` +
          `┃ WhatsApp खोलें\n` +
          `┃ Linked Devices पर जाएँ\n` +
          `┃ Link with phone number चुनें\n` +
          `┃ Code Enter करें\n` +
          `╰━━━━━━━━━━━━━━━━━━╯`,
          msg
        );
      } else {
        await sendText(
          sock,
          jid,
          `✅ +${targetNum} पहले से Connected है।`,
          msg
        );
      }
    } catch (err) {
      await sendText(
        sock,
        jid,
        `❌ Pairing Error: ${err.message}`,
        msg
      );
    }
  }
};

// ----------------------------------
// MESSAGE HANDLER
// ----------------------------------

function attachMessageHandler(sock) {
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    const seen = [];

    for (const msg of messages) {
      try {
        if (!msg.message) continue;
        if (msg.key.fromMe) continue;

        const jid = msg.key.remoteJid;

        if (!jid) continue;

        if (jid === 'status@broadcast') {
          if (autoStatusSeen) {
            seen.push(msg.key);
          }
          continue;
        }

        if (jid.endsWith('@newsletter')) continue;

        const text = extractText(msg.message).trim();

        if (!text.startsWith(P)) continue;

        const parts = text.slice(P.length).trim().split(/\s+/);

        const command = (parts.shift() || '').toLowerCase();

        const handler = cmds[command];

        if (!handler) continue;

        await handler(sock, jid, msg, parts);

      } catch (err) {
        console.error('Message Handler Error:', err.message);
      }
    }

    if (seen.length) {
      sock.readMessages(seen).catch(() => {});
    }
  });
}

// ----------------------------------
// SESSION MANAGER
// ----------------------------------

function resolvePair(manager, value) {
  if (!manager.pendingPair) return;

  const pending = manager.pendingPair;

  manager.pendingPair = null;

  clearTimeout(pending.timer);

  pending.resolve(value);
}

function rejectPair(manager, error) {
  if (!manager.pendingPair) return;

  const pending = manager.pendingPair;

  manager.pendingPair = null;

  clearTimeout(pending.timer);

  pending.reject(error);
}

function scheduleReconnect(manager) {
  if (manager.stopped || manager.reconnectTimer) return;

  manager.attempts++;

  const delay = Math.min(
    2000 * Math.pow(2, manager.attempts - 1),
    30000
  );

  console.log(
    `🔄 ${manager.key} reconnecting in ${delay / 1000}s`
  );

  manager.reconnectTimer = setTimeout(() => {
    manager.reconnectTimer = null;
    connectManager(manager);
  }, delay);
}

async function connectManager(manager) {
  if (
    manager.stopped ||
    manager.connecting ||
    manager.sock
  ) {
    return;
  }

  manager.connecting = true;

  try {
    fs.mkdirSync(manager.sessionDir, { recursive: true });

    const { state, saveCreds } =
      await useMultiFileAuthState(manager.sessionDir);

    const { version } =
      await fetchLatestBaileysVersion();

    if (manager.stopped) {
      manager.connecting = false;
      return;
    }

    const sock = makeWASocket({
      version,
      logger,
      auth: state,
      browser: Browsers.ubuntu('Chrome'),

      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,

      shouldSyncHistoryMessage: () => false,

      generateHighQualityLinkPreview: false,

      getMessage: async () => undefined
    });

    manager.sock = sock;
    manager.connecting = false;
    manager.pairAttempts = 0;

    sock.ev.on('creds.update', saveCreds);

    attachMessageHandler(sock);

    sock.ev.on('connection.update', async (update) => {
      const {
        connection,
        lastDisconnect,
        qr
      } = update;

      if (manager.sock !== sock || manager.stopped) return;

      // Pairing code request
      if (
        !sock.authState.creds.registered &&
        (qr || connection === 'connecting') &&
        manager.pairAttempts < 3
      ) {
        if (!manager.codeRequested) {
          manager.codeRequested = true;

          setTimeout(async () => {
            if (
              manager.sock !== sock ||
              manager.stopped ||
              sock.authState.creds.registered
            ) {
              return;
            }

            try {
              manager.pairAttempts++;

              const rawCode =
                await sock.requestPairingCode(manager.number);

              const formatted =
                rawCode.match(/.{1,4}/g)?.join('-') || rawCode;

              console.log(
                `🔐 Pairing Code for +${manager.number}: ${formatted}`
              );

              if (manager.onPairCode) {
                manager.onPairCode(formatted);
              }

              resolvePair(manager, formatted);

            } catch (err) {
              console.error(
                `Pairing Error +${manager.number}:`,
                err.message
              );

              manager.codeRequested = false;

              if (
                !manager.stopped &&
                manager.sock === sock &&
                manager.pairAttempts < 3
              ) {
                setTimeout(() => {
                  if (
                    manager.sock === sock &&
                    !manager.stopped
                  ) {
                    manager.codeRequested = false;
                  }
                }, 5000);
              }
            }
          }, 3000);
        }
      }

      // Connected
      if (connection === 'open') {
        manager.attempts = 0;
        manager.connected = true;

        resolvePair(manager, null);

        console.log(`✅ ${manager.key} CONNECTED`);

        if (!manager.everOpened) {
          manager.everOpened = true;

          if (manager.notifyJid && mainManager?.sock) {
            mainManager.sock.sendMessage(
              manager.notifyJid,
              {
                text:
                  `✅ +${manager.number} successfully connected to ${BOT_NAME}!`
              }
            ).catch(() => {});
          }
        }

        if (manager.isMain && !restoring) {
          restorePairedSessions();
        }
      }

      // Disconnected
      if (connection === 'close') {
        manager.connected = false;

        if (manager.sock === sock) {
          manager.sock = null;
        }

        const statusCode =
          lastDisconnect?.error?.output?.statusCode;

        if (statusCode === DisconnectReason.loggedOut) {
          console.log(`❌ ${manager.key} logged out`);

          manager.stopped = true;

          clearTimeout(manager.reconnectTimer);

          rejectPair(
            manager,
            new Error('WhatsApp logged out. Please pair again.')
          );

          sessions.delete(manager.key);

          if (!manager.isMain) {
            fs.rmSync(manager.sessionDir, {
              recursive: true,
              force: true
            });
          }

          return;
        }

        console.log(
          `⚠️ ${manager.key} disconnected:`,
          statusCode || 'Unknown'
        );

        scheduleReconnect(manager);
      }
    });

  } catch (err) {
    manager.connecting = false;

    console.error(
      `Connection Error ${manager.key}:`,
      err.message
    );

    scheduleReconnect(manager);
  }
}

// ----------------------------------
// CREATE SESSION
// ----------------------------------

function createManager(number, options = {}) {
  const cleanNum = getNumber(number);

  return {
    key: options.isMain ? 'MAIN' : cleanNum,
    number: cleanNum,

    isMain: !!options.isMain,

    sessionDir: options.sessionDir,

    sock: null,

    connected: false,
    connecting: false,
    stopped: false,

    attempts: 0,
    pairAttempts: 0,
    codeRequested: false,

    reconnectTimer: null,

    pendingPair: null,

    notifyJid: options.notifyJid || null,

    onPairCode: options.onPairCode || null,

    everOpened: false
  };
}

// ----------------------------------
// PAIRING SESSION
// ----------------------------------

function startPairingSession(targetNum, notifyJid = null) {
  const cleanNum = getNumber(targetNum);

  if (cleanNum.length < 7 || cleanNum.length > 15) {
    return Promise.reject(
      new Error('Invalid WhatsApp number')
    );
  }

  const existing = sessions.get(cleanNum);

  if (existing) {
    if (existing.connected) {
      return Promise.resolve(null);
    }

    return Promise.reject(
      new Error('This number is already connecting. Please wait.')
    );
  }

  const sessionDir = path.join(PAIR_BASE_DIR, cleanNum);

  const manager = createManager(cleanNum, {
    sessionDir,
    notifyJid
  });

  sessions.set(cleanNum, manager);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (manager.pendingPair) {
        rejectPair(
          manager,
          new Error('Pairing timeout. Please try again.')
        );
      }
    }, 60000);

    manager.pendingPair = {
      resolve,
      reject,
      timer
    };

    connectManager(manager);
  });
}

// ----------------------------------
// RESTORE PAIRED SESSIONS
// ----------------------------------

async function restorePairedSessions() {
  if (restoring) return;

  restoring = true;

  try {
    const dirs = fs.readdirSync(PAIR_BASE_DIR, {
      withFileTypes: true
    }).filter(d => d.isDirectory());

    for (const dir of dirs) {
      const num = getNumber(dir.name);

      if (num.length < 7 || num.length > 15) continue;

      if (sessions.has(num)) continue;

      const sessionDir = path.join(PAIR_BASE_DIR, dir.name);

      const credsPath = path.join(sessionDir, 'creds.json');

      if (!fs.existsSync(credsPath)) continue;

      console.log(`♻️ Restoring +${num}`);

      const manager = createManager(num, {
        sessionDir
      });

      sessions.set(num, manager);

      connectManager(manager);

      await sleep(1200);
    }

  } catch (err) {
    console.error('Restore Error:', err.message);

  } finally {
    restoring = false;
  }
}

// ----------------------------------
// WEB SERVER
// ----------------------------------

function startWebServer() {
  if (serverStarted) return;

  serverStarted = true;

  const app = express();

  app.use(express.json({ limit: '10kb' }));

  // Health Check
  app.get('/healthz', (req, res) => {
    res.status(200).json({
      ok: true,
      bot: BOT_NAME,
      main: mainManager?.connected ? 'connected' : 'disconnected',
      uptime: formatUptime(),
      sessions: sessions.size
    });
  });

  app.get('/', (req, res) => {
    res.type('html').send(`<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${BOT_NAME} Pairing Portal</title>

<style>
* { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: #080d19;
  color: white;
  font-family: Arial, sans-serif;
}

.card {
  width: 100%;
  max-width: 420px;
  padding: 28px;
  background: #111c30;
  border: 1px solid #243550;
  border-radius: 18px;
  box-shadow: 0 15px 40px #0008;
}

h2 {
  text-align: center;
  margin-top: 0;
}

p {
  color: #aebed3;
  line-height: 1.6;
  font-size: 14px;
}

input {
  width: 100%;
  padding: 14px;
  margin: 12px 0;
  border: 1px solid #33445f;
  border-radius: 9px;
  background: #08111f;
  color: white;
  font-size: 16px;
}

button {
  width: 100%;
  padding: 14px;
  border: none;
  border-radius: 9px;
  background: #22c55e;
  color: #052e16;
  font-weight: bold;
  font-size: 16px;
  cursor: pointer;
}

button:disabled {
  opacity: .5;
}

.result {
  display: none;
  margin-top: 18px;
  padding: 15px;
  border-radius: 10px;
  background: #08111f;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.code {
  display: block;
  color: #4ade80;
  font-size: 27px;
  font-weight: bold;
  letter-spacing: 3px;
  margin: 12px 0;
  text-align: center;
}

.footer {
  margin-top: 20px;
  text-align: center;
  color: #8295ad;
  font-size: 12px;
}
</style>
</head>

<body>

<div class="card">

<h2>👻 ${BOT_NAME}</h2>

<p>
Country code के साथ WhatsApp नंबर डालें।
+ या spaces की जरूरत नहीं है।
<br>
Example: 919876543210
</p>

<input
 id="phone"
 type="tel"
 maxlength="20"
 placeholder="91XXXXXXXXXX"
 autocomplete="tel"
/>

<button id="btn" onclick="getCode()">
GET PAIRING CODE
</button>

<div id="result" class="result"></div>

<div class="footer">
POWERED BY GHOST XMD BOT
</div>

</div>

<script>
async function getCode() {

 const phone = document
   .getElementById('phone')
   .value
   .replace(/\\D/g, '');

 const btn = document.getElementById('btn');
 const result = document.getElementById('result');

 if (phone.length < 7 || phone.length > 15) {
   result.style.display = 'block';
   result.textContent = '❌ सही WhatsApp नंबर डालें।';
   return;
 }

 btn.disabled = true;
 result.style.display = 'block';
 result.textContent = '⏳ Pairing code generate हो रहा है...';

 try {

   const response = await fetch('/api/pair', {
     method: 'POST',
     headers: {
       'Content-Type': 'application/json'
     },
     body: JSON.stringify({ phone })
   });

   const data = await response.json();

   if (!response.ok) {
     result.textContent = '❌ ' + (data.error || 'Request failed');
     return;
   }

   if (data.code) {

     result.innerHTML =
       '<div>📱 Number: +' + data.phone + '</div>' +
       '<span class="code"></span>' +
       '<div>WhatsApp खोलें → Linked Devices → Link with phone number → Code डालें।</div>';

     result.querySelector('.code').textContent = data.code;

   } else {

     result.textContent =
       '✅ +' + data.phone + ' पहले से connected है।';

   }

 } catch (error) {

   result.textContent =
     '❌ Server Error: ' + error.message;

 } finally {

   btn.disabled = false;

 }

}
</script>

</body>
</html>`);
  });

  // Basic rate limiter
  const requests = new Map();

  app.post('/api/pair', async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    let record = requests.get(ip);

    if (!record || now - record.start > 60000) {
      record = {
        start: now,
        count: 0
      };
    }

    record.count++;
    requests.set(ip, record);

    if (record.count > 5) {
      return res.status(429).json({
        error: 'Too many requests. Please wait one minute.'
      });
    }

    try {
      const cleanNum = getNumber(req.body?.phone);

      if (cleanNum.length < 7 || cleanNum.length > 15) {
        return res.status(400).json({
          error: 'Invalid phone number.'
        });
      }

      const code = await startPairingSession(cleanNum);

      return res.json({
        ok: true,
        phone: cleanNum,
        code
      });

    } catch (err) {
      console.error('Web Pair Error:', err.message);

      return res.status(500).json({
        error: err.message
      });
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🌐 Web Server running on port ${PORT}`);
  });
}

// ----------------------------------
// MAIN BOT
// ----------------------------------

async function start() {
  if (!NUM || NUM.length < 7 || NUM.length > 15) {
    throw new Error('Invalid number in config.js');
  }

  startWebServer();

  mainManager = createManager(NUM, {
    isMain: true,
    sessionDir: MAIN_SESSION_DIR,

    onPairCode(code) {
      console.log(`
╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮
       🔐 MAIN PAIRING CODE
╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯

NUMBER : +${NUM}
CODE   : ${code}

WhatsApp > Linked Devices
> Link with phone number

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);
    }
  });

  sessions.set('MAIN', mainManager);

  connectManager(mainManager);
}

// ----------------------------------
// SHUTDOWN
// ----------------------------------

async function shutdown() {
  console.log('🛑 Shutting down...');

  for (const manager of sessions.values()) {
    manager.stopped = true;

    clearTimeout(manager.reconnectTimer);

    try {
      manager.sock?.end(undefined);
    } catch {}
  }

  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

process.on('unhandledRejection', err => {
  console.error('Unhandled Rejection:', err);
});

process.on('uncaughtException', err => {
  console.error('Uncaught Exception:', err);
});

start().catch(err => {
  console.error('Startup Error:', err);
});
