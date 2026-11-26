#!/usr/bin/env node
/**
 * 打补丁：把「每个任务可单独指定模型」加进 SillyTavern……不，加进 DSH 的 schedule 插件。
 *
 * 基底是 app.asar 里 @deepseek-ai/dsh-schedule@0.2.2-rc.5 的编译产物，
 * 这里做四处文本级替换（每处都断言命中，改错就报错退出，不会悄悄跳过）：
 *
 *  1. createSpecSchema  —— 存盘/校验时允许 create.model
 *  2. createSpec()      —— 归一化时把 model 带过去
 *  3. createAgent()     —— 会话建好后把模型选上（agent.model.select）
 *  4. typert 的 wire schema（host + remote-client）—— 远程 API 允许 model
 *
 * 用法：node scripts/patch-host.mjs   （先由 prepare.mjs 从 asar 抽出基底）
 */
import fs from 'node:fs';
import path from 'node:path';

const lib = path.resolve(import.meta.dirname, '../lib');
const read = (f) => fs.readFileSync(path.join(lib, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(lib, f), s);

function mustReplace(source, from, to, label) {
  if (!source.includes(from)) throw new Error(`patch anchor missing: ${label}`);
  return source.split(from).join(to);
}

/* ------------------------------------------------------------------ index.js */
let src = read('index.js');

src = mustReplace(
  src,
  `const createSpecSchema = z$1.object({
\tcwd: z$1.string().min(1).exactOptional(),
\tagentPreset: z$1.string().min(1).exactOptional()
}).strict();`,
  `const modelSelectionSchema = z$1.object({
\tprovider: z$1.string().min(1),
\tmodel: z$1.string().min(1),
\treasoningEffort: z$1.string().min(1).exactOptional()
}).strict();
const createSpecSchema = z$1.object({
\tcwd: z$1.string().min(1).exactOptional(),
\tagentPreset: z$1.string().min(1).exactOptional(),
\tmodel: modelSelectionSchema.exactOptional()
}).strict();`,
  'createSpecSchema',
);

src = mustReplace(
  src,
  `\treturn {
\t\t...spec?.cwd === void 0 ? {} : { cwd: spec.cwd },
\t\t...spec?.agentPreset === void 0 ? {} : { agentPreset: spec.agentPreset }
\t};`,
  `\treturn {
\t\t...spec?.cwd === void 0 ? {} : { cwd: spec.cwd },
\t\t...spec?.agentPreset === void 0 ? {} : { agentPreset: spec.agentPreset },
\t\t...spec?.model === void 0 ? {} : { model: spec.model }
\t};`,
  'createSpec',
);

src = mustReplace(
  src,
  `\t\tawait controller.create({
\t\t\tsessionId,
\t\t\t...create.cwd === void 0 ? {} : { cwd: create.cwd },
\t\t\t...create.agentPreset === void 0 ? {} : { agentPreset: create.agentPreset }
\t\t});
\t\treturn this.activate(sessionId);`,
  `\t\tawait controller.create({
\t\t\tsessionId,
\t\t\t...create.cwd === void 0 ? {} : { cwd: create.cwd },
\t\t\t...create.agentPreset === void 0 ? {} : { agentPreset: create.agentPreset }
\t\t});
\t\tconst agent = await this.activate(sessionId);
\t\tif (create.model !== void 0) {
\t\t\tconst selection = create.model;
\t\t\ttry {
\t\t\t\tif (agent.model === void 0) throw new Error('Agent exposes no model selector');
\t\t\t\tagent.model.select({
\t\t\t\t\tprovider: selection.provider,
\t\t\t\t\tmodel: selection.model,
\t\t\t\t\t...(selection.reasoningEffort === void 0 ? {} : { reasoningEffort: selection.reasoningEffort })
\t\t\t\t});
\t\t\t\tthis.ctx.logger.info(\`schedule: Session \${sessionId} selected model \${selection.provider}/\${selection.model}\`);
\t\t\t} catch (error) {
\t\t\t\tthis.ctx.logger.warn(\`schedule: Session \${sessionId} did not take model \${selection.provider}/\${selection.model}: \${String(error)}\`);
\t\t\t}
\t\t}
\t\treturn agent;`,
  'createAgent',
);

write('index.js', src);

/* --------------------------------------------------------------- typert wire */
const MODEL_WIRE = `  'model': z.object({
  'provider': z.string().readonly().describe('Provider route of the model the created Session should use.'),
  'model': z.string().readonly().describe('Provider-owned model id for the created Session.'),
  'reasoningEffort': z.string().readonly().optional().describe('Optional explicit reasoning effort for that route.'),
}).readonly().optional().describe('Model the created Session should use; omission follows the Host default route.'),`;

for (const file of ['typert.host.js', 'typert.remote-client.js']) {
  let wire = read(file);
  const anchor = `  'agentPreset': z.string().readonly().optional().describe('Agent preset of the created Session; omission uses the default preset.'),`;
  const count = wire.split(anchor).length - 1;
  if (count === 0) throw new Error(`patch anchor missing in ${file}`);
  wire = wire.split(anchor).join(`${anchor}\n${MODEL_WIRE}`);
  write(file, wire);
  console.log(`${file}: model added to ${count} create-spec wire schemas`);
}

console.log('host patch done');
