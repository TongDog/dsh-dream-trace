import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

async function components(initial: unknown[]) {
  let position = 0
  const state = initial
  const source = (await readFile(new URL('../client/source.js', import.meta.url), 'utf8'))
    .replace('    function Page(', '    globalThis.components = { SessionPicker, RunSettings, RunOutcome };\n    function Page(')
  const context: any = { window: { __ModuleLoader__: { load(definition: any) {
    definition.factory(() => ({
      createElement: (tag: string, props: any, ...children: any[]) => ({ tag, props, children }),
      useState: (initial: unknown) => {
        const index = position++
        if (state[index] === undefined) state[index] = initial
        return [state[index], (next: any) => { state[index] = typeof next === 'function' ? next(state[index]) : next }]
      },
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
