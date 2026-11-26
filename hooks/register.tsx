// Weekly usage band: the week split by a notch at each local midnight.
// The figure places the week's usage within today's segment: 0 % at its start (midnight),
// 100 % at its end; negative when earlier days were left unused, above 100 % when over budget.
import { atom, read, update } from 'claude-code'
import type { Register, SessionRateLimit, Timer } from 'claude-code'

import type { Week } from '../types'

const DAYS = 7
const DAY_MS = 86_400_000

const BAR_W = 1000
const BAR_H = 6

// Days are local calendar days: the week (reset − 7 d → reset) starts and ends
// with a partial day, and the budget follows the time elapsed until midnight.
const WEEK_MS = DAYS * DAY_MS
const startOfDay = (t: number): number => new Date(t).setHours(0, 0, 0, 0)
const endOfDay = (t: number): number => new Date(t).setHours(24, 0, 0, 0)
const weekStart = (resetsAt: string): number => Date.parse(resetsAt) - WEEK_MS

// Share of the week (%) elapsed at time `t`.
const weekPct = (resetsAt: string, t: number): number =>
  (Math.min(Math.max(t - weekStart(resetsAt), 0), WEEK_MS) / WEEK_MS) * 100

// Segment of the calendar day of `now`, in % of the week: [midnight, next midnight] clamped to the week.
const segmentAt = (resetsAt: string, now: number): { from: number; to: number } => ({
  from: weekPct(resetsAt, startOfDay(now)),
  to: weekPct(resetsAt, endOfDay(now)),
})

// Positions (0 to 1) of the midnights within the week.
const midnights = (resetsAt: string): number[] => {
  const start = weekStart(resetsAt)
  const out: number[] = []
  for (let t = endOfDay(start); t < Date.parse(resetsAt); t = endOfDay(t)) out.push((t - start) / WEEK_MS)
  return out
}

// Full-width grey track, green fill (red past the budget), a thin notch per midnight.
const barSvg = (percentUsed: number, isOver: boolean, resetsAt: string): string => {
  const fill = (Math.min(percentUsed, 100) / 100) * BAR_W
  const notches = midnights(resetsAt).map(f =>
    `<rect x="${f * BAR_W - 1.5}" y="0" width="3" height="${BAR_H}" fill="#1f1f1f" fill-opacity="0.55"/>`,
  ).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BAR_W} ${BAR_H}" width="${BAR_W}" height="${BAR_H}" preserveAspectRatio="none">`
    + `<clipPath id="r"><rect width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/></clipPath>`
    + `<g clip-path="url(#r)"><rect width="${BAR_W}" height="${BAR_H}" fill="#8a8a8a" fill-opacity="0.3"/>`
    + `<rect width="${fill}" height="${BAR_H}" fill="${isOver ? '#e5484d' : '#30a46c'}"/>${notches}</g></svg>`
}

const week = atom({ plugin: 'weekly-usage', key: 'week' } as const, null)

const toWeek = (limits: SessionRateLimit[]): Week | null => {
  const w = limits.find(l => l.kind === 'seven_day')
  return w?.resetsAt ? { percentUsed: w.percentUsed, resetsAt: w.resetsAt } : null
}

export const register: Register = on => {
  // Redraw at each midnight: today's segment, hence the figure's reference, changes.
  let midnight: Timer | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const w = toWeek((await $.session.usage()).rateLimits)
    if (w) await update($, week, () => w)

    const schedule = async () => {
      const now = await $.clock.now()
      midnight = $.clock.after(endOfDay(now) - now + 1000, () => {
        $.ui.invalidate('ui.render')
        void schedule()
      })
    }
    midnight?.cancel()
    await schedule()
    return result
  })

  on('session.measure', async ($, e, next) => {
    const w = toWeek(e.rateLimits)
    if (w) await update($, week, () => w)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const w = await read($, week)
    if (!w || e.props.hasSurvey || e.surface === 'terminal') return next(e)

    const { from, to } = segmentAt(w.resetsAt, await $.clock.now())
    const dayPct = ((w.percentUsed - from) / Math.max(to - from, 0.1)) * 100

    const { Box, Svg, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" alignItems="center" gap={1} width="100%">
        <Box flexGrow={1}>
          <Svg source={barSvg(w.percentUsed, w.percentUsed > to, w.resetsAt)} alt={`${Math.round(w.percentUsed)} % of the week used`} height={BAR_H} />
        </Box>
        <Box flexShrink={0}>
          <Text dimColor>{`${dayPct.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} % / day`}</Text>
        </Box>
      </Box>
    )
  })
}
