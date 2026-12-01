import path from 'node:path'
import { assertCoreVersion } from '@nera-static/plugin-utils/guard'
import { openCache } from './cache.js'
import { loadConfig } from './config.js'
import { frontmatterImages } from './frontmatter.js'
import { createGenerator } from './generate.js'
import { log } from './log.js'
import { parseParams, sizesFor, stripParams } from './params.js'
import { createQueue } from './queue.js'
import { resolveSource, sourceRoots, splitUrl } from './resolve-source.js'
import { pictureData, publicUrl, rewriteHtml } from './rewrite-html.js'

// The per-build pipeline behind `getMetaData`: every local raster image in the
// rendered pages gets its variants in the cache and its `<img>` rewritten as
// `<picture>` markup; every frontmatter image gets the same variants as data
// in `meta.images.<key>`, for the `+picture` mixin.

/**
 * Throws (once per build, then again for every later image) when core is too
 * old to call `getAssets`: without that hook the variants never reach
 * `public/`. Checked on the first image that will be generated, before
 * anything is encoded, so a site without images still builds on an older
 * core (decided 2026-10-09). An unknown core version passes. Core is looked
 * up from the site first, then from this file, so a symlinked plugin still
 * finds the site's core before its own devDependency.
 */
function coreCheck(cwd) {
    let result
    return () => {
        if (result === undefined) {
            try {
                assertCoreVersion({ plugin: 'plugin-images', cwd, from: import.meta.url })
                result = null
            } catch (err) {
                result = err
            }
        }
        if (result) throw result
    }
}

/**
 * The og preset: one JPEG at `og.width` × `og.height` with `og.fit`, never
 * upscaled, the file a page's social card points at. Only the frontmatter
 * path's `focus` and `q` carry over; its own geometry (`w`, `ratio`, …) is for
 * the page, not for the social card.
 */
async function ogImage(generator, file, config, params) {
    const { width, height, fit } = config.og
    const { focus, q } = params.options
    const image = await generator.generate(file, {
        widths: [width],
        formats: [],
        quality: config.quality,
        ratio: width / height,
        fit,
        focus,
        q,
        fallback: 'jpeg',
    })
    const [variant] = image.variants
    return {
        src: publicUrl(config.output_path, variant.file),
        width: variant.width,
        height: variant.height,
    }
}

/**
 * Process every page of one build.
 *
 * @param {{ app: object, pagesData: object[], cwd: string }} options
 * @returns {Promise<{ pagesData: object[], build: { config: object, cache: object, generator: object } }>}
 *     the pages (a page object is new only when it changed) and what
 *     `getAssets` needs to prune the cache and hand its files to core
 */
export async function processPages({ app, pagesData, cwd }) {
    const config = loadConfig({ cwd, app })
    const roots = sourceRoots({ app, cwd })
    const cache = openCache(path.resolve(cwd, config.cache_dir))
    const generator = createGenerator({
        cache,
        queue: createQueue({ concurrency: config.concurrency }),
    })
    const ensureCore = coreCheck(cwd)
    const options = {
        widths: config.widths,
        formats: config.formats,
        quality: config.quality,
    }
    // The og image gets no placeholder: it is a file for crawlers, not markup.
    const placeholder = { placeholder: config.placeholder }

    // What one URL on one page means: `null` (not ours, or left as is with a
    // warning), `{ skip }` (`?skip`, with the recognized parameters stripped)
    // or `{ file, params }`, ready to generate. Shared by both passes so a
    // frontmatter path reads exactly like a Markdown image URL.
    const prepare = (src, href, label) => {
        const resolved = resolveSource(src, {
            pageHref: href,
            basePath: app.basePath || '',
            roots,
        })
        // Not a local URL: neither the file nor the query is ours.
        if (['empty', 'external', 'data'].includes(resolved.skip)) return null

        const params = parseParams(splitUrl(src.trim()).search)
        if (params.skip) return { skip: stripParams(src) }

        if (resolved.skip) {
            if (resolved.skip === 'missing' || resolved.skip === 'outside') {
                log.warn(`${href}: ${label}not found, left as is: ${src}`)
            }
            return null
        }
        for (const message of params.warnings) {
            log.warn(`${href}: ${message}: ${src}`)
        }
        ensureCore()
        return { file: resolved.file, params }
    }

    let images = 0
    const result = []
    // Pages one after another, a page's images concurrently: the queue bounds
    // the encoders, and only one page's source bytes are held at a time.
    for (const page of pagesData) {
        const href = page.meta?.href || '/index.html'

        const handle = async (src) => {
            const prepared = prepare(src, href, 'image ')
            if (!prepared || prepared.skip) return prepared && { src: prepared.skip }
            try {
                const image = await generator.generate(prepared.file, {
                    ...options,
                    ...prepared.params.options,
                }, placeholder)
                return {
                    image,
                    sizes: sizesFor(prepared.params, config.sizes),
                    loading: prepared.params.loading,
                }
            } catch (err) {
                log.warn(`${href}: could not process ${src}, left as is (${err.message})`)
                return null
            }
        }

        // `meta.images.<key>` from the frontmatter keys. The `<img>`
        // attributes a template sets itself (`loading`, `alt`) are the mixin's
        // business, so `?loading` has nothing to act on here.
        const prepareFrontmatter = async (key, src) => {
            const prepared = prepare(src, href, `frontmatter ${key} `)
            if (!prepared || prepared.skip) return null
            const { params } = prepared
            if (params.loading) {
                log.warn(`${href}: loading has no effect on a frontmatter image, ignored: ${src}`)
            }
            try {
                const image = await generator.generate(prepared.file, {
                    ...options,
                    ...params.options,
                }, placeholder)
                const entry = pictureData(image, {
                    outputPath: config.output_path,
                    sizes: sizesFor(params, config.sizes),
                })
                if (config.og) {
                    entry.og = await ogImage(generator, prepared.file, config, params)
                }
                return entry
            } catch (err) {
                log.warn(`${href}: could not process frontmatter ${key} ${src} (${err.message})`)
                return null
            }
        }

        const [rewritten, frontmatter] = await Promise.all([
            rewriteHtml(page.content, {
                handle,
                outputPath: config.output_path,
                sizes: config.sizes,
                eagerFirst: config.eager_first,
                figure: config.figure,
            }),
            frontmatterImages(page.meta, {
                keys: config.frontmatter_keys,
                prepare: prepareFrontmatter,
            }),
        ])
        images += rewritten.count + frontmatter.count

        const changed = rewritten.html !== page.content || frontmatter.meta !== page.meta
        result.push(
            changed ? { ...page, content: rewritten.html, meta: frontmatter.meta } : page,
        )
    }

    if (images > 0) {
        const placeholders = config.placeholder === 'none'
            ? ''
            : `, ${generator.placeholders} placeholder(s) computed`
        log.info(`${images} image(s), ${generator.encoded} variant(s) encoded${placeholders}`)
    }
    return { pagesData: result, build: { config, cache, generator } }
}
