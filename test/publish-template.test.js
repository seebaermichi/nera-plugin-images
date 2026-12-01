import path from 'node:path'
import { publishTemplateSuite } from '@nera-static/test-utils'

// `npm run publish-template` / the `nera-images` bin copy the mixin into the
// site's views/vendor/plugin-images/, via publishTemplates from plugin-utils:
// published, kept without --force, replaced with it, refused outside a Nera
// project, and published into theme/ on a themed site.

publishTemplateSuite({
    root: path.resolve(import.meta.dirname, '..'),
    pluginName: 'plugin-images',
    templates: ['picture.pug'],
})
