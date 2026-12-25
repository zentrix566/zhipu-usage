// Plain-node test for the plan-term parsing helpers in index.js and the
// countdown helpers in client.js
// (`node plan-term.test.mjs`, no test framework). Extracts the exact function
// source from the files and evals it, so what is tested is the shipped code,
// not a copy.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
const start = src.indexOf('/** Epoch milliseconds of a Zhipu plan time')
const end = src.indexOf('/** The quota endpoint origin')
assert.ok(start > 0 && end > start, 'helper block found in index.js')
const helpers = src.slice(start, end)
const { parsePlanTime, planValidEnd, planTermOf } = new Function(
  `${helpers}; return { parsePlanTime, planValidEnd, planTermOf }`,
)()

const H8 = 8 * 3600_000
const day = (y, m, d, h = 0, mi = 0, s = 0) => Date.UTC(y, m - 1, d, h - 8, mi, s)

// parsePlanTime: Beijing wall-clock and bare dates, garbage rejected.
assert.equal(parsePlanTime('2026-10-18 10:00:00'), day(2026, 10, 18, 10, 0, 0))
assert.equal(parsePlanTime('2026-10-18T10:00'), day(2026, 10, 18, 10))
assert.equal(parsePlanTime('2026-12-17'), day(2026, 12, 17))
assert.equal(parsePlanTime(' 2026-12-17 '), day(2026, 12, 17))
assert.equal(parsePlanTime(null), null)
assert.equal(parsePlanTime(123), null)
assert.equal(parsePlanTime('17/12/2026'), null)
assert.equal(parsePlanTime('not a date'), null)

// planValidEnd: the last date of the span wins, bare date spans too.
assert.equal(planValidEnd('2026-09-17 00:00:00-2026-12-17 23:59:59'), day(2026, 12, 17, 23, 59, 59))
assert.equal(planValidEnd('2026-12-17'), day(2026, 12, 17))
assert.equal(planValidEnd(''), null)
assert.equal(planValidEnd(undefined), null)

// planTermOf: the shapes the console and third parties have observed.
const linuxDo = {
  code: 200,
  msg: '操作成功',
  data: [{
    id: 'x', productName: 'GLM Coding Pro', description: '…',
    status: 'VALID', purchaseTime: '2026-09-17',
    valid: '2026-09-17 00:00:00-2026-12-17 23:59:59',
    autoRenew: 0, currentPeriod: 1, currentRenewTime: '2026-09-17',
    nextRenewTime: '2026-10-18 10:00:00',
  }],
}
assert.deepEqual(planTermOf(linuxDo.data), {
  name: 'GLM Coding Pro', autoRenew: false, termAt: day(2026, 10, 18, 10),
})

// Auto-renew on: the next renewal is the term, flag true.
const auto = structuredClone(linuxDo)
auto.data[0].autoRenew = 1
auto.data[0].nextRenewTime = '2026-10-18 10:00:00'
assert.deepEqual(planTermOf(auto.data), {
  name: 'GLM Coding Pro', autoRenew: true, termAt: day(2026, 10, 18, 10),
})

// No nextRenewTime: fall back to the end of the valid span.
const noRenew = structuredClone(linuxDo)
delete noRenew.data[0].nextRenewTime
assert.deepEqual(planTermOf(noRenew.data), {
  name: 'GLM Coding Pro', autoRenew: false, termAt: day(2026, 12, 17, 23, 59, 59),
})

// magpie's mock shape, boolean autoRenew and no valid at all.
assert.deepEqual(planTermOf(
  [{ productName: 'GLM Coding Pro', status: 'VALID', autoRenew: true, nextRenewTime: '2026-10-18 10:00:00' }],
), { name: 'GLM Coding Pro', autoRenew: true, termAt: day(2026, 10, 18, 10) })

// Refused read, non-VALID rows, unreadable times, malformed input: all null.
assert.equal(planTermOf(undefined), null)
assert.equal(planTermOf('nope'), null)
assert.equal(planTermOf([{ status: 'EXPIRED', nextRenewTime: '2026-10-18 10:00:00' }]), null)
assert.equal(planTermOf([{ status: 'VALID' }]), null)
assert.equal(planTermOf([{ status: 'VALID', nextRenewTime: 'garbage', valid: '-' }]), null)
assert.equal(planTermOf([null, { status: 'VALID', nextRenewTime: '2026-10-18 10:00:00' }])
  .termAt, day(2026, 10, 18, 10))
// fetchPlan passes payload?.data: a whole payload is not an array, so null;
// the data array itself resolves.
assert.equal(planTermOf(linuxDo), null)
assert.equal(planTermOf(linuxDo.data).termAt, day(2026, 10, 18, 10))

// client.js's own countdown helpers: the badge's days-left text and its tone.
const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
const cStart = client.indexOf('/** Whole days until')
const cEnd = client.indexOf('function toneOf')
assert.ok(cStart > 0 && cEnd > cStart, 'countdown helpers found in client.js')
const { daysLeft, termTone } = new Function(
  `${client.slice(cStart, cEnd)}; return { daysLeft, termTone }`,
)()

const DAY = 86_400_000
const HOUR = 3_600_000
assert.equal(daysLeft(Date.now() + 5 * DAY - 5 * HOUR), 5) // part of the 5th day still left
assert.equal(daysLeft(Date.now() + DAY), 1)
assert.ok(daysLeft(Date.now() - HOUR) <= 0) // passed: zero (Math.ceil keeps -0), shown as expired
assert.equal(daysLeft(Number.NaN), null)
assert.equal(termTone(null), null)
assert.equal(termTone(30), null)
assert.equal(termTone(8), null)
assert.equal(termTone(7), 'var(--dsw-alias-state-warn-primary)')
assert.equal(termTone(4), 'var(--dsw-alias-state-warn-primary)')
assert.equal(termTone(3), 'var(--dsw-alias-state-error-primary)')
assert.equal(termTone(0), 'var(--dsw-alias-state-error-primary)')

console.log('all plan-term tests passed')
