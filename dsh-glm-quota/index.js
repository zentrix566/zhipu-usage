/**
 * Host half of the GLM usage quota bundle.
 *
 * Discovers every GLM provider account configured in the Harness LLM
 * composition (pi-ai provider routes whose endpoint is bigmodel.cn or z.ai,
 * matched by baseURL), plus one optional manually configured account, and
 * polls the official coding-plan quota endpoint for each account. Each poll
 * also asks the console's subscription list endpoint on a best-effort basis
 * for the plan's term — its next renewal, or the end of the paid term when
 * auto-renew is off. The parsed per-account snapshots are published into the
 * plugin's volatile `snapshot` Config field through the config editor — the
 * documented channel for live plugin data in the web UI. Keys are resolved
 * through the Harness credentials service and never leave the Host.
 */
import z from '@deepseek-ai/schemastery'

export const name = 'glm-quota'

export const inject = ['timer', 'configEditor']

/** Row id this bundle's patch inserts; the config editor addresses the row by it. */
const ROW_ID = 'glm-quota'

/** Upper bound for one quota request, so a hung connection cannot stall polling. */
const REQUEST_TIMEOUT_MS = 15_000

/** Per-entry recognition follows the official field semantics: only the
 * documented `type + unit + number` combinations are published. The credits
 * system reports pools as CREDIT_LIMIT; older accounts may still report
 * TOKENS_LIMIT with the same unit/number pairs. A missing pool is simply
 * absent from the snapshot. */
function recognize(entry) {
  if (entry === null || typeof entry !== 'object') return null
  const { type, unit, number } = entry
  if ((type === 'CREDIT_LIMIT' || type === 'TOKENS_LIMIT') && unit === 3 && number === 5) return 'five-hours'
  if ((type === 'CREDIT_LIMIT' || type === 'TOKENS_LIMIT') && unit === 6 && number === 1) return 'weekly'
  if (type === 'TIME_LIMIT' && unit === 5 && number === 1) return 'tools'
  return null
}

function clampPercent(value) {
  const percent = Number(value)
  if (!Number.isFinite(percent)) return 0
  return Math.min(100, Math.max(0, Math.round(percent * 10) / 10))
}

function finiteOrNull(value) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

/** Epoch milliseconds of a Zhipu plan time — "2026-10-18 10:00:00" in Beijing
 * (UTC+8), or a bare "2026-12-17" date — or null when it cannot be read. */
function parsePlanTime(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/)
  if (match === null) return null
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match
  const ms = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`)
  return Number.isFinite(ms) ? ms : null
}

/** The end of a validity span like "2026-09-17 00:00:00-2026-12-17 23:59:59",
 * which some subscriptions name as a bare date. */
function planValidEnd(valid) {
  if (typeof valid !== 'string') return null
  const dates = valid.match(/\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2})?/g)
  if (dates === null || dates.length === 0) return null
  return parsePlanTime(dates[dates.length - 1])
}

/** The term of the account's valid subscription: its next renewal (a charge
 * when it renews itself), else the end of its validity span. Null when the
 * list holds no valid subscription with a readable time. */
function planTermOf(subscriptions) {
  if (!Array.isArray(subscriptions)) return null
  for (const sub of subscriptions) {
    if (sub === null || typeof sub !== 'object') continue
    if (typeof sub.status !== 'string' || sub.status.toUpperCase() !== 'VALID') continue
    const nextRenew = parsePlanTime(sub.nextRenewTime)
    const termAt = nextRenew ?? planValidEnd(sub.valid)
    if (termAt === null) continue
    return {
      name: typeof sub.productName === 'string' && sub.productName !== '' ? sub.productName : null,
      autoRenew: sub.autoRenew === true || sub.autoRenew === 1,
      termAt,
    }
  }
  return null
}

/** The quota endpoint origin for one provider endpoint, or null when it is not a GLM host. */
function quotaHostOf(baseURL) {
  if (typeof baseURL !== 'string' || baseURL === '') return null
  let url
  try {
    url = new URL(baseURL)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (host === 'bigmodel.cn' || host.endsWith('.bigmodel.cn') || host === 'z.ai' || host.endsWith('.z.ai')) {
    return url.origin
  }
  return null
}

/** The volatile field the browser half reads. Written only by this plugin. */
const Snapshot = z.object({
  status: z.string().default('idle'),
  message: z.any().default(null),
  fetchedAt: z.number().default(0),
  accounts: z.array(z.any()).default([]),
  stale: z.boolean().default(false),
}).role('hidden').volatile()

export const Config = z.object({
  discoverFromHarness: z.boolean().default(true)
    .description('Poll every GLM provider account found in the Harness LLM provider configuration (pi-ai routes whose endpoint is bigmodel.cn or z.ai). Each account shows as its own group in the panel.'),
  apiKey: z.string().default('').role('secret')
    .description('One extra account configured here, in the id.secret form from the BigModel (bigmodel.cn) or Z.AI (z.ai) console. Stored as a secret; never sent to the browser. Leave empty to poll only the accounts discovered from the Harness configuration.'),
  apiKeyEnv: z.string().default('')
    .description('Environment variable for the extra account when apiKey above is empty, for example BIGMODEL_API_KEY.'),
  region: z.union([z.const('cn'), z.const('global')]).default('cn')
    .description('Which quota host the extra account uses: cn queries bigmodel.cn, global queries api.z.ai.'),
  baseUrl: z.string().default('')
    .description('Optional quota endpoint override for the extra account, for example https://open.bigmodel.cn. When set it replaces the region host.'),
  intervalMinutes: z.number().min(1).max(120).step(1).default(3)
    .description('Minutes between quota polls. Each poll performs one authenticated GET request per account.'),
  snapshot: Snapshot,
})

/**
 * Poll the quota endpoints on a timer and persist the per-account snapshots.
 * @param ctx - the Host plugin context.
 * @param config - the row's parsed Config.
 */
export function apply(ctx, config) {
  const controller = new AbortController()
  let disposed = false
  let inFlight = false
  let lastWritten = ''
  let warnedPersist = false
  let retryDisposer
  /** Last-good pools and plan term per account id: shown (marked stale) while
   * one poll fails, and the term carried while its own read fails. */
  const lastGood = new Map()

  const log = (message) => {
    const logger = ctx.logger
    if (logger?.warn !== undefined) logger.warn(`[${name}] ${message}`)
    else console.warn(`[${name}] ${message}`)
  }

  /** Run synchronous setup outside the hot-reload transaction: apply() always
   * executes inside one, and timers created there inherit its async context,
   * which makes the config editor refuse the later writes as nested
   * transactions. Uses the HMR service's own exit hatch when available. */
  const outsideReload = (operation) => {
    const store = ctx.get?.('hmr')?.executing
    return typeof store?.exit === 'function' ? store.exit(operation) : operation()
  }

  /** Retry after an edit was refused because the reload transaction was still open. */
  function scheduleRetry(delayMs = 3_000) {
    if (disposed) return
    retryDisposer?.()
    retryDisposer = ctx.timeout(() => { void tick() }, delayMs)
  }

  /** Resolve one credential reference through the Harness credentials service,
   * falling back to the process environment when none is mounted. */
  async function resolveCredentialValue(envName) {
    if (typeof envName !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(envName)) return undefined
    const credentials = ctx.get?.('credentials')
    if (credentials?.resolve !== undefined) {
      try {
        return (await credentials.resolve(envName))?.value
      } catch (error) {
        log(`resolving credential ${envName} failed: ${error?.message ?? error}`)
        return undefined
      }
    }
    const ambient = process.env[envName]
    return ambient === undefined || ambient.length === 0 ? undefined : ambient
  }

  /** Every GLM account the Harness LLM configuration already defines: pi-ai
   * provider dicts and flat provider rows whose endpoint is a GLM host. */
  function discoverAccounts() {
    const editor = ctx.configEditor
    if (editor?.configuration === undefined) return []
    const accounts = []
    const seen = new Set()
    const consider = (id, provider, routeLabel) => {
      if (provider === null || typeof provider !== 'object' || seen.has(id)) return
      const host = quotaHostOf(provider.baseURL)
      if (host === null) return
      seen.add(id)
      accounts.push({
        id,
        name: typeof provider.displayName === 'string' && provider.displayName !== '' ? provider.displayName : routeLabel,
        host,
        apiKeyEnv: typeof provider.apiKeyEnv === 'string' ? provider.apiKeyEnv : '',
      })
    }
    try {
      for (const row of editor.configuration()) {
        const hasOverride = row.override !== undefined && Object.keys(row.override).length > 0
        const merged = hasOverride ? { ...row.inherited, ...row.override } : row.inherited
        if (merged === null || typeof merged !== 'object') continue
        const providers = merged.providers
        if (providers !== null && typeof providers === 'object' && !Array.isArray(providers)) {
          for (const [route, provider] of Object.entries(providers)) {
            consider(`pi:${route}`, provider, route)
          }
        }
        // A flat provider row: `provider` names the route, profile fields sit beside it.
        if (typeof merged.provider === 'string' && merged.provider !== '') {
          consider(`row:${row.entry?.options?.id ?? row.entry?.id ?? merged.provider}`, merged, merged.provider)
        }
      }
    } catch (error) {
      log(`reading the Harness provider configuration failed: ${error?.message ?? error}`)
    }
    return accounts
  }

  /** The manually configured account, when a key is available for it. */
  async function manualAccount() {
    const configured = typeof config.apiKey === 'string' ? config.apiKey.trim() : ''
    const envName = typeof config.apiKeyEnv === 'string' && config.apiKeyEnv.trim() !== '' ? config.apiKeyEnv.trim() : ''
    let apiKey = configured
    if (apiKey === '' && envName !== '') apiKey = (await resolveCredentialValue(envName)) ?? ''
    if (apiKey === '') return null
    const custom = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : ''
    const host = custom !== '' ? custom.replace(/\/+$/, '') : (config.region === 'global' ? 'https://api.z.ai' : 'https://bigmodel.cn')
    return { id: 'manual', name: '', host, apiKey, apiKeyEnv: envName }
  }

  async function resolveAccountKey(account) {
    if (typeof account.apiKey === 'string' && account.apiKey !== '') return account.apiKey
    return (await resolveCredentialValue(account.apiKeyEnv)) ?? ''
  }

  /** One quota poll: the official coding-plan endpoint, its pools and level. */
  async function pollQuota(account, apiKey, base) {
    let response
    try {
      response = await fetch(`${account.host}/api/monitor/usage/quota/limit`, {
        headers: { authorization: apiKey },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      })
    } catch (error) {
      if (controller.signal.aborted || disposed) throw error
      return failureResult(base, error?.message ?? String(error))
    }
    if (!response.ok) return failureResult(base, `HTTP ${response.status}`)
    let payload
    try {
      payload = await response.json()
    } catch {
      return failureResult(base, 'invalid response body')
    }
    const data = payload?.data
    if (payload?.success !== true || data === null || typeof data !== 'object' || !Array.isArray(data.limits)) {
      const message = typeof payload?.msg === 'string' && payload.msg !== '' ? payload.msg : 'unexpected response'
      const noPlan = /coding plan/i.test(message) || message.includes('套餐')
      return {
        ...base,
        status: noPlan ? 'no-plan' : 'error',
        message,
        level: null,
        limits: [],
      }
    }
    const limits = []
    for (const entry of data.limits) {
      const id = recognize(entry)
      if (id === null) continue
      const limit = { id, usedPercent: clampPercent(entry.percentage) }
      const total = finiteOrNull(entry.usage)
      if (total !== null) limit.total = total
      const used = finiteOrNull(entry.currentValue)
      if (used !== null) limit.usedValue = used
      const remaining = finiteOrNull(entry.remaining)
      if (remaining !== null) limit.remaining = remaining
      const reset = finiteOrNull(entry.nextResetTime)
      if (reset !== null) limit.nextResetTime = reset
      limits.push(limit)
    }
    const level = typeof data.level === 'string' && data.level !== '' ? data.level : null
    return { ...base, status: 'ok', message: null, level, limits }
  }

  /** The plan's term from the console's subscription list, asked with the same
   * raw key header. Best-effort: any failure yields null, the panel simply
   * hides the term badge, and the pools are unaffected. */
  async function fetchPlan(account, apiKey) {
    let response
    try {
      response = await fetch(`${account.host}/api/biz/subscription/list`, {
        headers: { authorization: apiKey },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      })
      if (!response.ok) return null
      return planTermOf((await response.json())?.data)
    } catch {
      return null
    }
  }

  async function pollAccount(account) {
    const base = { id: account.id, name: account.name, fetchedAt: Date.now(), stale: false }
    const apiKey = await resolveAccountKey(account)
    if (apiKey === '') {
      return { ...base, status: 'unconfigured', message: account.apiKeyEnv !== '' ? account.apiKeyEnv : null, level: null, limits: [], plan: null }
    }
    const [quota, plan] = await Promise.all([pollQuota(account, apiKey, base), fetchPlan(account, apiKey)])
    const cached = lastGood.get(account.id)
    const term = plan ?? cached?.plan ?? null
    if (quota.status === 'ok') lastGood.set(account.id, { limits: quota.limits, level: quota.level, plan: term })
    return { ...quota, plan: term }
  }

  /** A poll failure that keeps the account's last-good pools visible, marked stale. */
  function failureResult(base, message) {
    const carried = lastGood.get(base.id)
    const carry = carried !== undefined && carried.limits.length > 0
    return {
      ...base,
      status: 'error',
      message,
      level: carry ? carried.level : null,
      limits: carry ? carried.limits : [],
      stale: carry,
    }
  }

  async function publish(snapshot) {
    const json = JSON.stringify(snapshot)
    if (json === lastWritten) return
    const editor = ctx.configEditor
    const entry = editor?.entries?.().find(row => row.options.id === ROW_ID) ?? ctx.fiber?.entry
    if (editor === undefined || entry === undefined) {
      if (!warnedPersist) {
        warnedPersist = true
        log('cannot persist the usage snapshot: the config editor or this row is unavailable; the panel stays empty')
      }
      return
    }
    try {
      await editor.edit(entry, current => ({ ...current, snapshot }))
      lastWritten = json
    } catch (error) {
      if (/HMR/i.test(String(error?.message))) {
        scheduleRetry()
        return
      }
      if (!warnedPersist) {
        warnedPersist = true
        log(`persisting the usage snapshot failed: ${error?.message ?? error}`)
      }
    }
  }

  async function tick() {
    if (inFlight || disposed) return
    inFlight = true
    try {
      const accounts = config.discoverFromHarness === false ? [] : discoverAccounts()
      const manual = await manualAccount()
      if (manual !== null) accounts.push(manual)
      const results = await Promise.all(accounts.map(account => pollAccount(account)))
      await publish({
        status: accounts.length === 0 ? 'unconfigured' : 'ok',
        message: null,
        fetchedAt: Date.now(),
        accounts: results,
        stale: false,
      })
    } catch (error) {
      if (!disposed) log(`quota poll failed: ${error?.message ?? error}`)
    } finally {
      inFlight = false
    }
  }

  let stopTimer
  let firstDisposer

  ctx.effect(() => {
    outsideReload(() => {
      const minutes = Math.max(1, Number(config.intervalMinutes) || 3)
      stopTimer = ctx.interval(() => { void tick() }, minutes * 60_000)
      firstDisposer = ctx.timeout(() => { void tick() }, 2_500)
    })
    return () => {
      stopTimer?.()
      firstDisposer?.()
      retryDisposer?.()
    }
  }, 'glm-quota: poll timer')

  return () => {
    disposed = true
    controller.abort()
  }
}
