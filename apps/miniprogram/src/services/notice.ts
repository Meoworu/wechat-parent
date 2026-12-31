import Taro from '@tarojs/taro'
import { type Input, activitiesSchema, parse } from '@orange/contracts'
import { newId } from './write'
import { invoke } from './cloud'
export async function parseNotification(input: Input<'notice.parse'>, path?: string) {
  let image: string | undefined, uploadId: string | undefined
  if (input.photo) {
    if (!path) throw Error()
    const { tempFilePath } = await Taro.compressImage({ src: path, quality: 75 })
    image = await new Promise<string>((resolve, reject) =>
      Taro.getFileSystemManager().readFile({
        filePath: tempFilePath,
        encoding: 'base64',
        success: (r) => resolve(String(r.data)),
        fail: reject
      })
    )
    if (image.length > 790000) throw Error()
    uploadId = (await invoke<{ uploadId: string }>('orangeParse', 'upload.prepare', {})).uploadId
  }
  return parse(
    activitiesSchema,
    await invoke('orangeParse', 'notice.parseActivities', { ...input, image, uploadId, operationId: newId() })
  )
}
