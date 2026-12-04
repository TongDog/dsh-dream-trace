import { createHash } from 'node:crypto'

const resultLabels = { hit: '命中', weak: '证据不足', miss: '未命中', violation: '误学' }
const stageLabels = { extract: '提取', reextract: '补读后提取', merge: '合并', review: '复核', grade: '评分' }
export const runAnchor = run => `#run=${encodeURIComponent(run)}`

export function evaluationResults(row) {
  if (!row.grade) return []
  const expected = new Map((row.targets ?? []).map(target => [target.id, target.content]))
  return [
    ...row.grade.targets.map(target => ({
      ...target, label: resultLabels[target.status], expected: expected.get(target.id) ?? '',
    })),
    ...row.grade.violations.map(violation => ({
      ...violation, id: '#' + (violation.index + 1), status: 'violation',
      label: resultLabels.violation, expected: row.forbidden?.[violation.index] ?? '',
    })),
  ]
}

function escape(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function pretty(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2) }
  catch { return text }
}

function code(title, value) {
  return value ? `<h4>${title}</h4><pre tabindex="0">${escape(value)}</pre>` : ''
}

const seconds = ms => ms == null ? '—' : `${(ms / 1000).toFixed(2)} 秒`
const effort = value => value === 'none' ? 'off' : value ?? '—'

const tokenColumns = [
  ['totalTokens', '总 token'], ['promptTokens', '输入 token'], ['completionTokens', '输出 token'],
  ['reasoningTokens', '其中推理'], ['cachedTokens', '其中缓存输入'],
]

function tokenCount(usage, field) {
  if (!usage?.calls) return '—'
  const missing = usage.missing?.[field]
  if (missing === usage.calls) return `未知（${missing} 次）`
  return missing ? `${usage[field]}（${missing} 次未知）` : String(usage[field])
}

function table(caption, columns, rows) {
  return `<div class="table metrics"><table><caption>${caption}</caption>
    <thead><tr>${columns.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`
}

function renderMetrics(report) {
  const { summary } = report
  const live = report.mode === 'live'
  const stages = [
    ['整轮', summary.elapsedMs, summary.usage.total],
    ['复盘', summary.consolidationMs, summary.usage.consolidation],
    ['评分', summary.gradingMs, summary.usage.grading],
  ]
  const runColumns = ['范围', '耗时', ...tokenColumns.map(([, label]) => label), '调用 / 失败']
  const runRows = stages.map(([label, ms, usage]) => {
    const tokens = tokenColumns.map(([field]) => `<td>${live ? escape(tokenCount(usage, field)) : '—'}</td>`).join('')
    return `<tr><th scope="row">${label}</th><td>${seconds(ms)}</td>${tokens}<td>${escape(usage.calls)} / ${escape(usage.failedCalls)}</td></tr>`
  })
  const caseColumns = ['案例', '命中 / 目标', '总耗时', '复盘耗时', '评分耗时', '总 token', '调用 / 失败']
  const caseRows = report.cases.map((row, index) => {
    const usage = row.summary?.usage?.total
    const hits = row.grade ? `${row.hits} / ${row.expected}` : '—'
    return `<tr><th scope="row"><a href="#case-${index}">${escape(row.id)}</a></th><td>${escape(hits)}</td>
      <td>${seconds(row.elapsedMs)}</td><td>${seconds(row.extractionMs)}</td><td>${seconds(row.gradingMs)}</td>
      <td>${live ? escape(tokenCount(usage, 'totalTokens')) : '—'}</td><td>${usage ? `${escape(usage.calls)} / ${escape(usage.failedCalls)}` : '—'}</td></tr>`
  })
  return `<section aria-label="耗时和用量">
    ${table('整轮指标', runColumns, runRows)}
    ${caseRows.length ? table('案例指标', caseColumns, caseRows) : ''}
    <p class="muted">${live ? '整轮耗时包含准备和报告写入。推理计入输出，缓存计入输入。用量按 API 已返回的数据统计。' : '离线未调用模型 API，表中的调用次数来自脚本模拟。'}</p>
  </section>`
}

function renderCall(call) {
  const input = call.input
  const location = call.turn == null ? '' : ` · 第 ${call.turn} 轮`
  const total = call.api?.totalTokens ?? (call.api?.promptTokens != null && call.api?.completionTokens != null
    ? call.api.promptTokens + call.api.completionTokens : undefined)
  const usage = call.api
    ? `输入 ${call.api.promptTokens ?? '—'} · 输出 ${call.api.completionTokens ?? '—'} · 推理 ${call.api.reasoningTokens ?? '—'} · 缓存输入 ${call.api.cachedTokens ?? '—'} token`
    : '暂无用量数据'
  const output = call.output ?? call.preview
  return `<details class="call">
    <summary><strong>#${escape(call.id)} ${escape(stageLabels[call.stage] ?? call.stage)}${escape(location)}</strong>
      <span>${escape(seconds(call.elapsedMs))} · ${escape(total ?? '—')} token${call.error ? ' · 失败' : ''}</span></summary>
    <p class="muted">${escape(usage)} · 推理强度 ${escape(effort(call.requestedReasoningEffort))} · 结束原因 ${escape(call.api?.finishReason ?? '—')}</p>
    ${call.error ? `<p class="miss">${escape(call.error.message ?? JSON.stringify(call.error))}</p>` : ''}
    <div class="io">
      <section><h3>模型输入</h3>${input ? code('系统提示', input.system) + code('用户输入', pretty(input.payload)) : '<p>暂无输入记录</p>'}</section>
      <section><h3>模型输出</h3>${output ? code('响应正文', pretty(output)) : '<p>暂无响应正文</p>'}
        ${call.reasoning ? `<details><summary>思考内容</summary><pre tabindex="0">${escape(call.reasoning)}</pre></details>` : '<p class="muted">未返回思考内容</p>'}</section>
    </div></details>`
}

function renderCase(row, index, mode) {
  const results = evaluationResults(row)
  const facts = new Map((row.facts ?? []).map(fact => [fact.id, fact]))
  const rows = results.map(result => `<tr>
    <td><span class="status ${escape(result.status)}">${result.label}</span></td>
    <td><strong>${escape(result.id)}</strong> ${escape(result.expected)}</td>
    <td>${escape(result.reason)}${result.facts.map(id => {
      const fact = facts.get(id)
      return fact ? `<details><summary>${escape(fact.title)}</summary><p>${escape(fact.content)}</p>
        <ul>${(fact.sources ?? []).map(source => `<li>${escape(source.quote)}</li>`).join('')}</ul></details>` : ''
    }).join('')}</td>
  </tr>`).join('')
  const status = row.grade ? `命中 ${row.hits}/${row.expected} · 误学 ${row.grade.violations.length}` :
    row.error ? '评估失败' : mode === 'offline' ? '离线样例' : '未评分'
  return `<article id="case-${index}">
    <header><h2>${escape(row.project ?? row.id)}</h2><p class="muted">${escape(row.id)} · ${escape(status)} · ${escape(seconds(row.elapsedMs))}</p></header>
    ${row.error ? `<p class="miss">${escape(row.error)}</p>` : ''}
    ${rows ? `<div class="table"><table><caption>逐条评估</caption><thead><tr><th>结果</th><th>参考目标</th><th>判定与实际记忆</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : mode === 'offline' && !row.error ? '<p>离线样例仅验证流程，不生成命中评分。</p>' : ''}
    ${row.facts?.length ? `<details><summary>本轮保存的记忆 · ${row.facts.length} 条</summary><ul>${row.facts.map(fact =>
      `<li><strong>${escape(fact.title)}</strong> ${escape(fact.content)}</li>`).join('')}</ul></details>` : ''}
    <h3>模型调用 · ${row.calls?.length ?? 0} 次</h3>
    ${(row.calls ?? []).map(renderCall).join('')}
  </article>`
}

const switchRun = `(() => {
  const picker = document.getElementById('run');
  const report = document.getElementById('report');
  if (!picker) return;
  function show() {
    if (location.hash.startsWith('#run=')) {
      const match = Array.from(picker.options).find(option => option.dataset.anchor === location.hash);
      picker.selectedIndex = match ? match.index : 0;
    }
    const template = document.getElementById('run-' + picker.value);
    report.replaceChildren(template.content.cloneNode(true));
  }
  picker.addEventListener('change', () => {
    location.hash = picker.selectedOptions[0].dataset.anchor;
  });
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#run=')) show();
  });
  show();
})();`

export function renderReportIndex(runs) {
  const scriptHash = createHash('sha256').update(switchRun).digest('base64')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'">
<title>记忆复盘评估</title>
<style>
:root{color-scheme:light dark;--surface:light-dark(#fff,#171d28);--bg:light-dark(#f5f7fb,#0e121a);--line:light-dark(#dbe1ed,#353e50);--muted:light-dark(#4c5b73,#a9b5c9);--accent:light-dark(#344ac5,#abb6ff);--success:light-dark(#087047,#75daa8);--warning:light-dark(#875500,#f6cc76);--danger:light-dark(#a82639,#ff9eaa)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);font:15px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}main{max-width:1240px;margin:auto;padding:clamp(16px,4vw,44px)}h1,h2,h3,h4,p{margin:0 0 10px}h1{font-size:clamp(26px,4vw,36px)}h2{font-size:22px}h3{font-size:16px;margin-top:16px}h4{font-size:14px}.muted,summary span{color:var(--muted)}a{color:var(--accent)}a:focus-visible,summary:focus-visible,pre:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
nav{display:flex;flex-wrap:wrap;gap:8px 18px;margin:16px 0}article{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:clamp(14px,3vw,30px);margin:16px 0}.table{overflow-x:auto}table{width:100%;border-collapse:collapse}caption{text-align:left;font-weight:700;padding-bottom:8px}th,td{text-align:left;vertical-align:top;padding:10px;border-bottom:1px solid var(--line)}.status{font-weight:650;white-space:nowrap}.hit{color:var(--success)}.weak{color:var(--warning)}.miss,.violation{color:var(--danger)}
.metrics{margin:16px 0;font-variant-numeric:tabular-nums}.metrics table{white-space:nowrap}.metrics td,.metrics thead th:not(:first-child){text-align:right}
.run-picker{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:16px 0}.run-picker select,.run-picker button{font:inherit;padding:4px 8px}.run-picker select{min-width:0;max-width:min(100%,36rem)}
details{margin:8px 0}summary{cursor:pointer}summary span{margin-inline-start:12px}.call{border:1px solid var(--line);border-radius:8px;padding:8px 12px}.call[open]>summary{margin-bottom:10px}.io{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.io section{min-width:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:34rem;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:10px;margin:0 0 12px;font:13px/1.55 ui-monospace,monospace}
@media(max-width:680px){.io{grid-template-columns:1fr}th,td{padding:6px}}
.charts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:20px 0}
.chart{min-width:0;margin:0;padding:16px;background:var(--surface);border:1px solid var(--line);border-radius:10px}
.chart h2{font-size:16px;margin-bottom:12px}.chart ul{list-style:none;padding:0;margin:0}
.bar-row{display:grid;gap:3px;margin:8px 0}.bar-label{display:flex;justify-content:space-between;gap:8px;font-size:13px}
.bar-track{height:9px;border-radius:5px;background:var(--bg);overflow:hidden}
.bar-fill{height:100%;border-radius:inherit;background:var(--accent)}.token-bar .bar-fill{background:var(--success)}
.donut{inline-size:106px;aspect-ratio:1;margin:0 auto 12px;border-radius:50%;display:grid;place-items:center;background:var(--segments)}
.donut span{inline-size:74px;aspect-ratio:1;display:grid;place-items:center;border-radius:50%;background:var(--surface);font-weight:700}
.legend li{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
.legend i{display:inline-block;inline-size:9px;block-size:9px;margin-inline-end:6px;border-radius:50%;background:var(--color)}
@media(max-width:900px){.charts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:580px){.charts{grid-template-columns:1fr}}
</style></head><body><main>
<h1>记忆复盘评估</h1>
${runs.length ? `<div class="run-picker">
  <label for="run">测试轮次</label>
  <select id="run">${runs.map(({ name }, index) => `<option value="${index}" data-anchor="${escape(runAnchor(name))}">${escape(name)}</option>`).join('')}</select>
</div>
<div id="report"></div>
${runs.map(({ name, report }, index) => `<template id="run-${index}">${renderReport(report, name)}</template>`).join('')}
<script>${switchRun}</script>` : '<p>暂无测试结果。</p>'}
</main></body></html>`
}

function barChart(title, rows, empty, style = '') {
  const max = Math.max(1, ...rows.map(row => row.value ?? 0))
  return `<figure class="chart ${style}"><h2>${title}</h2>${rows.some(row => row.value != null) ? `<ul>${rows.map(row =>
    `<li class="bar-row"><span class="bar-label"><span>${escape(row.label)}</span><strong>${escape(row.text)}</strong></span>
      ${row.value == null ? '' : `<div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${100 * row.value / max}%"></div></div>`}</li>`).join('')}</ul>` : `<p class="muted">${empty}</p>`}</figure>`
}

const nonnegative = value => Number.isFinite(value) && value >= 0 ? value : undefined

function renderCharts(report, scored) {
  const counts = { hit: 0, weak: 0, miss: 0 }
  for (const row of scored) {
    for (const { status } of row.grade.targets) {
      if (Object.hasOwn(counts, status)) counts[status]++
    }
  }
  const total = counts.hit + counts.weak + counts.miss
  const violations = scored.reduce((sum, row) => sum + row.grade.violations.length, 0)
  const palette = { hit: 'var(--success)', weak: 'var(--warning)', miss: 'var(--danger)' }
  const percent = count => (100 * count / total).toFixed(1) + '%'
  const hitEnd = 100 * counts.hit / total
  const weakEnd = 100 * (counts.hit + counts.weak) / total
  const pie = total ? `<div class="donut" style="--segments:conic-gradient(var(--success) 0% ${hitEnd}%, var(--warning) ${hitEnd}% ${weakEnd}%, var(--danger) ${weakEnd}% 100%)" aria-hidden="true"><span>${percent(counts.hit)}</span></div>
    <ul class="legend">${Object.entries(counts).map(([status, count]) =>
      `<li><span><i style="--color:${palette[status]}"></i>${resultLabels[status]}</span><strong>${count}（${percent(count)}）</strong></li>`).join('')}
      <li><span>误学</span><strong>${violations} 条</strong></li></ul>` : '<p class="muted">暂无评分数据</p>'
  const times = report.cases.map(row => ({ label: row.id, value: nonnegative(row.elapsedMs), text: seconds(row.elapsedMs) }))
  const tokens = report.mode === 'live' ? report.cases.map(row => {
    const usage = row.summary?.usage?.total
    const known = usage?.calls > (usage?.missing?.totalTokens ?? usage?.unknownCalls ?? 0)
    return { label: row.id, value: known ? nonnegative(usage.totalTokens) : undefined, text: tokenCount(usage, 'totalTokens') }
  }) : []
  return `<section class="charts" aria-label="本轮图表">
    <figure class="chart"><h2>命中分布</h2>${pie}</figure>
    ${barChart('各案例总耗时', times, '暂无耗时数据')}
    ${barChart('各案例总 token', tokens, report.mode === 'live' ? '暂无已知用量' : '离线样例未调用模型 API', 'token-bar')}
  </section>`
}

export function renderReport(report, run) {
  const cases = report.cases
  const scored = cases.filter(row => row.grade)
  const hits = scored.reduce((sum, row) => sum + row.hits, 0)
  const expected = scored.reduce((sum, row) => sum + row.expected, 0)
  const recall = expected ? `（${(100 * hits / expected).toFixed(1)}%）` : ''
  const folder = run ? './' + encodeURIComponent(run) + '/' : ''
  return `
<p class="muted">${escape(report.model ?? '离线样例')} · ${report.finishedAt ? '已结束' : '进行中'}</p>
${report.mode === 'live' ? `<p>已评分 ${scored.length}/${report.requestedCases?.length ?? cases.length} 组 · 命中 ${escape(hits)}/${escape(expected)}${recall}</p>
<p class="muted">整体推理 ${escape(effort(report.reasoning?.effort))} · 提取 ${escape(effort(report.reasoning?.extractEffort))} · 评分 ${escape(effort(report.reasoning?.gradeEffort))}</p>` : ''}
<nav aria-label="报告导航">${cases.map((row, index) => `<a href="#case-${index}">${escape(row.id)}</a>`).join('')}
${run ? `<a href="${escape(folder)}summary.md">摘要</a><a href="${escape(folder)}report.json">JSON 报告</a><a href="${escape(folder)}run.log">运行日志</a>` : ''}</nav>
${renderCharts(report, scored)}
${report.summary?.usage ? renderMetrics(report) : ''}
${cases.map((row, index) => renderCase(row, index, report.mode)).join('')}`
}
