/**
 * dsh-schedule-workspace —— 浏览器半边。
 *
 * 官方「自动化任务」面板按会话/按工作区看，模型是全局默认，一个任务一个模型做不到。
 * 这一页补两件事：
 *   1. 所有工作区的任务合成一张表（按工作区分组，一眼看清哪条在哪个目录跑）；
 *   2. 每条任务单独选模型（provider/model），存进任务的 target.create.model，
 *      由宿主半边在投递、建会话时 agent.model.select 上去。
 *
 * 只做本地读写：数据全走宿主已有的 Schedule Remote，不另开存储。
 */
window.__ModuleLoader__.load({
  id: 'dsh-schedule-workspace',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const { useCallback, useEffect, useMemo, useState } = React
    const h = React.createElement

    // ------------------------------------------------------------------ 工具

    const STATUS_LABEL = { active: '进行中', paused: '已暂停', ended: '已结束' }
    const STATUS_TONE = { active: '#16a34a', paused: '#d97706', ended: '#6b7280' }

    function pad2(value) {
      return String(value).padStart(2, '0')
    }

    function formatLocal(iso) {
      if (typeof iso !== 'string') return '—'
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return iso
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    function workspaceLabel(path) {
      if (typeof path !== 'string' || path === '') return '未指定（默认工作区）'
      const parts = path.split(/[\\/]/).filter(Boolean)
      return parts.length > 0 ? parts[parts.length - 1] : path
    }

    function modelLabel(model) {
      if (model === undefined || model === null) return '默认模型'
      if (typeof model === 'string') return model
      if (typeof model.provider === 'string' && typeof model.model === 'string') {
        return `${model.provider} / ${model.model}`
      }
      return '默认模型'
    }

    function targetOf(entry) {
      return entry !== null && typeof entry === 'object' ? entry.target : undefined
    }

    function createSpecOf(entry) {
      const target = targetOf(entry)
      if (target === undefined || target === null) return undefined
      if (target.kind === 'session') return undefined
      return target.create
    }

    function recordOf(entry) {
      return entry !== null && typeof entry === 'object' ? entry.record : undefined
    }

    /** 目录条目有扁平（title 在顶层）和嵌套（record.title）两种形态，取到就算。 */
    function fieldOf(entry, key) {
      if (entry === null || typeof entry !== 'object') return undefined
      if (entry[key] !== undefined) return entry[key]
      const record = recordOf(entry)
      return record === null || typeof record !== 'object' ? undefined : record[key]
    }

    /** 目录短名：任务在哪个目录跑。 */
    function cwdOf(entry) {
      const create = createSpecOf(entry)
      return create !== undefined && typeof create.cwd === 'string' ? create.cwd : ''
    }

    function modelOf(entry) {
      const create = createSpecOf(entry)
      return create !== undefined ? create.model : undefined
    }

    // ----------------------------------------------------------------- 样式

    const STYLE = `
      .sw-page { display:flex; flex-direction:column; gap:14px; padding:18px 20px 40px; height:100%; overflow:auto; }
      .sw-head { display:flex; align-items:baseline; gap:12px; }
      .sw-title { font-size:16px; font-weight:650; }
      .sw-sub { font-size:12.5px; opacity:.6; }
      .sw-toolbar { display:flex; gap:8px; align-items:center; }
      .sw-search { flex:1; max-width:280px; padding:6px 10px; border-radius:8px; border:1px solid rgba(127,127,127,.28); background:transparent; color:inherit; font-size:13px; }
      .sw-btn { padding:6px 12px; border-radius:8px; border:1px solid rgba(127,127,127,.28); background:transparent; color:inherit; font-size:13px; cursor:pointer; }
      .sw-btn:hover { background:rgba(127,127,127,.12); }
      .sw-group { border:1px solid rgba(127,127,127,.18); border-radius:12px; overflow:hidden; }
      .sw-grouphead { display:flex; align-items:baseline; gap:10px; padding:10px 14px; background:rgba(127,127,127,.08); font-size:13px; font-weight:600; }
      .sw-grouppath { font-size:11.5px; opacity:.55; font-weight:400; }
      .sw-row { display:grid; grid-template-columns: minmax(0,1fr) 150px 132px 190px; gap:10px; align-items:center; padding:10px 14px; border-top:1px solid rgba(127,127,127,.14); font-size:13px; }
      .sw-row:first-child { border-top:none; }
      .sw-task { min-width:0; display:flex; flex-direction:column; gap:3px; }
      .sw-name { font-weight:550; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sw-meta { font-size:11.5px; opacity:.55; }
      .sw-status { font-size:11.5px; font-weight:600; }
      .sw-select { width:100%; padding:5px 8px; border-radius:8px; border:1px solid rgba(127,127,127,.28); background:transparent; color:inherit; font-size:12.5px; }
      .sw-empty { padding:28px 16px; text-align:center; opacity:.6; font-size:13px; }
      .sw-error { padding:10px 14px; border-radius:10px; background:rgba(220,38,38,.1); color:#dc2626; font-size:12.5px; }
      .sw-hint { font-size:11.5px; opacity:.5; }
    `

    function ensureStyle() {
      if (typeof document === 'undefined') return
      if (document.getElementById('dsh-schedule-workspace-style') !== null) return
      const style = document.createElement('style')
      style.id = 'dsh-schedule-workspace-style'
      style.textContent = STYLE
      document.head.appendChild(style)
    }

    // ------------------------------------------------------------------ 视图

    function ModelCell({ entry, models, onApply, busy }) {
      const current = modelOf(entry)
      const target = targetOf(entry)
      const editable = target !== undefined && target !== null && target.kind !== 'session'
      const value = current === undefined || current === null
        ? ''
        : `${current.provider}/${current.model}`
      const options = useMemo(() => {
        const rows = [{ value: '', label: '默认模型' }]
        const seen = new Set()
        for (const group of models) {
          for (const model of group.models) {
            const id = `${group.id}/${model.id}`
            if (seen.has(id)) continue
            seen.add(id)
            rows.push({ value: id, label: `${group.name ?? group.id} · ${model.name ?? model.id}` })
          }
        }
        if (value !== '' && !seen.has(value)) rows.push({ value, label: `${value}（当前）` })
        return rows
      }, [models, value])

      if (!editable) {
        return h('div', { className: 'sw-hint' }, '跟随原会话')
      }
      return h('select', {
        className: 'sw-select',
        value,
        disabled: busy,
        onChange: (event) => {
          const next = event.target.value
          if (next === '') onApply(entry, undefined)
          else {
            const slash = next.indexOf('/')
            onApply(entry, { provider: next.slice(0, slash), model: next.slice(slash + 1) })
          }
        },
      }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label)))
    }

    function Page({ hooks }) {
      ensureStyle()
      const [entries, setEntries] = useState([])
      const [models, setModels] = useState([])
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState(null)
      const [busy, setBusy] = useState(false)
      const [search, setSearch] = useState('')

      const reload = useCallback(async () => {
        setPhase('loading')
        setError(null)
        try {
          const catalog = await hooks.catalog()
          setEntries(catalog)
          setPhase('ready')
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught))
          setPhase('error')
        }
      }, [hooks])

      useEffect(() => { void reload() }, [reload])
      useEffect(() => {
        let alive = true
        void hooks.modelCatalog().then((groups) => { if (alive) setModels(groups) }).catch(() => {})
        return () => { alive = false }
      }, [hooks])
      useEffect(() => hooks.onChanged(() => { void reload() }), [hooks, reload])

      const apply = useCallback(async (entry, model) => {
        setBusy(true)
        try {
          const target = targetOf(entry)
          const create = { ...(createSpecOf(entry) ?? {}) }
          if (model === undefined) delete create.model
          else create.model = model
          const nextTarget = { kind: target.kind, create }
          await hooks.edit({ id: entry.id, target: nextTarget, expectedUpdatedAt: entry.updatedAt })
          await reload()
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setBusy(false)
        }
      }, [hooks, reload])

      const groups = useMemo(() => {
        const needle = search.trim().toLowerCase()
        const byCwd = new Map()
        for (const entry of entries) {
          const title = fieldOf(entry, 'title')
          if (needle !== '' && !String(title ?? '').toLowerCase().includes(needle)) continue
          const cwd = cwdOf(entry)
          const key = cwd === '' ? ':' : cwd
          if (!byCwd.has(key)) byCwd.set(key, [])
          byCwd.get(key).push(entry)
        }
        return [...byCwd.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([cwd, rows]) => ({
            cwd,
            rows: rows.sort((a, b) => {
              const left = fieldOf(a, 'scheduledAt') ?? ''
              const right = fieldOf(b, 'scheduledAt') ?? ''
              return String(left).localeCompare(String(right))
            }),
          }))
      }, [entries, search])

      const total = entries.length

      return h('div', { className: 'sw-page' },
        h('div', { className: 'sw-head' },
          h('div', { className: 'sw-title' }, '任务总表'),
          h('div', { className: 'sw-sub' }, `${total} 个任务 · 按工作区分组，模型可逐条改`),
        ),
        h('div', { className: 'sw-toolbar' },
          h('input', {
            className: 'sw-search',
            placeholder: '搜任务名…',
            value: search,
            onChange: (event) => setSearch(event.target.value),
          }),
          h('button', { className: 'sw-btn', onClick: () => { void reload() }, disabled: phase === 'loading' }, phase === 'loading' ? '刷新中…' : '刷新'),
        ),
        error !== null && h('div', { className: 'sw-error' }, error),
        phase === 'ready' && groups.length === 0 && h('div', { className: 'sw-empty' }, '还没有任务。'),
        groups.map((group) => h('div', { className: 'sw-group', key: group.cwd || ':' },
          h('div', { className: 'sw-grouphead' },
            h('span', null, workspaceLabel(group.cwd)),
            h('span', { className: 'sw-grouppath' }, group.cwd === '' ? '（跟随宿主默认目录）' : group.cwd),
            h('span', { className: 'sw-grouppath' }, `· ${group.rows.length} 条`),
          ),
          group.rows.map((entry) => {
            const title = String(fieldOf(entry, 'title') ?? '(无标题)')
            const status = typeof entry.status === 'string' ? entry.status : 'active'
            const next = status === 'ended' ? '已结束' : formatLocal(fieldOf(entry, 'scheduledAt'))
            return h('div', { className: 'sw-row', key: String(entry.id) },
              h('div', { className: 'sw-task' },
                h('div', { className: 'sw-name', title }, title),
                h('div', { className: 'sw-meta' }, `下次 ${next}`),
              ),
              h('div', null,
                h('span', { className: 'sw-status', style: { color: STATUS_TONE[status] ?? 'inherit' } }, STATUS_LABEL[status] ?? status),
              ),
              h('div', { className: 'sw-hint' }, modelLabel(modelOf(entry))),
              h(ModelCell, { entry, models, onApply: apply, busy }),
            )
          }),
        )),
      )
    }

    function Icon() {
      return h('span', { 'aria-hidden': true, style: { fontSize: '15px' } }, '🗂')
    }

    // ------------------------------------------------------------------ 注册

    function makeHooks(ctx) {
      return {
        catalog: async () => {
          const response = await ctx.remote.schedule.catalog()
          if (response === undefined || response.ok !== true) {
            throw new Error(response?.error?.message ?? '读取任务失败')
          }
          return response.value
        },
        modelCatalog: async () => {
          const response = await ctx.remote.session.modelCatalog()
          if (response === undefined || response.ok !== true) return []
          return response.value.groups ?? []
        },
        edit: async (request) => {
          const response = await ctx.remote.schedule.edit(request)
          if (response === undefined || response.ok !== true) {
            throw new Error(response?.error?.message ?? '保存失败')
          }
          return response.value
        },
        onChanged: (listener) => {
          const off = ctx.remote.$on('schedule/changed', listener)
          return typeof off === 'function' ? off : () => {}
        },
      }
    }

    function apply(ctx) {
      ensureStyle()
      const hooks = makeHooks(ctx)
      // 注册失败只记一笔，别把整个客户端带下水（这条插件是额外面板，不是命脉）。
      try {
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'schedule-workspace',
          inject: () => ({ hooks }),
        }, Page))
      } catch (error) {
        console.warn('[schedule-workspace] main slot failed:', error)
      }
      try {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'schedule-workspace',
          order: 11,
          label: () => '任务总表',
        }, Icon))
      } catch (error) {
        console.warn('[schedule-workspace] panellist slot failed:', error)
      }
    }

    exports.apply = apply
    exports.inject = ['slots', 'remote', 'remote.schedule', 'remote.session']
    return module.exports
  },
})
