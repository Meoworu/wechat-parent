import { tencentWeather } from './agent/tencent-weather'
import { manual, failure, type Commands, type Input } from '@orange/contracts'
import { identity, service, ensure } from './core/cloudbase'
import { database, platform } from './core/sdk'
export async function main<K extends keyof Commands>(event: {
  action: K
  input: Input<K>
  scope?: { actorId: string; familyId: string; membershipGeneration: number }
}) {
  try {
    const sdk = platform(),
      user = identity(sdk.getWXContext())
    const { action, input, scope } = event
    if (input && 'familyId' in input && action !== 'family.select') ensure(scope)
    const bus = service(
      database(sdk),
      user,
      Date.now,
      {
        ...manual,
        weather:
          process.env.ORANGE_WEATHER === 'approved' && process.env.ORANGE_WEATHER_KEY
            ? tencentWeather
            : undefined
      },
      scope,
      process.env.ORANGE_THING_FIELD ? process.env.ORANGE_ONCE_TEMPLATE : undefined
    )
    return { ok: true, data: await bus.call(action, input) }
  } catch (error) {
    return failure(error)
  }
}
