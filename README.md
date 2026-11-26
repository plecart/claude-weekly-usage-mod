# claude-weekly-usage-mod

A Claude Code mod that paces your **weekly usage limit** day by day, in a band above the prompt.

![The band above the prompt](preview.png)

*Screenshot taken with a French locale: the figure reads "% / day", formatted for your own locale.*

The bar is your week, with a notch at each local midnight. It turns red once you are past today's budget.
The figure places your weekly usage within today: 0 % at midnight, 100 % at the next one.
Negative means earlier days were left unused; above 100 % means you are over today's budget.

It only reads the usage Claude Code already reports: no network call, no token.
It draws in the desktop app (and other graphical surfaces), not in the terminal.

The week is whatever your plan reports: the bar ends at your own reset time, whenever that is.

## Data and permissions

This is a mod: code that runs inside Claude Code with your permissions. It only reads the usage figures
Claude Code reports and keeps them in memory. It reads no files, runs no processes, stores nothing on disk
and sends nothing anywhere.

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
