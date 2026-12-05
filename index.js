const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { number, botName, prefix: P, autoStatusSeen } = require('./config');

const NUM = String(number).replace(/\D/g, '');
const T0 = Date.now();
global.botStartTime = T0;

const PAIR_BASE_DIR = path.join(__dirname, 'pair-sessions');
if (!fs.existsSync(PAIR_BASE_DIR)) fs.mkdirSync(PAIR_BASE_DIR, { recursive: true });

const pairedSocks = new Map();

const logger = pino({ level: 'silent' });
let tries = 0;

const platform = process.platform;

const cmds = {
  async ping(sock, jid, msg) {
    const started = Date.now();

    const sent = await sock.sendMessage(jid, {
      text: '🏓 _Checking..._'
    }, { quoted: msg });

    const ms = Date.now() - started;

    const text = `🏓 Pong!
⏱️ *_GHOST XMD BOT Sᴘᴇᴇᴅ: ${ms} Mꜱ_*`;

    await sock.sendMessage(jid, {
      text,
      edit: sent.key
    });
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

    await sock.sendMessage(jid, {
      text: `I'm here and ready 🚀\nUptime : ${uptime}`
    }, { quoted: msg });
  },

  async pair(sock, jid, msg, args) {
    const rawInput = args.join(' ').trim();
    const targetNum = rawInput.replace(/\D/g, '');

    if (!targetNum || targetNum.length < 7) {
      return sock.sendMessage(jid, {
        text: `╭━━〔 ⚠️ *PAIRING ALERT* 〕━━╮
┃ कृपया *ᴄᴏᴜɴᴛʀʏ ᴄᴏᴅᴇ* के साथ
┃ नंबर भेजें।
┣━━━━━━━━━━━━━━━━━━━━┫
┃ 📌 *उदाहरण:*
┃ • *${P}pair 91XXXXXXXXXX*
╰──────────────────╯`
      }, { quoted: msg });
    }

    const waitMsg = await sock.sendMessage(jid, {
      text: `🔐 *+${targetNum}* 𝙠𝙚 𝙡𝙞𝙮𝙚 𝙥𝙖𝙞𝙧𝙞𝙣𝙜 𝙘𝙤𝙙𝙚 𝙜𝙚𝙣𝙚𝙧𝙖𝙩𝙚 𝙝𝙤 𝙧𝙖𝙝𝙖 𝙝𝙖𝙞...`
    }, { quoted: msg });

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

      await sock.sendMessage(jid, {
        text: replyText,
        edit: waitMsg.key
      });
    } catch (err) {
      await sock.sendMessage(jid, {
        text: `❌ Pairing code generate nahi ho paya: ${err.message}`,
        edit: waitMsg.key
      });
    }
  },

  async menu(sock, jid, msg) {
    const pushName = msg.pushName || 'User';

    const text = `
╭─❏ 👻 *GHOST XMD BOT* ❏─⊷
┃ 🖥️ *RYZEN 9 ENGINE v4.1* ┃    
╰━━━━━━━━━━━━━━━━━━──⊷
╭━━〔❏━ *sʏsᴛᴇᴍ ɪɴꜰo* ━❏〕━━⊷
┃ 🛡️ *Owner* ➜ *DEVA-NAYAK*
┃ 👤 *ᴜsᴇʀ* ➜  ${pushName}
┃ 💻 *Pʟᴀᴛꜰᴏʀᴍ* ➜ Kali Linux
┃ 🔑 *ᴘʀᴇꜰɪx* ➜ [ . ]
╰━━━━━━━━━━━━━━━━━─⊷
╭───❏ *🌐 Gᴇɴᴇʀᴀʟ* ❏──⊷
┃ • .ᴍᴇɴᴜ  ┃ • ➢  ┃★┃
┃ • .ᴩɪɴɢ  ┃ • ➢   ┃★┃
┃ • .ᴀʟɪᴠᴇ  ┃ • ➢  ┃★┃
┃ • .ᴘᴀɪʀ   ┃ • ➢  ┃★┃
╰━━━━━━━━━━━━━━━━━─⊷
┃https://wa.me/916260021735
╰━💻 *Cᴏᴅᴇᴅ ʙʏ : ᴅᴇᴠᴀ*❤️───⊷
`;
    await sock.sendMessage(jid, { text }, { quoted: msg });
  }
};

function attachMessageHandler(targetSock) {
  targetSock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    const seen = [];

    for (const m of messages) {
      if (!m.message) continue;
      const jid = m.key.remoteJid;

      if (jid === 'status@broadcast') {
        if (autoStatusSeen && !m.key.fromMe) seen.push(m.key);
        continue;
      }

      const t = m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.videoMessage?.caption || '';

      if (!t.startsWith(P)) continue;

      const parts = t.slice(P.length).trim().split(/\s+/);
      const cmdName = (parts.shift() || '').toLowerCase();
      const c = cmds[cmdName];
      if (c) c(targetSock, jid, m, parts).catch(e => console.error('Cmd error:', e.message));
    }

    if (seen.length) targetSock.readMessages(seen).catch(() => {});
  });
}

async function startPairedSession(targetNum, notifyJid = null, mainSock = null) {
  const cleanNum = String(targetNum || '').replace(/\D/g, '');
  if (!cleanNum || cleanNum.length < 7) {
    throw new Error('Invalid phone number. Include country code without + (e.g. 91XXXXXXXXXX).');
  }

  if (pairedSocks.has(cleanNum)) {
    const existing = pairedSocks.get(cleanNum);
    try { existing.ws?.close(); } catch {}
    pairedSocks.delete(cleanNum);
  }

  const sessionDir = path.join(PAIR_BASE_DIR, cleanNum);
  if (!fs.existsSync(sessionDir)) fs.mkdirSync(sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  const { version } = await fetchLatestBaileysVersion();

  return new Promise((resolve, reject) => {
    let settled = false;
    let codeRequested = false;
    let reconnectTries = 0;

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
            await mainSock.sendMessage(notifyJid, {
              text: `✅ *+${cleanNum}* successfully connected to *${botName}*!`
            }).catch(() => {});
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
            setTimeout(connectChild, Math.min(2000 * ++reconnectTries, 10000));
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
  const dirs = fs.readdirSync(PAIR_BASE_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  for (const num of dirs) {
    const credsPath = path.join(PAIR_BASE_DIR, num, 'creds.json');
    if (fs.existsSync(credsPath)) {
      startPairedSession(num, null, mainSock).catch((e) => {
        console.error(`Failed to restore session +${num}:`, e.message);
      });
    }
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('./Deva-session');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version, logger, auth: state,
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
      if (lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut)
        return console.log('❌ Logged out. Delete "Deva-session" folder and restart.');
      setTimeout(start, Math.min(2000 * ++tries, 10000));
    }
  });
}

start();
