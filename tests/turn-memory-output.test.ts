import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
// @ts-expect-error Report builder is JavaScript.
import { buildReportIndex } from '../scripts/build-turn-memory-report.mjs'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))

test('each CLI run updates one static page which also imports historical reports', { timeout: 20000 }, async t => {
  const directories: string[] = []
  t.after(async () => {
    for (const directory of directories) await rm(directory, { recursive: true, force: true })
    await buildReportIndex()
  })
  const reports = await mkdtemp(join(tmpdir(), 'turn-report-test-'))
  t.after(() => rm(reports, { recursive: true, force: true }))
  const viewer = join(root, 'tmp/turn-memory-tests/report.html')
  assert.match(await readFile(await buildReportIndex(reports), 'utf8'), /暂无测试结果/)
  for (let i = 0; i < 2; i++) {
    const caseId = i === 0 ? '01-orders' : '02-museum'
    const { stdout } = await exec(process.execPath, ['--import', fileURLToPath(new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url)),
      join(root, 'scripts/test-turn-memory.mjs'), '--case', caseId], { cwd: reports, maxBuffer: 2 * 1024 * 1024 })
    const path = stdout.match(/报告：\s*(.+)/)![1].trim()
    const rel = relative(join(root, 'tmp/turn-memory-tests'), path)
    assert.ok(!rel.startsWith('..') && !isAbsolute(rel), path)
    const directory = dirname(path)
    directories.push(directory)
    const report = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(report.cases[0].id, caseId)
    assert.ok(report.finishedAt)
    assert.equal(report.summary.usage.total.calls, 9)
    const summary = await readFile(join(directory, 'summary.md'), 'utf8')
    assert.ok(summary.includes(caseId))
    assert.match(summary, /离线/)
    assert.match(summary, /耗时/)
    assert.match(summary, /token/i)
    const log = await readFile(join(directory, 'run.log'), 'utf8')
    assert.match(log, /model.request/)
    assert.match(log, /整轮测试/)
    assert.match(log, /通过/)
    await assert.rejects(access(join(directory, 'report.html')), { code: 'ENOENT' })
    assert.ok(stdout.includes(viewer))
    const shared = await readFile(viewer, 'utf8')
    assert.ok(shared.includes(`data-anchor="#run=${report.runId}"`))
    const run = `2026-11-30T18-00-0${i}-offline-sample`
    await mkdir(join(reports, run))
    await copyFile(path, join(reports, run, 'report.json'))
    const html = await readFile(await buildReportIndex(reports), 'utf8')
    assert.ok(html.includes(`<option value="0" data-anchor="#run=${run}"`))
    assert.ok(html.includes(caseId))
    assert.match(html, /模型输入/)
    assert.match(html, /模型输出/)
    assert.match(html, /离线未调用模型 API/)
    assert.match(html, /各案例总耗时/)
  }
  assert.notEqual(directories[0], directories[1])
  await symlink(join(reports, '2026-11-30T18-00-00-offline-sample'), join(reports, 'linked-run'))
  const html = await readFile(await buildReportIndex(reports), 'utf8')
  assert.match(html, /#run=2026-11-30T18-00-00-offline-sample/)
  assert.match(html, /#run=2026-11-30T18-00-01-offline-sample/)
  assert.match(html, /<template id="run-1">[\s\S]+01-orders/)
  assert.doesNotMatch(html, /linked-run|http:\/\/127\.0\.0\.1/)
})


test('failed live tests preserve their diagnostics and partial usage without making network calls', { timeout: 20000 }, async t => {
  const stub = await mkdtemp(join(tmpdir(), 'turn-output-failure-'))
  t.after(() => rm(stub, { recursive: true, force: true }))
  const preload = join(stub, 'fetch.mjs')
  await writeFile(preload, "globalThis.fetch = async () => new Response('fixture provider failure', { status: 503 })")
  let stdout = ''
  await assert.rejects(exec(process.execPath, ['--import', preload, '--import', fileURLToPath(new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url)),
    join(root, 'scripts/test-turn-memory.mjs'), '--live', '--case', '01-orders', '--reasoning-effort', 'low'], {
    cwd: stub, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, DREAMING_BASE_URL: 'https://example.com', DREAMING_MODEL: 'fixture', DREAMING_API_KEY: 'fake-test-key' },
  }), (error: any) => { stdout = error.stdout; return error.code === 1 })
  const path = stdout.match(/报告：\s*(.+)/)![1].trim()
  const directory = dirname(path)
  t.after(async () => { await rm(directory, { recursive: true, force: true }); await buildReportIndex() })
  const report = JSON.parse(await readFile(path, 'utf8'))
  assert.match(report.cases[0].error, /503/)
  assert.ok(report.finishedAt)
  assert.ok(report.summary.usage.total.failedCalls > 0)
  assert.match(await readFile(join(directory, 'summary.md'), 'utf8'), /失败/)
  const log = await readFile(join(directory, 'run.log'), 'utf8')
  assert.match(log, /503/)
  assert.match(log, /整轮测试/)
  assert.doesNotMatch(log, /fake-test-key/)
  assert.match(stdout, /turn-memory-tests\/report\.html/)
  const html = await readFile(join(root, 'tmp/turn-memory-tests/report.html'), 'utf8')
  assert.match(html, /暂无已知用量/)
  assert.match(html, /HTTP 503/)
})
