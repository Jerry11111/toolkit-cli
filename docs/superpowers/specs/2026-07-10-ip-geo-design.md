# ip 命令归属地功能设计文档

日期：2026-07-10
状态：已确认
关联：`2026-07-10-toolkit-cli-design.md`（原设计将归属地列为非目标，本设计正式纳入）

## 1. 目标

`toolkit-cli ip` 默认在 IP 后追加归属地信息（国家、省市、运营商），更直观；同时保留纯 IP 输出的退路。

## 2. 行为定义

```
toolkit-cli ip              # 218.82.90.223 中国 上海 中国电信
toolkit-cli ip --no-geo     # 218.82.90.223（纯 IP，脚本友好）
toolkit-cli ip --ipv6       # IPv6 同样支持归属地
toolkit-cli ip --json       # 见下方 JSON 结构
```

- 归属地查询**失败时静默降级**：只输出 IP，不输出错误，退出码仍为 0。归属地是附加信息，不得影响主功能。
- JSON 模式：归属地查询成功时携带 `geo` 对象；失败或 `--no-geo` 时**省略 `geo` 字段**，调用方以字段存在性判断。

```json
{
  "ip": "218.82.90.223",
  "version": 4,
  "source": "ip.sb",
  "geo": {
    "country": "中国",
    "region": "上海",
    "city": "上海",
    "isp": "中国电信",
    "source": "ip-api"
  }
}
```

## 3. 新模块 src/core/geo.ts

沿用现有 core 纯函数模式与多源顺序兜底套路：

```ts
export interface GeoResult {
  country: string;
  region: string;
  city: string;
  isp: string;
  source: string;   // 'ip-api' | 'ipwho.is'
}

export function getIpGeo(ip: string): Promise<GeoResult>;
export function formatGeoParts(geo: GeoResult): string[];
```

### 数据源（顺序兜底）

| 顺序 | 服务 | 端点 | 成功判定 | 字段映射 | 语言 |
|---|---|---|---|---|---|
| 1 | ip-api.com | `http://ip-api.com/json/{ip}?lang=zh-CN&fields=status,message,country,regionName,city,isp` | `status === "success"` | country / regionName / city / isp | 中文 |
| 2 | ipwho.is | `https://ipwho.is/{ip}` | `success === true` | country / region / city / connection.isp | 英文 |

- 单源超时 5000ms（`AbortSignal.timeout`），失败切换下一源
- 两源全部失败时抛错（错误信息汇总各源失败原因），由命令层捕获后静默降级
- 已知取舍：ip-api.com 免费版仅 HTTP、限流 45 次/分钟；两源语言不一致（中文优先，兜底英文），已接受

### 文本拼接规则（formatGeoParts）

按 `国家、省、市、ISP` 顺序生成字符串数组：过滤空字段（空串/undefined），**合并相邻重复值**（直辖市如"上海 上海"只保留一个）。命令层将其与 IP 用空格拼接输出。

## 4. 命令层改动 src/commands/ip.ts

- 新增选项 `--no-geo`（commander `--no-` 前缀自动映射为 `opts.geo: false`，默认 `true`）
- 查到 IP 后，若 `opts.geo !== false`，调用 `getIpGeo(ip)` 并 `try/catch`：
  - 成功：文本模式输出 `[ip, ...formatGeoParts(geo)].join(' ')`；JSON 模式在结果对象上附加 `geo`
  - 失败：按无归属地输出（静默降级）

## 5. 测试

`tests/geo.test.ts`（mock fetch）：

1. 源 1 成功返回中文归属地
2. 源 1 网络失败，降级源 2 成功（验证英文字段映射，含 `connection.isp`）
3. 源 1 返回 `status: "fail"`（如保留地址），视同失败降级
4. 两源全部失败抛错
5. `formatGeoParts`：相邻重复合并（region === city）、空字段过滤

现有 10 个测试不受影响。真实冒烟：默认输出带归属地、`--no-geo` 纯 IP、`--json` 含 geo 对象。

## 6. 非目标

- 归属地结果缓存
- 查询任意指定 IP 的归属地（当前仅查本机外网 IP）
- 离线 IP 库（GeoLite2 / qqwry）
