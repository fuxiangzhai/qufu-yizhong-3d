import { downloadOpening } from './opening'
import type { Explorer, Mode } from './explorer'

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const all = (s: string) => document.querySelectorAll<HTMLButtonElement>(s)
const picture = (name: string) => import.meta.env.BASE_URL + 'art/' + name + '.webp?v=47'
const views = [
  ['front', '明德广场', '广场两侧的弧形教学楼和中央雕像'],
  ['hall', '弘毅楼', '教学楼前的荷塘与临水步道'],
  ['walk', '圣贤廊', '树荫下的木色长廊'],
  ['science', '东院', '球顶建筑、环廊与远处的田径场'],
  ['track', '田径场', '红色跑道、浅绿看台和绿茵场'],
  ['plaza', '南门俯瞰', '从南门上空俯瞰明德广场'],
]
const pad = (n: number) => String(n).padStart(2, '0')
const gallery = $<HTMLDialogElement>('#gallery')
const guide = $<HTMLDialogElement>('#guide')
const home = $('#home')
const explore = $('#explore')
const backdrop = $('#backdrop')
let current = 0
let serial = 0

function selectView(i: number) {
  current = (i + views.length) % views.length
  const [id, title, alt] = views[current]
  $('#number').textContent = pad(current + 1)
  $('#view-name').textContent = title
  $('.rail i').style.width = ((current + 1) * 100) / views.length + '%'
  all('#thumbnails button').forEach((b, n) => b.setAttribute('aria-pressed', String(current === n)))
  const photo = $<HTMLImageElement>('#gallery img')
  if (gallery.open) {
    photo.src = picture(id)
    photo.alt = alt
    $('#gallery p').textContent = title + ' · Blender 渲染'
  }
  const token = ++serial
  if (backdrop.lastElementChild?.id === 'hero-' + id) return
  const img = new Image()
  img.id = 'hero-' + id
  img.alt = alt + '，Blender 渲染'
  img.style.opacity = '0'
  img.srcset = picture(id + '-sm') + ' 1112w, ' + picture(id) + ' 2220w'
  img.sizes = '(max-width: 650px) 1100px, 100vw'
  img.src = picture(id)
  img
    .decode()
    .then(() => {
      if (serial !== token) return
      const old = Array.from(backdrop.children)
      backdrop.append(img)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          img.style.opacity = '1'
        }),
      )
      setTimeout(() => old.forEach((el) => el.remove()), 700)
    })
    .catch(() => {
      if (serial === token) backdrop.replaceChildren(imgWithSource(id + '-sm', alt))
    })
}

function imgWithSource(id: string, alt: string) {
  const img = new Image()
  img.src = picture(id)
  img.alt = alt
  return img
}
backdrop.children[0].id = 'hero-front'
views.forEach(([id, title], i) => {
  const button = document.createElement('button')
  button.append(imgWithSource(id + '-thumb', ''))
  button.title = title
  button.setAttribute('aria-label', '切换到' + title)
  button.addEventListener('click', () => selectView(i))
  $('#thumbnails').append(button)
})
selectView(0)
all('[data-step]').forEach((b) => (b.onclick = () => selectView(current + Number(b.dataset.step))))
$('#expand').onclick = () => {
  gallery.showModal()
  selectView(current)
}
$('#about').onclick = () => $<HTMLDialogElement>('#info').showModal()
all('[data-guide]').forEach(
  (b) =>
    (b.onclick = () => {
      explorer?.pause()
      guide.showModal()
    }),
)
all('dialog .dismiss').forEach((b) => (b.onclick = () => b.closest('dialog')!.close()))
document.querySelectorAll('dialog').forEach((dialog) =>
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (
      dialog === gallery ||
      e.clientX < box.left ||
      e.clientX > box.right ||
      e.clientY < box.top ||
      e.clientY > box.bottom
    )
      dialog.close()
  }),
)

window.addEventListener('keydown', (e) => {
  if (home.hidden || home.inert || (document.querySelector('dialog[open]') && !gallery.open)) return
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault()
    selectView(current + (e.key === 'ArrowRight' ? 1 : -1))
  }
})
for (const el of [home, gallery]) {
  let start: Touch | undefined
  el.addEventListener(
    'touchstart',
    (e) => {
      start = e.touches.length === 1 ? e.touches[0] : undefined
    },
    { passive: true },
  )
  el.addEventListener(
    'touchend',
    (e) => {
      if (!start || !e.changedTouches.length) return
      const dx = e.changedTouches[0].clientX - start.clientX
      const dy = e.changedTouches[0].clientY - start.clientY
      if (Math.abs(dx) > Math.max(52, Math.abs(dy) * 1.8)) selectView(current + (dx < 0 ? 1 : -1))
      start = undefined
    },
    { passive: true },
  )
}

let explorer: Explorer | undefined
let lastEntry: HTMLButtonElement
function leave() {
  explorer?.hide()
  explore.hidden = true
  home.hidden = false
  lastEntry?.focus({ preventScroll: true })
}

function showError(text: string) {
  leave()
  $('#issue p').textContent = text
  $<HTMLDialogElement>('#issue').showModal()
}

const loading = $('#loading')
const cancel = $<HTMLButtonElement>('#cancel-load')
let pending: AbortController | undefined
function closeLoading() {
  home.inert = false
  loading.hidden = true
  pending = undefined
}
cancel.onclick = () => {
  pending?.abort()
  closeLoading()
  lastEntry?.focus()
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pending) cancel.click()
})
all('[data-start]').forEach((button) =>
  button.addEventListener('click', async () => {
    lastEntry = button
    if (pending) return
    const request = new AbortController()
    pending = request
    const signal = request.signal
    try {
      if (!explorer) {
        loading.hidden = false
        home.inert = true
        cancel.focus({ preventScroll: true })
        const bar = $<HTMLProgressElement>('#load-progress')
        const info = $('#load-size')
        $('#load-label').textContent = '正在载入校园…'
        const [engine, assets] = await Promise.all([
          import('./explorer'),
          downloadOpening(button.dataset.start === 'walk', signal, (bytes, total, done) => {
            if (signal.aborted) return
            bar.max = total
            bar.value = Math.min(bytes, total)
            info.textContent =
              (bytes / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MiB'
            if (done) $('#load-label').textContent = '正在启动三维漫游…'
          }),
        ])
        signal.throwIfAborted()
        explorer = await engine.createExplorer(showError, assets, signal)
      }
      home.hidden = true
      explore.hidden = false
      explorer.show(button.dataset.start as Mode)
      $('#return').focus({ preventScroll: true })
    } catch (err) {
      if (signal.aborted) return
      request.abort()
      console.error(err)
      showError(
        err instanceof Error && /[\u4e00-\u9fa5]/.test(err.message)
          ? err.message
          : '请检查网络和浏览器的 WebGL 2 支持。你仍可以在首页浏览六幅校园渲染图。',
      )
    } finally {
      if (pending === request) closeLoading()
    }
  }),
)
$('#return').onclick = leave
$('#reset').onclick = () => explorer?.reset()
all('[data-mode]').forEach((btn) => (btn.onclick = () => explorer?.mode(btn.dataset.mode as Mode)))
guide.addEventListener('close', () => {
  if (!explore.hidden) explorer?.resume()
})
