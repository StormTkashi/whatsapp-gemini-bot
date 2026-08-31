require('dotenv').config();

// Captura qualquer erro não tratado e mostra nos logs
process.on('uncaughtException', (err) => {
    console.error('❌ ERRO FATAL:', err.message);
    console.error(err.stack);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    console.error('❌ PROMISE REJEITADA:', reason);
});

console.log('🚀 Iniciando WhatsApp Bot...');
console.log('📞 Número para pareamento:', process.env.WHATSAPP_PHONE);
console.log('🔑 API Key configurada:', process.env.GEMINI_API_KEY ? 'SIM' : 'NÃO');

const qrcode = require('qrcode-terminal');
const WhatsAppBot = require('./core/bot');
const bot = new WhatsAppBot();

bot.on('qr', (qr) => {
    console.log('\n\n========== ESCANEIE O QR CODE ABAIXO ==========\n');
    qrcode.generate(qr, { small: true });
    console.log('\n================================================\n');
});

bot.on('pairingCode', (code) => {
    console.log(`\n\n🔑 CÓDIGO DE PAREAMENTO: ${code}\n\n`);
});

bot.on('ready', () => console.log('✅ Bot conectado com sucesso!'));
bot.on('log', (log) => console.log('[BOT]', log));
bot.on('status', (s) => console.log('[STATUS]', s));

console.log('▶️ Chamando bot.start()...');
bot.start().catch((err) => {
    console.error('❌ Erro ao iniciar o bot:', err.message);
    console.error(err.stack);
});

