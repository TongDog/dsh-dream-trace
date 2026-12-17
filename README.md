<h1 align="center">
  <img src="docs/assets/dreaming.png" width="720" alt="Dreaming for DeepSeek Harness · 鲸鱼娘抱着被子睡觉，梦里还在电脑前工作">
</h1>

<p align="center">
  <strong>让下一次对话记得项目里的约定，也能查到你当时怎么说的。</strong>
</p>
<p align="center">
  <a href="README.en.md">English</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#整体架构">整体架构</a> ·
  <a href="README.zh-CN.md">中文使用指南</a> ·
  <a href="README.zh-CN.md#配置">配置参考</a> ·
  <a href="codex-plugin/README.md">Codex 插件</a>
</p>

Dreaming 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的社区记忆插件。它复盘项目中已经结束的对话轮次，把决策、偏好、操作步骤和踩坑经验存到本地。后续对话先加载一份短索引，需要细节时再查正文和证据。

> “报告以后都按北京时间划分自然日。今天评审的文件暂时叫松果星期三。”

这句话来自[订单对账样例](tests/fixtures/turn-memory/01-orders/conversation.json)。下次做报表时，智能体应该沿用北京时间，文件名则只用这一次。[参考答案](tests/fixtures/turn-memory/01-orders/golden-memory.json)把时区约定追溯到会话 `golden-01-orders` 的第 `19` 号事件，方便回查原话。

## 快速开始

当前源码为 [`dsh-plugin-dreaming`](package.json) **0.5.5**，要求 Node.js **≥ 24.9.0** 和 DSH **≥ 0.2.2-rc.1**。项目已在 DSH `0.2.2-rc.1`、`0.2.2-rc.5`、`0.3.0-rc.2` 上做过集成测试，其他版本请参考[兼容说明](docs/compatibility.md)。

### 1. 安装到正在使用的配置

先在 DSH 中配置好模型和凭据。在本仓库根目录执行以下命令。`npm pack` 会自动构建插件。

```sh
npm ci
npm pack
dsh plugin --profile web add "$PWD/dsh-plugin-dreaming-0.5.5.tgz"
```

桌面版将 `--profile web` 换成 `--profile desktop`。安装或更新后重启对应的 DSH，Web 端再刷新页面。[npm 安装与升级说明](README.zh-CN.md#安装)

### 2. 指定允许复盘的项目

默认项目列表为空，自动复盘关闭。创建 `dreaming.patch.yml`，将示例路径换成已有项目的绝对路径。多个项目目录不能重复或互相包含。

```yaml
- id: dsh-plugin-dreaming
  config:
    projectRoots:
      - /absolute/path/to/project
    provider: deepseek-official
    model: deepseek-flash
    verify: true
```

`provider` 和 `model` 应与 DSH 中可用的模型路由一致。Web 端可在配置文件所在目录启动。

```sh
dsh web --patch "$PWD/dreaming.patch.yml"
```

桌面版在对应配置的插件设置中填写相同字段。**复盘时，选中的对话片段、必要的历史记忆和引文会发给配置的模型服务。** 文本会先经过常见凭据脱敏，仍可能包含敏感信息。发送图片和调用本机文档解析工具都需要另行开启。

### 3. 复盘并核对第一条记忆

1. 在已启用的项目里完成一轮有明确约定的对话，例如“这个项目的日报按北京时间划分自然日”。
2. 打开侧栏 **记忆 → 开始复盘**，勾选对话，查看待处理文本的 token 估算，再点 **确认并开始复盘**。
3. 在 **复盘日志** 查看每轮进度。完成后在 **记忆库** 选中一条记忆，展开详情，在 **来源与证据** 中核对原话。
4. 在同一项目开启新对话，问“日报按哪个时区切日？请查项目记忆并给出来源”。也可以直接让智能体调用 `memory_search` 和 `memory_read`。

没有生成新记忆时，先查看[如何判断复盘结果](#如何判断复盘结果)。新版本可能只记录了处理进度。

## 整体架构

![Dreaming 架构。上图为会话采集、逐轮提取、合并复核与版本写入，下图为索引注入、按需读取和 Wiki 主题页。](docs/assets/architecture.svg)

**图 1　项目记忆的写入与读取。**（a）三个并行分支表示默认同时提取的轮数。合并时读取旧记忆与引文，每批将通过检查的变更和会话游标一起保存。（b）智能体可以读取显式共享的 L1 结论，Wiki 仅引用本项目内允许使用且有据可查的记忆。[查看矢量原图](docs/assets/architecture.svg)

[DreamingService](src/index.ts) 负责确定项目、调度任务和刷新索引。[Web 面板](client/source.js) 通过 DSH 的 Remote 通道调用插件注册的 [`dreamingUi` 接口](src/ui-bridge.ts)，只有宿主所有者能通过该接口管理记忆。没有 Web 桥接时，终端仍可使用七个工具、后台复盘和索引注入。

| 入口 | 一次处理多少 | 何时继续 |
| --- | --- | --- |
| 面板勾选对话 | 固定每个所选对话首次读取时的内容，分批处理 | 自动继续到选中内容处理完。关闭页面后宿主继续运行，可重新打开并取消 |
| 智能体调用 `dream_run` | 当前项目的一批完整回合 | 返回 `deferred: true` 时可再次调用 |
| 自动复盘 | 每次触发处理一批 | 回合结束后延迟触发，或等待下个定时点。两种方式默认都关闭 |

### 复盘流程

1. **按项目采集。** [采集器](src/transcripts.ts) 从每个会话上次处理到的事件序号继续，只读在项目内创建的会话。跨出项目的整轮、未结束的轮次、子代理、复盘工作会话、分叉继承内容、注入的上下文和插件自己的工具结果都排除在证据之外。
2. **逐轮提取。** [提取器](src/turn-extraction.ts) 先给模型看本轮可见文本的首尾、附件信息和可用的相邻反馈。每轮可集中请求一次[补读](src/attachment-reader.ts)，最多四项。候选必须引用本轮实际可见的原文。默认并行三轮，每轮独立计时。
3. **合并与复核。** [记忆引擎](src/core/engine.ts) 把有引用的候选与旧记忆对照，提出新增、修正或退役。程序检查引用、结构、冲突和长度。默认再由同一模型的独立[工作会话](src/worker.ts)逐项核对结论。工作会话禁用工具，补读由宿主执行。
4. **逐批保存。** [MemoryStore](src/core/store.ts) 在写锁内核对原版本的哈希，再发布新版本。推理期间仍可管理记忆。如果有人先改了记忆，当前批次会报告 `REVISION_CONFLICT`，保留对方的修改。取消、超时或出错时，先前已提交的批次保留。

### 如何判断复盘结果

| 结果 | 含义 |
| --- | --- |
| `unchanged: true` | 没有新的完整会话片段要处理，未调用模型，也没有写新版本 |
| `unchanged: false`，变更数均为 0 | 已推进游标。可能没有可用证据、没有候选，或所有变更都被拒绝 |
| `created`、`updated`、`retired` | 本次实际写入的新增、更新和退役条数 |
| `reviewDecisions` | 查看合并后逐项校验或复核的决定和原因。缺少或重复的复核决定会使对应变更被拒绝 |

单条引文不符时可以跳过该项，继续处理其他候选。若整个响应无法解析，或在发布前发生模型错误，当前批次不会推进游标。[更多排查方法](README.zh-CN.md#常见问题)

## 后续会话如何使用记忆

DSH 装配 `systemPrompt.context` 时，按当前工作目录读取 `dreaming:memory-index`。默认上限为 4,000 字符。记忆是可核对的历史资料，涉及版本、时间或环境时仍需检查当前情况。

| 层级 | 适合记录 | 自动加载 |
| --- | --- | --- |
| L1 全局通用 | 所有者明确共享给全部已启用项目的约定 | 有据可查的短结论 |
| L2 项目配置 | 项目采用的时区、工具链、偏好 | 有据可查的短结论，同名时优先于 L1 |
| L3 关键经验 | 遗漏就会导致发布失败的步骤 | 有据可查的短结论 |
| L4 常规经验 | 可复用的日常操作 | 标题、ID、层级和状态 |
| L5 备查细节 | 低频排错细节 | 只在需要时检索或按 ID 读取 |

L1–L3 的正文须有证据支持、长度不超过 360 字符且能完整放入索引。否则只尝试放入标题等信息。待确认项只列标题等信息，退役项不参与自动索引和搜索。暂停的记忆也无法按 ID 读取。

[`memory_search`](src/core/index.ts) 匹配标题和正文，支持中文子串。面板还可以搜索摘要和证据原文。[Wiki](src/core/wiki.ts) 用模型将有据可查的本地记忆整理成相互链接的主题页。页面按 ID 读取当前正文，点击 **查看来源** 即可回到记忆详情。

## 工具与配置

在启用的项目中，智能体可以用 `dream_status` 查看状态，用 `dream_run` 执行复盘，用 `memory_search` 和 `memory_read` 查证据。需要调整记忆时，可在来源项目使用 `memory_set_level`、`memory_forget` 或 `dream_rollback`。跨项目共享须由所有者在面板确认。

要让 DSH 在每轮结束后自动复盘，可在配置中设置 `autoRunAfterTurn: true`。默认等待 30 秒，期间又完成一轮就重新计时。也可以将 `autoRunIntervalMinutes` 设为正整数，按分钟定时复盘。两种方式都需要宿主保持运行。

[工具参数](README.zh-CN.md#通过智能体工具使用) · [管理共享与暂停](README.zh-CN.md#共享与暂停) · [复盘设置与用量](README.zh-CN.md#复盘设置与用量) · [全部配置](README.zh-CN.md#配置)

## 数据与恢复

每个项目在 `storageDirectory` 下有独立目录，目录名取规范化项目路径的 SHA-256。默认位置为 `$DSH_HOME/dreaming`，没有设置 `DSH_HOME` 时使用 `~/.dsh/dreaming`。移动项目后需要重新配置，记忆不会自动迁移。

- **暂停**让智能体暂时无法读取某条记忆。管理页保留记录，随时可以恢复。
- **移除**从当前版本删除一条本地记忆，保留处理游标。旧版本和原始对话仍可包含这条内容。
- **回滚**把历史版本的记忆、Wiki 和游标恢复为一个新版本。之后的历史可能再次被处理。当前暂停选择、复盘设置和用量保持不变。

升级前先停止宿主写入，完整备份插件数据目录，并单独备份 DSH 会话。写入结果不确定时先刷新面板或调用 `dream_status`。[存储结构、降级与恢复](README.zh-CN.md#数据与恢复)

## 开发与验证

在仓库根目录安装依赖后运行以下检查。

```sh
npm ci
npm run check
node scripts/verify-package.mjs
```

`npm run check` 依次运行类型检查、测试和构建。打包检查会解包并加载实际发布入口。修改 Web 界面请编辑 [client/source.js](client/source.js) 与 [locale/](locale/)，构建时生成 `client.js`。宿主和客户端共用 [Remote 协议](src/ui-protocol.ts)。

```sh
node --import tsx tests/fixtures/turn-memory/replay.mjs
npm run test:turn-memory
```

第一条命令重放五组[虚构项目对话](tests/fixtures/turn-memory/README.md)并核对附件。第二条默认离线验证引文、补读、合并、复核与写入，需要 `python3`、`unzip` 和 Poppler 的 `pdftotext`。脚本化模型的结果只能验证流程。线上模型的提取质量需要单独评测。

本仓库也提供独立的 [Dream Trace](codex-plugin/README.md)。它通过 Codex hooks 采集证据，通过 MCP 提供工具，与 Dreaming 共用记忆核心。运行 `npm run pack:codex` 单独打包，无需安装 DSH。

[持续集成](.github/workflows/ci.yml) · [历史验证记录](docs/verification.md) · [Codex 验证记录](docs/codex-verification.md) · [设计参考](https://www.anthropic.com/research/components-of-agent-memory) · [MIT 许可证](LICENSE)

Dreaming 是独立社区项目，与 DeepSeek 和 Anthropic 均无官方隶属关系。
