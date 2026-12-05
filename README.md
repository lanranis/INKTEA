# INKTEA（墨茶）

面向个人生活留痕的高审美图文记录应用 — **纯白 Threads 极简时间流 × 浏览器本地免费 AI 白边贴纸抠图 × 宣纸清润泼墨热力图**。

## 核心特色

- **Threads 极简纯白时间流**：克制的发丝分割线、黑白极简手绘头像与空状态插画，搭配自然呼吸感排版。
- **原图 / AI 白边模切贴纸自由切换**：内置浏览器本地免费 AI 抠图工作台（RMBG 自动抠主体 + SlimSAM 点选/框选指定对象），生成零底框白边模切贴纸；支持「保留原图位置」或「居中放大」，浏览时点击图片即可在贴纸与原图之间平滑切换。
- **宣纸「清润泼墨」标签热力图**：双层域扭曲水彩晕染 + 生宣纤维肌理 + 边缘淡茶园白描水印，100% 满格渲染；支持月视图与个人主页年度宽幅热力图，并与信息流双向联动筛选。
- **贴纸拼贴个人主页 & 高清名片导出**：收集记录中的贴纸自由摆位、旋转、缩放装点个人主页，一键导出纯净高清 PNG 个人名片、单条记录分享图与月度画卡。
- **全功能写作编辑台**：支持补记历史日期、实时多色墨滴预览、多图拖拽排序、`Cmd+V` 剪贴板贴图、全球/中国大陆地点检索与过往记录引用。
- **真实认证体系**：支持邮箱验证码一键登录/密码登录（QQ / 163 / Gmail SMTP 或 Brevo / Resend）、微信小程序真机扫一扫登录（含内置小程序端代码）以及 Google OAuth。

## Monorepo 结构

| 目录 | 说明 |
| :--- | :--- |
| `packages/design-tokens` | 18 个精选「清润清新色」标签色板与设计 Token |
| `packages/shared` | 共享领域模型、丰富度面积算法、默认手绘头像清单与 API 契约 |
| `packages/ink-engine` | 跨端共享的「清润泼墨」热力图渲染与面积拟合引擎 |
| `apps/server` | Express + 零配置 SQLite 后端 API（附 PostgreSQL Schema）、SMTP 邮件服务与小程序登录接口 |
| `apps/web` | React + Vite + Tailwind CSS + 本地免费 ONNX AI 抠图网页端 |
| `apps/miniprogram` | 配套微信小程序扫码授权端（可直接导入微信开发者工具） |
| `docs/PRD.md` | 产品需求与视觉设计规格说明书 |

## 本地快速启动

### 1. 安装依赖

```bash
npm install
```

### 2. 配置本地环境变量（可选）

项目内置 SQLite 与本地开发模式，不配置环境变量也能直接启动。如需启用真实邮箱发信、微信小程序扫码或高德 POI 检索，复制示例模板后填入即可（`.env.local` 已被 `.gitignore` 自动忽略）：

```bash
cp apps/server/.env.example apps/server/.env.local
cp apps/web/.env.example apps/web/.env.local
```

- **邮箱验证码发信**：在 `apps/server/.env.local` 中配置 `SMTP_USER` / `SMTP_PASS`（如 QQ 邮箱授权码）或 `BREVO_API_KEY` / `RESEND_API_KEY`。可用内置自检脚本测试发信：`npm --workspace @mydaily/server run test:email -- your@email.com`。
- **微信小程序扫码登录**：在 `apps/server/.env.local` 中填入 `WX_APPID`、`WX_SECRET` 等参数，并将 `apps/miniprogram/` 导入微信开发者工具（可在 `apps/miniprogram/project.private.config.json` 中填入你的个人 AppID）。
- **中国大陆全量地点检索**：在 `apps/web/.env.local` 中配置高德 Web 服务 Key（`VITE_AMAP_KEY`）或在后端配置 `AMAP_KEY`。
- **Google OAuth**：在 `apps/server/.env.local` 中配置 `GOOGLE_CLIENT_ID` 与 `GOOGLE_CLIENT_SECRET`。

### 3. 启动前后端开发服务

```bash
npm run dev
```

- Web 前端地址：`http://localhost:5173`
- 后端 API 地址：`http://localhost:3001`

## 验证与构建脚本

```bash
npm run test       # 运行 ink-engine 与 server 单元测试 / API 集成测试
npm run typecheck  # 全 Monorepo TypeScript 类型检查
npm run build      # 全量编译构建 packages 与 apps
```
