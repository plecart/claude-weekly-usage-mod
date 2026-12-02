// Weekly usage band: the week as a bar split into daily budgets by notches, and a figure placing
// the week's usage within today's budget: 0 % at its start, 100 % at its end, above 100 % when over.
// The `mode` setting places the budgets (./week.ts). classic: by the clock, a notch at each local
// midnight, the figure negative when earlier days were left unused. redistribution: what was left
// at midnight shared among the days left, the figure back to 0 % each midnight; the usage at
// midnight is kept in the mod's store, which classic never reads nor writes. Past the reset, until
// Claude Code reports again, both modes take the new week begun, at 0 % used. At the right end, an
// ⓘ whose hover shows the mode, how to change it and the installed version.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit, Timer } from 'claude-code'

import type { Week } from '../types'
import { currentWeek, dayPct, endOfDay, layout, midnightFor } from './week'
import type { Mode } from './week'
import { version } from './version'

const barWidth = 1000
const barHeight = 6

// Full-width grey track, green fill (red past the budget), a thin notch at each position (0 to 1).
const barSvg = (percentUsed: number, isOver: boolean, positions: number[]): string => {
  const fill = (Math.min(percentUsed, 100) / 100) * barWidth
  const notches = positions.map(f =>
    `<rect x="${f * barWidth - 1.5}" y="0" width="3" height="${barHeight}" fill="#1f1f1f" fill-opacity="0.55"/>`,
  ).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${barWidth} ${barHeight}" width="${barWidth}" height="${barHeight}" preserveAspectRatio="none">`
    + `<clipPath id="r"><rect width="${barWidth}" height="${barHeight}" rx="${barHeight / 2}"/></clipPath>`
    + `<g clip-path="url(#r)"><rect width="${barWidth}" height="${barHeight}" fill="#8a8a8a" fill-opacity="0.3"/>`
    + `<rect width="${fill}" height="${barHeight}" fill="${isOver ? '#e5484d' : '#30a46c'}"/>${notches}</g></svg>`
}

// What each mode does, a line of the ⓘ's card: the manifest's description of the setting, shortened.
const ABOUT: Record<Mode, string> = {
  classic: 'The week is split by the clock, a notch at each midnight.',
  redistribution: 'What is left is shared among the days left.',
}

// The ⓘ, drawn rather than typed: the glyph renders pixelated. Its grey reads on light and dark themes.
const INFO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">'
  + '<circle cx="8" cy="8" r="7" fill="none" stroke="#8a8a8a" stroke-width="1.5"/>'
  + '<rect x="7.25" y="7" width="1.5" height="5" rx="0.75" fill="#8a8a8a"/>'
  + '<circle cx="8" cy="4.6" r="1" fill="#8a8a8a"/></svg>'
const INFO_PX = 14

const week = atom({ plugin: 'weekly-usage', key: 'week' } as const, null)
const midnight = atom({ plugin: 'weekly-usage', key: 'midnight' } as const, null)

const toWeek = (limits: SessionRateLimit[]): Week | null => {
  const w = limits.find(l => l.kind === 'seven_day')
  // A reset that does not read as a date makes no week: the one held stays.
  return w && Number.isFinite(Date.parse(w.resetsAt)) ? { percentUsed: w.percentUsed, resetsAt: w.resetsAt } : null
}

// Redistribution: today's usage at midnight. The reading in memory serves while the rule keeps it;
// otherwise the store's, renewed there when the rule asks. A store that fails to read or write
// leaves the new reading in memory alone, where a throw would have the engine skip this hook and
// keep none: the figure would start again from 0 at each measure.
// Declared here, not in `register`: the engine only lets `$` be passed to a top-level function.
const noteMidnight = async ($: EngineInterface, mode: Mode, reported: Week | null): Promise<void> => {
  if (mode !== 'redistribution' || !reported) return
  const now = await $.clock.now()
  const w = currentWeek(reported, now)
  const held = await read($, midnight)
  let m = midnightFor(held, w, now)
  if (m === held) return
  try {
    const stored = await $.store.get('midnight')
    m = midnightFor(stored, w, now)
    if (m !== stored) await $.store.set('midnight', m)
  } catch {
    // Read or write failed: `m` is a new reading of usage now, kept in memory alone.
  }
  await update($, midnight, () => m)
}

export const register: Register = (on, options) => {
  const mode: Mode = options.mode === 'redistribution' ? 'redistribution' : 'classic'
  const card = [ABOUT[mode], "Change it in the plugin's settings.", `Weekly Usage v${version}`]
  const cardAlt = `Mode: ${mode}. ${card.join(' ')}`

  // At each midnight, a new reading and a redraw: today's segment, hence the figure's reference, changes.
  let timer: Timer | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const w = toWeek((await $.session.usage()).rateLimits)
    if (w) await update($, week, () => w)

    // Scheduled before the reading: a call that fails there cannot keep the timer from being set.
    const schedule = async () => {
      const now = await $.clock.now()
      timer = $.clock.after(endOfDay(now) - now + 1000, async () => {
        $.ui.invalidate('ui.render')
        void schedule()
        await noteMidnight($, mode, await read($, week))
      })
    }
    timer?.cancel()
    await schedule()
    await noteMidnight($, mode, w)
    return result
  })

  on('session.measure', async ($, e, next) => {
    const w = toWeek(e.rateLimits)
    if (w) await update($, week, () => w)
    await noteMidnight($, mode, w)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const reported = await read($, week)
    if (!reported || e.props.hasSurvey || e.surface === 'terminal') return next(e)

    // Between midnight and the timer, the stored reading is yesterday's: recomputed, not written.
    const now = await $.clock.now()
    const w = currentWeek(reported, now)
    const midnightPct = mode === 'redistribution' ? midnightFor(await read($, midnight), w, now).percentUsed : 0
    const band = layout(mode, w, now, midnightPct)
    const figure = dayPct(w.percentUsed, band)

    const { Box, Svg, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" alignItems="center" gap={1} width="100%">
        <Box flexGrow={1}>
          <Svg source={barSvg(w.percentUsed, w.percentUsed > band.to, band.notches)} alt={`${Math.round(w.percentUsed)} % of the week used`} height={barHeight} />
        </Box>
        <Box flexShrink={0}>
          <Text dimColor>{`${figure.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} % / day`}</Text>
        </Box>
        {/* Hovering the ⓘ alone, its keyed Box, reveals the card: above the band, anchored on its right. */}
        <Box key="about" flexShrink={0}>
          <Svg source={INFO_SVG} alt={cardAlt} width={INFO_PX} height={INFO_PX} />
          <Box
            position="absolute" bottom={1} right={0} display="none" hover={{ display: 'flex' }}
            flexDirection="column" borderStyle="round" borderDimColor paddingX={1} backgroundColor="surface-1"
          >
            <Text>{'- '}<Text underline>Mode:</Text>{` ${mode}`}</Text>
            {card.map(line => <Text>{`- ${line}`}</Text>)}
          </Box>
        </Box>
      </Box>
    )
  })
}
