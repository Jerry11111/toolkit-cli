# toolkit-cli 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建 TypeScript CLI 工具 `toolkit-cli`，首个功能为查询本机外网 IP（多服务商兜底、支持 `--ipv6` 与 `--json`），可发布到 npm。

**Architecture:** 功能逻辑与 CLI 外壳分离——`src/core/` 存放与 CLI 无关的纯函数，`src/commands/` 负责参数解析与输出格式化，`src/utils/output.ts` 统一文本/JSON 输出约定。入口 `src/index.ts` 用 commander 注册所有命令，tsup 打包为单文件 ESM。

**Tech Stack:** TypeScript、Node.js >= 20（内置 fetch）、commander、tsup、vitest

**设计文档:** `docs/superpowers/specs/2026-07-10-toolkit-cli-design.md`

## Global Constraints

- 包名与命令名均为 `toolkit-cli`，首版版本号 `0.1.0`
- `package.json`：`type: "module"`、`bin: { "toolkit-cli": "dist/index.js" }`、`files: ["dist"]`、`engines.node: ">=20"`、`prepublishOnly` 钩子执行构建
- 输出约定（所有命令必须遵守）：stdout 只放结果数据，stderr 放错误和提示；成功退出码 0，失败退出码 1
- JSON 模式下 stdout 内容必须可被直接 `JSON.parse`
- 单个 IP 查询服务超时 5000ms；服务顺序固定为 ipify → ip.sb → icanhazip
- 用户界面文案（描述、错误信息）使用中文
- 运行环境为 Windows PowerShell，但以下所有命令均为跨平台写法，直接执行即可

---

### Task 1: 项目脚手架

搭建可构建、可测试的空项目骨架。本任务无业务逻辑，交付物是 `npm run build` 和 `npm test` 都能成功运行的环境。

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `tsup.config.ts`
- Create: `.gitignore`
- Create: `src/index.ts`（占位入口，Task 4 会替换）

**Interfaces:**
- Consumes: 无
- Produces: 构建环境；npm scripts：`build`（tsup 打包）、`test`（vitest run）、`typecheck`（tsc --noEmit）

- [ ] **Step 1: 创建 package.json**

```json
{
  "name": "toolkit-cli",
  "version": "0.1.0",
  "description": "日常效率 CLI 工具集，支持 AI Agent 调用（--json 结构化输出）",
  "type": "module",
  "bin": {
    "toolkit-cli": "dist/index.js"
  },
  "files": [
    "dist"
  ],
  "engines": {
    "node": ">=20"
  },
  "scripts": {
    "build": "tsup",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "prepublishOnly": "npm run build"
  },
  "keywords": [
    "cli",
    "toolkit",
    "ip"
  ],
  "license": "MIT"
}
```

- [ ] **Step 2: 创建 tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "types": ["node"],
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "tests"]
}
```

说明：`moduleResolution: "Bundler"` 允许省略 import 扩展名（tsup 和 vitest 都能正确解析）；`noEmit: true` 因为产物由 tsup 生成，tsc 只做类型检查。

- [ ] **Step 3: 创建 tsup.config.ts**

```ts
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node20',
  clean: true,
  banner: { js: '#!/usr/bin/env node' },
});
```

说明：`banner` 注入 shebang，使 `bin` 入口可直接执行。

- [ ] **Step 4: 创建 .gitignore**

```
node_modules/
dist/
```

- [ ] **Step 5: 创建占位入口 src/index.ts**

```ts
console.log('toolkit-cli placeholder');
```

- [ ] **Step 6: 安装依赖**

Run: `npm install commander && npm install -D typescript tsup vitest @types/node`
Expected: 安装成功，生成 `package-lock.json` 与 `node_modules/`

- [ ] **Step 7: 验证构建与类型检查**

Run: `npm run build && npm run typecheck`
Expected: tsup 输出 `dist/index.js`，两条命令退出码均为 0

Run: `node dist/index.js`
Expected: 输出 `toolkit-cli placeholder`

- [ ] **Step 8: 验证 vitest 可运行**

Run: `npx vitest run --passWithNoTests`
Expected: 输出 "No test files found" 且退出码 0

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json tsconfig.json tsup.config.ts .gitignore src/index.ts
git commit -m "feat: 初始化 toolkit-cli 项目脚手架"
```

---

### Task 2: core 层 — getPublicIp 纯函数

实现外网 IP 查询核心逻辑：多服务商顺序兜底、5 秒超时、IP 格式校验。不涉及任何 CLI 概念。

**Files:**
- Create: `src/core/ip.ts`
- Test: `tests/ip.test.ts`

**Interfaces:**
- Consumes: Node 内置 `fetch`、`node:net` 的 `isIP`
- Produces: 供 Task 4 使用的导出：

```ts
export interface PublicIpResult {
  ip: string;
  version: 4 | 6;
  source: string;
}

export function getPublicIp(options?: { ipv6?: boolean }): Promise<PublicIpResult>;
```

- [ ] **Step 1: 编写失败的测试 tests/ip.test.ts**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPublicIp } from '../src/core/ip';

const okResponse = (body: string) =>
  Promise.resolve(new Response(body, { status: 200 }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getPublicIp', () => {
  it('首个服务正常返回 IPv4', async () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(okResponse('1.2.3.4\n')));
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '1.2.3.4', version: 4, source: 'ipify' });
  });

  it('首个服务失败时降级到下一个服务', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error('network error'))
        .mockReturnValueOnce(okResponse('5.6.7.8')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '5.6.7.8', version: 4, source: 'ip.sb' });
  });

  it('服务返回非 200 状态码时视同失败并降级', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(Promise.resolve(new Response('rate limited', { status: 429 })))
        .mockReturnValueOnce(okResponse('5.6.7.8')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '5.6.7.8', version: 4, source: 'ip.sb' });
  });

  it('服务返回非法内容（非 IP 格式）时视同失败并降级', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(okResponse('<html>not an ip</html>'))
        .mockReturnValueOnce(okResponse('9.9.9.9')),
    );
    const result = await getPublicIp();
    expect(result).toEqual({ ip: '9.9.9.9', version: 4, source: 'ip.sb' });
  });

  it('所有服务失败时抛出错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
    await expect(getPublicIp()).rejects.toThrow('所有 IP 查询服务均失败');
  });

  it('ipv6 选项请求 v6 端点并按 IPv6 校验', async () => {
    const fetchMock = vi.fn().mockReturnValueOnce(okResponse('2001:db8::1'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await getPublicIp({ ipv6: true });
    expect(fetchMock).toHaveBeenCalledWith('https://api6.ipify.org', expect.anything());
    expect(result).toEqual({ ip: '2001:db8::1', version: 6, source: 'ipify' });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/ip.test.ts`
Expected: FAIL，报错为找不到模块 `../src/core/ip`

- [ ] **Step 3: 实现 src/core/ip.ts**

```ts
import { isIP } from 'node:net';

export interface PublicIpResult {
  ip: string;
  version: 4 | 6;
  source: string;
}

interface IpService {
  name: string;
  v4: string;
  v6: string;
}

const SERVICES: IpService[] = [
  { name: 'ipify', v4: 'https://api.ipify.org', v6: 'https://api6.ipify.org' },
  { name: 'ip.sb', v4: 'https://api-ipv4.ip.sb/ip', v6: 'https://api-ipv6.ip.sb/ip' },
  { name: 'icanhazip', v4: 'https://ipv4.icanhazip.com', v6: 'https://ipv6.icanhazip.com' },
];

const TIMEOUT_MS = 5000;

export async function getPublicIp(
  options: { ipv6?: boolean } = {},
): Promise<PublicIpResult> {
  const version = options.ipv6 ? 6 : 4;
  const errors: string[] = [];

  for (const service of SERVICES) {
    const url = version === 6 ? service.v6 : service.v4;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) {
        errors.push(`${service.name}: HTTP ${res.status}`);
        continue;
      }
      const ip = (await res.text()).trim();
      if (isIP(ip) !== version) {
        errors.push(`${service.name}: 返回内容不是合法的 IPv${version} 地址`);
        continue;
      }
      return { ip, version, source: service.name };
    } catch (err) {
      errors.push(`${service.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`所有 IP 查询服务均失败：${errors.join('; ')}`);
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/ip.test.ts`
Expected: PASS，6 个测试全部通过

- [ ] **Step 5: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0，无类型错误

- [ ] **Step 6: Commit**

```bash
git add src/core/ip.ts tests/ip.test.ts
git commit -m "feat: 实现外网 IP 查询核心逻辑（多服务商兜底）"
```

---

### Task 3: 统一输出层 — utils/output.ts

实现所有命令共用的输出约定：文本/JSON 双模式、stdout 只放数据、stderr 放错误、失败设置退出码 1。

**Files:**
- Create: `src/utils/output.ts`
- Test: `tests/output.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: 供 Task 4 使用的导出：

```ts
export function printResult(
  data: Record<string, unknown>,
  options: { json?: boolean; text: string },
): void;

export function printError(message: string, options?: { json?: boolean }): void;
```

- [ ] **Step 1: 编写失败的测试 tests/output.test.ts**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { printError, printResult } from '../src/utils/output';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe('printResult', () => {
  it('文本模式输出 text 字段到 stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printResult({ ip: '1.2.3.4' }, { text: '1.2.3.4' });
    expect(log).toHaveBeenCalledWith('1.2.3.4');
  });

  it('JSON 模式输出可解析的 JSON 到 stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printResult({ ip: '1.2.3.4', version: 4 }, { json: true, text: '1.2.3.4' });
    expect(JSON.parse(log.mock.calls[0][0])).toEqual({ ip: '1.2.3.4', version: 4 });
  });
});

describe('printError', () => {
  it('文本模式输出错误到 stderr 并设置退出码 1', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    printError('查询失败');
    expect(error).toHaveBeenCalledWith('错误：查询失败');
    expect(process.exitCode).toBe(1);
  });

  it('JSON 模式输出 {"error": ...} 到 stderr 并设置退出码 1', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    printError('查询失败', { json: true });
    expect(JSON.parse(error.mock.calls[0][0])).toEqual({ error: '查询失败' });
    expect(process.exitCode).toBe(1);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/output.test.ts`
Expected: FAIL，报错为找不到模块 `../src/utils/output`

- [ ] **Step 3: 实现 src/utils/output.ts**

```ts
export function printResult(
  data: Record<string, unknown>,
  options: { json?: boolean; text: string },
): void {
  if (options.json) {
    console.log(JSON.stringify(data));
  } else {
    console.log(options.text);
  }
}

export function printError(message: string, options: { json?: boolean } = {}): void {
  if (options.json) {
    console.error(JSON.stringify({ error: message }));
  } else {
    console.error(`错误：${message}`);
  }
  process.exitCode = 1;
}
```

说明：使用 `process.exitCode = 1` 而非 `process.exit(1)`，避免截断尚未 flush 的输出流。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/output.test.ts`
Expected: PASS，4 个测试全部通过

- [ ] **Step 5: Commit**

```bash
git add src/utils/output.ts tests/output.test.ts
git commit -m "feat: 实现统一输出层（文本/JSON 双模式）"
```

---

### Task 4: ip 命令注册与 CLI 入口

用 commander 把 core 与输出层组装成可执行的 CLI。替换 Task 1 的占位入口。

**Files:**
- Create: `src/commands/ip.ts`
- Modify: `src/index.ts`（整体替换占位内容）

**Interfaces:**
- Consumes: Task 2 的 `getPublicIp(options?: { ipv6?: boolean }): Promise<PublicIpResult>`；Task 3 的 `printResult` / `printError`；commander 的 `Command`
- Produces: `registerIpCommand(program: Command): void`；可执行命令 `toolkit-cli ip [--ipv6] [--json]`

- [ ] **Step 1: 创建 src/commands/ip.ts**

```ts
import type { Command } from 'commander';
import { getPublicIp } from '../core/ip';
import { printError, printResult } from '../utils/output';

export function registerIpCommand(program: Command): void {
  program
    .command('ip')
    .description('查询本机外网 IP 地址')
    .option('--ipv6', '查询 IPv6 地址（默认查询 IPv4）')
    .option('--json', '以 JSON 格式输出')
    .action(async (opts: { ipv6?: boolean; json?: boolean }) => {
      try {
        const result = await getPublicIp({ ipv6: opts.ipv6 });
        printResult({ ...result }, { json: opts.json, text: result.ip });
      } catch (err) {
        printError(err instanceof Error ? err.message : String(err), {
          json: opts.json,
        });
      }
    });
}
```

- [ ] **Step 2: 替换 src/index.ts**

```ts
import { Command } from 'commander';
import { registerIpCommand } from './commands/ip';

const program = new Command();

program
  .name('toolkit-cli')
  .description('日常效率 CLI 工具集')
  .version('0.1.0');

registerIpCommand(program);

program.parseAsync();
```

说明：新增命令的固定套路——在 `src/commands/` 加注册文件，在此处 import 并调用注册函数。`version` 与 package.json 保持一致，发版时同步修改。

- [ ] **Step 3: 类型检查与全量测试**

Run: `npm run typecheck && npm test`
Expected: 类型检查通过；10 个测试全部 PASS

- [ ] **Step 4: 构建并真实运行（冒烟）**

Run: `npm run build`
Expected: 生成 `dist/index.js`

Run: `node dist/index.js ip`
Expected: 输出一个 IPv4 地址（如 `104.28.x.x`），退出码 0

Run: `node dist/index.js ip --json`
Expected: 输出形如 `{"ip":"104.28.x.x","version":4,"source":"ipify"}` 的单行 JSON，退出码 0

Run: `node dist/index.js --help`
Expected: 显示帮助，包含 `ip` 子命令

注意：本步骤需要外网。若网络受限导致全部服务失败，应看到 stderr 中文错误信息且退出码为 1——这同样验证了错误路径，不算任务失败，但需在交付说明中注明未验证成功路径。

- [ ] **Step 5: Commit**

```bash
git add src/commands/ip.ts src/index.ts
git commit -m "feat: 注册 ip 命令并完成 CLI 入口"
```

---

### Task 5: npm link 冒烟验证与 README

以真实安装方式验证命令可用，并补齐发布所需的最小文档。

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: Task 4 产出的完整 CLI
- Produces: 全局命令 `toolkit-cli`（本机 link）；面向 npm 页面的 README

- [ ] **Step 1: npm link 并全局验证**

Run: `npm link`
Expected: link 成功

Run: `toolkit-cli ip`
Expected: 输出一个 IPv4 地址

Run: `toolkit-cli ip --json`
Expected: 输出单行 JSON，可被 `JSON.parse`

- [ ] **Step 2: 创建 README.md**

````markdown
# toolkit-cli

日常效率 CLI 工具集，所有命令支持 `--json` 结构化输出，方便 AI Agent 通过命令行调用。

## 安装

```bash
npm install -g toolkit-cli
```

要求 Node.js >= 20。

## 命令

### ip — 查询本机外网 IP

```bash
toolkit-cli ip           # 输出 IPv4 地址，如：1.2.3.4
toolkit-cli ip --ipv6    # 查询 IPv6 地址
toolkit-cli ip --json    # {"ip":"1.2.3.4","version":4,"source":"ipify"}
```

依次尝试 ipify、ip.sb、icanhazip 三个服务，单个服务超时 5 秒自动切换，全部失败时退出码为 1。

## AI Agent 调用约定

- stdout 只输出结果数据；错误与提示输出到 stderr
- 成功退出码 0，失败退出码 1
- 加 `--json` 后 stdout 保证可被直接 `JSON.parse`；失败时 stderr 为 `{"error":"..."}`

## License

MIT
````

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: 添加 README"
```

---

## 验收清单（对照设计文档）

- [ ] `toolkit-cli ip` 输出 IPv4；`--ipv6` 查询 IPv6；`--json` 输出含 ip/version/source 的 JSON
- [ ] 多服务商顺序兜底（ipify → ip.sb → icanhazip），单服务 5 秒超时
- [ ] 响应经 `net.isIP` 校验，非法内容降级到下一个服务
- [ ] stdout 只放数据、stderr 放错误；成功退出码 0、失败退出码 1
- [ ] 单元测试覆盖：正常返回、失败降级、非 200 降级、非法内容降级、全部失败、IPv6
- [ ] package.json 满足发布要求（bin/files/type/engines/prepublishOnly，版本 0.1.0）
