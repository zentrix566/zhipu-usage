# dsh-glm-quota

A [DeepSeek Harness](https://github.com/deepseek-ai) plugin bundle that shows
your **GLM Coding Plan** usage in the Harness Web UI: a central panel entry
below **Automation tasks** with one group **per GLM account**: the **5-hour**
and **weekly** credit pools, their remaining percentage, reset times, and the
monthly tool quota when the account has one, plus the plan's renewal or
expiry date — with the days left — beside the plan badge.

中文说明见下文。

## How it works

- **Zero-config discovery** — every GLM provider you configured in
  **Settings → Providers** (any pi-ai route whose endpoint is on
  `bigmodel.cn` or `z.ai`) is found automatically; each becomes one group in
  the panel. Keys are resolved per poll through the Harness credentials store
  (`apiKeyEnv` environment variables and other credential sources).
- The Host half polls the official quota endpoint
  `GET <host>/api/monitor/usage/quota/limit` with your API key (raw
  `authorization` header, no `Bearer` prefix). Supported hosts:
  `https://bigmodel.cn`, `https://open.bigmodel.cn` (via the *Base URL*
  override), and `https://api.z.ai`.
- Each poll also asks the console's subscription endpoint
  `GET <host>/api/biz/subscription/list` (same raw-key header) on a
  best-effort basis and shows the plan's term beside the plan badge: the
  next renewal when auto-renew is on, the end of the paid term when it is
  off, with the days left — amber within a week, red within three days,
  "expired" once it has passed. A failed read only hides the badge; the
  pools stay untouched.
- The parsed snapshot is published into the plugin's volatile Config field,
  which is how the panel receives live data. Only recognized pools are shown
  (`TOKENS_LIMIT` 5 h / weekly, `TIME_LIMIT` monthly tools); a missing pool is
  hidden, exactly like the official usage page.
- The API key is stored as a **secret** in the profile configuration and is
  never sent to the browser. Each poll is one authenticated GET request; the
  interval (default 3 minutes) is configurable.

## Install

**From a local directory** — in Harness, open **Plugins → Add plugin** and
pick this directory (or run `dsh plugin --profile <name> add ./dsh-glm-quota`).

**From npm** (after publishing): `dsh plugin --profile <name> add dsh-glm-quota`.

**From Git**: works once this package lives at a repository root
(`dsh plugin --profile <name> add github:zentrix566/zhipu-usage`). A package
inside a subdirectory is not a Git-installable bundle, so this repository
keeps the package in `dsh-glm-quota/` and distributes through npm; the
package is plain JavaScript with no build step, so npm installation needs no
build-script allowance.

## Configure

1. Open **Plugins → GLM usage quota → Configure**.
2. Paste your API key in the `id.secret` form from the
   [BigModel](https://bigmodel.cn) or [Z.AI](https://z.ai) console.
3. Choose the region (`cn` for bigmodel.cn, `global` for api.z.ai) and the
   poll interval. Discovered accounts need no configuration here.

The panel appears in the sidebar below **Automation tasks** as **GLM usage**.

## Compatibility

`engines.dsh: ^0.3.0-rc.2`. The panel uses only theme tokens, so it follows
the light/dark theme automatically.

## License

[MIT](./LICENSE)

---

## 中文说明

`dsh-glm-quota` 是一个 DeepSeek Harness 插件包：在 Web 界面「自动化任务」
下方新增一个中央面板 **GLM 用量**，展示 GLM Coding Plan 的 **5 小时额度**、
**周额度** 剩余比例与刷新时间，账号含月度工具额度时一并展示，套餐徽章旁
附当前套餐的续费/到期时间与剩余天数。

### 安装

本地目录安装：打开「插件 → 添加插件」选择本目录；或执行
`dsh plugin --profile <名称> add ./dsh-glm-quota`。也支持 npm / Git 安装
（纯 JavaScript，无构建步骤，无需放行构建脚本）。

### 配置

**零配置**：只要你在「设置 → 供应商」里配置过指向 `bigmodel.cn` 或 `z.ai`
的 GLM 供应商（例如 `apiKeyEnv: BIGMODEL_API_KEY` 的路由），插件会自动发现
每一个账号，按供应商显示名分组展示，并按周期逐号查询。Key 通过 Harness
凭据服务按次解析。

手动追加账号（可选）：打开「插件 → GLM 用量配额 → 配置」，填入
BigModel（bigmodel.cn）或 Z.AI（z.ai）控制台的 API Key（格式 `id.secret`），
选择区域（`cn` / `global`）和查询周期（默认 3 分钟）。手动 Key 以密文存储，
仅保存在 Host 侧，不会发送到浏览器。


### 数据来源

Host 按周期请求官方接口 `GET <host>/api/monitor/usage/quota/limit`
（`authorization` 头直接传完整 Key，不加 `Bearer`），只展示接口返回且可识别
的额度项（5 小时池、周池、月度工具池），缺失项自动隐藏，口径与官方用量页
一致。每次轮询还会顺带请求控制台的订阅接口
`GET <host>/api/biz/subscription/list`（同样的裸 Key 头），尽力解析当前有效
套餐的续费/到期时间并显示在套餐徽章旁：开了自动续费显示下次续费日期，未开
通则显示付费周期结束日期，并附剩余天数（一周内变黄、三天内变红，已过则显
示已到期）；该请求失败仅隐藏徽章，不影响额度展示。
