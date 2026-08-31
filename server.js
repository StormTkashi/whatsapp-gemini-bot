require('dotenv').config();
const qrcode = require('qrcode-terminal');
const WhatsAppBot = require('./core/bot');
const bot = new WhatsAppBot();

bot.on('qr', (qr) => {
    console.log('\n\n========== ESCANEIE O QR CODE ABAIXO ==========\n');
    qrcode.generate(qr, { small: true });
    console.log('\n================================================\n');
});

bot.on('ready', () => console.log('✅ Bot conectado com sucesso!'));
bot.on('log', (log) => console.log(log));
bot.start();
