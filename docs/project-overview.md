# 项目概览与技术栈

> 正式入口 `toolkit-cli` 提供 ip、http、logs、mysql。
> 运行时依赖实际要求 Node >=22.19.0；下文历史技术栈中的 Node20 为原记录。
> 唯一入口 `src/index.ts`，CLI 工厂 `src/cli.ts`，诊断命令/核心/公共工具位于 `src/diagnostics/commands`、`core`、`shared`，IP沿用原实现。
> 使用与隔离验收见 [诊断示例](examples/diagnostics/README.md)，依赖 mysql2/node-sql-parser，单入口构建到 dist/index.js。

> 更新日期：2026-07-11

## 项目简介

**toolkit-cli** 是一个日常效率 CLI 工具集，定位为"人可以用、AI Agent 也可以调用"的命令行工具：所有命令均支持 `--json` 结构化输出，方便被脚本或 Agent 解析。

- npm 包名：`@jason.bourne/toolkit-cli`（当前版本 **0.1.0**，已发布）
- GitHub 仓库：https://github.com/Jerry11111/toolkit-cli
- 可执行命令名：`toolkit-cli`
- 许可证：MIT

## 当前状态

- v0.1.0 已完成首次 npm 发布（发布过程见 [npm-first-publish-log.md](./npm-first-publish-log.md)，发版流程见 [npm-publish-guide.md](./npm-publish-guide.md)）
- 已实现的功能：`ip` 命令（外网 IP 查询 + 归属地 + 代理标注）、`port` 命令（跨平台端口监听查询与进程终止）
- 全局代理支持（`--proxy` / `--no-proxy` / 代理环境变量）

## 技术栈

| 类别 | 选型 | 说明 |
|---|---|---|
| 语言 | TypeScript 7 | ESM（`"type": "module"`） |
| 运行时 | Node.js ≥ 20 | 使用内置 `fetch`、`AbortSignal.timeout` |
| CLI 框架 | commander 15 | 命令注册、全局选项、preAction 钩子 |
| 网络/代理 | undici 8 | `ProxyAgent` / `EnvHttpProxyAgent` / `setGlobalDispatcher` |
| 构建 | tsup 8 | 打包到 `dist/`，`prepublishOnly` 自动构建 |
| 测试 | vitest 4 | 测试文件位于 `tests/` |
| 类型检查 | `tsc --noEmit` | 独立的 `typecheck` 脚本 |

## 目录结构

```
toolkit-cli/
├── src/
│   ├── index.ts          # 入口：注册全局选项与命令，preAction 钩子中初始化代理
│   ├── commands/
│   │   ├── ip.ts         # ip 命令定义（选项解析、结果组装、输出）
│   │   └── port.ts       # port show/kill 命令与表格/JSON 输出
│   ├── core/
│   │   ├── ip.ts         # 外网 IP 查询（多服务降级：ipify → ip.sb → icanhazip）
│   │   ├── geo.ts        # IP 归属地查询（多服务降级：ip-api → ipwho.is）
│   │   ├── proxy.ts      # 代理决策（explicit/env/direct 三态）与全局 dispatcher 设置
│   │   ├── port.ts       # 端口校验、终止编排与复查
│   │   └── port-*.ts     # Windows/Linux/macOS 平台适配器
│   └── utils/
│       └── output.ts     # 统一输出：文本 / --json 结构化 / 错误处理
├── tests/                # vitest 单元测试（geo / ip / output / proxy）
├── docs/                 # 项目文档（本文件、发布指南、设计与计划文档）
├── dist/                 # tsup 构建产物（npm 包只发布此目录）
├── tsup.config.ts
└── tsconfig.json
```

## 功能说明

### `toolkit-cli ip` — 查询本机外网 IP 及归属地

| 选项 | 作用 |
|---|---|
| `--ipv6` | 查询 IPv6 地址（默认 IPv4） |
| `--no-geo` | 不查归属地，只输出 IP |
| `--check-proxy` | 在输出中标注本次查询是否经由代理 |
| `--json` | JSON 格式输出 |

### 全局选项（所有命令生效）

| 选项 | 作用 |
|---|---|
| `--proxy <url>` | 通过指定代理发起请求（优先于环境变量，仅支持 http/https） |
| `--no-proxy` | 强制直连，忽略 `http_proxy` / `https_proxy` 等环境变量 |

## 关键设计

- **多服务降级**：IP 与归属地查询均配置多个上游服务，按顺序尝试，单个失败自动切换下一个，全部失败才报错（每个请求 5 秒超时）。
- **归属地静默降级**：归属地是附加信息，查询失败不影响 IP 输出。
- **代理三态模型**（`ProxyMode`）：`explicit`（`--proxy` 指定）→ `env`（读代理环境变量）→ `direct`（直连），决策函数纯函数化，`--check-proxy` 标注与实际请求使用同一决策逻辑，保证一致。
- **AI 友好输出**：`printResult` 统一处理文本 / JSON 双通道，`--json` 下错误也以结构化形式输出并置非零退出码。
- **跨平台端口适配**：Windows 使用 PowerShell、Linux 使用 `ss`、macOS 使用 `lsof`，统一转换为监听记录；外部命令通过参数数组调用，不经过 shell 拼接。
- **安全终止与复查**：默认正常终止，只有 `--force` 才强制终止；同一 PID 去重，并在终止后轮询确认端口已释放。

## 常用命令

```bash
npm run build       # tsup 构建到 dist/
npm test            # vitest 运行全部测试
npm run typecheck   # tsc --noEmit 类型检查
npm publish         # 发布（prepublishOnly 自动先构建）
```

## 相关文档

- [npm-publish-guide.md](./npm-publish-guide.md) — 发版命令速查
- [npm-first-publish-log.md](./npm-first-publish-log.md) — 首次发布过程与踩坑记录
- [local-testing.md](./local-testing.md) — 本地测试说明
- `superpowers/specs/` 与 `superpowers/plans/` — 各功能的设计文档与实施计划
