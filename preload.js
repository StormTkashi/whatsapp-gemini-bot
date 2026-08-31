const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    startBot: () => ipcRenderer.send('start-bot'),
    getUsers: () => ipcRenderer.invoke('get-users'),
    onBotEvent: (callback) => ipcRenderer.on('bot-event', (_event, value) => callback(value))
});
