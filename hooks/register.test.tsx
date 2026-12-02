import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, SessionRateLimit } from 'claude-code'

import type { Midnight } from '../types'
import { localDay } from './week'

// A week reset on Monday 14 December 2026 at 00:00 local: Friday, Saturday and Sunday are left.
const RESETS_AT = new Date(2026, 11, 14).toISOString()
const FRIDAY_15 = new Date(2026, 11, 11, 15).getTime()
const FRIDAY_LATE = new Date(2026, 11, 11, 23, 59).getTime()
const SATURDAY = new Date(2026, 11, 12).getTime()
const MINUTES_5 = 5 * 60_000

const REDISTRIBUTION = { options: { mode: 'redistribution' } }

const BAND = {
  plugin: 'weekly-usage',
  surface: 'desktop',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false,
    maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {},
  },
} as const

const reading = (now: number, percentUsed: number): Midnight => ({ day: localDay(now), resetsAt: RESETS_AT, percentUsed })
const sevenDay = (percentUsed: number): SessionRateLimit[] => [{ kind: 'seven_day', percentUsed, resetsAt: RESETS_AT }]

// The engine beneath the mod: a session whose seven-day window stands at `percentUsed`.
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const engine = (on: On, percentUsed: number): void => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: sevenDay(percentUsed) } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
}
const measured = (percentUsed: number) =>
  ({ context: { window: 200_000 }, rateLimits: sevenDay(percentUsed), changed: ['rateLimits' as const] })

// The mod's store file in memory, a value read back being a JSON copy as the engine's is. Not
// mock.store: on Claude Code 2.1.295 the test's own `$` has no store noun to read it back.
const store = (on: On, entries: Record<string, unknown> = {}) => {
  const file = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]))
  const calls: string[] = []
  const read = (key: string): unknown => {
    const text = file.get(key)
    return text === undefined ? undefined : JSON.parse(text)
  }
  on('store.get', (_, e) => {
    calls.push(`get ${e.key}`)
    return { value: read(e.key) }
  })
  on('store.set', (_, e) => {
    calls.push(`set ${e.key}`)
    file.set(e.key, JSON.stringify(e.value))
    return { value: undefined }
  })
  return { calls, read }
}

// The figure the band shows, whatever the locale's decimal mark.
const figure = async ($: Engine): Promise<number> => {
  const ui = await $.ui.mount(BAND)
  const text = (await ui.find({ type: 'Text', text: /\/ day/ }))?.text ?? ''
  await ui.unmount()
  return Number(text.replace(/[^\d,.-]/g, '').replace(',', '.'))
}

test('classic mode never reads nor writes the store', async ($, on) => {
  const { calls } = store(on)
  const clock = mock.clock(on, { now: FRIDAY_LATE })
  engine(on, 50)

  await $.session.start(START)
  await $.session.measure(measured(50))
  expect(await figure($)).toBe(-50)
  await clock.set(SATURDAY + MINUTES_5)

  expect(calls).toEqual([])
})

test('redistribution notes the usage at session start when no reading is stored', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  const stored = store(on)
  engine(on, 50)

  await $.session.start(START)

  expect(stored.read('midnight')).toEqual(reading(FRIDAY_15, 50))
})

test('after a restart, the reading of the day is kept and the figure goes on from it', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  const stored = store(on, { midnight: reading(FRIDAY_15, 0) })
  engine(on, 50)

  await $.session.start(START)

  expect([await figure($), stored.read('midnight')]).toEqual([150, reading(FRIDAY_15, 0)])
})

test('a measure below the reading of the day notes a new one: an early reset', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  const stored = store(on, { midnight: reading(FRIDAY_15, 40) })
  engine(on, 50)

  await $.session.start(START)
  await $.session.measure(measured(10))

  expect([await figure($), stored.read('midnight')]).toEqual([0, reading(FRIDAY_15, 10)])
})

test('at local midnight the figure starts again from 0, and the timer renews the reading', REDISTRIBUTION, async ($, on) => {
  const clock = mock.clock(on, { now: FRIDAY_LATE })
  const stored = store(on, { midnight: reading(FRIDAY_LATE, 0) })
  engine(on, 50)
  await $.session.start(START)

  // Past midnight, before the timer (a second after it): the band recomputes, the store waits.
  await clock.set(SATURDAY + 500)
  const beforeTimer = [await figure($), stored.read('midnight')]
  await clock.set(SATURDAY + MINUTES_5)

  expect([beforeTimer, stored.read('midnight')]).toEqual([[0, reading(FRIDAY_LATE, 0)], reading(SATURDAY, 50)])
})
