import { ActionIcon } from '../../components/ActionIcon'
import { useContext, useEffect, useRef, useState } from 'react'
import Taro, { useRouter, useShareAppMessage, useDidShow } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { CommandError, type Preview } from '@orange/contracts'
import { Sheet } from '../../components/Sheet'
import { PublicItems } from '../../components/PublicItems'
import { goBack } from '../../components/PageHeader'
import { bus, confirmTransfer, shareHint } from '../../services'
import { aiHandoff } from '../../services/ai-handoff'
import { SessionContext } from '../../services/session'
import { newId } from '../../services/write'
import { classCard as cover, privateMenu, safeCard } from '../../services/share'

export default function PreviewPage() {
  const { source, version, publicationId } = useRouter().params
  const { session } = useContext(SessionContext)
  const [generation] = useState(aiHandoff.generation)
  const familyId = generation === aiHandoff.generation ? session?.familyId : undefined
  const expectedVersion = Number(version)
  const [preview, set] = useState<Preview>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const activation = useRef(newId())
  const published = useRef(false)
  const [link, ready] = useState<string>()
  useEffect(() => {
    if (!familyId || !source) return
    let active = true
    let ref: string | undefined
    const cancel = (previewRef: string) =>
      bus
        .call('class.cancel', { familyId, expectedVersion, previewRef, operationId: newId() })
        .catch(() => {})
    if (publicationId) {
      void (async () => {
        let cursor: string | undefined
        do {
          const page = await bus.call('class.publications', { familyId, cursor })
          if (!active) return
          const found = page.rows.find(
            (r) =>
              r.publicationId === publicationId &&
              r.sourceId === source &&
              r.sourceRevision === expectedVersion
          )
          if (found) {
            const { list } = await bus.call('class.open', { classRef: found.classRef })
            if (active) {
              published.current = true
              set({ list, previewRef: found.classRef })
              ready(found.classRef)
            }
            return
          }
          cursor = page.nextCursor
        } while (cursor)
        throw Error()
      })().catch(() => {
        if (active) warn('暂时无法重发，请重新查看发布记录。')
      })
      return () => {
        active = false
      }
    }
    bus
      .call('class.preview', {
        familyId,
        sourceId: source,
        expectedVersion,
        operationId: newId(),
        disclosureVersion: 1
      })
      .then(
        (value) => {
          ref = value.previewRef
          if (active) set(value)
          else cancel(ref)
        },
        (e) =>
          warn(
            e instanceof CommandError && e.code === 'REVIEW_REQUIRED'
              ? '标题或事项可能含有家庭称呼或联系方式，请修改或排除后再预览。'
              : '暂时无法预览，请返回重试'
          )
      )
    return () => {
      active = false
      if (ref && !published.current) cancel(ref)
    }
  }, [source, familyId, expectedVersion])

  useDidShow(privateMenu)
  useShareAppMessage((event) => {
    if (event.from !== 'button' || !preview || !familyId || generation !== aiHandoff.generation || shareHint)
      return safeCard
    return link ? cover(link) : safeCard
  })
  async function share() {
    if (!familyId || !preview || busy) return
    wait(true)
    warn('')
    try {
      if (generation !== aiHandoff.generation) return
      const { classRef } = await bus.call('class.activate', {
        familyId,
        expectedVersion,
        previewRef: preview.previewRef,
        operationId: activation.current
      })
      if (generation !== aiHandoff.generation) return
      published.current = true
      ready(classRef)
    } catch {
      warn('没能打开卡片，请重试或返回核对')
    } finally {
      wait(false)
    }
  }
  if (generation !== aiHandoff.generation)
    return (
      <Sheet title="分享预览">
        <View className="sheet problem">家庭已切换，请返回重新核对。</View>
      </Sheet>
    )
  return (
    <Sheet title="分享预览" headline="班级清单" note={preview?.list.title}>
      <View className="sheet">
        {preview && <PublicItems title={preview.list.title} items={preview.list.items} />}
        {error && <View className="problem">{error}</View>}
        <View className="dock">
          {preview ? (
            <>
              <View className="hint center">
                {link ? '已发布，点下方按钮转发' : '只发布以上内容，领取后可查看本次称呼'}
                {shareHint}
              </View>
              {link ? (
                <Button
                  className="action share-list"
                  openType={shareHint ? undefined : 'share'}
                  onClick={
                    shareHint
                      ? async () => {
                          if (await confirmTransfer()) await Taro.redirectTo({ url: cover(link).path })
                        }
                      : undefined
                  }
                >
                  <ActionIcon name="share" />
                  分享清单
                </Button>
              ) : (
                <Button className="action activate-list" disabled={busy} onClick={share}>
                  确认发布
                </Button>
              )}
            </>
          ) : (
            error && (
              <Button className="action" onClick={goBack}>
                返回核对
              </Button>
            )
          )}
        </View>
      </View>
    </Sheet>
  )
}
