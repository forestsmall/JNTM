/**
 * JNTM 桌面宠物核心逻辑
 * 基于单张图片 + CSS 动画实现多种动作效果
 */

// ========== 音效管理器 ==========

class SoundManager {
  constructor() {
    this.audioContext = null;
    this.audioBuffer = null;       // 点击音效
    this.sleepSnoreBuffer = null;  // 睡觉打鼾音效
    this.isLoaded = false;
    this.isLoading = false;
    this.musicMuted = true;        // 默认静音
    this.bgmGain = null;           // BGM 音量控制节点
    this.bgmSource = null;         // 当前 BGM 播放源
    this.snoreSource = null;       // 当前打鼾播放源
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

      // 创建 BGM 音量控制节点
      this.bgmGain = this.audioContext.createGain();
      this.bgmGain.gain.value = 0; // 默认静音
      this.bgmGain.connect(this.audioContext.destination);

      // 并行加载点击音效和打鼾音效
      const [clickData, snoreData] = await Promise.all([
        this._readFile('../assets/click.mp3'),
        this._readFile('../assets/sleep_snore.mp3')
      ]);

      const [clickBuffer, snoreBuffer] = await Promise.all([
        this.audioContext.decodeAudioData(clickData),
        this.audioContext.decodeAudioData(snoreData)
      ]);

      this.audioBuffer = clickBuffer;
      this.sleepSnoreBuffer = snoreBuffer;
      this.isLoaded = true;
      console.log('[SoundManager] 音效加载成功',
        '| 点击:', clickBuffer.duration.toFixed(2) + 's',
        '| 打鼾:', snoreBuffer.duration.toFixed(2) + 's');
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
   * 切换背景音乐开关（实时静音/取消静音）
   */
  toggleMusic() {
    this.musicMuted = !this.musicMuted;
    if (this.bgmGain) {
      this.bgmGain.gain.value = this.musicMuted ? 0 : 1;
    }
    return this.musicMuted;
  }

  /**
   * 立即停止 BGM（stop 音频源 + 断开 gain 节点，双重保障）
   */
  stopBGM() {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
      } catch (e) {
        // 已停止或状态异常，忽略
      }
      this.bgmSource = null;
    }
    if (this.bgmGain && this.audioContext) {
      this.bgmGain.disconnect();
      this.bgmGain = this.audioContext.createGain();
      this.bgmGain.gain.value = this.musicMuted ? 0 : 1;
      this.bgmGain.connect(this.audioContext.destination);
    }
  }

  /**
   * 播放打鼾音效（循环，走 bgmGain 受静音开关控制）
   */
  playSleepSnore() {
    if (!this.sleepSnoreBuffer || !this.audioContext || !this.bgmGain) return;

    // 先停掉之前的
    this.stopSleepSnore();

    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume();
    }

    const loop = () => {
      // 如果已被停止，不再创建新 source
      if (!this.snoreSource) return;

      const source = this.audioContext.createBufferSource();
      source.buffer = this.sleepSnoreBuffer;
      source.connect(this.bgmGain);
      this.snoreSource = source;
      source.start(0);
      source.onended = () => {
        source.disconnect();
        // 当前 source 结束后，如果还是同一个播放会话，继续循环
        if (this.snoreSource === source) {
          this.snoreSource = null;
          loop();
        }
      };
    };

    this.snoreSource = {}; // 占位标记，表示循环已启动
    loop();
  }

  /**
   * 停止打鼾音效
   */
  stopSleepSnore() {
    if (this.snoreSource) {
      try {
        if (this.snoreSource.stop) {
          this.snoreSource.stop();
        }
      } catch (e) {
        // 已停止则忽略
      }
      this.snoreSource = null;
    }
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
    this.canvas = document.getElementById('pet-canvas');
    this.video = document.getElementById('pet-video');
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

    // 状态锁（sit/sleep 期间锁定60秒，不被自动行为打断）
    this.stateLock = false;
    this.stateLockTimer = null;

    // 精灵动画
    this.frames = {};               // { action: [src1, src2, ...] }
    this.animFrame = 0;             // 当前帧索引
    this.animTimer = null;          // 帧切换定时器
    this.currentSpriteAction = null; // 当前正在播放的精灵动作

    // 视频动作（打篮球、跳跃、跳舞等）
    this.videoActions = {
      basketball: { src: '../assets/basketball.mp4', plays: 3, hasAudio: true },
      jump:       { src: '../assets/jump.mp4',       plays: 2, hasAudio: true },  // 重复一次 = 共播2次
      dance:      { src: '../assets/dance.mp4',      plays: 3, hasAudio: true },
      walk:       { src: '../assets/walk.mp4',       plays: 3, hasAudio: true },
      sit:        { src: '../assets/sit.mp4',        plays: 3, hasAudio: true },
      drink:      { src: '../assets/drink.mp4',      plays: Infinity, hasAudio: true, loopVideo: false, bypassMute: true }
    };
    this.videoAnimId = null;        // Canvas requestAnimationFrame ID
    this.canvasCtx = null;         // Canvas 2D 上下文
    this.isVideoPlaying = false;   // 视频是否正在播放
    this.currentVideoAction = null; // 当前播放的视频动作名
    this.videoPlayCount = 0;       // 当前已播放次数
    this.videoMaxPlays = 0;        // 目标播放次数

    // 喝水提醒
    this.drinkSettings = {
      enabled: true,
      startTime: '08:30',
      endTime: '18:00',
      interval: 30,
      pausePeriods: [['12:30', '14:00']]
    };
    this.drinkPollTimer = null;      // 活跃窗口检测定时器
    this.drinkNextTimer = null;      // 下次喝水提醒倒计时
    this.drinkConfirmed = false;     // 用户已确认喝水
    this._drinkExiting = false;      // 正在退出喝水状态（允许 setState 通过）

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
      click: ['哎哟！', '别点我！', '害羞~', '干嘛鸭', '轻点儿！'],
      basketball: ['🏀 鸡你太美！', '胯下运球！', '后仰跳投！', '三分入网！', '空中接力！', '扣篮！']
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
    this.canvas.addEventListener('click', this.onPetClick.bind(this));

    // 右键菜单
    this.container.addEventListener('contextmenu', this.onContextMenu.bind(this));

    // 菜单按钮
    this.menu.querySelectorAll('button[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;

        // 喝水状态下：菜单操作不能打断喝水
        if (this.state === 'drink') {
          this.showBubble('先喝水再玩~', 2000);
          return;
        }

        this.setState(action);
        this.menu.classList.add('hidden');
        soundManager.play();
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
      // 如果正在播放带音频的视频动作，同步更新视频音量（bypassMute 除外）
      if (this.isVideoPlaying && this.currentVideoAction && this.videoActions[this.currentVideoAction]?.hasAudio) {
        if (!this.videoActions[this.currentVideoAction].bypassMute) {
          this.video.volume = isMuted ? 0 : 1;
        }
      }
      // 点音乐开关不关闭菜单
    });

    // 喝水弹窗按钮
    const drinkYesBtn = document.getElementById('drink-yes');
    const drinkNoBtn = document.getElementById('drink-no');
    if (drinkYesBtn) {
      drinkYesBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.confirmDrink();
      });
    }
    if (drinkNoBtn) {
      drinkNoBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        // 继续保持喝水状态，刷新气泡
        clearTimeout(this.bubbleTimer);
        this.bubbleText.textContent = '喝水了吗';
        this.bubble.classList.remove('hidden');
        soundManager.play();
      });
    }

    // 设置弹窗按钮
    const settingsCloseBtn = document.getElementById('settings-close-btn');
    const settingsCancelBtn = document.getElementById('settings-cancel-btn');
    const settingsSaveBtn = document.getElementById('settings-save-btn');
    const settingsResetBtn = document.getElementById('settings-reset-btn');
    const addPeriodBtn = document.getElementById('add-period-btn');
    const overlay = document.getElementById('drink-settings-overlay');

    if (settingsCloseBtn) settingsCloseBtn.addEventListener('click', () => this.closeDrinkSettings());
    if (settingsCancelBtn) settingsCancelBtn.addEventListener('click', () => this.closeDrinkSettings());
    if (settingsSaveBtn) settingsSaveBtn.addEventListener('click', () => this.saveDrinkSettings());
    if (settingsResetBtn) settingsResetBtn.addEventListener('click', () => this.resetDrinkSettings());
    if (addPeriodBtn) addPeriodBtn.addEventListener('click', () => this.addDrinkPausePeriod());
    // 间隔 +/- 按钮
    const intervalMinus = document.getElementById('interval-minus');
    const intervalPlus = document.getElementById('interval-plus');
    const intervalInput = document.getElementById('drink-interval');
    if (intervalMinus && intervalPlus && intervalInput) {
      intervalMinus.addEventListener('click', () => {
        let val = parseInt(intervalInput.value) || 1;
        val--;
        if (val < 1) val = 60;
        intervalInput.value = val;
      });
      intervalPlus.addEventListener('click', () => {
        let val = parseInt(intervalInput.value) || 60;
        val++;
        if (val > 60) val = 1;
        intervalInput.value = val;
      });
    }
    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) this.closeDrinkSettings();
      });
    }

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
    // 喝水状态下不能拖拽
    if (this.state === 'drink') return;
    // 忽略菜单内的点击，避免音乐开关等按钮触发的 setState('drag') 打断正在播放的视频动作
    if (this.menu.contains(e.target)) return;
    // 忽略喝水弹窗内的点击
    const drinkPopup = document.getElementById('drink-popup');
    if (drinkPopup && drinkPopup.contains(e.target)) return;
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
    this.setState('idle');
  }

  // ========== 点击互动 ==========

  onPetClick(e) {
    e.stopPropagation();

    // 喝水状态下：只能通过"喝啦"退出，其他操作不打断
    if (this.state === 'drink') {
      this.showRandomQuote('click');
      this.spawnChicks(e.clientX, e.clientY);
      soundManager.play();
      return;
    }

    // sit/sleep 状态下点击 → 解锁并恢复 idle
    if (this.state === 'sit' || this.state === 'sleep') {
      this.unlockState();
      this.setState('idle');
      this.spawnChicks(e.clientX, e.clientY);
      soundManager.play();
      this.menu.classList.add('hidden');
      return;
    }

    // 视频动作中点击 → 停止视频，回到 idle
    if (this.isVideoPlaying && this.currentVideoAction && this.currentVideoAction !== 'sit') {
      this.unlockState();
      this.setState('idle');
      this.showRandomQuote('click');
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
        this.setState('idle');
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
    this.menu.classList.toggle('hidden');
  }

  // ========== 视频动作（Canvas 色键抠图实现透明背景） ==========

  /**
   * 渲染视频帧到 Canvas（绿幕抠图：绿色占优像素 → 透明）
   */
  renderVideoFrame() {
    if (!this.isVideoPlaying) return;

    const canvas = this.canvas;
    const ctx = this.canvasCtx;
    const video = this.video;
    const w = canvas.width;
    const h = canvas.height;

    // 居中裁剪视频（保持比例填满 canvas）
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw && vh) {
      const scale = Math.max(w / vw, h / vh);
      const sw = w / scale;
      const sh = h / scale;
      const sx = (vw - sw) / 2;
      const sy = (vh - sh) / 2;
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    } else {
      ctx.drawImage(video, 0, 0, w, h);
    }

    // 绿幕抠图：绿色通道明显高于红/蓝的像素变透明
    const imageData = ctx.getImageData(0, 0, w, h);
    const pixels = imageData.data;
    const minGreenDiff = 35;    // 绿色超出红/蓝此值即判定为绿幕
    const minBrightness = 25;    // 最低亮度（排除过暗像素，如阴影边缘）
    const feather = 20;          // 半透明过渡带宽

    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const greenDominance = g - Math.max(r, b);
      const brightness = (r + g + b) / 3;

      if (greenDominance > minGreenDiff && brightness > minBrightness) {
        // 纯绿幕区域：完全透明
        pixels[i + 3] = 0;
      } else if (greenDominance > (minGreenDiff - feather) && brightness > minBrightness) {
        // 过渡边缘：从半透明平滑渐变到完全透明
        const fade = (greenDominance - (minGreenDiff - feather)) / feather;
        pixels[i + 3] = Math.round((1 - fade) * pixels[i + 3]);
      }
    }
    ctx.putImageData(imageData, 0, 0);

    this.videoAnimId = requestAnimationFrame(() => this.renderVideoFrame());
  }

  /**
   * 启动视频动作（通用：打篮球、跳跃等）
   */
  startVideoAction(action) {
    const config = this.videoActions[action];
    if (!config) return;

    // 停止当前视频（如果有）
    if (this.isVideoPlaying) {
      this.stopVideoAction();
    }

    // 设置视频源
    this.video.src = config.src;
    this.video.load();
    this.currentVideoAction = action;

    // 音频控制：hasAudio 的动作保留视频原声，受静音开关控制（bypassMute 例外：始终播放）
    if (config.hasAudio) {
      this.video.muted = false;
      this.video.volume = config.bypassMute ? 1 : (soundManager.musicMuted ? 0 : 1);
    } else {
      this.video.muted = true;
    }

    // 播放次数控制
    if (config.loopVideo) {
      // 无限循环模式（如喝水提醒）：一直播放直到用户手动关闭
      this.video.loop = true;
    } else {
      // 有限次数模式：通过 ended 事件计数
      this.video.loop = false;
      this.videoPlayCount = 1;
      this.videoMaxPlays = config.plays || 1;

      // 绑定 ended 事件（先清理旧监听，防止残留）
      this.video.removeEventListener('ended', this._onVideoEnded);
      this._onVideoEnded = () => {
        this.videoPlayCount++;
        if (this.videoPlayCount <= this.videoMaxPlays) {
          this.video.currentTime = 0;
          this.video.play().catch(() => {});
        } else {
          this.unlockState();
          if (this.state === action) {
            this.setState('idle');
          }
        }
      };
      this.video.addEventListener('ended', this._onVideoEnded);
    }

    // 设置 Canvas 尺寸匹配宠物 wrapper
    const wrapperRect = this.wrapper.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = wrapperRect.width || 180;
    const h = wrapperRect.height || 200;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;

    // 隐藏图片，显示 Canvas
    this.image.style.display = 'none';
    this.canvas.style.display = 'block';

    // 初始化 Canvas 上下文（绿幕抠图需要像素读取）
    this.canvasCtx = this.canvas.getContext('2d', { willReadFrequently: true });

    // 播放视频
    this.video.currentTime = 0;
    this.video.play().then(() => {
      // 防止竞态：状态已被打断（如点击宠物中断跳舞），不再启视频
      if (this.state !== action) return;
      this.isVideoPlaying = true;
      this.stateLock = true; // 视频播放期间锁定，防止自动行为打断
      this.videoAnimId = requestAnimationFrame(() => this.renderVideoFrame());
    }).catch(err => {
      console.warn('[Pet] 视频播放失败:', err.message);
      this.stopVideoAction();
    });

    this.showRandomQuote(action);
  }

  /**
   * 停止视频动作
   */
  stopVideoAction() {
    this.isVideoPlaying = false;
    this.currentVideoAction = null;
    if (this.videoAnimId) {
      cancelAnimationFrame(this.videoAnimId);
      this.videoAnimId = null;
    }
    this.video.pause();
    this.video.removeEventListener('ended', this._onVideoEnded); // 清理播放次数监听
    this._onVideoEnded = null;
    this.video.muted = true; // 停止时强制静音，防止残留声音
    this.video.src = ''; // 清空视频源，下次切换时重新设置
    this.canvas.style.display = 'none';
    this.image.style.display = 'block';
    this.canvasCtx = null;
  }

  // ========== 状态管理 ==========

  setState(newState) {
    // 喝水状态下：只允许 drink 和 _drinkExiting 时的内部切换
    if (this.state === 'drink' && newState !== 'drink' && !this._drinkExiting) {
      return;
    }

    // 停止之前的精灵动画
    const wasSprite = this.currentSpriteAction;
    this.stopSpriteAnim();

    // 停止视频播放（无条件调用：startVideoAction 会同步隐藏 image/显示 canvas，
    // 但 isVideoPlaying 在 video.play().then() 中异步设置，存在竞态条件。
    // 若 setState 在 play() resolve 之前触发，image 会因为 stopVideoAction 被跳过而永久隐藏）
    this.stopVideoAction();

    // 如果之前用了精灵动画，恢复默认图片
    if (wasSprite) {
      this.image.src = '../assets/pet.png';
    }

    // 清除旧状态动画
    this.wrapper.className = 'pet-wrapper';

    // 清除旧状态的特殊处理
    if (this.state === 'sleep') {
      this.wrapper.querySelectorAll('.zzz').forEach(el => el.remove());
      soundManager.stopSleepSnore();
    }
    if (this.state === 'drink') {
      // 离开喝水状态时隐藏弹窗和气泡
      const popup = document.getElementById('drink-popup');
      if (popup) popup.classList.add('hidden');
      this.bubble.classList.add('hidden');
    }

    this.state = newState;

    // sleep 锁定60秒，视频动作由播放次数自动解锁，其余状态解锁
    const isVideoAction = ['sit', 'walk', 'dance', 'basketball', 'jump', 'drink'].includes(newState);
    if (newState === 'sleep') {
      this.lockState(60000);
    } else if (!isVideoAction) {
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
        soundManager.playSleepSnore();
        break;
      case 'sit':
      case 'walk':
      case 'dance':
      case 'basketball':
      case 'jump':
      case 'drink':
        // 视频动作：由视频 ended 事件控制播放次数，startVideoAction 内部设置 stateLock
        this.startVideoAction(newState);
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
        this.setState('dance');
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

  // ========== 喝水提醒 ==========

  /**
   * 初始化喝水提醒（从 main 进程加载设置并启动）
   * 程序每次打开时：如果已开启且在活跃时间段内，立即触发喝水提醒
   */
  async initDrinkReminder() {
    if (typeof require !== 'undefined') {
      const { ipcRenderer } = require('electron');
      const settings = await ipcRenderer.invoke('get-drink-settings');
      if (settings) {
        this.drinkSettings = settings;
      }
    }
    if (this.drinkSettings.enabled) {
      this._startDrinkPoll();
    }
  }

  /**
   * 检查当前时间是否在喝水提醒活跃时间段内
   * 开始/结束时间 + 暂停时间段 共同定义活跃窗口
   */
  _isInDrinkActiveWindow() {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const [startH, startM] = this.drinkSettings.startTime.split(':').map(Number);
    const [endH, endM] = this.drinkSettings.endTime.split(':').map(Number);
    const startMin = startH * 60 + startM;
    const endMin = endH * 60 + endM;

    // 不在活跃时间段
    if (currentMinutes < startMin || currentMinutes >= endMin) return false;

    // 检查是否在暂停时间段内
    const inPause = (this.drinkSettings.pausePeriods || []).some(([pStart, pEnd]) => {
      const [psH, psM] = pStart.split(':').map(Number);
      const [peH, peM] = pEnd.split(':').map(Number);
      return currentMinutes >= psH * 60 + psM && currentMinutes < peH * 60 + peM;
    });
    return !inPause;
  }

  /**
   * 启动活跃窗口轮询（每30秒检查一次）
   * 用于检测：程序在活跃窗口外打开后，何时进入活跃窗口
   */
  _startDrinkPoll() {
    this._stopDrinkTimers();
    // 立即检查一次（程序刚打开 / 刚开启功能时）
    this._checkAndTriggerDrink();
    // 每30秒轮询
    this.drinkPollTimer = setInterval(() => this._checkAndTriggerDrink(), 30000);
  }

  /**
   * 停止所有喝水提醒定时器
   */
  _stopDrinkTimers() {
    if (this.drinkPollTimer) {
      clearInterval(this.drinkPollTimer);
      this.drinkPollTimer = null;
    }
    if (this.drinkNextTimer) {
      clearTimeout(this.drinkNextTimer);
      this.drinkNextTimer = null;
    }
  }

  /**
   * 检查并触发喝水提醒（由轮询调用）
   * 条件：已开启 + 在活跃窗口 + 不在喝水状态 + 没有待触发的间隔倒计时
   */
  _checkAndTriggerDrink() {
    if (!this.drinkSettings.enabled) return;
    if (this.state === 'drink') return;
    // 如果已有间隔倒计时在运行，等待它触发
    if (this.drinkNextTimer) return;
    // 必须在活跃时间段内才触发
    if (!this._isInDrinkActiveWindow()) return;
    this.triggerDrinkReminder();
  }

  /**
   * 安排下一次喝水提醒（喝啦+动画完成后调用）
   * 等待 interval 分钟后触发，若届时不在活跃窗口则等轮询捕获
   */
  _scheduleNextDrink() {
    if (!this.drinkSettings.enabled) return;
    const intervalMs = this.drinkSettings.interval * 60 * 1000;
    this.drinkNextTimer = setTimeout(() => {
      this.drinkNextTimer = null;
      // 倒计时结束：如果在活跃窗口内则触发，否则等轮询自动捕获
      if (this._isInDrinkActiveWindow()) {
        this.triggerDrinkReminder();
      }
    }, intervalMs);
  }

  /**
   * 触发喝水提醒
   */
  triggerDrinkReminder() {
    // 如果正在喝水动作中，不再重复触发
    if (this.state === 'drink') return;

    // 关闭可能打开的动作菜单，避免层叠显示
    this.menu.classList.add('hidden');

    // 切到喝水状态
    this.stateLock = true;
    this.setState('drink');

    // 显示固定气泡文字（一直显示，直到离开喝水状态）
    this.bubbleText.textContent = '喝水了吗';
    this.bubble.classList.remove('hidden');
    clearTimeout(this.bubbleTimer);

    // 显示喝水弹窗
    const popup = document.getElementById('drink-popup');
    if (popup) popup.classList.remove('hidden');
  }

  /**
   * 停止喝水提醒（关闭功能时调用）
   * 取消所有定时器并退出喝水状态
   */
  stopDrinkReminder() {
    // 取消所有定时器
    this._stopDrinkTimers();
    // 隐藏喝水弹窗和气泡
    const popup = document.getElementById('drink-popup');
    if (popup) popup.classList.add('hidden');
    this.bubble.classList.add('hidden');
    // 回到默认状态
    this.unlockState();
    if (this.state === 'drink') {
      this._drinkExiting = true;
      this.setState('idle');
      this._drinkExiting = false;
      this.drinkConfirmed = false;
    }
  }

  /**
   * 用户确认喝水（"喝啦"按钮）
   * 等待当前一轮喝水视频播放完毕后再切回 idle
   */
  confirmDrink() {
    if (this.drinkConfirmed) return;
    this.drinkConfirmed = true;

    // 立即隐藏喝水弹窗
    const popup = document.getElementById('drink-popup');
    if (popup) popup.classList.add('hidden');

    // 隐藏气泡
    this.bubble.classList.add('hidden');

    // 标记正在退出（setState 守卫用）
    this._drinkExiting = true;

    // 替换手动循环处理器：播完当前这一轮后退出
    this.video.removeEventListener('ended', this._onVideoEnded);
    this._onVideoEnded = () => {
      this.video.removeEventListener('ended', this._onVideoEnded);
      this._finishDrinkExit();
    };
    this.video.addEventListener('ended', this._onVideoEnded);
  }

  /**
   * 完成退出喝水状态（视频已播完）
   */
  _finishDrinkExit() {
    this.drinkConfirmed = false;
    this._drinkExiting = false;
    // 停止视频（内部会清理 _onVideoEnded 监听）
    this.stopVideoAction();
    // 解锁并回到空闲状态
    this.unlockState();
    if (this.state === 'drink') {
      this.state = 'idle';
      this.wrapper.className = 'pet-wrapper';
      this.wrapper.classList.add('anim-idle');
    }
    // 喝啦+动画完成后，开始计算下次喝水提醒
    this._scheduleNextDrink();
  }

  /**
   * 更新喝水提醒设置
   */
  updateDrinkSettings(newSettings) {
    this.drinkSettings = { ...this.drinkSettings, ...newSettings };
    if (this.drinkSettings.enabled) {
      // 确保轮询在运行
      if (!this.drinkPollTimer) this._startDrinkPoll();
      // 如果有待触发的间隔倒计时，用新间隔重新计算
      if (this.drinkNextTimer) {
        clearTimeout(this.drinkNextTimer);
        this.drinkNextTimer = null;
        this._scheduleNextDrink();
      }
    } else {
      this._stopDrinkTimers();
    }
    // 同步到 main 进程
    if (typeof require !== 'undefined') {
      const { ipcRenderer } = require('electron');
      ipcRenderer.invoke('save-drink-settings', this.drinkSettings);
    }
  }

  /**
   * 开关喝水提醒
   * 开启时：立即触发喝水提醒（如果在活跃窗口内）
   * 关闭时：停止所有定时器并退出喝水状态
   */
  toggleDrinkReminder() {
    this.drinkSettings.enabled = !this.drinkSettings.enabled;
    if (this.drinkSettings.enabled) {
      // 开启：启动轮询（会立即检查并触发）
      this._startDrinkPoll();
    } else {
      // 关闭：停止所有定时器 + 退出喝水状态
      this.stopDrinkReminder();
    }
    // 同步状态
    if (typeof require !== 'undefined') {
      const { ipcRenderer } = require('electron');
      ipcRenderer.invoke('save-drink-settings', this.drinkSettings);
      ipcRenderer.send('drink-status-updated');
    }
  }

  /**
   * 打开喝水提醒设置弹窗
   */
  openDrinkSettings() {
    const overlay = document.getElementById('drink-settings-overlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    // 填充当前设置
    document.getElementById('drink-start-time').value = this.drinkSettings.startTime;
    document.getElementById('drink-end-time').value = this.drinkSettings.endTime;
    document.getElementById('drink-interval').value = this.drinkSettings.interval;
    this.renderPausePeriods();
  }

  /**
   * 关闭喝水提醒设置弹窗（不保存），恢复窗口大小
   */
  closeDrinkSettings() {
    const overlay = document.getElementById('drink-settings-overlay');
    if (overlay) overlay.classList.add('hidden');
  }

  /**
   * 保存喝水提醒设置
   */
  saveDrinkSettings() {
    const startTime = document.getElementById('drink-start-time').value;
    const endTime = document.getElementById('drink-end-time').value;
    const interval = parseInt(document.getElementById('drink-interval').value) || 30;

    // 收集暂停时间段
    const periods = [];
    const items = document.querySelectorAll('.period-item');
    items.forEach(item => {
      const inputs = item.querySelectorAll('input[type="time"]');
      if (inputs.length === 2 && inputs[0].value && inputs[1].value) {
        periods.push([inputs[0].value, inputs[1].value]);
      }
    });

    this.updateDrinkSettings({
      startTime,
      endTime,
      interval: Math.max(1, Math.min(60, interval)),
      pausePeriods: periods
    });

    this.closeDrinkSettings();
  }

  /**
   * 恢复喝水提醒设置到默认值
   */
  resetDrinkSettings() {
    const defaults = {
      startTime: '08:30',
      endTime: '18:00',
      interval: 30,
      pausePeriods: [['12:30', '14:00']]
    };
    // 更新内存中的设置（保留 enabled 状态）
    this.updateDrinkSettings(defaults);
    // 刷新弹窗UI显示默认值
    document.getElementById('drink-start-time').value = defaults.startTime;
    document.getElementById('drink-end-time').value = defaults.endTime;
    document.getElementById('drink-interval').value = defaults.interval;
    this.drinkSettings.pausePeriods = defaults.pausePeriods;
    this.renderPausePeriods();
  }

  /**
   * 添加一个暂停时间段
   */
  addDrinkPausePeriod() {
    // 默认添加 12:00-13:00（使用默认值）
    if (!this.drinkSettings.pausePeriods) {
      this.drinkSettings.pausePeriods = [];
    }
    this.drinkSettings.pausePeriods.push(['12:00', '13:00']);
    this.renderPausePeriods();
  }

  /**
   * 删除指定的暂停时间段
   */
  removeDrinkPausePeriod(index) {
    this.drinkSettings.pausePeriods.splice(index, 1);
    this.renderPausePeriods();
  }

  /**
   * 渲染暂停时间段列表
   */
  renderPausePeriods() {
    const list = document.getElementById('pause-periods-list');
    if (!list) return;
    list.innerHTML = '';

    (this.drinkSettings.pausePeriods || []).forEach(([start, end], index) => {
      const item = document.createElement('div');
      item.className = 'period-item';
      item.innerHTML = `
        <input type="time" value="${start}">
        <span>—</span>
        <input type="time" value="${end}">
        <button class="delete-period-btn" data-index="${index}">&times;</button>
      `;
      item.querySelector('.delete-period-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        // 直接从 DOM 移除，保存时统一收集
        item.remove();
      });
      list.appendChild(item);
    });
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
  // 初始化喝水提醒
  window.pet.initDrinkReminder();

  // 喝水提醒 IPC 监听
  ipcRenderer.on('drink-toggle', (event, enabled) => {
    if (window.pet) {
      window.pet.drinkSettings.enabled = enabled;
      if (enabled) {
        // 开启：启动轮询（会立即检查并触发喝水动作）
        window.pet._startDrinkPoll();
      } else {
        // 关闭：停止所有定时器 + 退出喝水状态
        window.pet.stopDrinkReminder();
      }
    }
  });

  ipcRenderer.on('drink-open-settings', () => {
    if (window.pet) {
      window.pet.openDrinkSettings();
    }
  });
}
