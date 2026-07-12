# 跨平台端口管理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 增加 `toolkit-cli port show <port>` 与 `toolkit-cli port kill <port>`，跨 Windows、Linux、macOS 查询 TCP/UDP 监听应用，并以正常或强制方式终止占用进程。

**Architecture:** 命令层只负责 Commander 参数与文本/JSON 输出；`core/port.ts` 负责平台无关的校验、去重、终止和复查；平台适配器分别封装 PowerShell、`ss`、`lsof` 与进程信息解析。所有外部命令通过无 shell 的参数数组执行，并注入执行器以便在任意宿主平台测试解析逻辑。

**Tech Stack:** TypeScript 7、Node.js >= 20、Commander 15、Vitest 4、tsup 8；不增加运行时依赖。

## Global Constraints

- 支持平台仅为 Windows、Linux、macOS，其他平台返回明确错误。
- 端口范围为整数 `1..65535`；协议只接受 `tcp`、`udp`，省略时表示二者。
- UDP “监听者”定义为绑定指定本地 UDP 端口的端点。
- `kill` 默认正常终止；只有 `--force` 才强制终止，且不得自动升级。
- 同一 PID 只终止一次，拒绝终止当前 CLI 自身 PID。
- 无监听者为幂等成功；部分失败或复查仍占用时整体退出码为 `1`。
- stdout 仅输出结果，错误写入 stderr；`--json` 输出必须可被 `JSON.parse`。
- 子进程调用不得使用 shell 拼接用户输入。

---

### Task 1: 统一领域模型、校验与终止编排

**Files:**
- Create: `src/core/port-platform.ts`
- Create: `src/core/port.ts`
- Create: `tests/port.test.ts`

**Interfaces:**
- Produces: `PortProtocol`, `ProtocolFilter`, `PortListener`, `PortPlatformAdapter`
- Produces: `parsePort(value: string): number`
- Produces: `parseProtocol(value?: string): ProtocolFilter`
- Produces: `findPortListeners(port, protocol, adapter): Promise<PortListener[]>`
- Produces: `killPort(port, options, adapter): Promise<KillPortResult>`

- [ ] **Step 1: 写校验与编排失败测试**

在 `tests/port.test.ts` 建立模拟适配器，覆盖非法端口/协议、查询透传、PID 去重、拒绝自身 PID、无占用成功、正常/强制参数、`ESRCH` 视为成功、部分失败与复查残留：

```ts
const listener = (pid: number, protocol: PortProtocol = 'tcp'): PortListener => ({
  protocol, address: '0.0.0.0', port: 8080, pid,
  processName: `proc-${pid}`, executable: `/bin/proc-${pid}`,
});

it('同一 PID 只终止一次并复查', async () => {
  const adapter: PortPlatformAdapter = {
    findListeners: vi.fn()
      .mockResolvedValueOnce([listener(42), listener(42, 'udp')])
      .mockResolvedValueOnce([]),
    terminateProcess: vi.fn().mockResolvedValue(undefined),
  };
  const result = await killPort(8080, { protocol: 'all', force: false, selfPid: 999 }, adapter);
  expect(adapter.terminateProcess).toHaveBeenCalledOnce();
  expect(adapter.terminateProcess).toHaveBeenCalledWith(42, false);
  expect(result.remainingListeners).toEqual([]);
  expect(result.success).toBe(true);
});
```

- [ ] **Step 2: 确认测试失败**

Run: `npx vitest run tests/port.test.ts`
Expected: FAIL，提示无法解析 `../src/core/port` 或导出不存在。

- [ ] **Step 3: 定义共享类型**

在 `src/core/port-platform.ts` 定义：

```ts
export type PortProtocol = 'tcp' | 'udp';
export type ProtocolFilter = PortProtocol | 'all';
export interface PortListener {
  protocol: PortProtocol; address: string; port: number; pid: number;
  processName: string; executable?: string;
}
export interface PortPlatformAdapter {
  findListeners(port: number, protocol: ProtocolFilter): Promise<PortListener[]>;
  terminateProcess(pid: number, force: boolean): Promise<void>;
}
```

- [ ] **Step 4: 实现最小编排逻辑**

在 `src/core/port.ts` 实现精确结果类型与流程：

```ts
export interface KillProcessResult {
  pid: number; processName: string; success: boolean; error?: string;
}
export interface KillPortResult {
  port: number; protocol: ProtocolFilter; force: boolean;
  listeners: PortListener[]; processes: KillProcessResult[];
  remainingListeners: PortListener[]; success: boolean;
}
```

`parsePort` 用正则 `^\d+$` 后再检查安全整数和范围；`parseProtocol` 将空值映射为 `all`。`killPort` 首次查询后按 PID 建立 Map，拒绝 `selfPid`，逐一调用 `terminateProcess`；错误对象中 `code === 'ESRCH'` 视为成功。完成后立即查询一次，若仍有监听者则每 100ms 再查，最多 10 次；最终以所有进程结果和残留监听记录计算 `success`。

- [ ] **Step 5: 运行测试与类型检查**

Run: `npx vitest run tests/port.test.ts && npm run typecheck`
Expected: 所有 `port.test.ts` 测试 PASS，TypeScript 无错误。

- [ ] **Step 6: 提交**

```bash
git add src/core/port-platform.ts src/core/port.ts tests/port.test.ts
git commit -m "feat: 添加端口管理核心编排"
```

### Task 2: 安全子进程执行器与 Windows 适配器

**Files:**
- Create: `src/utils/process.ts`
- Create: `src/core/port-windows.ts`
- Create: `tests/port-windows.test.ts`

**Interfaces:**
- Consumes: `PortPlatformAdapter`, `PortListener`, `ProtocolFilter`
- Produces: `CommandRunner(file, args): Promise<{stdout: string; stderr: string}>`
- Produces: `createWindowsPortAdapter(runner?: CommandRunner): PortPlatformAdapter`

- [ ] **Step 1: 写 Windows 解析与命令参数失败测试**

用 runner mock 返回 PowerShell `ConvertTo-Json -Compress` 数组，覆盖单对象/数组/空输出、缺失 Path、TCP Listen、UDP 端点以及终止参数：

```ts
it('强制终止使用 Stop-Process -Force', async () => {
  const runner = vi.fn().mockResolvedValue({ stdout: '', stderr: '' });
  const adapter = createWindowsPortAdapter(runner);
  await adapter.terminateProcess(42, true);
  expect(runner).toHaveBeenCalledWith('powershell.exe', expect.arrayContaining([
    '-NoProfile', '-NonInteractive', '-Command', 'Stop-Process -Id 42 -Force -ErrorAction Stop',
  ]));
});
```

- [ ] **Step 2: 确认测试失败**

Run: `npx vitest run tests/port-windows.test.ts`
Expected: FAIL，Windows 适配器模块不存在。

- [ ] **Step 3: 实现无 shell 执行器**

在 `src/utils/process.ts` 用 `node:child_process` 的 `execFile` 和 `node:util` 的 `promisify` 实现 `runCommand`，设置 `windowsHide: true`、UTF-8、10 秒 timeout 和 4 MiB maxBuffer；保留原始错误的 `code`、stderr，并将 `ENOENT` 转为包含可执行文件名的中文错误。

- [ ] **Step 4: 实现 Windows 适配器**

PowerShell 查询脚本按协议调用 `Get-NetTCPConnection -LocalPort <port> -State Listen` 和 `Get-NetUDPEndpoint -LocalPort <port>`，为每项调用 `Get-Process -Id`，构造 `Protocol/Address/Port/Pid/ProcessName/Executable` 后统一 `ConvertTo-Json -Compress`。将端口作为经过 `parsePort` 的数字插入固定脚本；解析时同时接受对象和数组。正常终止脚本为 `Stop-Process -Id <pid> -ErrorAction Stop`，强制终止增加 `-Force`。

- [ ] **Step 5: 运行测试**

Run: `npx vitest run tests/port-windows.test.ts tests/port.test.ts && npm run typecheck`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add src/utils/process.ts src/core/port-windows.ts tests/port-windows.test.ts
git commit -m "feat: 添加 Windows 端口适配器"
```

### Task 3: Linux 与 macOS 适配器及平台选择

**Files:**
- Create: `src/core/port-linux.ts`
- Create: `src/core/port-darwin.ts`
- Modify: `src/core/port-platform.ts`
- Create: `tests/port-linux.test.ts`
- Create: `tests/port-darwin.test.ts`
- Create: `tests/port-platform.test.ts`

**Interfaces:**
- Produces: `createLinuxPortAdapter(runner?, procReader?): PortPlatformAdapter`
- Produces: `createDarwinPortAdapter(runner?): PortPlatformAdapter`
- Produces: `getPortPlatformAdapter(platform = process.platform): PortPlatformAdapter`

- [ ] **Step 1: 写 Linux 失败测试**

固定 `ss -H -ltnp` 与 `ss -H -lunp` 样例，验证 IPv4/IPv6 地址、`users:(("node",pid=42,fd=20))` PID/名称解析、`/proc/42/exe` 路径补充、缺少 `ss` 的中文安装提示，以及 `SIGTERM`/`SIGKILL` 选择。

- [ ] **Step 2: 写 macOS 与平台选择失败测试**

固定 `lsof -nP -Fpcn -iTCP:8080 -sTCP:LISTEN` 和 `-iUDP:8080` 字段样例，验证 `p/c/n` 记录解析、IPv6 地址及 PID 去重；验证 `win32/linux/darwin` 返回对应适配器，`freebsd` 抛出“不支持的平台”。

- [ ] **Step 3: 确认测试失败**

Run: `npx vitest run tests/port-linux.test.ts tests/port-darwin.test.ts tests/port-platform.test.ts`
Expected: FAIL，适配器导出不存在。

- [ ] **Step 4: 实现 Linux 适配器**

查询 `all` 时分别执行 TCP、UDP 两条 `ss` 命令并合并；只接受本地端口严格等于目标端口的行。注入 `procReader`，默认使用 `readFile('/proc/<pid>/comm')` 与 `readlink('/proc/<pid>/exe')`，读取失败时保留 `ss` 中进程名并省略 executable。终止使用 `process.kill(pid, force ? 'SIGKILL' : 'SIGTERM')`。

- [ ] **Step 5: 实现 macOS 适配器与选择器**

macOS 对 TCP/UDP 分别执行 lsof 参数数组并解析 field output；退出码 1 且 stdout 为空按“无结果”处理，`ENOENT` 转为安装 `lsof` 的提示。进程路径通过 `ps -p <pid> -o comm=` 补充。`getPortPlatformAdapter` 用 switch 创建三个平台适配器，默认分支抛出明确错误。

- [ ] **Step 6: 运行测试与提交**

Run: `npx vitest run tests/port-linux.test.ts tests/port-darwin.test.ts tests/port-platform.test.ts && npm run typecheck`
Expected: 全部 PASS。

```bash
git add src/core/port-linux.ts src/core/port-darwin.ts src/core/port-platform.ts tests/port-linux.test.ts tests/port-darwin.test.ts tests/port-platform.test.ts
git commit -m "feat: 添加 Unix 端口适配器"
```

### Task 4: CLI 命令、文本/JSON 输出与入口注册

**Files:**
- Create: `src/commands/port.ts`
- Modify: `src/index.ts`
- Modify: `src/utils/output.ts`
- Create: `tests/port-command.test.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `parsePort`, `parseProtocol`, `findPortListeners`, `killPort`, `getPortPlatformAdapter`
- Produces: `registerPortCommand(program: Command, adapter?: PortPlatformAdapter): void`
- Produces: `formatTable(headers: string[], rows: string[][]): string`

- [ ] **Step 1: 写命令失败测试**

用独立 Commander 实例调用 `registerPortCommand(program, adapter)` 注入模拟适配器，spy `console.log/error`，覆盖 show 表格、show JSON、空结果、kill 成功、kill 部分失败置 `process.exitCode = 1`、非法端口/协议结构化错误。断言 JSON 的 `listeners` 是终止前快照，`remainingListeners` 是复查结果。

- [ ] **Step 2: 确认测试失败**

Run: `npx vitest run tests/port-command.test.ts`
Expected: FAIL，`registerPortCommand` 不存在。

- [ ] **Step 3: 实现表格格式化与端口命令**

`formatTable` 根据每列最大字符串长度补空格，不依赖 ANSI 宽度。`port show` 输出 `PROTOCOL ADDRESS PORT PID PROCESS EXECUTABLE`；`port kill` 输出每个 PID 的 `PID PROCESS RESULT`，失败原因写入结果行。JSON 直接输出规范对象。捕获异常时调用既有 `printError`；结果 `success === false` 时输出完整结果后设置 `process.exitCode = 1`。

- [ ] **Step 4: 注册命令**

在 `src/index.ts` 调用 `registerPortCommand(program)`；未传适配器时由命令模块调用 `getPortPlatformAdapter()`。版本发布不属于本功能实现范围，保持现有版本不变。

- [ ] **Step 5: 运行命令层测试与构建**

Run: `npx vitest run tests/port-command.test.ts tests/output.test.ts && npm run typecheck && npm run build`
Expected: 测试 PASS，类型检查成功，`dist/index.js` 构建成功。

- [ ] **Step 6: 提交**

```bash
git add src/commands/port.ts src/index.ts src/utils/output.ts tests/port-command.test.ts
git commit -m "feat: 添加 port show 与 port kill 命令"
```

### Task 5: 文档、真实平台冒烟验证与最终质量门禁

**Files:**
- Modify: `README.md`
- Modify: `docs/project-overview.md`
- Create: `tests/port-integration.test.ts`
- Create: `tests/fixtures/tcp-server.mjs`

**Interfaces:**
- Consumes: 构建后的 `dist/index.js` 命令入口
- Produces: 用户使用说明与条件式 TCP 集成验证

- [ ] **Step 1: 写条件式 TCP 集成测试**

在 `tests/fixtures/tcp-server.mjs` 使用 `node:net` 监听 `127.0.0.1:0`，通过 `process.send({ port })` 返回实际端口。集成测试以 `fork` 启动该文件，执行 `node dist/index.js port show <port> --protocol tcp --json` 并断言包含子进程 PID；再执行 `port kill` 并等待子进程退出，最后重复 kill 并断言退出码 0。若当前平台所需系统命令不存在，仅跳过该集成用例并给出 skip reason；单元测试仍必须运行。

- [ ] **Step 2: 更新 README**

加入完整命令示例、字段说明、正常终止与 `--force` 区别、TCP/UDP 默认行为、无占用幂等语义，以及 Windows 权限、Linux `ss`、macOS `lsof` 依赖说明。

- [ ] **Step 3: 更新项目概览**

在目录结构和功能说明中加入 port 命令及新增 core/platform 文件，记录无 shell 参数数组、终止后复查和跨平台适配决策；版本号保持与 `package.json` 当前值一致。

- [ ] **Step 4: 执行全量验证**

Run: `npm test && npm run typecheck && npm run build && git diff --check`
Expected: 全部测试 PASS（不满足系统工具条件的集成测试明确 SKIP），类型检查和构建成功，`git diff --check` 无输出。

- [ ] **Step 5: 手工冒烟**

Run: `node dist/index.js port show 65535 --json`
Expected: 输出 `{"port":65535,"protocol":"all","listeners":[]}` 或真实监听记录，退出码 0；不得输出非 JSON 文本到 stdout。

- [ ] **Step 6: 提交**

```bash
git add README.md docs/project-overview.md tests/port-integration.test.ts tests/fixtures/tcp-server.mjs
git commit -m "docs: 完善端口管理说明与集成验证"
```
