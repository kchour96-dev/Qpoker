// Run the server first (npm start), then: npm i -D electron && npm run desktop
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 480, height: 860, autoHideMenuBar: true });
  win.loadURL(process.env.GAME_URL ?? 'http://localhost:8080');
});
app.on('window-all-closed', () => app.quit());
