# 代理支持功能设计文档

日期：2026-07-10
状态：已确认
关联：`2026-07-10-toolkit-cli-design.md`、`2026-07-10-ip-geo-design.md`

## 1. 目标

Node.js 内置 fetch 默认不读取代理环境变量，导致 toolkit-cli 在用户配置了 `HTTP_PROXY` 时仍然直连。本设计让所有命令的网络请求：

1. 默认尊重 `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` 环境变量（含小写变体），行为对齐 curl/git
2. 支持 `--proxy <url>` 显式指定代理、`--no-proxy` 强制直连（全局选项）
3. `ip` 命令新增 `--check-proxy`，标注本次请求是否经由代理及代理地址

## 2. 行为定义

### 2.1 代理决策优先级（从高到低）

| 情形 | 行为 |
|---|---|
| `--proxy <url>` | 强制走指定代理（支持 `http://`、`https://`，可含认证信息如 `http://user:pass@host:port`） |
| `--no-proxy` | 强制直连，忽略所有代理环境变量 |
| 默认 | 尊重 `http_proxy` / `HTTP_PROXY` / `https_proxy` / `HTTPS_PROXY` / `no_proxy` / `NO_PROXY`，与 curl 语义一致；同名大小写并存时**小写优先** |
| 无选项且无环境变量 | 直连（与现有行为完全相同） |

- `--proxy` 与 `--no-proxy` 同时出现时按 commander 默认语义：写在后面的生效
- 两个选项为**全局选项**，`ip` 及未来所有命令自动继承

### 2.2 命令示例

```
toolkit-cli ip --proxy http://127.0.0.1:7890   # 强制走指定代理
toolkit-cli ip --no-proxy                       # 强制直连（对比真实 IP）
toolkit-cli ip --check-proxy                    # 104.28.1.2 美国 洛杉矶 (经由代理 http://127.0.0.1:7890)
toolkit-cli ip --check-proxy --no-proxy         # 1.2.3.4 中国 上海 中国电信 (直连)
```

### 2.3 --check-proxy 标注规则

- 标注反映**本次 IP 主查询请求（HTTPS）**实际使用的代理模式，直接复用代理决策结果，不发额外请求
- 走 `--proxy` → `(经由代理 <url>)`；走环境变量 → 同格式，代理地址取对 HTTPS 请求生效的 `https_proxy`/`HTTPS_PROXY`
- 直连（无配置 / `--no-proxy` / 仅设置了 `HTTP_PROXY` 而无 HTTPS 代理变量）→ `(直连)`
- 不加 `--check-proxy` 时输出与现有格式完全一致，保持向后兼容

### 2.4 JSON 结构

`--check-proxy --json` 时增加 `proxy` 字段（不加 `--check-proxy` 则无此字段）：

```json
{
  "ip": "104.28.1.2",
  "version": 4,
  "source": "ipify",
  "geo": { "country": "美国", "region": "加利福尼亚", "city": "洛杉矶", "isp": "Cloudflare", "source": "ip-api" },
  "proxy": { "used": true, "url": "http://127.0.0.1:7890", "source": "HTTPS_PROXY" }
}
```

- `proxy.source` 取值：`--proxy` / `https_proxy` / `HTTPS_PROXY`
- 直连时为 `{ "used": false }`（无 `url` / `source` 字段）

## 3. 实现结构

### 3.1 新依赖

`package.json` 增加运行时依赖 `undici`（Node 内置 fetch 的同源库；内置版本未暴露代理类，需显式安装以使用 `ProxyAgent` / `EnvHttpProxyAgent` / `setGlobalDispatcher`）。

### 3.2 新模块 src/core/proxy.ts

决策与副作用分离，保证决策逻辑可单测：

```ts
export type ProxyMode =
  | { mode: 'explicit'; url: string }                       // --proxy
  | { mode: 'env'; httpsProxy?: { url: string; source: string } }  // 存在代理环境变量
  | { mode: 'direct' };                                     // --no-proxy 或无任何配置

// 纯函数：proxyOpt 为 commander 解析值（string | false | undefined），env 可注入便于测试
export function resolveProxyMode(
  proxyOpt: string | false | undefined,
  env?: NodeJS.ProcessEnv,
): ProxyMode;

// 根据决策设置全局 dispatcher：explicit → ProxyAgent(url)；env → EnvHttpProxyAgent；direct → 不设置
export function setupProxy(mode: ProxyMode): void;
```

- `resolveProxyMode` 规则：
  - `proxyOpt` 为字符串 → 校验 URL（`new URL` 可解析且协议为 `http:`/`https:`，否则抛错）→ `explicit`
  - `proxyOpt === false` → `direct`
  - 否则检查四个代理环境变量：任一存在 → `env`，并从 `https_proxy` → `HTTPS_PROXY`（小写优先）取 `httpsProxy`；都不存在 → `direct`
- `env` 模式下即使 `httpsProxy` 为空（仅设了 `HTTP_PROXY`）也设置 `EnvHttpProxyAgent`，使 HTTP 请求（如 ip-api.com 归属地源）正确走代理；`NO_PROXY` 排除逻辑由 `EnvHttpProxyAgent` 内部处理

### 3.3 src/index.ts

- program 上定义全局选项 `--proxy <url>`、`--no-proxy`
- 注册 `preAction` 钩子：解析全局选项 → `resolveProxyMode` → `setupProxy`，任何命令执行前完成，命令层对代理无感知
- URL 校验失败在钩子中抛错，走统一错误出口（见第 4 节）

### 3.4 src/commands/ip.ts

- 新增选项 `--check-proxy`
- 开启时通过 `resolveProxyMode`（与钩子同一决策，输入相同故结果一致）获取标注信息：
  - 文本模式：末尾追加 ` (经由代理 <url>)` 或 ` (直连)`
  - JSON 模式：附加 `proxy` 字段
- `src/core/ip.ts`、`src/core/geo.ts` 零改动——全局 dispatcher 对 fetch 透明生效

## 4. 错误处理

- `--proxy` 传入非法 URL 或非 http/https 协议：立即报错退出（码 1），错误信息如 `无效的代理地址：foo（仅支持 http:// 或 https://）`；`--json` 模式下 stderr 输出 `{"error":"..."}`，与现有约定一致
- 代理不可达/拒绝连接：不做特判——各 IP 服务的 fetch 自然失败并顺序兜底，全部失败时错误信息汇总各源失败原因（自然包含连接错误）

## 5. 已知边界（写入 README）

- 若 `NO_PROXY` 恰好包含 IP 查询服务的域名，实际请求直连但 `--check-proxy` 仍标注代理地址。不复刻 undici 的逐域名匹配逻辑，接受此偏差
- IP 主查询走 HTTPS，归属地源 1（ip-api.com）走 HTTP，二者可能因 `HTTP_PROXY`/`HTTPS_PROXY` 配置不同而走不同链路；`--check-proxy` 只标注主查询

## 6. 测试

`tests/proxy.test.ts`（`resolveProxyMode` 纯函数，注入 env）：

1. `--proxy` 显式 URL → `explicit`
2. `--proxy` 非法 URL / `socks://` 协议 → 抛错
3. `proxyOpt === false`（`--no-proxy`）→ `direct`（即使环境变量存在）
4. 无选项、无环境变量 → `direct`
5. `https_proxy` 与 `HTTPS_PROXY` 并存 → 小写优先
6. 仅 `HTTP_PROXY` → `env` 且 `httpsProxy` 为 undefined

`tests/ip.test.ts` 增补（mock 决策结果）：

7. `--check-proxy` 文本模式：代理标注 / 直连标注
8. `--check-proxy --json`：`proxy` 字段结构（used/url/source 与 used:false 两种）
9. 不加 `--check-proxy`：输出与现有格式一致（回归）

真实冒烟：设置 `HTTPS_PROXY` 后运行 `ip --check-proxy` 看到代理出口 IP 与标注；`--no-proxy` 恢复真实 IP。

## 7. 文档

README 命令示例增加 `--proxy` / `--no-proxy` / `--check-proxy`；"AI Agent 调用约定"下方补充代理行为说明（默认尊重环境变量、优先级、已知边界）。

## 8. 非目标

- SOCKS 代理（`socks://`，undici ProxyAgent 不支持）
- 读取 Windows 系统代理设置（注册表/WinINET）
- 代理出口 IP 与直连 IP 的双请求对比（如需对比，手动执行两次：`ip` 与 `ip --no-proxy`）
- PAC 脚本、代理自动发现
