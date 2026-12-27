import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { advance, type Stage } from './stage.ts'

export type Mode = 'walk' | 'orbit'
export type Explorer = Awaited<ReturnType<typeof createExplorer>>

async function buildModel(stage: Stage) {
  if (!stage.model) {
    const { createPlaza } = await import('./preview')
    return createPlaza(stage)
  }
  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ])
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const glb = await loader.loadAsync(import.meta.env.BASE_URL + stage.model)
  glb.scene.traverse((node) => {
    if (node instanceof T.Mesh) {
      node.receiveShadow = true
      node.castShadow = !node.userData.noShadow
    }
  })
  return glb.scene
}

export async function createExplorer(stage: Stage, onError: (message: string) => void) {
  const viewport = document.querySelector<HTMLElement>('#explore')!
  const host = document.querySelector<HTMLElement>('#world')!
  const tip = document.querySelector<HTMLElement>('#tip')!
  const stick = document.querySelector<HTMLElement>('#joystick')!
  const knob = stick.firstElementChild as HTMLElement
  const touch = matchMedia('(any-pointer: coarse)').matches
  const canvas = document.createElement('canvas')
  canvas.tabIndex = -1
  const context = canvas.getContext('webgl2', { antialias: !touch, powerPreference: 'high-performance' })
  if (!context) throw new Error('此设备暂时无法开启 WebGL 2。你仍可以在首页浏览六幅校园渲染图。')

  const scene = new T.Scene()
  const subject = await buildModel(stage)
  scene.add(subject)
  const renderer = new T.WebGLRenderer({ canvas, context })
  const extent = Math.max(80, stage.bounds[2] - stage.bounds[0], stage.bounds[3] - stage.bounds[1])
  const camera = new T.PerspectiveCamera(62, 1, 0.11, extent * 6)
  const focus = new T.Vector3(...stage.focus)
  renderer.setPixelRatio(Math.min(devicePixelRatio, touch ? 1.35 : 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  scene.background = new T.Color(0xbcd8eb)
  scene.fog = new T.FogExp2(0xd4e0e0, 0.37 / extent)
  const sky = new T.Mesh(
    new T.SphereGeometry(extent * 4.7, 24, 14),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 direction;
      void main(){
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec3 direction;
      void main(){
        vec3 dir = normalize(direction);
        vec3 color=mix(vec3(.81,.86,.87),vec3(.085,.347,.691),smoothstep(-.05,.87,dir.y));
        float sun=max(dot(dir,normalize(vec3(-.74,1.,.56))),0.);
        color+=vec3(1.,.83,.64)*(.28*pow(sun,12.)+1.5*pow(sun,370.));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  scene.add(sky)
  const sun = new T.DirectionalLight(0xfff0d6, 2.19)
  sun.position.set(-extent * 0.64, extent, extent * 0.48).add(focus)
  sun.target.position.copy(focus)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(touch ? 1024 : 2048)
  const frustum = extent * 0.74
  Object.assign(sun.shadow.camera, {
    left: -frustum,
    right: frustum,
    top: frustum,
    bottom: -frustum,
    near: 1,
    far: extent * 2.6,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.04
  sun.shadow.bias = -0.00026
  scene.add(new T.HemisphereLight(0xe8f5ff, 0xd6c5ae, 1.65), sun, sun.target)
  canvas.setAttribute('aria-label', '实时三维场景')
  host.replaceChildren(canvas)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  orbit.minPolarAngle = 0.055
  orbit.maxPolarAngle = Math.PI * 0.485
  orbit.minDistance = extent * 0.36
  orbit.maxDistance = extent * 1.94

  let mode: Mode = 'walk'
  let active = false,
    paused = false,
    lost = false
  let yaw = stage.yaw,
    pitch = 0.098
  let last = 0,
    frame = 0,
    hintTimer = 0
  const keys = new Set<string>()
  const movementKeys = [
    'KeyW',
    'KeyS',
    'KeyA',
    'KeyD',
    'ShiftLeft',
    'ShiftRight',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]
  let drag: number | undefined, joystick: number | undefined
  let startX = 0,
    startY = 0,
    prevX = 0,
    prevY = 0,
    travel = 0
  let stickX = 0,
    stickZ = 0
  const available = () => active && !paused && !lost
  const walking = () => available() && mode === 'walk'
  function hint(message: string) {
    clearTimeout(hintTimer)
    tip.textContent = message
    tip.style.opacity = '1'
    hintTimer = window.setTimeout(() => {
      tip.style.opacity = '0'
    }, 6200)
  }

  function render() {
    if (!available()) return
    sky.position.copy(camera.position)
    renderer.render(scene, camera)
  }
  function resize() {
    if (!active) return
    const w = host.clientWidth || 1,
      h = host.clientHeight || 1
    camera.aspect = w / h
    camera.fov = mode === 'orbit' ? (w < h ? 70 : 50) : w < h ? 81 : 63
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    render()
  }
  function step(now: number) {
    frame = 0
    if (!walking()) return
    const dt = Math.min(0.08, Math.max(0, (now - last) / 1000))
    last = now
    const held = (key: string, arrow: string) => Number(keys.has(key) || keys.has(arrow))
    const x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + stickX
    const z = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') + stickZ
    const distance =
      (dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.2 : 3.25)) /
      Math.max(1, Math.hypot(x, z))
    advance(
      stage,
      camera.position,
      (x * Math.cos(yaw) + z * Math.sin(yaw)) * distance,
      (z * Math.cos(yaw) - x * Math.sin(yaw)) * distance,
    )
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    render()
    if ([...keys].some((k) => !k.startsWith('Shift')) || stickX || stickZ) schedule()
  }
  function schedule() {
    if (walking() && !frame) frame = requestAnimationFrame(step)
  }
  function look(dx: number, dy: number, rate: number) {
    yaw -= dx * rate
    pitch = T.MathUtils.clamp(pitch - dy * rate, -1.44, 1.44)
    schedule()
  }
  function clearStick() {
    joystick = undefined
    stickX = stickZ = 0
    knob.style.transform = ''
  }
  function clearInput() {
    keys.clear()
    drag = undefined
    clearStick()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  }
  function switchTo(next: Mode) {
    clearInput()
    mode = next
    viewport.dataset.mode = next
    viewport.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === next))
    })
    orbit.enabled = mode === 'orbit'
    if (orbit.enabled) {
      camera.position.set(...stage.orbit)
      orbit.target.copy(focus)
      orbit.update()
      hint(touch ? '拖动旋转 · 双指缩放' : '拖动旋转 · 滚轮缩放')
    } else {
      camera.position.set(...stage.spawn)
      yaw = stage.yaw
      pitch = 0.098
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
      hint(touch ? '左侧摇杆移动 · 滑动画面环顾' : 'WASD 移动 · 点击画面锁定鼠标 · Esc 释放')
    }
    resize()
  }
  orbit.addEventListener('change', () => {
    if (mode === 'orbit') render()
  })
  window.addEventListener('resize', resize)
  window.addEventListener('blur', clearInput)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInput()
  })
  window.addEventListener('keydown', (e) => {
    if (!walking() || e.ctrlKey || e.metaKey || e.altKey || !movementKeys.includes(e.code)) return
    e.preventDefault()
    if (!frame) last = performance.now()
    keys.add(e.code)
    schedule()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  canvas.addEventListener('pointerdown', (e) => {
    if (!walking() || e.button !== 0 || drag !== undefined || document.pointerLockElement) return
    drag = e.pointerId
    startX = prevX = e.clientX
    startY = prevY = e.clientY
    travel = 0
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!walking() || drag !== e.pointerId || document.pointerLockElement) return
    travel = Math.max(travel, Math.hypot(e.clientX - startX, e.clientY - startY))
    look(e.clientX - prevX, e.clientY - prevY, e.pointerType === 'touch' ? 0.005 : 0.0037)
    prevX = e.clientX
    prevY = e.clientY
  })
  const fallback = () => hint('按住鼠标拖动视角 · WASD 移动')
  canvas.addEventListener('pointerup', (e) => {
    if (drag !== e.pointerId) return
    drag = undefined
    if (e.pointerType !== 'mouse' || travel > 4 || !walking()) return
    if (!canvas.requestPointerLock) return fallback()
    canvas.focus({ preventScroll: true })
    try {
      canvas.requestPointerLock()?.catch(fallback)
    } catch {
      fallback()
    }
  })
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === drag) drag = undefined
  })
  document.addEventListener('pointerlockerror', fallback)
  document.addEventListener('pointerlockchange', () => {
    if (!walking()) {
      if (document.pointerLockElement === canvas) document.exitPointerLock()
      return
    }
    if (document.pointerLockElement === canvas) hint('按 Esc 释放鼠标')
    else {
      keys.clear()
      hint('点击画面继续环顾，或使用顶部菜单')
    }
  })
  document.addEventListener('mousemove', (e) => {
    if (walking() && document.pointerLockElement === canvas) look(e.movementX, e.movementY, 0.0022)
  })
  function updateStick(e: PointerEvent) {
    if (joystick !== e.pointerId) return
    const rect = stick.getBoundingClientRect()
    const x = e.clientX - rect.x - rect.width / 2,
      z = e.clientY - rect.y - rect.height / 2
    const scale = Math.max(32, Math.hypot(x, z))
    stickX = x / scale
    stickZ = z / scale
    knob.style.transform = 'translate(' + stickX * 31 + 'px,' + stickZ * 31 + 'px)'
    schedule()
  }
  stick.addEventListener('pointerdown', (e) => {
    if (!walking() || joystick !== undefined) return
    joystick = e.pointerId
    stick.setPointerCapture(e.pointerId)
    last = performance.now()
    updateStick(e)
  })
  stick.addEventListener('pointermove', updateStick)
  stick.addEventListener('lostpointercapture', (e) => {
    if (joystick === e.pointerId) clearStick()
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    if (active) onError('显卡上下文中断。请稍后重试，必要时刷新页面。')
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    renderer.shadowMap.needsUpdate = true
    render()
  })

  return {
    mode: switchTo,
    reset: () => switchTo(mode),
    pause() {
      clearInput()
      paused = true
      orbit.enabled = false
    },
    resume() {
      paused = false
      orbit.enabled = mode === 'orbit'
      render()
    },
    show(next: Mode) {
      if (lost) throw new Error('图形环境还未恢复，请刷新页面后重试。')
      active = true
      paused = false
      switchTo(next)
    },
    hide() {
      active = false
      orbit.enabled = false
      clearInput()
    },
  }
}
