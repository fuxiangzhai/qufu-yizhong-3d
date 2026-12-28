import { downloadOpening } from './opening'
import type { Explorer, Mode } from './explorer'

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const all = (s: string) => document.querySelectorAll<HTMLButtonElement>(s)
const picture = (name: string) => import.meta.env.BASE_URL + 'art/' + name + '.webp?v=68'
const views = [
  ['front', '明德广场', '斜阳下的弧形教学楼、镜池与石像'],
  ['gate', '南门日常', '从春秋西路望向南门的白色檐顶和玻璃门楼'],
  ['plinth', '石桥与双翼', '沿石桥望向石像和弧形楼顶的“曲阜一中”四个大字'],
  ['campus', '校园鸟瞰', '从南侧俯瞰东西操场、教学楼和北区公寓'],
  ['avenue', '春秋西路', '夕阳下的校门、林荫路和过街天桥'],
  ['terrace', '广场暮色', '入夜的明德广场，镜池两侧的路灯和教室窗灯亮起'],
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
  const width = id === 'gate' ? 1920 : 1440
  img.srcset = `${picture(id + '-sm')} 1112w, ${picture(id)} ${width}w`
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
