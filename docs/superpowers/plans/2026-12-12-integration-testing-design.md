# toolkit-cli 集成测试工具技术方案

日期：2026-12-12。状态：已批准并实现，当前采用正式 `toolkit-cli` 单入口。三个诊断命令已完成真实MySQL和订单验收；正式入口整合的实施与最新结果见 [整合方案](./2026-12-12-formal-cli-integration.md)。历史实现验收见 [验收报告](./2026-12-12-integration-testing-verification.md)，历史账本见 [实施计划](./2026-12-12-integration-testing-implementation.md)。

正式入口最终验证：103项源码测试（含2项真实MySQL集成）、6项产物测试通过，单入口构建和类型检查通过；订单正例0/0/0、负例3/3/3。本轮资源已清理，原29容器/23卷保留，无提交推送。

## 目标与范围

正式工具同时提供 `ip`、`http`、`logs`、`mysql`。IP保持原有功能和输出兼容；三个诊断命令分别执行HTTP请求及业务断言、本机日志查询、MySQL只读查询与结果验证。订单号由人读取并传递，首版不做自动编排、自动提取变量、轮询、重试、共享状态或MCP服务。

包仍为 `@jason.bourne/toolkit-cli`；唯一bin为 `toolkit-cli → dist/index.js`。业务模块按职责分离，诊断实现放在 `src/diagnostics`，公开命令、示例及构建入口没有版本目录或第二命令名。

## 现状与架构依据

- `src/index.ts` 是唯一启动入口，`src/cli.ts` 创建commander程序，注册四个命令并处理退出码/信号。
- 原IP实现保留在 `src/commands/ip.ts`、`src/core/{ip,geo,proxy}.ts`、`src/utils/output.ts`。原四组27项单测保留。
- IP沿用全局代理初始化，但根preAction只对IP执行；HTTP用请求级dispatcher，日志/MySQL不初始化HTTP代理。HTTP本地代理选项优先于根选项，再按环境变量决策，显式直连忽略环境。
- `src/diagnostics/commands` 负责解析参数、预先加载断言并调用core；`core` 负责受限I/O；`shared` 负责有限文件读取、断言、错误和结果信封。
- TypeScript ESM、commander、undici、mysql2、node-sql-parser；tsup单入口构建。Node声明>=22.19.0，实际已在Node24验证，最低版本仍待验证。

## 命令与订单示例

示例假设已有本机测试订单服务和最小SELECT测试账号；公开示例文件位于 `docs/examples/diagnostics`。未安装/link时用 `node dist/index.js` 替代 `toolkit-cli`。

```powershell
toolkit-cli http --url 'http://127.0.0.1:8080/orders/O-1001' --no-proxy --expect-status 200 --assert-file ./docs/examples/diagnostics/http-order.json --json
$LASTEXITCODE
toolkit-cli logs --file ./orders.log --contains 'O-1001' --min-matches 1 --json
$LASTEXITCODE
toolkit-cli mysql --config ./mysql-readonly.json --sql-file ./docs/examples/diagnostics/order.sql --params-file ./docs/examples/diagnostics/order-params.json --assert-file ./docs/examples/diagnostics/mysql-order.json --json
$LASTEXITCODE
```

人确认每条结果后决定下一步；三个命令没有自动依赖。HTTP正例JSON为 `{"data":{"orderId":"O-1001","status":"PAID"}}`，SQL为 `SELECT order_no, status FROM orders WHERE order_no = ? LIMIT 2`，参数JSON为 `["O-1001"]`；HTTP断言验证订单号/PAID，数据库断言验证一行/PAID。日志实际读取服务新生成的订单事件。

## 输入输出与错误契约

诊断命令JSON成功/断言失败stdout是单个 `{schemaVersion:1,command,ok,data,assertions}` 对象，断言项含path/op/passed，不默认回显actual/expected；执行失败stdout为空。错误在stderr：`{"error":"脱敏说明","code":"错误类型"}`。文本模式使用摘要和安全错误。

| 退出码 | 诊断命令含义 |
|---|---|
| 0 | 操作完成且全部断言通过，或帮助/版本 |
| 1 | 超时、网络/认证/文件/解析错误、数据超限 |
| 2 | 参数/配置/断言定义/SQL策略无效，动作前拒绝 |
| 3 | 操作完成但状态/业务/匹配数断言失败，保留完整有界结果 |
| 130 | 中断；取消操作并释放资源 |

IP继续使用原0/1行为和原JSON字段/错误对象；IP代理无效时仍输出原错误并阻止请求。根/子命令的诊断解析错误走2；帮助/版本不触发任何I/O。

错误优先顺序：预检→执行→完整性/上限→断言。禁止对截断结果返回通过。错误不回显原始SQL、参数、连接配置、请求头或带秘密的底层异常；响应正文和日志原文仍由调用者控制敏感数据边界。

## 公共断言与读取边界

- 断言文件最大64KiB，1–100项，根仅assertions，每项仅path/op/value。path仅RFC6901 JSON Pointer，支持~0/~1及空字符串根路径，只访问自有字段。
- eq/ne按JSON类型和结构严格比较，不进行数字/字符串转换；exists的value为布尔，区分missing与null；gt/gte/lt/lte仅数值。missing除exists外判失败。不支持脚本、eval、正则、JSONPath或网络引用。
- 参数要求有界整数；配置、SQL、参数、头文件各有64KiB限制。明确文件路径可在工作区外，但只读普通文件，拒绝链接/重定向、目录和设备。
- 固定打开句柄和起始大小，检查真实路径、文件标识、截短/替换；不作为恶意多租户文件沙箱。无历史、遥测、自动落盘、目录扫描或隐式主目录配置。
- 超时默认10000、最大60000毫秒，覆盖执行阶段；配置文件读取有大小限制。中断/异常关闭本命令独占资源，不改变其他命令的连接状态。

## HTTP

必填--url，仅http/https且拒绝URL内认证。method默认GET，允许GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS；--body-file最大1MiB，GET/HEAD禁止；--headers-file是字符串映射，可用`{"env":"VARIABLE"}`引用完整认证值，缺变量/CRLF/传输控制头覆盖均拒绝。

默认期望2xx；--expect-status支持单个100–599；--assert-file根为 `{status,headers,body}`。响应流式累计最大2MiB；JSON Content-Type严格解析，其他为UTF-8文本，HEAD body=null。不重试、不跟随重定向、不关闭TLS校验。仅http/https代理；请求级dispatcher最终销毁。

响应authorization/cookie/set-cookie/proxy-authorization头不输出，错误不泄露URL查询值/代理密码。正文和自定义头可能有业务敏感信息。允许本机/私网诊断，定位为受信操作者本机CLI，不是多租户URL代理。

## 本机日志

--file明确单个普通文件；--contains为非空、大小写敏感的单行字面量。min-matches默认1允许0；max-results默认100、最大1000；max-bytes默认10MiB、最大100MiB；单行64KiB。严格UTF-8，支持BOM/CRLF，拒绝NUL和非法编码。

按打开时大小逐行扫描，返回 `{matches:[{line,text}],matchCount,scannedBytes}`。只读快照，追加不跟随；无多文件/glob/目录/压缩包/SSH/follow/多行事件。超限、截短、替换或超时失败，不返回部分成功；无匹配默认3，min-matches=0时可0。日志不支持任意断言文件。

## MySQL只读查询

--config、--sql-file必填；params-file默认空数组，只允许null/布尔/有限数字/字符串；assert-file根为 `{columns,rows,rowCount}`。max-rows默认100、最大1000，完整data结果上限2MiB。无断言零行合法，需要非空须显式断言。

配置只接受host/port/database/user/passwordEnv/tls，密码仅取指定环境变量，不接受命令行密码或明文配置。TLS默认校验证书链，自定义CA相对配置文件；仅本机隔离测试可显式tls:false，但MySQL8默认认证可能拒绝无TLS公钥检索，推荐指定CA的TLS，不放宽驱动安全默认值。

安全边界是受限SELECT AST、参数绑定/禁多语句及local infile、独立最小SELECT账号和只读事务。SQL完整解析后递归白名单，仅明确列、普通表/JOIN、WHERE/GROUP/HAVING/ORDER/LIMIT及COUNT/SUM/MIN/MAX/AVG；允许COUNT(*)，拒绝SELECT *、CTE、UNION、子查询、变量、锁、INTO和其他函数/未知节点。ASCII标识符；LIMIT/OFFSET只接受非负字面整数；保守拒绝分号和注释标记，即使位于字符串中，复杂值应绑定参数。

AST收紧原LIMIT count至min(original,maxRows+1)，无LIMIT补maxRows+1，保留offset/order/group，超过maxRows失败。流式prepared execute保留参数绑定，BIGINT/DECIMAL/日期为字符串、NULL保留，二进制/重复列拒绝。正常ROLLBACK/end；异常或取消销毁独占连接及底层流，防止半开远端阻塞进程退出。驱动仍需先解码单行，不承诺任意大行零缓冲。

账号权限由隔离环境管理员准备，CLI不建表/赋权/迁移/写业务数据；HTTP代理环境不参与数据库连接。首版仅承诺已验证MySQL8.0场景，不承诺MariaDB或任意SQL方言。

## 文件与验收

| 文件 | 职责 |
|---|---|
| src/index.ts、src/cli.ts | 正式单入口，四命令、IP代理兼容、信号/退出码 |
| src/diagnostics/commands/* | 参数、断言预检、结果输出 |
| src/diagnostics/core/* | HTTP、日志、MySQL及SQL策略 |
| src/diagnostics/shared/* | 有限读取、断言、安全错误/输出 |
| tests/diagnostics/*、原tests四组 | 诊断行为、正式产物、真实MySQL、IP回归 |
| package.json、package-lock.json、tsup.config.ts | 单bin/单构建入口、依赖与检查命令 |
| docs/examples/diagnostics/* | 四命令共享入口的订单示例与隔离库说明 |

验收按整合方案F1–F7：正式单入口/打包、旧IP0/1与JSON、代理作用域、源码/类型/产物、真实MySQL、三步订单正负例、资源清理与原工作区保留。详细业务边界矩阵和历史证据位于验收报告；本轮正式入口的实际结果在整合方案追加，未执行项不记为通过。

开发命令：npm test、npm run typecheck、npm run test:cli、显式隔离配置的npm run test:mysql、npm pack --dry-run。项目无lint脚本。真实数据库只在任务专属容器与随机本机端口运行，先记录已有容器/卷，按任务标签/ID/卷归属精确清理，不操作共享数据库。

自动编排、提取变量、跨步骤依赖/报告、轮询和重试属于后续独立需求。Node22最低版本、HTTPS代理链路、全部文件系统竞态仍需后续专门验证；本次不升级无关依赖或发布。
