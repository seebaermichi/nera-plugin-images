// @nera-static/plugin-images — build-time responsive images.
//
// `getMetaData` finds every local raster image in the rendered pages,
// generates its variants into the cache and rewrites the `<img>` as
// `<picture>` markup; frontmatter images get the same variants as data in
// `meta.images.<key>`, for the `+picture` mixin, both with an optional
// placeholder. `getAssets` (core >= 4.13.0) then prunes the cache and
// hands its files to core, which copies them to `public/<output_path>`.
// `getMetaData` is async because sharp encodes asynchronously; core awaits it.
import fs from 'node:fs'
import { log } from './src/log.js'
import { processPages } from './src/process-pages.js'

// What `getMetaData` leaves for `getAssets` in the same build. Core calls the
// two hooks in that order, once per build, so one slot is enough.
let current = null

export async function getMetaData({ app = {}, pagesData = [] } = {}) {
    current = null
    const { pagesData: result, build } = await processPages({ app, pagesData, cwd: process.cwd() })
    current = build
    return result
}

export async function getAssets() {
    if (!current) return []
    const { config, cache, generator } = current
    current = null

    const used = generator.usedKeys()
    // A site that never had an image gets no cache folder at all.
    if (used.length > 0 || fs.existsSync(cache.dir)) {
        try {
            if (config.prune) cache.prune(used)
            cache.save()
        } catch (err) {
            // The variants on disk are complete (atomic writes); a stale
            // manifest only costs a re-check next build. Not worth failing.
            log.warn(`could not update the image cache (${err.message})`)
        }
    }

    if (used.length === 0 || !fs.existsSync(cache.filesDir)) return []
    return [{ from: cache.filesDir, to: config.output_path.slice(1) }]
}
