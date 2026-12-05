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

let mainSock = null;
let mainStatus = 'Connecting';
let mainReconnectTimer = null;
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

async function startPairedSession(targetNum, notifyJid = null, hostSock = null) {
  const cleanNum = String(targetNum || '').replace(/\D/g, '');
  if (!cleanNum || cleanNum.length < 7) {
    throw new Error('Invalid phone number. Include country code without + (e.g. 91XXXXXXXXXX).');
  }

  if (pairedSocks.has(cleanNum)) {
    const existing = pairedSocks.get(cleanNum);
    try {
      clearTimeout(existing.reconnectTimer);
      existing.sock?.end?.(undefined) || existing.sock?.ws?.close();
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

    const record = { sock: null, reconnectTimer: null, status: 'Connecting' };
    pairedSocks.set(cleanNum, record);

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

      record.sock = pSock;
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
          record.status = 'Online';
          finishResolve(null);
          if (notifyJid && hostSock) {
            trackSent(
              await hostSock
                .sendMessage(notifyJid, {
                  text: `✅ *+${cleanNum}* successfully connected to *${botName || 'Bot'}*!`
                })
                .catch(() => null)
            );
          }
        }

        if (connection === 'close') {
          record.status = 'Reconnecting';
          const statusCode = lastDisconnect?.error?.output?.statusCode;

          if (statusCode === DisconnectReason.loggedOut) {
            clearTimeout(record.reconnectTimer);
            pairedSocks.delete(cleanNum);
            fs.rmSync(sessionDir, { recursive: true, force: true });
            return;
          }

          if (pSock.authState.creds.registered) {
            clearTimeout(record.reconnectTimer);
            record.reconnectTimer = setTimeout(
              connectChild,
              Math.min(2000 * ++reconnectTries, 10000)
            );
          } else if (!settled) {
            finishReject(new Error('Connection closed before pairing code was generated.'));
          }
        }
      });
    }

    connectChild().catch(finishReject);
  });
}

async function restorePairedSessions(hostSock) {
  const dirs = fs
    .readdirSync(PAIR_BASE_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const num of dirs) {
    const credsPath = path.join(PAIR_BASE_DIR, num, 'creds.json');
    if (fs.existsSync(credsPath)) {
      await startPairedSession(num, null, hostSock).catch((e) => {
        console.error(`Failed to restore session +${num}:`, e.message);
      });
      await new Promise((r) => setTimeout(r, 1200));
    }
  }
}

function startWebServer() {
  const app = express();
  const port = process.env.PORT || 3000;

  app.use(express.json());

  app.get('/api/status', (req, res) => {
    const activeSessions = Array.from(pairedSocks.entries()).map(([phone, rec]) => ({
      phone,
      status: rec.status || 'Active'
    }));

    res.json({
      botName: botName || 'GHOST XMD BOT',
      mainStatus,
      activeCount: activeSessions.length,
      sessions: activeSessions
    });
  });

  app.get('/', (req, res) => {
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ghost XMD Pairing</title>
  <style>
    :root {
      --bg: #050811;
      --surface: rgba(15, 23, 42, 0.88);
      --surface-2: rgba(2, 6, 23, 0.78);
      --border: rgba(148, 163, 184, 0.16);
      --text: #f8fafc;
      --muted: #94a3b8;
      --emerald: #10b981;
      --emerald-bright: #34d399;
      --cyan: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at 12% 18%, rgba(16, 185, 129, 0.16), transparent 42%),
        radial-gradient(circle at 88% 82%, rgba(56, 189, 248, 0.14), transparent 45%),
        var(--bg);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 450px;
      background: var(--surface);
      backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 28px;
      box-shadow: 0 28px 70px rgba(0, 0, 0, 0.65);
    }
    .header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 10px;
    }
    .brand-tag {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--cyan);
      margin-bottom: 6px;
    }
    h1 {
      margin: 0;
      font-size: 25px;
      font-weight: 800;
      letter-spacing: -0.02em;
      background: linear-gradient(90deg, #ffffff, #a7f3d0);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: rgba(16, 185, 129, 0.14);
      color: var(--emerald-bright);
      border: 1px solid rgba(52, 211, 153, 0.3);
      white-space: nowrap;
    }
    .pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--emerald-bright);
      box-shadow: 0 0 10px var(--emerald-bright);
    }
    .desc {
      margin: 0 0 22px;
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--muted);
    }
    .field-label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      color: #cbd5e1;
      margin-bottom: 8px;
    }
    .input-wrap {
      position: relative;
    }
    input {
      width: 100%;
      padding: 14px 16px;
      border-radius: 13px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.5px;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    input::placeholder {
      color: #64748b;
      font-weight: 400;
    }
    input:focus {
      border-color: var(--emerald);
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.16);
    }
    .hint {
      margin-top: 6px;
      font-size: 11.5px;
      color: #64748b;
    }
    button.btn-pair {
      width: 100%;
      margin-top: 16px;
      padding: 14px 18px;
      border: none;
      border-radius: 13px;
      background: linear-gradient(135deg, #10b981, #059669);
      color: #03170e;
      font-size: 15px;
      font-weight: 800;
      cursor: pointer;
      transition: transform 0.12s, filter 0.2s;
    }
    button.btn-pair:hover { filter: brightness(1.07); }
    button.btn-pair:active { transform: scale(0.99); }
    button.btn-pair:disabled { opacity: 0.55; cursor: not-allowed; }
    .output {
      margin-top: 18px;
      padding: 16px;
      border-radius: 15px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      display: none;
    }
    .code-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin: 12px 0;
      padding: 12px 14px;
      border-radius: 12px;
      background: rgba(16, 185, 129, 0.09);
      border: 1px dashed rgba(52, 211, 153, 0.45);
    }
    .code-text {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 24px;
      font-weight: 800;
      letter-spacing: 3px;
      color: var(--emerald-bright);
    }
    .btn-copy {
      padding: 8px 12px;
      border-radius: 9px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: rgba(30, 41, 59, 0.95);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .guide {
      margin: 10px 0 0;
      padding-left: 18px;
      color: var(--muted);
      font-size: 12.5px;
      line-height: 1.7;
    }
    .error-msg { color: #f87171; font-size: 13.5px; font-weight: 600; }
    .success-msg { color: var(--emerald-bright); font-size: 13.5px; font-weight: 600; }
    .credits {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      text-align: center;
      font-size: 12px;
      color: var(--muted);
    }
    .credits .main-credit {
      color: #e2e8f0;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <div class="brand-tag">WhatsApp Multi-Device Link</div>
        <h1>Ghost XMD Pairing</h1>
      </div>
      <div class="status-pill"><span class="pulse"></span><span id="statusText">Online</span></div>
    </div>

    <p class="desc">
      Enter your WhatsApp number with country code to generate a pairing code and link your account to the bot.
    </p>

    <label class="field-label" for="phoneInput">WhatsApp Number</label>
    <div class="input-wrap">
      <input id="phoneInput" type="tel" inputmode="numeric" placeholder="919876543210" autocomplete="tel" />
    </div>
    <div class="hint">Include country code without + symbol (example: 91 for India).</div>

    <button id="pairBtn" class="btn-pair" onclick="generatePairing()">Generate Pairing Code</button>

    <div id="outputBox" class="output"></div>

    <div class="credits">
      <div class="main-credit">POWERED BY DEVA NAYAK</div>
    </div>
  </div>

  <script>
    async function loadStatus() {
      try {
        const res = await fetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        document.getElementById('statusText').textContent = data.mainStatus || 'Online';
      } catch {}
    }

    function copyPairingCode(code) {
      navigator.clipboard?.writeText(code).then(() => {
        const btn = document.getElementById('copyBtn');
        if (btn) btn.textContent = 'Copied';
      }).catch(() => {});
    }

    async function generatePairing() {
      const input = document.getElementById('phoneInput');
      const btn = document.getElementById('pairBtn');
      const box = document.getElementById('outputBox');
      const phone = input.value.trim();

      box.style.display = 'block';
      box.innerHTML = '<div style="color:#cbd5e1;font-size:13.5px;">Generating pairing code... please wait.</div>';
      btn.disabled = true;

      try {
        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone })
        });
        const data = await res.json();

        if (!res.ok) {
          box.innerHTML = '<div class="error-msg">❌ ' + (data.error || 'Failed to generate pairing code.') + '</div>';
        } else if (data.code) {
          box.innerHTML =
            '<div style="font-size:13px;color:#cbd5e1;">Number: <b>+' + data.phone + '</b></div>' +
            '<div class="code-box">' +
              '<span class="code-text">' + data.code + '</span>' +
              '<button id="copyBtn" class="btn-copy" onclick="copyPairingCode(\'' + data.code + '\')">Copy</button>' +
            '</div>' +
            '<ol class="guide">' +
              '<li>Open WhatsApp on your phone</li>' +
              '<li>Tap <b>Linked Devices</b> → <b>Link with phone number</b></li>' +
              '<li>Enter the code shown above</li>' +
            '</ol>';
        } else {
          box.innerHTML = '<div class="success-msg">✅ +' + data.phone + ' is already linked and active.</div>';
        }
      } catch (err) {
        box.innerHTML = '<div class="error-msg">❌ Network error: ' + err.message + '</div>';
      } finally {
        btn.disabled = false;
        loadStatus();
      }
    }

    loadStatus();
  </script>
</body>
</html>`);
  });

  app.post('/api/pair', async (req, res) => {
    try {
      const cleanNum = String(req.body?.phone || '').replace(/\D/g, '');
      if (!cleanNum || cleanNum.length < 7) {
        return res.status(400).json({
          error: 'Please enter a valid number with country code (e.g. 91XXXXXXXXXX).'
        });
      }

      const code = await startPairedSession(cleanNum);
      return res.json({ ok: true, phone: cleanNum, code });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`🌐 Ghost XMD Pairing portal running on port ${port}`);
  });
}

async function startMainBot() {
  if (!NUM || NUM.length < 7) {
    mainStatus = 'Config Missing';
    console.error('❌ Invalid "number" in ./config.js');
    return;
  }

  try {
    if (mainSock) {
      try {
        mainSock.end?.(undefined) || mainSock.ws?.close();
      } catch {}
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

    mainSock = sock;
    let asked = false;
    let restoredOnce = false;

    sock.ev.on('creds.update', saveCreds);
    attachMessageHandler(sock);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (connection === 'connecting') {
        mainStatus = 'Connecting';
      }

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
        mainStatus = 'Online';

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
        mainStatus = 'Reconnecting';
        const statusCode = lastDisconnect?.error?.output?.statusCode;

        if (statusCode === DisconnectReason.loggedOut) {
          mainStatus = 'Logged Out';
          return console.log('❌ Logged out. Delete "Deva-session" folder and restart.');
        }

        clearTimeout(mainReconnectTimer);
        mainReconnectTimer = setTimeout(
          startMainBot,
          Math.min(2000 * ++tries, 10000)
        );
      }
    });
  } catch (err) {
    mainStatus = 'Error';
    console.error('Start error:', err.message);
    clearTimeout(mainReconnectTimer);
    mainReconnectTimer = setTimeout(
      startMainBot,
      Math.min(2000 * ++tries, 10000)
    );
  }
}

startWebServer();
startMainBot();
