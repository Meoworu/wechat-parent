import { useEffect, useRef, useState } from 'react'
import Taro, { useDidHide } from '@tarojs/taro'
import { Button, View } from '@tarojs/components'
import { recognition } from '../services'
import { audioData, record, sweepAudio } from '../services/chat/media'
import { Recording } from '../services/chat/cleanup'

export function VoiceInput({
  current,
  warn,
  ready,
  close
}: {
  current: () => boolean
  warn: (s: string) => void
  ready: (text: string) => void
  close: () => void
}) {
  const [phase, change] = useState<'ask' | 'ready' | 'record' | 'busy'>('ask')
  const [capture] = useState(() => new Recording())
  const stop = useRef<() => void>()
  const y = useRef(0)
  const live = useRef(true)
  function cancel() {
    capture.cancel()
    stop.current?.()
    stop.current = undefined
    change('ready')
  }
  useEffect(
    () => () => {
      live.current = false
      capture.cancel()
      stop.current?.()
    },
    []
  )
  useDidHide(() => {
    cancel()
    close()
  })
  const active = () => live.current && current()
  const fallback = () => {
    if (active()) {
      close()
      warn('暂时不能转文字，请直接输入或用键盘语音。')
    }
  }
  async function enable() {
    change('busy')
    try {
      if (!(await recognition.voiceAvailable?.())) return fallback()
      if (!active()) return
      await Taro.authorize({ scope: 'scope.record' })
      if (active()) change('ready')
    } catch {
      fallback()
    }
  }
  function start(top: number) {
    if (phase !== 'ready' || !active()) return
    const token = capture.start()
    y.current = top
    change('record')
    try {
      stop.current = record(async (file) => {
        stop.current = undefined
        if (!capture.finish(token, active())) {
          if (file) sweepAudio(file.tempFilePath)
          return
        }
        change('busy')
        if (!file) return fallback()
        try {
          if (file.duration < 300 || file.duration > 15000 || file.fileSize > 64500) throw Error()
          const audio = await audioData(file.tempFilePath)
          if (!active()) return
          const value = await recognition.transcribe?.(audio, active)
          if (!value) return fallback()
          if (active()) {
            ready(value)
            close()
          }
        } catch {
          fallback()
        } finally {
          sweepAudio(file.tempFilePath)
        }
      })
    } catch {
      fallback()
    }
  }
  return (
    <View className="chat-voice">
      {phase === 'ask' ? (
        <View>
          <View className="hint">松开后提交本段语音转文字，最多 15 秒。请避开隐私信息。</View>
          <Button className="link voice-enable" onClick={enable}>
            同意并开始
          </Button>
        </View>
      ) : phase === 'busy' ? (
        <View aria-live="polite">请稍候…</View>
      ) : (
        <Button
          className="action"
          aria-live="polite"
          onTouchStart={(e) => start(e.touches[0].clientY)}
          onTouchMove={(e) => {
            if (y.current - e.touches[0].clientY > 48) cancel()
          }}
          onTouchCancel={cancel}
          onTouchEnd={() => stop.current?.()}
        >
          {phase === 'record' ? '正在录音，松开转文字，上滑取消' : '按住说话'}
        </Button>
      )}
      <View
        className="link"
        aria-role="button"
        onClick={() => {
          cancel()
          close()
        }}
      >
        取消
      </View>
    </View>
  )
}
