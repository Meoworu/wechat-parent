import Taro from '@tarojs/taro'

export type SelectedPhoto = { path: string; encoded: string; preview: string }
import { localImage, clean } from './cleanup'
export async function selectPhotos(source: 'album' | 'chat', count: number) {
  const paths =
    source === 'chat'
      ? (await Taro.chooseMessageFile({ count, type: 'image' })).tempFiles.map((f) => f.path)
      : (await Taro.chooseMedia({ count, mediaType: ['image'], sourceType: ['album'] })).tempFiles.map(
          (f) => f.tempFilePath
        )
  if (
    !paths.length ||
    paths.length > count ||
    paths.some((path) => !path || (!localImage(path) && !path.startsWith(Taro.env.USER_DATA_PATH + '/')))
  )
    throw Error('invalid-local-file')
  return paths
}

// 只在本机画布重编码，去除 EXIF，不另存压缩副本，也不删除选择器提供的原件。
export async function encodePhoto(path: string): Promise<SelectedPhoto> {
  const canvas = await new Promise<Taro.Canvas>((resolve, reject) => {
    Taro.createSelectorQuery()
      .select('#chat-photo-canvas')
      .node((r) => {
        if (r?.node) resolve(r.node as Taro.Canvas)
        else reject(new Error('canvas'))
      })
      .exec()
  })
  const image = canvas.createImage()
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 10000)
      image.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      image.onerror = () => {
        clearTimeout(timer)
        reject(new Error('image'))
      }
      image.src = path
    })
    if (!image.width || !image.height) throw Error('image')
    const ratio = Math.min(1, 1152 / image.width, 2200 / image.height)
    for (const [factor, quality] of [
      [1, 0.86],
      [0.86, 0.75],
      [0.72, 0.68],
      [0.58, 0.62],
      [0.47, 0.6]
    ]) {
      canvas.width = Math.max(1, Math.round(image.width * ratio * factor))
      canvas.height = Math.max(1, Math.round(image.height * ratio * factor))
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image as unknown as CanvasImageSource, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', quality)
      if (!/^data:image\/(jpeg|png);base64,/.test(data)) throw Error('image')
      const encoded = data.slice(data.indexOf(',') + 1)
      // 给补充文字、操作号及云函数信封留出余量。
      if (encoded.length <= 85000) return { path, encoded, preview: data }
    }
    throw Error('size')
  } finally {
    canvas.width = canvas.height = 1
  }
}

const key = 'orange:chat:cleanup'
const pending = new Set<string>()
let cleaning: Promise<void> | undefined
export function sweepAudio(path?: string) {
  if (path) pending.add(path)
  if (cleaning) return
  try {
    const stored = Taro.getStorageSync(key)
    if (Array.isArray(stored))
      for (const row of stored) if (typeof row?.path === 'string') pending.add(row.path)
  } catch {}
  if (!pending.size) return
  function persist() {
    try {
      Taro.setStorageSync(
        key,
        [...pending].map((path) => ({ path, due: Date.now() }))
      )
    } catch {}
  }
  persist()
  const paths = [...pending]
  cleaning = clean(
    paths,
    (filePath) =>
      new Promise<void>((resolve, reject) =>
        Taro.getFileSystemManager().unlink({ filePath, success: () => resolve(), fail: reject })
      )
  )
    .then((failed) => {
      for (const p of paths) if (!failed.includes(p)) pending.delete(p)
      persist()
    })
    .finally(() => {
      cleaning = undefined
      if ([...pending].some((p) => !paths.includes(p))) sweepAudio()
    })
}
type Done = (file?: { tempFilePath: string; duration: number; fileSize: number }) => void
let recorder: ReturnType<typeof Taro.getRecorderManager> | undefined
let notify: Done | undefined
export function record(done: Done) {
  if (notify) throw Error('busy')
  if (!recorder) {
    recorder = Taro.getRecorderManager()
    recorder.onStop((file) => {
      const cb = notify
      notify = undefined
      if (cb) cb(file)
      else sweepAudio(file.tempFilePath)
    })
    recorder.onError(() => {
      const cb = notify
      notify = undefined
      cb?.()
    })
  }
  notify = done
  try {
    recorder.start({
      duration: 14700,
      sampleRate: 16000,
      numberOfChannels: 1,
      encodeBitRate: 32000,
      format: 'mp3'
    })
  } catch (e) {
    notify = undefined
    throw e
  }
  return () => {
    if (notify === done) recorder?.stop()
  }
}
export async function audioData(filePath: string) {
  return new Promise<string>((resolve, reject) =>
    Taro.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (r) => resolve(String(r.data)),
      fail: reject
    })
  )
}
