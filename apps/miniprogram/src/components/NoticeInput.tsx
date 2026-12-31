import { ActionIcon } from './ActionIcon'
import { useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, Textarea, View } from '@tarojs/components'

import { photoHint } from '../services'

type Props = {
  initial?: { text: string, correction?: string }
  onParse(text: string, correction: string, photo: boolean,path?:string): Promise<void>
  onManual(): void
}

export function NoticeInput({ initial, onParse, onManual }: Props) {
  const [text, setText] = useState(initial?.text ?? '')
  const [correction, setCorrection] = useState(initial?.correction ?? '')
  const [extra, setExtra] = useState(!!correction)
  const [photo, setPhoto] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(false)

  async function choose() {
    if (busy) return
    if (photo) { setPhoto(''); return }
    try {
      // 本地回放只需要选择结果，不保存图片、路径或相册权限。
      const { tempFiles } = await Taro.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album'] })
      if (process.env.TARO_ENV === 'h5') {
        for (const file of tempFiles) URL.revokeObjectURL(file.tempFilePath)
      }
      setPhoto(tempFiles[0]?.tempFilePath ?? '')
      setError('')
    } catch (e) {
      if (!String((e as { errMsg?: string }).errMsg).includes('cancel')) setError('没选到截图，可以重选或粘贴文字')
    }
  }
  async function submit() {
    if (busy) return
    if (!text.trim() && !photo) { setError('请先粘贴通知或选择截图'); return }
    setBusy(true)
    setError('')
    try {
      await onParse(text, correction, !!photo, photo)
      setRetry(false)
    } catch {
      setRetry(true)
      setError('这次没整理好，文字已保留。' + (photo ? '请重选截图或手动补录。' : '可以重试或手动补录。'))
    } finally {
      setPhoto('')
      setBusy(false)
    }
  }
  return <View className="sheet">
    <View className="section">通知原文</View>
    <View className="writing">
      <Textarea value={text} onInput={e => { setText(e.detail.value); setError('') }} disabled={busy} maxlength={-1}
        placeholder="把老师的通知粘贴到这里…" aria-label="通知原文" />
      <View className="line-actions">
        <View className={photo ? 'link danger' : 'link'} aria-role="button" onClick={choose}>{photo ? '已选 1 张 · 删除' : <><ActionIcon name="image" />选择截图</>}</View>
        {!extra && <View className="link" aria-role="button" onClick={() => setExtra(true)}><ActionIcon name="edit" />追加更正</View>}
      </View>
    </View>
    <View className="hint">选图前请遮挡姓名、头像和联系方式。{photoHint}</View>
    {extra && <>
      <View className="section">更正消息</View>
      <View className="writing compact">
        <Textarea value={correction} onInput={e => { setCorrection(e.detail.value); setError('') }} disabled={busy}
          maxlength={-1} placeholder="粘贴老师后来补充的消息" aria-label="更正消息" />
      </View>
    </>}
    <View className="dock">
      {error && <View className="problem">{error}</View>}
      <View className="action-pair">
        <Button className="action secondary" disabled={busy} onClick={() => { setPhoto(''); onManual() }}>
          <ActionIcon name="edit" />手动补录
        </Button>
        <Button className="action" disabled={busy} onClick={submit}>
          {busy ? '整理中' : retry ? '重试' : '整理成清单'}
        </Button>
      </View>
    </View>
  </View>
}
