# toolkit-cli 设计文档

日期：2026-07-10
状态：已确认

## 1. 背景与目标

toolkit-cli 是一个用 TypeScript 开发的日常效率 CLI 工具集，发布到 npm 公开仓库，可持续新增功能。所有命令支持 `--json` 结构化输出，使 AI Agent 能通过 Bash 直接调用并解析结果。

首个功能：查询本机外网 IP。

### 非目标（当前版本不做）

- MCP Server 模式（架构上预留扩展空间，暂不实现）
- IP 归属地 / ISP / 地理位置信息
- 配置文件、插件系统

## 2. 技术选型

| 项目 | 选择 | 理由 |
|---|---|---|
| 语言 | TypeScript | 用户指定 |
| 运行时 | Node.js >= 20 | 内置 fetch，LTS |
| 命令解析 | commander | 生态最成熟，子命令模式契合持续扩展 |
| 构建 | tsup | 打包 ESM 单文件，产物干净 |
| 测试 | vitest | 与 TS 集成好，速度快 |
| 包名 / 命令名 | `toolkit-cli` | npm 未被占用，已验证 |

## 3. 架构

核心原则：**功能逻辑与 CLI 外壳分离**。每个功能由两部分组成：

- `src/core/<feature>.ts` —— 纯函数逻辑：输入参数对象 → 返回数据对象，不涉及 argv、console、process.exit
- `src/commands/<feature>.ts` —— 命令注册：解析参数 → 调用 core → 通过统一输出层格式化

这样后续新增功能是固定三步：写 core → 注册 command → 加测试；也为未来 MCP 适配预留空间（MCP 层只需包装 core 函数）。

### 目录结构

```
toolkit-cli/
├── src/
│   ├── index.ts              # 入口：创建 program，注册所有命令
│   ├── commands/
│   │   └── ip.ts             # ip 命令：解析参数 → 调 core → 格式化输出
│   ├── core/
│   │   └── ip.ts             # getPublicIp()：纯逻辑
│   └── utils/
│       └── output.ts         # 统一输出：文本 / JSON
├── tests/
│   └── ip.test.ts
├── package.json
├── tsup.config.ts
└── tsconfig.json
```

## 4. ip 命令

### 用法

```
toolkit-cli ip           # 输出 IPv4 外网地址，如：1.2.3.4
toolkit-cli ip --ipv6    # 查询 IPv6 地址
toolkit-cli ip --json    # {"ip": "1.2.3.4", "version": 4, "source": "ipify"}
```

### core 接口

```ts
interface PublicIpResult {
  ip: string;
  version: 4 | 6;
  source: string;   // 实际返回结果的服务商标识
}

function getPublicIp(options: { ipv6?: boolean }): Promise<PublicIpResult>;
```

### 数据流

1. 按固定顺序尝试查询服务：ipify → ip.sb → icanhazip（IPv4 与 IPv6 各有对应端点）
2. 使用 Node 内置 `fetch`，单个服务超时 5 秒（AbortSignal.timeout）即切换下一个
3. 任一服务成功返回后，校验响应为合法 IP 格式（用 Node 内置 `net.isIP`），合法才返回
4. 响应非法视同该服务失败，继续尝试下一个

## 5. 输出与错误处理约定（适用于所有命令）

- **stdout 只放结果数据，stderr 放错误和提示**，保证 `--json` 输出永远可被直接 `JSON.parse`
- 成功：退出码 0；失败：退出码 1
- 所有 IP 服务都失败时：
  - 文本模式：错误信息输出到 stderr
  - JSON 模式：`{"error": "..."}` 输出到 stderr
- AI Agent 通过退出码判断成败，通过 stdout 解析结果

## 6. 测试策略

- **单元测试**（vitest，mock fetch）覆盖四种场景：
  1. 首个服务正常返回
  2. 首个服务失败，降级到下一个服务成功
  3. 所有服务失败，抛出错误
  4. 服务返回非法内容（非 IP 格式），视同失败降级
- **冒烟验证**：本地 `npm link` 后真实执行 `toolkit-cli ip` 与 `toolkit-cli ip --json`

## 7. 发布配置

- `package.json`：`bin: { "toolkit-cli": "dist/index.js" }`、`files: ["dist"]`、`type: "module"`、`engines.node: ">=20"`
- `prepublishOnly` 钩子执行构建，确保发布产物最新
- 首版版本号 `0.1.0`
