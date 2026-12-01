import os from 'node:os'
import { createConfigReader, loadPluginConfig } from '@nera-static/plugin-utils/config'
import { isPlainObject, isText } from '@nera-static/plugin-utils/values'
import { log } from './log.js'

// `config/images.yaml` is optional and every key has a default. The readers of
// @nera-static/plugin-utils/config merge the file over defaults() key by key; a
// key with a bad value warns and keeps its default rather than failing the
// build: a typo in an image config must not take the site down.

/** The config file's name in the site's config folder, without `.yaml`. */
export const CONFIG_NAME = 'images'

/** The config file as the site owner knows it, the prefix of every config warning. */
export const CONFIG_FILE = `config/${CONFIG_NAME}.yaml`

export const MODERN_FORMATS = ['avif', 'webp']
export const QUALITY_FORMATS = ['avif', 'webp', 'jpeg', 'png']
export const FITS = ['cover', 'contain', 'inside']
export const PLACEHOLDERS = ['none', 'color', 'blur']

export function defaultConcurrency() {
    return Math.max(1, os.availableParallelism() - 1)
}

/** The full default config, a fresh copy on every call. */
export function defaults() {
    return {
        formats: ['avif', 'webp'],
        widths: [480, 800, 1200, 1600],
        sizes: '100vw',
        quality: { avif: 50, webp: 75, jpeg: 78, png: 80 },
        eager_first: true,
        figure: 'title',
        frontmatter_keys: ['image'],
        og: { width: 1200, height: 630, fit: 'cover' },
        placeholder: 'none',
        output_path: '/_img',
        cache_dir: '.nera-cache/images',
        prune: true,
        // Depends on the machine, which is why the shipped config/images.yaml
        // lists it commented out.
        concurrency: defaultConcurrency(),
    }
}

const isPositiveInt = (value) => Number.isInteger(value) && value > 0

const isQuality = (value) => Number.isInteger(value) && value >= 1 && value <= 100

function readFormats(value, current, reader) {
    if (!Array.isArray(value)) return reader.bad('formats', value, current)

    const formats = []
    for (const format of value) {
        if (!MODERN_FORMATS.includes(format)) {
            reader.warn(
                `ignoring unknown format ${reader.show(format)} (supported: ${MODERN_FORMATS.join(', ')})`,
            )
        } else if (!formats.includes(format)) {
            formats.push(format)
        }
    }
    // An explicit `[]` is valid: plain `<img>` with srcset, no `<source>`.
    return formats
}

function readWidths(value, current, reader) {
    if (!Array.isArray(value) || value.length === 0) {
        return reader.bad('widths', value, current)
    }
    const widths = value.filter(isPositiveInt)
    if (widths.length === 0) return reader.bad('widths', value, current)
    if (widths.length !== value.length) {
        reader.warn(`ignoring widths that are not positive integers in ${reader.show(value)}`)
    }

    return [...new Set(widths)].sort((a, b) => a - b)
}

function readQuality(value, current, reader) {
    if (!isPlainObject(value)) return reader.bad('quality', value, current)

    const quality = { ...current }
    for (const [format, q] of Object.entries(value)) {
        if (!QUALITY_FORMATS.includes(format)) {
            reader.warn(`ignoring quality for unknown format ${reader.show(format)}`)
        } else if (!isQuality(q)) {
            quality[format] = reader.bad(`quality.${format}`, q, current[format])
        } else {
            quality[format] = q
        }
    }
    return quality
}

function readOg(value, current, reader) {
    if (value === false) return false
    if (!isPlainObject(value)) return reader.bad('og', value, current)

    const og = { ...current }
    for (const key of ['width', 'height']) {
        if (value[key] === undefined) continue
        og[key] = isPositiveInt(value[key])
            ? value[key]
            : reader.bad(`og.${key}`, value[key], current[key])
    }
    if (value.fit !== undefined) {
        og.fit = FITS.includes(value.fit)
            ? value.fit
            : reader.bad('og.fit', value.fit, current.fit)
    }
    return og
}

// `/_img`, `_img/`, `/a/b/` → `/_img`, `/a/b`. A root-absolute URL path
// without a trailing slash, so `${output_path}/${file}` is always right.
function readOutputPath(value, current, reader) {
    if (typeof value !== 'string') return reader.bad('output_path', value, current)

    const segments = value.split('/').filter(Boolean)
    if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
        return reader.bad('output_path', value, current)
    }
    return `/${segments.join('/')}`
}

// A trimmed non-blank string, else the default with a warning.
const readText = (key) => (value, current, reader) =>
    isText(value) ? value.trim() : reader.bad(key, value, current)

const readBoolean = (key) => (value, current, reader) =>
    typeof value === 'boolean' ? value : reader.bad(key, value, current)

const READERS = {
    formats: readFormats,
    widths: readWidths,
    quality: readQuality,
    og: readOg,
    output_path: readOutputPath,
    cache_dir: readText('cache_dir'),
    sizes: readText('sizes'),
    eager_first: readBoolean('eager_first'),
    prune: readBoolean('prune'),
    figure: (value, current, reader) =>
        value === 'title' || value === false ? value : reader.bad('figure', value, current),
    frontmatter_keys: (value, current, reader) =>
        Array.isArray(value) && value.every((k) => typeof k === 'string' && k !== '')
            ? [...new Set(value)]
            : reader.bad('frontmatter_keys', value, current),
    placeholder: (value, current, reader) =>
        PLACEHOLDERS.includes(value) ? value : reader.bad('placeholder', value, current),
    concurrency: (value, current, reader) =>
        isPositiveInt(value) ? value : reader.bad('concurrency', value, current),
}

/**
 * Merge a raw config object over the defaults, key by key, with validation.
 * Pure apart from warnings; `normalizeConfig({})` is the full default config.
 *
 * @param {unknown} raw parsed `config/images.yaml` (`{}` when it is missing)
 * @param {{ warn?: (message: string) => void }} [options] where warnings go
 *     (default the plugin's logger)
 * @returns {ReturnType<typeof defaults>} complete, validated config
 */
export function normalizeConfig(raw, { warn = log.warn } = {}) {
    // A reader per call: the `concurrency` default depends on the machine.
    return createConfigReader({ file: CONFIG_FILE, defaults: defaults(), readers: READERS, warn })
        .normalize(raw)
}

/**
 * Read and normalize the site's `config/images.yaml`. Called inside the hook,
 * not at module scope, so each build (and each test) sees the current file.
 *
 * @param {{ cwd?: string, app?: object, warn?: (message: string) => void }} [options]
 *     `app.folders.config` is honoured when set, like the rest of the pipeline
 * @returns {ReturnType<typeof defaults>} complete, validated config
 */
export function loadConfig({ cwd = process.cwd(), app, warn } = {}) {
    return normalizeConfig(loadPluginConfig(CONFIG_NAME, { cwd, app }), { warn })
}
