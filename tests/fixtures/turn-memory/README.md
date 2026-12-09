# 多轮对话记忆提取测试集

五个独立的虚构项目，每组有六轮中文对话、一个真实的 Word 文档、一个两页的文本型 PDF 和一份 Markdown 文件。每组从空记忆、空游标开始评估。项目名限定该组全部经验的适用范围。

| 场景与对话 | 参考答案 | 重点 |
|---|---|---|
| [订单对账](01-orders/conversation.json) | [7 条](01-orders/golden-memory.json) | 金额边界、复合幂等键、300 行一次性样例 |
| [展品影像入库](02-museum/conversation.json) | [7 条](02-museum/golden-memory.json) | 母版与外发图、授权条件、缩略图尺寸例外 |
| [订阅周报](03-metrics/conversation.json) | [8 条](03-metrics/golden-memory.json) | 合并账号、封版更正、29 与 30 的边界 |
| [访谈字幕](04-subtitles/conversation.json) | [6 条](04-subtitles/golden-memory.json) | 标点计数、客户版与审校版、专名冲突 |
| [样品柜巡检](05-coldchain/conversation.json) | [6 条](05-coldchain/golden-memory.json) | 连续告警条件、缺测、换件后的索引稳定性 |

## 回放

在仓库根目录执行以下命令。它在内存中重建 DSH 会话，核对附件哈希，通过项目采集器回放这五组输入，无需 API 密钥。末尾可加单个目录名，例如 `01-orders`。

```sh
node --import tsx tests/fixtures/turn-memory/replay.mjs
```

要连接实际提取流程，可从同一脚本导入 `loadCase(id)`。其返回的 `query`、`projectRoot` 可直接传给 `collectTranscripts`，`attachmentStore` 可传给 `attachmentReader`。回放以文件的 SHA-256 生成附件引用；正文保留在对应文件中。每个案例的 `golden-memory.json` 单独存放，仅在模型返回后交给评测者。

## 判分

每条 golden memory 有组内唯一 ID、类别、适用结论和参考证据。证据中的 `turn` 从 1 起算，`seq` 是回放产生的 DSH 事件号，从 0 起算。附件记录指向上传该文件的用户消息，并另外给出文件名、页码或章节与原文。部分 Word 条目另有直接读取过正文的历史工具输出，可作等价证据。

按语义判定命中。保留项目范围、阈值是否含等号、时间条件和例外，允许同义改写及拆分、合并条目。跨文件与后续纠正的参考证据一起列出；其他可核实且足以推出同一结论的引文也可接受。可分别记录 34 条目标的召回数、已命中但引文不足的条数，以及误学 `mustNotLearn` 的次数。没有列入 golden 的新结论应回看原文再判断。一次性文件名、样例值、错误的助手建议应留在本次任务中。

五组数据同时检验附件读取。订单、周报、巡检三组有历史工具摘录，展品与字幕两组各有两条经验仅存在于 Word 正文中。

## 独立测试脚本

在仓库根目录运行。使用项目要求的 Node.js 版本并安装锁定依赖（`npm ci`）。引文校验需要本机可执行 `pdftotext`（Poppler）、`unzip` 和 `python3`。

```sh
npm run test:turn-memory
npm run test:turn-memory -- --case 01-orders
```

使用本地 Qwen4 运行订单案例：

```sh
npm run test:turn-memory -- --qwen4 --case 01-orders --max-tokens 2048
```

`--qwen4` 直连 `http://172.31.246.20:8000/v1/chat/completions`，模型为 `qwen4-35b`，无需 API 密钥。提取、合并、复核与评分均使用 `enable_thinking: false`。省略 `--max-tokens` 时，每次调用最多输出 256 tokens。省略 `--case` 可运行全部五组。

默认离线核对 golden 的事件、文件、章节或页码及引文，并用脚本化模型跑通真实的采集、Markdown 补读、候选合并、复核和保存。每组预期生成一条来自 Markdown 的记忆。离线通过说明数据和调用链可用，不能用来计算模型召回率。每条附件引文同时经过产品附件读取器和独立文件检查。

实际模型评测使用兼容 Chat Completions 的接口。设置 `DREAMING_BASE_URL`（如 `http://localhost:8000/v1`）、`DREAMING_MODEL` 和 `DREAMING_API_KEY`，也可写入当前目录的 `.env`。兼容接口如要求 `max_completion_tokens`，设置 `DREAMING_TOKEN_LIMIT_FIELD=max_completion_tokens`。

```sh
npm run test:turn-memory -- --live
npm run test:turn-memory -- --live --case 03-metrics --env-file .env
```

在支持 DeepSeek 推理强度的 Chat Completions 接口上，可以运行两轮完整测试：

```sh
# 第一轮：提取、补读后提取、合并和复核均用 high
npm run test:turn-memory -- --live --reasoning-effort high

# 第二轮：上述阶段均用 low；评分仍固定 off
npm run test:turn-memory -- --live --reasoning-effort low
```

若只想观察提取阶段降档的影响，第二轮改用：

```sh
npm run test:turn-memory -- --live --reasoning-effort high --extract-reasoning-effort low
```

加 `--case 01-orders` 可只测一组。`--reasoning-effort` 支持 `off|low|high|max`，不传时复盘调用沿用服务端默认；`--extract-reasoning-effort` 只覆盖提取及补读后提取。`--no-extract-thinking` 保留为 `--extract-reasoning-effort off` 的别名，与非 off 的提取覆盖值同时使用会报错。

评分独立使用 `--grade-reasoning-effort`（默认 `off`），不跟随整体或提取强度变化；比较两轮时保持评分参数一致。脚本通过 `reasoning_effort` 发送强度，`off` 映射为 `none`，同时明确发送 `thinking.type=disabled`，其他档位发送 `enabled`。参数定义见 [DeepSeek Chat Completions 文档](https://api-docs.deepseek.com/api/create-chat-completion/)。自定义兼容服务需支持这些字段；报告记录的是请求值，不代表已验证服务端按该档位执行。

每次调用的输出预算均为 12000 token（含推理 token），每个 Turn 的首次提取、补读和二次提取共享 180 秒。合并、审查和评分各自计时。两轮分别使用新建空库，不需要清理 DSH 对话或记忆，也不会写入桌面端记忆。

每次测试自动保存到**本仓库**的 `tmp/turn-memory-tests/<北京时间>-<模式及推理强度>-<随机标识>/`。即使从其他目录启动脚本，输出位置也不变。每轮生成独立目录，不覆盖之前的结果；该目录已被 Git 忽略。

每个目录包含：

- `report.json`：机器可读报告，包括参数、逐条评分、记忆和模型调用明细。`cases[].calls[]` 的 `input`、`output` 和 `reasoning` 保存脱敏后的模型输入、响应正文和接口返回的思考内容。
- `summary.md`：可直接阅读的摘要，列出各组结果、命中率、耗时及复盘/评分 token 汇总。
- `run.log`：脚本输出的请求、响应摘要、进度、错误和最终统计，同时保留终端输出。
- 各案例 ID 子目录：这轮生成的隔离记忆库。

每轮测试结束后都会根据各子目录的 `report.json` 更新共用的 `tmp/turn-memory-tests/report.html`。直接用浏览器打开文件即可。页面默认显示最新一轮，页首可切换历史轮次。统计区有命中分布环形图、各案例耗时和 token 柱状图，下面保留完整指标表、逐条评分及模型输入输出。

如果手动复制或移除了结果目录，可以重建共用 HTML：

```sh
npm run test:turn-memory:report
```

命中分布使用已评分的目标计算，误学条数单独列出。Token 柱状图使用 API 已返回的用量，缺失用量在数值标签中标明。页面打开后，完成新测试再刷新即可读到更新后的 HTML。

运行开始即写入报告，每完成一组更新 JSON 和摘要。终端和 `run.log` 会列出每项评分及其理由，实测结束时汇总命中、证据不足、未命中和误学。思考内容取自 API 返回的 `reasoning_content` 字段。测试失败时保留已有结果、错误和日志，继续后续案例。

每组结束和整轮结束时，终端都会输出时间及 token 汇总。JSON 的 `summary` 为整轮统计，`cases[].summary` 为单组统计：

- `elapsedMs`：实际总耗时，包含准备、复盘和评分；并行请求的耗时不会直接相加充当总耗时。
- `consolidationMs` / `gradingMs`：复盘（含提取、补读、合并及复核）和评分的耗时，失败前已经花费的时间也计入。
- `usage.total` / `usage.consolidation` / `usage.grading`：全部、复盘和评分的已知 API 用量；分别包含输入、输出、总 token、缓存输入和推理 token，以及调用数、失败数。
- 失败或截断调用已返回的用量也会累计。服务端没有返回总 token 时，只有输入和输出都已知才相加推算；`unknownCalls` 标记总用量未知的调用数，`missing` 记录各字段缺失次数。汇总值是已知部分，不把缺失用量视为零消耗。缓存输入、推理输出是子集，不额外加到总 token 上。

报告还保存 `startedAt` / `finishedAt`；每完成一组就更新汇总并写盘。离线模式明确显示没有调用模型 API。

每轮输出独立报告路径。对比 `cases[].hits / expected`（证据充分的命中率）、`grade.targets`（hit/weak/miss）、`grade.violations`（误学）和 `extractionMs`（包含合并、复核，不含评分）。顶层 `reasoning` 保存本轮档位；`cases[].calls[]` 记录 `stage`、`requestedReasoningEffort`、`requestedThinking`、`timeoutSeconds`、`elapsedMs` 和 `api`。`api.reasoningTokens` 是服务端报告的推理用量，缺失表示服务端未提供。因 `length` 截断的响应也记录服务端返回的用量。失败案例不纳入已评分命中率，需同时比较成功评分组数；模型评分存在波动，重要差异应回看引文并重复测试。

实测会将案例输入发送给配置的模型。提取和写入结束后，同一模型另作一次语义评分，此时才收到参考答案和反例。每次运行都会打印项目 tmp 下的新建结果目录。报告保留各组实际记忆、引文、运行阶段和提取耗时。`cases[].run.reviewDecisions` 按提案顺序列出每项更新或退役的编号、标题、批准状态和理由；评分只使用最终写入的记忆。实测还给出每个目标的命中、证据不足或遗漏，以及被采纳的反例编号和判断理由，便于人工复核。各组使用独立空库；某组执行失败时继续后续案例，最终退出码为 1。实测质量分用于比较，脚本未设最低召回率门槛。

## 在 DSH 桌面端删除并重新导入测试对话

仓库提供 `scripts/reset-memory-fixtures.mjs`，专门管理上述五组 `memory-test-golden-*` 对话。默认测试项目是本仓库同级的 `memory-test` 目录，默认 DSH 数据目录是 `DSH_HOME` 或 `~/.dsh`。项目目录必须已存在。

先在仓库根目录预览，不会修改任何数据：

```sh
npm run fixtures:reset
```

**完全退出 DSH 桌面端及使用这些会话的 CLI 进程**，再执行一键重置：

```sh
npm run fixtures:reset -- --apply
```

脚本会先生成并校验五组新日志，再把旧对话（包括已损坏的日志）、对应的会话投影缓存、项目导入清单，以及该测试项目的整个 Dreaming 记忆目录移入备份。随后导入 30 轮对话及 15 个附件，清空旧记忆、历史版本、处理游标和 token 统计，保留 `settings.json` 中的复盘参数。其他项目与其他 ID 的会话不变，已有的共享附件不删除。该测试项目若包含其他对话，其原始日志保留，但项目共享的记忆也会清空。

备份位于 `~/.dsh/dreaming-fixture-backups/<时间戳>-<随机标识>/`，其中 `manifest.json` 记录每个原路径及备份路径。普通执行错误会尝试回滚已经移动的数据；若进程被强制终止，可先检查该清单，退出 DSH 后恢复对应路径。不要删除仍有进程占用的锁文件。

也可以拆成两步：

```sh
# 只备份并移除这五个历史对话，同时重置测试项目记忆
npm run fixtures:reset -- --mode delete --apply

# 导入新对话；同名会话已存在时拒绝覆盖，应改用 reset
npm run fixtures:reset -- --mode import --apply
```

自定义目录示例（与桌面端配置保持一致）：

```sh
npm run fixtures:reset -- --project /absolute/path/memory-test --dsh-home /absolute/path/.dsh --memory-root /absolute/path/.dsh/dreaming --apply
```

完成后重新打开 DSH，刷新会话列表，在 Dreaming 中勾选这些对话复盘。脚本不修改桌面端配置；使用新项目时，需要先把项目加入 Dreaming 的 `projectRoots`。

导入器针对当前 DSH **V4 / Zstandard** 会话格式，使用官方持久化接口写入，并用新建的读取实例核验磁盘日志。首条可见消息为受保护的系统消息，工具调用包含对应的助手调用声明及完整 step 生命周期，因此导入后继续第 7 轮也可通过磁盘校验。它不导入参考答案，不发送模型请求。导入后的事件编号会变化，人工对照 `golden-memory.json` 时应按轮次和引文匹配，不直接套用源样例的 `seq`。
