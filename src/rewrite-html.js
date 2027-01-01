import {
    attributesOf, childNodesOf, closestElement, createElement, elementsIn, getAttribute, parseFragment, removeAttribute,
    replaceNode, serializeFragment, setAttribute,
} from '@nera-static/plugin-utils/dom'
import { MIME_TYPES } from './transform.js'

// The content pass: every `<img>` in a page's rendered HTML
// that the plugin may process is handed to a callback, and the image it
// describes replaces the `<img>` as `<picture>` markup. Which file a URL means
// and how its variants are produced is the callback's business; this module
// only decides which elements to touch and what the output looks like.

// Attributes the plugin computes itself. An author's own value for these is
// replaced (width/height always reflect the emitted variant).
const OWNED = new Set(['src', 'srcset', 'sizes', 'width', 'height'])

// Loading hints. An author's explicit value wins (decided 2026-10-09); the
// plugin fills in only what is missing, consistent with the mode in effect.
const LOADING_HINTS = new Set(['loading', 'decoding', 'fetchpriority'])

const SKIP_ATTR = 'data-nera-skip'

const EAGER = { loading: 'eager', fetchpriority: 'high' }
const LAZY = { loading: 'lazy', decoding: 'async' }

/**
 * Join a cache file name onto the public output path (`/_img` + name).
 */
export function publicUrl(outputPath, file) {
    return `${outputPath}/${file}`
}

function srcsetOf(variants, outputPath) {
    return variants
        .map((variant) => `${publicUrl(outputPath, variant.file)} ${variant.width}w`)
        .join(', ')
}

/**
 * Group planned variants by format, keeping `planVariants`' order: modern
 * formats first in `formats` order, the `<img>` fallback last, each ascending
 * by width. A WebP source with `formats: [avif, webp]` therefore yields
 * one modern group, not two: its WebP set *is* the fallback.
 */
function groupByFormat(variants) {
    const groups = new Map()
    for (const variant of variants) {
        if (!groups.has(variant.format)) groups.set(variant.format, [])
        groups.get(variant.format).push(variant)
    }
    return [...groups].map(([format, list]) => ({
        format,
        variants: [...list].sort((a, b) => a.width - b.width),
    }))
}

/**
 * The inline style of a placeholder, or `''` without one:
 * `background-color` for `color`, the data URI as a covering
 * `background-image` for `blur`.
 *
 * @param {{ color?: string, blur?: string }} image
 */
export function placeholderStyle({ color, blur }) {
    if (blur) return `background-image:url(${blur});background-size:cover`
    if (color) return `background-color:${color}`
    return ''
}

/**
 * The attributes of the new `<img>`, in a fixed order (the same input always
 * gives the same bytes): the computed ones first, then the author's own in
 * their original order, then the loading hints.
 *
 * A placeholder adds `style` right after `height`; an author's own `style` is
 * appended to it there, so the author's declarations still win.
 *
 * @param {object} original the original `<img>`'s attributes
 * @param {object} image `{ src, srcset, sizes, width, height, color?, blur? }`
 * @param {boolean} eager whether this is the page's eager image
 */
export function imgAttributes(original, image, eager) {
    const attrs = {
        src: image.src,
        srcset: image.srcset,
        sizes: image.sizes,
        width: String(image.width),
        height: String(image.height),
    }
    const placeholder = placeholderStyle(image)
    if (placeholder) {
        const own = original.style?.trim().replace(/;$/, '')
        attrs.style = own ? `${placeholder};${own}` : placeholder
    }
    for (const [name, value] of Object.entries(original)) {
        if (OWNED.has(name) || LOADING_HINTS.has(name) || name === SKIP_ATTR) continue
        if (name === 'style' && placeholder) continue
        attrs[name] = value
    }

    // An author's `loading` decides the mode; otherwise the plugin's choice.
    const authorLoading = original.loading?.toLowerCase()
    const mode = authorLoading === 'eager' || authorLoading === 'lazy'
        ? (authorLoading === 'eager' ? EAGER : LAZY)
        : (eager ? EAGER : LAZY)
    for (const name of ['loading', 'decoding', 'fetchpriority']) {
        if (original[name] !== undefined) attrs[name] = original[name]
        else if (mode[name] !== undefined) attrs[name] = mode[name]
    }
    return attrs
}

/**
 * The data behind one image's markup: the fallback `<img>` (`src`, `srcset`,
 * `sizes`, `width`, `height`, `type`) and one `{ type, srcset }` per modern
 * format, in `formats` order. The content pass builds its `<picture>` from it,
 * and the frontmatter pass hands it to templates as `meta.images.<key>`,
 * so both always describe the same files the same way. A placeholder
 * comes along as `color` or `blur` when the image has one.
 *
 * @param {{ variants: object[], width: number, height: number }} image
 *     what `generate` returned (variants carry their cache `file`)
 * @param {{ outputPath: string, sizes: string }} options
 */
export function pictureData(image, { outputPath, sizes }) {
    const groups = groupByFormat(image.variants)
    const fallback = groups[groups.length - 1]
    const largest = fallback.variants[fallback.variants.length - 1]

    const data = {
        src: publicUrl(outputPath, largest.file),
        srcset: srcsetOf(fallback.variants, outputPath),
        sizes,
        width: image.width,
        height: image.height,
        type: MIME_TYPES[fallback.format],
        sources: groups.slice(0, -1).map((group) => ({
            type: MIME_TYPES[group.format],
            srcset: srcsetOf(group.variants, outputPath),
        })),
    }
    if (image.color) data.color = image.color
    if (image.blur) data.blur = image.blur
    return data
}

/**
 * Build the replacement for one `<img>`.
 *
 * With at least one modern format, a `<picture>` with one `<source>` per
 * modern format and the fallback `<img>`; with none (`formats: []`), the
 * `<img>` alone, still with `srcset`.
 *
 * @param {object} original the original `<img>`'s attributes
 * @param {{ variants: object[], width: number, height: number }} image
 *     what `generate` returned (variants carry their cache `file`)
 * @param {{ outputPath: string, sizes: string, eager: boolean }} options
 */
export function buildPicture(original, image, { outputPath, sizes, eager }) {
    const data = pictureData(image, { outputPath, sizes })
    const img = createElement('img', imgAttributes(original, data, eager))
    if (data.sources.length === 0) return img

    const sources = data.sources.map(({ type, srcset }) => createElement('source', { type, srcset, sizes }))
    return createElement('picture', {}, [...sources, img])
}

const CAPTION_ATTR = 'title'

/**
 * The `<p>` an image may turn into a `<figure>`: its parent paragraph,
 * when the image is that paragraph's only content (whitespace aside) and the
 * paragraph carries no attributes of its own. markdown-it wraps a lone
 * image in a bare `<p>`, and `<figure>` inside `<p>` is invalid HTML, so the
 * figure replaces the paragraph. Anywhere else (inline with text, inside a
 * link, in raw HTML) the context may not allow a `<figure>`, so there is none.
 *
 * @returns {object|null} a parse5 node
 */
function figureSlot(node) {
    const parent = node.parentNode
    if (parent.tagName !== 'p' || parent.attrs.length > 0) return null
    const alone = childNodesOf(parent).every((child) =>
        child === node || (child.nodeName === '#text' && child.value.trim() === ''),
    )
    return alone ? parent : null
}

/**
 * Rewrite every processable `<img>` in `html`.
 *
 * Left untouched: an `<img>` inside `<picture>`, one with a `srcset`
 * already set, and one carrying `data-nera-skip` (the attribute itself is
 * removed). Everything else is offered to `handle(src)`, which answers with
 *
 * - `null`: leave the `<img>` as it is (external, SVG, missing file, encode
 *   error: the callback decides and warns);
 * - `{ src }`: leave it in place, but with this `src` (`?skip`, whose
 *   parameters are stripped);
 * - `{ image, sizes?, loading? }`: the generated image, with this image's
 *   `sizes` (default: `options.sizes`) and an explicit `loading` (`?loading`,
 *   which overrides the author's attribute and the eager-first choice).
 *
 * The first image actually rewritten on the page is the eager one when
 * `eagerFirst` is set (decided 2026-10-09: an untouched SVG or external
 * image before it does not count).
 *
 * With `figure: 'title'`, a rewritten image with a non-empty `title` that is
 * alone in its paragraph becomes `figure.nera-image` with the title as
 * `figcaption.nera-image__caption`, and the `title` attribute is dropped.
 * Otherwise the title stays on the `<img>`.
 *
 * Images are generated concurrently; the markup is assembled afterwards in
 * document order, so the result does not depend on encode timing.
 *
 * @param {string} html a page's rendered content
 * @param {object} options
 * @param {(src: string) => Promise<object|null>} options.handle
 * @param {string} options.outputPath public URL path, e.g. `/_img`
 * @param {string} options.sizes default `sizes`
 * @param {boolean} options.eagerFirst
 * @param {'title'|false} [options.figure]
 * @returns {Promise<{ html: string, count: number }>} `html` is the input
 *     unchanged (same string) when nothing was touched
 */
export async function rewriteHtml(html, { handle, outputPath, sizes, eagerFirst, figure = false }) {
    if (typeof html !== 'string' || !/<img\b/i.test(html)) {
        return { html, count: 0 }
    }

    const fragment = parseFragment(html)
    let changed = false
    const candidates = []

    for (const node of elementsIn(fragment).filter((element) => element.tagName === 'img')) {
        if (getAttribute(node, SKIP_ATTR) !== undefined) {
            removeAttribute(node, SKIP_ATTR)
            changed = true
            continue
        }
        if (closestElement(node, (element) => element.tagName === 'picture')) continue
        if (getAttribute(node, 'srcset') !== undefined) continue
        candidates.push(node)
    }

    const results = await Promise.all(candidates.map((node) => handle(getAttribute(node, 'src') ?? '')))

    let count = 0
    candidates.forEach((node, i) => {
        const result = results[i]
        if (!result) return

        if (!result.image) {
            if (result.src !== getAttribute(node, 'src')) {
                setAttribute(node, 'src', result.src)
                changed = true
            }
            return
        }

        const original = attributesOf(node)
        if (result.loading) original.loading = result.loading

        const title = original[CAPTION_ATTR]
        const slot = figure === 'title' && title && title.trim() !== '' ? figureSlot(node) : null
        if (slot) delete original[CAPTION_ATTR]

        const eager = eagerFirst && count === 0
        const picture = buildPicture(original, result.image, {
            outputPath,
            sizes: result.sizes || sizes,
            eager,
        })

        if (slot) {
            const caption = createElement('figcaption', { class: 'nera-image__caption' }, [title])
            replaceNode(slot, [createElement('figure', { class: 'nera-image' }, [picture, caption])])
        } else {
            replaceNode(node, [picture])
        }
        count++
        changed = true
    })

    // Re-serializing can normalize unrelated markup (entities, quoting), so a
    // page without a rewritten image keeps its exact original string.
    return { html: changed ? serializeFragment(fragment) : html, count }
}
