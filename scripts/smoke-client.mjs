#!/usr/bin/env node
/**
 * 冒烟测试：不打开浏览器，把 client.js 当普通模块加载，塞一个假的 ctx，
 * 看它会不会抛错、以及到底往 ctx.slots 注册了什么。
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const file = path.resolve(import.meta.dirname, '../lib/client.js')
const code = fs.readFileSync(file, 'utf8')

const registered = []
const fakeCtx = {
  slots: {
    inject: (name, fn) => { fn() },
    register: (definition, Component) => { registered.push({ definition, Component }); return () => {} },
  },
  remote: {
    schedule: { catalog: async () => ({ ok: true, value: [] }), edit: async () => ({ ok: true, value: {} }) },
    session: { modelCatalog: async () => ({ ok: true, value: { groups: [] } }) },
    $on: () => () => {},
  },
}

const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (initial) => [initial, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
}

let loaded
const sandbox = {
  window: { __ModuleLoader__: { load: (definition) => { loaded = definition } } },
  document: undefined,
  console,
}
sandbox.globalThis = sandbox

vm.createContext(sandbox)
new vm.Script(code, { filename: file }).runInContext(sandbox)

if (loaded === undefined) throw new Error('模块没有调用 __ModuleLoader__.load')
if (loaded.id !== 'dsh-schedule-workspace') throw new Error(`模块 id 不对：${loaded.id}`)

const moduleExports = loaded.factory((name) => {
  if (name === 'react') return React
  throw new Error(`未预期的 require: ${name}`)
})

if (typeof moduleExports.apply !== 'function') throw new Error('没有导出 apply')
moduleExports.apply(fakeCtx)

const names = registered.map((entry) => `${entry.definition.name}:${entry.definition.key ?? entry.definition.id ?? ''}`)
console.log('inject =', moduleExports.inject.join(', '))
console.log('slots  =', names.join(' | '))
if (registered.length !== 2) throw new Error(`应注册 2 个槽位，实际 ${registered.length}`)
for (const entry of registered) {
  if (typeof entry.Component !== 'function') throw new Error(`槽位 ${entry.definition.name} 没给组件`)
}
console.log('smoke ok')
