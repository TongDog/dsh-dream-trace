import { getSelectListTheme } from '@earendil-works/pi-coding-agent'
import { Input, SelectList, truncateToWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui'

export function choose(ui, title, items, selection) {
  const entries = items.map(item => ({
    item, title: item.label.toLocaleLowerCase(),
    text: (item.search ?? [item.label]).join('\n').toLocaleLowerCase(),
  }))
  return ui.custom((tui, theme, keys, done) => {
    const input = new Input()
    input.setValue(selection.query ?? '')
    let list, matches
    function filter() {
      const words = input.getValue().trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
      const filtered = entries.filter(entry => words.every(word => entry.text.includes(word)))
      // A named case is usually more relevant than one that only quotes the search term.
      if (words.length && items[0]?.kind === 'memory') {
        const inTitle = entry => words.every(word => entry.title.includes(word))
        filtered.sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)))
      }
      matches = filtered.map(entry => entry.item)
      list = new SelectList(matches, Math.max(1, Math.min(9, tui.terminal.rows - 8)), getSelectListTheme())
      list.setSelectedIndex(matches.findIndex(item => item.kind === selection.kind && item.value === selection.value))
      list.onSelect = item => {
        Object.assign(selection, { query: input.getValue(), kind: item.kind, value: item.value })
        done(item)
      }
      list.onCancel = () => done(undefined)
    }
    filter()
    return {
      get focused() { return input.focused },
      set focused(value) { input.focused = value },
      invalidate() {
        input.invalidate()
        list.invalidate()
      },
      render(width) {
        return [theme.fg('accent', truncateToWidth(title, width)),
          ...input.render(width), ...(matches.length ? list.render(width) :
            [truncateToWidth('没有匹配结果，请修改或清除关键词。', width)]),
          theme.fg('dim', truncateToWidth('输入关键词筛选 · ↑↓ 选择 · Enter 打开 · Esc 返回', width))]
      },
      handleInput(data) {
        if (['up', 'down', 'confirm', 'cancel'].some(key => keys.matches(data, 'tui.select.' + key))) {
          list.handleInput(data)
        } else {
          const previous = input.getValue()
          input.handleInput(data)
          if (previous !== input.getValue()) filter()
        }
        tui.requestRender()
      },
    }
  })
}

export function readDocument(ui, title, body, hasLinks, position) {
  return ui.custom((tui, theme, keys, done) => {
    let lastWidth, lines
    let height = 1
    return {
      invalidate() { lastWidth = undefined },
      render(width) {
        if (lastWidth !== width) {
          lines = [...wrapTextWithAnsi(title, Math.max(1, width)).map(line => theme.fg('accent', line)),
            '', ...wrapTextWithAnsi(body, Math.max(1, width))]
          lastWidth = width
        }
        height = Math.max(1, tui.terminal.rows - 8)
        const offset = Math.max(0, Math.min(position.offset, lines.length - height))
        position.offset = offset
        const end = Math.min(offset + height, lines.length)
        const footer = [`${offset + 1}–${end}/${lines.length}`, '↑↓ / PgUp PgDn 滚动',
          ...(hasLinks ? ['Enter 相关主题与来源'] : []), 'Esc 返回'].join(' · ')
        return [...lines.slice(offset, end),
          '', theme.fg('dim', truncateToWidth(footer, width))]
      },
      handleInput(data) {
        if (keys.matches(data, 'tui.select.cancel')) return done(false)
        if (hasLinks && keys.matches(data, 'tui.select.confirm')) return done(true)
        if (keys.matches(data, 'tui.select.down')) position.offset++
        if (keys.matches(data, 'tui.select.up')) position.offset--
        if (keys.matches(data, 'tui.select.pageDown')) position.offset += height
        if (keys.matches(data, 'tui.select.pageUp')) position.offset -= height
        tui.requestRender()
      },
    }
  })
}
