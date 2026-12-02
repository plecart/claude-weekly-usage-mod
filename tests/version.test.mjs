// The version the band's card shows is the manifest's. Node reads both files: the engine's test kit
// reads none, and the mod does not read its manifest at run time (issue #1, "Source de la version").
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { version } from '../hooks/version.ts'

test('the card shows the version of the plugin manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8'))
  assert.equal(version, manifest.version)
})
