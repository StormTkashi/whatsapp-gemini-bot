require('dotenv').config();
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const qrcode = require('qrcode');
const WhatsAppBot = require('./core/bot');

let mainWindow;
let bot;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js')
        }
    });

    mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
    createWindow();

    bot = new WhatsAppBot();
    
    bot.on('qr', async (qrData) => {
        try {
            const qrImage = await qrcode.toDataURL(qrData);
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('bot-event', { type: 'qr', data: qrImage });
            }
        } catch (err) {
            console.error('Erro ao gerar QR code visual:', err);
        }
    });

    bot.on('status', (status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('bot-event', { type: 'status', data: status });
        }
    });

    bot.on('ready', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('bot-event', { type: 'ready', data: null });
        }
    });
    
    bot.on('log', (log) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('bot-event', { type: 'log', data: log });
        }
    });

    ipcMain.handle('get-users', () => {
        const fs = require('fs');
        const os = require('os');
        const dbPath = path.join(os.homedir(), '.whatsapp-gemini-users.json');
        if (!fs.existsSync(dbPath)) return {};
        try {
            return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        } catch (e) {
            return {};
        }
    });

    ipcMain.on('start-bot', () => {
        bot.start();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
