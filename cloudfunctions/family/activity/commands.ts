import { status, join } from './links'
import { changePreview, confirm } from './change'
import type { Handlers } from '@orange/contracts'
import { getActivity, response, type Env } from './model'
import { preview, publish } from './publish'
import { reply } from './response'
import { projectActivity } from './state'
import { mine, summary } from './summary'
export function handlers(e: Env): Partial<Handlers> {
  return {
    'activity.open': (x) =>
      e.db.run(async (tx) => {
        const a = await getActivity(e, tx, x)
        const view = projectActivity(a, await response(e, tx, a.activityId), e.actorId, e.now())
        if (!e.enabled)
          view.allowedActions = view.allowedActions.filter((k) => k === 'summary' || k === 'cancel')
        return view
      }),
    'activity.preview': (x) => preview(e, x),
    'activity.publish': (x) => publish(e, x),
    'activity.reply': (x) => reply(e, x),
    'activity.summary': (x) => summary(e, x),
    'activity.status': (x) => status(e, x),
    'activity.join': (x) => join(e, x),
    'activity.unlink': (x) => join(e, x),
    'activity.changePreview': (x) => changePreview(e, x),
    'activity.confirmChange': (x) => confirm(e, x, false),
    'activity.cancel': (x) => confirm(e, x, true),
    'activity.mine': (x) => mine(e, x)
  }
}
