# Web# Studio

> **在线体验（GitHub Pages · HTTPS）**：**[https://vexpaer.cmd.page/websharp-studio/](https://vexpaer.cmd.page/websharp-studio/)**

官方单文件 HTML 应用套件，基于 **[Web#](https://github.com/vexpaer/WebSharp)** 本地运行时底座构建。  
每一个应用都打包为**零 CDN、双击即可离线运行**的单个 `.html` 文件，并支持根据系统语言自动切换简体中文 / English。

## 应用矩阵（8 个单文件 HTML 应用）

| 应用 | 文件名 | 纯浏览器内可用 | 连接 Web# 本机运行时后 |
| --- | --- | --- | --- |
| **Agent** | `agent.html` | 模型配置、GPT OAuth 登录、90ms 淡出流式对话、过程折叠、AGY `/swarm` 蜂群模式、`subagent` 工具、右侧检查器（Diff / 代理 / 上下文 / 文件） | 工作区读写与 Diff 审查、Shell 命令、单 HTML 常驻原生 Computer Use（无沙箱模式） |
| **Code** | `code.html` | 多标签编辑、命令面板、查找替换、JS / HTML 实时预览 | 打开本机目录树、原路径 `Ctrl+S` 写回、交互式 ConPTY/PTY 终端 |
| **Illustrator** | `illustrator.html` | 贝塞尔钢笔、锚点控制柄、铅笔/形状/文字、线性与径向渐变、图层树、标尺吸附、SVG / 2x PNG / `.wai.json` | 从本机打开与导出矢量工程及图片 |
| **Prompts** | `prompts.html` | 分组与标签、单模板与多角色块、`{{变量:默认值}}` 实时调试与预设、版本快照与行级 Diff、一键发给 Agent | 同步保存 / 载入本机文件夹 JSON 提示词库 |
| **Permission Quest（权限试炼）** | `quest.html` | 60fps Canvas 互动小游戏 + 实时 `probe()` 检测与权限遥测面板 | 5 关交互式体验：`app` 私有目录、`selection:*` 最小选区、OS 内核沙箱防御、`proc`/`network`/`artifact` 授权、实时撤销降级 |
| **Video** | `video.html` | 素材导入、时间轴剪辑、分割、变速、调色、字幕、配乐、WebCodecs MP4 / 实时录制 | 调用本机 FFmpeg 逐帧渲染 H.264 / AAC MP4 |
| **Word** | `word.html` | 富文本、大纲、表格、查找替换、DOCX / HTML / TXT / 打印 PDF | 本机目录读取与导出 |
| **Slides** | `ppt.html` | 多页幻灯片、形状/图片/图层、演讲者备注、全屏放映、PPTX 读写与 `Ctrl+S` 原地保存 | 本机目录读取与写回 |

## 授权范围

Agent 的审批、会话临时放行和工作区搜索由网页处理。切换应用内的审批模式不会改变 Web# 的站点权限或沙箱。每次重新连接后需要重新选择工作区。网页部署时，同一来源下的页面共享站点权限。需要独立授权时，把单文件应用部署到独立来源，或分别打开离线 HTML。

## Studio 标签页与外部 MCP

打开 agent.html，使用顶栏 Studio 菜单或输入 `/studio ppt`。六个创作应用支持从当前标签页读取、编辑、撤销和保存。外部 MCP 客户端可运行 `node tools/studio-mcp.mjs`。参见[接入与文件写回说明](docs/studio.md)。

## 开发约定

Studio 是使用公开 SDK 的独立应用套件，遵循 [WebSharp 开发规范](https://github.com/vexpaer/WebSharp/blob/main/DEVELOPMENT.md)。同时检出两个仓库时，以配套平台工作区根目录的 `DEVELOPMENT.md` 为准。

- 在应用层处理文件格式、工作流、模型和人工审批。平台拒绝时停止相关操作并解释原因。应用内的完全访问不能改变站点权限。主任务和子任务均须通过应用策略检查。
- 仅使用 `@websharp/sdk` 发行包。禁止导入相邻仓库、复制平台协议、依赖私有管理消息，或让平台识别本应用的名字。确需新能力时，在平台侧给出一个独立最小网页用例。
- 用户看到的路径只作展示。会话结束后清理临时引用和批准。应用之间的交接由双方约定数据、失败和取消行为，禁止把交接数据当作授权。
- 替换实现时同步删除旧解析、调用、展示分支和过期测试。独立验证应用内部拒绝、平台拒绝以及已打开工作区失效后的状态。

## 快速构建与测试

```bash
pnpm install --frozen-lockfile
pnpm test:unit
pnpm build
```

日常开发可用 `pnpm build:dev`。Studio 核对源码、依赖、SDK、全部离线和网页产物以及两个 ZIP。无签名且内容一致时才复用，缺少任一页面或产物发生变化都将重建。签名模式每次都重新构建并调用签名工具，缓存不读取私钥内容。`pnpm build` 始终完整构建。平台的本地启动配置可指定 `"buildScript": "build:dev"`。

离线分发包含以下文件。

- `release/WebSharp-Studio/*.html`（全部 8 个零 CDN 单文件 HTML + 门户 `index.html`）
- `release/WebSharp-Studio.zip`

运行 Playwright 端到端测试：

```bash
pnpm exec playwright install chromium --no-shell
pnpm test
```

## 相关仓库与文档

- 核心运行时、浏览器扩展、SDK 与 AI Skill：**[vexpaer/WebSharp](https://github.com/vexpaer/WebSharp)**
- 开发者迁移指南与 `SKILL.md`：[WebSharp/docs/guides/quickstart.md](https://github.com/vexpaer/WebSharp/blob/main/docs/guides/quickstart.md)
- 未来原生浏览器与 3A GPU 架构蓝图：[WebSharp/FUTURE.md](https://github.com/vexpaer/WebSharp/blob/main/FUTURE.md)
- 隐私政策（用于浏览器扩展商店上架与合规声明）：[https://vexpaer.cmd.page/websharp-studio/privacy.html](https://vexpaer.cmd.page/websharp-studio/privacy.html)
- 详细应用说明：[docs/studio.md](docs/studio.md)

## 版本管理、安全与开源协议

- Studio 消费主仓库构建的 `@websharp/sdk` 压缩包。当前构建需要控制协议 v3。升级 SDK 时，在主仓库运行 `pnpm build:web` 和 `npm pack ./packages/web-sdk`，将新包放入本仓库 `vendor/`，更新 `package.json` 的 file 依赖并运行 `pnpm install`、`pnpm build`、`pnpm test`。打包后可离线打开 HTML。
- **开源协议**：本项目基于 **[MIT License](LICENSE)** 开源。
- **安全反馈**：请参阅 [SECURITY.md](SECURITY.md) 通过 GitHub Security Advisories 私密提交漏洞报告。

