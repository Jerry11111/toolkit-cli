# toolkit-cli 集成测试工具验收报告

> 当前正式入口状态（21:01）：三个诊断命令已整合进 `toolkit-cli`，单bin/单dist/index.js，IP兼容保留；103项源码及6项正式产物测试通过，真实MySQL与正式三步订单验收通过并完成清理。最新结果见[正式入口整合记录](./2026-12-12-formal-cli-integration.md#实施与实际验收2101)和[正式入口JSON证据](./2026-12-12-integration-testing-formal-acceptance.json)。下文独立入口描述、旧目录和旧计数为前序验收历史，不代表当前公开用法；当前技术方案与使用文档已统一正式命名。

日期：2026-12-12。分支：`jerry/design-cli-observability-commands`；Orca linked worktree：`当前隔离工作区`。
状态（20:50补验收）：三个命令实现完成，真实 MySQL 8.0.46 集成和 HTTP→日志→MySQL 手动订单全流程已通过；本轮独立容器、数据卷、服务和临时凭据已清理，原有29个容器与23个卷保留。下文早期检查记录是首次交付历史，当前结果以本节和末尾补验收记录为准。

最新无凭据机器可读证据：[real-acceptance.json](./2026-12-12-integration-testing-real-acceptance.json)。源码102项通过、无跳过；构建产物5项通过；类型检查和双入口构建通过。仍未验证Node22最低版本、HTTPS代理及所有文件系统竞态边界。

## 可审阅交付

- 原设计：[diagnostics-v2-design.md](./2026-12-12-integration-testing-design.md)。实施步骤与账本：[implementation.md](./2026-12-12-integration-testing-implementation.md)。使用、数据边界、订单命令和隔离 MySQL 复现步骤：[examples/v2/README.md](../../examples/v2/README.md)。
- `src/v2/index.ts`、`cli.ts`：独立 toolkit-next，三个子命令，统一解析错误/信号/退出码；旧 src/index.ts 不变。
- `src/v2/commands/{common,http,logs,mysql}.ts`：参数与断言加载、core 调用、结果输出。
- `src/v2/core/{http,logs,mysql,sql-policy}.ts`：有限 HTTP 请求、文件快照查询、受限 AST 与绑定参数/只读事务/流式读取。
- `src/v2/shared/{errors,limits,files,assertions,output}.ts`：错误、安全输出、有限文件读取、JSON Pointer 严格业务断言。
- `tests/v2/*.test.ts`、`tests/v2/integration/mysql.test.ts`：源码测试、真实本机 HTTP/代理/TCP 测试、新旧 CLI 子进程测试，以及显式隔离库集成测试。
- `docs/examples/v2/`：订单日志、断言、SELECT SQL、参数、无密码的连接配置、独立 Compose fixture 与管理员初始化 SQL。`scripts/test-mysql.mjs` 提供缺配置即失败的独立集成门禁。
- `package.json`、`package-lock.json`、`tsup.config.ts`：双 bin/入口；mysql2 3.26.6、node-sql-parser 5.4.0；源码测试/产物测试/真实 MySQL 测试分别运行；Node 运行时声明校正。
- `README.md`、`docs/local-testing.md`、`docs/project-overview.md`：补充入口、开发命令、实际运行时要求和示例链接。

## 实际检查记录

环境 Node v24.14.0、npm 11.9.0。执行记录中的时间为本机 Asia/Shanghai。

| 命令/检查 | 实际结果 |
|---|---|
| 初始 npm test（19:51） | exit 0；旧有4个文件、27项通过 |
| 最终 npm test（20:10） | exit 0；13个文件通过、1个集成文件跳过；100项通过、2项跳过。默认排除依赖构建产物的 subprocess.test.ts |
| npm run typecheck（最后20:10） | exit 0 |
| npm run build / npm run test:cli（20:10） | 构建 exit 0，生成 dist/index.js、dist/v2/index.js 和共享 chunk；当次3项产物测试通过 |
| node node_modules/vitest/vitest.mjs run tests/v2/subprocess.test.ts（20:10，补旧ip行为后） | exit 0；最终4项产物测试通过。包括旧IP0/1兼容、新旧帮助、日志/HTTP正负例及解析错误 |
| node dist/index.js --help / node dist/v2/index.js --help | exit 0；旧入口仅ip，新入口http/logs/mysql（另有commander内置help） |
| npm pack --dry-run | exit 0；发布清单仅README、package.json与3个dist文件，包含双入口；未生成包或发布 |
| git diff --check / git diff --cached --stat | exit 0；无差异空白错误、暂存区为空 |
| npm run test:mysql | exit 1，明确报缺 TOOLKIT_TEST_MYSQL_CONFIG；这是集成门禁的预期失败，不代表数据库功能通过 |
| docker --config 临时目录 info | exit 1，docker_engine 命名管道不存在，daemon不可用；未创建/启动任何容器 |
| npm audit | exit 1，8项依赖告警（1 low、2 moderate、5 high），涉及既有undici/Vitest/Vite/esbuild/PostCSS等依赖链；未自动升级无关依赖 |

补充：直接用 `npm test -- tests/v2/subprocess.test.ts` 会因显式 exclude 无测试而返回1，应使用 `npm run test:cli`（先构建）或上表的 Vitest 直接命令。构建最初在沙箱内因父目录读取权限失败，提权重跑成功；依赖安装最初因默认 npm cache 权限失败，改用本轮临时缓存成功。没有将这些环境失败记为产品通过。

## 设计验收矩阵对应结果

“通过”只覆盖本行列明范围；数据库驱动替身不等于真实 MySQL。

| 设计编号 | 实际覆盖与状态 |
|---|---|
| C1 | 通过：旧27项测试；旧帮助与预加载fetch替身的真实旧CLI子进程，成功JSON字段不变、失败1且stdout空；未查询公网IP |
| C2 | 通过：新帮助、未知命令、缺参/未知选项，解析错误2且JSON stderr，未混入stdout |
| C3 | 本机HTTP/日志通过0/1/3；数据库错误/结果通过驱动边界替身和真实TCP挂起测试，真实MySQL未验证 |
| A1 | 通过：Pointer转义、null/missing、自有属性、对象/数组严格JSON类型、无原型结果容器比较 |
| A2 | 通过：非法op/转义/比较类型、空/101条、额外字段、畸形JSON、64KiB文件边界；CLI非法断言未产生HTTP请求 |
| H1 | 通过：真实本机HTTP订单200/PAID，源码与构建CLI读取示例断言 |
| H2 | 通过：UNPAID业务失败、期望201而实际200的状态失败码3；未单独以真实500状态测试 |
| H3 | 通过：超时、响应2MiB+1、非法JSON；端口连接拒绝安全错误；未单独覆盖读取中断连 |
| H4 | 通过：302不跟随；真实本机HTTP转发代理的显式/环境/强制直连；未验证HTTPS CONNECT/HTTPS代理/NO_PROXY复杂规则；旧代理决策测试仍通过 |
| H5 | 通过：POST一次、HEAD空body、GET正文拒绝、header CRLF/缺失env拒绝；正文文件实际POST |
| H6 | 通过：敏感set-cookie不输出、底层URL秘密不回显、未定义认证环境变量拒绝；其他自定义头/正文可能含敏感信息，见使用边界 |
| L1 | 通过：真实临时UTF-8 BOM/CRLF文件、大小写敏感、行号正确；不修改文件 |
| L2 | 通过：未匹配min=1返回3，min=0返回0；构建CLI覆盖正负例 |
| L3 | 通过：不存在、目录、junction路径、非法UTF-8、NUL、超长行、空条件和预先中断；未单独验证设备文件/Windows文件symlink |
| L4 | 通过：配置上限精确/多1边界、固定句柄验证截短/路径替换/增长；未做扫描中高并发文件竞态压力测试和1000/1001条专门样本 |
| M1 | 通过：真实MySQL订单参数查询、PAID断言及真实CLI输出，TLS使用独立容器CA |
| M2 | 通过：真实UNPAID订单CLI断言失败3，绑定不存在/注入值返回零行且无断言时0；未单独构造重复订单行数断言样本 |
| M3 | 通过：20类AST拒绝单测，以及真实只读账号UPDATE被ER_TABLEACCESS_DENIED_ERROR拒绝，订单保持UNPAID |
| M4 | 通过：真实MySQL绑定注入字符串返回零行，不扩行；占位数/类型预校验仍通过 |
| M5 | 通过：真实认证失败、无受信CA拒绝、锁等待超时1/TIMEOUT、模拟SIGINT事件中断130/INTERRUPTED且进程结束；仍未实测Windows终端键盘信号投递 |
| M6 | 通过：真实BIGINT 9007199254740993、DECIMAL 1.20、DATETIME字符串、NULL保留；VARBINARY和重复列CLI拒绝INVALID_RESPONSE |
| M7 | 通过：两项真实集成包含排序/偏移、COUNT聚合及超行LIMIT哨兵；AST序列化另覆盖OFFSET语法与JOIN |
| E1 | 通过：真实DB支持的本机订单HTTP服务生成日志，三条独立CLI手动运行正例0/0/0；状态/缺日志/UNPAID负例3/3/3；未增加产品自动编排功能 |

## TDD 与自审证据

新行为先新增测试，再新增实现。shared/files/output/http/logs/sql-policy/mysql/cli 的第一轮 RED 是缺少目标模块导致的收集失败，后续实现使其通过；这类记录不能冒充全部行为断言都观察过 RED。
以下关键回归确实观察到行为失败再修复通过：

1. 真实 TCP 服务不返回MySQL握手，最初500ms仍 HUNG；根因是驱动 destroy 不结束在途 Promise。显式以取消 Promise race 收口后返回 TIMEOUT，定向测试通过。
2. MySQL结果只统计行对象，列名与data对象开销遗漏，超2MiB仍成功；完整data序列化尺寸校验后测试通过。
3. 无效HTTP代理环境变量原被映射成执行失败1；在网络动作前校验环境代理后返回配置错误2。
4. isDeepStrictEqual 将空原型MySQL结果对象与普通JSON对象判不等；按JSON自有字段/数组递归比较后通过，仍不转换数字/字符串。

另有代理测试fixture初始假定undici8对HTTP使用CONNECT，导致超时/计数错；本地安装源码与真实运行表明HTTP转发路径，修改fixture为普通转发代理后通过，未更改产品代理行为以迎合测试。

采用 code-review-expert 清单自审，未派生其他worker。检查输出秘密、只读边界、AST递归白名单、取消、资源释放、文件变更与完整性；无删除旧功能或无关重构。本轮无独立审阅者，仍建议合入前独立审阅SQL适配器和完成真实MySQL验收。

## 已作设计调整及影响

- SQL限行采用AST修改原LIMIT count，保留排序/offset/聚合，而非外层SELECT包裹；理由是外层包裹无法承诺原顺序。真实服务端语义尚未验证，故不能将M7记通过。
- MySQL采用mysql2回调连接的流式prepared execute，事务/关闭用同一连接promise包装，而非promise.execute缓冲全结果；这是为了在读取时发现超行/字节并取消。
- 运行时声明从Node>=20校正为>=22.19.0：已安装commander15声明>=22.12.0，undici8声明>=22.19.0。依赖本来就不支持原声明的Node20；现在安装门槛会显式拒绝Node20。本轮只实测Node24，Node22最低版本未跑。
- SQL子集进一步保守限制ASCII标识符、字面量LIMIT，注释标记即使在SQL字符串内也拒绝；复杂字符串值应用绑定参数。不支持的语法返回2，不会自动放宽策略。
- 超时覆盖执行阶段，配置输入只做有限文件读取；不是从进程启动起的绝对墙钟限制。原生MySQL驱动单行需先解码，不能承诺超大单行零缓冲。

## 工作区与环境边界

原有package-lock.json的两个scoped包名修改保留；本轮在其上追加依赖/bin/engine信息，未覆盖用户改动。原有debug.log和设计文档保留；旧src/commands/core/utils、旧tests四组源码均无修改。没有 git add、commit、push、reset、stash、link、publish。
本轮仅安装项目依赖，创建/关闭测试临时目录、本机随机端口HTTP/代理/TCP服务，构建dist（ignored）；没有共享数据库访问、没有容器或服务启动、没有用户环境配置改写。测试自己的临时目录均在afterEach/finally删除；npm临时缓存保留在 `系统临时目录中的本轮 npm 缓存`，Docker临时配置目录不含凭据。未全局安装prettier，格式化仅触及本轮新增代码/示例。

首次交付时剩余的真实MySQL/订单验收现已完成，详见下节。Node22与HTTPS代理链路仍未实测。8项既有依赖链审计告警应作为独立维护事项处理，当前不声称安全审计通过。

## 20:40–20:50 Docker 与真实数据库补验收

用户明确授权启动已安装的 Docker Desktop；启动 `本机已安装的 Docker Desktop 可执行文件` 后 daemon 29.6.2 就绪，无需界面人工操作。记录基线29个现有容器、23个现有卷，未单独启动/停止/重建其中任何资源；Docker启动时会按既有重启策略恢复容器，本轮没有改动这些策略。

独立容器使用本轮唯一任务名称和归属标签，MySQL 8.0.46；最终随机端口 `127.0.0.1:51138`，全新匿名数据卷。根密码和只读密码仅本轮随机生成，位于本轮临时目录/进程环境，未写入仓库证据。根账号只在该隔离容器初始化附加类型样本、持有/释放锁；产品CLI与订单HTTP fixture均使用SELECT账号。

发现并修复两个由真实验收揭露的问题：

1. **测试fixture撤权失败**：初始容器日志显示ERROR1141；读取该容器官方entrypoint脚本核实它对数据库名中的下划线进行了授权模式转义。将 `mysql-init.sql` 改为 `REVOKE ALL PRIVILEGES, GRANT OPTION FROM ...` 后再只授予SELECT；核对任务标签、精确容器ID和独立卷后，仅删除本轮失败容器及其卷并重建，修正后健康。
2. **超时后CLI进程仍等待半开连接**：真实根连接对orders加WRITE锁，子进程100ms超时虽打印TIMEOUT但10秒内不退出。核实mysql2 3.x的 `destroy()` 实际调用stream.end()；新增保持远端半开的真实TCP产物回归，观察 `timedOut=true` 的RED。异常路径进一步销毁本命令独占的底层stream后，回归GREEN，真实锁等待返回1/TIMEOUT且进程退出，SIGINT事件返回130/INTERRUPTED且退出。该回归放在 `tests/v2/subprocess.test.ts`，避免默认源码测试依赖dist；正常路径仍rollback/end，不改全局连接。该适配依赖mysql2运行时stream成员，驱动升级时需保持本回归验证。

另一个环境发现：MySQL8 caching_sha2_password 在无TLS连接时要求RSA公钥检索，mysql2默认安全拒绝（PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED）。本轮没有开启不受信任公钥检索，也未改共享认证配置；复制独立容器的公开CA到临时目录，并将测试连接改为CA校验TLS。使用文档同步改为这条路径。TLS已验证证书链和无受信CA拒绝；本轮未额外认证服务端主机名策略。

| 补验收 | 结果 |
|---|---|
| npm run test:mysql | 2/2通过，实际连接独立MySQL；订单、排序/偏移、聚合、LIMIT超限 |
| npm test（临时配置环境） | 102/102通过、0跳过，14个文件通过 |
| npm run test:cli | 构建通过，5/5产物测试通过；新增超时进程退出回归 |
| npm run typecheck / git diff --check | exit0 |
| 三步订单正例 | HTTP订单200/PAID→新生成本机日志命中→MySQL同订单一行PAID，分别exit0 |
| 三步独立负例 | HTTP期望201、日志不存在订单号、数据库O-1002为UNPAID，分别exit3，stderr均ASSERTION_FAILED |
| 真实只读账号/认证 | UPDATE status=status被1142拒绝；UNPAID未变；错误密码ER_ACCESS_DENIED_ERROR |
| 真实类型/安全边界 | BIGINT/DECIMAL/DATETIME/NULL保留、二进制与重复列拒绝、注入参数零行 |
| 真实执行取消 | 锁等待超时1/TIMEOUT；Node SIGINT事件130/INTERRUPTED，均不需强杀子进程 |

证据只保存结果、退出码、任务资源元数据和无敏感测试数据，不含密码、连接配置或CA私钥。独立HTTP端口随机且仅127.0.0.1；HTTP服务从真实只读MySQL查询并将订单写入本轮临时日志，再由日志命令读取；没有产品级自动编排。

**清理结果**：已验证进程命令行归属后停止本轮HTTP fixture；验证任务标签/容器ID/数据卷不在原有卷基线后 `docker rm -f -v` 仅清理本轮容器与独立卷；初始失败容器及其卷此前也已删除。重新列举确认原有29个容器ID和23个卷全部保留。已核实绝对路径后删除整个本轮临时目录，包含随机凭据、配置、日志、CA与辅助脚本；目录存在性复核为False。Docker Desktop保留运行，避免影响自动恢复的已有容器。未提交推送、未修改共享数据库或配置。
