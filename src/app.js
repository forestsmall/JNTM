/**
 * JNTM 桌面宠物核心逻辑
 * 基于单张图片 + CSS 动画实现多种动作效果
 */

// ========== 音效管理器 ==========

class SoundManager {
  constructor() {
    this.audioContext = null;
    this.audioBuffer = null;       // 点击音效
    this.danceBuffer = null;       // 跳舞背景音乐
    this.isLoaded = false;
    this.isLoading = false;
    this.musicMuted = true;        // 默认关闭背景音乐，用户需手动开启
  }

  /**
   * 读取文件的 ArrayBuffer（兼容 Electron 和浏览器）
   */
  _readFile(relativePath) {
    if (typeof require !== 'undefined') {
      const fs = require('fs');
      const path = require('path');
      const buffer = fs.readFileSync(path.join(__dirname, relativePath));
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    } else {
      return fetch(relativePath).then(r => r.arrayBuffer());
    }
  }

  /**
   * 初始化 AudioContext 并预加载所有音效
   */
  async init() {
    if (this.isLoaded || this.isLoading) return;
    this.isLoading = true;

    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

      // 并行加载点击音效和跳舞背景音乐
      const [clickData, danceData] = await Promise.all([
        this._readFile('../assets/click.mp3'),
        this._readFile('../assets/dance.mp3')
      ]);

      const [clickBuffer, danceBuffer] = await Promise.all([
        this.audioContext.decodeAudioData(clickData),
        this.audioContext.decodeAudioData(danceData)
      ]);

      this.audioBuffer = clickBuffer;
      this.danceBuffer = danceBuffer;
      this.isLoaded = true;
      console.log('[SoundManager] 音效加载成功',
        '| 点击:', clickBuffer.duration.toFixed(2) + 's',
        '| 跳舞:', danceBuffer.duration.toFixed(2) + 's');
    } catch (err) {
      console.warn('[SoundManager] 音效加载失败，将静默运行:', err.message);
      this.isLoaded = false;
    } finally {
      this.isLoading = false;
    }
  }

  /**
   * 播放通用音效（点击等）
   */
  play() {
    this._playBuffer(this.audioBuffer);
  }

  /**
   * 播放跳舞背景音乐，返回 Promise，音乐结束时 resolve
   * 受 musicMuted 开关控制（默认关闭，需手动开启）
   */
  playDanceBGM() {
    if (this.musicMuted) return Promise.resolve();
    return this._playBuffer(this.danceBuffer);
  }

  _playBuffer(buffer) {
    if (!buffer || !this.audioContext) return Promise.resolve();

    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }

    return new Promise((resolve) => {
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(this.audioContext.destination);
      source.start(0);
      source.onended = () => {
        source.disconnect();
        resolve();
      };
    });
  }

  /**
   * 切换背景音乐开关
   */
  toggleMusic() {
    this.musicMuted = !this.musicMuted;
    return this.musicMuted;
  }
}

// 全局音效实例
const soundManager = new SoundManager();


// ========== 桌面宠物主类 ==========

class DesktopPet {
  constructor() {
    // DOM 元素
    this.container = document.getElementById('pet-container');
    this.wrapper = document.getElementById('pet-wrapper');
    this.image = document.getElementById('pet-image');
    this.bubble = document.getElementById('bubble');
    this.bubbleText = document.getElementById('bubble-text');
    this.menu = document.getElementById('menu');

    // 状态
    this.state = 'idle'; // idle, walk, jump, dance, sit, sleep, drag
    this.facing = 'right'; // right, left
    this.isDragging = false;
    this.dragOffset = { x: 0, y: 0 };
    this.position = { x: 0, y: 0 };

    // 自动游走
    this.walkTimer = null;
    this.idleTimer = null;
    this.autoWalkInterval = null;

    // 跳舞锁定（音乐播完前不切换状态）
    this.isDancing = false;

    // 状态锁（sit/sleep 期间锁定60秒，不被自动行为打断）
    this.stateLock = false;
    this.stateLockTimer = null;

    // 精灵动画
    this.frames = {};               // { action: [src1, src2, ...] }
    this.animFrame = 0;             // 当前帧索引
    this.animTimer = null;          // 帧切换定时器
    this.currentSpriteAction = null; // 当前正在播放的精灵动作

    // 屏幕边界
    this.screenWidth = window.screen.width || 1920;
    this.screenHeight = window.screen.height || 1080;

    // 气泡台词库
    this.quotes = {
      idle: ['无聊鸭...', '在发呆~', '想打篮球了', '鸡你太美~', '等什么呢'],
      walk: ['溜达溜达', '去看看', '走走走', '逛逛~'],
      jump: ['起飞！', '芜湖！', '跳跃！', '冲鸭！'],
      dance: ['只因你太美', '篮球舞', '动感光波', '摇摆~'],
      sit: ['歇会儿', '坐下了', '休息中...', '累啦'],
      sleep: ['zzz...', '睡着了...', '梦里打篮球', '呼...'],
      click: ['哎哟！', '别点我！', '害羞~', '干嘛鸭', '轻点儿！']
    };

    this.init();
  }

  init() {
    this.bindEvents();
    this.startAutoBehavior();
    this.showBubble('你好鸭！我是JNTM~', 3000);
    // 预加载音效（异步，不阻塞界面）
    this.initSound();
    // 预加载精灵动画帧
    this.loadFrames('sleep');
    this.loadFrames('sit');
  }

  // ========== 精灵动画 ==========

  async loadFrames(action) {
    if (this.frames[action]) return this.frames[action];

    const frameList = [];
    const baseDir = `../assets/frames/${action}`;
    let i = 1;
    while (true) {
      const num = String(i).padStart(2, '0');
      const src = `${baseDir}/pet_${action}_${num}.png`;
      try {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = src;
        });
        frameList.push(src);
        i++;
      } catch (e) {
        break;
      }
    }
    this.frames[action] = frameList;
    console.log(`[Pet] Loaded ${frameList.length} frames for ${action}`);
    return frameList;
  }

  startSpriteAnim(action, fps = 2, loop = true) {
    this.stopSpriteAnim();
    const frames = this.frames[action];
    if (!frames || frames.length === 0) return false;

    this.currentSpriteAction = action;
    this.animFrame = 0;
    this.image.src = frames[0];

    const interval = 1000 / fps;
    this.animTimer = setInterval(() => {
      if (this.currentSpriteAction !== action) return;
      this.animFrame++;
      if (this.animFrame >= frames.length) {
        if (loop) {
          this.animFrame = 0;
        } else {
          this.stopSpriteAnim();
          return;
        }
      }
      this.image.src = frames[this.animFrame];
    }, interval);
    return true;
  }

  stopSpriteAnim() {
    if (this.animTimer) {
      clearInterval(this.animTimer);
      this.animTimer = null;
    }
    this.currentSpriteAction = null;
  }

  // ========== 状态锁（sit/sleep 保持一分钟） ==========

  lockState(duration = 60000) {
    this.unlockState();
    this.stateLock = true;
    this.stateLockTimer = setTimeout(() => {
      this.stateLock = false;
      this.stateLockTimer = null;
      // 锁到期后自动恢复 idle
      if (this.state === 'sit' || this.state === 'sleep') {
        this.setState('idle');
      }
    }, duration);
  }

  unlockState() {
    this.stateLock = false;
    if (this.stateLockTimer) {
      clearTimeout(this.stateLockTimer);
      this.stateLockTimer = null;
    }
  }

  async initSound() {
    // 等待首次用户交互后再初始化 AudioContext
    // （浏览器 autoplay policy 要求）
    const resumeAndInit = async () => {
      if (!soundManager.isLoaded && !soundManager.isLoading) {
        await soundManager.init();
      }
    };

    // 在 Electron 中直接初始化，浏览器中等待交互
    if (typeof require !== 'undefined') {
      await resumeAndInit();
    } else {
      // 浏览器：等待首次用户交互
      const handler = () => {
        resumeAndInit();
        document.removeEventListener('click', handler);
        document.removeEventListener('touchstart', handler);
      };
      document.addEventListener('click', handler);
      document.addEventListener('touchstart', handler);
    }
  }

  // ========== 事件绑定 ==========

  bindEvents() {
    // 拖拽
    this.container.addEventListener('mousedown', this.onDragStart.bind(this));
    document.addEventListener('mousemove', this.onDragMove.bind(this));
    document.addEventListener('mouseup', this.onDragEnd.bind(this));

    // 点击宠物
    this.image.addEventListener('click', this.onPetClick.bind(this));

    // 右键菜单
    this.container.addEventListener('contextmenu', this.onContextMenu.bind(this));

    // 菜单按钮
    this.menu.querySelectorAll('button[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;

        // 如果正在跳舞且选了其他动作，解除跳舞锁
        if (this.isDancing && action !== 'dance') {
          this.isDancing = false;
          if (this.danceTimer) {
            clearTimeout(this.danceTimer);
            this.danceTimer = null;
          }
        }

        this.setState(action);
        this.menu.classList.add('hidden');
        soundManager.play();
        // 跳舞：锁定状态 + 播放 BGM，音乐结束后恢复
        if (action === 'dance') {
          this.startDance();
        }
      });
    });

    // 音乐开关按钮
    const musicBtn = document.getElementById('music-toggle');
    musicBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isMuted = soundManager.toggleMusic();
      musicBtn.classList.toggle('muted', isMuted);
      musicBtn.classList.toggle('unmuted', !isMuted);
      musicBtn.title = isMuted ? '音乐已关' : '音乐已开';
      // 点音乐开关不关闭菜单
    });

    // 点击菜单和宠物以外的地方关闭菜单
    document.addEventListener('click', (e) => {
      if (!this.menu.contains(e.target) && !this.container.contains(e.target)) {
        this.menu.classList.add('hidden');
      }
    });
  }

  // ========== 拖拽逻辑 ==========

  onDragStart(e) {
    if (e.button !== 0) return; // 只响应左键
    this.isDragging = true;
    
    // 使用 screenX/screenY 获取屏幕坐标，更精确
    this.dragStartScreenX = e.screenX;
    this.dragStartScreenY = e.screenY;

    // 获取当前窗口位置
    const bounds = window.api ? window.api.getWindowBounds() : { x: 0, y: 0 };
    this.position.x = bounds.x || 0;
    this.position.y = bounds.y || 0;

    this.setState('drag');
  }

  onDragMove(e) {
    if (!this.isDragging) return;

    const dx = e.screenX - this.dragStartScreenX;
    const dy = e.screenY - this.dragStartScreenY;

    // 更新目标位置
    const newX = this.position.x + dx;
    const newY = this.position.y + dy;

    // 移动窗口（Electron环境下）
    if (window.api && window.api.moveWindow) {
      window.api.moveWindow(newX, newY);
    }
    
    // 更新基准位置为当前位置（避免累积误差）
    this.position.x = newX;
    this.position.y = newY;
    this.dragStartScreenX = e.screenX;
    this.dragStartScreenY = e.screenY;
  }

  onDragEnd() {
    if (!this.isDragging) return;
    this.isDragging = false;
    this.setState(this.isDancing ? 'dance' : 'idle');
  }

  // ========== 点击互动 ==========

  onPetClick(e) {
    e.stopPropagation();

    // sit/sleep 状态下点击 → 解锁并恢复 idle
    if (this.state === 'sit' || this.state === 'sleep') {
      this.unlockState();
      this.setState('idle');
      this.spawnChicks(e.clientX, e.clientY);
      soundManager.play();
      this.menu.classList.add('hidden');
      return;
    }

    this.setState('click');
    this.showRandomQuote('click');
    this.spawnChicks(e.clientX, e.clientY);
    soundManager.play();

    // 点击宠物本身也关闭菜单
    this.menu.classList.add('hidden');

    // 0.5秒后恢复（如果正在跳舞则恢复跳舞状态）
    setTimeout(() => {
      if (this.state === 'click') {
        this.setState(this.isDancing ? 'dance' : 'idle');
      }
    }, 500);
  }

  spawnChicks(x, y) {
    const chicks = ['🐔', '🐤', '🐥', '🐣', '🍗', '鸡', '美', '太', '尼'];
    for (let i = 0; i < 5; i++) {
      const chick = document.createElement('div');
      chick.className = 'float-particle';
      chick.textContent = chicks[Math.floor(Math.random() * chicks.length)];
      chick.style.left = (x + (Math.random() - 0.5) * 70) + 'px';
      chick.style.top = (y + (Math.random() - 0.5) * 40) + 'px';
      chick.style.animationDelay = (Math.random() * 0.3) + 's';
      document.body.appendChild(chick);
      setTimeout(() => chick.remove(), 1000);
    }
  }

  // ========== 右键菜单 ==========

  onContextMenu(e) {
    e.preventDefault();
    this.menu.classList.remove('hidden');
  }

  // ========== 跳舞同步（与 BGM 同步） ==========

  async startDance() {
    this.isDancing = true;
    this.setState('dance');

    if (soundManager.musicMuted) {
      // 音乐关闭时，用 BGM 时长作为跳舞持续时长（无声音）
      const duration = (soundManager.danceBuffer ? soundManager.danceBuffer.duration : 15) * 1000;
      this.danceTimer = setTimeout(() => {
        this.danceTimer = null;
        this.isDancing = false;
        if (this.state === 'dance') {
          this.setState('idle');
        }
      }, duration);
    } else {
      // 音乐开启时，跳舞持续到 BGM 结束
      await soundManager.playDanceBGM();
      this.isDancing = false;
      if (this.state === 'dance') {
        this.setState('idle');
      }
    }
  }

  // ========== 状态管理 ==========

  setState(newState) {
    // 停止之前的精灵动画
    const wasSprite = this.currentSpriteAction;
    this.stopSpriteAnim();

    // 如果之前用了精灵动画，恢复默认图片
    if (wasSprite) {
      this.image.src = '../assets/pet.png';
    }

    // 清除旧状态动画
    this.wrapper.className = 'pet-wrapper';

    // 清除旧状态的特殊处理
    if (this.state === 'sleep') {
      this.wrapper.querySelectorAll('.zzz').forEach(el => el.remove());
    }

    this.state = newState;

    // sit/sleep 锁定60秒，其他状态解锁
    if (newState === 'sit' || newState === 'sleep') {
      this.lockState(60000);
    } else {
      this.unlockState();
    }

    // 状态特殊处理
    switch (newState) {
      case 'sleep':
        // 优先使用精灵动画，无帧时回落 CSS 动画
        const used = this.startSpriteAnim('sleep', 2);
        if (!used) {
          this.wrapper.classList.add('anim-sleep');
        }
        this.showZzz();
        break;
      case 'walk':
        this.wrapper.classList.add('anim-walk');
        this.startWalking();
        break;
      case 'sit':
        // 优先使用精灵动画，无帧时回落 CSS 动画
        const sitUsed = this.startSpriteAnim('sit', 1);
        if (!sitUsed) {
          this.wrapper.classList.add('anim-sit');
        }
        this.showRandomQuote('sit');
        break;
      case 'dance':
        this.wrapper.classList.add('anim-dance');
        this.showRandomQuote('dance');
        break;
      case 'jump':
        this.wrapper.classList.add('anim-jump');
        this.showRandomQuote('jump');
        break;
      default:
        this.wrapper.classList.add(`anim-${newState}`);
        break;
    }
  }

  showZzz() {
    const configs = [
      { top: '25%', right: '35px', size: '10px', delay: '0s' },
      { top: '15%', right: '20px', size: '14px', delay: '0.5s' },
      { top: '5%',  right: '5px',  size: '18px', delay: '1.0s' }
    ];
    configs.forEach(cfg => {
      const z = document.createElement('div');
      z.className = 'zzz';
      z.textContent = 'z';
      z.style.top = cfg.top;
      z.style.right = cfg.right;
      z.style.fontSize = cfg.size;
      z.style.animationDelay = cfg.delay;
      this.wrapper.appendChild(z);
    });
  }

  // ========== 自动行为 ==========

  startAutoBehavior() {
    // 定期切换状态，让宠物有生命感
    this.autoWalkInterval = setInterval(() => {
      if (this.isDragging || this.state === 'drag') return;
      if (this.isDancing) return; // 跳舞时不自动切换
      if (this.stateLock) return; // sit/sleep 锁定期间不自动切换

      const rand = Math.random();
      if (rand < 0.3) {
        this.setState('idle');
      } else if (rand < 0.6) {
        this.setState('walk');
      } else if (rand < 0.75) {
        this.setState('sit');
      } else if (rand < 0.85) {
        this.setState('jump');
      } else if (rand < 0.95) {
        this.startDance();
      } else {
        this.setState('sleep');
      }
    }, 5000); // 每5秒可能切换一次状态
  }

  startWalking() {
    // 模拟在屏幕上游走的逻辑
    // 在 Electron 环境中可以通过 IPC 移动窗口
    this.showRandomQuote('walk');
  }

  // ========== 气泡对话 ==========

  showBubble(text, duration = 2500) {
    this.bubbleText.textContent = text;
    this.bubble.classList.remove('hidden');

    clearTimeout(this.bubbleTimer);
    this.bubbleTimer = setTimeout(() => {
      this.bubble.classList.add('hidden');
    }, duration);
  }

  showRandomQuote(category) {
    const quotes = this.quotes[category] || this.quotes.idle;
    const text = quotes[Math.floor(Math.random() * quotes.length)];
    this.showBubble(text);
  }

  // ========== 窗口移动（Electron 桥接） ==========

  moveWindow(dx, dy) {
    if (window.moveTo) {
      // 浏览器环境（用于调试）
      const x = window.screenX + dx;
      const y = window.screenY + dy;
      window.moveTo(x, y);
    }
  }
}

// ========== 启动 ==========

// 浏览器环境直接启动（调试用）
if (typeof require === 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    window.pet = new DesktopPet();
  });
} else {
  // Electron 环境
  const { ipcRenderer } = require('electron');
  window.api = {
    getWindowBounds: () => ipcRenderer.sendSync('get-window-bounds'),
    moveWindow: (x, y) => ipcRenderer.send('set-position', { x, y })
  };
  window.pet = new DesktopPet();
}
