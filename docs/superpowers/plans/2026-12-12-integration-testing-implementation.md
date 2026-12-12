# toolkit-cli 集成测试工具实施计划

> 当前正式入口整合已完成：`toolkit-cli`注册ip/http/logs/mysql，诊断代码/测试/示例目录统一diagnostics，移除对外的第二bin和版本入口。正式产物、真实MySQL及订单复验结果见[整合方案与结果](./2026-12-12-formal-cli-integration.md)。以下步骤与旧路径保留为前序实现历史，当前验收为103项源码、6项产物通过。

> 执行更新：计划已获协调会话明确确认后由本人实施。任务1/2/3代码及本机测试完成，任务4代码/策略/驱动边界及真实TCP测试完成但真实MySQL集成待环境，任务5入口/示例/检查与报告完成但完整订单三步验收待真实库。原始步骤保留供逐项审阅；下方账本与[验收报告](./2026-12-12-integration-testing-verification.md)为实际状态，不将计划预期替代结果。

> 20:50最终更新：用户授权启动Docker Desktop后，任务4真实MySQL与任务5完整订单手动验收已完成；102项源码测试（含2真实集成）通过、5项产物通过。修复fixture撤权及半开连接进程退出问题，独立测试资源已清理，原有29容器/23卷保留。详见验收报告末节和无凭据JSON证据。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 本任务明确要求本人实施，不派生 worker，不提交推送。

**Goal:** 实现独立 toolkit-next HTTP、本机日志、MySQL 只读诊断命令，并提供可重复订单验收样例。

**Architecture:** 保留旧 src/index.ts 和 toolkit-cli bin；新版独立入口和命令层调用 core，shared 层统一有限读取、断言、输出和错误。HTTP dispatcher 限于请求，日志固定快照范围只读，数据库以 AST 策略、绑定参数、只读事务和 SELECT 账号共同限制。

**Tech Stack:** TypeScript ESM、commander、undici、Vitest、tsup；mysql2 与 MySQL AST parser 在实施时查官方资料后锁定兼容版本。

**Spec:** [2026-12-12-integration-testing-design.md](./2026-12-12-integration-testing-design.md)

## Global Constraints

- 原有 toolkit-cli → dist/index.js、ip、0/1 退出码与测试保留；新增 toolkit-next → dist/v2/index.js。
- 新版退出码 0 完成、1 执行失败、2 参数/策略无效、3 断言失败、130 中断；JSON 单对象 stdout，错误 stderr；错误不回显原始异常或秘密。
- 断言与配置上限 64 KiB；最多 100 条断言；请求正文 1 MiB、HTTP/MySQL 结果 2 MiB；timeout 默认 10000、最大 60000 毫秒。
- 日志 max-results 默认 100、最大 1000，max-bytes 默认 10 MiB、最大 100 MiB，单行 64 KiB；min-matches 默认 1、允许 0。
- MySQL max-rows 默认 100、最大 1000；SQL 单个受限 SELECT，不支持注释、分号、CTE、UNION、子查询、变量、锁、INTO、任意函数或 SELECT *。
- 不自动编排、重试、轮询、持久化状态；订单号人工传递；禁止修改共享数据库/配置。
- 保留初始 package-lock.json 两处包名修改、未跟踪 debug.log、已保存设计文档；不暂存、提交、推送、发布。
- 已在 Orca linked worktree `当前隔离工作区`，分支 `jerry/design-cli-observability-commands`（本次重新核实，不沿用上次设计时分支名）；不重复建 worktree。

## Review Focus

1. 预检失败发生于任何网络请求之前：畸形断言、非法代理、缺失环境变量与未知选项不能产生业务 I/O。归属任务 1/2/4。
2. 流读取达到硬限制或超时不能输出部分成功，必须取消并释放资源。归属任务 2/3/4。
3. Windows 大小写、junction、符号链接及读中替换不能把目标切换到另一个文件。归属任务 1/3。
4. SQL 注释/字符串中的标点、嵌套函数、AST 未知节点都必须 fail closed；正确绑定注入字符串。归属任务 4。
5. HTTP 响应头和底层错误不能泄露 token/密码；响应正文敏感信息边界必须清楚。归属任务 2/5。

## Task 1: 有限输入、断言和新版输出契约

**Files:** 新增 src/v2/shared/{errors,limits,files,assertions,output}.ts；测试 tests/v2/{assertions,files,output}.test.ts。

**Interfaces:**
- `CliError(code: string, message: string, exitCode: 1|2|3|130)`：只承载安全信息。
- `positiveInteger(value: unknown, defaultValue: number, max: number, allowZero?: boolean): number`。
- `readBoundedFile(path: string, maxBytes: number): Promise<Buffer>`：只读普通文件，拒绝链接和重定向，校验固定句柄及真实路径。
- `parseAssertions(value: unknown): Assertion[]`；`evaluateAssertions(root: unknown, assertions: Assertion[]): AssertionResult[]`：RFC6901、自有属性、严格 JSON 类型；不存在不可与 null 混淆。
- `writeResult(command: string, data: unknown, assertions: AssertionResult[], json: boolean): number`；`writeError(error: unknown, json: boolean): number`：返回退出码，core 不操作 process。

- [ ] RED：先写严格相等、missing/null、~0/~1、继承属性、非法操作符/转义/类型、空/101 条、畸形 JSON、文件大小 65536/65537、链接拒绝、stderr 脱敏与退出码的行为测试。
- [ ] 运行 `npm test -- tests/v2/assertions.test.ts tests/v2/files.test.ts tests/v2/output.test.ts`，核实由于新增行为缺失失败，而非测试语法错。
- [ ] GREEN：实现上述接口；JSON 配置根拒绝未知字段；错误转换只使用安全消息。
- [ ] 重跑定向测试及 `npm test`，均应 exit 0；记录实际计数，不提交。

## Task 2: HTTP 请求与业务断言

**Files:** 新增 src/v2/core/http.ts、src/v2/commands/http.ts、tests/v2/http.test.ts；后续入口消费注册函数。

**Interfaces:** `registerHttpCommand(program: Command): void`；`requestHttp(options: HttpOptions, signal?: AbortSignal): Promise<{status:number,headers:Record<string,string>,body:unknown}>`。HttpOptions 包含已校验 url/method、headers/body、timeoutMs、proxy 与期望状态；使用任务 1 的错误和断言函数。

- [ ] RED：本机 127.0.0.1 随机端口 HTTP fixture 覆盖订单 200/PAID、UNPAID、500、302 不跟随、HEAD、POST 恰好一次、超时、响应 2 MiB+1、错误 JSON、头脱敏；不得访问互联网业务端点。
- [ ] RED：参数错误 GET 正文、header CRLF、缺失 env、URL 用户信息、代理参数/畸形断言不得到达 fixture；注入秘密的底层错误不能出现在输出。
- [ ] 运行 `npm test -- tests/v2/http.test.ts` 观察 RED；查阅官方 undici 请求级 dispatcher/关闭与超时 API 后实现，记录来源。
- [ ] GREEN：流计数、总超时、无重试/重定向、Content-Type JSON 严格解析；请求级代理优先级沿用旧逻辑但不调用全局 setupProxy；finally 关闭 dispatcher。
- [ ] 重跑定向及 `npm test`，应 exit 0；任务 1 的 writeResult 在状态/业务断言失败时返回 3，其他执行失败返回 1。

## Task 3: 本机日志快照查询

**Files:** 新增 src/v2/core/logs.ts、src/v2/commands/logs.ts、tests/v2/logs.test.ts。

**Interfaces:** `registerLogsCommand(program: Command): void`；`queryLogs(options: LogsOptions, signal?: AbortSignal): Promise<{matches:{line:number,text:string}[],matchCount:number,scannedBytes:number}>`。LogsOptions 为 file/contains/minMatches/maxResults/maxBytes/timeoutMs；使用任务 1 文件与错误工具。

- [ ] RED：独立 mkdtemp 文件覆盖 UTF-8 BOM、CRLF、字面量大小写、行号、空文件、无匹配 min=0/1、非法 UTF-8/NUL、64 KiB 单行边界、maxBytes 正好/多1、maxResults 正好/多1。
- [ ] RED：覆盖目录/符号链接拒绝、读取中截短/替换、增长仅扫描打开时大小、预先取消与读中超时；平台无法创建链接时单独标明未验证。
- [ ] 运行 `npm test -- tests/v2/logs.test.ts` 核实 RED。
- [ ] GREEN：固定已打开句柄及起始大小、逐块解码/逐行扫描、超限取消、校验路径和文件标识，完整后才返回，finally 关闭；命令层以匹配数 >= minMatches 判定，失败码 3。
- [ ] 重跑定向和全量测试；清理仅测试自己创建的临时目录，记录异常保留目录。

## Task 4: MySQL AST 策略和只读执行

**Files:** 新增 src/v2/core/{sql-policy,mysql}.ts、src/v2/commands/mysql.ts、tests/v2/{sql-policy,mysql}.test.ts、tests/v2/integration/mysql.test.ts；修改 package.json/package-lock.json 增加驱动与解析器，保留原 lock 修改。

**Interfaces:** `validateSql(sql: string, params: SqlValue[], maxRows:number): {sql:string,params:SqlValue[]}`；`queryMysql(options: MysqlOptions, signal?: AbortSignal): Promise<{columns:string[],rows:Record<string,unknown>[],rowCount:number}>`；`registerMysqlCommand(program: Command): void`。SqlValue=null/boolean/有限 number/string。MysqlOptions 为严格配置、SQL、绑定参数、timeoutMs/maxRows；断言仍使用任务 1。

- [ ] 先只读核实 Docker daemon/可用隔离 MySQL 环境，不连接任何共享数据库；查 mysql2 官方 prepared execute、rowsAsArray、超时/关闭、数值日期类型，以及解析器 MySQL AST 文档。
- [ ] RED：策略接受指定列/JOIN/WHERE/GROUP/HAVING/ORDER/LIMIT，拒绝写、锁、多语句、注释、CTE、UNION、子查询、变量、未知函数/节点、SELECT *；覆盖带引号参数、占位数不匹配、解析失败 fail closed。
- [ ] 运行 `npm test -- tests/v2/sql-policy.test.ts` 核实 RED，再实现完整 AST 递归白名单与参数校验，不能降级关键词识别。
- [ ] RED：执行层测试覆盖 config 未知/明文密码、passwordEnv 缺失、TLS 默认验证、仅本机可 tls:false、认证失败、重复列、二进制、大整数/小数/日期/NULL、超行/字节、取消/超时及 finally 清理；外部连接可在驱动边界替身，真实 SQL 策略保留。
- [ ] 运行 `npm test -- tests/v2/mysql.test.ts` 核实 RED，再实现独立连接、multipleStatements:false、禁 local infile、START TRANSACTION READ ONLY、绑定 execute、rollback/end 或取消 destroy。
- [ ] 结果上限策略：优先在 AST 上将既有 LIMIT 的 count 收紧到 min(original,maxRows+1)，不改变 offset/order/group 及参数绑定；这是对设计中“外层包裹”实现的候选调整，必须记录理由并以真实 MySQL 对比结果证明。若采用包裹，则顺序不能保证时明确拒绝，不能输出成功错序。
- [ ] 在独立 Docker MySQL8 容器随机本机端口、独立名称与 volume 中由测试 setup 建表并赋只读权限；验证 M1–M7，写权限拒绝探测仅该隔离环境；不改共享配置。若 daemon/镜像不可用，保留显式集成测试入口并报告真实未验证项，不宣称通过。
- [ ] 重跑定向及 `npm test`，缺隔离环境的集成测试明确 skip；若有 CI 配置，提供必须设置 fixture 且不允许静默跳过的独立命令。

## Task 5: 新入口、订单样例、回归与交付

**Files:** 新增 src/v2/{index,cli}.ts、tests/v2/cli.test.ts、docs/examples/v2/{README.md,http-order.json,mysql-order.json,order.sql,order-params.json,orders.log,mysql-readonly.example.json}；修改 package.json、tsup.config.ts、README.md、docs/local-testing.md、docs/project-overview.md；更新本计划及原设计验收状态。

**Interfaces:** `createProgram(): Command` 组合任务2/3/4注册函数；`runCli(argv:string[]):Promise<number>` 收口 commander 错误及信号；index 仅调用并设置退出码。tsup 双入口显式命名 index 与 v2/index，shebang 保留。

- [ ] RED：CLI 子进程/直接 program 测试覆盖 --help/--version、仅三命令、未知命令/缺参/非法选项统一 2、JSON 解析错误无 stdout 污染、完成/执行失败/断言失败退出码、Ctrl+C 清理；旧入口 --help 不新增命令。
- [ ] 运行 `npm test -- tests/v2/cli.test.ts` 核实 RED，再实现独立入口和双 bin/build 配置；必要构建后再进行子进程测试，避免旧 dist 假绿。
- [ ] 写纯 JSON/无注释 SQL 订单样例和 PowerShell 三条独立命令，手动检查 $LASTEXITCODE；示例配置无真实凭据，默认 TLS，专述本机隔离 tls:false；不创建自动编排程序。
- [ ] `npm run typecheck`、`npm run build`、`npm test` 均应 exit 0；构建后直接 `node dist/index.js --help` 与 `node dist/v2/index.js --help` 验证实际入口；`npm pack --dry-run` 检查双入口产物，不 publish。
- [ ] 使用本轮独立订单 fixture 执行三条正例及各自负例，stdout/stderr/退出码写入无秘密的验收报告；MySQL 真实环境不可用则明确只完成 HTTP/日志，SQL 仅单测不代替集成。
- [ ] 逐项复核设计 C1–E1 与实现/测试对应关系，自审取消/竞态/SQL 安全/敏感数据；不派生审阅 worker（任务禁止）。记录实际结果、未验证项和设计偏差；不机械把矩阵全部标绿。
- [ ] 最终 `git status --short`、`git diff`、`git diff --cached`：原有改动保留；提供本轮文件、检查结果、风险、隔离容器/文件清理状态；不 git add/commit/push。

## 执行状态与证据账本

2026-12-12：计划已建立，尚未实施。Node v24.14.0、npm 11.9.0；本机存在 docker.exe，daemon/镜像尚未核实；node_modules 已存在。Git 初始未暂存 package-lock.json、未跟踪 debug.log 与原设计文档，暂存差异为空；已核实当前 linked worktree 和非主分支。本计划自审覆盖设计三个命令、公用契约、兼容回归、订单手动验收；无其他 worker、无新服务或数据库创建。

任务状态：1 待开始；2 待开始；3 待开始；4 待开始；5 待开始。执行时在此记录每轮 RED/GREEN 实际命令、退出结果、计数和偏差，保留审阅证据，不因不提交而丢失账本。

### 执行账本（以上为实施前基线）

- 任务1：测试先增、缺模块RED；shared/files/output合计15通过，补文件变更与无原型JSON比较后新增回归通过。无原型JSON比较确实观察false→true，使用严格JSON字段递归比较修复。
- 任务2：缺模块RED→本机HTTP4项通过，随后补代理/headers共7项通过。无效代理环境exit1→exit2回归通过；代理fixture纠正HTTP forward假设，见报告。
- 任务3：缺模块RED→日志8项通过；文件句柄截短/替换/增长追加覆盖通过。扫描中竞态压力/设备边界仍未测。
- 任务4：SQL策略缺模块RED→24通过；MySQL驱动边界9通过，补完整结果大小回归后10通过；真实TCP握手超时HUNG→TIMEOUT，1项通过。真实MySQL2项未执行；Docker daemon不存在。`npm run test:mysql` 缺配置按预期exit1。
- 任务5：CLI缺模块RED→5通过，补SIGINT后6通过；最终产物4项通过（含旧IP成功/失败）。源码100通过、2集成跳过；typecheck、双入口build通过，pack dry-run通过、暂存区为空。
- Ruling：已有Orca linked worktree即隔离工作区，保留现有分支和用户未提交内容，不创建第二worktree、不提交；违反此选择会使本轮计划与未跟踪设计丢失或分散。
- Ruling：用户确认计划并要求本人实施，采用executing-plans且不派生独立审阅worker；采用自审清单，独立审阅仍留待后续。
- Ruling：SQL采用AST收紧原LIMIT而非外层包裹，避免排序丢失；真实服务端语义未验证，M7保持待验收。
- Ruling：mysql2改用流式prepared execute，防止promise.execute先缓冲全结果；同一连接仍使用promise包装事务/关闭，真实集成待补。
- Ruling：按既有依赖实际engine将声明校正为Node>=22.19.0，Node20安装门槛改变；本轮仅Node24实测，Node22待补。
- Final review：code-review-expert清单自审，无子worker；修复取消挂起、结果完整尺寸、代理配置错误映射、JSON原型比较，均有实际行为RED→GREEN。无删除候选，无无关代码重构；8项依赖审计告警未扩大范围升级。
- 环境：最初npm cache权限失败改用本轮临时缓存；最初esbuild沙箱父目录读取失败提权重跑成功。未创建容器、未连接共享数据库，临时测试资源已关闭/删除，dist与npm临时缓存保留，无提交推送。

### Docker补验收账本

- 新派发已授权启动Docker Desktop，本机daemon29.6.2就绪，创建任务标签独立MySQL8.0.46容器、随机127.0.0.1:51138端口和匿名卷；现有容器/卷只读记录基线。
- 真实fixture RED：撤销按库权限ERROR1141。官方entrypoint下划线授权转义已核实，改成撤销该测试账号全部权限后重新授予SELECT，重新初始化健康；仅重建本轮容器。
- MySQL集成2/2GREEN；实际连接采用独立容器CA校验TLS，保持mysql2禁止不安全公钥检索的默认策略，文档修正无TLS复现方式。
- 真实锁等待 RED：TIMEOUT打印后进程仍保持半开连接；产物TCP回归观察timedOut=true。核实driver.destroy仅stream.end后补强制销毁本命令独占stream，回归及真实锁等待超时/中断GREEN。
- Task 4: complete，真实订单、排序/偏移/聚合/限行、只读拒写、认证、类型与绑定注入值验收通过；Task 5: complete，HTTP/日志/MySQL人工三步0/0/0，独立负例3/3/3；无新增产品自动编排。
- 最终npm test：102通过、0跳过；npm run test:cli：5通过且build成功；typecheck与diff --check通过。
- 清理：HTTP进程与新旧两次任务容器及独立卷已删除，任务临时凭据目录删除且复核不存在；原有29容器/23卷保留，Docker Desktop按授权保留运行；无提交推送。
