import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import { loadConfig } from './config.js';
import { ADMIN_ACTOR_ID, RoomManager } from './engine.js';
import { verifyPassword } from './security.js';

const config = loadConfig();
const corsOrigin =
  config.isProduction && !process.env.CLIENT_ORIGIN ? true : config.clientOrigin;

const fastify = Fastify({
  logger: { level: config.isProduction ? 'info' : 'warn' },
  trustProxy: true,
});

await fastify.register(helmet, {
  contentSecurityPolicy: false,
});

await fastify.register(cors, {
  origin: corsOrigin,
  credentials: true,
});

await fastify.register(cookie, {
  secret: config.cookieSecret,
});

fastify.setErrorHandler((error, _request, reply) => {
  const err = error as { statusCode?: number };
  const statusCode = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
  if (statusCode >= 500) {
    fastify.log.error(error);
    return reply.code(statusCode).send({
      error: 'Ocorreu um erro interno no servidor. Tente novamente em instantes.',
    });
  }
  return reply.code(statusCode).send({
    error: 'Requisição inválida. Verifique os dados informados.',
  });
});

const ADMIN_COOKIE_NAME = 'jokenpo_admin';
const playerCookieName = (roomId: string) => `jokenpo_player_${roomId}`;

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  signed: true,
  secure: config.isProduction,
  maxAge: 60 * 60 * 12, // 12 hours
};

const roomManager = new RoomManager({
  cookieSecret: config.cookieSecret,
  maxPlayersPerRoom: config.maxPlayersPerRoom,
  acceptTimeoutMs: config.acceptTimeoutMs,
  chooseTimeoutMs: config.chooseTimeoutMs,
  roomIdleTtlMs: config.roomIdleTtlMs,
});

function getAuthenticatedAdmin(req: { cookies: Record<string, string | undefined>; unsignCookie: (v: string) => { valid: boolean; value: string | null } }): string | null {
  const raw = req.cookies[ADMIN_COOKIE_NAME];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  if (unsigned.value !== config.adminUser) return null;
  return unsigned.value;
}

function getAuthenticatedPlayerToken(
  req: { cookies: Record<string, string | undefined>; unsignCookie: (v: string) => { valid: boolean; value: string | null } },
  roomId: string
): string | null {
  const raw = req.cookies[playerCookieName(roomId)];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  if (!unsigned.valid || !unsigned.value) return null;
  return unsigned.value;
}

// --- REST Endpoints ---

fastify.get('/api/health', async () => ({ ok: true }));

fastify.post<{ Body: { username?: string; password?: string } }>(
  '/api/admin/login',
  async (request, reply) => {
    const { username, password } = request.body || {};
    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      username !== config.adminUser ||
      !verifyPassword(password, config.adminPasswordHash)
    ) {
      return reply.code(401).send({ error: 'Usuário ou senha de Admin inválidos.' });
    }

    reply.setCookie(ADMIN_COOKIE_NAME, config.adminUser, cookieOptions);
    return {
      ok: true,
      user: config.adminUser,
      activeRoomId: roomManager.getActiveRoomId(),
    };
  }
);

fastify.post('/api/admin/logout', async (_request, reply) => {
  reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
  return { ok: true };
});

fastify.get('/api/admin/me', async (request) => {
  const adminUser = getAuthenticatedAdmin(request);
  return adminUser
    ? {
        authenticated: true,
        user: adminUser,
        activeRoomId: roomManager.getActiveRoomId(),
      }
    : { authenticated: false };
});

fastify.post<{
  Body: {
    password?: string;
    duelDurationSeconds?: number;
    blockDuplicateIp?: boolean;
  };
}>('/api/rooms', async (request, reply) => {
  const adminUser = getAuthenticatedAdmin(request);
  if (!adminUser) {
    return reply.code(401).send({ error: 'Apenas o Admin autenticado pode criar salas.' });
  }

  const {
    password,
    duelDurationSeconds = 10,
    blockDuplicateIp = false,
  } = request.body || {};
  if (typeof password !== 'string') {
    return reply.code(400).send({ error: 'Informe uma senha para a sala.' });
  }

  try {
    const room = roomManager.createRoom({
      createdByAdmin: adminUser,
      password,
      duelDurationSeconds: Number(duelDurationSeconds),
      blockDuplicateIp: Boolean(blockDuplicateIp),
    });
    return { roomId: room.id };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.get<{ Params: { roomId: string } }>('/api/rooms/:roomId/info', async (request, reply) => {
  const info = roomManager.getRoomPublicInfo(request.params.roomId);
  if (!info) {
    return reply.code(404).send({ exists: false, error: 'Sala não encontrada ou encerrada.' });
  }
  return info;
});

fastify.get<{ Params: { roomId: string } }>('/api/rooms/:roomId/me', async (request, reply) => {
  const { roomId } = request.params;
  const room = roomManager.getRoom(roomId);
  if (!room) {
    return reply.code(404).send({ error: 'Sala não encontrada ou encerrada.' });
  }

  const adminUser = getAuthenticatedAdmin(request);
  if (adminUser) {
    return {
      role: 'admin',
      adminUser,
      snapshot: roomManager.getAdminRoomSnapshot(roomId),
    };
  }

  const sessionToken = getAuthenticatedPlayerToken(request, roomId);
  if (sessionToken) {
    const player = roomManager.getPlayerBySessionToken(roomId, sessionToken);
    if (player) {
      return {
        role: 'player',
        snapshot: roomManager.getPlayerSelfSnapshot(roomId, player.id),
      };
    }
  }

  return { role: 'guest' };
});

fastify.post<{
  Params: { roomId: string };
  Body: { name?: string; password?: string };
}>('/api/rooms/:roomId/join', async (request, reply) => {
  const { roomId } = request.params;
  const { name, password } = request.body || {};

  if (typeof password !== 'string') {
    return reply.code(400).send({ error: 'Informe a senha da sala.' });
  }

  const existingToken = getAuthenticatedPlayerToken(request, roomId) ?? undefined;

  try {
    const { player, sessionToken } = roomManager.joinRoom({
      roomId,
      rawName: name,
      password,
      ip: request.ip,
      existingSessionToken: existingToken,
    });

    reply.setCookie(playerCookieName(roomId), sessionToken, cookieOptions);
    return {
      ok: true,
      snapshot: roomManager.getPlayerSelfSnapshot(roomId, player.id),
    };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

// --- Socket.IO Setup ---

const io = new SocketIOServer(fastify.server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

const adminRoomChannel = (roomId: string) => `room:${roomId}:admin`;
const playerRoomChannel = (roomId: string, playerId: string) =>
  `room:${roomId}:player:${playerId}`;

roomManager.setCallbacks({
  onAdminUpdate: (roomId) => {
    const snapshot = roomManager.getAdminRoomSnapshot(roomId);
    if (snapshot) {
      io.to(adminRoomChannel(roomId)).emit('admin:state', snapshot);
    }
  },
  onPlayerUpdate: (roomId, playerId) => {
    const snapshot = roomManager.getPlayerSelfSnapshot(roomId, playerId);
    if (snapshot) {
      io.to(playerRoomChannel(roomId, playerId)).emit('player:state', snapshot);
    }
  },
  onDuelResult: (roomId, result) => {
    io.to(adminRoomChannel(roomId)).emit('duel:result', result);
    if (result.playerAId !== ADMIN_ACTOR_ID) {
      io.to(playerRoomChannel(roomId, result.playerAId)).emit('duel:result', result);
    }
    io.to(playerRoomChannel(roomId, result.playerBId)).emit('duel:result', result);
  },
  onDuelCancelled: (roomId, duel, reason) => {
    const payload = { duelId: duel.id, reason };
    io.to(adminRoomChannel(roomId)).emit('duel:cancelled', payload);
    if (duel.playerAId !== ADMIN_ACTOR_ID) {
      io.to(playerRoomChannel(roomId, duel.playerAId)).emit('duel:cancelled', payload);
    }
    io.to(playerRoomChannel(roomId, duel.playerBId)).emit('duel:cancelled', payload);
  },
  onPlayerKicked: (roomId, playerId) => {
    const ch = playerRoomChannel(roomId, playerId);
    io.to(ch).emit('player:kicked', { message: 'Você foi expulso da sala pelo Narrador.' });
    io.in(ch).disconnectSockets(true);
  },
  onRoomDestroyed: (roomId) => {
    io.to(adminRoomChannel(roomId)).emit('room:destroyed');
    // Notify all sockets in any player channel of this room
    const roomPrefix = `room:${roomId}:`;
    for (const [, s] of io.sockets.sockets) {
      const joined = Array.from(s.rooms).some((r) => r.startsWith(roomPrefix));
      if (joined) {
        s.emit('room:destroyed', { message: 'A sala foi encerrada pelo Narrador.' });
        s.disconnect(true);
      }
    }
  },
});

interface SocketSessionData {
  role: 'admin' | 'player';
  roomId: string;
  playerId?: string;
  adminUser?: string;
}

io.use((socket, next) => {
  const roomId = socket.handshake.auth?.roomId;
  if (typeof roomId !== 'string' || !roomManager.getRoom(roomId)) {
    return next(new Error('Sala inválida ou encerrada.'));
  }

  const rawCookieHeader = socket.handshake.headers.cookie || '';
  const parsedCookies = fastify.parseCookie(rawCookieHeader);

  const rawAdmin = parsedCookies[ADMIN_COOKIE_NAME];
  if (rawAdmin) {
    const unsigned = fastify.unsignCookie(rawAdmin);
    if (unsigned.valid && unsigned.value === config.adminUser) {
      (socket.data as SocketSessionData) = {
        role: 'admin',
        roomId,
        adminUser: unsigned.value,
      };
      return next();
    }
  }

  const rawPlayer = parsedCookies[playerCookieName(roomId)];
  if (rawPlayer) {
    const unsigned = fastify.unsignCookie(rawPlayer);
    if (unsigned.valid && unsigned.value) {
      const player = roomManager.getPlayerBySessionToken(roomId, unsigned.value);
      if (player) {
        (socket.data as SocketSessionData) = {
          role: 'player',
          roomId,
          playerId: player.id,
        };
        return next();
      }
    }
  }

  return next(new Error('Sessão não autenticada para esta sala.'));
});

io.on('connection', (socket) => {
  const session = socket.data as SocketSessionData;
  const { roomId } = session;

  if (session.role === 'admin') {
    socket.join(adminRoomChannel(roomId));
    const snapshot = roomManager.getAdminRoomSnapshot(roomId);
    if (snapshot) socket.emit('admin:state', snapshot);

    socket.on('admin:start_duel', (payload: { actorAId: string; actorBId: string }, ack) => {
      try {
        const duel = roomManager.startDuel(roomId, payload.actorAId, payload.actorBId);
        ack?.({ ok: true, duelId: duel.id });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('admin:submit_choice', (payload: { duelId: string; choice: unknown }, ack) => {
      try {
        roomManager.submitChoice(roomId, payload.duelId, ADMIN_ACTOR_ID, payload.choice);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('admin:kick_player', (payload: { playerId: string }, ack) => {
      try {
        roomManager.kickPlayer(roomId, payload.playerId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('admin:cancel_duel', (payload: { duelId: string }, ack) => {
      try {
        roomManager.cancelDuelByAdmin(roomId, payload.duelId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('admin:destroy_room', (_payload, ack) => {
      try {
        roomManager.destroyRoom(roomId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });
  } else if (session.role === 'player' && session.playerId) {
    const playerId = session.playerId;
    socket.join(playerRoomChannel(roomId, playerId));
    roomManager.setPlayerConnectionState(roomId, playerId, true);

    socket.on('player:accept_duel', (payload: { duelId: string }, ack) => {
      try {
        roomManager.acceptDuel(roomId, payload.duelId, playerId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('player:decline_duel', (payload: { duelId: string }, ack) => {
      try {
        roomManager.declineDuel(roomId, payload.duelId, playerId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('player:submit_choice', (payload: { duelId: string; choice: unknown }, ack) => {
      try {
        roomManager.submitChoice(roomId, payload.duelId, playerId, payload.choice);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on('disconnect', () => {
      roomManager.setPlayerConnectionState(roomId, playerId, false);
    });
  }
});

// Serve compiled React SPA in production (when client/dist exists)
const clientDistPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../client/dist'
);
if (fs.existsSync(clientDistPath)) {
  await fastify.register(fastifyStatic, {
    root: clientDistPath,
    prefix: '/',
  });

  fastify.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api') || request.url.startsWith('/socket.io')) {
      return reply.code(404).send({ error: 'Rota não encontrada.' });
    }
    return reply.sendFile('index.html');
  });
}

// Cleanup expired rooms every 10 minutes
const cleanupInterval = setInterval(() => {
  roomManager.cleanupExpiredRooms();
}, 10 * 60 * 1000);
cleanupInterval.unref();

try {
  await fastify.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`Jokenpô server listening on http://localhost:${config.port}`);
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}
