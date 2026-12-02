import { expect, mock, test } from 'claude-code/testing'
import type { ElementQuery, Engine, FoundElement, MockClock } from 'claude-code/testing'
import type { On, SessionRateLimit } from 'claude-code'

import type { Midnight } from '../types'
import { version } from './version'
import { localDay } from './week'
import type { Mode } from './week'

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
const sevenDay = (percentUsed: number, resetsAt = RESETS_AT): SessionRateLimit[] =>
  [{ kind: 'seven_day', percentUsed, resetsAt }]

// The engine beneath the mod: a session whose seven-day window stands at `percentUsed`.
const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const engine = (on: On, percentUsed: number): void => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: sevenDay(percentUsed) } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
}
const measured = (percentUsed: number, resetsAt = RESETS_AT) =>
  ({ context: { window: 200_000 }, rateLimits: sevenDay(percentUsed, resetsAt), changed: ['rateLimits' as const] })

type StoreOp = 'get' | 'set'

// The mod's store file in memory, a value read back being a JSON copy as the engine's is. Not
// mock.store: on Claude Code 2.1.295 the test's own `$` has no store noun to read it back.
// An op in `failing` throws, as a file that cannot be read or written would.
const store = (on: On, entries: Record<string, unknown> = {}) => {
  const file = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]))
  const calls: string[] = []
  const failing = new Set<StoreOp>()
  const record = (op: StoreOp, key: string): void => {
    calls.push(`${op} ${key}`)
    if (failing.has(op)) throw new Error(`store.${op} failed`)
  }
  const read = (key: string): unknown => {
    const text = file.get(key)
    return text === undefined ? undefined : JSON.parse(text)
  }
  on('store.get', (_, e) => {
    record('get', e.key)
    return { value: read(e.key) }
  })
  on('store.set', (_, e) => {
    record('set', e.key)
    file.set(e.key, JSON.stringify(e.value))
    return { value: undefined }
  })
  return { calls, read, failing }
}

// The first element of the band, as drawn, that matches `query`.
const drawn = async ($: Engine, query: ElementQuery): Promise<FoundElement | undefined> => {
  const ui = await $.ui.mount(BAND)
  const found = await ui.find(query)
  await ui.unmount()
  return found
}

// The figure the band shows, whatever the locale's decimal mark and minus sign (U+2212 in sv-SE).
const figure = async ($: Engine): Promise<number> => {
  const text = (await drawn($, { type: 'Text', text: /\/ day/ }))?.text ?? ''
  return Number(text.replace('\u2212', '-').replace(/[^\d,.-]/g, '').replace(',', '.'))
}

// The bar's SVG as the band draws it.
const barSource = async ($: Engine): Promise<string> => String((await drawn($, { type: 'Svg' }))?.props.source)

// The bar as drawn: its fill's width and color, and each notch's x, in px of the bar's 1000.
const bar = async ($: Engine) => {
  const source = await barSource($)
  const [, width, color] = /<rect width="([^"]+)" height="\d+" fill="(#\w+)"\/>/.exec(source) ?? []
  return { fill: Number(width), color, notches: [...source.matchAll(/<rect x="([^"]+)"/g)].map(m => Number(m[1])) }
}
const GREEN = '#30a46c'
const RED = '#e5484d'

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

// Issue #3: past the reset, until Claude Code reports the new week, the band shows that week begun,
// at 0 % used. Tuesday 09:00 in the week from Monday 14 December: classic is a day behind, -100 %;
// redistribution starts today from 0 %.
const TUESDAY_9 = new Date(2026, 11, 15, 9).getTime()
const AFTER_RESET: [Mode, number][] = [['classic', -100], ['redistribution', 0]]

for (const [mode, expected] of AFTER_RESET) {
  test(`past the reset, not yet reported again, the band shows the new week at 0 % used: ${mode}`, { options: { mode } }, async ($, on) => {
    mock.clock(on, { now: TUESDAY_9 })
    store(on)
    engine(on, 87)

    await $.session.start(START)

    expect(await figure($)).toBe(expected)
    expect((await bar($)).fill).toBe(0)
  })
}

// The reading noted past the reset is the new week's 0 %: at the first report of that week, today's
// budget still starts from it. A week from Monday 14 to 21; on Tuesday, today is a sixth of what is left.
test('past the reset, redistribution notes 0 % for the new week and keeps it at its first report', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: TUESDAY_9 })
  store(on)
  engine(on, 87)

  await $.session.start(START)
  await $.session.measure(measured(2, new Date(2026, 11, 21).toISOString()))

  expect(await figure($)).toBe(12)
})

test('a report whose reset cannot be read leaves the week as it was', async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  engine(on, 50)

  await $.session.measure(measured(50))
  await $.session.measure(measured(60, 'soon'))

  expect(await figure($)).toBe(-50)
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

test('the reading held in memory serves the measures of the day: the store is read once', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  const { calls } = store(on)
  engine(on, 50)

  await $.session.start(START)
  await $.session.measure(measured(55))
  await $.session.measure(measured(60))

  expect(calls).toEqual(['get midnight', 'set midnight'])
})

// Every path that reaches the store, whose file may fail to read or write for a while (corrupt,
// locked): the engine's answer stands and a reading of usage then (50 %) is kept in memory, so once
// the store is back, the figure at 60 % goes on from it. The day's budget is 50 % / 3 on Friday at
// 23:59, 50 % / 2 on Saturday. Without the reading in memory, the figure would start again from 0.
type StorePath = {
  name: string
  before?: ($: Engine) => Promise<unknown>
  run: ($: Engine, clock: MockClock) => Promise<unknown>
  result: unknown
  figure: number
}
const STORE_PATHS: StorePath[] = [
  { name: 'session start', run: $ => $.session.start(START), result: { cwd: '/' }, figure: 60 },
  { name: 'a measure', run: $ => $.session.measure(measured(50)), result: { changed: ['rateLimits'] }, figure: 60 },
  {
    name: 'the midnight timer',
    before: $ => $.session.start(START),
    run: (_, clock) => clock.set(SATURDAY + MINUTES_5),
    result: undefined,
    figure: 40,
  },
]

for (const op of ['get', 'set'] as const) {
  for (const path of STORE_PATHS) {
    test(`a store that fails to ${op} at ${path.name} leaves the reading in memory`, REDISTRIBUTION, async ($, on) => {
      const clock = mock.clock(on, { now: FRIDAY_LATE })
      const stored = store(on)
      engine(on, 50)
      await path.before?.($)

      stored.failing.add(op)
      const result = await path.run($, clock)
      stored.failing.clear()
      await $.session.measure(measured(60))

      expect([result, await figure($)]).toEqual([path.result, path.figure])
    })
  }
}

test('redistribution draws its notches and fill on the bar: Saturday 00:00, 50 % used', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: SATURDAY })
  store(on)
  engine(on, 50)

  await $.session.start(START)

  // Notches at 50 % and 75 % of the bar, less half their 3 px; the fill stops on the first.
  expect(await bar($)).toEqual({ fill: 500, color: GREEN, notches: [498.5, 748.5] })
})

test('redistribution turns the bar red past today\'s budget: Friday 15:00, 50 % used', REDISTRIBUTION, async ($, on) => {
  mock.clock(on, { now: FRIDAY_15 })
  store(on, { midnight: reading(FRIDAY_15, 0) })
  engine(on, 50)

  await $.session.start(START)

  expect((await bar($)).color).toBe(RED)
})

// 1.0.1's bar, replayed out of the kit from `git show 9e9d8b1:hooks/register.tsx` (Node 24.3): a reset
// on Monday 10:00, on Thursday 15:00, where notches placed through % of the week came 1e-13 px off.
const RESETS_MONDAY_10 = new Date(2026, 11, 14, 10).toISOString()
const THURSDAY_15 = new Date(2026, 11, 10, 15).getTime()
const SVG_1_0_1 = {
  head: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 6" width="1000" height="6" preserveAspectRatio="none">'
    + '<clipPath id="r"><rect width="1000" height="6" rx="3"/></clipPath>'
    + '<g clip-path="url(#r)"><rect width="1000" height="6" fill="#8a8a8a" fill-opacity="0.3"/>',
  notches: '<rect x="81.83333333333333" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="224.6904761904762" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="367.5476190476191" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="510.40476190476187" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="653.2619047619048" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="796.1190476190477" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '<rect x="938.9761904761905" y="0" width="3" height="6" fill="#1f1f1f" fill-opacity="0.55"/>'
    + '</g></svg>',
}
const CLASSIC_FILLS = [
  { used: 42, fill: '<rect width="420" height="6" fill="#30a46c"/>' },
  { used: 60, fill: '<rect width="600" height="6" fill="#e5484d"/>' },
]

for (const c of CLASSIC_FILLS) {
  test(`classic draws the 1.0.1 bar to the character: ${c.used} % used`, async ($, on) => {
    mock.clock(on, { now: THURSDAY_15 })
    engine(on, c.used)

    await $.session.measure(measured(c.used, RESETS_MONDAY_10))

    expect(await barSource($)).toBe(SVG_1_0_1.head + c.fill + SVG_1_0_1.notches)
    expect(await drawn($, { type: 'Svg' })).toMatchObject({ props: { height: 6 } })
  })
}

// The ⓘ at the band's right end, after the figure: a drawing whose alt reads the card. Hovering it
// alone reveals the card, a dashed list with "Mode:" underlined: the ⓘ and the card are all its
// keyed Box holds; the card is hidden in the tree, placed above the band and anchored on its right.
const ABOUT: [Mode, string][] = [
  ['classic', 'The week is split by the clock, a notch at each midnight.'],
  ['redistribution', 'What is left is shared among the days left.'],
]

for (const [mode, about] of ABOUT) {
  test(`the ⓘ shows the mode, how to change it and the version on hover: ${mode}`, { options: { mode } }, async ($, on) => {
    mock.clock(on, { now: FRIDAY_15 })
    store(on)
    engine(on, 50)
    await $.session.measure(measured(50))

    const ui = await $.ui.mount(BAND)
    const band = await ui.find({ type: 'Box' })
    const anchor = await ui.find({ type: 'Box', key: 'about' })
    await ui.unmount()

    const lines = [about, "Change it in the plugin's settings.", `Weekly Usage v${version}`]
    expect(band?.children.at(-1)).toMatchObject({ props: { key: 'about' } })
    expect(anchor?.children).toMatchObject([
      { type: 'Svg', props: { alt: `Mode: ${mode}. ${lines.join(' ')}` } },
      {
        type: 'Box',
        props: { position: 'absolute', bottom: 1, right: 0, display: 'none' },
        hover: { display: 'flex' },
        children: [
          { type: 'Text', children: ['- ', { type: 'Text', props: { underline: true }, children: ['Mode:'] }, ` ${mode}`] },
          ...lines.map(line => ({ type: 'Text', children: [`- ${line}`] })),
        ],
      },
    ])
  })
}
