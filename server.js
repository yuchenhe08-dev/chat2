const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 8e6 });
const ROOT = __dirname;
const MESSAGE_FILE = path.join(ROOT, "message.json");
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));

const ADMIN_SALT = "soft-chat-admin-2026";
const ADMIN_HASH = "4GG0NpUCsdybQjHTemjkJYWk/my6xz1mHNWox3GQVf2sMD/jvmogrQvFzmeKBX2qs8lS+tmKLTnKHDR11iaxWg==";
function checkAdminPassword(password) {
  const actual = crypto.scryptSync(String(password || ""), ADMIN_SALT, 64);
  const expected = Buffer.from(ADMIN_HASH, "base64");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

let messages = [];
try {
  const parsed = JSON.parse(fs.readFileSync(MESSAGE_FILE, "utf8"));
  if (Array.isArray(parsed)) messages = parsed.slice(-1000);
} catch (_) { fs.writeFileSync(MESSAGE_FILE, "[]\n"); }

let saveQueue = Promise.resolve();
function saveMessages() {
  const snapshot = JSON.stringify(messages.slice(-1000), null, 2);
  saveQueue = saveQueue.then(() => fs.promises.writeFile(MESSAGE_FILE, snapshot));
  return saveQueue;
}

const allowedTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ROOT),
  filename: (_req, file, cb) => {
    const ext = ({ "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp" })[file.mimetype] || ".img";
    cb(null, "img-" + crypto.randomBytes(16).toString("hex") + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, allowedTypes.has(file.mimetype))
});

app.get("/", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.get("/style.css", (_req, res) => res.sendFile(path.join(ROOT, "style.css")));
app.get("/app.js", (_req, res) => res.sendFile(path.join(ROOT, "app.js")));
app.get("/favicon.svg", (_req, res) => res.sendFile(path.join(ROOT, "favicon.svg")));
app.get("/img-:name", (req, res) => {
  const name = "img-" + req.params.name;
  if (!/^img-[a-f0-9]{32}\.(jpg|png|gif|webp)$/.test(name)) return res.sendStatus(404);
  res.sendFile(path.join(ROOT, name));
});
app.get("/health", (_req, res) => res.json({ ok: true }));

app.post("/upload", (req, res) => {
  upload.single("image")(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "图片不能超过 5MB" : "图片上传失败" });
    if (!req.file) return res.status(400).json({ error: "只支持 JPG、PNG、GIF、WebP 图片" });
    res.json({ url: "/" + req.file.filename });
  });
});

const mutedUsers = new Map(); // socket id -> expiry timestamp (0 means indefinite)
const onlineUsers = new Map(); // socket id -> nickname

io.on("connection", socket => {
  socket.emit("history", messages.slice(-300));
  socket.data.isAdmin = false;
  socket.data.nickname = "访客";
  socket.emit("voice:peers", [...onlineUsers.entries()].map(([id, nickname]) => ({ id, nickname })));
  socket.broadcast.emit("user:online", { id: socket.id, nickname: "访客" });

  socket.on("user:hello", nickname => {
    const safeName = String(nickname || "访客").trim().slice(0, 24) || "访客";
    socket.data.nickname = safeName;
    onlineUsers.set(socket.id, safeName);
    io.emit("users:update", [...onlineUsers.entries()].map(([id, name]) => ({ id, nickname: name })));
  });

  socket.on("chat:send", async data => {
    const mutedUntil = mutedUsers.get(socket.id);
    if (mutedUntil && (mutedUntil === 0 || mutedUntil > Date.now())) {
      socket.emit("chat:error", { message: "你已被禁言，暂时不能发送消息。" });
      return;
    }
    if (mutedUntil && mutedUntil <= Date.now()) mutedUsers.delete(socket.id);
    const nickname = String(data && data.nickname || socket.data.nickname || "访客").trim().slice(0, 24) || "访客";
    const content = String(data && data.content || "").trim().slice(0, 2000);
    const image = String(data && data.image || "");
    if (!content && !/^\/img-[a-f0-9]{32}\.(jpg|png|gif|webp)$/.test(image)) return;
    const message = { id: crypto.randomUUID(), nickname, content, image: image || null, time: new Date().toISOString() };
    messages.push(message);
    messages = messages.slice(-1000);
    try { await saveMessages(); } catch (e) { console.error("保存消息失败:", e); }
    io.emit("chat:new", message);
  });

  socket.on("admin:login", password => {
    const ok = checkAdminPassword(password);
    socket.data.isAdmin = ok;
    socket.emit("admin:result", { ok, message: ok ? "管理员登录成功" : "密码错误" });
  });

  socket.on("admin:mute", data => {
    if (!socket.data.isAdmin) return;
    const targetName = String(data && data.nickname || "").trim();
    const duration = Math.max(0, Math.min(Number(data && data.minutes) || 0, 10080));
    const target = [...onlineUsers.entries()].find(([id, name]) => name === targetName && id !== socket.id);
    if (!target) {
      socket.emit("admin:action-result", { ok: false, message: "找不到该在线昵称（请确认昵称完全一致）" });
      return;
    }
    mutedUsers.set(target[0], duration ? Date.now() + duration * 60000 : 0);
    io.to(target[0]).emit("user:muted", { minutes: duration });
    socket.emit("admin:action-result", { ok: true, message: duration ? `已禁言 ${targetName} ${duration} 分钟` : `已永久禁言 ${targetName}（本次在线期间）` });
  });

  socket.on("admin:unmute", data => {
    if (!socket.data.isAdmin) return;
    const targetName = String(data && data.nickname || "").trim();
    const target = [...onlineUsers.entries()].find(([id, name]) => name === targetName);
    if (!target) return socket.emit("admin:action-result", { ok: false, message: "找不到该在线昵称" });
    mutedUsers.delete(target[0]);
    io.to(target[0]).emit("user:unmuted");
    socket.emit("admin:action-result", { ok: true, message: `已解除 ${targetName} 的禁言` });
  });

  // WebRTC signaling: audio streams are peer-to-peer; server only relays signaling.
  socket.on("voice:join", () => {
    socket.data.inVoice = true;
    const peers = [...io.sockets.sockets.values()]
      .filter(s => s.id !== socket.id && s.data.inVoice)
      .map(s => ({ id: s.id, nickname: s.data.nickname }));
    socket.emit("voice:peers", peers);
    socket.broadcast.emit("voice:user-joined", { id: socket.id, nickname: socket.data.nickname });
  });
  socket.on("voice:leave", () => {
    socket.data.inVoice = false;
    socket.broadcast.emit("voice:user-left", { id: socket.id });
  });
  for (const event of ["voice:offer", "voice:answer", "voice:ice"]) {
    socket.on(event, payload => {
      if (!payload || typeof payload.to !== "string") return;
      io.to(payload.to).emit(event, { from: socket.id, data: payload.data });
    });
  }

  socket.on("admin:poke", data => {
    if (!socket.data.isAdmin) return;
    const target = String(data && data.target || "所有人").trim().slice(0, 24) || "所有人";
    io.emit("admin:poke", { target, time: new Date().toISOString() });
  });

  socket.on("disconnect", () => {
    onlineUsers.delete(socket.id);
    socket.broadcast.emit("voice:user-left", { id: socket.id });
    io.emit("users:update", [...onlineUsers.entries()].map(([id, name]) => ({ id, nickname: name })));
  });
});

server.listen(PORT, "0.0.0.0", () => console.log("聊天室已启动，端口：" + PORT));
