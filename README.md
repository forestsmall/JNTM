# JNTM 桌面宠物

一只基于你设计的图片的可爱桌面宠物，可以在屏幕上活动、互动。

## 功能特点

- ️ 置顶显示，始终在最上层
- 自动游走、待机、跳跃、跳舞等多种动作
- 点击互动（爱心特效、气泡对话）
- 拖拽移动位置
- 系统托盘控制（显示/隐藏、退出）
- 悬浮菜单快速切换动作

## 技术方案

本项目采用 **单张图片 + CSS 动画** 的方案，即使只有一张角色图也能让宠物活起来！

通过 CSS `transform`（缩放、旋转、位移）+ 关键帧动画模拟：
- 呼吸效果（待机）
- 左右摆动（走路）
- 弹跳旋转（跳跃）
- 摇摆旋转（跳舞）
- 等...

## 文件结构

```
JNTM桌宠/
├── assets/
│   ├── pet.jpg          # 宠物图片（用户提供）
│   └── icon.svg         # 托盘图标
├── src/
│   ├── index.html       # 主界面
│   ├── style.css        # 动画样式
│   ├── app.js           # 核心逻辑
│   └── main.js          # Electron 主进程
├── design-guide.md      # 设计规范（含AI生成提示词）
├── package.json         # 项目配置
└── README.md            # 本文件
```

## 快速开始

### 浏览器预览（调试）

```bash
npx serve src
```

然后在浏览器中打开 `http://localhost:3000`

### Electron 运行

```bash
npm install
npm start
```

### 打包成 exe

```bash
npm run build-win
```

打包后的程序在 `dist/` 目录。

## 升级动作：生成更多图片

当前只有一张图片，动画效果有限。建议按 `design-guide.md` 中的指南，用 AI 生成工具生成更多动作帧：

**推荐工具**: 即梦 / Midjourney / Stable Diffusion / 可灵

**需要的动作图片**（7张）：
1. `idle` - 站立待机
2. `walk-left` - 向左走路
3. `walk-right` - 向右走路
4. `jump` - 跳跃
5. `sit` - 坐下
6. `click` - 被点击反应
7. `dance` - 跳舞

生成后替换 `assets/` 中的图片，并更新 `app.js` 中对应的图片加载逻辑即可升级。

## 关键提示词模板

```
Q版卡通鸡角色，灰色中分头发，红色圆腮红，穿黑色连帽衫胸前有小鸡标志，
黑色运动裤白条纹，黑白运动鞋，双手抱着篮球在背后，正面站立，
白色背景，可爱风格，高清，扁平插画
```

**确保每次使用相同的种子(seed)和风格参数，以保持角色一致性。**

## 自定义台词

编辑 `src/app.js` 中的 `quotes` 对象，即可修改宠物在不同状态下说的话。

## 常见问题

**Q: 图片有白底怎么办？**  
A: 使用在线抠图工具（如 remove.bg）处理成透明背景，或替换为已抠图的 PNG。

**Q: 能换成其他角色吗？**  
A: 可以！替换 `assets/pet.jpg` 为你的角色图片，更新 `design-guide.md` 中的提示词即可。

**Q: 窗口大小怎么调整？**  
A: 修改 `src/main.js` 中的 `width` 和 `height` 参数。

## 技术栈

- Electron（桌面窗口框架）
- HTML/CSS/JS（动画与交互）
- CSS Keyframe Animation（动画效果）
