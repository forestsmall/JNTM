const { spawn } = require('child_process');
const path = require('path');

const projectDir = path.resolve(__dirname, '..');
const electronPath = path.join(projectDir, 'node_modules/electron/dist/electron.exe');

// 清除 ELECTRON_RUN_AS_NODE，确保 Electron 以 GUI 模式运行
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, [projectDir], {
  env,
  stdio: 'inherit',
  cwd: projectDir,
  windowsHide: false
});

child.on('error', (err) => {
  console.error('Failed to start Electron:', err);
});

child.on('exit', (code) => {
  process.exit(code);
});
