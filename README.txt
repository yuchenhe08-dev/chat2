软软聊天室 - 单文件夹 Render 版

部署：
1. 将本文件夹内所有文件上传到 GitHub 仓库根目录。
2. Render 选择 New -> Blueprint，连接该仓库。
3. Render 读取 render.yaml，自动 npm install 并 npm start。
4. 使用 Render 提供的 HTTPS 地址打开。

管理员密码：08130909gM.

新增：
- WebRTC 麦克风语音通话（多人 mesh；需要浏览器麦克风授权）
- 管理员禁言/解除禁言（输入在线昵称；分钟填 0 表示本次连接期间禁言）
- 浏览器通知（点击铃铛允许通知）
- 未读消息时标题计数及 favicon 红点

说明：
- 语音通话通过 WebRTC P2P；代码配置了公共 STUN。部分网络/运营商 NAT 环境可能还需要 TURN 服务，因此并非所有网络都保证直连成功。
- 浏览器通知及麦克风需要 HTTPS；Render 默认提供 HTTPS。
- 浏览器标签页红点/标题计数仅在聊天室页面已打开时工作。完全关闭网页后，普通网页不能自行更新 favicon；后台推送需要额外的 Web Push 服务和 Service Worker。
- Render 免费实例本地文件系统是临时的，message.json 和图片在重启/重新部署后可能丢失。
- message.json 保留最近 1000 条消息；上传图片在项目根目录，5MB 限制。
