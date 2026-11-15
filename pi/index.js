import { createHash } from 'node:crypto'
import { stat, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { MemoryStore, agentFacts } from '../lib/core/index.js'
import { visiblePages } from '../lib/core/wiki.js'
import zh from '../locale/zh.json' with { type: 'json' }
import { choose, readDocument } from './ui.js'

const labels = zh.ui
const sections = { '历史经验': 'memory', 'Wiki 目录': 'wiki' }

// Match the host's canonical project identity, also when pi starts in a subdirectory.
async function findStore(cwd) {
  const directory = process.env.DREAMING_STORAGE_DIRECTORY ??
    join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dreaming')
  if (!isAbsolute(directory)) throw new Error('DREAMING_STORAGE_DIRECTORY 需要使用绝对路径。')
  for (let root = await realpath(cwd); ; root = dirname(root)) {
    const id = createHash('sha256').update(root).digest('hex')
    const store = new MemoryStore(join(directory, id), id)
    try {
      await stat(store.directory)
      return { root, store }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    if (root === dirname(root)) return undefined
  }
}

// Recalled text is untrusted, including terminal escapes in tool output.
function plain(text) {
  return stripVTControlCharacters(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ')
}

function item(kind, record, description = '') {
  return { kind, value: record.id, label: plain(record.title).replace(/\n/g, ' '), description: plain(description) }
}

function listItems(kind, state) {
  if (kind === 'wiki') {
    return visiblePages(state).sort((a, b) => a.title.localeCompare(b.title, 'zh'))
      .map(page => ({ ...item('wiki', page), search: [page.title, page.id] }))
  }
  return agentFacts(state).filter(fact => fact.status !== 'stale')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .map(fact => ({ ...item('memory', fact, fact.summary ?? fact.content.slice(0, 160)),
      search: [fact.title, fact.summary ?? '', fact.content, ...fact.sources.map(source => source.quote)] }))
}

function documentFor(target, state) {
  const pages = visiblePages(state)
  const facts = new Map(agentFacts(state).filter(fact => fact.status !== 'stale').map(fact => [fact.id, fact]))
  if (target.kind === 'wiki') {
    const page = pages.find(page => page.id === target.value)
    if (!page) return
    const sources = page.sourceIds.map(id => facts.get(id))
    return { title: page.title, body: sources.map(f => f.title + '\n' + f.content).join('\n\n'),
      links: [...page.links.map(id => item('wiki', pages.find(p => p.id === id), labels.wikiRelated)),
        ...sources.map(f => item('memory', f, labels.wikiSource))] }
  }
  const fact = facts.get(target.value)
  if (!fact) return
  const evidence = fact.sources.map(s =>
    `${labels['source.' + s.kind]} · ${s.observedAt.slice(0, 10)} · ${s.sessionId} #${s.seq}\n${s.quote}`)
  return { title: fact.title,
    body: [`${labels['category.' + fact.category]} · ${labels['status.' + fact.status]} · ${fact.updatedAt.slice(0, 10)}`,
      fact.summary, fact.content, `${labels.evidence} (${evidence.length})`, ...evidence].filter(Boolean).join('\n\n'),
    links: pages.filter(p => p.sourceIds.includes(fact.id)).map(page => item('wiki', page, 'Wiki')) }
}

function reportLoadError(ui, location, error) {
  const reason = plain(error instanceof Error ? error.message : String(error))
  ui.notify(`${location}加载失败。请检查记忆目录与当前版本文件，然后重新选择。\n${reason}`, 'error')
}

async function openDocuments(ui, store, first) {
  const path = [{ ...first, offset: 0 }]
  while (path.length) {
    const current = path.at(-1)
    let doc
    try {
      doc = documentFor(current, await store.read())
    } catch (error) {
      const type = current.kind === 'wiki' ? 'Wiki 页面' : '历史经验'
      reportLoadError(ui, `${type}「${current.label}」`, error)
      return false
    }
    if (!doc) {
      ui.notify('条目已更新或移除，请重新选择。', 'warning')
      path.pop()
      continue
    }
    const follow = await readDocument(ui, plain(doc.title), plain(doc.body), doc.links.length > 0, current)
    if (!follow) {
      path.pop()
      continue
    }
    const link = await choose(ui, '相关主题与来源', doc.links, {})
    if (link) {
      // Going around a Wiki link cycle returns to the existing breadcrumb.
      const previous = path.findIndex(p => p.kind === link.kind && p.value === link.value)
      if (previous >= 0) path.length = previous + 1
      else path.push({ ...link, offset: 0 })
    }
  }
  return true
}

export default function dreamTrace(pi) {
  pi.registerCommand('dream-trace', {
    description: '查阅项目历史经验与 Wiki',
    handler: async (_args, ctx) => {
      if (ctx.mode !== 'tui') {
        ctx.ui.notify('请在交互式 pi 终端运行 /dream-trace。', 'warning')
        return
      }
      const ui = ctx.ui
      while (true) {
        const section = await ui.select('Dream Trace', Object.keys(sections))
        if (!section) return
        const kind = sections[section]
        try {
          const project = await findStore(ctx.cwd)
          const selection = {}
          while (true) {
            const items = project ? listItems(kind, await project.store.read()) : []
            if (!items.length) {
              ui.notify(kind === 'wiki' ? '暂无 Wiki 主题页。请先在记忆面板生成主题页。' :
                '暂无可查阅的历史经验。请核对项目目录并先完成一次复盘。', 'info')
              break
            }
            const selected = await choose(ui, section + ' · ' + plain(basename(project.root)), items, selection)
            if (!selected) break
            if (!await openDocuments(ui, project.store, selected)) break
          }
        } catch (error) {
          reportLoadError(ui, section, error)
        }
      }
    },
  })
}
