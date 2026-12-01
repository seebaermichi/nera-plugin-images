import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadYaml } from '@nera-static/test-utils'
import { defaults, normalizeConfig } from '../src/config.js'

const shipped = fileURLToPath(new URL('../config/images.yaml', import.meta.url))

describe('config/images.yaml', () => {
    it('lists every key with its default, concurrency commented out', () => {
        // `concurrency` depends on the machine, so the file only mentions it.
        const { concurrency, ...expected } = defaults()

        expect(concurrency).toBeGreaterThan(0)
        expect(loadYaml(shipped)).toEqual(expected)
    })

    it('reads without a warning', () => {
        const warnings = []

        expect(normalizeConfig(loadYaml(shipped), { warn: (msg) => warnings.push(msg) }))
            .toEqual(defaults())
        expect(warnings).toEqual([])
    })
})
