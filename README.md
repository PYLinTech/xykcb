# 小雨课程表 (Xiaoyu Schedule)

Copyright 2026 重庆沛雨霖科技有限公司 (PYLinTech)  
Contact: PYLinTech@163.com

## 项目简介

小雨课程表（v5.0.0）是一款面向全屏幕尺寸优化的现代课程表应用，基于 **Vue 3 + TypeScript + Vite** 全新架构重写，配套后端服务为 `xykcb-server`，同时兼容 **Web 浏览器**、**Android 原生壳（WebView / App Bridge）** 与 **微信小程序（WebView + XiaoyuRepeater 加密中继）** 三种运行环境。

## 核心功能概览

| 模块 | 说明 |
|---|---|
| **课表视图** | 支持周视图、日视图与学期总览视图，包含未排课课程展示、自定义课程增删改及覆盖远程课程、同课程多时段合并、课表背景水印 |
| **多账号与本地账号** | 支持多教务账号切换与离线本地账号创建，支持本地学期与作息时间表自定义管理 |
| **情侣空间** | 支持绑定同校或跨校伴侣课表同屏对照（跨校作息自动对齐与时间轴匹配） |
| **排班助手（Duty Helper）** | 根据课表空闲时段自动排班，支持无冲突检测、手动成员管理、二维码分享/扫码导入及 Excel 导出 |
| **教务功能中心** | 成绩查询（含 Excel 导出）、等级/社会考试成绩、考试安排、培养方案（指导/执行计划）、教学进度、学业预警、教材查询、空闲教室查询 |
| **外观与液态玻璃 UI** | 浅色 / 深色 / 跟随系统（含切换过渡遮罩）、7 种品牌强调色、6 款内置 WOFF2 字体按需加载、`color4bg` 动态磨砂渐变背景与自定义壁纸（IndexedDB 持久化 + 模糊/透明度调节）、自研 Liquid Glass 导航栏/开关/滑块 |
| **多语言与 RTL** | 完整支持简体中文、English、Français、Русский、Español、العربية（含全站 RTL 布局镜像与对应语种法律条款） |
| **欢迎引导与迁移** | 6 步交互式欢迎引导页（含协议门禁与回看入口）、v4 本地存储自动无感迁移、首屏 Boot Shell 骨架与 Service Worker 离线缓存 |
| **安全与会话续期** | 前端 RSA-OAEP-256 公钥加密登录凭据、无状态会话 Token 续期，以及登录失效时的按需交互式重登弹窗 |

## 技术栈与主要依赖

- **核心框架**：Vue 3.5、Vue Router 4.5、Pinia 3.0、Vue I18n 11.1、TypeScript 5.7
- **工程化与测试**：Vite 6、Vitest 3（`happy-dom`）、`vue-tsc`、`subset-font`（构建期自动裁剪 RemixIcon 子集）
- **关键功能库**：`color4bg`、`qrcode.vue`、`vue-qrcode-reader`、`zxing-wasm`（完整开源署名详见 [NOTICE](./NOTICE)）

## 项目结构

```text
xykcb/
├── index.html                        # 应用入口与内联首屏 Boot Shell 骨架
├── package.json                      # pnpm 脚本与依赖声明
├── edgeone.json                      # EdgeOne Pages SPA 路由重写、缓存与安全响应头配置
├── vite.config.ts                    # Vite 构建、@ 别名、分包与开发代理配置
├── vitest.config.ts                  # Vitest 单元测试配置
├── .env.example                      # 环境变量模板
├── NOTICE / LICENSE                  # 开源许可与第三方致谢声明
├── build/
│   ├── remixiconSubsetPlugin.ts      # 扫描源码并裁剪 RemixIcon 字体子集的 Vite 插件
│   ├── serviceWorkerPlugin.ts        # 构建期自动生成 dist/sw.js 的 Vite 插件
│   └── subset-font.d.ts              # subset-font 类型声明
├── public/
│   ├── favicon.ico
│   ├── fonts/                        # 6 款内置字体 WOFF2 资源（按需动态加载）
│   └── wasm/zxing_reader.wasm        # 二维码识别 WASM 模块
└── src/
    ├── main.ts                       # 应用初始化、Pinia/Router/i18n 与 SW 注册
    ├── App.vue                       # 根布局、背景层、Toast/模态遮罩与主题过渡宿主页
    ├── api/                          # HTTP 客户端（单飞会话刷新重试）、类型与接口封装
    ├── assets/remixicon/             # RemixIcon CSS 与构建期子集输出
    ├── components/
    │   ├── ReauthDrawer.vue          # 会话失效 / 验证码 / 密码重登居中弹窗
    │   ├── features/                 # 教务功能模块、情侣空间与排班助手面板
    │   ├── liquid-glass/             # 自研液态玻璃光学引擎与导航栏/开关/滑块组件
    │   ├── local/                    # 本地账号向导、资料编辑与本地学期/作息管理弹窗
    │   ├── mine/                     # 「我的」各设置子面板（外观/课表/语言/账号/缓存/法律/关于）
    │   ├── onboarding/               # 欢迎引导页动效插画舞台组件
    │   ├── schedule/                 # 周/日/学期视图、骨架屏、自定义课程弹窗与水印
    │   └── ui/                       # 通用 UI 原语（渐变背景、自定义滚动条、日历/时间选择、弹窗/抽屉等）
    ├── composables/                  # 视口断点、模态蒙层栈、ESC 栈、Toast、手势左滑与请求封装
    ├── domain/                       # 排课引擎、排班编解码与调度算法、学校与作息默认配置
    ├── i18n/                         # 6 语种词条与 BCP-47 / RTL 规范化配置
    ├── layouts/                      # 主框架导航壳（桌面侧边栏 / 窄屏底部悬浮导航栏与路由加载过渡）
    ├── legal/                        # 6 语种用户协议与隐私政策正文
    ├── platform/                     # 分片存储、v4 数据迁移、字体加载、引导状态、小程序桥接与 SW 注册
    ├── router/                       # 路由表与引导/鉴权守卫
    ├── stores/                       # auth、schedule、settings、customCourses、coupleSpace、dutyHelper
    ├── styles/                       # 设计 Token（浅/深色 + 品牌色）、全局样式与主题映射
    ├── utils/                        # RSA 凭据加密、Excel/PNG 导出、壁纸 IndexedDB 存储等工具
    ├── views/                        # 一级视图（Onboarding / Login / Schedule / Features / Mine）
    └── __tests__/                    # Vitest 单元测试与组件回归测试套件
```

## 环境变量

参考 [.env.example](./.env.example)：

| 变量名 | 默认值 | 说明 |
|---|---|---|
| `VITE_API_BASE_URL` | `https://xykcb-server.pylin.cn` | 后端 API 根地址 |
| `VITE_DEV_PROXY_TARGET` | `http://127.0.0.1:4174` | 本地开发时 Vite 将 `/api` 代理转发到的本地后端地址 |
| `VITE_APP_VERSION` | `5.0.0` | 应用版本号标识 |

## 本地开发与构建

推荐使用 `pnpm`（项目已锁定 [pnpm-lock.yaml](./pnpm-lock.yaml)）：

```bash
# 1. 安装依赖
pnpm install

# 2. 启动本地开发服务器（默认 http://localhost:5173）
pnpm dev

# 3. TypeScript 类型检查
pnpm typecheck

# 4. 运行全部单元测试
pnpm test

# 5. 类型检查并构建生产产物（输出到 dist/）
pnpm build

# 6. 本地预览生产构建结果
pnpm preview
```

## 部署说明（EdgeOne Pages）

项目根目录已提供 [edgeone.json](./edgeone.json)：

- **SPA 路由回退**：所有页面路径统一 rewrite 到 `/index.html`。
- **缓存策略**：`/assets/*` 与 `/fonts/*` 使用 `public, max-age=31536000, immutable` 强缓存；`/`、`/index.html` 与 `/sw.js` 配置为 `no-store, no-cache, must-revalidate` 确保及时更新。
- **安全响应头**：默认附加 `X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`X-Frame-Options: SAMEORIGIN` 与 `Permissions-Policy`。

## 开源许可

本项目采用 [LICENSE](./LICENSE) 中的许可协议，使用的第三方开源项目与声明见 [NOTICE](./NOTICE)。
