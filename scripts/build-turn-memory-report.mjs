import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import lockfile from 'proper-lockfile'
import { renderReportIndex } from './turn-memory-report.mjs'

export const reportRoot = fileURLToPath(new URL('../tmp/turn-memory-tests/', import.meta.url))

async function readRun(root, name) {
  const file = join(root, name, 'report.json')
  try {
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      if (!(await handle.stat()).isFile()) return
      const report = JSON.parse(await handle.readFile('utf8'))
      if (Array.isArray(report?.cases)) return { name, report }
    } finally { await handle.close() }
  } catch (error) {
    if (!(error instanceof SyntaxError) && !['ENOENT', 'ENOTDIR', 'ELOOP', 'EMLINK'].includes(error.code)) throw error
  }
}

export async function buildReportIndex(root = reportRoot) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  // Serialize rebuilds so simultaneous tests cannot publish an older directory snapshot over a newer one.
  const release = await lockfile.lock(root, { retries: { retries: 20, factor: 1, minTimeout: 200 } })
  const output = join(root, 'report.html')
  const temporary = join(root, `.report-${randomUUID()}.tmp`)
  try {
    const entries = await readdir(root, { withFileTypes: true })
    const reports = await Promise.all(entries.filter(entry => entry.isDirectory()).map(entry => readRun(root, entry.name)))
    const runs = reports.filter(Boolean).sort((a, b) => {
      const timestamp = run => Date.parse(run.report.startedAt) || 0
      return timestamp(b) - timestamp(a) || b.name.localeCompare(a.name)
    })
    await writeFile(temporary, renderReportIndex(runs), { flag: 'wx', mode: 0o600 })
    await rename(temporary, output)
    return output
  } finally {
    try { await rm(temporary, { force: true }) }
    finally { await release() }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildReportIndex().then(path => console.log('报告页', path)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
