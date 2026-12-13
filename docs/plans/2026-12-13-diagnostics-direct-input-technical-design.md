# 诊断命令直接请求与查询技术方案

## 需求理解

`http` 通过命令行接收 URL、请求头和正文，`logs` 直接查询指定的日志文件，`mysql` 通过命令行接收连接信息、SQL 和绑定参数。三个命令只负责执行并返回数据，业务校验由调用方完成。验收要求 HTTP 4xx/5xx、日志零匹配和 MySQL 零行均返回 0，同时保留参数校验、超时和结果上限。 [需求分析与实际验证](./2026-12-13-diagnostics-direct-input.md)

## 影响范围

| 文件或模块 | 改动 |
| --- | --- |
| `src/diagnostics/commands/{http,logs,mysql,common}.ts` | 调整公开选项，移除命令入口的业务断言和断言文件加载 |
| `src/diagnostics/core/{http,logs,mysql}.ts` | 解析 HTTP 和 MySQL 直参，处理无正文响应，移除日志最少匹配数 |
| `tests/diagnostics/{cli,mysql,subprocess}.test.ts` | 验证命令输入、返回值和构建产物行为 |
| `README.md`、`docs/examples/diagnostics/README.md` | 更新使用方式及迁移后的示例 |

## 实现思路

- HTTP 使用 `--url`、`--method`、可重复的 `--header` 和 `--body`。请求头按第一个冒号拆分名称和值，复用现有头校验、代理和超时逻辑。具备 JSON 类型的响应正文沿用严格解析，无正文响应将 `body` 设为 `null`。
- 日志沿用单文件快照扫描，返回 `matches`、`matchCount` 和 `scannedBytes`。取消最少匹配数判定，超出扫描量或结果条数时按原约定报错。
- MySQL 使用 `--host`、`--port`、`--database`、`--user` 和 `--password-env` 构造连接，从指定环境变量读取密码。端口默认 3306，TLS 默认校验证书，支持自定义 CA 和仅本机可用的 `--no-tls`。用 `--sql` 接收单条受限 SELECT，用 `--params` 接收 JSON 数组并绑定占位符。沿用只读事务与有界流式读取，内部隔离测试仍可使用文件配置。
- 保留 JSON 版本 1 和原结果字段，成功时 `assertions` 为空数组。退出码为 0 执行完成、1 执行失败、2 参数或 SQL 策略无效、130 中断。

## 测试计划

| 场景 | 输入或操作 | 预期结果 |
| --- | --- | --- |
| HTTP 直参 | 对本机服务发送含查询参数的 URL、两个请求头和 JSON 正文 | 服务收到各项输入，命令返回状态和正文 |
| HTTP 状态与正文边界 | 本机服务响应 404、500、204，或返回格式错误的 JSON 正文 | 404 和 500 返回 0 及实际状态，204 的正文为 null，格式错误返回 1 |
| 日志查询 | 查询已有或不存在的关键词，再用偏低的 `--max-results` 查询多条匹配 | 前两种返回 0 和实际匹配数，超限返回 1 |
| MySQL 直参与绑定 | 指定主机、端口、库、账号和密码环境变量，查询使用 `?` 占位符 | 驱动收到正确连接参数和绑定值，事务以只读方式运行 |
| MySQL 边界 | 运行匹配零行的 SELECT，提交无效 JSON 参数或非法 SQL，连接到握手挂起的测试服务 | 分别返回 0、2、2、1，挂起连接退出前释放 |
| 构建与回归 | 执行 `npm test`、`npm run test:cli`、`npm run typecheck`，具备隔离库时执行 `npm run test:mysql` | 源码测试、产物测试及类型检查通过，真实 MySQL 按隔离环境实际结果记录 |

## 风险点

- 旧命令行参数和退出码 3 已撤除。调用脚本需要改用直参，并根据 `data.status`、`data.matchCount` 或 `data.rows` 执行业务校验。
- 内联正文、请求头、SQL 和绑定参数会经过 shell 解析，也可能出现在命令历史或进程参数中。示例展示 JSON 引号写法，数据库密码沿用环境变量。
- 大响应、大日志和大查询仍受现有读取上限约束。超限返回失败，调用方可以缩小查询范围。
- MySQL 驱动替身和本机握手超时测试无法覆盖真实服务端查询。真实 MySQL 验收状态见需求文档中的验证记录。

## 验证结果

2026-12-13，Node v24.14.0。

| 检查 | 实际结果 |
| --- | --- |
| `npm test` | 134 项通过、3 项跳过。覆盖 HTTP 404、204、内联请求头和正文、日志零匹配及 MySQL 直参与参数绑定。 |
| `npm run test:cli` | 构建成功，6 项通过。覆盖正式入口的 HTTP 500、日志零匹配及 MySQL 直参连接超时退出。 |
| `npm run typecheck`、`git diff --check` | 通过。 |
| 真实 MySQL | 2 项跳过。缺少隔离数据库配置，Docker API 返回权限拒绝。另有 1 项端口集成测试未启用。 |

本次未改动 UI。测试启动的本机服务和临时资源已清理，构建产物保留在 `dist`。[完整验证记录](./2026-12-13-diagnostics-direct-input.md#验证结果)

### Docker 补验收

2026-12-13 使用已运行的 Docker Desktop（引擎 29.6.2）启动独立的 MySQL 8.0.46 容器。重新构建后，使用 `node dist/index.js` 实测三个公开命令。

| 命令 | 实际结果 |
| --- | --- |
| `http` | POST 直接传查询参数、两个请求头及 JSON 正文，本机服务确认全部收到，CLI 返回 201。另验证 404 和 204 均退出 0，204 的正文为 null。 |
| `logs` | 查询 POST 服务实际生成的日志，命中第 1 行。不存在的关键词返回 0 条，退出 0。 |
| `mysql` | 直传连接参数和 SQL，经自定义 CA 与只读账号连接真实 MySQL。绑定参数查到 `O-1001 / PAID`；零行退出 0，写语句退出 2 并返回 `READ_ONLY_VIOLATION`。 |
| `npm run test:mysql` 对应测试脚本 | 2 项通过，覆盖真实库订单查询、排序/偏移、聚合及行数上限。 |

首轮验证脚本把写语句错误码预设成 `INVALID_ARGUMENT`，实际为 `READ_ONLY_VIOLATION`。修正验证脚本预期后，完整重跑通过。两轮独立项目的容器、卷和网络都已核查清除，本机 HTTP 服务和临时日志、CA、配置已清理。

#### 实际执行的验证命令

以下是验收脚本调用的命令。`$project` 是本轮独立 Compose 项目名，`$container` 来自 `compose ps`，`$mysqlPort` 来自 `compose port`，`$baseUrl` 是脚本启动的本机 HTTP 服务地址。`$logPath`、`$caPath` 和 `$configPath` 位于本轮临时目录。Compose 和 CLI 子进程共用脚本生成的 `TOOLKIT_FIXTURE_ROOT_PASSWORD` 和 `TOOLKIT_MYSQL_PASSWORD` 环境变量。

```powershell
npm.cmd run build
$compose = @('-p', $project, '-f', 'docs/examples/diagnostics/compose.yaml')
docker compose @compose up -d --wait --wait-timeout 90
$container = docker compose @compose ps -q mysql
docker compose @compose port mysql 3306
docker cp "${container}:/var/lib/mysql/ca.pem" $caPath

node dist/index.js http --url "$baseUrl/orders?source=cli" --no-proxy --method POST --header 'Content-Type: application/json' --header 'X-Trace: direct' --body '{"orderId":"O-1001"}' --json
node dist/index.js http --url "$baseUrl/missing" --no-proxy --json
node dist/index.js http --url "$baseUrl/empty" --no-proxy --json

node dist/index.js logs --file $logPath --contains 'O-1001' --json
node dist/index.js logs --file $logPath --contains 'missing' --json

$db = @('--host', '127.0.0.1', '--port', $mysqlPort, '--database', 'orders_test', '--user', 'orders_ro', '--password-env', 'TOOLKIT_MYSQL_PASSWORD', '--ca-file', $caPath)
$sql = 'SELECT order_no, status FROM orders WHERE order_no = ?'
node dist/index.js mysql @db --sql $sql --params '["O-1001"]' --json
node dist/index.js mysql @db --sql $sql --params '["missing"]' --json
node dist/index.js mysql @db --sql 'DELETE FROM orders' --json

$env:TOOLKIT_TEST_MYSQL_CONFIG = $configPath
node scripts/test-mysql.mjs
docker exec $container mysqld --version

docker compose @compose down -v
$label = "label=com.docker.compose.project=$project"
docker ps -aq --filter $label
docker volume ls -q --filter $label
docker network ls -q --filter $label
```

#### npm 命令入口补验收

在临时目录安装本地工作区包，临时加入 npm 生成的 `node_modules/.bin`，然后通过命令名调用构建产物。以下 `$tempCheck` 为临时目录，`$repo` 为仓库路径，`$baseUrl` 为临时 HTTP 服务地址。

```powershell
npm.cmd install --prefix $tempCheck --offline --ignore-scripts --no-audit --no-fund $repo
$env:Path = (Join-Path $tempCheck 'node_modules/.bin') + ';' + $env:Path
Get-Command toolkit-cli
toolkit-cli http --url "$baseUrl/health?source=bin" --no-proxy --json
```

2026-12-13 实测解析到临时目录内的 `toolkit-cli.ps1`，退出码为 0，stderr 为空，JSON 中 `data.status` 为 200，`data.body.url` 为 `/health?source=bin`。临时安装目录及 HTTP 服务已清理，PATH 已恢复。
