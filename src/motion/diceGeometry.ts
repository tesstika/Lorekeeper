import {
  BoxGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  TetrahedronGeometry,
  Vector3,
  Quaternion,
  Matrix4
} from 'three'
import { percentile, type Die } from '../domain/dice.ts'

// The ten kites of a pentagonal trapezohedron. The ring height puts all
// four corners of each kite on the plane through the pole and its shoulders.
function trapezohedron() {
  const h = 1.15 * Math.tan(Math.PI / 10) ** 2
  const ring = Array.from(
    { length: 10 },
    (_, i) => new Vector3(Math.cos((i * Math.PI) / 5), i % 2 ? -h : h, Math.sin((i * Math.PI) / 5))
  )
  return ring.map((point, i) => [
    new Vector3(0, i % 2 ? -1.15 : 1.15, 0),
    point,
    ring[(i + 1) % 10],
    ring[(i + 2) % 10]
  ])
}
function polygons(die: Exclude<Die, 'd100'>) {
  if (die === 'd10') return trapezohedron()
  const solid =
    die === 'd4'
      ? new TetrahedronGeometry(1.25)
      : die === 'd6'
        ? new BoxGeometry(1.4, 1.4, 1.4)
        : die === 'd8'
          ? new OctahedronGeometry(1.19)
          : die === 'd12'
            ? new DodecahedronGeometry(1.06)
            : new IcosahedronGeometry(1.06)
  const pos = solid.getAttribute('position')
  const groups = new Map<string, Vector3[]>()
  for (let i = 0; i < (solid.index?.count ?? pos.count); i += 3) {
    const points = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(pos, solid.index?.getX(i + j) ?? i + j))
    const [a, b, c] = points
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    const key = normal
      .toArray()
      .map((n) => Math.round(n * 1000))
      .join(',')
    const group = groups.get(key) ?? []
    for (const p of points) if (!group.some((q) => q.distanceToSquared(p) < 1e-10)) group.push(p)
    groups.set(key, group)
  }
  solid.dispose()
  return [...groups.values()]
}

export function dieFaces(die: Die, side = 0) {
  return polygons(die === 'd100' ? 'd10' : die).map((points, i) => {
    const center = points.reduce((s, p) => s.add(p), new Vector3()).divideScalar(points.length)
    const [a, b, c] = points
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    if (normal.dot(center) < 0) normal.negate()
    const up = a.clone().sub(center).normalize()
    if (die === 'd6') up.copy(a).sub(b).normalize()
    const right = up.clone().cross(normal).normalize()
    // Use exactly the same local axes for UVs and the inverse rotation.
    const landing = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, normal)).invert()
    const radius = Math.max(...points.map((p) => p.distanceTo(center))) * 1.04
    const corners = points
      .map((point) => {
        const v = point.clone().sub(center)
        const x = v.dot(right) / radius,
          y = v.dot(up) / radius
        return { point, x, y, angle: Math.atan2(y, x) }
      })
      .sort((a, b) => a.angle - b.angle)
    const label = die === 'd100' ? percentile(side ? i : i * 10)[side] : String(i + 1)
    return { normal, up, landing, corners, label }
  })
}
