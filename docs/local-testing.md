# 本地功能测试

正式 `toolkit-cli` 的 HTTP/日志/MySQL 使用及隔离验收见 [诊断示例](examples/diagnostics/README.md)。运行时实际最低要求 Node >=22.19.0。
`npm test` 检查源码行为；`npm run test:cli` 先构建再运行正式入口的四命令子进程验收。
`npm run test:mysql` 必须配置独立测试库，无配置将失败；不连接共享数据库。

真实运行 CLI 验证功能的三种方式（区别于 `npm test` 单元测试）。

## 方式一：全局命令（推荐）

项目已执行过 `npm link`，全局命令软链到本项目的 `dist/index.js`：

```bash
toolkit-cli ip           # 查外网 IPv4
toolkit-cli ip --ipv6    # 查 IPv6
toolkit-cli ip --json    # JSON 输出
toolkit-cli --help       # 查看帮助
```

> 注意：改了源码后要先 `npm run build`，全局命令才会生效新代码。

## 方式二：构建后直接跑产物

不依赖 link，直接执行构建产物：

```bash
npm run build
node dist/index.js ip --json
```

## 方式三：不构建直接跑源码（开发时最快）

用 tsx 即时编译 TS 运行，省去构建步骤：

```bash
npx tsx src/index.ts ip --json
```

项目未安装 tsx，首次运行 npx 会临时下载；常用的话可以 `npm install -D tsx`。

## 建议流程

改代码时用**方式三**快速验证，改完后 `npm run build` + **方式一**做最终确认（与真实安装环境一致）。
