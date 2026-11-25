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

默认离线核对 golden 的事件、文件、章节或页码及引文，并用脚本化模型跑通真实的采集、Markdown 补读、候选合并、复核和保存。每组预期生成一条来自 Markdown 的记忆。离线通过说明数据和调用链可用，不能用来计算模型召回率。每条附件引文同时经过产品附件读取器和独立文件检查。

实际模型评测使用兼容 Chat Completions 的接口。设置 `DREAMING_BASE_URL`（如 `http://localhost:8000/v1`）、`DREAMING_MODEL` 和 `DREAMING_API_KEY`，也可写入当前目录的 `.env`。兼容接口如要求 `max_completion_tokens`，设置 `DREAMING_TOKEN_LIMIT_FIELD=max_completion_tokens`。

```sh
npm run test:turn-memory -- --live
npm run test:turn-memory -- --live --case 03-metrics --env-file .env
```

在支持 DeepSeek 思考开关的接口上，可用同一案例比较默认设置和关闭提取阶段思考的结果：

```sh
npm run test:turn-memory -- --live --case 01-orders
npm run test:turn-memory -- --live --case 01-orders --no-extract-thinking
```

第二条命令给每轮提取和补读后复查发送 `thinking: {"type":"disabled"}`。两组的合并、语义复核和评分均使用服务端默认设置，每次调用的输出预算均为 12000 token（含推理 token）。查看各自报告中 `cases[].calls[]` 的 `stage`、`requestedThinking`、`elapsedMs` 和 `api`。其中 `api.reasoningTokens` 是服务端报告的推理用量，缺失表示服务端未提供。因 `length` 截断的响应也会记录服务端返回的用量。

实测会将案例输入发送给配置的模型。提取和写入结束后，同一模型另作一次语义评分，此时才收到参考答案和反例。每次运行都会打印新建的临时报告路径。报告保留各组实际记忆、引文、运行阶段和提取耗时。`cases[].run.reviewDecisions` 按提案顺序列出每项更新或退役的编号、标题、批准状态和理由；评分只使用最终写入的记忆。实测还给出每个目标的命中、证据不足或遗漏，以及被采纳的反例编号和判断理由，便于人工复核。各组使用独立空库；某组执行失败时继续后续案例，最终退出码为 1。实测质量分用于比较，脚本未设最低召回率门槛。
