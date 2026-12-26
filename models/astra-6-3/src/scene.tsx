import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as T from 'three'
import { terrain } from './terrain.ts'
import { tank } from './tank.ts'
import { center, simulate } from './game.ts'
import type { Match } from './game.ts'
import { clamp, mix, random, smooth, unit } from './world.ts'
import type { V } from './world.ts'

function atmosphere(game: Match) {
  const w = game.world
  const mat = new T.ShaderMaterial({
    uniforms: { tint: { value: new T.Color(w.mars ? '#ff894c' : '#419fff') } },
    vertexShader: `
    varying vec3 eye, normalV;
    void main(){
      vec4 view=modelViewMatrix*vec4(position,1.);
      eye=-view.xyz;
      normalV=normalMatrix*normal;
      gl_Position=projectionMatrix*view;
    }`,
    fragmentShader: `
    varying vec3 eye, normalV;
    uniform vec3 tint;
    void main(){
      float rim=abs(dot(normalize(normalV),normalize(eye)));
      float a=smoothstep(.0,.55,rim);
      gl_FragColor=vec4(tint,a*a*.49);
    }`,
    transparent: true,
    side: T.BackSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  return new T.Mesh(new T.SphereGeometry(w.radius + 23, 96, 64), mat)
}

const vector = (v: V) => new T.Vector3(...v)
function effects(game: Match) {
  const group = new T.Group()
  function spheres(count: number, mat: T.Material) {
    const mesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), mat, count)
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  }
  const guideMat = new T.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const guide = spheres(22, guideMat)
  const tail = spheres(36, new T.MeshBasicMaterial({ color: '#ffc665' }))
  const pieces = spheres(170, new T.MeshLambertMaterial({ flatShading: true, emissive: 0x20100a }))
  const debris = new T.InstancedMesh(
    new T.BoxGeometry(1, 1, 1),
    new T.MeshStandardMaterial({ roughness: 0.6 }),
    26,
  )
  debris.frustumCulled = false
  debris.castShadow = true
  group.add(debris)
  const flash = new T.PointLight('#ff991f', 0, 75)
  group.add(flash)
  const matrix = new T.Matrix4()
  function ball(mesh: T.InstancedMesh, i: number, p: T.Vector3, r: number, c?: T.Color) {
    matrix.makeScale(r, r, r).setPosition(p)
    mesh.setMatrixAt(i, matrix)
    if (c) mesh.setColorAt(i, c)
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }
  const rng = random(game.config.seed + 10)
  const scatter = Array.from({ length: 170 }, () => ({
    dir: new T.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
    size: rng(),
    speed: rng(),
  }))
  let preview: V[] = []
  let last = ''
  function point(path: V[], index: number) {
    const i = Math.floor(clamp(index, 0, path.length - 1))
    return vector(path[i]).lerp(vector(path[Math.min(i + 1, path.length - 1)]), index - i)
  }
  const projectile = new T.Vector3()
  function update() {
    const { aim, power, phase, world, side, wind, age, shot, tuning } = game
    guide.visible = phase === 'aim'
    if (guide.visible) {
      const key = [side, game.turn, aim.bearing, aim.elevation, power].join('/')
      if (last !== key) {
        preview = simulate(world, side, { ...aim, power }, wind).path
        last = key
      }
      const end = (preview.length - 1) * tuning.guideFraction
      const count = Math.max(
        2,
        Math.min(22, Math.floor((end * vector(preview[0]).distanceTo(vector(preview[1]))) / 2.28)),
      )
      guide.count = count
      guideMat.opacity = tuning.guideOpacity
      for (let i = 0; i < count; i++) {
        const t = (i + 1) / count
        ball(
          guide,
          i,
          point(preview, end * t),
          0.52 - 0.26 * t * t,
          new T.Color(1, 1, 1).multiplyScalar(1 - 0.6 * t ** 4),
        )
      }
    }
    flash.intensity = 0
    tail.visible = phase === 'flight'
    pieces.visible = phase === 'impact' || (phase === 'flight' && age < 0.26)
    debris.visible = phase === 'impact' && game.dead >= 0
    if (!shot) return
    if (phase === 'flight') {
      const index = (shot.path.length - 1) * clamp(age / game.flightTime)
      projectile.copy(point(shot.path, index))
      for (let i = 0; i < 36; i++)
        ball(
          tail,
          i,
          point(shot.path, Math.max(0, index - i * 0.45)),
          i === 0 ? 1.15 : 0.62 * (1 - i / 36),
          new T.Color(i ? '#ffa547' : '#ffffff'),
        )
    }
    if (!pieces.visible) return
    const fire = phase === 'flight',
      big = game.dead >= 0,
      water = !fire && shot.water && !big
    const origin = fire ? shot.path[0] : big ? center(world, game.dead) : shot.hit
    const up = vector(unit(origin)),
      at = vector(origin)
    const scale = fire ? 0.31 : big ? 1.65 : 1
    const t = fire ? age * 4 : age / scale
    flash.position.copy(at).addScaledVector(up, 3)
    flash.intensity = water ? 0 : 4800 * scale * Math.max(0, 1 - t * 2.4)
    if (debris.visible) {
      const paint = game.dead === 0 ? '#138aff' : '#ff3538'
      for (let i = 0; i < debris.count; i++) {
        const { dir, speed, size } = scatter[i]
        const velocity = dir
          .clone()
          .addScaledVector(up, -dir.dot(up))
          .multiplyScalar(6 + speed * 13)
        const p = at.clone().addScaledVector(velocity, age)
        p.addScaledVector(up, age * (18 + size * 16 - 14 * age))
        const scale = 0.45 + size
        matrix.makeRotationFromEuler(new T.Euler(i + age * 6, age * 9, age * i))
        matrix.scale(new T.Vector3(scale * 2.3, scale * 0.55, scale)).setPosition(p)
        debris.setMatrixAt(i, matrix)
        debris.setColorAt(i, new T.Color(i % 3 === 0 ? paint : i % 3 === 1 ? '#283144' : '#657389'))
      }
      debris.instanceMatrix.needsUpdate = true
      debris.instanceColor!.needsUpdate = true
    }
    pieces.count = big ? 170 : fire ? 32 : 105
    for (let i = 0; i < pieces.count; i++) {
      const { dir, size, speed } = scatter[i]
      const smoke = !water && i % 4 === 0
      const ember = !water && i % 3 === 1
      const duration = (0.38 + speed * 0.7) * (smoke ? 2.45 : ember ? 1.3 : water ? 1.7 : 1)
      const u = t / duration
      const p = at.clone().addScaledVector(dir, t * scale * (smoke ? 7 : 14 + 12 * size))
      p.addScaledVector(up, scale * t * (smoke ? 15 : 24 + speed * 12 - t * 25))
      const radius =
        scale * (smoke ? 4 + 3 * t : ember ? 0.75 : water ? 1.6 : 4.8) * (0.4 + size) * Math.max(0, 1 - u)
      const tint = water
        ? i % 3
          ? '#8df3ff'
          : '#ffffff'
        : smoke
          ? t > 0.28
            ? '#4b4350'
            : '#ff9932'
          : ember
            ? i % 2
              ? '#ffc039'
              : '#322839'
            : u < 0.27
              ? '#fff5af'
              : u < 0.61
                ? '#ffab16'
                : '#ff4819'
      ball(pieces, i, p, radius, new T.Color(tint))
    }
  }
  return { group, update, projectile }
}

function createView(game: Match) {
  const start = performance.now()
  const group = new T.Group()
  const land = terrain(game.world)
  const tanks = [tank(game.world, 0), tank(game.world, 1)]
  const fx = effects(game)
  group.add(land.group, atmosphere(game), ...tanks.map((t) => t.body), fx.group)
  let craterCount = 0
  game.metrics.gen += performance.now() - start
  function update() {
    if (craterCount !== game.world.craters.length) {
      const start = performance.now()
      land.update()
      game.metrics.crater += performance.now() - start
      craterCount = game.world.craters.length
    }
    tanks.forEach((t, i) => {
      const aim = game.aims[i]
      t.update(aim.bearing, aim.elevation)
      t.body.visible = i !== game.dead
    })
    fx.update()
  }
  function dispose() {
    group.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
      if (o instanceof T.InstancedMesh) o.dispose()
    })
  }
  return { group, update, dispose, projectile: fx.projectile }
}

function cameraRig(game: Match, canvas: HTMLCanvasElement) {
  const rot = new T.Quaternion(),
    targetRot = new T.Quaternion()
  const targetPan = new T.Vector3(),
    pan = new T.Vector3()
  let zoom = 1,
    targetZoom = 1,
    drag = -1
  const free = () => !game.paused && game.phase === 'aim'
  function down(e: PointerEvent) {
    if (!free()) return
    drag = e.button
    canvas.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!free() || drag === -1 || !e.buttons) return
    if (drag === 0 && !e.shiftKey) {
      targetRot.multiply(
        new T.Quaternion().setFromEuler(new T.Euler(e.movementY * 0.005, -e.movementX * 0.005, 0, 'YXZ')),
      )
    } else {
      targetPan.x -= e.movementX * zoom * 0.15
      targetPan.y += e.movementY * zoom * 0.15
      targetPan.clampLength(0, 90)
    }
  }
  function release() {
    drag = -1
  }
  function wheel(e: WheelEvent) {
    if (free()) targetZoom = clamp(targetZoom * Math.exp(e.deltaY * 0.001), 0.36, 2.45)
  }
  function menu(e: MouseEvent) {
    e.preventDefault()
  }
  function bind() {
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', release)
    canvas.addEventListener('wheel', wheel)
    canvas.addEventListener('contextmenu', menu)
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', release)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('contextmenu', menu)
    }
  }
  const target = new T.Vector3(),
    eye = new T.Vector3()
  const normal = new T.Vector3(0, 1, 0)
  let previous = -1
  function update(camera: T.Camera, dt: number, aspect: number, projectile: T.Vector3) {
    const { phase, age, world, shot } = game
    const R = world.radius
    if (previous !== game.turn) {
      previous = game.turn
      targetRot.identity()
      targetZoom = 1
      targetPan.set(0, 0, 0)
    }
    const lerp = 1 - Math.exp(-dt * 16)
    rot.slerp(targetRot, lerp)
    pan.lerp(targetPan, lerp)
    zoom = mix(zoom, targetZoom, lerp)
    const intro = phase === 'intro' ? 1 - smooth(0, 2.6, age) : 0
    const wide = Math.max(1, 1.45 / aspect)
    const focus = new T.Vector3(0, R * (0.84 - intro * 0.66), 0).add(pan)
    const position = new T.Vector3(0, R * 0.58 * zoom, R * 2.47 * (zoom * wide + intro * 0.72)).add(focus)
    const q = rot
      .clone()
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(-intro * 0.27, intro * 1.46, 0)))
    position.applyQuaternion(q)
    focus.applyQuaternion(q)
    const up = new T.Vector3(0, 1, 0).applyQuaternion(q)
    if (shot && (phase === 'flight' || phase === 'impact' || phase === 'over')) {
      const flight = phase === 'flight'
      const point = flight ? projectile : vector(shot.hit)
      const out = point.clone().normalize()
      // Track from beside the firing plane, even on shots aimed toward the viewer.
      const normalToArc = vector(shot.path[0]).cross(vector(shot.path[1])).normalize()
      if (normalToArc.z < 0) normalToArc.negate()
      const side = normalToArc.addScaledVector(out, -normalToArc.dot(out)).normalize()
      const approach = flight ? smooth(0.45, 1, age / game.flightTime) : 1
      const distance = R * mix(1.78, 1.06, approach) * wide
      focus.copy(point).addScaledVector(out, approach * 5)
      position
        .copy(focus)
        .addScaledVector(side, distance)
        .addScaledVector(out, distance * (0.36 + approach * 0.22))
      up.copy(out)
    }
    const factor =
      phase === 'intro' || game.time === 0 ? 1 : 1 - Math.exp(-dt * (phase === 'aim' ? 3.8 : 6.2))
    target.lerp(focus, factor)
    eye.lerp(position, factor)
    normal.lerp(up, factor).normalize()
    camera.position.copy(eye)
    camera.up.copy(normal)
    if (phase === 'impact') {
      const shake = (game.dead >= 0 ? 1.9 : 0.5) * Math.exp(-age * 5)
      camera.position.x += shake * Math.sin(age * 110)
      camera.position.y += shake * Math.cos(age * 95)
    }
    camera.lookAt(target)
    camera.updateMatrixWorld()
    world.bases.forEach((n, i) => {
      const el = document.getElementById('marker' + i)
      if (!el) return
      const v = vector(world.positions[i]).addScaledVector(vector(n), 10)
      const front = camera.position.clone().sub(v).dot(vector(n)) > -5
      v.project(camera)
      el.style.display = front && v.z < 1 && phase === 'aim' ? 'flex' : 'none'
      el.style.left = (v.x + 1) * 50 + '%'
      el.style.top = (1 - v.y) * 50 + '%'
    })
  }
  return { update, bind }
}

function Battlefield({ game, refresh }: { game: Match; refresh: () => void }) {
  const { gl } = useThree()
  const view = useMemo(() => createView(game), [game])
  const lastHud = useRef('')
  const rig = useMemo(() => cameraRig(game, gl.domElement), [game, gl])
  useEffect(() => rig.bind(), [rig])
  useEffect(() => view.dispose, [view])
  useFrame(({ camera, size }, delta) => {
    const dt = game.paused ? 0 : Math.min(0.1, delta)
    game.metrics.frame = mix(game.metrics.frame, delta * 1000, 0.07)
    game.tick(dt)
    view.update()
    rig.update(camera, dt, size.width / size.height, view.projectile)
    // Canvas runs continuously. Only reconcile the overlay when a readout changes.
    const hud = [
      game.phase,
      game.turn,
      game.time > 0,
      game.aim.bearing.toFixed(1),
      game.aim.elevation.toFixed(1),
      game.charge !== null,
      Math.round(game.power),
      import.meta.env.DEV ? Math.floor(performance.now() / 250) : 0,
    ].join('/')
    if (lastHud.current !== hud) {
      lastHud.current = hud
      refresh()
    }
  })
  return (
    <>
      <hemisphereLight args={['#e7f5ff', '#afa3c7', 1.56]} />
      <directionalLight
        position={[-105, 190, 88]}
        color="#fff1d5"
        intensity={2.12}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={430}
        shadow-camera-left={-130}
        shadow-camera-right={130}
        shadow-camera-top={130}
        shadow-camera-bottom={-130}
        shadow-bias={-0.00045}
        shadow-normalBias={0.16}
      />
      <primitive object={view.group} />
    </>
  )
}
export function Scene({ game, refresh }: { game: Match; refresh: () => void }) {
  return (
    <Canvas
      shadows="percentage"
      gl={{ alpha: true, antialias: true, toneMapping: T.NoToneMapping }}
      dpr={[1, 1.7]}
      camera={{ fov: 30, near: 0.5, far: 1400 }}
    >
      <Battlefield game={game} refresh={refresh} />
    </Canvas>
  )
}
