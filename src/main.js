delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
let tray = null;

// 喝水提醒默认设置
const defaultDrinkSettings = {
  enabled: true,
  startTime: '08:30',
  endTime: '18:00',
  interval: 30, // 分钟
  pausePeriods: [['12:30', '14:00']]
};

// 设置文件路径
const settingsPath = path.join(app.getPath('userData'), 'drink-settings.json');

// 读取喝水提醒设置
function loadDrinkSettings() {
  try {
    if (fs.existsSync(settingsPath)) {
      return { ...defaultDrinkSettings, ...JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) };
    }
  } catch (e) {
    console.warn('[Drink] 读取设置失败:', e.message);
  }
  return { ...defaultDrinkSettings };
}

// 保存喝水提醒设置
function saveDrinkSettings(settings) {
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Drink] 保存设置失败:', e.message);
  }
}

// 构建托盘菜单（根据开机自启状态动态显示勾选）
function buildTrayMenu() {
  const isAutoStart = app.getLoginItemSettings().openAtLogin;
  const drinkSettings = loadDrinkSettings();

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
      type: 'checkbox',
      checked: mainWindow ? mainWindow.isAlwaysOnTop() : false,
      click: (menuItem) => {
        if (mainWindow) {
          mainWindow.setAlwaysOnTop(menuItem.checked);
        }
      }
    },
    { type: 'separator' },
    {
      label: '喝水提醒',
      submenu: [
        {
          label: drinkSettings.enabled ? '✓ 已开启提醒' : '开启提醒',
          click: () => {
            const settings = loadDrinkSettings();
            settings.enabled = !settings.enabled;
            saveDrinkSettings(settings);
            tray.setContextMenu(buildTrayMenu());
            if (mainWindow) {
              mainWindow.webContents.send('drink-toggle', settings.enabled);
            }
          }
        },
        {
          label: '提醒设置...',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('drink-open-settings');
            }
          }
        }
      ]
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

// 喝水提醒 IPC
ipcMain.handle('get-drink-settings', () => {
  return loadDrinkSettings();
});

ipcMain.handle('save-drink-settings', (event, settings) => {
  saveDrinkSettings(settings);
  tray.setContextMenu(buildTrayMenu());
  return true;
});

// 喝水提醒开启/关闭时重建托盘菜单
ipcMain.on('drink-status-updated', () => {
  tray.setContextMenu(buildTrayMenu());
});
