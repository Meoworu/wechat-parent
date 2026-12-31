import { Face } from '../../components/Avatar'
import { View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { rangeKey, type Range } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { bus } from '../../services'
import { describeRange, useMemory } from '../../services/agent'

export default function MemoryPage() {
  const { current, write, notice, error, refresh } = useMemory()
  if (!current)
    return (
      <Sheet title="分工记忆">
        <View className="sheet inline-error" onClick={refresh}>
          {error}
        </View>
      </Sheet>
    )
  const { memory, roster } = current
  const person = (id?: string) => roster.caregivers.find((p) => p.caregiverId === id)
  const scopes = new Map<string, Range>()
  for (const entry of [...memory.policies, ...memory.records]) scopes.set(rangeKey(entry.scope), entry.scope)
  async function forget(scope?: Range) {
    const confirm = await Taro.showModal({
      title: scope ? '忘记这条习惯？' : '清除全部分工记忆？',
      content:
        (scope ? '删除这条记录范围内的历史、规则和自动权限。' : '删除全家分工历史、准备偏好与规则，关闭自动分工。') +
        '保留家人、待办、打卡进度和个人不可用时段。新安排可以重新学习。',
      confirmColor: '#A13828',
      confirmText: scope ? '忘记' : '清除'
    })
    if (confirm.confirm) await write((x) => bus.call('memory.forget', { ...x, scope }), '已清除，待办不变')
  }
  return (
    <Sheet title="分工记忆">
      <View className="sheet">
        <View className="section">小橘子记得</View>
        <View className="hint">优先用我家设置，再看近 30 天同类安排。接送只选了人，不算确认。</View>
        {!!memory.preferences?.length&&<View className="section">孩子的准备偏好</View>}
        {memory.preferences?.map(p=><View key={p.childId+p.scene+p.action} className="line-actions">
          <View>{roster.children.find(c=>c.childId===p.childId)?.nickname} · {({outing:'出游',swimming:'游泳',exam:'考试',sports:'运动会',meeting:'家长会',other:'其他'})[p.scene]} · {p.title}</View>
          {memory.canManage&&<View className="link danger" onClick={()=>write(x=>bus.call('preparation.preference',{...x,...p,title:null}),'已忘记偏好')}>忘记</View>}
        </View>)}
        {!scopes.size && (
          <View className="hint">还没有分工记录。下次填好孩子、时间和人选，就能从第一件开始记。</View>
        )}
        {Array.from(scopes).map(([key, scope]) => {
          const rule = memory.policies.find((p) => rangeKey(p.scope) === key)
          const rows = memory.records
            .filter((r) => rangeKey(r.scope) === key)
            .sort((a, b) => b.observedAt - a.observedAt)
          const child = roster.children.find((c) => c.childId === scope.childId)
          return (
            <View key={key}>
              <View className="section content-title">
                <Face person={child} />
                {child?.nickname} · {describeRange(scope)}
              </View>
              {rule && (
                <View className="hint">
                  <Face person={person(rule.caregiverId)} size="tiny" />
                  我家设置 ·{' '}
                  {rule.mode === 'habit'
                    ? '连续 3 次后自动填写'
                    : (rule.mode === 'fixed' ? '自动填写' : '优先建议') + person(rule.caregiverId)?.label}
                  {rule.mode !== 'suggest' && !memory.autoEnabled ? '（已停用）' : ''}
                </View>
              )}
              {rows.map((row) => (
                <View key={row.taskId} className="line-actions">
                  <View>
                    {new Date(row.observedAt + 8 * 3600000).toISOString().slice(5, 10).replace('-', '/')} ·{' '}
                    <Face person={person(row.caregiverId)} size="tiny" />
                    {person(row.caregiverId)?.label} · {row.confirmed ? '已确认' : '选过'}
                  </View>
                  {row.canCorrect && (
                    <View
                      className="link correct"
                      aria-role="button"
                      onClick={async () => {
                        if (
                          (
                            await Taro.showModal({
                              title: '这条记错了？',
                              content: '只删除这次分工依据，已有待办不变。',
                              confirmColor: '#A13828',
                              confirmText: '删除'
                            })
                          ).confirm
                        )
                          await write(
                            (x) => bus.call('memory.correct', { ...x, taskId: row.taskId }),
                            '已纠正'
                          )
                      }}
                    >
                      纠正
                    </View>
                  )}
                </View>
              ))}
              {memory.canManage && (
                <View className="link danger" aria-role="button" onClick={() => forget(scope)}>
                  忘记这条习惯
                </View>
              )}
            </View>
          )
        })}
        {memory.canManage && (
          <>
            <View className="section">记忆管理</View>
            <View className="hint">暂停期间不记新安排，恢复后也不会补记。已有规则仍可用。</View>
            <View
              className="link pause"
              aria-role="button"
              onClick={() =>
                write((x) => bus.call('settings.update', { ...x, learningPaused: !memory.learningPaused }))
              }
            >
              {memory.learningPaused ? '恢复学习' : '暂停学习'}
            </View>
            {memory.autoEnabled && (
              <View
                className="link"
                onClick={() => write((x) => bus.call('settings.update', { ...x, autoEnabled: false }))}
              >
                停用自动分工
              </View>
            )}
            <View className="link danger" aria-role="button" onClick={() => forget()}>
              清除全部分工记忆
            </View>
          </>
        )}
        <View className="link choice" onClick={() => Taro.navigateTo({ url: '/pages/family/policy' })}>
          分工设置与我的时段
        </View>
        {(error || notice) && (
          <View className="dock">
            <View className={error ? 'problem' : 'hint'} onClick={refresh}>
              {error || notice}
            </View>
          </View>
        )}
      </View>
    </Sheet>
  )
}
