# npm 发布记录

日期：2026-07-10
发布版本：`@jason.bourne/toolkit-cli@0.1.0`
npm 页面：https://www.npmjs.com/package/@jason.bourne/toolkit-cli

## 发布前检查清单

发布前确认了以下条件（均为发布成功的前提）：

| 检查项 | 命令 | 当时结果 |
|---|---|---|
| 包名是否被占用 | `npm view toolkit-cli version` | 404（未注册）——但见下文，404 不代表能发 |
| bin 入口带 shebang | 查看 `dist/index.js` 首行 | `#!/usr/bin/env node`（由 tsup.config.ts 的 `banner` 注入） |
| registry 指向官方源 | `npm config get registry` | `https://registry.npmjs.org/` |
| 已登录 npm | `npm whoami` | `jason.bourne` |
| 包内容干净 | `npm pack --dry-run` | 仅 README.md + dist/index.js + package.json，4.2 kB |
| 发布前自动构建 | package.json 的 `prepublishOnly: npm run build` | 已配置，不会发出旧产物 |

## 遇到的问题与解决

### 问题 1：403 包名相似性拦截（核心问题）

首次 `npm publish` 报错：

```
npm error 403 403 Forbidden - PUT https://registry.npmjs.org/toolkit-cli
    - Package name too similar to existing package tool-kit-cli;
      try renaming your package to '@jason.bourne/toolkit-cli'
      and publishing with 'npm publish --access=public' instead
```

原因：npm 的防仿冒（typosquatting）规则会把包名**去掉连字符后归一化比对**——`toolkit-cli` 与已存在的 `tool-kit-cli` 归一化后同为 `toolkitcli`，服务端直接拒绝。这是注册表强制规则，无参数可绕过。

**要点：发布前 `npm view <name>` 返回 404 只能说明名字未被注册，检测不出相似性拦截；相似性只有真正 publish 时才校验。**

解决：采用 npm 官方建议的 scoped 包名 `@jason.bourne/toolkit-cli`（scope 必须是自己的用户名或组织名）。`package.json` 只改 `name` 字段；**`bin` 字段与包名相互独立，安装后的命令名保持 `toolkit-cli` 不变**。

```bash
npm publish --access=public   # scoped 包默认 private，必须显式 public
```

### 问题 2：发布成功后查询 404（副本同步延迟）

`npm publish` 成功（输出 `+ @jason.bourne/toolkit-cli@0.1.0`）后，立即 `npm view` / `npm install` 均报 404，持续约 5 分钟。

判断依据：搜索接口 `https://registry.npmjs.org/-/v1/search?text=maintainer:jason.bourne` 已能查到该包，说明发布成功、只是包元数据文档的读副本滞后。等待约 5 分钟后 `npm view` 恢复正常。

**要点：新包发布后几分钟内 404 属正常，先查搜索接口确认再等待，不要重复 publish。**

## 验证

在干净目录从注册表安装并真实运行：

```powershell
mkdir verify && cd verify
npm init -y                                    # 必须先锚定目录，见下文坑 2
npm install '@jason.bourne/toolkit-cli'        # PowerShell 中 @ 开头参数必须加引号，见坑 1
node node_modules/@jason.bourne/toolkit-cli/dist/index.js ip --check-proxy --json
```

输出完整正确（IP + geo + proxy 字段），退出码 0；依赖 commander/undici 正常解析。

### 过程中的两个 PowerShell/npm 小坑

1. **PowerShell 中 `@` 开头的参数**会被解析为 splatting 运算符，报 ParserError。scoped 包名必须加引号：`npm view '@jason.bourne/toolkit-cli'`。
2. **在没有 package.json 的目录执行 `npm install <pkg>`**，npm 会沿目录树向上寻找最近的 package.json/node_modules 作为安装根，可能装到意想不到的祖先目录（本次曾误装到 `C:\Users\DELL\AppData\Local\Temp`，已用 `npm uninstall` 清理）。验证安装前先 `npm init -y` 锚定当前目录。

## 本机开发环境说明

本机全局的 `toolkit-cli` 命令是指向开发目录 `D:\code\ai\toolkit-cli` 的 npm link，与发布版无关。若要切换为正式发布版：

```bash
npm rm -g toolkit-cli
npm install -g @jason.bourne/toolkit-cli
```

## 后续发版流程

```bash
npm version patch    # 或 minor / major：升版本号 + git commit + git tag
npm publish --access=public
```

- npm 不允许重复发布同一版本号，每次发布前必须升版本
- 可在 package.json 中加 `"publishConfig": { "access": "public" }`，之后 `npm publish` 不再需要 `--access` 参数

## 用户安装方式

```bash
npm install -g @jason.bourne/toolkit-cli
toolkit-cli ip --check-proxy
```
