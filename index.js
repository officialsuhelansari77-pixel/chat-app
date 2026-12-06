const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const dgram = require('dgram');
const readline = require('readline');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 10 * 1024 * 1024 // 10MB for photo sharing
});

const PORT = process.env.PORT || 41234;
const HOST = '0.0.0.0';

let hostName = 'Redbox';
const onlineWebUsers = new Map(); // socket.id -> username
const udpPeers = new Map(); // "ip:port" -> { address, port, name }
const chatHistory = []; // keeps last 100 messages/events
const MAX_HISTORY = 100;

function nowTime() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function emitOnlineUsers() {
  io.emit('users', Array.from(onlineWebUsers.values()));
}

function broadcastMessage(payload) {
  const fullPayload = {
    type: payload.type || 'chat',
    senderId: payload.senderId || null,
    name: payload.name || 'User',
    message: payload.message || '',
    image: payload.image || null,
    timestamp: payload.timestamp || nowTime()
  };

  chatHistory.push(fullPayload);
  if (chatHistory.length > MAX_HISTORY) {
    chatHistory.shift();
  }

  io.emit('message', fullPayload);

  const udpSummary = fullPayload.image
    ? { ...fullPayload, image: '[Photo shared]' }
    : fullPayload;
  const rawBuf = Buffer.from(JSON.stringify(udpSummary));

  for (const peer of udpPeers.values()) {
    try {
      udpServer.send(rawBuf, peer.port, peer.address);
    } catch (_) {}
  }

  if (fullPayload.type === 'system') {
    console.log(`\n[${fullPayload.timestamp}] [System] ${fullPayload.message}`);
  } else if (fullPayload.image) {
    console.log(`\n[${fullPayload.timestamp}] ${fullPayload.name} sent a photo${fullPayload.message ? ': ' + fullPayload.message : ''}`);
  } else {
    console.log(`\n[${fullPayload.timestamp}] ${fullPayload.name}: ${fullPayload.message}`);
  }

 if (rl && !rl.closed && process.stdin.isTTY && typeof rl.prompt === 'function') {
    try {
      rl.prompt(true);
    } catch (_) {}
  }
}

app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Offline Chat</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Arial, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      flex-direction: column;
      height: 100dvh;
    }
    header {
      padding: 12px 16px;
      background: #1e293b;
      border-bottom: 1px solid #334155;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .room-title { font-weight: bold; font-size: 16px; }
    .user-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .badge {
      background: #0f172a;
      border: 1px solid #475569;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      cursor: pointer;
    }
    .users-bar {
      padding: 8px 16px;
      background: #172033;
      border-bottom: 1px solid #283548;
      font-size: 12px;
      color: #cbd5e1;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
    }
    .user-chip {
      background: #1e293b;
      padding: 3px 8px;
      border-radius: 6px;
      border: 1px solid #334155;
    }
    #messages {
      list-style: none;
      margin: 0;
      padding: 14px 16px;
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .msg {
      max-width: 80%;
      padding: 9px 12px;
      border-radius: 12px;
      line-height: 1.35;
      word-wrap: break-word;
    }
    .msg.me {
      align-self: flex-end;
      background: #2563eb;
      color: #ffffff;
      border-bottom-right-radius: 4px;
    }
    .msg.other {
      align-self: flex-start;
      background: #1e293b;
      color: #f1f5f9;
      border: 1px solid #334155;
      border-bottom-left-radius: 4px;
    }
    .msg.sys {
      align-self: center;
      background: transparent;
      color: #94a3b8;
      font-size: 12px;
      font-style: italic;
      padding: 2px 8px;
    }
    .meta {
      font-size: 11px;
      opacity: 0.78;
      margin-bottom: 4px;
    }
    .msg img {
      display: block;
      max-width: 100%;
      max-height: 280px;
      border-radius: 8px;
      margin-top: 4px;
      background: #0f172a;
    }
    #typingBar {
      min-height: 20px;
      padding: 0 16px 6px;
      font-size: 12px;
      color: #93c5fd;
      font-style: italic;
    }
    form {
      display: flex;
      gap: 6px;
      padding: 10px 12px;
      background: #1e293b;
      border-top: 1px solid #334155;
      align-items: center;
    }
    input {
      flex: 1;
      min-width: 0;
      padding: 11px 12px;
      border-radius: 8px;
      border: 1px solid #475569;
      background: #0f172a;
      color: #fff;
      font-size: 15px;
    }
    button {
      padding: 10px 14px;
      border-radius: 8px;
      border: none;
      background: #2563eb;
      color: #fff;
      font-weight: bold;
      cursor: pointer;
    }
    button.secondary {
      background: #334155;
      font-weight: normal;
      padding: 6px 10px;
      font-size: 12px;
    }
    button.cam-btn {
      background: #0f766e;
      padding: 10px 12px;
      font-size: 15px;
    }
  </style>
</head>
<body>
  <header>
    <div class="room-title">Chat Room</div>
    <div class="user-controls">
      <button id="soundBtn" class="secondary" type="button">Sound: ON</button>
      <span id="myNameBadge" class="badge" title="Naam badalne ke liye click karein">PhoneUser</span>
      <button id="renameBtn" class="secondary" type="button">Edit Name</button>
    </div>
  </header>

  <div class="users-bar">
    <span>Online:</span>
    <div id="usersList"></div>
  </div>

  <ul id="messages"></ul>
  <div id="typingBar"></div>

  <form id="form">
    <input id="cameraInput" type="file" accept="image/*" capture="environment" style="display:none" />
    <button id="cameraBtn" class="cam-btn" type="button" title="Camera se photo lein">📷</button>
    <input id="input" autocomplete="off" placeholder="Message likhein..." />
    <button type="submit">Send</button>
  </form>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();
    let myName = localStorage.getItem("chat_name") || "PhoneUser";
    let soundEnabled = localStorage.getItem("chat_sound") !== "off";
    let typingTimeout = null;
    const typingUsers = new Set();

    const myNameBadge = document.getElementById("myNameBadge");
    const renameBtn = document.getElementById("renameBtn");
    const soundBtn = document.getElementById("soundBtn");
    const usersList = document.getElementById("usersList");
    const messages = document.getElementById("messages");
    const typingBar = document.getElementById("typingBar");
    const form = document.getElementById("form");
    const input = document.getElementById("input");
    const cameraBtn = document.getElementById("cameraBtn");
    const cameraInput = document.getElementById("cameraInput");

    function updateSoundBtn() {
      soundBtn.textContent = soundEnabled ? "Sound: ON" : "Sound: OFF";
    }
    updateSoundBtn();

    soundBtn.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      localStorage.setItem("chat_sound", soundEnabled ? "on" : "off");
      updateSoundBtn();
    });

    function playBeep() {
      if (!soundEnabled) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(740, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.17);
      } catch (_) {}
    }

    function setName(newName, notifyServer = true) {
      const clean = (newName || "").trim().slice(0, 24);
      if (!clean) return;
      myName = clean;
      localStorage.setItem("chat_name", myName);
      myNameBadge.textContent = myName;
      if (notifyServer) {
        socket.emit("set_name", myName);
      }
    }

    myNameBadge.textContent = myName;

    function askNewName() {
      const entered = prompt("Apna naya naam likhein:", myName);
      if (entered && entered.trim()) {
        setName(entered.trim(), true);
      }
    }

    renameBtn.addEventListener("click", askNewName);
    myNameBadge.addEventListener("click", askNewName);

    function renderTyping() {
      const others = Array.from(typingUsers).filter((u) => u !== myName);
      if (others.length === 0) {
        typingBar.textContent = "";
      } else if (others.length === 1) {
        typingBar.textContent = others[0] + " type kar raha hai...";
      } else {
        typingBar.textContent = others.join(", ") + " type kar rahe hain...";
      }
    }

    function appendMessage(data, allowSound = true) {
      const li = document.createElement("li");
      if (data.type === "system") {
        li.className = "msg sys";
        li.textContent = data.message;
      } else {
        const isMe = data.senderId === socket.id || (!data.senderId && data.name === myName);
        li.className = "msg " + (isMe ? "me" : "other");

        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = (isMe ? "You" : data.name) + (data.timestamp ? " • " + data.timestamp : "");
        li.appendChild(meta);

        if (data.message) {
          const body = document.createElement("div");
          body.textContent = data.message;
          li.appendChild(body);
        }

        if (data.image) {
          const img = document.createElement("img");
          img.src = data.image;
          img.alt = "Shared photo";
          li.appendChild(img);
        }

        if (allowSound && !isMe) {
          playBeep();
        }
      }
      messages.appendChild(li);
      messages.scrollTop = messages.scrollHeight;
    }

    socket.on("connect", () => {
      messages.innerHTML = "";
      socket.emit("join", myName);
    });

    socket.on("history", (items) => {
      messages.innerHTML = "";
      (items || []).forEach((item) => appendMessage(item, false));
    });

    socket.on("users", (users) => {
      usersList.innerHTML = "";
      (users || []).forEach((u) => {
        const chip = document.createElement("span");
        chip.className = "user-chip";
        chip.textContent = u === myName ? u + " (You)" : u;
        usersList.appendChild(chip);
      });
    });

    socket.on("typing", ({ name, isTyping }) => {
      if (!name) return;
      if (isTyping) typingUsers.add(name);
      else typingUsers.delete(name);
      renderTyping();
    });

    input.addEventListener("input", () => {
      socket.emit("typing", { name: myName, isTyping: true });
      clearTimeout(typingTimeout);
      typingTimeout = setTimeout(() => {
        socket.emit("typing", { name: myName, isTyping: false });
      }, 1200);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      socket.emit("chat", { name: myName, message: text });
      socket.emit("typing", { name: myName, isTyping: false });
      input.value = "";
    });

    cameraBtn.addEventListener("click", () => {
      cameraInput.click();
    });

    cameraInput.addEventListener("change", () => {
      const file = cameraInput.files && cameraInput.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          const maxDim = 900;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.72);
          socket.emit("chat", {
            name: myName,
            message: input.value.trim(),
            image: compressedDataUrl
          });
          input.value = "";
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
      cameraInput.value = "";
    });

    socket.on("message", (data) => {
      appendMessage(data, true);
    });
  </script>
</body>
</html>
  `);
});

io.on('connection', (socket) => {
  socket.emit('history', chatHistory);

  socket.on('join', (name) => {
    const cleanName = (typeof name === 'string' && name.trim())
      ? name.trim().slice(0, 24)
      : 'PhoneUser';
    onlineWebUsers.set(socket.id, cleanName);
    emitOnlineUsers();
    broadcastMessage({
      type: 'system',
      message: `${cleanName} joined the chat`
    });
  });

  socket.on('set_name', (newName) => {
    const cleanName = (typeof newName === 'string' && newName.trim())
      ? newName.trim().slice(0, 24)
      : null;
    if (!cleanName) return;
    const oldName = onlineWebUsers.get(socket.id) || 'PhoneUser';
    onlineWebUsers.set(socket.id, cleanName);
    emitOnlineUsers();
    broadcastMessage({
      type: 'system',
      message: `${oldName} is now known as ${cleanName}`
    });
  });

  socket.on('typing', ({ name, isTyping }) => {
    const senderName = onlineWebUsers.get(socket.id) || name || 'PhoneUser';
    socket.broadcast.emit('typing', { name: senderName, isTyping: Boolean(isTyping) });
  });

  socket.on('chat', (payload) => {
    const text = typeof payload === 'string'
      ? payload.trim()
      : (payload && payload.message ? String(payload.message).trim() : '');
    const image = payload && typeof payload.image === 'string' && payload.image.startsWith('data:image/')
      ? payload.image
      : null;

    if (!text && !image) return;
    const senderName = onlineWebUsers.get(socket.id) || (payload && payload.name) || 'PhoneUser';
    broadcastMessage({
      type: 'chat',
      senderId: socket.id,
      name: senderName,
      message: text,
      image
    });
  });

  socket.on('disconnect', () => {
    const leftName = onlineWebUsers.get(socket.id);
    if (leftName) {
      onlineWebUsers.delete(socket.id);
      emitOnlineUsers();
      broadcastMessage({
        type: 'system',
        message: `${leftName} left the chat`
      });
    }
  });
});

const udpServer = dgram.createSocket('udp4');

udpServer.on('error', (err) => {
  console.error(`UDP Server error:\n${err.stack}`);
});

udpServer.on('message', (msg, rinfo) => {
  const key = `${rinfo.address}:${rinfo.port}`;
  try {
    const data = JSON.parse(msg.toString());
    if (data.type === 'join') {
      const peerName = (data.name || 'UDPUser').toString().trim().slice(0, 24) || 'UDPUser';
      udpPeers.set(key, { address: rinfo.address, port: rinfo.port, name: peerName });
      broadcastMessage({
        type: 'system',
        message: `${peerName} joined via UDP`
      });
    } else if (data.type === 'chat' && data.message) {
      const peerName = (data.name || (udpPeers.get(key) && udpPeers.get(key).name) || 'UDPUser').toString().trim();
      udpPeers.set(key, { address: rinfo.address, port: rinfo.port, name: peerName });
      broadcastMessage({
        type: 'chat',
        name: peerName,
        message: String(data.message).trim()
      });
    }
  } catch (_) {
    broadcastMessage({
      type: 'chat',
      name: key,
      message: msg.toString().trim()
    });
  }
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function promptMessage() {
  rl.question('> ', (message) => {
    const trimmed = message.trim();
    if (trimmed) {
      broadcastMessage({
        type: 'chat',
        name: hostName,
        message: trimmed
      });
    }
    promptMessage();
  });
}

server.listen(PORT, HOST, () => {
  udpServer.bind(PORT, HOST, () => {
    console.log(`Chat Host running on ${HOST}:${PORT} (HTTP/WS + UDP)`);
    rl.question('Enter your name: ', (answer) => {
      hostName = (answer || '').trim() || 'Redbox';
      console.log(`Joined as "${hostName}". Type a message and press Enter.`);
      promptMessage();
    });
  });
});