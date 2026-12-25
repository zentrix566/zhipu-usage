/**
 * Browser half of the GLM usage quota bundle.
 *
 * Registers a central panel (the `main` slot key `glm-quota`) with its
 * sidebar entry (the `sidebar.panellist` list, directly below Automation
 * tasks) and renders the per-account quota snapshots the Host publishes
 * through the volatile `snapshot` Config field: one group per GLM account,
 * its pools laid out in a width-adaptive grid.
 */
window.__ModuleLoader__.load({
  id: 'dsh-glm-quota',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useSyncExternalStore } = React

    const PANEL_ID = 'glm-quota'
    const NS = 'glmQuota'

    const zh = {
      panel: 'GLM 用量',
      title: 'GLM 用量配额',
      manualAccount: '手动配置的账号',
      plan: '套餐 {level}',
      'plan.term': '{date} 到期 · 剩余 {days} 天',
      'plan.term.renews': '自动续费 · 下次 {date} · 剩余 {days} 天',
      'plan.expired': '套餐已到期',
      'limit.five-hours': '5 小时额度',
      'limit.weekly': '周额度',
      'limit.tools': '工具调用额度（月）',
      'card.left': '剩余',
      'card.used': '已用 {percent}%',
      'card.credits': '已用 {used} / {total} 积分',
      'card.resets': '重置时间 {time}',
      'card.toolsRemaining': '剩余 {count}',
      'state.loading': '正在获取用量数据…',
      'state.unconfigured': '尚未发现可查询的 GLM 账号',
      'state.unconfiguredHint': '插件会自动读取「设置 → 供应商」里指向 bigmodel.cn / z.ai 的 GLM 账号并逐号显示。也可以打开「插件 → GLM 用量配额 → 配置」手动填一个 API Key（格式为 id.secret），或检查对应账号的环境变量（如 BIGMODEL_API_KEY）是否已设置。',
      'state.noPlan': '暂无有效的 Coding Plan',
      'state.empty': '接口未返回可展示的额度项',
      'state.stale': '数据可能已过期，正在重试',
      'state.error': '查询失败：{message}',
      'account.noKey': '未找到 API Key（凭据 {detail}）',
      updated: '更新于 {time}',
    }

    const en = {
      panel: 'GLM usage',
      title: 'GLM usage quota',
      manualAccount: 'Manually configured account',
      plan: 'Plan {level}',
      'plan.term': 'Expires {date} · {days}d left',
      'plan.term.renews': 'Auto-renews {date} · {days}d left',
      'plan.expired': 'Plan expired',
      'limit.five-hours': '5-hour quota',
      'limit.weekly': 'Weekly quota',
      'limit.tools': 'Tool quota (monthly)',
      'card.left': 'left',
      'card.used': '{percent}% used',
      'card.credits': '{used} / {total} credits used',
      'card.resets': 'Resets {time}',
      'card.toolsRemaining': '{count} left',
      'state.loading': 'Fetching usage…',
      'state.unconfigured': 'No queryable GLM account found',
      'state.unconfiguredHint': 'The panel reads the GLM accounts from Settings > Providers (any pi-ai route pointing at bigmodel.cn or z.ai) and shows one group per account. You can also open Plugins > "GLM usage quota" > Configure and enter one API key (id.secret) manually, or check that the account\'s environment variable (such as BIGMODEL_API_KEY) is set.',
      'state.noPlan': 'No active Coding Plan',
      'state.empty': 'The endpoint returned no displayable pools',
      'state.stale': 'Data may be stale; retrying',
      'state.error': 'Query failed: {message}',
      'account.noKey': 'No API key found (credential {detail})',
      updated: 'Updated {time}',
    }

    const CSS_TEXT = [
      // The center column of the Harness frame clips overflow, so the page owns
      // its height and scrolls inside (the panel gives us no scrollbar): the
      // root fills the panel, an inner wrapper scrolls, and the content keeps
      // the centered 1400px measure. Without this, everything below the fold
      // is unreachable on shorter viewports (laptop screens).
      '.glmq-page { display: flex; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; color: var(--dsw-alias-label-primary); }',
      '.glmq-scroll { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; }',
      '.glmq-content { box-sizing: border-box; width: 100%; max-width: 1400px; margin: 0 auto; padding: 24px clamp(16px, 4vw, 32px) 48px; }',
      '.glmq-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-bottom: 6px; }',
      '.glmq-title { margin: 0; min-width: 0; font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }',
      '.glmq-updated { margin-left: auto; flex: none; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }',
      '.glmq-message { font-size: 12px; color: var(--dsw-alias-label-secondary); margin: 8px 0; }',
      '.glmq-message[data-kind="error"] { color: var(--dsw-alias-state-error-primary); }',
      '.glmq-account { margin-top: 26px; }',
      '.glmq-account:first-of-type { margin-top: 10px; }',
      '.glmq-account-head { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }',
      '.glmq-account-name { font-size: 14px; font-weight: 600; }',
      '.glmq-plan { font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase;',
      '  padding: 2px 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }',
      '.glmq-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }',
      '.glmq-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px;',
      '  background: var(--dsw-alias-bg-layer-1); padding: 18px; transition: border-color 0.15s ease; }',
      '.glmq-card:hover { border-color: var(--dsw-alias-border-l2); }',
      '.glmq-card-top { display: flex; align-items: center; gap: 9px; }',
      '.glmq-icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;',
      '  border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); flex: none; }',
      '.glmq-label { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-secondary); }',
      '.glmq-remaining-row { display: flex; align-items: baseline; gap: 7px; margin-top: 14px; }',
      '.glmq-remaining { font-size: 30px; line-height: 1; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }',
      '.glmq-remaining-suffix { font-size: 12px; color: var(--dsw-alias-label-secondary); }',
      '.glmq-bar { height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; margin: 14px 0 12px; }',
      '.glmq-fill { height: 100%; border-radius: 999px; background: var(--glmq-tone, var(--dsw-alias-brand-primary)); transition: width 0.4s ease; }',
      '.glmq-meta { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--dsw-alias-label-secondary); }',
      '.glmq-meta-item { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }',
      '.glmq-meta-icon { flex: none; color: var(--dsw-alias-label-secondary); }',
      '.glmq-hint { font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); margin: 8px 0 0; }',
      '.glmq-loading { padding: 24px 0; font-size: 13px; color: var(--dsw-alias-label-secondary); }',
    ].join('\n')

    /** Small stroke glyphs per pool, drawn with currentColor so both themes work. */
    const POOL_ICONS = {
      'five-hours': [
        h('circle', { cx: 12, cy: 12, r: 10 }),
        h('path', { d: 'M12 6v6l4 2', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ],
      weekly: [
        h('rect', { x: 3, y: 4, width: 18, height: 17, rx: 2 }),
        h('path', { d: 'M3 10h18M8 2v4M16 2v4', strokeLinecap: 'round' }),
      ],
      tools: [
        h('path', {
          d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
          strokeLinejoin: 'round',
        }),
      ],
    }

    function Icon(props) {
      return h('svg', {
        width: props.size, height: props.size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': true,
      }, ...(POOL_ICONS[props.name] ?? []))
    }

    const noopSubscribe = () => () => {}
    const getUndefined = () => undefined

    function useSnapshot(ref) {
      return useSyncExternalStore(
        ref?.subscribe ?? noopSubscribe,
        ref?.getSnapshot ?? (ref !== undefined && typeof ref.get === 'function' ? () => ref.get() : getUndefined),
      )
    }

    function formatClock(ms) {
      if (!Number.isFinite(ms)) return null
      try {
        return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(ms))
      } catch { return null }
    }

    function formatReset(ms) {
      if (!Number.isFinite(ms)) return null
      try {
        return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms))
      } catch { return null }
    }

    function formatDate(ms) {
      if (!Number.isFinite(ms)) return null
      try {
        return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms))
      } catch { return null }
    }

    /** Whole days until the plan's term, counted up (rounded toward tomorrow);
     * zero or negative once the term has passed. */
    function daysLeft(ms) {
      if (!Number.isFinite(ms)) return null
      return Math.ceil((ms - Date.now()) / 86_400_000)
    }

    /** A warmer tone as the plan's term draws near, like the pools' own. */
    function termTone(days) {
      if (days === null) return null
      if (days <= 3) return 'var(--dsw-alias-state-error-primary)'
      if (days <= 7) return 'var(--dsw-alias-state-warn-primary)'
      return null
    }

    function toneOf(remainingPercent) {
      if (remainingPercent <= 10) return 'var(--dsw-alias-state-error-primary)'
      if (remainingPercent <= 25) return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-brand-primary)'
    }

    function LimitCard(props) {
      const { t, limit } = props
      const used = Math.min(100, Math.max(0, Number(limit.usedPercent) || 0))
      const remaining = Math.round((100 - used) * 10) / 10
      const label = t(`limit.${limit.id}`)
      const reset = formatReset(limit.nextResetTime)
      const metaLeft = Number.isFinite(limit.total) && Number.isFinite(limit.usedValue)
        ? t('card.credits', { used: limit.usedValue, total: limit.total })
        : t('card.used', { percent: used })
      return h('section', { className: 'glmq-card' },
        h('div', { className: 'glmq-card-top' },
          h('span', { className: 'glmq-icon' }, h(Icon, { name: limit.id, size: 14 })),
          h('span', { className: 'glmq-label' }, label),
        ),
        h('div', { className: 'glmq-remaining-row' },
          h('span', { className: 'glmq-remaining', style: { color: toneOf(remaining) } }, `${remaining}%`),
          h('span', { className: 'glmq-remaining-suffix' }, t('card.left')),
        ),
        h('div', {
          className: 'glmq-bar', role: 'progressbar',
          'aria-label': label,
          'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(used),
        },
          h('div', { className: 'glmq-fill', style: { width: `${used}%`, '--glmq-tone': toneOf(remaining) } }),
        ),
        h('div', { className: 'glmq-meta' },
          h('span', { className: 'glmq-meta-item' }, metaLeft),
          reset !== null
            ? h('span', { className: 'glmq-meta-item' },
                h('span', { className: 'glmq-meta-icon' }, h(Icon, { name: 'five-hours', size: 13 })),
                t('card.resets', { time: reset }))
            : null,
        ),
      )
    }

    function AccountBody(props) {
      const { t, account } = props
      const limits = Array.isArray(account.limits) ? account.limits : []
      if (account.status === 'unconfigured') {
        return h('section', { className: 'glmq-card' },
          h('div', { className: 'glmq-card-top' }, h('span', { className: 'glmq-label' }, t('account.noKey', { detail: account.message ?? 'API Key' }))),
        )
      }
      if (account.status === 'no-plan') {
        return h('section', { className: 'glmq-card' },
          h('div', { className: 'glmq-card-top' }, h('span', { className: 'glmq-label' }, t('state.noPlan'))),
          account.message ? h('p', { className: 'glmq-hint' }, account.message) : null,
        )
      }
      if (account.status === 'error') {
        const stale = account.stale === true && limits.length > 0
        return h('div', null,
          h('p', { className: 'glmq-message', 'data-kind': 'error', role: 'alert' },
            t('state.error', { message: account.message ?? 'unknown error' })),
          stale ? h('p', { className: 'glmq-message' }, t('state.stale')) : null,
          stale
            ? h('div', { className: 'glmq-grid' }, limits.map(limit => h(LimitCard, { key: limit.id, t, limit })))
            : null,
        )
      }
      if (limits.length === 0) {
        return h('p', { className: 'glmq-message' }, t('state.empty'))
      }
      return h('div', { className: 'glmq-grid' }, limits.map(limit => h(LimitCard, { key: limit.id, t, limit })))
    }

    function AccountSection(props) {
      const { t, account } = props
      const name = account.id === 'manual' || account.name === ''
        ? t('manualAccount')
        : account.name
      const plan = account.status === 'ok' && account.plan && Number.isFinite(account.plan.termAt)
        ? account.plan
        : null
      let termBadge = null
      if (plan !== null) {
        const days = daysLeft(plan.termAt)
        const tone = termTone(days)
        const date = formatDate(plan.termAt)
        const text = days !== null && days <= 0
          ? t('plan.expired')
          : plan.autoRenew === true
            ? t('plan.term.renews', { date, days })
            : t('plan.term', { date, days })
        termBadge = h('span', { className: 'glmq-plan', style: tone !== null ? { color: tone } : undefined }, text)
      }
      return h('section', { className: 'glmq-account' },
        h('div', { className: 'glmq-account-head' },
          h('span', { className: 'glmq-account-name' }, name),
          account.status === 'ok' && account.level
            ? h('span', { className: 'glmq-plan' }, t('plan', { level: account.level }))
            : null,
          termBadge,
        ),
        h(AccountBody, { t, account }),
      )
    }

    function QuotaPage(props) {
      const { t, snapshotRef } = props
      const snapshot = useSnapshot(snapshotRef)
      const status = snapshot?.status ?? 'idle'
      const accounts = Array.isArray(snapshot?.accounts) ? snapshot.accounts : []
      const updated = status !== 'idle' && Number(snapshot?.fetchedAt) > 0
        ? formatClock(snapshot.fetchedAt)
        : null
      const header = h('header', { className: 'glmq-head' },
        h('h1', { className: 'glmq-title' }, t('title')),
        updated !== null ? h('span', { className: 'glmq-updated' }, t('updated', { time: updated })) : null,
      )
      const children = [header]
      if (status === 'idle' || snapshot === undefined) {
        children.push(h('p', { className: 'glmq-loading' }, t('state.loading')))
      } else if (status === 'unconfigured' || accounts.length === 0) {
        children.push(
          h('section', { className: 'glmq-card' },
            h('div', { className: 'glmq-card-top' }, h('span', { className: 'glmq-label' }, t('state.unconfigured'))),
            h('p', { className: 'glmq-hint' }, t('state.unconfiguredHint')),
          ),
        )
      } else {
        for (const account of accounts) {
          children.push(h(AccountSection, { key: account.id, t, account }))
        }
      }
      return h('div', { className: 'glmq-page' },
        h('div', { className: 'glmq-scroll' },
          h('div', { className: 'glmq-content' }, children)))
    }

    function PanelIcon(props) {
      const size = Number(props?.size) > 0 ? Number(props.size) : 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      },
      h('path', {
        d: 'M4.5 14.5a7.5 7.5 0 1 1 15 0',
        stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round',
      }),
      h('path', {
        d: 'M12 14.5 16 9.5',
        stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round',
      }),
      h('circle', { cx: 12, cy: 14.5, r: 1.7, fill: 'currentColor' }),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx, config) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'glm-quota: dictionaries')
        const t = ctx.locale.bind(NS)
        const snapshotRef = config?.snapshot

        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = CSS_TEXT
          document.head.append(style)
          return () => { style.remove() }
        }, 'glm-quota: stylesheet')

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ t, snapshotRef }),
        }, QuotaPage))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 11,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})
