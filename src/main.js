delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
let tray = null;

// 构建托盘菜单（根据开机自启状态动态显示勾选）
function buildTrayMenu() {
  const isAutoStart = app.getLoginItemSettings().openAtLogin;

  return Menu.buildFromTemplate([
    {
      label: '显示/隐藏',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isVisible()) {
            mainWindow.hide();
          } else {
            mainWindow.show();
          }
        }
      }
    },
    {
      label: '置顶切换',
      click: () => {
        if (mainWindow) {
          mainWindow.setAlwaysOnTop(!mainWindow.isAlwaysOnTop());
        }
      }
    },
    { type: 'separator' },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: isAutoStart,
      click: (menuItem) => {
        app.setLoginItemSettings({ openAtLogin: menuItem.checked });
        tray.setContextMenu(buildTrayMenu());
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.quit();
      }
    }
  ]);
}

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    width: 260,
    height: 260,
    x: width - 280,
    y: height - 280,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  // 右键菜单
  mainWindow.setIgnoreMouseEvents(false);

  // 创建系统托盘 - 优先使用透明 PNG 宠物图片
  let trayIcon = null;
  const petIconPath = path.join(__dirname, '../assets/pet.png');
  if (fs.existsSync(petIconPath)) {
    trayIcon = nativeImage.createFromPath(petIconPath).resize({ width: 32, height: 32, quality: 'best' });
  }
  
  // 如果宠物图片加载失败，回退到默认图标
  if (!trayIcon || trayIcon.isEmpty()) {
    const iconPaths = [
      path.join(__dirname, '../assets/icon.png'),
      path.join(__dirname, '../assets/icon.ico'),
      path.join(__dirname, '../assets/icon.svg')
    ];
    for (const iconPath of iconPaths) {
      if (fs.existsSync(iconPath)) {
        trayIcon = nativeImage.createFromPath(iconPath);
        if (!trayIcon.isEmpty()) break;
      }
    }
  }
  
  // 如果都没有，使用空图标
  if (!trayIcon || trayIcon.isEmpty()) {
    trayIcon = nativeImage.createEmpty();
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('JNTM桌面宠物');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => {
    mainWindow.show();
  });

  // 窗口关闭时清理
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// IPC 通信
ipcMain.on('get-window-bounds', (event) => {
  if (mainWindow) {
    const [x, y] = mainWindow.getPosition();
    event.returnValue = { x, y };
  } else {
    event.returnValue = { x: 0, y: 0 };
  }
});

ipcMain.on('resize-window', (event, size) => {
  if (mainWindow) {
    mainWindow.setSize(size.width, size.height);
  }
});

ipcMain.on('set-position', (event, pos) => {
  if (mainWindow) {
    mainWindow.setPosition(pos.x, pos.y);
  }
});
