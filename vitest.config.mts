import { defineConfig } from 'vitest/config'

const integration = {
  'family-schedule': ['tests/integration/*.test.ts'],
  'family-agent': ['tests/integration/agent-*.test.ts'],
  'share-task': ['tests/integration/handoff/**/*.test.ts']
}
const suite = process.env.CLOUD_TEST as keyof typeof integration | undefined
export default defineConfig({
  resolve: { alias: { '@orange/family-agent': new URL('./packages/family-agent/src/index.ts',import.meta.url).pathname } },
  test: {
    include: suite ? integration[suite] : ['tests/activity-invitation/**/*.test.ts','tests/integration/activity-*.test.ts','tests/chat-to-cards/**/*.test.ts','tests/integration/chat-*.test.ts','tests/integration/handoff/**/*.test.ts','tests/{family-schedule,family-agent,share-task}/**/*.test.ts','tests/integration/ai-source.test.ts','tests/integration/schedule-cloud.test.ts','tests/integration/claims.test.ts','tests/integration/family-access.test.ts','tests/integration/agent-*.test.ts'],
    exclude: suite === 'family-schedule' ? ['tests/integration/activity-*.test.ts','tests/integration/chat-*.test.ts','tests/integration/agent-*.test.ts','tests/integration/claims.test.ts'] : []
  }
})
