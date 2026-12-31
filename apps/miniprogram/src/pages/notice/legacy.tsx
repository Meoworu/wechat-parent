import { useContext, useState } from 'react'
import { useRouter } from '@tarojs/taro'
import {View} from '@tarojs/components'
import { activityGroups,pending,type Activity } from '@orange/contracts'
import { NoticeInput } from '../../components/NoticeInput'
import { Sheet } from '../../components/Sheet'
import { parseNotification, noticeExample, today } from '../../services'
import { SessionContext } from '../../services/session'
import { startReview } from '../../services/review'

export default function NoticePage() {
  const { session } = useContext(SessionContext)
  const { sample } = useRouter().params
  const [hint, setHint] = useState('粘贴通知，核对后再用')
  const [choices,choose]=useState<Activity[]>([])
  return <Sheet title="整理通知" headline="整理通知" note={hint}>
    {choices.length>0&&<View className="sheet">
      <View className="section">先核对哪一场？</View>
      {choices.map(({notice,hints},i)=><View className="link choice" key={i} onClick={()=>startReview(notice,hints)}>{notice.title} · {activityGroups(notice.title,notice.items).length} 件</View>)}
    </View>}
    <NoticeInput initial={noticeExample(sample)} onManual={() => startReview({ title: '班级清单', items: [] })}
      onParse={async (text, correction, photo, path) => {
        const date = today()
        if (!session || !date) throw Error()
        choose([])
        const {activities} = await parseNotification({ text, correction, photo, date, timezone: session.timezone },path)
        if(activities.length>1){choose(activities);setHint('整理出 '+activities.length+' 场活动');return}
        const {notice,hints}=activities[0]
        const missing = notice.items.map(pending).filter(Boolean)
        setHint(missing.length ? missing[0] + '待确认' : '已整理 ' + activityGroups(notice.title,notice.items).length + ' 件')
        await startReview(notice,hints)
      }} />
  </Sheet>
}
