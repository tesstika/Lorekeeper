import { useLayoutEffect, useRef } from 'react'
import { animate } from 'animejs'
import { threeAdapter } from 'animejs/adapters/three'
import {
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer
} from 'three'
import { percentile, type DiceRoll } from '../domain/dice'
import { dieFaces } from '../motion/diceGeometry'
import { reduced } from '../motion/choreography'
import { Icon } from './Controls'
import { X } from 'lucide-react'

function faceMesh({ corners, label }: ReturnType<typeof dieFaces>[number], style: CSSStyleDeclaration) {
  const surface = document.createElement('canvas')
  surface.width = surface.height = 384
  const ctx = surface.getContext('2d')!
  const color = (key: string) => style.getPropertyValue('--' + key).trim()
  const wash = ctx.createLinearGradient(64, 0, 320, 380)
  wash.addColorStop(0, color('edge'))
  wash.addColorStop(0.42, color('border-strong'))
  wash.addColorStop(1, color('void'))
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, 384, 384)
  ctx.translate(192, 192)
  ctx.lineJoin = 'round'
  for (const [size, width] of [
    [184, 10],
    [160, 2]
  ]) {
    ctx.beginPath()
    for (const { x, y } of corners) ctx.lineTo(size * x, -size * y)
    ctx.closePath()
    ctx.strokeStyle = color('secondary')
    ctx.lineWidth = width
    ctx.stroke()
  }
  ctx.fillStyle = color('text')
  ctx.shadowColor = color('void')
  ctx.shadowBlur = 6
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold ' + (corners.length === 3 ? 112 : 128) + 'px Georgia, serif'
  ctx.fillText(label, 0, 4, corners.length === 3 ? 136 : 152)
  if (label === '6' || label === '9') ctx.fillRect(-18, 60, 36, 4)
  const texture = new CanvasTexture(surface)
  texture.colorSpace = SRGBColorSpace
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      corners.flatMap((c) => c.point.toArray()),
      3
    )
  )
  geometry.setAttribute(
    'uv',
    new Float32BufferAttribute(
      corners.flatMap((c) => [(1 + c.x) / 2, (1 + c.y) / 2]),
      2
    )
  )
  geometry.setIndex(corners.slice(2).flatMap((_, i) => [0, i + 1, i + 2]))
  geometry.computeVertexNormals()
  return new Mesh(geometry, new MeshStandardMaterial({ map: texture, roughness: 0.48, metalness: 0.18 }))
}

export default function DiceTable3D({ roll, done, close }: { roll: DiceRoll; done: () => void; close: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!
    if (reduced.matches) {
      done()
      return
    }
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
    if (!context) {
      done()
      return
    }
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    const scene = new Scene(),
      camera = new OrthographicCamera(-3, 3, 2, -2, 0.1, 20)
    camera.position.z = 6
    function resize() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      const scale = Math.min(w / 5.6, h / 3.9)
      if (!scale) return
      camera.right = w / (2 * scale)
      camera.left = -camera.right
      camera.top = h / (2 * scale)
      camera.bottom = -camera.top
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    const key = new DirectionalLight(0xfff6eb, 2.55)
    key.position.set(-2, 4, 5)
    scene.add(new HemisphereLight(0xffffff, 0xaaaacc, 1.45), key)
    const results = roll.die === 'd100' ? percentile(roll.value) : [String(roll.value)]
    const meshes: ReturnType<typeof faceMesh>[] = []
    const style = getComputedStyle(canvas)
    const throws = results.map((result, i) => {
      const faces = dieFaces(roll.die, i)
      const target = faces.find((f) => f.label === result)!
      const body = new Group(),
        pivot = new Group()
      body.quaternion.copy(target.landing)
      for (const face of faces) {
        const mesh = faceMesh(face, style)
        body.add(mesh)
        meshes.push(mesh)
      }
      pivot.add(body)
      scene.add(pivot)
      const sign = i ? -1 : 1,
        x = results.length === 2 ? -sign * 1.17 : 0
      const spin = animate(pivot, {
        x: [x - sign * 2.7, x],
        rotateX: [-680, 0],
        rotateY: [sign * 970, 0],
        rotateZ: [sign * 270, 0],
        duration: 1160,
        ease: 'out(2)',
        autoplay: false
      })
      canvas.dataset.adapter = String(threeAdapter.detect?.(pivot))
      // Measure the actual camera-facing polygon after the animated parent transform.
      function front() {
        const rotation = pivot.quaternion.clone().multiply(body.quaternion)
        return faces.find(
          (f) =>
            f.normal.clone().applyQuaternion(rotation).z > 0.99999 && f.up.clone().applyQuaternion(rotation).y > 0.99999
        )?.label
      }
      return { pivot, spin, front }
    })
    let start: number | undefined,
      frames = 0
    function frame(time: number) {
      if (reduced.matches) {
        done()
        return
      }
      start ??= time
      const elapsed = time - start
      for (const { pivot, spin } of throws) {
        spin.seek(Math.min(elapsed, 1160))
        const bounce = elapsed < 570 ? [0, 570, 1.24] : elapsed < 870 ? [570, 300, 0.47] : [870, 270, 0.14]
        const u = Math.min(1, (elapsed - bounce[0]) / bounce[1])
        pivot.position.y = 4 * u * (1 - u) * bounce[2] - 0.26
      }
      renderer.render(scene, camera)
      canvas.dataset.frames = String(++frames)
      canvas.dataset.elapsed = String(Math.round(elapsed))
      if (elapsed >= 1160) canvas.dataset.settled = throws.map((die) => die.front()).join('+')
      if (elapsed > 1450) canvas.parentElement!.style.opacity = String(Math.max(0, (1650 - elapsed) / 200))
      if (elapsed >= 1650) done()
    }
    renderer.setAnimationLoop(frame)
    return () => {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      for (const { spin } of throws) spin.cancel()
      for (const mesh of meshes) {
        mesh.geometry.dispose()
        mesh.material.map?.dispose()
        mesh.material.dispose()
      }
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }, [roll, done])
  return (
    <div className="diceTable">
      <canvas ref={ref} aria-hidden="true" />
      <Icon title={close} onClick={done}>
        <X />
      </Icon>
    </div>
  )
}
