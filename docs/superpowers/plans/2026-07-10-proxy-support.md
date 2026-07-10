# 代理支持功能实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 所有命令的网络请求默认尊重 `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY` 环境变量，支持 `--proxy <url>`/`--no-proxy` 全局选项，`ip --check-proxy` 标注本次请求的代理使用情况。

**Architecture:** 新增 `src/core/proxy.ts`（决策纯函数 `resolveProxyMode` + 副作用函数 `setupProxy` + 标注格式化），`src/index.ts` 定义全局选项并在 `preAction` 钩子中设置 undici 全局 dispatcher，命令层的 fetch 透明走代理；`ip` 命令复用同一决策函数生成 `--check-proxy` 标注。

**Tech Stack:** TypeScript、commander、vitest（既有栈）+ 新依赖 `undici`（提供 `ProxyAgent`/`EnvHttpProxyAgent`/`setGlobalDispatcher`）

**设计文档:** `docs/superpowers/specs/2026-07-10-proxy-support-design.md`

## Global Constraints

- 代理决策优先级（高→低）：`--proxy <url>` → `--no-proxy` → 环境变量（`http_proxy`/`HTTP_PROXY`/`https_proxy`/`HTTPS_PROXY`，同名大小写并存时**小写优先**）→ 直连
- `--proxy`/`--no-proxy` 为**全局选项**（定义在 program 上）；`--proxy` 必须先于 `--no-proxy` 定义（commander 配对语义：这样无选项时 `opts().proxy` 为 `undefined`，`--no-proxy` 时为 `false`）
- 非法 `--proxy` URL 错误信息固定为：`无效的代理地址：<输入>（仅支持 http:// 或 https://）`，退出码 1；`--json` 时 stderr 输出 `{"error":"..."}`
- `--check-proxy` 标注只反映 IP 主查询（HTTPS）的代理模式，不发额外请求；JSON 字段：`proxy: {used, url?, source?}`，`source` ∈ `--proxy`/`https_proxy`/`HTTPS_PROXY`；不加 `--check-proxy` 时输出与现状完全一致
- 仅设 `HTTP_PROXY`（无 HTTPS 代理变量）时仍设置 `EnvHttpProxyAgent`（让 HTTP 请求如 ip-api.com 走代理），但标注为直连（主查询是 HTTPS）
- 沿用项目既有约定：stdout 只放数据、stderr 放错误、`printError` 置 `exitCode=1`；用户界面文案中文；测试放 `tests/` 目录
- 已知边界（不处理，写入 README）：`NO_PROXY` 包含 IP 服务域名时标注可能与实际链路不符；Windows 上 `process.env` 大小写不敏感，`source` 标签可能显示为小写变体

---

### Task 1: core 层 — 代理决策、dispatcher 设置与标注格式化

实现代理模式决策纯函数、undici 全局 dispatcher 设置、`--check-proxy` 用的标注/JSON 格式化。不涉及 CLI。

**Files:**
- Modify: `package.json`（新增依赖 undici）
- Create: `src/core/proxy.ts`
- Test: `tests/proxy.test.ts`

**Interfaces:**
- Consumes: `undici` 的 `ProxyAgent`/`EnvHttpProxyAgent`/`setGlobalDispatcher`
- Produces: 供 Task 2/3 使用的导出：

```ts
export type ProxyMode =
  | { mode: 'explicit'; url: string }
  | { mode: 'env'; httpsProxy?: { url: string; source: string } }
  | { mode: 'direct' };

export function resolveProxyMode(
  proxyOpt: string | false | undefined,
  env?: NodeJS.ProcessEnv,
): ProxyMode;                                          // 纯函数，非法 URL 抛错
export function setupProxy(mode: ProxyMode): void;      // 设置全局 dispatcher
export interface ProxyJson { used: boolean; url?: string; source?: string }
export function toProxyJson(mode: ProxyMode): ProxyJson;
export function formatProxyNote(mode: ProxyMode): string; // '(经由代理 <url>)' | '(直连)'
```

- [ ] **Step 1: 安装 undici 依赖**

Run: `npm install undici`
Expected: `package.json` dependencies 出现 `undici`（^7.x）。注：undici v7 要求 Node >= 20.18.1，比项目 engines（>=20）略高，npm 对旧 20.x 只警告不阻断，可接受，engines 不改。

- [ ] **Step 2: 编写失败的测试 tests/proxy.test.ts**

```ts
import { describe, expect, it } from 'vitest';
import { formatProxyNote, resolveProxyMode, toProxyJson } from '../src/core/proxy';

describe('resolveProxyMode', () => {
  it('--proxy 显式 URL 优先于环境变量', () => {
    expect(
      resolveProxyMode('http://127.0.0.1:7890', { HTTPS_PROXY: 'http://other:1' }),
    ).toEqual({ mode: 'explicit', url: 'http://127.0.0.1:7890' });
  });

  it('--proxy 非法 URL 抛错', () => {
    expect(() => resolveProxyMode('not a url', {})).toThrow('无效的代理地址');
  });

  it('--proxy 非 http/https 协议（如 socks5）抛错', () => {
    expect(() => resolveProxyMode('socks5://127.0.0.1:1080', {})).toThrow('无效的代理地址');
  });

  it('--no-proxy 强制直连（即使环境变量存在）', () => {
    expect(
      resolveProxyMode(false, { HTTPS_PROXY: 'http://127.0.0.1:7890' }),
    ).toEqual({ mode: 'direct' });
  });

  it('无选项且无环境变量时直连', () => {
    expect(resolveProxyMode(undefined, {})).toEqual({ mode: 'direct' });
  });

  it('https_proxy 与 HTTPS_PROXY 并存时小写优先', () => {
    expect(
      resolveProxyMode(undefined, {
        https_proxy: 'http://lower:1',
        HTTPS_PROXY: 'http://upper:2',
      }),
    ).toEqual({ mode: 'env', httpsProxy: { url: 'http://lower:1', source: 'https_proxy' } });
  });

  it('仅 HTTP_PROXY 时为 env 模式但无 httpsProxy', () => {
    expect(
      resolveProxyMode(undefined, { HTTP_PROXY: 'http://127.0.0.1:7890' }),
    ).toEqual({ mode: 'env' });
  });
});

describe('formatProxyNote / toProxyJson', () => {
  it('explicit 模式：标注代理地址，source 为 --proxy', () => {
    const mode = resolveProxyMode('http://127.0.0.1:7890', {});
    expect(formatProxyNote(mode)).toBe('(经由代理 http://127.0.0.1:7890)');
    expect(toProxyJson(mode)).toEqual({
      used: true,
      url: 'http://127.0.0.1:7890',
      source: '--proxy',
    });
  });

  it('env 模式：标注生效的 HTTPS 代理变量', () => {
    const mode = resolveProxyMode(undefined, { HTTPS_PROXY: 'http://127.0.0.1:7890' });
    expect(formatProxyNote(mode)).toBe('(经由代理 http://127.0.0.1:7890)');
    expect(toProxyJson(mode)).toEqual({
      used: true,
      url: 'http://127.0.0.1:7890',
      source: 'HTTPS_PROXY',
    });
  });

  it('direct 模式：标注直连', () => {
    const mode = resolveProxyMode(false, {});
    expect(formatProxyNote(mode)).toBe('(直连)');
    expect(toProxyJson(mode)).toEqual({ used: false });
  });

  it('仅 HTTP_PROXY（env 模式无 https 代理）：主查询标注直连', () => {
    const mode = resolveProxyMode(undefined, { HTTP_PROXY: 'http://127.0.0.1:7890' });
    expect(formatProxyNote(mode)).toBe('(直连)');
    expect(toProxyJson(mode)).toEqual({ used: false });
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run tests/proxy.test.ts`
Expected: FAIL，报错为找不到模块 `../src/core/proxy`

- [ ] **Step 4: 实现 src/core/proxy.ts**

```ts
import { EnvHttpProxyAgent, ProxyAgent, setGlobalDispatcher } from 'undici';

export type ProxyMode =
  | { mode: 'explicit'; url: string }
  | { mode: 'env'; httpsProxy?: { url: string; source: string } }
  | { mode: 'direct' };

const PROXY_ENV_VARS = ['http_proxy', 'HTTP_PROXY', 'https_proxy', 'HTTPS_PROXY'];
const HTTPS_ENV_VARS = ['https_proxy', 'HTTPS_PROXY'];

export function resolveProxyMode(
  proxyOpt: string | false | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ProxyMode {
  if (typeof proxyOpt === 'string') {
    let protocol: string | undefined;
    try {
      protocol = new URL(proxyOpt).protocol;
    } catch {
      // URL 不可解析，与协议不支持走同一错误出口
    }
    if (protocol !== 'http:' && protocol !== 'https:') {
      throw new Error(`无效的代理地址：${proxyOpt}（仅支持 http:// 或 https://）`);
    }
    return { mode: 'explicit', url: proxyOpt };
  }
  if (proxyOpt === false) {
    return { mode: 'direct' };
  }
  if (!PROXY_ENV_VARS.some((name) => Boolean(env[name]))) {
    return { mode: 'direct' };
  }
  for (const source of HTTPS_ENV_VARS) {
    const url = env[source];
    if (url) {
      return { mode: 'env', httpsProxy: { url, source } };
    }
  }
  return { mode: 'env' };
}

export function setupProxy(mode: ProxyMode): void {
  if (mode.mode === 'explicit') {
    setGlobalDispatcher(new ProxyAgent(mode.url));
  } else if (mode.mode === 'env') {
    setGlobalDispatcher(new EnvHttpProxyAgent());
  }
  // direct：不设置，保持 Node 默认直连行为
}

export interface ProxyJson {
  used: boolean;
  url?: string;
  source?: string;
}

export function toProxyJson(mode: ProxyMode): ProxyJson {
  if (mode.mode === 'explicit') {
    return { used: true, url: mode.url, source: '--proxy' };
  }
  if (mode.mode === 'env' && mode.httpsProxy) {
    return { used: true, url: mode.httpsProxy.url, source: mode.httpsProxy.source };
  }
  return { used: false };
}

export function formatProxyNote(mode: ProxyMode): string {
  const info = toProxyJson(mode);
  return info.used ? `(经由代理 ${info.url})` : '(直连)';
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run tests/proxy.test.ts`
Expected: PASS，11 个测试全部通过

- [ ] **Step 6: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json src/core/proxy.ts tests/proxy.test.ts
git commit -m "feat: 实现代理决策核心逻辑（环境变量/显式/直连三模式）"
```

---

### Task 2: CLI 入口 — 全局选项与 preAction 钩子

在 program 上定义 `--proxy`/`--no-proxy` 全局选项，preAction 钩子中设置全局 dispatcher，使所有命令的 fetch 走代理决策。

**Files:**
- Modify: `src/index.ts`（整体替换为下方内容）

**Interfaces:**
- Consumes: Task 1 的 `resolveProxyMode(proxyOpt, env?)`、`setupProxy(mode)`；既有 `printError(message, { json? })`
- Produces: 全局 CLI 行为 `toolkit-cli <command> [--proxy <url>] [--no-proxy]`；子命令内可通过 `cmd.optsWithGlobals().proxy` 读取全局代理选项（Task 3 依赖）

- [ ] **Step 1: 替换 src/index.ts**

```ts
import { Command } from 'commander';
import { registerIpCommand } from './commands/ip';
import { resolveProxyMode, setupProxy } from './core/proxy';
import { printError } from './utils/output';

const program = new Command();

program
  .name('toolkit-cli')
  .description('日常效率 CLI 工具集')
  .version('0.1.0')
  .option('--proxy <url>', '通过指定代理发起网络请求（优先于代理环境变量）')
  .option('--no-proxy', '强制直连，忽略代理环境变量');

program.hook('preAction', (thisCommand, actionCommand) => {
  try {
    setupProxy(resolveProxyMode(thisCommand.opts().proxy));
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err), {
      json: Boolean(actionCommand.opts().json),
    });
    // printError 只置 exitCode，此处必须显式退出以阻止命令继续执行
    process.exit(1);
  }
});

registerIpCommand(program);

program.parseAsync();
```

说明：`--proxy <url>` 必须先于 `--no-proxy` 定义——commander 会将二者配对到同一个 `proxy` 键：无选项时 `undefined`、`--proxy x` 时 `'x'`、`--no-proxy` 时 `false`，正好是 `resolveProxyMode` 的入参类型。

- [ ] **Step 2: 类型检查与全量测试**

Run: `npm run typecheck && npm test`
Expected: 类型检查通过；27 个测试全部 PASS（既有 16 个 + Task 1 新增 11 个）

- [ ] **Step 3: 构建并冒烟验证代理生效**

Run: `npm run build`
Expected: 生成 `dist/index.js`

Run: `node dist/index.js ip --proxy not-a-url`
Expected: stderr 输出 `错误：无效的代理地址：not-a-url（仅支持 http:// 或 https://）`，退出码 1

Run: `node dist/index.js ip --proxy not-a-url --json`
Expected: stderr 输出 `{"error":"无效的代理地址：not-a-url（仅支持 http:// 或 https://）"}`，退出码 1

Run: `node dist/index.js ip --proxy http://127.0.0.1:9`
Expected: 所有 IP 服务经由不存在的代理失败，stderr 输出 `错误：所有 IP 查询服务均失败：...`，退出码 1（证明请求确实尝试走代理而非直连）

Run: `node dist/index.js ip --no-proxy`
Expected: 正常输出 IP 及归属地，退出码 0

- [ ] **Step 4: Commit**

```bash
git add src/index.ts
git commit -m "feat: 支持代理环境变量与 --proxy/--no-proxy 全局选项"
```

---

### Task 3: ip --check-proxy 标注、冒烟与 README

`ip` 命令新增 `--check-proxy` 选项，输出末尾标注代理使用情况；真实冒烟后更新 README。

**Files:**
- Modify: `src/commands/ip.ts`（整体替换为下方内容）
- Modify: `README.md`（更新 "### ip" 小节示例 + 新增 "### 代理" 小节）

**Interfaces:**
- Consumes: Task 1 的 `resolveProxyMode`/`toProxyJson`/`formatProxyNote`；Task 2 的全局选项（经 `cmd.optsWithGlobals().proxy` 读取）；既有 `getPublicIp`/`getIpGeo`/`formatGeoParts`/`printResult`/`printError`
- Produces: 最终 CLI 行为 `toolkit-cli ip [--ipv6] [--no-geo] [--check-proxy] [--json] [--proxy <url>] [--no-proxy]`

- [ ] **Step 1: 替换 src/commands/ip.ts**

```ts
import type { Command } from 'commander';
import { formatGeoParts, getIpGeo, type GeoResult } from '../core/geo';
import { getPublicIp } from '../core/ip';
import { formatProxyNote, resolveProxyMode, toProxyJson } from '../core/proxy';
import { printError, printResult } from '../utils/output';

interface IpOptions {
  ipv6?: boolean;
  geo: boolean;
  checkProxy?: boolean;
  json?: boolean;
}

export function registerIpCommand(program: Command): void {
  program
    .command('ip')
    .description('查询本机外网 IP 地址及归属地')
    .option('--ipv6', '查询 IPv6 地址（默认查询 IPv4）')
    .option('--no-geo', '不查询归属地，只输出 IP')
    .option('--check-proxy', '标注本次查询是否经由代理')
    .option('--json', '以 JSON 格式输出')
    .action(async (opts: IpOptions, cmd: Command) => {
      try {
        const result = await getPublicIp({ ipv6: opts.ipv6 });
        let geo: GeoResult | undefined;
        if (opts.geo) {
          try {
            geo = await getIpGeo(result.ip);
          } catch {
            // 归属地是附加信息，查询失败时静默降级为只输出 IP
          }
        }
        const parts = [result.ip, ...(geo ? formatGeoParts(geo) : [])];
        const data: Record<string, unknown> = { ...result };
        if (geo) {
          data.geo = geo;
        }
        if (opts.checkProxy) {
          // 与 preAction 钩子同一决策函数、同一输入，结果必然一致
          const mode = resolveProxyMode(
            cmd.optsWithGlobals().proxy as string | false | undefined,
          );
          parts.push(formatProxyNote(mode));
          data.proxy = toProxyJson(mode);
        }
        printResult(data, { json: opts.json, text: parts.join(' ') });
      } catch (err) {
        printError(err instanceof Error ? err.message : String(err), {
          json: opts.json,
        });
      }
    });
}
```

- [ ] **Step 2: 类型检查与全量测试**

Run: `npm run typecheck && npm test`
Expected: 类型检查通过；27 个测试全部 PASS

- [ ] **Step 3: 构建并真实冒烟**

Run: `npm run build`
Expected: 生成 `dist/index.js`

Run: `node dist/index.js ip --check-proxy --no-proxy`
Expected: 输出如 `1.2.3.4 中国 上海 中国电信 (直连)`，退出码 0

Run: `node dist/index.js ip --check-proxy --no-proxy --json`
Expected: 单行 JSON，含 `"proxy":{"used":false}`

Run: `node dist/index.js ip`
Expected: 输出与改动前完全一致（无代理标注、无 proxy 字段）——向后兼容回归

若本机有可用代理（如 Clash 7890 端口），追加验证：
Run: `$env:HTTPS_PROXY = 'http://127.0.0.1:7890'; node dist/index.js ip --check-proxy`
Expected: 输出代理出口 IP 及其归属地，末尾 `(经由代理 http://127.0.0.1:7890)`；验证后 `$env:HTTPS_PROXY = $null` 清理

- [ ] **Step 4: 更新 README.md**

将 `### ip — 查询本机外网 IP 及归属地` 小节的代码块替换为：

````markdown
```bash
toolkit-cli ip                # 输出 IP 及归属地，如：1.2.3.4 中国 上海 中国电信
toolkit-cli ip --no-geo       # 只输出 IP：1.2.3.4
toolkit-cli ip --ipv6         # 查询 IPv6 地址
toolkit-cli ip --check-proxy  # 末尾标注代理使用情况，如：1.2.3.4 中国 上海 中国电信 (直连)
toolkit-cli ip --json         # {"ip":"1.2.3.4","version":4,"source":"ipify","geo":{"country":"中国","region":"上海","city":"上海","isp":"中国电信","source":"ip-api"}}
```
````

并在 ip 小节之后、"## AI Agent 调用约定" 之前新增小节：

````markdown
### 代理

所有命令的网络请求默认尊重 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` 环境变量（含小写变体，同名大小写并存时小写优先），行为与 curl/git 一致。

```bash
toolkit-cli ip --proxy http://127.0.0.1:7890  # 强制走指定代理（优先于环境变量）
toolkit-cli ip --no-proxy                     # 强制直连，忽略代理环境变量
toolkit-cli ip --check-proxy --json           # JSON 增加 proxy 字段：{"used":true,"url":"http://127.0.0.1:7890","source":"HTTPS_PROXY"}
```

已知边界：仅支持 http/https 代理（不支持 SOCKS）；`--check-proxy` 标注基于代理配置推断 IP 主查询（HTTPS）的链路，若 `NO_PROXY` 排除了 IP 查询服务域名，或 HTTP/HTTPS 代理配置不同导致归属地请求走不同链路，标注可能与个别请求的实际链路不一致。
````

- [ ] **Step 5: Commit**

```bash
git add src/commands/ip.ts README.md
git commit -m "feat: ip 命令支持 --check-proxy 标注代理使用情况"
```

---

## 验收清单（对照设计文档）

- [ ] 默认尊重 `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`（含小写，小写优先）；无配置时行为与改动前完全一致
- [ ] `--proxy <url>` 优先于环境变量；`--no-proxy` 强制直连；二者为全局选项
- [ ] 非法/非 http(s) 代理 URL：报错 `无效的代理地址：...`、退出码 1、`--json` 时 stderr 为 `{"error":"..."}`
- [ ] `--check-proxy` 文本标注 `(经由代理 <url>)`/`(直连)`；JSON `proxy` 字段（used/url/source 与 used:false）；不加时无任何变化
- [ ] 仅设 `HTTP_PROXY` 时：HTTP 请求走代理、主查询标注直连
- [ ] 测试覆盖：显式 URL、非法 URL/socks 抛错、--no-proxy、无配置、小写优先、仅 HTTP_PROXY、三种模式的标注与 JSON 格式化
