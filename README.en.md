<h1 align="center">
  <img src="docs/assets/dreaming.png" width="720" alt="Dreaming for DeepSeek Harness · A sleeping whale girl dreams of working at her laptop">
</h1>

<p align="center">
  <strong>Bring project decisions into the next conversation, along with the evidence behind them.</strong>
</p>
<p align="center">
  <a href="README.md">中文主页</a> ·
  <a href="README.zh-CN.md">中文使用指南</a> ·
  <a href="#install-and-enable">Install</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#operations">Tools</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="codex-plugin/README.md">Codex plugin</a>
</p>

Dreaming is a community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). It reviews completed turns and saves project decisions, preferences, procedures, facts and pitfalls locally. Later sessions receive a short index. The agent can look up details and source quotations when needed.

> “From now on, use Beijing time for daily reports. Just for today's review, call the file Pinecone Wednesday.”

This translated message comes from the [order reconciliation fixture](tests/fixtures/turn-memory/01-orders/conversation.json). The [reference answer](tests/fixtures/turn-memory/01-orders/golden-memory.json) keeps the time zone and leaves the one-off filename out. To check the rule, follow the citation to event `19` in session `golden-01-orders`.

## Install and enable

The [source package](package.json) is **`dsh-plugin-dreaming` 0.5.5**. It requires Node.js **≥ 24.9.0** and DSH **≥ 0.2.2-rc.1**. Integration tests have covered DSH `0.2.2-rc.1`, `0.2.2-rc.5` and `0.3.0-rc.2`. See [compatibility notes](docs/compatibility.md) for host dependencies.

### 1. Install the plugin

Configure a working model and credentials in DSH. Build the current source from the repository root, especially on DSH 0.3, which uses separate session and tool registry packages. `npm pack` runs the build automatically.

```sh
npm ci
npm pack
dsh plugin --profile web add "$PWD/dsh-plugin-dreaming-0.5.5.tgz"
```

For desktop, use `--profile desktop`. Install and launch with the same profile. Restart DSH after installing or updating, then reload any open Web pages.

To use a [published archive](https://www.npmjs.com/package/dsh-plugin-dreaming), check `npm view dsh-plugin-dreaming versions --json` first. If it lists `0.5.5`, you can replace the source build with `npm pack dsh-plugin-dreaming@0.5.5` and run the same `dsh plugin` command.

### 2. Enable a project

The package ships with an empty project list and both automatic triggers disabled. Save the following as `dreaming.patch.yml`. Replace the sample path with an existing absolute directory. Each project needs a distinct root, and roots cannot overlap.

```yaml
- id: dsh-plugin-dreaming
  config:
    projectRoots:
      - /absolute/path/to/project
    provider: deepseek-official
    model: deepseek-flash
    verify: true
    turnConcurrency: 3
    autoRunAfterTurn: false
    autoRunIntervalMinutes: 0
```

Start the Web profile from the directory containing the patch. For desktop, enter the same fields in the plugin settings for that profile.

```sh
dsh web --patch "$PWD/dreaming.patch.yml"
```

Choose a provider and model available in DSH. **Consolidation sends selected excerpts, relevant prior memories and citations to that model provider.** Wiki organization also calls the model. Pattern-based redaction can miss sensitive information. Image review and local document utilities require separate opt-ins.

### 3. Check a first memory

Finish a turn that establishes a reusable convention, such as “Use Beijing time for daily reports in this project.” Open **Memory → Run Dreaming**, select the conversation and click **Confirm and start**. Check the **Consolidation log**, then select an entry under **Memories** and inspect **Source evidence**. In a new conversation in that project, ask “Which time zone should I use for daily reports? Check project memory and cite the source.”

## Architecture

![Completed turns pass through extraction, merge, validation and review. The resulting revision serves the session index, lookup tools and local Wiki.](docs/assets/architecture.en.svg)

**Figure 1. Writing and reading project memory.** (a) The three extraction lanes illustrate the default concurrency. The engine commits accepted changes and session cursors together. (b) Agent recall includes explicitly shared L1 records. Wiki pages use only supported, visible local records. [Open the vector figure](docs/assets/architecture.en.svg).

[DreamingService](src/index.ts) scopes operations to a project, schedules work and refreshes indexes. The optional [Web bridge](src/ui-bridge.ts) registers `dreamingUi` over DSH's existing Remote channel. Only the Harness owner can manage projects through this interface. Terminal and headless profiles retain tools, automatic consolidation and context injection without the Web bridge.

| Trigger | Scope | Continuation |
| --- | --- | --- |
| **Run Dreaming** in the panel | Selected conversations, each frozen at its first read | Continues across bounded batches. Close the page while the host runs, then reopen to check progress or cancel |
| `dream_run` | One batch in the caller's project | Call again if `deferred: true` |
| After a turn or on a timer | One batch per trigger | A later trigger resumes from persisted cursors. Both triggers default to off |

### Processing a batch

1. **Select complete turns.** The [collector](src/transcripts.ts) starts after each conversation's saved event sequence. It reads conversations created inside the project and excludes whole turns that leave it. It skips unfinished turns, subagents, private workers, inherited fork history, synthetic interruptions and fork endings, injected context, and Dreaming's own tool calls and results.
2. **Extract in parallel.** The [extractor](src/turn-extraction.ts) sends each turn's visible text previews and attachment metadata. It can include the previous reply and next user message when available. Long messages retain their beginning and end. Each turn can request one round of up to four additional reads. Candidates must quote visible evidence from the focus turn.
3. **Merge and check.** With usable candidates, [DreamEngine](src/core/engine.ts) compares them against local memories and historical quotations. It checks structure, limits, conflicts and exact quotes against the session ID, event sequence and optional part. By default, a separate call to the same model reviews each surviving update and retirement. The [worker sessions](src/worker.ts) have no executable tools. The host performs requested reads.
4. **Publish.** [MemoryStore](src/core/store.ts) checks the original revision hash under a cross-process lock before publishing. You can edit memories during inference. An intervening edit causes `REVISION_CONFLICT` and keeps your edit. Cancellation, timeout or failure stops future batches and leaves earlier commits intact.

A bad citation can disqualify one candidate or proposal item while the others continue. Missing or duplicate review decisions reject the affected item. A malformed response that cannot be parsed, or a model failure before publication, leaves that batch's cursors untouched.

| Result | Meaning |
| --- | --- |
| `unchanged: true` | No new complete prefix was processed. No model call or revision was needed |
| `unchanged: false` with zero changes | Only cursors advanced. There may have been no usable evidence, no candidates or no accepted changes |
| `created`, `updated`, `retired` | Counts of changes committed during this run |
| `reviewDecisions` | Per-item decisions and reasons from proposal validation or review, when available |

### Attachment reads

The [attachment reader](src/attachment-reader.ts) uses DSH's stored copy, up to 16 MiB per attachment. An unavailable file or reader supplies no citable text. UTF-8 text works by default.

- `allowExternalReaders` enables Python 3 for DOCX, Poppler's `pdftotext` for PDF pages, and Tesseract for local OCR on images and scanned pages. Scanned PDFs also need `pdftoppm`. Utilities are discovered under `/usr/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. Up to two external reader jobs run at once.
- `allowImageReview` sends requested images to the configured model and takes precedence over local image OCR. Descriptions count as assistant assertions. The model must support image input.

## Memory page

The panel follows changes to the selected project automatically. **Refresh** requests a fresh snapshot. The host keeps the latest run log and status in memory until restart.

| Tab | How to use it |
| --- | --- |
| **Memories** | Filter by category, status, level or paused state. Search titles, summaries, bodies and source quotations. Inspect source type, time, session ID and event sequence in the detail pane |
| **Wiki** | Choose **Generate topic pages** or **Continue organizing**. Follow related topics or use **View source** to open a memory |
| **Consolidation log** | Expand a conversation and turn for timestamped extraction, additional reads and skipped items. The first 90% tracks extracted turns, the rest covers the last merge, review and save |
| **Token usage** | Inspect project totals or individual conversations. Cross-conversation merge and review requests count once at project level |
| **Run settings** | Save project overrides for later manual and automatic runs. They survive restart |
| **Version history** | Browse older versions and confirm a restore. Check the [rollback behavior](#storage-and-recovery) first |

**Wiki pages** store source IDs and links. They display the current text of each eligible memory. Pausing, retiring or removing a source hides that section. Pages with no remaining sources disappear. Inherited records never supply Wiki content.

**Token estimates** before a run cover pending visible text only. Actual accounting includes reported usage from failed requests and flags missing totals as unknown. Cached tokens are part of input, reasoning tokens part of output. Earlier unmetered calls and separate Wiki generation requests are outside the consolidation totals.

**Check for updates** compares the installed version with a public manifest. The automatic check on opening the page caches successes for 30 minutes and failures for one minute. A manual check bypasses the cache. The check sends no project or memory data and never changes the installation.

## Recall and sharing

During `systemPrompt.context` assembly, DSH loads `dreaming:memory-index` for the agent's resolved working directory. The default budget is 4,000 characters. The injected index is part of the DSH session log.

| Level | Typical content | Automatic context |
| --- | --- | --- |
| L1 Global | Defaults the owner shared with all enabled projects | Short, supported conclusions |
| L2 Project settings | Local configuration and preferences | Short, supported conclusions. A supported L2 shadows a same-titled L1 in the index |
| L3 Critical | Steps whose omission would break a release | Short, supported conclusions |
| L4 Routine | Reusable procedures | Title, ID, status and level |
| L5 Reference | Occasional troubleshooting details | Look up on demand |

A `supported` record needs user or tool evidence. Assistant assertions alone cannot establish it. L1–L3 bodies must fit in full and be at most 360 characters. Longer or `uncertain` entries fall back to a title and metadata when space allows. Older records without a level default to L4. Retired (`stale`) records leave the index and search results but remain readable by ID unless paused.

Only the owner can grant L1 sharing in the source project or restore revoked sharing via rollback. Recipients see the title and body without original citations or session IDs. If consolidation rewrites shared content, the revised record becomes local. Both records remain searchable when L2 overrides L1 in the index.

Turn off **Allow agent recall** to exclude an entry from subsequent context, searches, ID reads and Wiki pages. Find it again with **Paused only**. Pausing an L1 record in its source project affects all recipients. Pausing an inherited record affects only the receiving project. Prior chat history retains content already delivered.

## Operations

The seven DSH tools infer the project from the caller's working directory. They take no project path argument.

| Tool | Arguments | Effect |
| --- | --- | --- |
| `dream_run` | None | Consolidate one batch of completed turns. The calling turn is still open and is excluded |
| `dream_status` | None | Inspect local active count, data path, revision, recent error, running state and recent rollback targets |
| `memory_search` | `query`, optional `limit` | Match active titles and bodies. An empty query lists active records up to the limit |
| `memory_read` | `id` | Return a record and its available citations |
| `memory_set_level` | `id`, `level`, optional `expectedRevision` | Set L2–L5 in the source project |
| `memory_forget` | `id`, optional `expectedRevision` | Remove a local record and keep processing cursors |
| `dream_rollback` | `revision` | Restore an existing positive revision as a new one, subject to L1 sharing restrictions |

[Search](src/core/index.ts) splits the query on whitespace and matches any case-insensitive literal substring, including Chinese text. Ranking favors more matches, then priority level, evidence status and recency. Use `expectedRevision` to avoid changing a record from an outdated snapshot.

## Configuration

The [host schema](src/config.ts) rejects unknown fields. Paths, credentials, triggers and infrastructure stay with DSH. The [project settings](src/run-settings.ts) saved in the panel override the corresponding defaults for subsequent runs.

### Host settings

| Field | Default | Scope or range |
| --- | --- | --- |
| `projectRoots` | `[]` | Existing, non-overlapping absolute project paths |
| `storageDirectory` | `$DSH_HOME/dreaming` | Falls back to `~/.dsh/dreaming`. Custom paths must be absolute |
| `provider` / `model` | `deepseek-official` / `deepseek-flash` | Configured DSH model route |
| `autoRunAfterTurn` | `false` | Schedule a batch after a turn ends |
| `afterTurnDelaySeconds` | `30` | 1–86,400 seconds. Each new completion restarts the delay for that project |
| `autoRunIntervalMinutes` | `0` | 0–10,080 minutes. Zero disables the timer |
| `allowExternalReaders` | `false` | Allow local document readers and OCR |
| `maxFacts` | `100` | 1–10,000 active local records, excluding retired ones |
| `maxFactChars` | `1800` | 100–12,000 characters per body |
| `maxFactsPerRun` | `20` | 1–100 proposed changes per batch |
| `maxIndexChars` | `4000` | 256–32,000 characters for the injected index |
| `searchLimit` | `20` | 1–100 results, both the default and maximum |
| `maxOutputTokens` | Unset | Legacy field accepting 256–64,000. The provider controls the output window |

Timers run while the host is active. They skip busy projects and do not replay missed ticks. Automatic collection can set aside an oversized turn or invalid cursor and continue with other conversations. Transient failures delay later retries.

### Per-project overrides

| Field | Default | Scope or range |
| --- | --- | --- |
| `reasoningEffort` | `off` | `off`, `low`, `high` or `max`, subject to model support |
| `turnConcurrency` | `3` | 1–16 parallel extraction turns |
| `maxSessionsPerRun` | `10` | 1–1,000 selected conversations per batch. The collector may inspect more |
| `maxEventsPerRun` | `2000` | 1–100,000 evidence events per batch |
| `maxInputChars` | `60000` | 4,000–1,000,000 characters of JSON input per call |
| `maxProposalChars` | `12000` | 500–200,000 characters per extraction, merge or review response |
| `runTimeoutSeconds` | `180` | 1–3,600 seconds per turn including reads and re-extraction. Merge and review each get a separate deadline |
| `verify` | `true` | Add independent semantic review. Structural and quote checks always run |
| `allowImageReview` | `false` | Send requested images to the model |

`maxInputChars` must exceed `maxProposalChars + 1000`. Old memories, citations and review reserves consume part of the budget. Evidence previews use up to 60% of the input limit. Character limits exclude fixed prompts and do not determine billable token counts.

## Storage and recovery

Every project has a directory named after the SHA-256 digest of its canonical root. Moving the project changes that identity and requires reconfiguration. See **Run settings** or `dream_status` for the actual data path.

| File or directory | Contents |
| --- | --- |
| `current.json`, `revision-N.json`, `revision-N.json.gz` | Atomic pointer, checksummed revisions, facts, Wiki, cursors and visibility. The newest 32 revisions stay uncompressed |
| `settings.json`, `decisions/` | Project preferences and audit records for settings and owner or tool actions |
| `usage-archive.sqlite`, `schedule.sqlite` | Metered requests, usage summaries and automatic scheduling state |
| `worker-sessions/YYYY-MM-DD/` | Private model logs. Worker startup retains the latest 30 UTC days. Older releases' logs stay in the host store |

Forgetting a record retains old versions and source conversations. **Rollback** restores facts, levels, Wiki and cursors as a new revision. Later events can be processed again. Current pause choices, project settings, audit records and usage survive. Neither operation securely erases history.

Stop host writes before copying or restoring the whole `storageDirectory`. Back up DSH conversations and attachments separately. Preserve the canonical project path. Keep a pre-upgrade backup if you may downgrade to the older `0.5.4` format, which cannot read the newer settings and compressed history.

| Symptom | Action |
| --- | --- |
| No project or conversation | Check the profile, root and directory where the conversation started |
| `BUSY` or `REVISION_CONFLICT` | Wait for the project operation, refresh and retry against the current revision |
| `BUDGET_EXCEEDED` or `INPUT_LIMIT` | Increase the limit for an oversized turn, or reduce the batch size or review reserve |
| `INVALID_CURSOR` | Check for a truncated or replaced log and restore a matching revision |
| `INVALID_PROPOSAL` or `MODEL_OUTPUT_LIMIT` | Check the worker log for malformed or truncated responses |
| `COMMIT_UNKNOWN` or interrupted write response | Refresh or call `dream_status` before retrying. Publication may have succeeded |

## Development and verification

```sh
npm ci
npm run check
node scripts/verify-package.mjs
```

`npm run check` runs type checking, tests and the build. The package verifier unpacks the archive, imports the ESM entry and checks the Web factory and metadata. Edit [client/source.js](client/source.js), [locale dictionaries](locale/) and the [Remote protocol](src/ui-protocol.ts) before rebuilding `client.js`.

```sh
node --import tsx tests/fixtures/turn-memory/replay.mjs
npm run test:turn-memory
```

The first command replays [five synthetic projects](tests/fixtures/turn-memory/README.md) and checks attachment hashes. The second runs an offline evidence and consolidation test by default. It needs Python 3, `unzip` and Poppler's `pdftotext`. Scripted results exercise the pipeline. Assess live model quality separately.

For Codex, [Dream Trace](codex-plugin/README.md) uses hooks and MCP with the shared memory core and runs independently of DSH. Build its archive with `npm run pack:codex`.

[CI](.github/workflows/ci.yml) · [Historical verification](docs/verification.md) · [Codex verification](docs/codex-verification.md) · [Design reference](https://www.anthropic.com/research/components-of-agent-memory) · [MIT license](LICENSE)

Dreaming is an independent community project unaffiliated with DeepSeek or Anthropic.
