# toolkit-cli

日常效率 CLI 工具集，所有命令支持 `--json` 结构化输出，方便 AI Agent 通过命令行调用。

## 安装

```bash
npm install -g @jason.bourne/toolkit-cli
```

要求 Node.js >= 22.19.0（现有 commander 15 / undici 8 的实际依赖下限）。

## 命令

| 命令 | 用途 |
| --- | --- |
| `ip` | 查询本机外网 IP 及归属地 |
| `port show / kill` | 查询或终止监听指定端口的进程 |
| `http` | 发送 HTTP 请求并检查状态码、业务断言 |
| `logs` | 只读检索本机日志并检查匹配数量 |
| `mysql` | 执行受限只读 SQL 并检查结果断言 |

使用 `toolkit-cli <命令> --help` 查看完整参数；端口子命令使用 `toolkit-cli port show --help` 或 `toolkit-cli port kill --help`。

### ip — 查询本机外网 IP 及归属地

```bash
toolkit-cli ip                # 输出 IP 及归属地，如：1.2.3.4 中国 上海 中国电信
toolkit-cli ip --no-geo       # 只输出 IP：1.2.3.4
toolkit-cli ip --ipv6         # 查询 IPv6 地址
toolkit-cli ip --check-proxy  # 末尾标注代理使用情况，如：1.2.3.4 中国 上海 中国电信 (直连)
toolkit-cli ip --json         # {"ip":"1.2.3.4","version":4,"source":"ipify","geo":{"country":"中国","region":"上海","city":"上海","isp":"中国电信","source":"ip-api"}}
```

IP 查询依次尝试 ipify、ip.sb、icanhazip，单个服务超时 5 秒自动切换，全部失败时退出码为 1。
归属地依次尝试 ip-api.com（中文）、ipwho.is（英文），查询失败时自动降级为只输出 IP（不报错）；JSON 模式下归属地失败或 `--no-geo` 时省略 `geo` 字段。

### port — 查询或关闭指定端口

```bash
toolkit-cli port show 8080                    # 展示 TCP/UDP 监听应用
toolkit-cli port show 8080 --protocol tcp     # 仅查询 TCP
toolkit-cli port show 8080 --json             # 结构化输出
toolkit-cli port kill 8080                    # 正常终止所有监听进程
toolkit-cli port kill 8080 --force            # 强制终止
toolkit-cli port kill 8080 --protocol udp --json
```

查询结果包含协议、监听地址、端口、PID、进程名及可获取的可执行路径。同一 PID 只终止一次；正常终止后仍被占用时命令失败并提示使用 `--force`，不会自动升级为强制终止。端口未被占用时 `show` 与 `kill` 都返回成功，便于脚本重复调用。

支持 Windows、Linux 和 macOS。Windows 使用 PowerShell 网络命令；Linux 需要 `ss`（通常由 `iproute2` 提供）；macOS 需要 `lsof`。查看其他用户或终止受保护进程可能需要管理员/root 权限，工具不会自动提权。UDP 结果表示绑定该本地端口的端点。

### http — HTTP 请求及业务断言

```bash
toolkit-cli http --url http://127.0.0.1:8080/health --no-proxy
toolkit-cli http --url http://127.0.0.1:8080/orders/O-1001 --expect-status 200 --assert-file ./docs/examples/diagnostics/http-order.json --json
toolkit-cli http --url http://127.0.0.1:8080/orders --method POST --headers-file ./headers.json --body-file ./body.json --json
```

必填 `--url`，仅支持 HTTP/HTTPS；`--method` 默认 GET。默认检查响应状态为 2xx，可用 `--expect-status` 指定单个状态码，或用 `--assert-file` 检查响应业务字段。`--headers-file` 读取 JSON 请求头，`--body-file` 读取请求正文（GET/HEAD 不允许正文）。不自动重试或跟随重定向。

支持 `--proxy`、`--no-proxy`、`--timeout-ms` 和 `--json`；超时默认 10000 毫秒，上限 60000 毫秒。

### logs — 只读查询本机日志

```bash
toolkit-cli logs --file ./docs/examples/diagnostics/orders.log --contains O-1001
toolkit-cli logs --file ./docs/examples/diagnostics/orders.log --contains O-1001 --min-matches 1 --json
toolkit-cli logs --file ./app.log --contains ERROR --min-matches 0 --max-results 50 --json
```

必填 `--file` 和 `--contains`。仅查询一个普通 UTF-8 本机文件，按大小写敏感的单行字面量匹配，返回匹配行及行号；不使用正则、不跟随文件增长。`--min-matches` 默认 1，允许 0；匹配不足时断言失败。

`--max-results` 默认 100、上限 1000；`--max-bytes` 默认 10485760（10 MiB）、上限 104857600（100 MiB）。超限时报错。支持 `--timeout-ms`（默认 10000，上限 60000 毫秒）和 `--json`。

### mysql — MySQL 受限只读查询

```bash
toolkit-cli mysql --config ./mysql-readonly.json --sql-file ./docs/examples/diagnostics/order.sql --params-file ./docs/examples/diagnostics/order-params.json --json
toolkit-cli mysql --config ./mysql-readonly.json --sql-file ./docs/examples/diagnostics/order.sql --params-file ./docs/examples/diagnostics/order-params.json --assert-file ./docs/examples/diagnostics/mysql-order.json --max-rows 100 --json
```

必填 `--config`（连接配置 JSON）和 `--sql-file`（受限单条 SELECT 文件）。`--params-file` 接受 JSON 值数组，用于绑定 SQL 中的 `?` 参数；`--assert-file` 检查查询结果。`--max-rows` 默认 100、上限 1000；支持 `--timeout-ms`（默认 10000，上限 60000 毫秒）和 `--json`。

使用仅具备 SELECT 权限的账号；密码从配置的 `passwordEnv` 指定环境变量读取，TLS 默认校验证书。SQL 拒绝写操作、`SELECT *`、多语句、注释、子查询等不支持的语法。配置示例、允许的 SQL 范围及隔离数据库准备步骤见 [诊断命令使用与验收](docs/examples/diagnostics/README.md)。

### 代理

`ip` 和 `http` 的网络请求默认尊重 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` 环境变量（含小写变体，同名大小写并存时小写优先）。根代理选项用于 IP/HTTP，HTTP 命令本地选项优先；日志和 MySQL 不使用 HTTP 代理。

```bash
toolkit-cli ip --proxy http://127.0.0.1:7890  # 强制走指定代理（优先于环境变量）
toolkit-cli ip --no-proxy                     # 强制直连，忽略代理环境变量
toolkit-cli ip --check-proxy --json           # JSON 增加 proxy 字段：{"used":true,"url":"http://127.0.0.1:7890","source":"HTTPS_PROXY"}
```

已知边界：仅支持 http/https 代理（不支持 SOCKS）；`--check-proxy` 标注基于代理配置推断 IP 主查询（HTTPS）的链路，若 `NO_PROXY` 排除了 IP 查询服务域名，或 HTTP/HTTPS 代理配置不同导致归属地请求走不同链路，标注可能与个别请求的实际链路不一致。

## AI Agent 调用约定

- stdout 只输出结果数据；错误与提示输出到 stderr
- 诊断命令 `http`、`logs`、`mysql` 的退出码：0 通过、1 执行失败、2 参数或 SQL 策略无效、3 断言失败、130 中断
- 诊断命令加 `--json` 后，成功或断言失败时 stdout 为单个 `{schemaVersion,command,ok,data,assertions}` 对象；执行失败时 stdout 为空，stderr 为错误对象
- `ip` 保留成功退出码 0、失败退出码 1；`ip` 和 `port` 的 JSON 结果使用各自的数据结构，错误对象为 `{"error":"..."}`

## 诊断命令

`http`、`logs`、`mysql` 三个诊断命令相互独立，可按以下示例手动核对同一订单：

```powershell
toolkit-cli http --url 'http://127.0.0.1:8080/orders/O-1001' --assert-file ./docs/examples/diagnostics/http-order.json --json
toolkit-cli logs --file ./docs/examples/diagnostics/orders.log --contains 'O-1001' --min-matches 1 --json
toolkit-cli mysql --config ./mysql-readonly.json --sql-file ./docs/examples/diagnostics/order.sql --params-file ./docs/examples/diagnostics/order-params.json --assert-file ./docs/examples/diagnostics/mysql-order.json --json
```

每条命令后人工检查 `$LASTEXITCODE` 并传递订单号；没有自动编排或重试。
诊断命令退出码：0 通过、1 执行失败、2 参数或 SQL 策略无效、3 断言失败、130 中断；`ip` 保留成功0、失败1。
`--json` 成功/断言失败在 stdout 返回单个结果对象，执行失败 stdout 为空，错误始终在 stderr。
根代理选项用于 IP/HTTP，HTTP 命令本地选项优先；日志/MySQL 不初始化 HTTP 代理。

详细输入边界、断言格式、订单样例和隔离 MySQL 环境见 [诊断命令使用与验收](docs/examples/diagnostics/README.md)。

## License

MIT
