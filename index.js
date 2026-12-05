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
  if (fs.existsSync(sessionDir)) {
    const credsFile = path.join(sessionDir, 'creds.json');
    if (!fs.existsSync(credsFile)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
  }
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

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { record.sock?.end?.(undefined) || record.sock?.ws?.close(); } catch {}
        pairedSocks.delete(cleanNum);
        reject(new Error('Pairing timed out. WhatsApp server did not respond in time.'));
      }
    }, 30000);

    const finishResolve = (val) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        resolve(val);
      }
    };

    const finishReject = (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        try { record.sock?.end?.(undefined) || record.sock?.ws?.close(); } catch {}
        pairedSocks.delete(cleanNum);
        reject(err);
      }
    };

    async function connectChild() {
      const pSock = makeWASocket({
        version,
        logger,
        auth: state,
        browser: Browsers.macOS('Safari'),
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
            await new Promise((r) => setTimeout(r, 2000));
            const rawCode = await pSock.requestPairingCode(cleanNum);
            const formattedCode = String(rawCode || '').replace(/[^A-Z0-9]/gi, '').match(/.{1,4}/g)?.join('-') || rawCode;
            if (!formattedCode) {
              throw new Error('Empty pairing code returned by WhatsApp.');
            }
            finishResolve(formattedCode);
          } catch (err) {
            codeRequested = false;
            console.error(`[PAIR +${cleanNum}] error:`, err?.message || err);
            finishReject(new Error(err?.message || 'Failed to request pairing code.'));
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
            const reasonMsg = lastDisconnect?.error?.message || `Disconnect code: ${statusCode || 'unknown'}`;
            finishReject(new Error(`Connection closed before pairing code (${reasonMsg}).`));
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
      --bg: #04070f;
      --card: rgba(13, 20, 36, 0.88);
      --input-bg: rgba(3, 7, 18, 0.84);
      --border: rgba(148, 163, 184, 0.16);
      --border-glow: rgba(16, 185, 129, 0.48);
      --text: #f8fafc;
      --muted: #94a3b8;
      --emerald: #10b981;
      --emerald-2: #34d399;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at 18% 12%, rgba(16, 185, 129, 0.18), transparent 42%),
        radial-gradient(circle at 82% 88%, rgba(139, 92, 246, 0.16), transparent 45%),
        var(--bg);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .wrap { width: 100%; max-width: 460px; }
    .card {
      background: var(--card);
      backdrop-filter: blur(18px);
      border: 1px solid var(--border);
      border-radius: 24px;
      padding: 30px 26px 24px;
      box-shadow: 0 30px 80px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }
    .top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .eyebrow {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--emerald-2);
      margin-bottom: 6px;
    }
    h1 {
      margin: 0;
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.025em;
      background: linear-gradient(120deg, #ffffff 15%, #6ee7b7 60%, #c4b5fd 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: rgba(16, 185, 129, 0.12);
      color: var(--emerald-2);
      border: 1px solid rgba(52, 211, 153, 0.28);
      white-space: nowrap;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--emerald-2);
      box-shadow: 0 0 12px var(--emerald-2);
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.55; transform: scale(0.85); }
    }
    .subtitle {
      margin: 10px 0 24px;
      font-size: 13.5px;
      line-height: 1.6;
      color: var(--muted);
    }
    .label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      color: #e2e8f0;
      margin-bottom: 8px;
    }
    input {
      width: 100%;
      padding: 14px 16px;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--input-bg);
      color: var(--text);
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.6px;
      outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    input::placeholder { color: #64748b; font-weight: 400; }
    input:focus {
      border-color: var(--border-glow);
      box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.15);
    }
    .helper { margin-top: 7px; font-size: 11.5px; color: #64748b; }
    .btn-main {
      width: 100%;
      margin-top: 18px;
      padding: 14px 18px;
      border: none;
      border-radius: 14px;
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      color: #02180e;
      font-size: 15px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 10px 25px rgba(16, 185, 129, 0.25);
      transition: transform 0.12s ease, filter 0.2s ease;
    }
    .btn-main:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
    .btn-main:disabled { opacity: 0.55; cursor: not-allowed; }
    .result-panel {
      margin-top: 20px;
      padding: 16px;
      border-radius: 16px;
      background: var(--input-bg);
      border: 1px solid var(--border);
      display: none;
    }
    .code-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 12px 0;
      padding: 12px 14px;
      border-radius: 12px;
      background: rgba(16, 185, 129, 0.09);
      border: 1px dashed rgba(52, 211, 153, 0.45);
    }
    .code-num {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 24px;
      font-weight: 800;
      letter-spacing: 3px;
      color: var(--emerald-2);
    }
    .btn-copy {
      padding: 8px 13px;
      border-radius: 9px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: rgba(30, 41, 59, 0.9);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .steps {
      margin: 10px 0 0;
      padding-left: 18px;
      color: var(--muted);
      font-size: 12.5px;
      line-height: 1.7;
    }
    .err-text { color: #f87171; font-size: 13.5px; font-weight: 600; word-break: break-word; }
    .ok-text { color: var(--emerald-2); font-size: 13.5px; font-weight: 600; }
    .loading-row { display: flex; align-items: center; gap: 10px; color: #cbd5e1; font-size: 13.5px; }
    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid rgba(148, 163, 184, 0.25);
      border-top-color: var(--emerald-2);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .footer {
      margin-top: 24px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      text-align: center;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #cbd5e1;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top-row">
        <div>
          <div class="eyebrow">Multi-Device Session Portal</div>
          <h1>Ghost XMD Pairing</h1>
        </div>
        <div class="badge"><span class="dot"></span><span id="statusLabel">Online</span></div>
      </div>

      <p class="subtitle">
        Enter your WhatsApp number with country code to generate a pairing code and link it to your bot.
      </p>

      <label class="label" for="phoneInput">WhatsApp Number</label>
      <input id="phoneInput" type="tel" inputmode="numeric" placeholder="919876543210" autocomplete="tel" />
      <div class="helper">Use country code without + (example: 91XXXXXXXXXX).</div>

      <button id="submitBtn" class="btn-main" type="button">Get Pairing Code</button>

      <div id="resultBox" class="result-panel"></div>

      <div class="footer">POWERED BY DEVA NAYAK</div>
    </div>
  </div>

  <script>
    const phoneInput = document.getElementById('phoneInput');
    const submitBtn = document.getElementById('submitBtn');
    const resultBox = document.getElementById('resultBox');
    const statusLabel = document.getElementById('statusLabel');

    async function syncStatus() {
      try {
        const res = await fetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        statusLabel.textContent = data.mainStatus || 'Online';
      } catch {}
    }

    window.copyCode = function(val) {
      navigator.clipboard?.writeText(val).then(() => {
        const btn = document.getElementById('copyBtn');
        if (btn) btn.textContent = 'Copied';
      }).catch(() => {});
    };

    async function handlePair() {
      const rawPhone = phoneInput.value.trim();
      resultBox.style.display = 'block';
      resultBox.innerHTML = '<div class="loading-row"><span class="spinner"></span><span>Generating pairing code... please wait.</span></div>';
      submitBtn.disabled = true;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 32000);

        const res = await fetch('/api/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: rawPhone }),
          signal: controller.signal
        });
        clearTimeout(timer);

        const data = await res.json();

        if (!res.ok) {
          resultBox.innerHTML = '<div class="err-text">❌ ' + (data.error || 'Could not generate pairing code.') + '</div>';
        } else if (data.code) {
          resultBox.innerHTML =
            '<div style="font-size:13px;color:#cbd5e1;">Number: <b>+' + data.phone + '</b></div>' +
            '<div class="code-strip">' +
              '<span class="code-num">' + data.code + '</span>' +
              '<button id="copyBtn" class="btn-copy" type="button" onclick="copyCode(\'' + data.code + '\')">Copy</button>' +
            '</div>' +
            '<ol class="steps">' +
              '<li>Open WhatsApp on your phone</li>' +
              '<li>Tap <b>Linked Devices</b> → <b>Link with phone number</b></li>' +
              '<li>Enter the pairing code above</li>' +
            '</ol>';
        } else {
          resultBox.innerHTML = '<div class="ok-text">✅ +' + data.phone + ' is already linked and active.</div>';
        }
      } catch (err) {
        const msg = err.name === 'AbortError' ? 'Request timed out. Please retry.' : err.message;
        resultBox.innerHTML = '<div class="err-text">❌ ' + msg + '</div>';
      } finally {
        submitBtn.disabled = false;
        syncStatus();
      }
    }

    submitBtn.addEventListener('click', handlePair);
    phoneInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handlePair();
    });

    syncStatus();
  </script>
</body>
</html>`);
  });

  app.post('/api/pair', async (req, res) => {
    try {
      const cleanNum = String(req.body?.phone || '').replace(/\D/g, '');
      if (!cleanNum || cleanNum.length < 7) {
        return res.status(400).json({
          error: 'Please enter a valid phone number with country code (e.g. 91XXXXXXXXXX).'
        });
      }

      const code = await startPairedSession(cleanNum);
      return res.json({ ok: true, phone: cleanNum, code });
    } catch (err) {
      console.error('[API /pair] failed:', err?.message || err);
      return res.status(500).json({ error: err?.message || 'Pairing failed.' });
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
      browser: Browsers.macOS('Safari'),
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
