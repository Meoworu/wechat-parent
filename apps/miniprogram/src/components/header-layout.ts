type Capsule = { top: number, height: number, left: number }

export function headerLayout(width: number, top: number, capsule?: Capsule) {
  if (!capsule || capsule.height <= 0 || capsule.top < top || capsule.left <= 0) {
    return { top, height: 44, inset: 100 }
  }
  return {
    top,
    height: Math.max(44, 2 * (capsule.top - top) + capsule.height),
    inset: Math.max(80, width - capsule.left + 8)
  }
}
