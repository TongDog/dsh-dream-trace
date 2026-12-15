# Dreaming for DeepSeek Harness

[中文主页](README.md) · [中文使用说明](README.zh-CN.md)

**Codex support:** [Dream Trace](codex-plugin/README.md) is a standalone Codex plugin using hooks for evidence capture and MCP for recall, consolidation and rollback. It shares the memory core and does not require Harness. Build its standalone archive with `npm run pack:codex`.

An independent project-memory plugin for **DeepSeek Harness >=0.2.2-rc.1 and <0.3.0-0 (tested on rc.5)**, requiring **Node.js >=24.9.0**. Consolidates completed conversations into evidence-linked observations, corrects outdated notes, injects a bounded index into later sessions, and supports rollback. Version **0.4.2** adds live consolidation progress and a timestamped run log to the **Memory** page in the dsh Web sidebar. It is not an official DeepSeek or Anthropic product.

[Install](#install-and-enable) · [Memory page](#memory-page) · [Operations](#operations) · [Architecture](#architecture) · [Configuration](#configuration) · [Development](#development-and-verification)

## Install and enable

[`dsh-plugin-dreaming@0.4.2` is available on npm](https://www.npmjs.com/package/dsh-plugin-dreaming). With a compatible dsh installation ready, download and install the published package without cloning this repository:

```sh
npm pack dsh-plugin-dreaming@0.4.2 --registry=https://registry.npmjs.org/
dsh plugin --profile web add /absolute/path/dsh-plugin-dreaming-0.4.2.tgz
```

The archive is downloaded to the current directory; replace the installation path with its absolute path. These commands use the existing `web` profile; if you choose another profile, install and launch with that same profile. The npm package provides the dsh plugin. Build and install the Codex version separately using the [Dream Trace guide](codex-plugin/README.md).

Alternatively, build and install a tarball from this repository:

```sh
npm ci
npm run check
npm pack
dsh plugin --profile web add /absolute/path/dsh-plugin-dreaming-0.5.4.tgz
```

The bundle starts with an empty allowlist. Create a workspace overlay `dreaming.patch.yml`:

```yaml
- id: dsh-plugin-dreaming
  config:
    projectRoots: [/absolute/path/to/project]
    storageDirectory: /absolute/path/to/dreaming-data
    provider: deepseek-official
    model: deepseek-flash
    autoRunAfterTurn: false
    afterTurnDelaySeconds: 30
    autoRunIntervalMinutes: 0
    verify: true
```

```sh
dsh web --patch /absolute/path/to/dreaming.patch.yml
```

For a source build, replace the archive path with the file produced by `npm pack`. After installing or updating, restart dsh and reload the browser to load the new client bundle. Configure credentials through dsh, not this plugin. Model routing must match an installed provider. The optional in-Harness `plugin_manager` can install a workspace bundle using its supported `install_bundle` workflow. The plugin itself never rewrites profile files.

## Memory page

Open **Memory** in the dsh Web sidebar, then select an enabled project. The page uses the same stored memories and operations as the agent tools.

- The four counters show active memories, supported memories, uncertain memories (**Needs review**), and the current revision. Active includes supported and uncertain records, excluding retired ones.
- Search titles, contents, and source quotations. Filter by procedure, decision, preference, fact, or pitfall, and by active, supported, uncertain, or retired status. The default view excludes retired records; select **Retired** or **All statuses** to inspect them.
- Select a record to read its full content, creation/update times, evidence quotations, source kind, observation time, session ID, and event sequence. These identifiers locate the original evidence; the page does not open the original conversation automatically.
- Toggle **Allow agent recall** in the detail pane. Paused records remain available under **Paused only**. Pausing a shared record at its source affects all receiving projects. A receiving project can also pause its own copy.
- Use **Run Dreaming** after completing work in the selected project. The page shows the operation result and reloads the current revision. **Refresh** fetches a fresh snapshot, including changes made through tools or background runs.
- **Remove memory** asks for confirmation before removing a current record. **Version history → Restore** asks for confirmation and restores the selected facts and processing cursors as a new revision. Both actions retain older revisions and source conversations.

An empty project list means `projectRoots` has not been configured. An enabled project with no records needs a completed conversation followed by a Dreaming run. The page displays operation failures without claiming that an update succeeded. Memory text is rendered as text, not executable markup.

The header shows the installed plugin version and a **Check for updates** button, and the page also checks once when it opens. The request fetches only the public manifest version from the project repository — no project or memory data is sent — and results are cached for 30 minutes. When a newer version exists, a banner shows the installed and latest versions with a link to the repository. The check never rewrites the installed dependency. To update, download and install the new npm version using the steps above, changing both the version and archive filename. Source installations require a fresh build and tarball. Restart dsh and reload the browser after updating.

The Web management API is restricted to the authenticated Harness owner; shared-session guests cannot enumerate projects or read or change memory through it. Project selection is limited to exact configured roots. The Web bridge is optional: headless and terminal profiles retain the same seven tools and background processing without a sidebar or API gateway.

The **Consolidation log** groups turns by conversation. Expand a turn to see when extraction and additional reads took place. The first 90% of the progress bar tracks the fraction of turns extracted. The remaining 10% covers the final merge, review and save. Manual runs count all pending turns in the selection across batches. Automatic runs count only the current batch.

## Operations

| Tool | Purpose |
|---|---|
| `dream_run` | Consolidate a bounded batch of completed turns for the caller's project |
| `dream_status` | Inspect memory version, recent error, active run and rollback revisions |
| `memory_search` | Literal keyword and Chinese substring search with citations |
| `memory_read` | Read one observation, status and original evidence |
| `memory_set_level` | Set L2–L5 in the source project. Only the owner panel can grant or restore L1 sharing. |
| `memory_forget` | Remove a current observation while retaining historical versions |
| `dream_rollback` | Restore facts and processing cursors as a new revision |

Finish a conversation turn before asking the agent to run `dream_run`; its currently open turn is excluded. `deferred: true` means the collector found more completed turns beyond this batch's budget; run again manually or wait for another automatic trigger. Automatic consolidation can run after a debounce following turn completion, or periodically using `autoRunIntervalMinutes`. Both are off by default. Timers require a running Host; persisted cursors let a later run resume work, but missed timer occurrences are not replayed.

`unchanged: true` means no new prefix was processed, no model was called, and no revision was created. A successful run with `unchanged: false` and zero created/updated/retired memories can still publish a revision that advances only the cursors. `running` and `lastRun` describe this Host process; they reset on restart, unlike memories, cursors, and revision history.

## Architecture

The plugin separates a **dsh adapter layer**, a **memory core**, and an **optional Web client**. All entry points delegate to `DreamingService`. The core has no dsh service dependency: the engine receives a `Generate` callback, which the Host implements using an isolated Agent session. DSH owns source logs, model execution, and prompt assembly; the plugin owns derived memory revisions. The [main README](README.md#整体架构) includes the architecture and recall diagrams.

| Module | Responsibility |
|---|---|
| [src/index.ts](src/index.ts) | Project scope, shared operations, triggers, context registration, timeouts, and lifecycle cleanup |
| [src/config.ts](src/config.ts) | Loader-facing configuration and strict runtime validation |
| [src/transcripts.ts](src/transcripts.ts) | Complete-turn selection, incremental cursors, project isolation, and evidence filtering |
| [src/core/engine.ts](src/core/engine.ts) | Input budgeting, extraction proposals, citation validation, semantic review, and changes |
| [src/worker.ts](src/worker.ts) | A single-response, tool-free Agent session with durable input/output logs |
| [src/core/store.ts](src/core/store.ts) | Cross-process writer locks, checksummed revisions, atomic publication, and recovery |
| [src/core/index.ts](src/core/index.ts) | Keyword search, record lookup, and bounded index rendering |
| [src/tools.ts](src/tools.ts) | Seven agent tools scoped to the caller's current project |
| [src/ui-bridge.ts](src/ui-bridge.ts) / [src/ui-protocol.ts](src/ui-protocol.ts) | Optional owner-only Remote service and shared strict request/result codecs |
| [client/source.js](client/source.js) / [locale/](locale/) | React panel, snapshot filtering, evidence details, and bilingual labels |
| [src/update-check.ts](src/update-check.ts) | Installed version, public manifest feed, semantic comparison, non-throwing status |

The Web client uses dsh's existing typed Remote transport, with no separate HTTP server. The bridge registers only when `typert` is available. Agent tools infer the project from the calling session; Web requests must select an exact configured root.

One model job runs per project. Memory edits can commit during inference. Publication checks the base hash under the writer lock and reports `REVISION_CONFLICT` if an edit intervened. Unloading cancels workers and timers, waits for active operations, and retains stored data.

## Processing and storage

The plugin reads original DSH events, removes inherited fork history and injected context, excludes subagent/worker sessions and its own tool output, redacts recognizable credentials, and supplies bounded evidence to a model-only worker. Workers use the production Agent loop, retain replayable inputs and outputs, have no executable tools even under a PTC caller, and use ordinary DSH event types. New worker logs live under `worker-sessions/YYYY-MM-DD/` in the project data directory. Each worker runtime removes UTC day folders older than the latest 30 calendar days on startup. Workers from previous releases stay in their original host session store. Exact source quotes are checked before a separate semantic review. The reviewer returns one approval and reason per proposed update or retirement. A complete review atomically publishes the approved changes and advances processing cursors, even when every item is rejected. A missing or repeated decision rejects the corresponding change.

DSH assigns each turn to its own extraction worker. Set `turnConcurrency` to 1–16 (default 3) to limit concurrent turns. Workers can use an adjacent reply and the next selected user message to interpret feedback. The first pass receives bounded text previews and attachment metadata and returns candidates plus optional read requests. The host resolves up to four references in one follow-up, then merges cited candidates with existing memories. Empty candidates skip the merge and review. Attachment reads use the immutable DSH copy (up to 16 MiB). UTF-8 text requires no decoder utility. Set `allowExternalReaders: true` to enable local document extraction and OCR. Helpers are discovered under /usr/bin, /opt/homebrew/bin and /usr/local/bin, with two concurrent attachment jobs across projects. DOCX body paragraphs use the Python 3 standard library. PDF pages use Poppler, scanned pages and images use local Tesseract. Enable `allowImageReview` to send requested images to the configured model for visual descriptions. Missing readers or attachments are reported as unavailable.

Each canonical project has its own directory under `storageDirectory`, identified by a SHA-256 hash of its path. Immutable JSON revisions and a checksummed current pointer support recovery; a cross-process writer lock prevents concurrent overwrites. Sources record session id, event sequence, original quote, source kind and observation time. The service refreshes project indexes on storage changes. Prompt assembly reads the in-memory index for the current resolved directory. The logged index prioritizes short supported conclusions for L1 (explicitly shared defaults), L2 (project settings/preferences) and L3 (critical lessons). L4 shows titles, L5 is retrieved on demand. Existing records default to L4. The Memory page lets you filter and change levels. All enabled projects can recall L1 conclusions, while source quotes remain in the originating project. No secondary Markdown copy or Wiki is maintained in this version.

Forgetting preserves processing cursors; rollback restores the selected revision's facts and cursors as a new revision, so later history may be processed again. `COMMIT_UNKNOWN` means publication may have succeeded before a durability or cleanup failure. Refresh the snapshot or call `dream_status` before deciding to retry. The same state check is appropriate after an interrupted write response.

`supported` means that cited observations support a bounded claim, not universal truth. Assistant-only assertions stay `uncertain`; `stale` facts are excluded from tool search and the injected index, but remain inspectable through the Memory page's **Retired** filter. Model-generated memory remains fallible. The optional reviewer reduces unsupported updates but is not a correctness guarantee.

Stop writers and back up the complete `storageDirectory` to preserve user decisions, usage and history. Back up DSH sessions separately. Restore the complete directory while the host is stopped, retaining the canonical project paths. Before upgrading, keep a copy in the original format. To downgrade to the previous 0.5.4 binary, restore that copy: the old binary cannot read versioned settings or compressed history. Match entries in `decisions/` to committed revision hashes or the settings decision chain. Older revisions can be stored as gzip JSON. The newest 32 remain plain. The usage archive stores compressed call records and group totals in SQLite and imports existing JSON records.

## Configuration

The complete table and examples are in the [Chinese guide](README.zh-CN.md#配置); the authoritative validation lives in `src/config.ts`. Defaults: 10 selected sessions, 2,000 evidence events, 60,000 input-data characters, 12,000 proposal characters, 100 current facts, 1,800 characters per fact, 20 changes per run, a 4,000-character index, thinking effort off (off, low, high or max) and a 180-second deadline per extraction turn including reads and follow-up extraction (standalone merge and review calls each have their own deadline). `maxInputChars` bounds JSON payloads, not tokens or fixed system/context overhead. Budget allocation reserves room for the review proposal. Automatic collection isolates an oversized turn or invalid cursor and continues other sessions. Adjust the limits or select the affected session to retry.

Allowlisted roots must exist, be directories and not overlap. Only conversations created inside a root are read; turns crossing outside it are excluded as a whole. Moving a project requires explicit reconfiguration. Tool calls cannot select another project. Full-log query reads still have a cost even when only a new suffix is processed.

`memory_forget` is not secure erasure: older revisions and original/worker transcripts retain history. Revisions are not automatically pruned. Pattern-based redaction cannot recognize every secret. Enabling a project allows selected history to be sent to the configured provider.

## Development and verification

```sh
npm ci
npm run check
node scripts/verify-package.mjs
```

`npm run check` runs type checking, tests, and the build; the package verification script is a separate check. The build emits Host ESM code and declarations into `lib/`, then bundles `client/source.js`, locale dictionaries, and strict Remote codecs into the distributed `client.js` with esbuild. Edit `client/source.js` and rebuild to change the panel. React comes from dsh's browser module table.

Bump `version` in `package.json` (and update `package-lock.json` and install filenames) for every release. The update check compares the public manifest's `version`; without a bump it reports no update.

Tests cover evidence validation, correction, rollback, cancellation, concurrent writers, project isolation, real DSH sessions, durable recall, tool schemas, optional Web Remote access, update-check version comparison and feed failures, and unload cleanup. Scripted adapters exercise the actual DSH loop without online credentials. They establish implementation behavior, not live-model memory quality or browser rendering. See [compatibility requirements](docs/compatibility.md) and the [verification record](docs/verification.md) for the checks actually completed.

Token usage: the “Token usage” tab shows persisted consolidation usage for the selected project or conversation, with totals and pie charts. Counts start when this feature is enabled; historical calls are not backfilled. Shared merge/review calls are counted once at project level. Failed calls retain reported usage, missing usage is marked unknown, and memory rollback does not reset accounting. Codex exposes the same accounting through `dream_status`.

Manual consolidation: click “Start consolidation”, select conversations (or Select all), check the token estimate for pending text, then confirm. Manual selections continue through bounded batches automatically; existing cursors skip processed content. The desktop starts a background run. Closing the page lets it continue. Reopen the page to monitor or cancel it. Errors, cancellation or a timeout stop subsequent batches while preserving committed batches. Automatic runs still process one batch. The “Run settings” tab saves per-project thinking effort, turn concurrency, input/proposal, session/event, timeout, review and image-review settings for subsequent manual and automatic runs, including after restart. Progress appears in “Consolidation log”.
