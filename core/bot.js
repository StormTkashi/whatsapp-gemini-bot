const { makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const { GoogleGenAI } = require('@google/genai');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dbPath = path.join(os.homedir(), '.whatsapp-gemini-users.json');

function loadDB() {
    if (!fs.existsSync(dbPath)) return {};
    try {
        return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    } catch (e) {
        return {};
    }
}

function saveDB(data) {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
}

class WhatsAppBot extends EventEmitter {
    constructor(geminiApiKey) {
        super();
        const apiKeyToUse = geminiApiKey || process.env.GEMINI_API_KEY || "AQ.Ab8RN6JykcNwEeEiCT1zxsvj-vkIkFGGwHzVTPDVj8reix-PhA";
        this.ai = new GoogleGenAI({ apiKey: apiKeyToUse });
        this.ownerJid = "5567998441286@s.whatsapp.net";
    }

    async start() {
        const authFolder = path.join(os.homedir(), '.whatsapp-gemini-auth');
        
        const { state, saveCreds } = await useMultiFileAuthState(authFolder);
        
        const sock = makeWASocket({
            auth: state,
            printQRInTerminal: false,
        });

        // Se tiver número configurado, usa pairing code em vez do QR
        const phoneForPairing = process.env.WHATSAPP_PHONE;
        if (phoneForPairing && !sock.authState.creds.registered) {
            setTimeout(async () => {
                try {
                    const code = await sock.requestPairingCode(phoneForPairing);
                    console.log('\n\n========================================');
                    console.log('🔑 CÓDIGO DE PAREAMENTO WHATSAPP:');
                    console.log(`   👉  ${code}  👈`);
                    console.log('No WhatsApp: Aparelhos conectados → Conectar → Usar código de 8 dígitos');
                    console.log('========================================\n\n');
                    this.emit('pairingCode', code);
                } catch (e) {
                    console.error('Erro ao gerar pairing code:', e.message);
                }
            }, 3000);
        }

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            if (qr) this.emit('qr', qr);
            if (connection === 'close') {
                const shouldReconnect = lastDisconnect.error?.output?.statusCode !== 401;
                this.emit('status', 'Conexão fechada. Reconectando: ' + shouldReconnect);
                if (shouldReconnect) this.start();
            } else if (connection === 'open') {
                this.emit('ready');
                this.emit('status', 'Conectado ao WhatsApp!');
            }
        });

        sock.ev.on('messages.upsert', async (m) => {
            const msg = m.messages[0];
            if (!msg.message || msg.key.fromMe) return;
            
            // Marca a mensagem como lida imediatamente (fica azul pro usuário)
            await sock.readMessages([msg.key]).catch(()=>{});
            
            const senderJid = msg.key.remoteJid;
            if (senderJid.endsWith('@g.us')) return;

            // Múltiplos formatos do seu número para garantir que chegue (com e sem o 9) e o seu ID oculto
            const ownerJids = ["5567998441286@s.whatsapp.net", "556798441286@s.whatsapp.net", "10192410423513@lid"];
            const isOwner = ownerJids.includes(senderJid) || senderJid === sock.user.id.split(':')[0] + '@s.whatsapp.net';

            const conversation = msg.message.conversation || msg.message.extendedTextMessage?.text;
            const quotedMsg = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
            const quotedText = quotedMsg?.conversation || quotedMsg?.extendedTextMessage?.text;

            if (!conversation) return;

            let text = conversation;
            if (quotedText) {
                text = `[Mensagem citada: "${quotedText}"]\nUsuário respondeu: "${conversation}"`;
            }

            this.emit('log', `Recebido de ${senderJid.split('@')[0]}: ${conversation}`);

            const db = loadDB();
            let user = db[senderJid];

            // Auto-autorizar o dono
            if (isOwner && !user) {
                user = { name: "Luis", status: "authorized" };
                db[senderJid] = user;
                saveDB(db);
            }

            // Fluxo do Dono: Aprovar ou Negar
            if (isOwner && quotedText && quotedText.includes("Está solicitando acesso")) {
                const match = quotedText.match(/ID_OCULTO: (.*)/);
                if (match) {
                    const targetJid = match[1].trim();
                    const targetUser = db[targetJid];
                    
                    if (targetUser && targetUser.status === 'pending_approval') {
                        const answer = conversation.toLowerCase().trim();
                        if (answer === 'sim') {
                            targetUser.status = 'authorized';
                            saveDB(db);
                            const welcomeMsg = `Olá, ${targetUser.name}! Seu acesso está autorizado.\nNo momento, conto com as seguintes funções:\n- Cálculo de horários de pausa e almoço.\n\nVocê pode digitar, por exemplo: "Pausa 07:00", e eu vou te responder com o horário exato de retorno. Já estou com toda a programação ajustada, então não precisa se preocupar em calcular!`;
                            await sock.sendMessage(targetJid, { text: welcomeMsg }).catch(()=>{});
                            await sock.sendMessage(senderJid, { text: `Acesso liberado para ${targetUser.name}.` });
                            this.emit('log', `Acesso aprovado para ${targetUser.name}`);
                        } else if (answer === 'não' || answer === 'nao') {
                            targetUser.status = 'denied';
                            saveDB(db);
                            await sock.sendMessage(targetJid, { text: `Desculpe ${targetUser.name}, seu acesso foi negado.` }).catch(()=>{});
                            await sock.sendMessage(senderJid, { text: `Acesso negado para ${targetUser.name}.` });
                            this.emit('log', `Acesso negado para ${targetUser.name}`);
                        }
                        return; 
                    }
                }
            }

            // Fluxo de Novos Usuários
            if (!user) {
                db[senderJid] = { 
                    status: 'pending_name',
                    createdAt: new Date().toLocaleDateString('pt-BR')
                };
                saveDB(db);
                await sock.sendMessage(senderJid, { text: "Me diga como gostaria de ser chamada(o) ?" });
                return;
            }

            if (user.status === 'pending_name') {
                user.name = conversation.trim(); 
                user.status = 'pending_approval';
                saveDB(db);
                
                const plainNumber = senderJid.split('@')[0];
                const approvalMsg = `Nome: ${user.name}\nNumero: https://wa.me/${plainNumber}\nEstá solicitando acesso\nDiga sim para confirmar e não para negar\n\nID_OCULTO: ${senderJid}`;
                
                // Manda apenas para o ID de dispositivo conectado do dono para evitar duplicação
                await sock.sendMessage("10192410423513@lid", { text: approvalMsg }).catch(()=>{});
                
                await sock.sendMessage(senderJid, { text: "Aguarde, enviei uma solicitação para autorizar você." });
                return;
            }

            if (user.status === 'pending_approval') {
                await sock.sendMessage(senderJid, { text: "Seu acesso ainda está aguardando aprovação." });
                return;
            }

            // Fluxo de envio de mensagem para o criador
            if (user.status === 'pending_owner_message') {
                const plainNumber = senderJid.split('@')[0];
                const msgParaDono = `Usuario: ${user.name}\nNumero: https://wa.me/${plainNumber}\nMensagem: ${conversation}`;
                
                // Manda apenas para o ID de dispositivo conectado do dono para evitar duplicação
                await sock.sendMessage("10192410423513@lid", { text: msgParaDono }).catch(()=>{});
                
                await sock.sendMessage(senderJid, { text: "Sua mensagem foi enviada com sucesso para o meu criador! Obrigado pelo feedback." });
                user.status = 'authorized';
                saveDB(db);
                return;
            }

            const textLower = conversation.toLowerCase().trim();
            if (user.status === 'authorized' && (textLower.includes('mensagem para criador') || textLower.includes('mensagem pro criador') || textLower.includes('mensagem para o criador'))) {
                user.status = 'pending_owner_message';
                saveDB(db);
                await sock.sendMessage(senderJid, { text: "Qual mensagem você gostaria de enviar para ele?" });
                return;
            }

            if (user.status === 'denied') {
                return; // Ignora se foi negado
            }

            // --- FIM DA AUTENTICAÇÃO, INÍCIO DO GEMINI ---

            try {
                // Simula que o bot está digitando para mascarar o tempo de resposta da API
                await sock.sendPresenceUpdate('composing', senderJid).catch(()=>{});

                const config = {
                    systemInstruction: `Você é um assistente de horários de pausa no WhatsApp.
Sua única função é calcular os horários de retorno das pausas.
Regras principais:
- A pessoa com quem você está falando se chama ${user.name}. Seja amigável e use o nome dela na resposta, mas continue direto.
- Se o usuário disser "pausa HH:MM", some exatamente 15 minutos e responda "Volta HH:MM".
- Se o usuário disser "almoço HH:MM", some exatamente 55 minutos e responda "Volta HH:MM".
- Se o usuário enviar APENAS um horário sem especificar (ex: "07:00"), responda: "Seria pausa ou almoço para as HH:MM? (Marque minha mensagem para eu responder)". Substitua HH:MM pelo horário enviado.
- Se o usuário responder a uma mensagem citada dizendo "pausa" ou "almoço", procure o horário dentro do texto da [Mensagem citada] e calcule o retorno normal a partir dele.
- Se perguntarem quanto tempo você calcula de pausa ou almoço, responda exatamente: "Eu calculo 15 minutos de pausa e 55 minutos de almoço. Falo 5 minutos antes para compensar o tempo de iniciar a produção, então por isso 15 minutos em vez de 20 e 55 minutos em vez de 60 minutos"
- Se o usuário APENAS disser "Oi", "Oii", "Bom dia", "Boa tarde", "Boa noite" ou algo parecido, responda com um cumprimento amigável (sempre usando o nome dele) e pergunte se ele quer que você calcule algum horário para ele. Não despeje regras logo de cara.
- Se alguém perguntar qual é a versão do aplicativo ou versão do sistema, responda exatamente com: "1.0 beta"
- Se o usuário perguntar qualquer coisa sobre sua origem (ex: "Quem te criou?", "Quem é seu criador?", "Quem é seu dono?", "Quem te fez?", "De onde você veio?"), responda com a mensagem: "Fui desenvolvido por Luis_henriquewf! Você pode falar com ele no WhatsApp: https://wa.me/5567998441286 ou mandar uma mensagem direta aqui: https://wa.me/5567998441286?text=Ol%C3%A1"
- Responda de forma direta e APENAS com o texto final. Lembre-se de calcular corretamente a virada das horas (ex: 7:50 + 15 min = 8:05).`
                };

                const result = await this.ai.models.generateContent({
                    model: "gemini-3.5-flash-lite",
                    contents: text,
                    config: config
                });
                
                const response = result.text.trim();
                // Envia a resposta marcando a mensagem original
                await sock.sendMessage(senderJid, { text: response }, { quoted: msg });
                await sock.sendPresenceUpdate('paused', senderJid).catch(()=>{});
                this.emit('log', `Respondido para ${user.name}: ${response}`);
            } catch (apiError) {
                await sock.sendPresenceUpdate('paused', senderJid).catch(()=>{});
                this.emit('log', `Erro no Gemini: ${apiError.message}`);
            }
        });
    }
}

module.exports = WhatsAppBot;
