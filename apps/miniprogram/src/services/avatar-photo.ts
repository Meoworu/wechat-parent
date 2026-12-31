import Taro from '@tarojs/taro'
import { photoSchema, safeParse } from '@orange/contracts'
import { squareCrop } from './portrait'

// 只处理本人选中的单张图片。原图、文件路径和照片元数据不进入家庭名单。
export async function choosePhoto() {
  const { tempFiles } = await Taro.chooseMedia({
    count: 1,
    mediaType: ['image'],
    sourceType: ['album', 'camera'],
    sizeType: ['compressed']
  })
  const path = tempFiles[0]?.tempFilePath
  if (!path) return
  try {
    const canvas = await new Promise<Taro.Canvas>((resolve, reject) => {
      Taro.createSelectorQuery()
        .select('#avatar-canvas')
        .node((r) => {
          if (r?.node) resolve(r.node as Taro.Canvas)
          else reject(Error('canvas'))
        })
        .exec()
    })
    const image = canvas.createImage()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('timeout')), 10000)
      image.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      image.onerror = () => {
        clearTimeout(timer)
        reject(Error('image'))
      }
      image.src = path
    })
    const crop = squareCrop(image.width, image.height)
    for (const size of [160, 112]) {
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
      ctx.fillStyle = '#fffaf2'
      ctx.fillRect(0, 0, size, size)
      ctx.drawImage(image as unknown as CanvasImageSource, ...crop, 0, 0, size, size)
      const encoded = safeParse(photoSchema, canvas.toDataURL('image/jpeg', 0.81))
      canvas.width = canvas.height = 1
      if (encoded.success) return encoded.output
    }
    throw Error('photo')
  } finally {
    if (process.env.TARO_ENV === 'h5') URL.revokeObjectURL(path)
  }
}
