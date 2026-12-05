# INKTEA 待办清单（TODO）

## 1. 全球 + 中国大陆全量地址检索（混合双源方案） ✅ 已完成

### 当前状态
- **中国大陆全量 POI**：已申请高德开放平台 `INKTEA` 应用 `Web服务` Key 并写入 `apps/web/.env.local`（已被 `.gitignore` 忽略，不提交仓库），支持国内企业大厦（如「顶点软件」）、小区、咖啡馆、商场、地铁站精准秒出与逆地理编码。
- **海外与世界各地**：高德无结果时自动无缝走 OpenStreetMap Nominatim + Open-Meteo 中文地理库 + Komoot Photon 三源并发检索。

### 已完成的架构预留
- 前后端均已内置 **「国内高德（中国大陆全量 POI） + 全球开源多源（世界各地）」混合自动路由**（[earth-locations.ts](apps/web/src/lib/earth-locations.ts)、[app.ts](apps/server/src/app.ts)）：
  - 搜中国大陆地址（如「顶点软件」「鼓楼区软件园」「某咖啡馆」）优先命中高德全量 POI；
  - 搜海外地点（如「京都鸭川」「Tokyo」「Paris」）高德无结果时自动无缝回落至全球多源；
  - 一键定位（逆地理编码）同样支持高德 + 全球双源自动切换。

### 待办：1 分钟启用中国大陆全量检索
1. 前往高德开放平台（https://console.amap.com/）免费注册个人开发者，创建一个 **「Web服务」** 类型的 Key（个人免费额度：5,000 次/天）。
2. 二选一配置即可立即生效：
   - **方式 A（推荐，前端直连，不依赖后端网络环境）**：在 `apps/web/.env.local` 中写入：
     ```env
     VITE_AMAP_KEY=你的高德Web服务Key
     ```
   - **方式 B（后端代理，适合正式上线部署隐藏 Key）**：在后端环境变量中配置 `AMAP_KEY=你的高德Web服务Key`。
3. 重启 `npm run dev`，即可在「地址」模式下同时精准检索中国大陆精细 POI 与世界各地地址。

> 后续 Phase 2 接入微信小程序时，也可以直接复用同一套后端 `/api/locations/search` 接口（或切换为腾讯位置服务，与小程序生态同源）。

---

## 2. 真实邮箱验证码发信 & 第三方登录配置

后端已内置自动加载 `apps/server/.env.local`（已被 `.gitignore` 忽略），完整配置模板见 [apps/server/.env.example](apps/server/.env.example)。

1. **真实邮箱发信（3 种免费统一发信方案任选其一，1 个发件配置即可发给全球任意邮箱）**：
   - **方案 A（推荐 · 零域名 1 分钟启用）：个人邮箱 SMTP（QQ / 163 / Gmail / Outlook 等）**
     - `SMTP_USER=你的邮箱@qq.com`
     - `SMTP_PASS=你的SMTP授权码`（自动识别常见邮箱主机与 SSL 端口，也可按需填 `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE`）
     - `EMAIL_FROM=INKTEA <你的邮箱@qq.com>`
   - **方案 B（免费统一邮件 API · 300 封/天）：Brevo**
     - `BREVO_API_KEY=...`
     - `EMAIL_FROM=INKTEA <你的已验证邮箱>`
   - **方案 C（免费开发者邮件 API · 3,000 封/月）：Resend**
     - `RESEND_API_KEY=...`
     - `EMAIL_FROM=INKTEA <noreply@你的域名>`（未绑自定义域名时仅能发给本人注册邮箱）
   - 配好后可运行一键发信自检：`npm --workspace @mydaily/server run test:email -- 你的测试邮箱@example.com`
2. **GitHub OAuth 快捷登录**：
   - `GITHUB_CLIENT_ID=...`
   - `GITHUB_CLIENT_SECRET=...`
   - 回调地址：`https://你的后端域名/api/auth/oauth/github/callback`
3. **Google OAuth 快捷登录**：
   - `GOOGLE_CLIENT_ID=...`
   - `GOOGLE_CLIENT_SECRET=...`
   - 回调地址：`https://你的后端域名/api/auth/oauth/google/callback`
4. **微信小程序真实扫码登录**：
   - `WX_APPID=...`
   - `WX_SECRET=...`
   - `WX_QR_PAGE=pages/qr-login/index`
   - `WX_ENV_VERSION=trial`（调试期可用 `develop` / `trial`，正式发布后改 `release`）

