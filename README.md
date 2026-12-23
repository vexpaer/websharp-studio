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

## 快速构建与测试

```bash
pnpm install
pnpm build
```

构建产物位于：
- `release/WebSharp-Studio/*.html`（全部 8 个零 CDN 单文件 HTML + 门户 `index.html`）
- `release/WebSharp-Studio.zip`

运行 Playwright 端到端测试：

```bash
pnpm exec playwright install chromium --no-shell
pnpm test:quest
pnpm test:agent
```

## 相关仓库与文档

- 核心运行时、浏览器扩展、SDK 与 AI Skill：**[vexpaer/WebSharp](https://github.com/vexpaer/WebSharp)**
- 开发者迁移指南与 `SKILL.md`：[WebSharp/docs/guides/quickstart.md](https://github.com/vexpaer/WebSharp/blob/main/docs/guides/quickstart.md)
- 未来原生浏览器与 3A GPU 架构蓝图：[WebSharp/FUTURE.md](https://github.com/vexpaer/WebSharp/blob/main/FUTURE.md)
- 隐私政策（用于浏览器扩展商店上架与合规声明）：[https://vexpaer.cmd.page/websharp-studio/privacy.html](https://vexpaer.cmd.page/websharp-studio/privacy.html)
- 详细应用说明：[docs/studio.md](docs/studio.md)

## 版本管理、安全与开源协议

- **版本规则**：与主仓库保持一致，自 **`0.1.0`** 起步，后续每次版本化更新按 **`0.1.(i+1)`** 递增（`0.1.0` → `0.1.1` → `0.1.2` → …）。
- **开源协议**：本项目基于 **[MIT License](LICENSE)** 开源。
- **安全反馈**：请参阅 [SECURITY.md](SECURITY.md) 通过 GitHub Security Advisories 私密提交漏洞报告。

