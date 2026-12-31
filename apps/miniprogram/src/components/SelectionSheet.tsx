import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, View } from '@tarojs/components'

type SelectionSheetProps<T> = {
  title: string
  visible?: boolean
  onDismiss?: () => void
  onClosed?: () => void
  disabled?: boolean
  triggerClassName?: string
  trigger: ReactNode
  onSelect: (value: T) => void
  children: (choose: (value: T) => void) => ReactNode
}

export function SelectionSheet<T>({
  title,
  disabled,
  triggerClassName,
  trigger,
  onSelect,
  children,
  visible,
  onDismiss,
  onClosed
}: SelectionSheetProps<T>) {
  const [phase, setPhase] = useState<'idle' | 'open' | 'closing'>('idle')
  const open = phase === 'open' && !disabled
  useEffect(() => {
    if (visible === true && !disabled) setPhase('open')
    if (visible === false) setPhase((p) => (p === 'open' ? 'closing' : p))
  }, [visible, disabled])
  const finish = () => {
    if (phase === 'closing') {
      setPhase('idle')
      onClosed?.()
    }
  }
  const close = () => {
    if (!disabled) {
      setPhase('closing')
      onDismiss?.()
    }
  }
  function choose(value: T) {
    if (!open) return
    setPhase('closing')
    onSelect(value)
  }

  useEffect(() => {
    if (phase === 'open' && disabled) setPhase('closing')
    if (phase !== 'closing') return
    // 关闭动效或过渡被打断时可能没有 transitionend，仍需释放选项。
    const timer = setTimeout(finish, 300)
    return () => clearTimeout(timer)
  }, [phase, disabled])

  return (
    <>
      <View
        className={triggerClassName}
        aria-role="button"
        onClick={() => !disabled && visible === undefined && setPhase('open')}
      >
        {trigger}
      </View>
      <SelectionOverlay open={open} close={close} onClosed={finish}>
        {phase !== 'idle' && (
          <>
            <View className="selection-heading">
              {title}
              <View className="link" aria-role="button" onClick={close}>
                取消
              </View>
            </View>
            <ScrollView scrollY className="selection-options">
              {children(choose)}
            </ScrollView>
          </>
        )}
      </SelectionOverlay>
    </>
  )
}

// 固定外层节点，避免 Taro 在收起时重发整个表单的子节点。
export function SelectionOverlay({
  open,
  close,
  onClosed,
  children
}: {
  open: boolean
  close: () => void
  onClosed?: () => void
  children: ReactNode
}) {
  return (
    <View className={open ? 'selection-overlay is-open' : 'selection-overlay'} aria-hidden={!open}>
      <View className="selection-mask" catchMove onClick={close} />
      <View
        className="selection-sheet"
        onTransitionEnd={(event) => {
          if (!open && event.target.id === event.currentTarget.id) onClosed?.()
        }}
      >
        {children}
      </View>
    </View>
  )
}
