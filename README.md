# claude-weekly-usage-mod

A Claude Code mod that paces your **weekly usage limit** day by day, in a band above the prompt.

![The band above the prompt](preview.png)

*Screenshot taken with a French locale: the figure reads "% / day", formatted for your own locale.*

The bar is your week, its notches split it into days. It turns red once you are past today's budget.
The figure places your weekly usage within today's budget: 0 % at its start, 100 % at its end;
above 100 % means you are over today's budget.
Hover the ⓘ at the far right to see the current mode, how to change it and the installed version.

Its only source is the usage Claude Code already reports: no network call, no token.
It draws in the desktop app (and other graphical surfaces), not in the terminal.

The week is whatever your plan reports: the bar ends at your own reset time, whenever that is.
Once that time has passed, and until Claude Code reports the new week, the band shows the new week
begun, at 0 % used.

https://github.com/user-attachments/assets/162cc316-6850-4278-b569-05f7437f756d

*The band in 21 seconds: your week, split into daily budgets.*

## Modes

Two ways to split the week into daily budgets, set by the mod's `mode` setting:

- **classic** (default): the week is split by the clock, one day per notch, a notch at each local
  midnight. Negative means earlier days were left unused.
- **redistribution**: at each local midnight, what is left of the week is shared among the days left
  until the reset, in proportion to their length (the last, partial day counts its hours). The
  figure starts again from 0 % each midnight and is never negative: past days are neither a debt nor
  a credit. The notches of past days are gone.

Redistribution needs your usage at midnight, which Claude Code does not keep: the mod notes it itself.
If Claude Code is closed at midnight, it notes it the next time it runs, so usage made elsewhere in
between (claude.ai, another computer) counts for the day before.

Change the `mode` setting in the plugin's settings: in the desktop app, click **+** next to the prompt
box, then **Plugins**; in a terminal session, in the `/config` menu. Changing it reloads the mod.

## Data and permissions

This is a mod: code that runs inside Claude Code with your permissions. It reads the usage figures
Claude Code reports. It runs no processes and sends nothing anywhere.
In classic mode it keeps everything in memory and reads and writes no files. In redistribution mode it
also keeps a single entry, the day's starting usage (noted at midnight, or when first seen that day)
with that day's date and the week's reset time, in its own local file under Claude Code's configuration
folder.

## Requirements

- A Claude Code version that supports mods: v2.1.286 or later in the desktop app.
- A plan that reports a weekly (7-day) usage limit. Without one, nothing is shown.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install weekly-usage --marketplace plecart/claude-weekly-usage-mod
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```sh
claude plugin install weekly-usage --marketplace plecart/claude-weekly-usage-mod
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with
`plecart/claude-weekly-usage-mod`, then **Add plugin**.

## Uninstall

```sh
claude plugin uninstall weekly-usage
```

## Disclaimer

Unofficial community project, not affiliated with or endorsed by Anthropic.

## License

MIT, see [LICENSE](LICENSE).
