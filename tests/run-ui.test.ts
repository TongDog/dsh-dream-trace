import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

async function components(initial: unknown[]) {
  let position = 0
  const state = initial
  const source = (await readFile(new URL('../client/source.js', import.meta.url), 'utf8'))
    .replace('    function Page(', '    globalThis.components = { SessionPicker, RunSettings, RunOutcome, MemoryLibrary, LevelBar, summarizeRun, RunLog, RunProgress, StageLog };\n    function Page(')
  const context: any = { window: { __ModuleLoader__: { load(definition: any) {
    definition.factory(() => ({
      createElement: (tag: string, props: any, ...children: any[]) => ({ tag, props, children }),
      useState: (initial: unknown) => {
        const index = position++
        if (state[index] === undefined) state[index] = initial
        return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next }]
      },
      useRef: () => ({ current: null }),
      useEffect() {},
    }))
  } } } }
  runInNewContext(source, context)
  return (name: string, props: object) => { position = 0; return context.components[name]({ t: (key: string) => key, ...props }) }
}
const nodes = (node: any): any[] => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object' ? [node, ...nodes(node.children ?? [])] : []
const button = (tree: any, label: string) => nodes(tree).find(node => node.tag === 'button' && node.children.includes(label))

test('conversation picker supports individual selection, select-all, clear and explicit confirmation', async () => {
  const render = await components([[{ id: 'a', createdAt: '2026-01-01' }, { id: 'b', createdAt: '2026-01-02' }], [], '', 0])
  let submitted: string[] | undefined
  const page = () => render('SessionPicker', { project: '/test', onStart: (ids: string[]) => { submitted = ids } })
  assert.equal(button(page(), 'confirmRun').props.disabled, true)
  const checkbox = nodes(page()).find(node => node.tag === 'input')
  checkbox.props.onChange({ target: { checked: true } })
  assert.equal(submitted, undefined, 'checking a box must not start the run')
  assert.equal(button(page(), 'confirmRun').props.disabled, false)
  button(page(), 'confirmRun').props.onClick()
  assert.equal(JSON.stringify(submitted), '["a"]')
  button(page(), 'selectAll').props.onClick()
  button(page(), 'confirmRun').props.onClick()
  assert.equal(JSON.stringify(submitted), '["a","b"]')
  button(page(), 'clearSelection').props.onClick()
  assert.equal(button(page(), 'confirmRun').props.disabled, true)
})

test('settings form sends edited numeric parameters only on save', async () => {
  const settings = { reasoningEffort: 'off', turnConcurrency: 3 }
  const render = await components([settings])
  const saves: any[] = []
  const page = () => render('RunSettings', { settings, onSave: (value: unknown) => { saves.push(value) } })
  const fields = nodes(page()).filter(node => node.tag === 'input' && node.props.type === 'number')
  nodes(page()).find(node => node.tag === 'select').props.onChange({ target: { value: 'high' } })
  fields[0].props.onChange({ target: { value: '5' } })
  assert.equal(saves.length, 0)
  page().props.onSubmit({ preventDefault() {} })
  assert.equal(saves[0].reasoningEffort, 'high')
  assert.equal(saves[0].turnConcurrency, 5)
})

test('the progress summary counts committed changes and gives an empty run a neutral message', async () => {
  const render = await components([])
  const summary = (created: number, updated: number, retired: number) =>
    render('RunOutcome', { result: { created, updated, retired } }).children[0]
  assert.equal(summary(2, 1, 1), 'runChanges 4 · created 2 · updated 1 · retired 1')
  assert.equal(summary(0, 0, 0), 'noRunChanges')
})

test('interleaved turns are grouped by conversation with ordered previews and separate stage histories', async () => {
  const render = await components([])
  const a = { session: 'a', turn: 1 }, b = { session: 'b', turn: 1 }, later = { session: 'a', turn: 10 }
  const turns = [later, b, a].map(turn => ({ ...turn, preview: turn.session + turn.turn }))
  const entries = [
    { stage: 'collect' }, { stage: 'extract', target: a }, { stage: 'extract', target: b },
    { stage: 'read', target: a, index: 1, total: 2 }, { stage: 'extracted', target: b },
    { stage: 'reextract', target: a }, { stage: 'extracted', target: a, skippedItems: ['invalid candidate'] },
  ].map(entry => ({ ...entry, at: '2026-01-01T00:00:00Z' }))
  const log = render('summarizeRun', { turns, entries })
  const tree = render('RunLog', { log })
  const groups = nodes(tree).filter(n => n.props?.className === 'dreaming-turn-session')
  assert.deepEqual(groups.map(g => g.props.key), ['a', 'b'])
  const rows = (group: any) => nodes(group).filter(n => n.props?.className === 'dreaming-turn-line')
  assert.deepEqual(rows(groups[0]).map(row => row.children.map((cell: any) => cell.children[0])),
    [['Turn 1', 'a1', 'stage.extracted'], ['Turn 10', 'a10', 'stage.queued']])
  assert.equal(rows(groups[1]).length, 1)
  assert.ok(nodes(groups[0]).some(node => node.children.includes('extractedTurns 1 / 2')))
  const histories = nodes(tree).filter(node => node.tag?.name === 'StageLog')
  assert.deepEqual(histories.map(h => Array.from(h.props.entries, (step: any) => step.stage)),
    [['extract', 'read', 'reextract', 'extracted'], ['extract', 'extracted'], ['collect']])
  const details = nodes(render('StageLog', histories[0].props))
  assert.ok(details.some(n => n.children.includes('stage.read · 1/2')))
  assert.ok(details.some(n => n.children.includes('stage.extracted · invalid candidate')))
  assert.equal(details.filter(n => n.tag === 'time').length, 4)
})

test('progress counts distinct completed turns across batches and only fills on success', async () => {
  const render = await components([])
  const a = { session: 'first', turn: 3 }, b = { session: 'second', turn: 3 }
  const entries: { stage: string; target?: typeof a }[] = []
  const turns: typeof a[] = []
  const progress = (stage: string, target?: typeof a) => {
    entries.push({ stage, target })
    const log = render('summarizeRun', { turns, entries })
    const tree = render('RunProgress', { log, last: { stage: 'collect' } })
    return nodes(tree).find(n => n.tag === 'progress').props.value
  }
  assert.equal(progress('collect'), undefined)
  turns.push(a, b)
  assert.equal(progress('extract', a), 0)
  assert.equal(progress('read', a), 0)
  assert.equal(progress('reextract', a), 0)
  assert.equal(progress('extracted', a), 45)
  assert.equal(progress('extracted', a), 45)
  assert.equal(progress('publish'), 45)
  assert.equal(progress('collect'), 45)
  assert.equal(progress('extract', b), 45)
  assert.equal(progress('extracted', b), 90)
  assert.equal(progress('merge'), 90)
  assert.equal(progress('review'), 95)
  assert.equal(progress('failed'), 95)
  entries.pop()
  assert.equal(progress('publish'), 98)
  assert.equal(progress('done'), 100)
  const unchanged = render('RunProgress', { last: { stage: 'unchanged' } })
  assert.equal(nodes(unchanged).find(n => n.tag === 'progress').props.value, 100)
})

test('a stopped run retains completed and failed states and cancels unfinished turns', async () => {
  const render = await components([])
  const turns = [1, 2, 3, 4].map(turn => ({ session: 's', turn }))
  const entries = ['extracted', 'failed', 'read'].map((stage, i) => ({ stage, target: turns[i] }))
  const log = render('summarizeRun', { turns, entries: [...entries, { stage: 'failed' }] })
  assert.deepEqual(Array.from(log.sessions[0].turns, (row: any) => row.stage), ['extracted', 'failed', 'cancelled', 'cancelled'])
  assert.equal(log.completed, 1)
  const cancelled = render('summarizeRun', { turns, entries: [entries[0], { stage: 'cancelled' }] })
  assert.equal(nodes(render('RunProgress', { log: cancelled })).find(n => n.tag === 'progress').props.value, 22.5)
})

test('memory level counts reflect the search and access filters before a level is selected', async () => {
  const render = await components([])
  const memory = { title: 'Note', content: 'Body', category: 'fact', status: 'supported', updatedAt: '2026-01-01', sources: [{ quote: 'Example' }] }
  const all = [
    { ...memory, id: 'a', level: 2 }, { ...memory, id: 'b', level: 5, status: 'uncertain' },
    { ...memory, id: 'c', level: 3, status: 'stale' }, { ...memory, id: 'd', level: 4, sources: [] },
    { ...memory, id: 'e', level: 1 },
  ]
  let filters = { pausedOnly: true, query: 'EXAMPLE', category: 'all', status: 'active', level: 5 }
  const page = () => render('MemoryLibrary', {
    all, hidden: new Set(['a', 'b', 'c', 'd']), filters, setFilters: (next: typeof filters) => { filters = next },
    renderDetail: (fact: typeof all[number]) => ({ tag: 'article', id: fact.id }), formatDate: String,
  })
  const levels = render('LevelBar', page().children[0].props)
  const controls = nodes(levels).filter(n => n.tag === 'button')
  assert.deepEqual(controls.map(n => nodes(n).find(child => child.tag === 'strong').children[0]), [2, 0, 1, 0, 0, 1])
  assert.equal(nodes(page()).find(n => n.tag === 'article').id, 'b')
  controls[2].props.onClick()
  assert.equal(nodes(page()).find(n => n.tag === 'article').id, 'a')
  button(page(), 'resetFilters').props.onClick()
  assert.equal(filters.pausedOnly, false)
  assert.equal(filters.query, '')
  assert.equal(filters.level, 0)
})

test('settings reject the exact budget boundary, accept one more character, and discard drafts locally', async () => {
  const settings = { maxProposalChars: 12000, maxInputChars: 60000 }
  const render = await components([settings])
  const saves: any[] = []
  const page = () => render('RunSettings', { settings, onSave: (value: unknown) => saves.push(value) })
  const input = () => nodes(page()).find(node => node.props?.name === 'maxInputChars')
  const submit = () => page().props.onSubmit({ preventDefault() {} })
  assert.equal(button(page(), 'saveSettings').props.disabled, true)
  input().props.onChange({ target: { value: '13000' } })
  assert.equal(input().props['aria-invalid'], true)
  assert.equal(button(page(), 'saveSettings').props.disabled, true)
  submit()
  assert.equal(saves.length, 0)
  button(page(), 'discardEdits').props.onClick()
  assert.equal(input().props.value, 60000)
  input().props.onChange({ target: { value: '13001' } })
  submit()
  assert.equal(saves.length, 1)
  assert.equal(saves[0].maxInputChars, 13001)
})
