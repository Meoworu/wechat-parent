import { memo, useRef, useState } from 'react'
import Taro from '@tarojs/taro'
import { Button, Canvas, Image, Textarea, View } from '@tarojs/components'
import { SelectionOverlay } from './SelectionSheet'
import { ActionIcon } from './ActionIcon'
import { encodePhoto, selectPhotos, type SelectedPhoto } from '../services/chat/media'
import { deletePhoto } from '../services/chat/cleanup'
import { VoiceInput } from './VoiceInput'
import { photoHint } from '../services'

type Props = {
  text: string
  set: (value: string) => void
  send: (images: SelectedPhoto[], transcript: string) => boolean
  manual: () => void
  current: () => boolean
  warn: (value: string) => void
}

export function ChatComposer({ text, set, send, manual, current, warn }: Props) {
  const [menu, show] = useState(false)
  const [photos, attach] = useState<SelectedPhoto[]>([])
  const [voice, setVoice] = useState(false)
  const [transcript, correct] = useState('')
  const [reading, read] = useState<'album' | 'chat'>()
  const picking = useRef(false)
  const sent = useRef(false)
  const weapp = process.env.TARO_ENV === 'weapp'
  async function choose(source: 'album' | 'chat') {
    if (picking.current || !current()) return
    picking.current = true
    read(source)
    warn('')
    try {
      if (photos.length >= 3) {
        warn('一次最多 3 张图片。')
        show(false)
        return
      }
      const paths = await selectPhotos(source, 3 - photos.length)
      for (const path of paths) {
        if (!current()) return
        const result = await encodePhoto(path)
        if (!current()) return
        attach((list) => [...list, result])
      }
      sent.current = false
      show(false)
    } catch (error) {
      if (!current() || String((error as { errMsg?: string }).errMsg).includes('cancel')) return
      warn('图片没读成功，请裁剪通知部分再试，或直接粘贴文字。')
    } finally {
      picking.current = false
      if (current()) read(undefined)
    }
  }
  function submit() {
    if (picking.current || !current() || voice || (photos.length && sent.current)) return
    if (send(photos, transcript)) {
      sent.current = true
      attach([])
      correct('')
      show(false)
    }
  }
  return (
    <View className="chat-compose-area">
      {weapp && <Canvas type="2d" id="chat-photo-canvas" className="chat-photo-canvas" />}
      <View>
        {photos.length > 0 && (
          <View className="chat-attachment">
            {photos.map((photo, i) => (
              <View className="chat-photo" key={i}>
                <Image
                  className="chat-thumb"
                  mode="aspectFill"
                  src={photo.path}
                  aria-label={'预览第' + (i + 1) + '张图片'}
                  onClick={() =>
                    void Taro.previewImage({ urls: photos.map((p) => p.path), current: photo.path }).catch(
                      () => warn('图片暂时无法预览。')
                    )
                  }
                />
                <View
                  aria-role="button"
                  aria-label={'删除第' + (i + 1) + '张图片'}
                  className="link danger chat-remove"
                  onClick={() => {
                    if (!picking.current) attach((list) => deletePhoto(list, i))
                    warn('')
                  }}
                >
                  删除
                </View>
              </View>
            ))}
            <View className="chat-photo-copy hint">请遮挡隐私。{photoHint || '发送后识别'}</View>
          </View>
        )}
        {voice && <VoiceInput current={current} ready={correct} close={() => setVoice(false)} warn={warn} />}
        {transcript && (
          <View className="chat-attachment">
            <Textarea
              className="chat-transcript"
              aria-label="修改转写文字"
              maxlength={6000}
              autoHeight
              value={transcript}
              onInput={(e) => correct(e.detail.value)}
            />
            <View className="link danger" onClick={() => correct('')}>
              删除
            </View>
          </View>
        )}
      </View>
      {weapp && (
        <View className="chat-tools">
          <SelectionOverlay open={menu} close={() => show(false)}>
            <View className="chat-options">
              <Button className="chat-tool chat-chatfile" disabled={!!reading} onClick={() => choose('chat')}>
                <ActionIcon name="upload" />
                {reading === 'chat' ? '读取中…' : '微信聊天'}
              </Button>
              <Button className="chat-tool chat-album" disabled={!!reading} onClick={() => choose('album')}>
                <ActionIcon name="image" />
                {reading === 'album' ? '读取中…' : '相册'}
              </Button>
              <Button
                className="chat-tool chat-manual"
                disabled={!!reading}
                onClick={() => {
                  show(false)
                  warn('')
                  manual()
                }}
              >
                <ActionIcon name="edit" />
                手动补录
              </Button>
            </View>
            <View className="line-actions">
              <View className="hint">截图请从相册选，暂不支持粘贴图片。</View>
              {!transcript && (
                <View
                  className="link chat-speak"
                  aria-role="button"
                  onClick={() => {
                    show(false)
                    setVoice(true)
                  }}
                >
                  语音输入
                </View>
              )}
            </View>
          </SelectionOverlay>
        </View>
      )}
      <View className="chat-composer">
        <Button
          className="chat-add"
          disabled={!!reading}
          aria-label={menu ? '收起工具栏' : weapp ? '添加图片或手动补录' : '手动补录'}
          onClick={() => {
            if (!weapp) {
              manual()
              return
            }
            warn('')
            if (!menu) void Taro.hideKeyboard().catch(() => {})
            show(!menu)
          }}
        >
          {menu ? '×' : '＋'}
        </Button>
        <ChatInput text={text} set={set} warn={warn} show={show} hasPhoto={!!photos.length} />
        <Button
          className={
            'action chat-send' + (text.trim() || photos.length || transcript.trim() ? '' : ' is-hidden')
          }
          disabled={!!reading}
          onClick={submit}
        >
          发送
        </Button>
      </View>
    </View>
  )
}

// 避免工具栏切换时，Taro 重写原生输入框的 value 和光标。
const ChatInput = memo(function ChatInput({
  text,
  set,
  warn,
  show,
  hasPhoto
}: Pick<Props, 'text' | 'set' | 'warn'> & {
  show: (open: boolean) => void
  hasPhoto: boolean
}) {
  const [focused, setFocused] = useState(false)
  return (
    <View className={'chat-input-frame' + (focused ? ' is-focused' : '')}>
      <Textarea
        className="chat-input"
        onFocus={() => {
          setFocused(true)
          show(false)
        }}
        onBlur={() => setFocused(false)}
        autoHeight
        adjustPosition={false}
        maxlength={-1}
        value={text}
        placeholderStyle="line-height: 1.5;"
        placeholder={hasPhoto ? '补充说明（选填）' : '说件事，或粘贴通知…'}
        aria-label="发给小橘"
        onInput={(e) => {
          set(e.detail.value)
          warn('')
        }}
      />
    </View>
  )
})
