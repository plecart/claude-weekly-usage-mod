export type Week = { percentUsed: number; resetsAt: string }

// Usage at a local midnight, as redistribution keeps it under the store's `midnight` key.
export type Midnight = { day: string; resetsAt: string; percentUsed: number }

declare module 'claude-code' {
  interface PluginState {
    'weekly-usage': { week: Week | null; midnight: Midnight | null }
  }
}
