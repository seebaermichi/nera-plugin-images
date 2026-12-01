import { neraConfig } from '@nera-static/test-utils/vitest'

// sharp encodes (AVIF especially) take seconds; under the full parallel suite
// they outgrow vitest's 5 s default, which made the pre-push hook flaky.
export default neraConfig({ testTimeout: 30000 })
