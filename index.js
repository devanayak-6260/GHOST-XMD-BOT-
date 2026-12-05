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
const { number, botName, prefix: P, autoStatusSeen } = require('./config');

const NUM = String(number || '').replace(/\D/g, '');
const T0 = Date.now();
global.botStartTime = T0;

const PAIR_BASE_DIR = path.join(__dirname, 'pair-sessions');
if (!fs.existsSync(PAIR_BASE_DIR)) {
  fs.mkdirSync(PAIR_BASE_DIR, { recursive: true });
}

const pairedSocks = new Map();
const botSentIds = new Set();
const logger = pino({ level: 'silent' });
let tries = 0;

function trackSent(sent) {
  if (sent?.key?.id) {
    botSentIds.add(sent.key.id);
    setTimeout(() => botSentIds.delete(sent.key.id), 30000);
  }
  return sent;
}

function extractText(message) {
  if (!message) return '';
  const unwrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message;

  return (
    unwrapped.conversation ||
    unwrapped.extendedTextMessage?.text ||
    unwrapped.imageMessage?.caption ||
    unwrapped.videoMessage?.caption ||
    ''
  );
}

const cmds = {
  async ping(sock, jid, msg) {
    const started = Date.now();

    const sent = trackSent(
      await sock.sendMessage(
        jid,
        { text: '🏓 _Checking..._' },
        { quoted: msg }
      )
    );

    const ms = Date.now() - started;

    const text = `🏓 Pong!
⏱️ *_${botName || 'GHOST XMD BOT'} Sᴘᴇᴇᴅ: ${ms} Mꜱ_*`;

    trackSent(
      await sock.sendMessage(jid, {
        text,
        edit: sent.key
      })
    );
  },

  async alive(sock, jid, msg) {
    const totalSeconds = Math.floor(
      (Date.now() - global.botStartTime) / 1000
    );

    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const uptime = [
      days ? `${days} day${days !== 1 ? "s" : ""}` : "",
      hours ? `${hours} hour${hours !== 1 ? "s" : ""}` : "",
      minutes ? `${minutes} minute${minutes !== 1 ? "s" : ""}` : "",
      `${seconds} seconds`
    ].filter(Boolean).join(" ");

    trackSent(
      await sock.sendMessage(
        jid,
        { text: `I'm here and ready 🚀\nUptime : ${uptime}` },
        { quoted: msg }
      )
    );
  },

  async pair(sock, jid, msg, args) {
    const rawInput = args.join(' ').trim();
    const targetNum = rawInput.replace(/\D/g, '');

    if (!targetNum || targetNum.length < 7) {
      return trackSent(
        await sock.sendMessage(
          jid,
          {
            text: `╭━━〔 ⚠️ *PAIRING ALERT* 〕━━╮
┃ कृपया *ᴄᴏᴜɴᴛʀʏ ᴄᴏᴅᴇ* के साथ
┃ नंबर भेजें।
┣━━━━━━━━━━━━━━━━━━━━┫
┃ 📌 *उदाहरण:*
┃ • *${P}pair 91XXXXXXXXXX*
╰──────────────────╯`
          },
          { quoted: msg }
        )
      );
    }

    const waitMsg = trackSent(
      await sock.sendMessage(
        jid,
        {
          text: `🔐 *+${targetNum}* 𝙠𝙚 𝙡𝙞𝙮𝙚 𝙥𝙖𝙞𝙧𝙞𝙣𝙜 𝙘𝙤𝙙𝙚 𝙜𝙚𝙣𝙚𝙧𝙖𝙩𝙚 𝙝𝙤 𝙧𝙖𝙝𝙖 𝙝𝙖𝙞...`
        },
        { quoted: msg }
      )
    );

    try {
      const code = await startPairedSession(targetNum, jid, sock);

      const replyText = code
        ? `╭━━〔 🔐 *PAIRING CODE* 〕━━╮
┃ 📱 *Number* : +${targetNum}
┃ 🔑 *Code*   : *${code}*
┣━━━━━━━━━━━━━━━━━━━━┫
┃ ⚡ *How to Link:*
┃ • WhatsApp > *Linked Devices*
┃ • Tap *Link with phone number*
┃ • Enter *${code}*
╰────────────────────╯`
        : `✅ *+${targetNum}* pehle se linked hai aur abhi connected hai!`;

      trackSent(
        await sock.sendMessage(jid, {
          text: replyText,
          edit: waitMsg.key
        })
      );
    } catch (err) {
      trackSent(
        await sock.sendMessage(jid, {
          text: `❌ Pairing code generate nahi ho paya: ${err.message}`,
          edit: waitMsg.key
        })
      );
    }
  },

  async menu(sock, jid, msg) {
    const pushName = msg.pushName || 'User';

    const text = `
╭─❏ 👻 *${botName || 'GHOST XMD BOT'}* ❏─⊷
┃ 🖥️ *RYZEN 9 ENGINE v4.1* ┃    
╰━━━━━━━━━━━━━━━━━━──⊷
╭━━〔❏━ *sʏsᴛᴇᴍ ɪɴꜰo* ━❏〕━━⊷
┃ 🛡️ *Owner* ➜ *DEVA-NAYAK*
┃ 👤 *ᴜsᴇʀ* ➜  ${pushName}
┃ 💻 *Pʟᴀᴛꜰᴏʀᴍ* ➜ Kali Linux
┃ 🔑 *ᴘʀᴇꜰɪx* ➜ [ ${P || '.'} ]
╰━━━━━━━━━━━━━━━━━─⊷
╭───❏ *🌐 Gᴇɴᴇʀᴀʟ* ❏──⊷
┃ • ${P || '.'}ᴍᴇɴᴜ  ┃ • ➢  ┃★┃
┃ • ${P || '.'}ᴩɪɴɢ  ┃ • ➢   ┃★┃
┃ • ${P || '.'}ᴀʟɪᴠᴇ  ┃ • ➢  ┃★┃
┃ • ${P || '.'}ᴘᴀɪʀ   ┃ • ➢  ┃★┃
╰━━━━━━━━━━━━━━━━━─⊷
┃https://wa.me/916260021735
╰━💻 *Cᴏᴅᴇᴅ ʙʏ : ᴅᴇᴠᴀ*❤️───⊷
`;
    trackSent(await sock.sendMessage(jid, { text }, { quoted: msg }));
  }
};

function attachMessageHandler(targetSock) {
  targetSock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') return;
    const seen = [];

    for (const m of messages) {
      if (!m.message) continue;
      if (m.key.id && botSentIds.has(m.key.id)) continue;

      const jid = m.key.remoteJid;

      if (jid === 'status@broadcast') {
        if (autoStatusSeen && !m.key.fromMe) seen.push(m.key);
        continue;
      }

      const t = extractText(m.message).trim();
      if (!t.startsWith(P)) continue;

      const parts = t.slice(P.length).trim().split(/\s+/);
      const cmdName = (parts.shift() || '').toLowerCase();
      const handler = cmds[cmdName];

      if (handler) {
        handler(targetSock, jid, m, parts).catch((e) =>
          console.error(`Cmd [${cmdName}] error:`, e.message)
        );
      }
    }

    if (seen.length) {
      targetSock.readMessages(seen).catch(() => {});
    }
  });
}

async function startPairedSession(targetNum, notifyJid = null, mainSock = null) {
  const cleanNum = String(targetNum || '').replace(/\D/g, '');
  if (!cleanNum || cleanNum.length < 7) {
    throw new Error('Invalid phone number. Include country code without + (e.g. 91XXXXXXXXXX).');
  }

  if (pairedSocks.has(cleanNum)) {
    const existing = pairedSocks.get(cleanNum);
    try {
      existing.end?.(undefined) || existing.ws?.close();
    } catch {}
    pairedSocks.delete(cleanNum);
  }

  const sessionDir = path.join(PAIR_BASE_DIR, cleanNum);
  if (!fs.existsSync(sessionDir)) {
    fs.mkdirSync(sessionDir, { recursive: true });
  }

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  return new Promise((resolve, reject) => {
    let settled = false;
    let codeRequested = false;
    let reconnectTries = 0;
    let reconnectTimer = null;

    const finishResolve = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const finishReject = (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    async function connectChild() {
      const pSock = makeWASocket({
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

      pairedSocks.set(cleanNum, pSock);
      pSock.ev.on('creds.update', saveCreds);
      attachMessageHandler(pSock);

      pSock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if ((qr || connection === 'connecting') && !pSock.authState.creds.registered && !codeRequested) {
          codeRequested = true;
          try {
            await new Promise((r) => setTimeout(r, 1500));
            const rawCode = await pSock.requestPairingCode(cleanNum);
            const formattedCode = rawCode.match(/.{1,4}/g)?.join('-') || rawCode;
            finishResolve(formattedCode);
          } catch (err) {
            codeRequested = false;
            finishReject(err);
          }
        }

        if (connection === 'open') {
          reconnectTries = 0;
          finishResolve(null);
          if (notifyJid && mainSock) {
            trackSent(
              await mainSock
                .sendMessage(notifyJid, {
                  text: `✅ *+${cleanNum}* successfully connected to *${botName || 'Bot'}*!`
                })
                .catch(() => null)
            );
          }
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          if (statusCode === DisconnectReason.loggedOut) {
            pairedSocks.delete(cleanNum);
            fs.rmSync(sessionDir, { recursive: true, force: true });
            return;
          }
          if (pSock.authState.creds.registered) {
            clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(connectChild, Math.min(2000 * ++reconnectTries, 10000));
          } else if (!settled) {
            finishReject(new Error('Connection closed before pairing code was generated.'));
          }
        }
      });
    }

    connectChild().catch(finishReject);
  });
}

async function restorePairedSessions(mainSock) {
  const dirs = fs
    .readdirSync(PAIR_BASE_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const num of dirs) {
    const credsPath = path.join(PAIR_BASE_DIR, num, 'creds.json');
    if (fs.existsSync(credsPath)) {
      await startPairedSession(num, null, mainSock).catch((e) => {
        console.error(`Failed to restore session +${num}:`, e.message);
      });
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

function startWebServer() {
  const app = express();
  const port = process.env.PORT || 3000;

  app.use(express.json());

  app.get('/', (req, res) => {
    res.send(`<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${botName || 'GHOST XMD BOT'} - Pairing Portal</title>
  <style>
    body {
      font-family: Arial, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      padding: 16px;
    }
    .card {
      background: #1e293b;
      padding: 24px;
      border-radius: 12px;
      width: 100%;
      max-width: 400px;
      box-shadow: 0 10px 25px rgba(0,0,0,0.4);
    }
    h2 { margin-top: 0; font-size: 20px; }
    p { color: #cbd5e1; font-size: 14px; }
    input {
      width: 100%;
      box-sizing: border-box;
      padding: 12px;
      margin: 12px 0;
      border-radius: 8px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #fff;
      font-size: 16px;
    }
    button {
      width: 100%;
      padding: 12px;
      border: none;
      border-radius: 8px;
      background: #22c55e;
      color: #052e16;
      font-weight: bold;
      font-size: 16px;
      cursor: pointer;
    }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .result {
      margin-top: 16px;
      padding: 14px;
      border-radius: 8px;
      background: #0f172a;
      word-break: break-word;
      font-size: 14px;
    }
    .code {
      font-size: 24px;
      font-weight: bold;
      letter-spacing: 3px;
      color: #4ade80;
      margin: 8px 0;
    }
  </style>
</head>
<body>
  <div class="card">
    <h2>👻 ${botName || 'GHOST XMD BOT'} Pairing</h2>
    <p>Country code के साथ WhatsApp नंबर डालें (बिना + के, जैसे 919876543210):</p>
    <input id="phone" type="text" placeholder="91XXXXXXXXXX" />
    <button id="btn" onclick="getCode()">Pairing Code पाएं</button>
    <div id="result" class="result" style="display:none;"></div>
  </div>

  <script>
    async function getCode() {
      const phoneInput = document.getElementById('phone');
      const btn = document.getElementById('btn');
      const result = document.getElementById('result');
      const phone = phoneInput.value.trim();

      result.style.display = 'block';
      result.innerHTML = '⏳ Pairing code generate हो रहा है... कृपया प्रतीक्षा करें।';
      btn.disabled = true;

      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone })
        });
        const data = await res.json();

        if (!res.ok) {
          result.innerHTML = '❌ ' + (data.error || 'कुछ गड़बड़ हुई।');
        } else if (data.code) {
          result.innerHTML =
            '<div>📱 Number: +' + data.phone + '</div>' +
            '<div class="code">' + data.code + '</div>' +
            '<div>WhatsApp खोलें → <b>Linked Devices</b> → <b>Link with phone number</b> → ऊपर दिया गया code डालें।</div>';
        } else {
          result.innerHTML = '✅ +' + data.phone + ' पहले से connected है!';
        }
      } catch (err) {
        result.innerHTML = '❌ Server से संपर्क नहीं हो पाया: ' + err.message;
      } finally {
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`);
  });

  app.post('/api/pair', async (req, res) => {
    try {
      const cleanNum = String(req.body?.phone || '').replace(/\D/g, '');
      if (!cleanNum || cleanNum.length < 7) {
        return res.status(400).json({
          error: 'कृपया country code के साथ सही नंबर डालें (जैसे 91XXXXXXXXXX)।'
        });
      }

      const code = await startPairedSession(cleanNum);
      return res.json({ ok: true, phone: cleanNum, code });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`🌐 Pairing web server running on port ${port}`);
  });
}

async function start() {
  startWebServer();

  if (!NUM || NUM.length < 7) {
    console.error('❌ Invalid "number" in ./config.js');
    return;
  }

  const { state, saveCreds } = await useMultiFileAuthState('./Deva-session');
  const { version } = await fetchLatestBaileysVersion();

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

  let asked = false;
  let restoredOnce = false;

  sock.ev.on('creds.update', saveCreds);
  attachMessageHandler(sock);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !sock.authState.creds.registered && !asked) {
      asked = true;
      try {
        const code = (await sock.requestPairingCode(NUM))
          .match(/.{1,4}/g)
          .join('-');

        console.log(`
╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮
       🔐 PAIRING CODE
╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯

   CODE   : ${code}
   NUMBER : +${NUM}

Linked Devices > Link with phone number
Enter the latest pairing code.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);
      } catch (e) {
        asked = false;
        console.error('Pairing error:', e.message);
      }
    }

    if (connection === 'open') {
      tries = 0;

      console.log(`
╭━━━━━━━━━━━━━━━━━━━━━━━━━━╮
        BOT CONNECTED ✅
╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯

   🤖 Name : ${botName}
   📶 Status : Online
   📱NUMBER : +${NUM}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);

      if (!restoredOnce) {
        restoredOnce = true;
        restorePairedSessions(sock);
      }
    }

    if (connection === 'close') {
      if (lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut) {
        return console.log('❌ Logged out. Delete "Deva-session" folder and restart.');
      }
      setTimeout(start, Math.min(2000 * ++tries, 10000));
    }
  });
}

start();
