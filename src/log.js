import { createLogger } from '@nera-static/plugin-utils/log'

/**
 * The plugin's one logger: `log.warn` prints `⚠️ plugin-images: <msg>`, `log.info`
 * (the build summary) prints `ℹ️ plugin-images: <msg>`.
 */
export const log = createLogger('plugin-images')
