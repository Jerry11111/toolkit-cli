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

### http — HTTP 请求

```bash
toolkit-cli http --url 'http://127.0.0.1:8080/orders?limit=5' --no-proxy --json
toolkit-cli http --url http://127.0.0.1:8080/orders --method POST --header 'Content-Type: application/json' --body '{"orderId":"O-1001"}' --json
```

`--url` 必填，`--method` 默认 GET。`--header` 可重复传入，`--body` 直接接收正文，GET 和 HEAD 禁止正文。返回状态码、响应头和正文，完整收到 4xx 或 5xx 响应时也返回 0。不自动重试或跟随重定向。

### logs — 只读查询本机日志

```bash
toolkit-cli logs --file ./docs/examples/diagnostics/orders.log --contains O-1001 --json
```

`--file` 和 `--contains` 必填。按大小写敏感的单行字面量扫描一个 UTF-8 文件，返回匹配行、行号和匹配数。零匹配返回 0。`--max-results` 默认 100，`--max-bytes` 默认 10 MiB，超限时报错。

### mysql — MySQL 受限只读查询

```bash
toolkit-cli mysql --host 127.0.0.1 --port 3306 --database orders --user orders_ro --password-env TOOLKIT_MYSQL_PASSWORD --sql 'SELECT order_no, status FROM orders WHERE order_no = ?' --params '["O-1001"]' --json
```

主机、数据库、账号、密码环境变量名和 SQL 必填，端口默认 3306。`--params` 接收用于绑定 `?` 的 JSON 数组。使用仅具备 SELECT 权限的账号。TLS 默认校验证书，支持 `--ca-file`；`--no-tls` 仅供本机测试。零行返回 0，`--max-rows` 默认 100。

三个命令均支持 `--timeout-ms`（默认 10000 毫秒，上限 60000）和 `--json`。完整订单例子与隔离数据库准备步骤见 [诊断命令使用与验收](docs/examples/diagnostics/README.md)。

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
- 诊断命令退出码为 0 执行完成、1 执行失败、2 参数或 SQL 策略无效、130 中断
- 诊断命令使用 `--json` 时，成功输出单个 `{schemaVersion,command,ok,data,assertions}` 对象，`assertions` 为空数组。失败时 stdout 为空，stderr 输出错误对象
- `ip` 和 `port` 使用各自的 JSON 结果结构，错误对象为 `{"error":"..."}`

## License

MIT
