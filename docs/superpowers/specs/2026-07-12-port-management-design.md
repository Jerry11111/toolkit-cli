# 指定端口查询与关闭功能设计

## 背景与目标

开发过程中经常出现端口被其他进程占用的问题。本功能为 `toolkit-cli` 增加跨平台端口管理能力，让用户和 AI Agent 能够：

- 查询指定端口当前由哪些应用监听；
- 正常终止占用指定端口的所有进程；
- 在明确指定时强制终止进程；
- 在 Windows、Linux 和 macOS 上获得一致的命令及结构化输出。

本功能延续项目现有约定：人类可读的文本输出、稳定的 `--json` 输出、错误写入 stderr，并通过退出码表示整体执行结果。

## 范围

### 包含

- 查询指定端口的 TCP 和 UDP 监听者；
- 展示协议、监听地址、端口、PID、进程名及可获取的可执行文件路径；
- 按协议筛选；
- 正常或强制终止监听进程；
- 终止后复查端口状态；
- Windows、Linux、macOS 平台适配；
- 单元测试、条件式集成测试和用户文档。

### 不包含

- 展示所有端口的全量列表；
- 交互式进程选择；
- 自动提权或绕过操作系统权限；
- 自动从正常终止升级为强制终止；
- 远程主机端口管理；
- 非 Windows、Linux、macOS 平台支持。

## 命令设计

```bash
toolkit-cli port show <port>
toolkit-cli port show <port> --protocol tcp
toolkit-cli port show <port> --protocol udp
toolkit-cli port show <port> --json

toolkit-cli port kill <port>
toolkit-cli port kill <port> --protocol tcp
toolkit-cli port kill <port> --protocol udp
toolkit-cli port kill <port> --force
toolkit-cli port kill <port> --json
```

- `<port>` 必须是 `1` 到 `65535` 的整数。
- `--protocol` 只接受 `tcp` 或 `udp`；省略时同时查询或处理两种协议。
- `--force` 仅适用于 `port kill`。
- 同一 PID 即使拥有多条匹配监听记录，也只终止一次。
- `port kill` 处理所有符合端口和协议条件的监听进程。

## 数据模型与输出

统一监听记录：

```ts
interface PortListener {
  protocol: 'tcp' | 'udp';
  address: string;
  port: number;
  pid: number;
  processName: string;
  executable?: string;
}
```

### `port show`

文本模式以表格展示监听记录。JSON 模式输出稳定对象：

```json
{
  "port": 8080,
  "protocol": "all",
  "listeners": [
    {
      "protocol": "tcp",
      "address": "0.0.0.0",
      "port": 8080,
      "pid": 1234,
      "processName": "node",
      "executable": "/usr/bin/node"
    }
  ]
}
```

没有监听者时返回空数组并以退出码 `0` 结束，文本模式提示端口未被占用。

### `port kill`

JSON 模式返回匹配的监听记录、按 PID 汇总的终止结果及复查后的残留监听记录：

```json
{
  "port": 8080,
  "protocol": "all",
  "force": false,
  "listeners": [
    {
      "protocol": "tcp",
      "address": "0.0.0.0",
      "port": 8080,
      "pid": 1234,
      "processName": "node",
      "executable": "/usr/bin/node"
    }
  ],
  "processes": [
    {
      "pid": 1234,
      "processName": "node",
      "success": true
    }
  ],
  "remainingListeners": []
}
```

上例中的 `listeners` 表示执行终止前匹配到的监听记录；实现时必须保留这些记录，不因复查而覆盖。没有监听者时 `processes` 和 `remainingListeners` 均为空，退出码为 `0`。若任一进程终止失败或复查后仍存在匹配监听者，整体退出码为 `1`。

## 架构

代码沿用现有 `commands`、`core`、`utils` 分层：

- `src/commands/port.ts`：注册 `port show` 和 `port kill`，解析选项并组织文本或 JSON 输出；
- `src/core/port.ts`：平台无关的参数校验、查询编排、PID 去重、终止和复查流程；
- `src/core/port-platform.ts`：平台适配器接口、共享类型和基于 `process.platform` 的适配器选择；
- `src/core/port-windows.ts`：Windows 查询与进程终止实现；
- `src/core/port-linux.ts`：Linux 查询和进程信息实现；
- `src/core/port-darwin.ts`：macOS 查询和进程信息实现；
- `src/utils/process.ts`：安全的子进程执行封装。

平台适配器提供两个核心能力：

```ts
interface PortPlatformAdapter {
  findListeners(port: number, protocol?: 'tcp' | 'udp'): Promise<PortListener[]>;
  terminateProcess(pid: number, force: boolean): Promise<void>;
}
```

子进程调用必须使用可执行文件与参数数组，不通过 shell 拼接用户输入。

## 平台实现

### Windows

- TCP 使用 PowerShell `Get-NetTCPConnection` 查询 `State = Listen` 的端点；
- UDP 使用 `Get-NetUDPEndpoint`；
- 使用 `Get-Process` 补充进程名和可执行路径；
- 使用 `Stop-Process` 正常终止，`--force` 时增加 `-Force`；
- 优先调用系统自带 Windows PowerShell，命令不可用或权限不足时返回明确错误。

### Linux

- 使用 `ss` 查询 TCP 监听套接字和 UDP 端点；
- 从 `/proc/<pid>/comm` 与 `/proc/<pid>/exe` 补充进程信息；
- 默认通过 Node `process.kill(pid, 'SIGTERM')` 正常终止；
- `--force` 使用 `SIGKILL`；
- 缺少 `ss` 时返回带安装建议的错误，不输出不完整结果。

### macOS

- 使用 `lsof` 查询指定端口的 TCP 监听者和 UDP 端点；
- 使用 `ps` 或 `lsof` 已提供的信息补充进程名与路径；
- 默认使用 `SIGTERM`，`--force` 使用 `SIGKILL`；
- 缺少 `lsof` 时返回带安装建议的错误。

UDP 没有与 TCP 完全相同的连接监听状态。本设计将绑定指定本地 UDP 端口的端点视为该端口的监听者，并在三个平台统一使用这一语义。

## 终止流程

1. 校验端口和协议参数；
2. 查询匹配的监听记录；
3. 没有监听者时输出幂等成功结果；
4. 按 PID 去重，并拒绝终止当前 CLI 自身进程；
5. 逐个执行正常或强制终止，并保留每个 PID 的结果；
6. 在一个较短且有明确上限的时间窗口内轮询复查端口；
7. 输出执行前监听记录、终止结果和残留监听记录；
8. 任一终止失败或仍有残留监听者时置退出码为 `1`。

正常终止后进程仍在监听时，错误信息明确建议用户重新执行并增加 `--force`，但工具不会自动升级终止力度。

## 错误处理与安全性

- 非法端口和非法协议在执行系统命令前失败；
- 系统命令不存在、输出无法解析和权限不足均视为真实错误，不伪装为“端口未占用”；
- 多进程场景允许部分成功，但整体退出码为 `1`，JSON 中保留逐项结果；
- 已在查询后自行退出的进程视为终止成功；
- 不自动请求管理员或 root 权限，只提供清晰提示；
- 用户输入只作为经过校验的数字或枚举参数传递，不拼接到 shell 命令；
- 错误写入 stderr；JSON 模式下错误保持可被 `JSON.parse` 的结构化格式。

## 测试策略

### 单元测试

- 端口范围和协议校验；
- Windows、Linux、macOS 固定命令输出样例解析；
- TCP、UDP 结果标准化；
- 同一 PID 多条记录仅终止一次；
- 正常终止与 `--force` 的平台信号或参数选择；
- 无占用时幂等成功；
- 进程已自行退出；
- 部分终止失败、权限不足和系统命令缺失；
- 复查后仍被占用；
- 文本和 JSON 输出及退出码。

平台解析测试通过依赖注入或模拟子进程输出运行，不依赖测试宿主的平台。

### 集成测试

在当前平台启动临时 Node TCP 服务，验证：

1. `port show` 能识别服务和当前 PID；
2. `port kill` 能正常终止服务；
3. 再次执行 `port kill` 返回幂等成功。

UDP 主要由平台解析单元测试覆盖；只在环境能力明确且稳定时运行真实 UDP 集成测试，避免 CI 因工具或权限差异产生不稳定失败。

## 文档更新

- README 增加 `port show`、`port kill` 示例和 JSON 约定；
- 项目概览增加端口管理能力及新增模块；
- 说明 Windows/Linux/macOS 支持范围、Linux 的 `ss` 依赖、macOS 的 `lsof` 依赖；
- 说明权限不足、正常终止、`--force` 和 UDP 端点语义。

## 验收标准

- Windows、Linux、macOS 使用相同命令查询和关闭指定端口；
- 默认同时处理 TCP 与 UDP，并支持 `--protocol tcp|udp`；
- 查询结果包含协议、地址、端口、PID、进程名和可获取的可执行路径；
- 默认正常终止，只有显式 `--force` 才强制终止；
- 多监听者全部处理，同一 PID 只终止一次；
- 终止后复查端口，部分失败可观察且整体返回非零退出码；
- 无监听者时查询和终止均可幂等成功；
- 文本和 JSON 输出符合项目既有约定；
- 单元测试、类型检查和构建全部通过。
