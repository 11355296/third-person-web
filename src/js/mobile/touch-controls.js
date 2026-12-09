import emitter from '../utils/event/event-bus.js'

/**
 * 触屏控制（手机适配）
 * - 左下虚拟摇杆：移动（映射 WASD 状态）
 * - 右下按钮：跳 / 攻击 / 挖掘
 * - 屏幕拖动：视角（复用 input:mouse_move 事件）
 */
export default class TouchControls {
  constructor(experience) {
    this.experience = experience
    // UI 缩放对所有环境生效（桌面模式渲染的手机也需要）
    this.applyUiScale()
    window.addEventListener('resize', () => this.applyUiScale())
    this.active = 'ontouchstart' in window || navigator.maxTouchPoints > 0
    if (!this.active) return

    this.joy = { id: null, origin: null }
    this.look = { id: null, lastX: 0, lastY: 0 }

    this.buildUI()
    this.bind()
    this.watchOrientation()
  }

  applyUiScale() {
    // 按视口高度比例：电脑(1080)不缩，手机横屏(400-500)缩到 0.43 左右
    const vh = window.innerHeight
    const vw = window.innerWidth
    let scale = 1
    if (vh < 950) scale = Math.max(0.4, vh / 950)
    if (vw > 1800 && vh > 900) scale = 1 // 桌面模式宽屏不缩
    document.documentElement.style.setProperty('--ui-scale', String(Number(scale.toFixed(2))))
  }

  watchOrientation() {
    const hint = document.createElement('div')
    hint.className = 'mobile-portrait-hint'
    hint.innerHTML = '<div class="hint-icon">📱</div><div>请把手机横过来<br>横屏游玩体验更好</div><div class="hint-continue">继续竖屏游玩</div>'
    hint.querySelector('.hint-continue').addEventListener('click', () => {
      hint.dataset.dismissed = '1'
      hint.classList.remove('show')
    })
    document.body.appendChild(hint)

    const update = () => {
      const portrait = window.matchMedia('(orientation: portrait)').matches
      if (hint.dataset.dismissed === '1') { hint.classList.remove('show'); return }
      hint.classList.toggle('show', portrait)
      // 竖屏时暂停游戏输入，避免误触
      if (portrait && this.experience.input) {
        this.experience.input.keys.forward = false
        this.experience.input.keys.backward = false
        this.experience.input.keys.left = false
        this.experience.input.keys.right = false
      }
    }
    window.addEventListener('orientationchange', update)
    window.addEventListener('resize', update)
    update()


  }

  buildUI() {
    const style = document.createElement('style')
    style.textContent = `
      .tc-joy{position:fixed;left:24px;bottom:120px;width:150px;height:150px;border-radius:50%;
        background:rgba(255,255,255,.08);border:2px solid rgba(255,255,255,.25);
        touch-action:none;z-index:5000;user-select:none;pointer-events:auto}
      .tc-knob{position:absolute;left:43px;top:43px;width:62px;height:62px;border-radius:50%;
        background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.5);pointer-events:none}
      .tc-btns{position:fixed;right:18px;bottom:100px;display:flex;flex-direction:column;gap:12px;z-index:5000}
      .tc-btn{width:78px;height:78px;font-size:26px;border-radius:50%;background:rgba(255,255,255,.14);
        border:2px solid rgba(255,255,255,.3);color:#fff;font-size:22px;display:flex;
        align-items:center;justify-content:center;touch-action:none;user-select:none;
        -webkit-tap-highlight-color:transparent;pointer-events:auto}
      .tc-btn:active{background:rgba(255,255,255,.4)}
    `
    document.head.appendChild(style)

    const joy = document.createElement('div')
    joy.className = 'tc-joy'
    joy.innerHTML = '<div class="tc-knob"></div>'
    document.body.appendChild(joy)
    this.joyEl = joy
    this.knobEl = joy.querySelector('.tc-knob')

    const btns = document.createElement('div')
    btns.className = 'tc-btns'
    btns.innerHTML = `
      <div class="tc-btn" data-act="person">👁</div>
      <div class="tc-btn" data-act="mine">⛏</div>
      <div class="tc-btn" data-act="attack">👊</div>
      <div class="tc-btn" data-act="jump">⬆</div>
    `
    document.body.appendChild(btns)
    this.btnsEl = btns
  }

  bind() {
    const input = this.experience.input
    const canvas = this.experience.canvas

    // ===== 摇杆 =====
    const joyStart = (e) => {
      e.preventDefault()
      const t = e.changedTouches[0]
      const r = this.joyEl.getBoundingClientRect()
      this.joy.id = t.identifier
      this.joy.origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
    const joyMove = (e) => {
      const t = [...e.touches].find((t) => t.identifier === this.joy.id)
      if (!t || !this.joy.origin) return
      e.preventDefault()
      let dx = t.clientX - this.joy.origin.x
      let dy = t.clientY - this.joy.origin.y
      const len = Math.hypot(dx, dy)
      const max = 40
      if (len > max) { dx = dx / len * max; dy = dy / len * max }
      this.knobEl.style.transform = `translate(${dx}px, ${dy}px)`
      const nx = dx / max
      const ny = dy / max
      input.keys.left = nx < -0.3
      input.keys.right = nx > 0.3
      input.keys.forward = ny < -0.3
      input.keys.backward = ny > 0.3
    }
    const joyEnd = (e) => {
      const t = [...e.changedTouches].find((t) => t.identifier === this.joy.id)
      if (!t) return
      this.joy.id = null
      this.knobEl.style.transform = 'translate(0,0)'
      input.keys.forward = input.keys.backward = input.keys.left = input.keys.right = false
    }
    this.joyEl.addEventListener('touchstart', joyStart, { passive: false })
    this.joyEl.addEventListener('touchmove', joyMove, { passive: false })
    this.joyEl.addEventListener('touchend', joyEnd)
    this.joyEl.addEventListener('touchcancel', joyEnd)

    // ===== 视角拖动 =====
    const lookStart = (e) => {
      if (e.target.closest('.tc-joy, .tc-btns')) return
      const t = e.changedTouches[0]
      this.look.id = t.identifier
      this.look.lastX = t.clientX
      this.look.lastY = t.clientY
      this.look.startX = t.clientX
      this.look.startY = t.clientY
      this.look.startTime = Date.now()
    }
    const lookMove = (e) => {
      const t = [...e.touches].find((t) => t.identifier === this.look.id)
      if (!t) return
      const dx = t.clientX - this.look.lastX
      const dy = t.clientY - this.look.lastY
      this.look.lastX = t.clientX
      this.look.lastY = t.clientY
      if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3) {
        emitter.emit('input:mouse_move', { movementX: dx * 3.0, movementY: dy * 3.0 })
      }
    }
    const lookEnd = (e) => {
      const t = [...e.changedTouches].find((t) => t.identifier === this.look.id)
      if (!t) return
      this.look.id = null
      // 短按+小位移 = 点击破坏方块（MC 式）
      const dx = t.clientX - (this.look.startX ?? t.clientX)
      const dy = t.clientY - (this.look.startY ?? t.clientY)
      const moved = Math.hypot(dx, dy)
      const elapsed = Date.now() - (this.look.startTime ?? Date.now())
      if (moved < 14 && elapsed < 500) {
        emitter.emit('input:mouse_down', { button: 0 })
        emitter.emit('input:mouse_up', { button: 0 })
      }
    }
    document.addEventListener('touchstart', lookStart, { passive: true })
    document.addEventListener('touchmove', lookMove, { passive: true })
    document.addEventListener('touchend', lookEnd)
    document.addEventListener('touchcancel', lookEnd)

    // ===== 按钮 =====
    this.btnsEl.querySelectorAll('.tc-btn').forEach((btn) => {
      const act = btn.dataset.act
      const down = (e) => {
        e.preventDefault()
        if (act === 'jump') input.updateKey(' ', true)
        else if (act === 'person') emitter.emit('camera:toggle_person')
        else if (act === 'attack') input.updateKey('z', true)
        else if (act === 'mine') {
          input.mouse.left = true
          emitter.emit('input:mouse_down', { button: 0 })
        }
      }
      const up = () => {
        if (act === 'jump') input.updateKey(' ', false)
        else if (act === 'attack') input.updateKey('z', false)
        else if (act === 'mine') {
          input.mouse.left = false
          emitter.emit('input:mouse_up', { button: 0 })
        }
      }
      btn.addEventListener('touchstart', down, { passive: false })
      btn.addEventListener('touchend', up)
      btn.addEventListener('touchcancel', up)
    })
  }
}
