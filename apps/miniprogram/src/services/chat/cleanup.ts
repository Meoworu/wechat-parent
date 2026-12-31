export class Recording {
  private token = 0
  start() {
    return ++this.token
  }
  cancel() {
    this.token++
  }
  finish(id: number, current: boolean) {
    if (id !== this.token) return false
    this.cancel()
    return current
  }
}
export function localImage(path: string) {
  return /^(?:wxfile:\/\/|https?:\/\/tmp\/|file:\/\/\/|\/(?!\/))/.test(path) && !path.includes('..')
}
export async function clean(paths: string[], unlink: (path: string) => Promise<unknown>) {
  const retry: string[] = []
  for (const p of new Set(paths)) {
    if (!/^(?:wxfile:\/\/tmp[_/]|https?:\/\/tmp\/)[\w/-]+\.mp3$/i.test(p)) continue
    try {
      await unlink(p)
    } catch (e) {
      if (!/no such file|not exist/i.test(String((e as { errMsg?: string })?.errMsg))) retry.push(p)
    }
  }
  return retry
}
export function deletePhoto<T>(photos: T[], index: number) {
  return photos.filter((_, i) => i !== index)
}
