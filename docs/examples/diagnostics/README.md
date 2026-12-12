# 诊断命令与订单验收

要求 Node >=22.19.0；本轮实际验证使用 Node24。先 `npm run build`，未安装/未 link 时用 `node dist/index.js` 替代 toolkit-cli。
正式 toolkit-cli 同时提供 ip/http/logs/mysql，以下示例均使用同一入口。HTTP 订单服务须为调用者的测试服务；本项目测试使用随机本机端口，不依赖公网。

## 手动串联

```powershell
node dist/index.js http --url 'http://127.0.0.1:8080/orders/O-1001' --no-proxy --expect-status 200 --assert-file ./docs/examples/diagnostics/http-order.json --json
$LASTEXITCODE
node dist/index.js logs --file ./docs/examples/diagnostics/orders.log --contains 'O-1001' --min-matches 1 --json
$LASTEXITCODE
node dist/index.js mysql --config ./mysql-readonly.json --sql-file ./docs/examples/diagnostics/order.sql --params-file ./docs/examples/diagnostics/order-params.json --assert-file ./docs/examples/diagnostics/mysql-order.json --json
$LASTEXITCODE
```

HTTP 服务的 JSON 正例为 `{"data":{"orderId":"O-1001","status":"PAID"}}`。人读取输出，确认同一个订单号后决定是否运行下一条命令；工具不提取变量、不自动串联、不轮询重试。
负例：HTTP 改 `--expect-status 201`；日志改 `--contains absent`；MySQL 用已知 UNPAID 的订单号 O-1002 写入自行创建的参数 JSON，但仍用 mysql-order.json。三个动作各自返回 3。

## 输出与断言

JSON stdout 为 `{schemaVersion:1,command,ok,data,assertions}`；assertions 每项仅含 path/op/passed，不回显 actual/expected。
退出码 0 全部通过，1 执行失败，2 参数/配置/SQL 安全策略无效，3 结果断言失败，130 中断。
断言失败有完整有界 data，stderr 有 `{"error":"...","code":"ASSERTION_FAILED"}`；执行失败 stdout 为空，stderr 单个错误对象。

断言文件根只含 assertions，1–100 项，最大 64 KiB。每项必须含 path/op/value，拒绝未知字段。path 是 RFC6901 JSON Pointer（根为空字符串，`~1` 代表 `/`，`~0` 代表 `~`），不支持 JSONPath、正则和脚本。
eq/ne 按 JSON 类型严格比较，missing 路径均失败；exists 的 value 是布尔且区分 null 和缺失；gt/gte/lt/lte 只比较数字。
HTTP 根是 `{status,headers,body}`，MySQL 根是 `{columns,rows,rowCount}`；日志只支持 min-matches，不支持断言文件。

## 数据边界

- HTTP：仅 http/https URL，不接受 URL 内认证；方法默认 GET，支持 GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS。`--body-file` 最大 1 MiB，GET/HEAD 禁止正文；`--headers-file` 最大 64 KiB JSON，普通值为字符串，也可 `{"authorization":{"env":"ORDER_API_TOKEN"}}` 从显式环境变量读取完整认证值。拒绝 CR/LF、覆盖传输控制头。响应最大 2 MiB；JSON Content-Type 严格解析，其他响应 UTF-8 文本，HEAD body=null。默认期望2xx，--expect-status 接受单个100–599。无重试、不跟随重定向、不关闭TLS校验。--proxy/--no-proxy及代理环境变量仅影响该请求。
- HTTP 响应 authorization/cookie/set-cookie/proxy-authorization 头永不输出。错误不回显 URL 查询值、代理密码或底层原始异常。正文和其他自定义响应头仍可能包含业务敏感信息；调用者选择测试数据并控制重定向落盘。面向受信本机操作者，允许诊断私网地址，不是多租户 URL 代理。
- 日志：一个明确普通本机文件，大小写敏感的非空单行字面量查询；拒绝链接/junction 重定向、设备/目录、NUL、非法 UTF-8；支持 BOM/CRLF，保留行号。默认扫描上限10 MiB（硬上限100 MiB）、默认最多100条（硬上限1000）、单行64 KiB，超限失败而非截断成功。只扫描打开时范围；增长不跟随，检测截短和路径替换；受信本机场景，不能保证防御所有恶意文件系统竞态。不上传、不编辑日志，原文可能有秘密。
- MySQL：配置/SQL/参数文件各64 KiB，密码只从 passwordEnv 指定变量读取，配置拒绝额外字段。TLS 默认校验证书，CA 路径相对配置文件；仅 localhost/127.0.0.1/::1 的隔离测试可 `"tls":false`。独立最小 SELECT 账号由环境管理员准备，CLI 不赋权，不创建业务表；不要使用 root。
- SQL：只允许解析成功的单条 SELECT 与明确列、普通表/JOIN、WHERE/GROUP BY/HAVING/ORDER BY/LIMIT、COUNT/SUM/MIN/MAX/AVG，支持 COUNT(*)。拒绝 SELECT *、CTE、UNION、子查询、变量、锁、INTO、任意函数/未知 AST 节点。首版保守拒绝任何包含分号或注释标记（包括字符串字面量中）的 SQL；特殊值用参数绑定。标识符仅 ASCII 字母数字下划线，必须以字母/下划线开头。LIMIT/OFFSET 只接受非负整数字面量。参数只接受 null/布尔/有限数字/字符串，作为值绑定，不拼接标识符。
- SQL 上限通过 AST 收紧 LIMIT count 至 min(原count,maxRows+1)，保留 offset/order/group；无 LIMIT 时补 maxRows+1，超过 maxRows 失败。默认100行，硬上限1000；结果上限2 MiB，逐行读取；原生驱动仍需先解码单行，非任意大数据导出工具。连接禁多语句/local infile，START TRANSACTION READ ONLY；正常 rollback/end，异常/超时/中断销毁独立连接。BIGINT/DECIMAL/日期为字符串，NULL保留，二进制和重名结果列拒绝。
- timeout-ms 三命令默认10000、硬上限60000毫秒；针对执行阶段（HTTP连接至正文、日志打开及扫描、MySQL连接至读取与关闭），此前配置文件读取有大小上限。不保存历史/遥测/状态，不自动读取其他配置；调用者显式提供的文件路径可以在工作区外。Ctrl+C尽力释放资源并返回130；Windows终端强制结束进程可能绕过信号处理。

## 隔离 MySQL 验收（显式启用）

以下为隔离复现步骤；本机已授权启动 Docker Desktop，并完成真实 MySQL 8.0.46 验收。只对新建且命名独立的 fixture 容器使用，不连接共享数据库。`mysql-init.sql` 由容器管理员在首次初始化时建表并收紧账号为 SELECT，CLI 自身不写数据库。

```powershell
$env:TOOLKIT_FIXTURE_ROOT_PASSWORD = [guid]::NewGuid().ToString('N')
$env:TOOLKIT_MYSQL_PASSWORD = [guid]::NewGuid().ToString('N')
docker compose -p toolkit-diagnostics-fixture -f docs/examples/diagnostics/compose.yaml up -d --wait
docker compose -p toolkit-diagnostics-fixture -f docs/examples/diagnostics/compose.yaml port mysql 3306
```

从上一条端口结果手动记下随机本机端口，将本次独立容器的公开 CA 复制到自己的临时目录，再在同目录创建 mysql-readonly.json：

```powershell
$fixtureContainer = docker compose -p toolkit-diagnostics-fixture -f docs/examples/diagnostics/compose.yaml ps -q mysql
docker cp "${fixtureContainer}:/var/lib/mysql/ca.pem" 'C:/完整临时目录/mysql-ca.pem'
```

```json
{
  "host": "127.0.0.1",
  "port": 12345,
  "database": "orders_test",
  "user": "orders_ro",
  "passwordEnv": "TOOLKIT_MYSQL_PASSWORD",
  "tls": { "caFile": "./mysql-ca.pem" }
}
```

此处12345替换为实际端口。MySQL8 的 caching_sha2_password 在无 TLS 时可能要求公钥检索，而 mysql2 默认禁止不受信任的公钥检索；本例采用指定 CA 的 TLS，不放宽驱动策略。保持同一终端环境变量，设置配置路径再执行：

```powershell
$env:TOOLKIT_TEST_MYSQL_CONFIG = 'C:/完整临时目录/mysql-readonly.json'
npm run test:mysql
```

该命令缺配置即失败，不会静默跳过；普通 npm test 中两项真实 MySQL 测试在无配置时明确 skip。包含订单结果与断言、排序/偏移、聚合、行数哨兵。本轮另用独立库验证了权限拒写、认证失败、类型/二进制/重复列、绑定注入值和真实锁等待超时/中断，详见验收报告。
只读账号权限可在该独立容器内用只读账号执行一次 `UPDATE orders SET status='PAID' WHERE order_no='O-1002'`，期望权限拒绝；这条权限探测不是 toolkit-cli 的功能，不得用于共享库。

完成后只清理本次 fixture：

```powershell
docker compose -p toolkit-diagnostics-fixture -f docs/examples/diagnostics/compose.yaml down -v
Remove-Item Env:TOOLKIT_FIXTURE_ROOT_PASSWORD, Env:TOOLKIT_MYSQL_PASSWORD, Env:TOOLKIT_TEST_MYSQL_CONFIG
```

移除自己创建的临时配置文件，不清扫已有目录。生产/共享环境不得执行本 fixture 建表/赋权步骤。

## 开发检查

`npm test` 运行源码单测（排除依赖产物的子进程测试）；`npm run typecheck`；`npm run test:cli` 先构建再验收真实产物；`npm run test:mysql` 显式要求隔离配置。项目没有 lint 脚本。`npm pack --dry-run` 检查发布文件，不发布。
