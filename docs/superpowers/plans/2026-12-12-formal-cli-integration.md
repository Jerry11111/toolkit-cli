# 正式 toolkit-cli 入口整合方案

日期：2026-12-12。用户已明确要求直接整合，本方案保存后继续实现，不提交推送、不删除旧分支。

## 目标与边界

正式 `toolkit-cli` 同时提供 ip/http/logs/mysql。去掉对外 toolkit-next bin、dist/v2 入口及文档中的v2使用路径。旧IP功能、JSON格式、代理优先级与0/1错误码保留；三个已验收诊断命令仍保持0/1/2/3/130契约、有限数据读取、只读MySQL与手动串联。

本轮只做入口、命名/构建与配套文档/回归适配，不修改三个命令的核心业务算法。不保留已不需要的“两个独立入口”集成断言；保留原有IP四组27项单测作为兼容回归。真实数据库/订单验收仍执行，测试工具不是产品自动编排。

## 已核实现状

- src/index.ts 仅注册IP，根preAction对全部命令setupProxy；直接加入新命令会让日志/MySQL受HTTP代理配置影响。
- src/v2/cli.ts 创建 toolkit-next，只注册三个诊断命令；HTTP目前读取本地opts，整合后需要合并根代理选项。
- package.json提供双bin，tsup配置双入口；tests/v2/subprocess.test.ts依赖dist/v2/index.js并断言两个入口分开。
- README、本地测试/概览及docs/examples/v2公开示例仍使用旧独立命名。
- 工作区包含前序已授权实现及用户原有package-lock/debug.log等未提交内容；分支仍为jerry/design-cli-observability-commands。逐项保留，不stash/reset/提交。

## 涉及文件和实施步骤

1. 先改正式产物契约测试并观察失败：一个入口同时包含ip/http/logs/mysql；无toolkit-next bin或dist/v2；旧IP成功/失败JSON兼容；根代理选项对HTTP生效、对日志无网络副作用。
2. src/v2改名src/diagnostics，tests/v2改名tests/diagnostics，docs/examples/v2改名docs/examples/diagnostics；仅移动本功能目录并核实目标都在当前工作区，保留原core/commands/ip及旧四组tests。历史plans/验收文件名与记录保留以免丢失证据。
3. 将CLI工厂整合到src/cli.ts，src/index.ts仅调用runCli；删除本功能原独立index。注册IP和三个诊断命令；根代理hook只作用IP，保留旧IP代理错误输出/退出1并阻止业务继续。诊断命令不走全局setupProxy，HTTP读取合并后的根/命令代理配置。
4. package.json仅保留toolkit-cli→dist/index.js；tsup单入口clean清掉旧dist/v2；同步lock元数据，不升级依赖或改用户原包名修改。测试脚本/直接MySQL集成脚本指向新测试路径。
5. 更新README、本地测试、概览和诊断示例；公开命令只使用toolkit-cli，公开示例路径只使用diagnostics。历史设计附当前整合说明，不全量改写历史事实。
6. 源码/类型/正式产物回归后，在独立任务容器和随机127.0.0.1端口运行真实MySQL与手动订单流程；不连接已有数据库。保存无凭据证据，核对任务标签/容器ID/独立卷后清理，保留原有容器和卷。

## 错误/数据边界

不改变HTTP/logs/mysql的既有输入上限、SQL策略、TLS/参数绑定及输出信封；整合只更换命令入口。IP运行错误仍1，诊断解析/配置2、业务断言3、中断130。代理仅在IP/HTTP网络操作中生效，日志和MySQL不因代理环境或根配置初始化失败。机密不进入仓库证据。

## 验收矩阵

| 编号 | 操作 | 预期 |
|---|---|---|
| F1 | npm run build，正式--help/--version，pack dry-run | 单一dist/index.js入口包含4命令；仅toolkit-cli bin；无dist/v2或toolkit-next |
| F2 | 原27项单测；正式IP子进程fetch替身成功/全部失败/非法代理 | 原JSON字段及0/1不变；非法代理阻止请求 |
| F3 | 根--proxy和HTTP本地--no-proxy；日志带非法根proxy和坏代理环境 | HTTP代理生效/可显式直连；日志成功且无网络初始化 |
| F4 | 源码测试、typecheck、正式产物测试 | 全部相关测试通过，真实MySQL缺环境不能算通过 |
| F5 | 独立MySQL8参数订单查询、排序/聚合/限行 | 真实集成通过，最小SELECT账号/CA校验TLS |
| F6 | 正式toolkit-cli HTTP→新日志→MySQL人工逐步执行；各自负例 | 正例0/0/0，负例3/3/3，三个结果使用同一订单号 |
| F7 | 清理后重列容器/卷及工作区 | 本轮资源删除、原资源保留、临时凭据删除，暂存区为空且无提交推送 |

验证命令来源为package.json：npm test、npm run typecheck、npm run test:cli（构建后产物）、npm run test:mysql（显式隔离配置）；npm pack --dry-run检查发布清单。没有lint脚本。本轮实施/验收记录在本文件末尾追加。

## 实施与实际验收（21:01）

- 已完成单入口整合，`src/index.ts → src/cli.ts`，一个正式bin及dist/index.js；公开源码/测试/示例目录改为diagnostics。移除原独立index和双入口测试断言，保留IP原四组27项单测及现有核心实现。历史分支/验收记录未删除。
- 先将正式产物契约测试改为同入口四命令，观察4项实际行为失败，再实现并通过。根代理hook仅对IP初始化；HTTP显式本地选项覆盖根配置；新日志带非法根proxy仍通过。IP失败码1和旧JSON保留。
- 最新npm test在本轮独立MySQL配置下：14个文件、103项通过，0跳过；npm run test:mysql：2项通过；npm run test:cli：构建成功、6项正式产物通过；typecheck通过。
- pack dry-run仅README.md、dist/index.js、package.json，单bin；清理经核实为空的旧dist目录后，旧版本输出目录不存在。公开源码/示例/README及包配置搜索无旧命令或版本路径。
- 真实MySQL8.0.46使用随机127.0.0.1:63030端口、任务标签独立容器/卷、独立SELECT账号、指定CA的TLS。排序/偏移、聚合和LIMIT超行测试通过；未使用现有数据库。
- 正式产物三条命令人工独立执行：HTTP从真实MySQL获取O-1001/PAID并生成本轮临时日志→日志命中→MySQL同订单一行PAID，分别0/0/0；状态期望错、日志缺失、UNPAID订单各自返回3/3/3，错误ASSERTION_FAILED。
- 凭据已移除的实际结果见 [正式入口证据](./2026-12-12-integration-testing-formal-acceptance.json)。本轮HTTP进程、任务容器/独立卷、临时配置/CA/密码/辅助脚本已清理；再次比较29个原容器ID和23个原卷全部保留，任务临时目录存在性False。Docker Desktop继续运行。
- 工作分支仍jerry/design-cli-observability-commands；原package-lock两处scoped包名、debug.log及无关本地内容保留，暂存区为空，未提交推送、未删除分支。git diff --check通过；Git用户级ignore读取权限提示不影响仓库状态读取。
- 技术方案/实施/报告文件已统一更名为integration-testing-design/implementation/verification，技术方案标题为“toolkit-cli 集成测试工具技术方案”；已同步内部引用。历史记录保留原执行事实，当前技术方案已重写为正式入口结构。
- 本轮只改入口、命令代理选项衔接、目录命名、构建/包元数据、测试入口及配套文档；HTTP/logs/MySQL的core算法无新增功能。Node22最低版本、HTTPS代理链路及未覆盖的文件系统竞态仍沿用先前未验证声明。
