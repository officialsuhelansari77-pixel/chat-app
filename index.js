const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const dgram = require('dgram');
const readline = require('readline');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 10 * 1024 * 1024, // 10MB for photo sharing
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
    second: '2-digit',
  });
}

function getOnlineList() {
  const webList = Array.from(onlineWebUsers.entries()).map(([id, name]) => ({
    id,
    name,
    type: 'web',
  }));
  const udpList = Array.from(udpPeers.entries()).map(([key, peer]) => ({
    id: key,
    name: peer.name || key,
    type: 'udp',
  }));
  return [...webList, ...udpList];
}

function emitOnlineUsers() {
  io.emit('online-users', getOnlineList());
}

function broadcastMessage(item) {
  const entry = {
    time: nowTime(),
    ...item,
  };
  chatHistory.push(entry);
  if (chatHistory.length > MAX_HISTORY) {
    chatHistory.shift();
  }
  io.emit('chat-message', entry);
}

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${hostName} - Chat & Video Call</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body {
      margin: 0;
      background: #0b1120;
      color: #f8fafc;
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    header {
      background: #111827;
      border-bottom: 1px solid #1f2937;
      padding: 12px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .brand { font-weight: 700; font-size: 16px; color: #38bdf8; }
    .user-controls { display: flex; gap: 8px; align-items: center; }
    input, button {
      border-radius: 8px;
      border: 1px solid #334155;
      padding: 8px 12px;
      font-size: 14px;
    }
    input { background: #0f172a; color: #fff; }
    button { background: #2563eb; color: #fff; border: none; cursor: pointer; font-weight: 600; }
    button:hover { opacity: 0.92; }

    .main-layout {
      display: flex;
      flex: 1;
      min-height: 0;
    }
    .sidebar {
      width: 250px;
      background: #0f172a;
      border-right: 1px solid #1e293b;
      padding: 12px;
      overflow-y: auto;
    }
    .sidebar h3 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; color: #94a3b8; }
    .user-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      padding: 8px;
      border-radius: 8px;
      background: #1e293b;
      margin-bottom: 8px;
      font-size: 13px;
    }
    .user-actions { display: flex; gap: 4px; }
    .btn-call { background: #16a34a; padding: 5px 8px; font-size: 12px; }
    .btn-kick { background: #dc2626; padding: 5px 8px; font-size: 12px; }

    .chat-pane {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    #messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .msg {
      background: #1e293b;
      padding: 10px 12px;
      border-radius: 10px;
      max-width: 75%;
      word-wrap: break-word;
    }
    .msg.system {
      background: transparent;
      color: #94a3b8;
      font-size: 12px;
      text-align: center;
      max-width: 100%;
    }
    .msg-meta { font-size: 11px; color: #94a3b8; margin-bottom: 4px; }
    .msg img { max-width: 240px; border-radius: 8px; margin-top: 6px; display: block; }

    .composer {
      display: flex;
      gap: 8px;
      padding: 12px;
      background: #111827;
      border-top: 1px solid #1f2937;
    }
    #msgInput { flex: 1; }

    /* Call Meta, Timer, Screen Share & Incoming Call Card */
    #call-meta-bar {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 14px;
    }
    #call-timer {
      background: #1e293b;
      padding: 3px 10px;
      border-radius: 999px;
      font-variant-numeric: tabular-nums;
      border: 1px solid #334155;
    }
    .btn-share { background: #0d9488; }
    .btn-share.active { background: #d97706; }

    #incoming-call-card {
      display: none;
      position: fixed;
      top: 18px;
      right: 18px;
      z-index: 10000;
      background: #0f172a;
      color: #fff;
      border: 1px solid #3b82f6;
      border-radius: 12px;
      padding: 14px 16px;
      min-width: 270px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    }
    .incoming-actions { display: flex; gap: 8px; margin-top: 12px; }
    .btn-accept {
      background: #16a34a;
      color: #fff;
      border: none;
      padding: 7px 14px;
      border-radius: 8px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-decline {
      background: #dc2626;
      color: #fff;
      border: none;
      padding: 7px 14px;
      border-radius: 8px;
      font-weight: 600;
      cursor: pointer;
    }

    #video-call-modal {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.95);
      z-index: 9999;
      flex-direction: column;
      justify-content: space-between;
      padding: 18px;
    }
    .call-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .videos-grid {
      flex: 1;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 14px;
      margin: 16px 0;
      align-items: center;
    }
    video {
      width: 100%;
      height: 100%;
      max-height: 70vh;
      background: #0f172a;
      border-radius: 12px;
      object-fit: cover;
    }
    .call-controls {
      display: flex;
      justify-content: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .ctrl-btn { padding: 10px 16px; border-radius: 10px; }
    .btn-hangup { background: #dc2626; }
  </style>
</head>
<body>
  <header>
    <div class="brand">${hostName}</div>
    <div class="user-controls">
      <input id="nameInput" type="text" placeholder="Your name" maxlength="24" />
      <button id="saveNameBtn" type="button">Join / Update</button>
    </div>
  </header>

  <div class="main-layout">
    <aside class="sidebar">
      <h3>Online Users</h3>
      <div id="usersList"></div>
    </aside>

    <section class="chat-pane">
      <div id="messages"></div>
      <form class="composer" id="chatForm">
        <input id="msgInput" type="text" placeholder="Type a message..." autocomplete="off" />
        <input id="photoInput" type="file" accept="image/*" />
        <button type="submit">Send</button>
      </form>
    </section>
  </div>

  <div id="incoming-call-card">
    <div id="incoming-caller-text" style="font-weight:600;font-size:14px;">Incoming Video Call</div>
    <div style="font-size:12px;color:#94a3b8;margin-top:3px;">Tap Accept to join call</div>
    <div class="incoming-actions">
      <button id="acceptCallBtn" class="btn-accept" type="button">Accept</button>
      <button id="declineCallBtn" class="btn-decline" type="button">Decline</button>
    </div>
  </div>

  <div id="video-call-modal">
    <div class="call-top">
      <div id="call-meta-bar">
        <span id="call-status">Connecting...</span>
        <span id="call-timer">00:00</span>
      </div>
    </div>
    <div class="videos-grid">
      <video id="remoteVideo" autoplay playsinline></video>
      <video id="localVideo" autoplay playsinline muted></video>
    </div>
    <div class="call-controls">
      <button id="toggleMicBtn" class="ctrl-btn" type="button">Mute</button>
      <button id="toggleCamBtn" class="ctrl-btn" type="button">Camera Off</button>
      <button id="shareScreenBtn" class="ctrl-btn btn-share" type="button">Share Screen</button>
      <button id="hangupBtn" class="ctrl-btn btn-hangup" type="button">Hang Up</button>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();
    const nameInput = document.getElementById('nameInput');
    const saveNameBtn = document.getElementById('saveNameBtn');
    const usersListEl = document.getElementById('usersList');
    const messagesEl = document.getElementById('messages');
    const chatForm = document.getElementById('chatForm');
    const msgInput = document.getElementById('msgInput');
    const photoInput = document.getElementById('photoInput');

    const callModalEl = document.getElementById('video-call-modal');
    const callStatusEl = document.getElementById('call-status');
    const localVideoEl = document.getElementById('localVideo');
    const remoteVideoEl = document.getElementById('remoteVideo');
    const toggleMicBtn = document.getElementById('toggleMicBtn');
    const toggleCamBtn = document.getElementById('toggleCamBtn');
    const hangupBtn = document.getElementById('hangupBtn');

    const incomingCardEl = document.getElementById('incoming-call-card');
    const incomingCallerTextEl = document.getElementById('incoming-caller-text');
    const acceptCallBtn = document.getElementById('acceptCallBtn');
    const declineCallBtn = document.getElementById('declineCallBtn');
    const callTimerEl = document.getElementById('call-timer');
    const shareScreenBtn = document.getElementById('shareScreenBtn');

    let myName = localStorage.getItem('chat_username') || '';
    if (myName) nameInput.value = myName;

    function getMyUsername() {
      const val = (nameInput.value || myName || 'WebUser').trim().slice(0, 24) || 'WebUser';
      myName = val;
      localStorage.setItem('chat_username', val);
      return val;
    }

    socket.on('connect', () => {
      socket.emit('join', getMyUsername());
    });

    saveNameBtn.onclick = () => {
      socket.emit('join', getMyUsername());
    };

    function appendMessage(item) {
      const div = document.createElement('div');
      if (item.type === 'system') {
        div.className = 'msg system';
        div.textContent = '[' + (item.time || '') + '] ' + (item.message || '');
      } else {
        div.className = 'msg';
        const meta = document.createElement('div');
        meta.className = 'msg-meta';
        meta.textContent = (item.sender || 'User') + ' • ' + (item.time || '');
        div.appendChild(meta);

        if (item.message) {
          const textNode = document.createElement('div');
          textNode.textContent = item.message;
          div.appendChild(textNode);
        }
        if (item.image) {
          const img = document.createElement('img');
          img.src = item.image;
          img.alt = 'Shared photo';
          div.appendChild(img);
        }
      }
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    socket.on('history', (items) => {
      messagesEl.innerHTML = '';
      if (Array.isArray(items)) {
        items.forEach(appendMessage);
      }
    });

    socket.on('chat-message', appendMessage);

    socket.on('kicked', () => {
      alert('You were removed from the chat.');
      location.reload();
    });

    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = msgInput.value.trim();
      const file = photoInput.files && photoInput.files[0];

      if (file) {
        const reader = new FileReader();
        reader.onload = () => {
          socket.emit('chat-message', {
            sender: getMyUsername(),
            message: text,
            image: reader.result,
          });
          msgInput.value = '';
          photoInput.value = '';
        };
        reader.readAsDataURL(file);
        return;
      }

      if (!text) return;
      socket.emit('chat-message', {
        sender: getMyUsername(),
        message: text,
      });
      msgInput.value = '';
    });

    let activePeerId = null;
    let peerConnection = null;
    let localStream = null;
    let micEnabled = true;
    let camEnabled = true;

    let pendingOfferPayload = null;
    let callTimerInterval = null;
    let callSeconds = 0;
    let screenStream = null;
    let isScreenSharing = false;
    let ringtoneInterval = null;
    let ringtoneCtx = null;

    const rtcConfig = {
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    };

    function startRingtone() {
      stopRingtone();
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        ringtoneCtx = new AudioCtx();
        const playTone = () => {
          if (!ringtoneCtx) return;
          const osc = ringtoneCtx.createOscillator();
          const gain = ringtoneCtx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(660, ringtoneCtx.currentTime);
          gain.gain.setValueAtTime(0.05, ringtoneCtx.currentTime);
          osc.connect(gain);
          gain.connect(ringtoneCtx.destination);
          osc.start();
          osc.stop(ringtoneCtx.currentTime + 0.22);
        };
        playTone();
        ringtoneInterval = setInterval(playTone, 1100);
      } catch (_) {}
    }

    function stopRingtone() {
      if (ringtoneInterval) {
        clearInterval(ringtoneInterval);
        ringtoneInterval = null;
      }
      if (ringtoneCtx) {
        ringtoneCtx.close().catch(() => {});
        ringtoneCtx = null;
      }
    }

    function startCallTimer() {
      stopCallTimer();
      callSeconds = 0;
      if (callTimerEl) callTimerEl.textContent = '00:00';
      callTimerInterval = setInterval(() => {
        callSeconds += 1;
        const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
        const secs = String(callSeconds % 60).padStart(2, '0');
        if (callTimerEl) callTimerEl.textContent = mins + ':' + secs;
      }, 1000);
    }

    function stopCallTimer() {
      if (callTimerInterval) {
        clearInterval(callTimerInterval);
        callTimerInterval = null;
      }
      callSeconds = 0;
      if (callTimerEl) callTimerEl.textContent = '00:00';
    }

    function hideIncomingCard() {
      pendingOfferPayload = null;
      stopRingtone();
      if (incomingCardEl) incomingCardEl.style.display = 'none';
    }

    async function ensureLocalMedia() {
      if (localStream) return localStream;
      localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      micEnabled = true;
      camEnabled = true;
      toggleMicBtn.textContent = 'Mute';
      toggleCamBtn.textContent = 'Camera Off';
      if (localVideoEl) localVideoEl.srcObject = localStream;
      return localStream;
    }

    function createPeer(targetId) {
      const pc = new RTCPeerConnection(rtcConfig);
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc-ice', { to: targetId, candidate: event.candidate });
        }
      };
      pc.ontrack = (event) => {
        if (event.streams && event.streams[0] && remoteVideoEl) {
          remoteVideoEl.srcObject = event.streams[0];
        }
      };
      return pc;
    }

    async function startCall(targetId, targetName) {
      if (!targetId || targetId === socket.id) return;
      if (activePeerId || peerConnection) {
        alert('Aap pehle se kisi call mein hain.');
        return;
      }
      try {
        activePeerId = targetId;
        callModalEl.style.display = 'flex';
        callStatusEl.textContent = 'Calling ' + (targetName || 'User') + '...';
        const stream = await ensureLocalMedia();
        peerConnection = createPeer(targetId);
        stream.getTracks().forEach((track) => peerConnection.addTrack(track, stream));

        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        socket.emit('webrtc-offer', {
          to: targetId,
          callerName: getMyUsername(),
          offer,
        });
      } catch (err) {
        alert('Camera/Mic access nahi mil paya: ' + (err.message || err));
        cleanupCall();
      }
    }

    socket.on('webrtc-offer', (payload) => {
      const { from, callerName } = payload || {};
      if (!from) return;

      if (activePeerId || peerConnection) {
        socket.emit('end-call', { to: from });
        return;
      }

      pendingOfferPayload = payload;
      if (incomingCallerTextEl) {
        incomingCallerTextEl.textContent = (callerName || 'Someone') + ' is calling...';
      }
      if (incomingCardEl) incomingCardEl.style.display = 'block';
      startRingtone();
    });

    if (declineCallBtn) {
      declineCallBtn.onclick = () => {
        const targetId = pendingOfferPayload && pendingOfferPayload.from;
        hideIncomingCard();
        if (targetId) {
          socket.emit('end-call', { to: targetId });
        }
      };
    }

    if (acceptCallBtn) {
      acceptCallBtn.onclick = async () => {
        const payload = pendingOfferPayload;
        hideIncomingCard();
        if (!payload) return;

        const { from, callerName, offer } = payload;
        try {
          activePeerId = from;
          callModalEl.style.display = 'flex';
          callStatusEl.textContent = 'In call with ' + (callerName || 'User');
          startCallTimer();

          const stream = await ensureLocalMedia();
          peerConnection = createPeer(from);
          stream.getTracks().forEach((track) => peerConnection.addTrack(track, stream));

          await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
          const answer = await peerConnection.createAnswer();
          await peerConnection.setLocalDescription(answer);

          socket.emit('webrtc-answer', {
            to: from,
            answer,
          });
        } catch (err) {
          alert('Call connect nahi ho paya: ' + (err.message || err));
          cleanupCall();
        }
      };
    }

    socket.on('webrtc-answer', async ({ answer }) => {
      if (!peerConnection || !answer) return;
      await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      callStatusEl.textContent = 'Connected';
      startCallTimer();
    });

    socket.on('webrtc-ice', async ({ candidate }) => {
      if (!peerConnection || !candidate) return;
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (_) {}
    });

    socket.on('end-call', () => {
      hideIncomingCard();
      stopCallTimer();
      activePeerId = null;
      if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
      }
      if (screenStream) {
        screenStream.getTracks().forEach((t) => t.stop());
        screenStream = null;
      }
      isScreenSharing = false;
      if (shareScreenBtn) {
        shareScreenBtn.textContent = 'Share Screen';
        shareScreenBtn.classList.remove('active');
      }
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
      }
      if (localVideoEl) localVideoEl.srcObject = null;
      if (remoteVideoEl) remoteVideoEl.srcObject = null;
      if (callModalEl) callModalEl.style.display = 'none';
    });

    toggleMicBtn.onclick = () => {
      if (!localStream) return;
      micEnabled = !micEnabled;
      localStream.getAudioTracks().forEach((t) => (t.enabled = micEnabled));
      toggleMicBtn.textContent = micEnabled ? 'Mute' : 'Unmute';
    };

    toggleCamBtn.onclick = () => {
      if (!localStream) return;
      camEnabled = !camEnabled;
      localStream.getVideoTracks().forEach((t) => (t.enabled = camEnabled));
      toggleCamBtn.textContent = camEnabled ? 'Camera Off' : 'Camera On';
    };

    async function stopScreenShare() {
      if (screenStream) {
        screenStream.getTracks().forEach((track) => track.stop());
        screenStream = null;
      }
      if (peerConnection && localStream) {
        const camTrack = localStream.getVideoTracks()[0];
        const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender && camTrack) {
          await sender.replaceTrack(camTrack);
        }
        if (localVideoEl) localVideoEl.srcObject = localStream;
      }
      isScreenSharing = false;
      if (shareScreenBtn) {
        shareScreenBtn.textContent = 'Share Screen';
        shareScreenBtn.classList.remove('active');
      }
    }

    if (shareScreenBtn) {
      shareScreenBtn.onclick = async () => {
        if (!peerConnection) return;
        try {
          if (!isScreenSharing) {
            screenStream = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: false,
            });
            const screenTrack = screenStream.getVideoTracks()[0];
            const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
            if (sender && screenTrack) {
              await sender.replaceTrack(screenTrack);
            }
            if (localVideoEl) localVideoEl.srcObject = screenStream;
            isScreenSharing = true;
            shareScreenBtn.textContent = 'Stop Share';
            shareScreenBtn.classList.add('active');

            screenTrack.onended = () => {
              stopScreenShare();
            };
          } else {
            await stopScreenShare();
          }
        } catch (err) {
          console.error('Screen share error:', err);
        }
      };
    }

    function cleanupCall() {
      hideIncomingCard();
      stopCallTimer();

      if (screenStream) {
        screenStream.getTracks().forEach((track) => track.stop());
        screenStream = null;
      }
      isScreenSharing = false;
      if (shareScreenBtn) {
        shareScreenBtn.textContent = 'Share Screen';
        shareScreenBtn.classList.remove('active');
      }

      if (activePeerId) {
        socket.emit('end-call', { to: activePeerId });
        activePeerId = null;
      }

      if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
      }

      if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
        localStream = null;
      }

      if (localVideoEl) localVideoEl.srcObject = null;
      if (remoteVideoEl) remoteVideoEl.srcObject = null;
      if (callModalEl) callModalEl.style.display = 'none';
    }

    if (hangupBtn) {
      hangupBtn.onclick = cleanupCall;
    }

    socket.on('online-users', (users) => {
      usersListEl.innerHTML = '';
      if (!Array.isArray(users)) return;
      users.forEach((u) => {
        if (u.id === socket.id) return;
        const row = document.createElement('div');
        row.className = 'user-item';

        const label = document.createElement('span');
        label.textContent = u.name || u.id;
        row.appendChild(label);

        const actions = document.createElement('div');
        actions.className = 'user-actions';

        if (u.type === 'web') {
          const callBtn = document.createElement('button');
          callBtn.className = 'btn-call';
          callBtn.type = 'button';
          callBtn.textContent = 'Call';
          callBtn.onclick = () => startCall(u.id, u.name);
          actions.appendChild(callBtn);
        }

        const kickBtn = document.createElement('button');
        kickBtn.className = 'btn-kick';
        kickBtn.type = 'button';
        kickBtn.textContent = 'Kick';
        kickBtn.onclick = () => socket.emit('kick-user', u.id);
        actions.appendChild(kickBtn);

        row.appendChild(actions);
        usersListEl.appendChild(row);
      });
    });
  </script>
</body>
</html>`);
});

io.on('connection', (socket) => {
  socket.emit('history', chatHistory);

  socket.on('join', (name) => {
    const cleanName =
      typeof name === 'string' && name.trim() ? name.trim().slice(0, 24) : 'WebUser';
    const previousName = onlineWebUsers.get(socket.id);
    onlineWebUsers.set(socket.id, cleanName);
    emitOnlineUsers();

    if (!previousName) {
      broadcastMessage({
        type: 'system',
        message: `${cleanName} joined the chat`,
      });
    } else if (previousName !== cleanName) {
      broadcastMessage({
        type: 'system',
        message: `${previousName} is now ${cleanName}`,
      });
    }
  });

  socket.on('chat-message', (data) => {
    const sender =
      onlineWebUsers.get(socket.id) ||
      (data && typeof data.sender === 'string' && data.sender.trim()) ||
      'WebUser';
    const message = data && typeof data.message === 'string' ? data.message.trim() : '';
    const image = data && typeof data.image === 'string' ? data.image : '';
    if (!message && !image) return;

    broadcastMessage({
      type: 'chat',
      sender,
      message,
      image,
    });
  });

  socket.on('kick-user', (targetId) => {
    if (!targetId) return;
    if (udpPeers.has(targetId)) {
      const peer = udpPeers.get(targetId);
      udpPeers.delete(targetId);
      emitOnlineUsers();
      broadcastMessage({
        type: 'system',
        message: `${peer.name || targetId} was removed`,
      });
      return;
    }
    const targetSocket = io.sockets.sockets.get(targetId);
    if (targetSocket) {
      const targetName = onlineWebUsers.get(targetId) || 'User';
      targetSocket.emit('kicked');
      onlineWebUsers.delete(targetId);
      emitOnlineUsers();
      broadcastMessage({
        type: 'system',
        message: `${targetName} was removed`,
      });
      targetSocket.disconnect(true);
    }
  });

  socket.on('webrtc-offer', ({ to, callerName, offer }) => {
    if (!to || !offer) return;
    io.to(to).emit('webrtc-offer', {
      from: socket.id,
      callerName: callerName || onlineWebUsers.get(socket.id) || 'Someone',
      offer,
    });
  });

  socket.on('webrtc-answer', ({ to, answer }) => {
    if (!to || !answer) return;
    io.to(to).emit('webrtc-answer', {
      from: socket.id,
      answer,
    });
  });

  socket.on('webrtc-ice', ({ to, candidate }) => {
    if (!to || !candidate) return;
    io.to(to).emit('webrtc-ice', {
      from: socket.id,
      candidate,
    });
  });

  socket.on('end-call', ({ to }) => {
    if (!to) return;
    io.to(to).emit('end-call', { from: socket.id });
  });

  socket.on('disconnect', () => {
    const leftName = onlineWebUsers.get(socket.id);
    if (leftName) {
      onlineWebUsers.delete(socket.id);
      emitOnlineUsers();
      broadcastMessage({
        type: 'system',
        message: `${leftName} left the chat`,
      });
    }
  });
});

// Optional local UDP discovery/peer listener
const udpSocket = dgram.createSocket('udp4');
udpSocket.on('message', (msg, rinfo) => {
  try {
    const parsed = JSON.parse(msg.toString());
    if (parsed && parsed.type === 'announce') {
      const key = `${rinfo.address}:${parsed.port || rinfo.port}`;
      udpPeers.set(key, {
        address: rinfo.address,
        port: parsed.port || rinfo.port,
        name: parsed.name || key,
      });
      emitOnlineUsers();
    }
  } catch (_) {}
});
udpSocket.on('error', () => {});
udpSocket.bind(0);

server.listen(PORT, HOST, () => {
  console.log(`${hostName} server running on http://${HOST}:${PORT}`);
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  broadcastMessage({
    type: 'chat',
    sender: hostName,
    message: trimmed,
  });
});