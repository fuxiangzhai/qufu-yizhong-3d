import * as T from 'three'
import type { Opening } from './opening'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createCampus } from './campus'
import { advance, eye, floorAt, places } from './stage.ts'

export type Mode = 'walk' | 'orbit' | 'meet'
export type Explorer = Awaited<ReturnType<typeof createExplorer>>

export async function createExplorer(
  onError: (message: string) => void,
  assets: Opening,
  signal: AbortSignal,
) {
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
  const renderer = new T.WebGLRenderer({ canvas, context, reversedDepthBuffer: true })
  const camera = new T.PerspectiveCamera(57, 1, 0.21, 3300)
  const focus = new T.Vector3(44, 1, -226)
  let redrawFrame = 0,
    ready = false
  function redraw() {
    if (!ready || redrawFrame || !available()) return
    redrawFrame = requestAnimationFrame(() => {
      redrawFrame = 0
      render()
    })
  }
  const campus = await createCampus(
    scene,
    touch,
    redraw,
    (message) => {
      if (!ready) document.querySelector('#load-label')!.textContent = message
      else if (available()) hint(message)
    },
    assets,
    signal,
  ).catch((error) => {
    renderer.dispose()
    throw error
  })
  const grid = campus.grid
  let place = 0
  canvas.setAttribute('aria-label', '实时三维场景')
  host.replaceChildren(canvas)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = true
  orbit.screenSpacePanning = false
  orbit.maxTargetRadius = 335
  orbit.cursor.copy(focus)
  orbit.minPolarAngle = 0.055
  orbit.maxPolarAngle = Math.PI * 0.485
  orbit.minDistance = 24
  orbit.maxDistance = 1490

  let transition = 0
  let mode: Mode = 'walk'
  let active = false,
    paused = false,
    lost = false
  let yaw = 0,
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
    campus.update(camera)
    renderer.render(scene, camera)
  }
  let ideal = 1,
    samples = 0,
    elapsed = 0,
    recover = 0
  // Slow GPUs can trade some pixel density for steadier motion. Restore
  // full detail after input stops and avoid reallocating every frame.
  function motionQuality(dt: number) {
    if (dt <= 0 || dt > 0.1) return
    elapsed += dt
    if (++samples < 20) return
    const current = renderer.getPixelRatio()
    if (elapsed > 0.67 && current > ideal * 0.74) {
      renderer.setPixelRatio(Math.max(ideal * 0.72, current * 0.83))
    }
    elapsed = 0
    samples = 0
  }
  function restoreQuality() {
    if (!available() || frame || renderer.getPixelRatio() === ideal) return
    renderer.setPixelRatio(ideal)
    render()
  }
  function resize() {
    if (!active) return
    const w = host.clientWidth || 1,
      h = host.clientHeight || 1
    camera.aspect = w / h
    const lens =
      mode === 'meet' ? 22.99417 : mode === 'walk' && places[place][0] === '明德石桥' ? 15.125 : 0
    camera.fov = lens
      ? T.MathUtils.clamp(
          2 * Math.atan(18 / lens / camera.aspect) * T.MathUtils.RAD2DEG,
          38,
          mode === 'meet' ? 70 : 88,
        )
      : mode === 'orbit'
        ? w < h
          ? 67
          : 50
        : w < h
          ? 78
          : 56
    camera.near = mode !== 'walk' ? Math.min(2, Math.max(0.23, camera.position.y * 0.003)) : 0.21
    ideal = Math.min(
      devicePixelRatio,
      touch ? 1.55 : 1.65,
      Math.sqrt((touch ? 1000000 : 2360000) / (w * h)),
    )
    renderer.setPixelRatio(ideal)
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    render()
  }
  function step(now: number) {
    frame = 0
    if (!walking()) return
    const dt = Math.min(0.08, Math.max(0, (now - last) / 1000))
    last = now
    if (keys.size || joystick !== undefined) motionQuality(dt)
    const held = (key: string, arrow: string) => Number(keys.has(key) || keys.has(arrow))
    const x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + stickX
    const z = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') + stickZ
    const distance =
      (dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.2 : 3.25)) /
      Math.max(1, Math.hypot(x, z))
    const level = advance(
      grid,
      camera.position,
      (x * Math.cos(yaw) + z * Math.sin(yaw)) * distance,
      (z * Math.cos(yaw) - x * Math.sin(yaw)) * distance,
    )
    camera.position.y = T.MathUtils.lerp(camera.position.y, level + eye, 1 - Math.exp(-dt * 16))
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    render()
    if (
      [...keys].some((k) => !k.startsWith('Shift')) ||
      stickX ||
      stickZ ||
      Math.abs(camera.position.y - level - eye) > 0.002
    )
      schedule()
    else {
      samples = elapsed = 0
      clearTimeout(recover)
      if (renderer.getPixelRatio() !== ideal) recover = window.setTimeout(restoreQuality, 320)
    }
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
    samples = elapsed = 0
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  }
  function switchTo(next: Mode) {
    clearInput()
    const ticket = ++transition
    mode = next
    season.hidden = next === 'meet'
    if (next !== 'meet') campus.display(false)
    else {
      hint('正在布置秋运会方阵…')
      campus
        .prepareMeet()
        .then(() => {
          if (ticket !== transition || !active) return
          campus.display(true)
          hint(touch ? '秋运会开幕式 · 双指缩放，拖动旋转' : '秋运会开幕式 · 拖动旋转，滚轮缩放')
        })
        .catch(() => {
          if (ticket !== transition || !active) return
          switchTo('orbit')
          hint('开幕式暂时无法载入，请重试')
        })
    }
    viewport.dataset.mode = next
    viewport.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === next))
    })
    orbit.enabled = mode !== 'walk'
    if (mode === 'meet') {
      camera.position.set(242.79092, 20.20318, -367.0429)
      orbit.target.set(192.79587, 9.08769, -366.33924)
      orbit.update()
    } else if (orbit.enabled) {
      const tall = host.clientHeight > host.clientWidth
      camera.position.set(56, tall ? 744 : 477, tall ? 250 : 167)
      orbit.target.copy(focus)
      orbit.update()
      hint(touch ? '拖动旋转 · 双指缩放或平移' : '拖动旋转 · 滚轮缩放 · 右键平移')
    } else {
      const [, x, north, tx, ty, elevation] = places[place]
      camera.position.set(x, floorAt(grid, x, -north) + eye, -north)
      yaw = Math.atan2(x - tx, ty - north)
      pitch = elevation
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
      hint(touch ? '左侧摇杆移动 · 滑动画面环顾' : 'WASD 移动 · 点击画面锁定鼠标 · Esc 释放')
    }
    resize()
  }
  orbit.addEventListener('change', () => {
    if (mode !== 'walk') {
      camera.near = T.MathUtils.clamp(camera.position.y * 0.003, 0.21, 2)
      camera.updateProjectionMatrix()
      redraw()
    }
  })
  window.addEventListener('resize', resize)
  window.addEventListener('blur', clearInput)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInput()
  })
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLSelectElement) return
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
    render()
  })

  const destinations = document.querySelector<HTMLSelectElement>('#places')!
  places.forEach(([name], i) => destinations.add(new Option(name, String(i))))
  destinations.add(new Option('秋运会开幕式', 'meet'))
  destinations.onchange = () => {
    const target = destinations.value
    destinations.value = ''
    destinations.blur()
    if (target === 'meet') return switchTo('meet')
    place = Number(target)
    switchTo('walk')
    hint(places[place][0])
  }
  const season = document.querySelector<HTMLButtonElement>('#season')!
  season.onclick = async () => {
    const winter = season.getAttribute('aria-pressed') !== 'true'
    season.disabled = true
    hint(winter ? '正在载入落叶季…' : '正在载入有叶季…')
    try {
      await campus.change(winter ? 'winter' : 'green')
      season.setAttribute('aria-pressed', String(winter))
      season.setAttribute('aria-label', winter ? '切换有叶季' : '切换落叶季')
      season.querySelector('span')!.textContent = winter ? '落叶季' : '有叶季'
      if (!season.hidden) hint(winter ? '已切换到落叶季' : '已切换到有叶季')
    } catch {
      hint('季节资源暂时无法载入，请重试')
    } finally {
      season.disabled = false
    }
  }
  ready = true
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
      orbit.enabled = mode !== 'walk'
      render()
    },
    show(next: Mode) {
      if (lost) throw new Error('图形环境还未恢复，请刷新页面后重试。')
      active = true
      paused = false
      place = 0
      campus.play()
      switchTo(next)
    },
    hide() {
      ++transition
      campus.stop()
      active = false
      orbit.enabled = false
      clearInput()
    },
  }
}
