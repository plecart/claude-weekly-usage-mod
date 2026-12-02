import { expect, test } from 'claude-code/testing'

import type { Midnight, Week } from '../types'
import { currentWeek, dayPct, layout, localDay, midnightFor } from './week'

// Weeks built in local time, in December 2026: no daylight-saving change in them.
const at = (day: number, hour = 0): number => new Date(2026, 11, day, hour).getTime()
const MONDAY_0 = new Date(2026, 11, 14).toISOString()
const MONDAY_10 = new Date(2026, 11, 14, 10).toISOString()
const FRIDAY = 11
const SATURDAY = 12

// The kit has no toBeCloseTo: compare at a billionth of a percent.
const round = (n: number): number => Math.round(n * 1e9) / 1e9
const rounded = (ns: number[]): number[] => ns.map(round)

// Classic mode, frozen from 1.0.1's segmentAt and midnights before they moved, reset on Monday 10:00.
const CLASSIC_NOTCHES = [
  0.08333333333333333, 0.2261904761904762, 0.36904761904761907, 0.5119047619047619,
  0.6547619047619048, 0.7976190476190477, 0.9404761904761905,
]
const CLASSIC = [
  { name: 'Thursday 15:00, mid-week', now: at(10, 15), from: 36.904761904761905, to: 51.19047619047619 },
  { name: 'Monday 12:00, the first and partial day', now: at(7, 12), from: 0, to: 8.333333333333332 },
  { name: 'Monday 08:00, the last and partial day', now: at(14, 8), from: 94.04761904761905, to: 100 },
]

for (const c of CLASSIC) {
  test(`classic keeps the 1.0.1 segment and notches, ignoring the midnight reading: ${c.name}`, () => {
    const w: Week = { percentUsed: 42, resetsAt: MONDAY_10 }
    expect(layout('classic', w, c.now, 17)).toEqual({ from: c.from, to: c.to, notches: CLASSIC_NOTCHES })
  })
}

test('classic draws no notch at a reset that falls on midnight: one notch between each two days', () => {
  const w: Week = { percentUsed: 42, resetsAt: MONDAY_0 }
  expect(layout('classic', w, at(10, 15), 0).notches).toEqual([1, 2, 3, 4, 5, 6].map(k => k / 7))
})

// The week as it stands: rolled on by whole weeks once its reset is reached, kept as reported before.
const CURRENT = [
  { name: 'the instant of the reset: the next week', resetsAt: MONDAY_0, now: at(14), expected: { percentUsed: 0, resetsAt: new Date(2026, 11, 21).toISOString() } },
  { name: 'two weeks and a day past the reset: the third week', resetsAt: MONDAY_0, now: at(29), expected: { percentUsed: 0, resetsAt: new Date(2027, 0, 4).toISOString() } },
  { name: 'a millisecond before the reset: kept', resetsAt: MONDAY_0, now: at(14) - 1, expected: { percentUsed: 87, resetsAt: MONDAY_0 } },
]

for (const c of CURRENT) {
  test(`the current week: ${c.name}`, () => {
    expect(currentWeek({ percentUsed: 87, resetsAt: c.resetsAt }, c.now)).toEqual(c.expected)
  })
}

// Redistribution, through the same steps as the band: the reading, the layout, the figure. The
// table gives `from`, `budget` and `notches` in % of the week, as the criteria do; notches are drawn
// from fractions of the bar.
const reading = (resetsAt: string, now: number, percentUsed: number): Midnight =>
  ({ day: localDay(now), resetsAt, percentUsed })

const REDISTRIBUTION = [
  {
    name: 'Friday 00:00, 0 % used: a third of the week each day',
    resetsAt: MONDAY_0, now: at(FRIDAY), used: 0, stored: undefined,
    from: 0, budget: 100 / 3, figure: 0, notches: [100 / 3, 200 / 3],
  },
  {
    name: 'Friday 15:00, 50 % used since a 0 % midnight: over budget',
    resetsAt: MONDAY_0, now: at(FRIDAY, 15), used: 50, stored: reading(MONDAY_0, at(FRIDAY), 0),
    from: 0, budget: 100 / 3, figure: 150, notches: [100 / 3, 200 / 3],
  },
  {
    name: 'Saturday 00:00, 50 % used: the fill stops on a notch',
    resetsAt: MONDAY_0, now: at(SATURDAY), used: 50, stored: undefined,
    from: 50, budget: 25, figure: 0, notches: [50, 75],
  },
  {
    name: 'Saturday 00:00, reset on Monday 10:00: the last day counts its hours',
    resetsAt: MONDAY_10, now: at(SATURDAY), used: 0, stored: undefined,
    from: 0, budget: (100 * 24) / 58, figure: 0, notches: [(100 * 24) / 58, (100 * 48) / 58],
  },
  {
    name: 'usage below the stored reading: a new reading, never a negative figure',
    resetsAt: MONDAY_0, now: at(FRIDAY, 15), used: 20, stored: reading(MONDAY_0, at(FRIDAY), 30),
    from: 20, budget: 80 / 3, figure: 0, notches: [20, 20 + 80 / 3, 20 + 160 / 3],
  },
]

for (const c of REDISTRIBUTION) {
  test(`redistribution: ${c.name}`, () => {
    const w: Week = { percentUsed: c.used, resetsAt: c.resetsAt }
    const m = midnightFor(c.stored, w, c.now)
    const band = layout('redistribution', w, c.now, m.percentUsed)

    expect(round(band.from)).toBe(round(c.from))
    expect(round(band.to - band.from)).toBe(round(c.budget))
    expect(round(dayPct(w.percentUsed, band))).toBe(round(c.figure))
    expect(rounded(band.notches)).toEqual(rounded(c.notches.map(p => p / 100)))
    expect(band.notches.every(f => f > 0 && f < 1)).toBe(true)
    if (band.from > 0) expect(band.notches).toContain(band.from / 100)
  })
}

test('redistribution turns the bar red past today\'s budget only', () => {
  const w: Week = { percentUsed: 50, resetsAt: MONDAY_0 }
  const friday = layout('redistribution', w, at(FRIDAY, 15), 0)
  const saturday = layout('redistribution', w, at(SATURDAY), 50)
  expect([w.percentUsed > friday.to, w.percentUsed > saturday.to]).toEqual([true, false])
})

// The midnight reading: kept only while it is today's, of this week, and usage has not gone below it.
const NOW = at(FRIDAY, 15)
const WEEK: Week = { percentUsed: 30, resetsAt: MONDAY_0 }
const FRESH: Midnight = { day: localDay(NOW), resetsAt: MONDAY_0, percentUsed: 30 }
const TODAY: Midnight = { day: localDay(NOW), resetsAt: MONDAY_0, percentUsed: 10 }

test('the reading of the day is kept', () => {
  expect(midnightFor(TODAY, WEEK, NOW)).toBe(TODAY)
})

// The week rolled on past its reset writes it with toISOString; Claude Code may not.
test('the reading of the day is kept when its reset is the same instant written otherwise', () => {
  const stored = { ...TODAY, resetsAt: MONDAY_0.replace('.000Z', 'Z') }
  expect(midnightFor(stored, WEEK, NOW)).toBe(stored)
})

const REPLACED: [string, unknown][] = [
  ['a reading of another day', { ...TODAY, day: localDay(at(FRIDAY - 1, 15)) }],
  ['a reading of another week', { ...TODAY, resetsAt: MONDAY_10 }],
  ['a reading above the usage now', { ...TODAY, percentUsed: 31 }],
  // What the file may hold instead of a reading: not an object, or today's with a field missing or mistyped.
  ['nothing stored', undefined],
  ['null', null],
  ['a number', 10],
  ['a string', 'midnight'],
  ['an array', [TODAY.day, TODAY.resetsAt, TODAY.percentUsed]],
  ['no day', { resetsAt: TODAY.resetsAt, percentUsed: TODAY.percentUsed }],
  ['a day that is not a string', { ...TODAY, day: 20261211 }],
  ['no resetsAt', { day: TODAY.day, percentUsed: TODAY.percentUsed }],
  ['a resetsAt that is not a string', { ...TODAY, resetsAt: Date.parse(MONDAY_0) }],
  ['no percentUsed', { day: TODAY.day, resetsAt: TODAY.resetsAt }],
  ['a percentUsed that is a string', { ...TODAY, percentUsed: '10' }],
  ['a percentUsed that is null', { ...TODAY, percentUsed: null }],
  ['a percentUsed below any number (JSON -1e999)', { ...TODAY, percentUsed: -Infinity }],
]

for (const [name, stored] of REPLACED) {
  test(`a new reading replaces ${name}`, () => {
    expect(midnightFor(stored, WEEK, NOW)).toEqual(FRESH)
  })
}

test('the local day reads as YYYY-MM-DD', () => {
  expect([localDay(at(FRIDAY, 0)), localDay(at(FRIDAY, 23)), localDay(new Date(2027, 0, 5).getTime())])
    .toEqual(['2026-12-11', '2026-12-11', '2027-01-05'])
})
