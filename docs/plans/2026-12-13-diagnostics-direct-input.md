# 诊断命令直接请求与查询

## 目标与范围

HTTP 请求头和正文、MySQL 连接信息、SQL 和绑定参数直接通过 CLI 传入。日志保留本机文件查询入口。三个命令返回数据，由调用方判断业务结果。

## 验收标准

- HTTP 用 `--url`、`--method`、可重复的 `--header` 和 `--body`。移除原文件与断言选项。完整的 4xx、5xx 响应返回 0，204 等无正文响应以 null 表示正文。保留代理、超时和响应上限。
- 日志保留 `--file`、`--contains` 和现有上限，移除 `--min-matches`。零匹配返回 0，上限超出返回 1。
- MySQL 用 `--host`、`--port`、`--database`、`--user`、`--password-env`、`--sql` 和 `--params`。密码仅取环境变量。TLS 默认开启，支持 `--ca-file` 和仅限本机的 `--no-tls`。移除公开的配置文件、SQL 文件、参数文件和断言选项。保留受限 SELECT、参数绑定、只读事务及结果上限。零行返回 0。隔离集成测试仍可通过内部文件配置准备测试连接。
- JSON 继续使用版本 1 的结果结构，成功时 `assertions` 为 []。退出码 0 表示执行完成，1 表示执行失败，2 表示参数无效，130 表示中断。

独立设计见 [技术方案](./2026-12-13-diagnostics-direct-input-technical-design.md)。

## 验证结果

验证日期为 2026-12-13，Node v24.14.0。

- `npm test` 134 通过、3 跳过。验证本机 HTTP 的 404 和 204、内联正文与请求头、日志零匹配、MySQL 直参映射与绑定。跳过 2 项真实 MySQL 和 1 项需显式启用的端口集成测试。
- `npm run test:cli` 构建通过，6 项产物测试通过，覆盖 HTTP 500、日志零匹配及 MySQL 使用直参连接时的超时退出。
- `npm run typecheck` 与 `git diff --check` 通过。项目没有 lint 脚本，本次没有 UI 改动。
- 本轮未提供隔离 MySQL 配置。Docker API 返回权限拒绝，未启动容器或访问数据库。测试创建的本地服务和临时资源由测试关闭或清理，构建产物保留在忽略目录 dist。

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
