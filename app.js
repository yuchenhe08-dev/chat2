const socket = io();
const $ = id => document.getElementById(id);
const messagesEl = $("messages");
let adminLoggedIn = false;
let muted = false;
let unread = 0;
let voiceActive = false;
let localStream = null;
const peers = new Map();
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
let myName = localStorage.getItem("chatNickname") || "访客";
$("nickname").value = myName;
socket.emit("user:hello", myName);

function setFavicon(hasUnread) {
  const svg = hasUnread
    ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#718ce2"/><path d="M15 39a14 14 0 0 1 4-27 18 18 0 0 1 34 8 11 11 0 0 1-2 22H18z" fill="white"/><circle cx="49" cy="15" r="13" fill="#f04452" stroke="white" stroke-width="3"/></svg>'
    : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#718ce2"/><path d="M15 39a14 14 0 0 1 4-27 18 18 0 0 1 34 8 11 11 0 0 1-2 22H18z" fill="white"/></svg>';
  $("favicon").href = "data:image/svg+xml," + encodeURIComponent(svg);
}
function updateUnread() {
  document.title = unread ? `(${unread}) 软软聊天室` : "软软聊天室";
  setFavicon(unread > 0);
}
function requestNotifications() {
  if (!("Notification" in window)) return;
  Notification.requestPermission().then(permission => {
    $("status").textContent = permission === "granted" ? "浏览器通知已开启" : "未允许浏览器通知";
  });
}
$("notifyBtn").onclick = requestNotifications;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { unread = 0; updateUnread(); }
});
window.addEventListener("focus", () => { unread = 0; updateUnread(); });

$("saveName").onclick = () => {
  myName = $("nickname").value.trim().slice(0,24) || "访客";
  $("nickname").value = myName;
  localStorage.setItem("chatNickname", myName);
  socket.emit("user:hello", myName);
  $("status").textContent = "昵称已保存";
};

function addMessage(m, isNew = false) {
  const empty = messagesEl.querySelector(".welcome");
  if (empty) empty.remove();
  const wrap = document.createElement("div");
  wrap.className = "bubble" + (m.nickname === myName ? " mine" : "");
  const meta = document.createElement("div");
  meta.className = "meta";
  meta.textContent = m.nickname || "访客";
  const body = document.createElement("div");
  body.className = "body";
  if (m.content) body.textContent = m.content;
  if (m.image) {
    const img = document.createElement("img");
    img.src = m.image; img.alt = "聊天图片"; img.loading = "lazy";
    body.appendChild(img);
  }
  const time = document.createElement("div");
  time.className = "time"; time.textContent = new Date(m.time || Date.now()).toLocaleString();
  wrap.append(meta, body, time); messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;

  if (isNew && m.nickname !== myName) {
    if (document.hidden || !document.hasFocus()) {
      unread++; updateUnread();
      if ("Notification" in window && Notification.permission === "granted") {
        const note = new Notification(`${m.nickname} 发来新消息`, { body: m.content || "发送了一张图片", tag: m.id });
        note.onclick = () => { window.focus(); note.close(); };
      }
    }
  }
}
socket.on("history", list => {
  messagesEl.innerHTML = "";
  if (!list.length) {
    const w = document.createElement("div"); w.className = "welcome"; w.textContent = "欢迎来到聊天室 ☁️"; messagesEl.appendChild(w);
  } else list.forEach(m => addMessage(m, false));
});
socket.on("chat:new", m => addMessage(m, true));
socket.on("chat:error", data => { $("status").textContent = data.message; });
socket.on("user:muted", data => { muted = true; $("status").textContent = data.minutes ? `你已被禁言 ${data.minutes} 分钟` : "你已被管理员禁言"; });
socket.on("user:unmuted", () => { muted = false; $("status").textContent = "禁言已解除"; });
socket.on("admin:action-result", result => { $("adminStatus").textContent = result.message; });
socket.on("admin:poke", data => {
  const n = document.createElement("div"); n.className = "welcome";
  n.textContent = "👉 " + (data.target === "所有人" ? "管理员戳了戳所有人" : "管理员戳了戳 " + data.target);
  messagesEl.appendChild(n); messagesEl.scrollTop = messagesEl.scrollHeight;
});
function send() {
  const content = $("messageInput").value.trim();
  if (!content) return;
  if (muted) { $("status").textContent = "你已被禁言"; return; }
  socket.emit("chat:send", { nickname: myName, content });
  $("messageInput").value = "";
}
$("sendBtn").onclick = send;
$("messageInput").addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
});
$("emojiBtn").onclick = () => $("emojiPanel").classList.toggle("hidden");
$("emojiPanel").onclick = e => {
  const emoji = e.target.textContent.trim(); if (emoji) $("messageInput").value += emoji;
  $("messageInput").focus();
};
$("imageInput").onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  if (muted) { $("status").textContent = "你已被禁言，不能发送图片"; e.target.value = ""; return; }
  $("status").textContent = "正在上传图片…";
  const form = new FormData(); form.append("image", file);
  try {
    const res = await fetch("/upload", { method: "POST", body: form });
    const result = await res.json(); if (!res.ok) throw new Error(result.error || "上传失败");
    socket.emit("chat:send", { nickname: myName, image: result.url });
    $("status").textContent = "图片已发送";
  } catch (err) { $("status").textContent = err.message; }
  e.target.value = "";
};
$("adminBtn").onclick = () => $("adminModal").classList.remove("hidden");
$("closeAdmin").onclick = () => $("adminModal").classList.add("hidden");
$("adminLogin").onclick = () => socket.emit("admin:login", $("adminPassword").value);
socket.on("admin:result", result => {
  adminLoggedIn = result.ok; $("adminStatus").textContent = result.message;
  $("pokeBtn").disabled = $("muteBtn").disabled = $("unmuteBtn").disabled = !result.ok;
});
$("pokeBtn").onclick = () => {
  if (!adminLoggedIn) return;
  socket.emit("admin:poke", { target: $("pokeTarget").value.trim() || "所有人" });
  $("adminStatus").textContent = "戳一戳已发送";
};
$("muteBtn").onclick = () => socket.emit("admin:mute", {
  nickname: $("muteName").value.trim(), minutes: Number($("muteMinutes").value) || 0
});
$("unmuteBtn").onclick = () => socket.emit("admin:unmute", { nickname: $("muteName").value.trim() });

// Mesh WebRTC voice chat. Browser microphone permission is required; TURN may be needed on restrictive networks.
function makePeer(id, nickname, initiator) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(rtcConfig);
  peers.set(id, pc);
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  pc.onicecandidate = e => { if (e.candidate) socket.emit("voice:ice", { to: id, data: e.candidate }); };
  pc.ontrack = e => {
    let audio = document.getElementById("audio-" + id);
    if (!audio) { audio = document.createElement("audio"); audio.id = "audio-" + id; audio.autoplay = true; document.body.appendChild(audio); }
    audio.srcObject = e.streams[0];
  };
  pc.onconnectionstatechange = () => {
    if (["failed","closed","disconnected"].includes(pc.connectionState)) dropPeer(id);
  };
  if (initiator) pc.createOffer().then(offer => pc.setLocalDescription(offer))
    .then(() => socket.emit("voice:offer", { to: id, data: pc.localDescription }))
    .catch(err => console.error("WebRTC offer:", err));
  return pc;
}
function dropPeer(id) {
  const pc = peers.get(id); if (pc) pc.close();
  peers.delete(id);
  const audio = document.getElementById("audio-" + id); if (audio) audio.remove();
}
socket.on("voice:peers", list => list.forEach(p => makePeer(p.id, p.nickname, true)));
socket.on("voice:user-joined", p => { if (voiceActive) makePeer(p.id, p.nickname, true); });
socket.on("voice:user-left", p => dropPeer(p.id));
socket.on("voice:offer", async p => {
  if (!voiceActive) return;
  const pc = makePeer(p.from, "成员", false);
  await pc.setRemoteDescription(new RTCSessionDescription(p.data));
  const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
  socket.emit("voice:answer", { to: p.from, data: pc.localDescription });
});
socket.on("voice:answer", async p => {
  const pc = peers.get(p.from); if (pc) await pc.setRemoteDescription(new RTCSessionDescription(p.data));
});
socket.on("voice:ice", async p => {
  const pc = peers.get(p.from); if (pc && p.data) { try { await pc.addIceCandidate(new RTCIceCandidate(p.data)); } catch (_) {} }
});
$("voiceBtn").onclick = async () => {
  if (voiceActive) {
    voiceActive = false; socket.emit("voice:leave");
    peers.forEach(pc => pc.close()); peers.clear();
    document.querySelectorAll("audio[id^=audio-]").forEach(a => a.remove());
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    localStream = null; $("voiceBtn").textContent = "🎙️"; $("voiceStatus").textContent = "语音未连接";
    return;
  }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    voiceActive = true; socket.emit("voice:join");
    $("voiceBtn").textContent = "📴"; $("voiceStatus").textContent = "语音通话中 · 点击挂断";
  } catch (err) {
    $("voiceStatus").textContent = "无法开启麦克风：" + (err.message || "请检查权限");
  }
};
window.addEventListener("beforeunload", () => { if (voiceActive) socket.emit("voice:leave"); });
updateUnread();
