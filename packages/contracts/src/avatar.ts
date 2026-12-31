import * as v from 'valibot'

export const portraitNames = [
  'dad',
  'mom',
  'grandpa',
  'grandma',
  'granddad',
  'granny',
  'boy',
  'girl',
  'kid',
  'baby',
  'uncle',
  'aunt',
  'friend'
] as const
export type Portrait = (typeof portraitNames)[number]
// 家庭名单仅保存经画布重绘的 JPEG 缩略图，不接受文件路径或网络地址。
export const photoSchema = v.pipe(
  v.string(),
  v.maxLength(16384),
  v.regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]{12,}={0,2}$/)
)
export const avatarSchema = v.union([v.picklist(portraitNames), photoSchema])
export type AvatarValue = v.InferOutput<typeof avatarSchema>
