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
