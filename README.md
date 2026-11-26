# dsh-schedule-workspace

给 DeepSeek Harness 的「定时任务（Schedule）」加两件事：

1. **每条任务可以有自己的模型** —— 存进任务的 `target.create.model`，到点建会话时自动 `agent.model.select(...)`；
2. **所有工作区的任务合成一张表** —— 新增「任务总表」面板，按工作区分组，每条任务右边直接选模型。

工作区本身 core 已经支持（`target.create.cwd`，官方编辑器的「链接的工作区」就是它），这里只是把它跟模型放到同一张表里看清。

## 它是怎么做到的

DSH 的 profile 支持「补丁层」：`cordis.patch.yml` 里用**同 id** `insert` 一行，就会整行顶掉前面 bundle 里的那一行。所以：

| 文件 | 作用 |
| --- | --- |
| `cordis.patch.yml` | `- id: schedule` → `dsh-schedule-workspace`，顶掉 core 的 `@deepseek-ai/dsh-schedule` |
| `lib/index.js` | core 服务端 bundle 的副本，只有三处改动（见下） |
| `lib/typert.*.js` | 远程接口的 zod 线格式，加上 `create.model` 字段 |
| `lib/client.js` | 自己写的「任务总表」面板（不碰官方 UI） |

三处服务端改动：

- `createSpecSchema`：允许 `model: {provider, model, reasoningEffort?}`
- `createSpec()`：归一化时把 `model` 带过去（存盘）
- `createAgent()`：会话建好后 `agent.model.select(...)`，失败只记 warn，不挡投递

## 安装

```powershell
$env:DSH_PLUGIN = "C:\Users\DS\Documents\deepseek-harness\default-workspace\dsh-schedule-workspace"
# 在 DSH 里让 plugin_manager 装它：
#   install_bundle target=link:$env:DSH_PLUGIN
```

装好后 profile 的 `package.json` 会多一条 `link:` 依赖，`dsh.profile.bundles` 里会多一个包名。重启 DSH 生效（host 半边是服务，热更不彻底）。

## 用法

- 右侧栏面板列表里点「🗂 任务总表」；
- 表里按工作区分组，每条任务一行：名字、下次时间、状态、当前模型、模型下拉；
- 下拉里是宿主报上来的全部 `provider/model`，选「默认模型」＝清掉这条任务的模型，跟随宿主默认；
- 改完立刻写回任务（`schedule.edit`），不需要重启。

只有 `新建会话` / `新建并复用会话` 这两类任务能选模型；投递到「某个已有会话」的任务跟着那个会话走，面板显示「跟随原会话」。

## 兼容与风险

- 打的是 **DSH 0.2.2-rc.5** 的 core bundle，文本级替换，锚点变了会直接报错退出，不会静默改坏。
- DSH 升级后：`node scripts/prepare.mjs` 重新抽基底 → `node scripts/patch-host.mjs` 重打补丁 → 重启。
- 官方 `schedule_*` 工具的参数 schema 没改（模型在面板里设）；如果你想让智能体自己带模型建任务，照 `scripts/patch-host.mjs` 的做法再 fork 一个 `@deepseek-ai/dsh-tool-schedule` 就行。
- `lib/*.js` 里的 core 代码来自 `@deepseek-ai/dsh-schedule`（MIT），版权归 DeepSeek；本仓库只做补丁分发。

## License

MIT（补丁与自写部分）
