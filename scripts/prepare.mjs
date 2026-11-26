#!/usr/bin/env node
/**
 * 从本机装好的 DSH 里抽出 core 的 schedule / tool-schedule 作为打补丁的基底。
 * DSH 升级后重跑一次，再跑 patch-host.mjs。
 *
 *   node scripts/prepare.mjs "C:\path\to\app.asar"
 */
import fs from 'node:fs'
import path from 'node:path'

const asar = process.argv[2]
  ?? path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness', 'resources', 'app.asar')
const lib = path.resolve(import.meta.dirname, '../lib')

function readAsar(asarPath, wanted) {
  const fd = fs.openSync(asarPath, 'r')
  const head = Buffer.alloc(16)
  fs.readSync(fd, head, 0, 16, 0)
  const jsonLen = head.readUInt32LE(12)
  const jsonBuf = Buffer.alloc(jsonLen)
  fs.readSync(fd, jsonBuf, 0, jsonLen, 16)
  const header = JSON.parse(jsonBuf.toString('utf8'))
  const dataStart = 16 + jsonLen
  const fileStart = dataStart + ((4 - (dataStart % 4)) % 4)
  const found = new Map()
  const walk = (node, prefix) => {
    for (const [name, entry] of Object.entries(node.files ?? {})) {
      const current = prefix === '' ? name : `${prefix}/${name}`
      if (entry.files) walk(entry, current)
      else if (wanted.includes(current)) found.set(current, entry)
    }
  }
  walk(header, '')
  const out = new Map()
  for (const [name, entry] of found) {
    const size = Number(entry.size)
    const buf = Buffer.alloc(size)
    fs.readSync(fd, buf, 0, size, fileStart + Number(entry.offset))
    out.set(name, buf)
  }
  fs.closeSync(fd)
  return out
}

const wanted = [
  'dsh/node_modules/@deepseek-ai/dsh-schedule/lib/index.js',
  'dsh/node_modules/@deepseek-ai/dsh-schedule/lib/typert.host.js',
  'dsh/node_modules/@deepseek-ai/dsh-schedule/lib/typert.remote-client.js',
]

const files = readAsar(asar, wanted)
fs.mkdirSync(lib, { recursive: true })
for (const [name, buf] of files) {
  const target = path.join(lib, path.basename(name))
  fs.writeFileSync(target, buf)
  console.log('copied', name, '->', path.relative(process.cwd(), target), buf.length)
}
if (files.size !== wanted.length) {
  console.warn(`注意：只抽到 ${files.size}/${wanted.length} 个文件`)
}
