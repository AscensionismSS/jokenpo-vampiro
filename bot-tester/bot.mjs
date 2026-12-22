import { io } from 'socket.io-client';

const [, , roomId, password, customName, customUrl] = process.argv;

if (!roomId || !password) {
  console.error('Uso: node bot.mjs <roomId> <senha> [nomeDoBot] [serverUrl]');
  console.error('Exemplo: node bot.mjs 442db5f0a62e 123456 BotNosferatu');
  process.exit(1);
}

const serverUrl = customUrl || 'http://localhost:3001';
const botName = customName || `Bot_${Math.floor(100 + Math.random() * 900)}`;
const CHOICES = ['rock', 'paper', 'scissors', 'bomb'];

async function main() {
  console.log(`[${botName}] Entrando na sala ${roomId} em ${serverUrl}...`);

  const res = await fetch(`${serverUrl}/api/rooms/${roomId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: botName, password }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[${botName}] Erro ao entrar:`, data.error || res.status);
    process.exit(1);
  }

  const rawSetCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const cookieHeader = rawSetCookie.map((c) => c.split(';')[0]).join('; ');

  if (!cookieHeader) {
    console.error(`[${botName}] Nenhum cookie de sessão retornado pelo servidor.`);
    process.exit(1);
  }

  console.log(`[${botName}] Conectado na sala! Abrindo WebSocket...`);

  const socket = io(serverUrl, {
    auth: { roomId },
    extraHeaders: { cookie: cookieHeader },
  });

  let handledAcceptDuelId = null;
  let handledChooseKey = null;

  socket.on('connect', () => {
    console.log(`[${botName}] WebSocket ativo. Aguardando desafios...`);
  });

  socket.on('connect_error', (err) => {
    console.error(`[${botName}] Erro no WebSocket:`, err.message);
  });

  socket.on('player:state', (snapshot) => {
    const duel = snapshot.activeDuel;
    if (!duel) {
      handledAcceptDuelId = null;
      handledChooseKey = null;
      return;
    }

    if (duel.status === 'pending_accept' && !duel.myAccepted && handledAcceptDuelId !== duel.id) {
      handledAcceptDuelId = duel.id;
      console.log(`[${botName}] Desafio recebido contra ${duel.opponentName}! Aceitando em 800ms...`);
      setTimeout(() => {
        socket.emit('player:accept_duel', { duelId: duel.id }, (ack) => {
          if (ack?.ok) console.log(`[${botName}] Duelo aceito.`);
        });
      }, 800);
    }

    const chooseKey = `${duel.id}:${duel.expiresAt}`;
    if (duel.status === 'choosing' && !duel.myChoice && handledChooseKey !== chooseKey) {
      handledChooseKey = chooseKey;
      const choice = CHOICES[Math.floor(Math.random() * CHOICES.length)];
      console.log(`[${botName}] Escolhendo "${choice}" em 1.2s...`);
      setTimeout(() => {
        socket.emit('player:submit_choice', { duelId: duel.id, choice }, (ack) => {
          if (ack?.ok) console.log(`[${botName}] Jogada "${choice}" enviada.`);
        });
      }, 1200);
    }
  });

  socket.on('duel:result', (result) => {
    const outcome = result.winnerName ? `Vencedor: ${result.winnerName}` : 'Empate';
    console.log(`[${botName}] Resultado (${result.playerAName} vs ${result.playerBName}): ${outcome}`);
  });

  socket.on('duel:cancelled', (payload) => {
    console.log(`[${botName}] Duelo cancelado: ${payload.reason}`);
  });

  socket.on('player:kicked', () => {
    console.log(`[${botName}] Fui expulso da sala. Encerrando.`);
    process.exit(0);
  });

  socket.on('room:destroyed', () => {
    console.log(`[${botName}] A sala foi desfeita. Encerrando.`);
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
