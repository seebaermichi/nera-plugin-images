# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2027-01-01

### Changed

-   The HTML is read and written with `parse5`, through `@nera-static/plugin-utils/dom` (`^1.20.0`), instead of `cheerio`, whose current release depends on a vulnerable `domutils`. The output is unchanged, except that `<` and `>` in attribute values are written as `&lt;` and `&gt;`, which browsers read the same way.

## [1.1.0] - 2026-12-01

### Added

-   The package ships `config/images.yaml` with every key and its default (`concurrency` commented out, since its default depends on the machine), as documentation to copy from.

### Changed

-   Requires Node.js 22.12.0 or later (was 20.18.1), the real floor of `@nera-static/core` and of the toolchain.
-   The generic helpers come from `@nera-static/plugin-utils` 1.10.0 (config reader, logger, core guard, `isPlainObject`, URL helpers) instead of local copies, so config warnings read like every other Nera plugin's.
-   The core guard is the shared one: a core whose version cannot be determined no longer prints a warning and the build goes on, a prerelease of 4.13.0 (`4.13.0-beta`) now counts as older than 4.13.0 and is refused, and the error reads `plugin-images: @nera-static/core <version> is too old; it needs >= 4.13.0 (the getAssets hook). Update with …`.
-   The build summary goes through the shared logger: `ℹ️ plugin-images: 2 image(s), 6 variant(s) encoded` instead of `🖼️  plugin-images: …`.
-   README follows the outline of every Nera plugin, with new sections Usage, Template Publishing, Styling (the `<picture>`/`<figure>` markup), Generated Output and Warnings.

### Fixed

-   A key named like an `Object.prototype` member (`constructor:`, `toString:`) in `config/images.yaml` is reported as unknown and ignored; before, it passed without a warning and landed in the config.
-   A page whose own frontmatter sets `images:` to a date (`images: 2026-10-01`, which YAML reads as a `Date`) is no longer treated as a mapping that `meta.images` merges into: like any other non-mapping `images:`, it is left alone with a warning.
-   An image cache `manifest.json` whose `entries` is a list is treated as broken and the cache starts empty, instead of being read as valid.

## [1.0.3] - 2026-11-18

### Changed

-   README "Cache and CI": the GitHub Actions snippet's cache key also covers `pages/**` and `package-lock.json`, so variants that pages or an npm theme ask for are saved too, and the section says that the deploy workflow of `nera publish` (`@nera-static/nera` 1.22.0) already caches `.nera-cache`.

## [1.0.2] - 2026-10-11

### Changed

-   README shows the Test workflow and npm version badges under the title, like every other Nera package.

## [1.0.1] - 2026-10-09

### Fixed

-   README: a missing `alt` is reported by `nera check` (output rule
    `a11y-img-alt`), not by `nera validate`; the CI cache snippet uses
    `actions/cache@v6`; the `og:image` snippet says that `app.origin` comes
    from the `origin` key in `config/app.yaml`

## [1.0.0] - 2026-10-09

### Added

-   First release. Requires `@nera-static/core` 4.13.0 or later (the
    `getAssets` hook) and Node.js 20.18.1 or later
-   `getMetaData` rewrites every local raster image in the
    rendered pages to `<picture>` markup with AVIF/WebP `<source>`s, a
    `srcset`/`sizes` fallback `<img>` with intrinsic `width`/`height`, and
    lazy loading (the first image on a page eager, with
    `fetchpriority="high"`). `getAssets` (core >= 4.13.0) prunes the cache and
    hands the variants to core for `public/<output_path>`. The build fails
    with a clear message when core is too old to call `getAssets`. Core's
    version is read from the site first, so a symlinked plugin (`npm link`,
    an install by path) cannot hide the site's older core behind its own
    development copy
-   Encoding with sharp: EXIF orientation applied, all metadata (EXIF, GPS,
    ICC) stripped, colours converted to sRGB, widths never upscaled. Variants
    are cached in `.nera-cache/images/` (config `cache_dir`) with stable,
    content-hashed file names, so a warm build encodes nothing; variants no
    longer used are pruned (`prune: true`). Encodes run in parallel, bounded
    by `concurrency`
-   Per-image options as query parameters on the image URL
    (`![alt](/images/a.jpg?w=800&ratio=16:9)`): `w`, `h`, `ratio`, `fit`,
    `focus` (percent or `attention`/`entropy`), `q`, `formats`, `sizes`,
    `loading` and `skip`. Recognized parameters never reach the emitted URLs;
    unknown or invalid ones warn with the page and the URL and fall back to
    the defaults. `?w` also derives the default `sizes`
-   Captions: `![alt](src "Caption")` alone in its paragraph becomes
    `<figure class="nera-image">` with
    `<figcaption class="nera-image__caption">`, replacing the paragraph
    (config `figure: title`, the default; `figure: false` disables it)
-   Frontmatter images: for every key in `frontmatter_keys` (default
    `[image]`) holding a local image path, `meta.images.<key>` carries the
    precomputed `src`, `srcset`, `sizes`, `width`, `height`, `type` and the
    modern-format `sources`, plus `og` (one JPEG at the `og` preset,
    1200×630 cover by default; `og: false` disables it). The original
    `meta.<key>` string is never modified. Query parameters work on the
    frontmatter path as on a Markdown image
-   The `+picture(meta.images.image, { alt, class, sizes, loading })` Pug
    mixin (`views/picture.pug`), published to
    `views/vendor/plugin-images/` with `npm run publish-template` or the
    `nera-images` bin
-   Placeholders (config `placeholder: none | color | blur`, default
    `none`): `color` sets the image's dominant colour as
    `style="background-color:#rrggbb"`, `blur` a 16 px wide WebP as an
    inline `background-image`. Both apply to the content pass and to
    `meta.images.<key>` (`color`/`blur`, rendered by the mixin), are computed
    from the region the variants show, and are cached in the manifest. Images
    that are not fully opaque get none. Inline styles need `'unsafe-inline'`
    in a strict CSP's `style-src`
-   README: installation, before/after markup, configuration reference,
    query parameters, captions, frontmatter images and the mixin, `og:image`,
    placeholders and CSP, keeping originals off the server with
    `.neraignore`, and caching `.nera-cache` in CI
