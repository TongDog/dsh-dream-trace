/** Owner-only visual memory operations over Harness's existing typed Remote API. */
import type { Context } from '@deepseek-ai/cordis'
import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-typert-registry'
import { z } from 'zod'
import { CoreError } from './core/types.ts'
import type { DreamingService } from './index.ts'
import {
  changesRequest, historyRequest, forgetRequest, cancelRunRequest, estimateRequest, runRequest, settingsRequest, type RunRequest, type SettingsRequest, dreamingRemoteContribution, factRequest, levelRequest, projectRequest, rollbackRequest, searchRequest, updateCheckRequest, visibilityRequest,
  type FactRequest, type LevelRequest, type ProjectRequest, type RollbackRequest, type SearchRequest, type UpdateCheckRequest, type VisibilityRequest,
} from './ui-protocol.ts'

export type DreamingUiOperations = Pick<DreamingService, 'diagnostics' | 'changes' | 'history' | 'conversations' | 'estimateTokens' | 'saveSettings' | 'organizeWiki' | 'listProjects' | 'snapshot' | 'runLog' | 'status' | 'search' | 'read' | 'run' | 'startRun' | 'cancelRun' | 'setLevel' | 'setVisibility' | 'forget' | 'rollback' | 'checkUpdate'>

declare module '@deepseek-ai/cordis' {
  interface Context { dreamingUi: DreamingUiBridge }
}

/** All writes delegate to the same service methods used by the model tools. */
export class DreamingUiBridge extends TypertRemoteService {
  constructor(ctx: Context, private readonly operations: DreamingUiOperations) {
    super(ctx, 'dreamingUi')
    ctx.typert.register({
      package: dreamingRemoteContribution.package, face: 'host', schemas: [],
      model: { services: [], events: [], objects: [] }, invocations: dreamingRemoteContribution.descriptors,
    })
  }

  projects(signal: AbortSignal): string[] {
    this.owner(signal)
    return this.operations.listProjects()
  }

  diagnostics(signal: AbortSignal) {
    this.owner(signal)
    return this.operations.diagnostics()
  }

  history(request: z.infer<typeof historyRequest>, signal: AbortSignal) {
    return this.scoped(historyRequest, request, signal, input => this.operations.history(input.projectRoot, input.offset, input.expectedRevision))
  }

  changes(request: z.infer<typeof changesRequest>, signal: AbortSignal) {
    return this.scoped(changesRequest, request, signal, input => this.operations.changes(input, signal))
  }

  checkUpdate(request: UpdateCheckRequest, signal: AbortSignal) {
    return this.guarded(updateCheckRequest, request, signal, input => this.operations.checkUpdate(input.force, signal))
  }

  snapshot(request: ProjectRequest, signal: AbortSignal) {
    return this.scoped(projectRequest, request, signal, input => this.operations.snapshot(input.projectRoot))
  }

  runLog(request: ProjectRequest, signal: AbortSignal) {
    return this.scoped(projectRequest, request, signal, async input => this.operations.runLog(input.projectRoot))
  }

  status(request: ProjectRequest, signal: AbortSignal) {
    return this.scoped(projectRequest, request, signal, input => this.operations.status(input.projectRoot))
  }

  search(request: SearchRequest, signal: AbortSignal) {
    return this.scoped(searchRequest, request, signal, input => this.operations.search(input.projectRoot, input.query, input.limit))
  }

  read(request: FactRequest, signal: AbortSignal) {
    return this.scoped(factRequest, request, signal, input => this.operations.read(input.projectRoot, input.id))
  }

  organizeWiki(request: ProjectRequest, signal: AbortSignal) {
    return this.scoped(projectRequest, request, signal, input => this.operations.organizeWiki(input.projectRoot, signal))
  }

  conversations(request: ProjectRequest, signal: AbortSignal) {
    return this.scoped(projectRequest, request, signal, input => this.operations.conversations(input.projectRoot, signal))
  }

  estimateTokens(request: z.infer<typeof estimateRequest>, signal: AbortSignal) {
    return this.scoped(estimateRequest, request, signal, input => this.operations.estimateTokens(input.projectRoot, input.sessionIds, signal))
  }

  saveSettings(request: SettingsRequest, signal: AbortSignal) {
    return this.scoped(settingsRequest, request, signal, input => this.operations.saveSettings(input.projectRoot, input.settings, signal))
  }

  startRun(request: RunRequest, signal: AbortSignal) {
    return this.scoped(runRequest, request, signal, async input => this.operations.startRun(input.projectRoot, input.sessionIds))
  }

  cancelRun(request: z.infer<typeof cancelRunRequest>, signal: AbortSignal) {
    return this.scoped(cancelRunRequest, request, signal, async input => this.operations.cancelRun(input.projectRoot, input.runId))
  }

  run(request: RunRequest, signal: AbortSignal) {
    return this.scoped(runRequest, request, signal, input => this.operations.run(input.projectRoot, signal, input.sessionIds))
  }

  setVisibility(request: VisibilityRequest, signal: AbortSignal) {
    return this.scoped(visibilityRequest, request, signal, input => this.operations.setVisibility(input.projectRoot, input.id, input.visible, input.expectedRevision, signal))
  }

  setLevel(request: LevelRequest, signal: AbortSignal) {
    return this.scoped(levelRequest, request, signal, input => this.operations.setLevel(input.projectRoot, input.id, input.level, input.expectedRevision, signal))
  }

  forget(request: z.infer<typeof forgetRequest>, signal: AbortSignal) {
    return this.scoped(forgetRequest, request, signal, input => this.operations.forget(input.projectRoot, input.id, signal, input.expectedRevision))
  }

  rollback(request: RollbackRequest, signal: AbortSignal) {
    return this.scoped(rollbackRequest, request, signal, input => this.operations.rollback(input.projectRoot, input.revision, signal))
  }

  private owner(signal: AbortSignal): void {
    signal.throwIfAborted()
    // A shared-session guest must never enumerate the owner's other projects.
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') {
      throw new RemoteError('dreaming/forbidden', 'Only the Harness owner can manage project memory.', {})
    }
  }

  private async scoped<Input extends ProjectRequest, Output>(schema: z.ZodType<Input>, raw: unknown, signal: AbortSignal, operation: (input: Input) => Promise<Output>): Promise<Output> {
    this.owner(signal)
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new RemoteError('gateway/bad-request', 'Invalid Dreaming request.', {})
    // No normalization or filesystem lookup: callers must select an exact configured root.
    if (!this.operations.listProjects().includes(parsed.data.projectRoot)) {
      throw new RemoteError('dreaming/project-not-enabled', 'Project is not enabled in Dreaming configuration.', {})
    }
    return this.execute(operation, parsed.data, signal)
  }

  /** Owner-guarded call for operations that are not scoped to one project. */
  private async guarded<Input, Output>(schema: z.ZodType<Input>, raw: unknown, signal: AbortSignal, operation: (input: Input) => Promise<Output>): Promise<Output> {
    this.owner(signal)
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw new RemoteError('gateway/bad-request', 'Invalid Dreaming request.', {})
    return this.execute(operation, parsed.data, signal)
  }

  private async execute<Input, Output>(operation: (input: Input) => Promise<Output>, input: Input, signal: AbortSignal): Promise<Output> {
    try {
      const result = await operation(input)
      signal.throwIfAborted()
      return result
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof RemoteError) throw error
      throw new RemoteError('dreaming/operation-failed', error instanceof Error ? error.message : 'Dreaming operation failed.',
        error instanceof CoreError ? { code: error.code } : {})
    }
  }
}
