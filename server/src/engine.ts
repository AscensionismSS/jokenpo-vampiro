import { generateRandomId } from './config.js';
import {
  hashIp,
  hashPassword,
  hashToken,
  PasswordRateLimiter,
  sanitizePlayerName,
  verifyPassword,
} from './security.js';

export type Choice = 'rock' | 'paper' | 'scissors' | 'bomb';
export type PlayerStatus = 'idle' | 'in_duel' | 'offline';
export type DuelStatus = 'pending_accept' | 'choosing' | 'finished';

export const ADMIN_ACTOR_ID = 'ADMIN';

const BEATS: Record<Choice, readonly Choice[]> = {
  rock: ['scissors'],
  paper: ['rock'],
  scissors: ['paper', 'bomb'],
  bomb: ['rock', 'paper'],
};

export function isValidChoice(value: unknown): value is Choice {
  return value === 'rock' || value === 'paper' || value === 'scissors' || value === 'bomb';
}

export function resolveJokenpo(choiceA: Choice, choiceB: Choice): 'A' | 'B' | 'tie' {
  if (choiceA === choiceB) return 'tie';
  if (BEATS[choiceA].includes(choiceB)) return 'A';
  return 'B';
}

export interface DuelResult {
  id: string;
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  choiceA: Choice | null;
  choiceB: Choice | null;
  winnerId: string | null; // null on tie
  winnerName: string | null;
  reason: 'normal' | 'wo' | 'tie';
  finishedAt: number;
}

export interface Player {
  id: string;
  name: string;
  status: PlayerStatus;
  connected: boolean;
  sessionTokenHash: string;
  ipHash: string | null;
  history: DuelResult[];
}

export interface Duel {
  id: string;
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  acceptedA: boolean;
  acceptedB: boolean;
  choiceA: Choice | null;
  choiceB: Choice | null;
  status: DuelStatus;
  expiresAt: number;
  timer?: NodeJS.Timeout;
}

export interface Room {
  id: string;
  passwordHash: string;
  createdByAdmin: string;
  maxPlayers: number;
  duelDurationSeconds: number;
  blockDuplicateIp: boolean;
  lastActivityAt: number;
  players: Map<string, Player>;
  activeDuels: Map<string, Duel>;
  roomHistory: DuelResult[];
}

export interface PublicPlayerCard {
  id: string;
  name: string;
  status: PlayerStatus;
}

export interface AdminDuelView {
  id: string;
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  acceptedA: boolean;
  acceptedB: boolean;
  hasChosenA: boolean;
  hasChosenB: boolean;
  status: DuelStatus;
  expiresAt: number;
}

export interface PlayerDuelView {
  id: string;
  opponentId: string;
  opponentName: string;
  myAccepted: boolean;
  opponentAccepted: boolean;
  myChoice: Choice | null;
  opponentHasChosen: boolean;
  status: DuelStatus;
  expiresAt: number;
}

export interface AdminRoomSnapshot {
  roomId: string;
  maxPlayers: number;
  blockDuplicateIp: boolean;
  players: PublicPlayerCard[];
  activeDuels: AdminDuelView[];
  roomHistory: DuelResult[];
}

export interface PlayerSelfSnapshot {
  roomId: string;
  maxPlayers: number;
  self: PublicPlayerCard;
  players: PublicPlayerCard[];
  activeDuel: PlayerDuelView | null;
  history: DuelResult[];
}

export interface EngineCallbacks {
  onAdminUpdate: (roomId: string) => void;
  onPlayerUpdate: (roomId: string, playerId: string) => void;
  onDuelResult: (roomId: string, result: DuelResult) => void;
  onDuelCancelled: (roomId: string, duel: Duel, reason: string) => void;
  onPlayerKicked: (roomId: string, playerId: string) => void;
  onRoomDestroyed: (roomId: string) => void;
}

export interface EngineOptions {
  cookieSecret: string;
  maxPlayersPerRoom?: number;
  acceptTimeoutMs?: number;
  chooseTimeoutMs?: number;
  roomIdleTtlMs?: number;
  rateLimiter?: PasswordRateLimiter;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly cookieSecret: string;
  private readonly maxPlayersPerRoom: number;
  private readonly acceptTimeoutMs: number;
  private readonly chooseTimeoutMs: number;
  private readonly roomIdleTtlMs: number;
  private readonly rateLimiter: PasswordRateLimiter;
  private callbacks: EngineCallbacks;

  constructor(options: EngineOptions, callbacks?: Partial<EngineCallbacks>) {
    this.cookieSecret = options.cookieSecret;
    this.maxPlayersPerRoom = options.maxPlayersPerRoom ?? 10;
    this.acceptTimeoutMs = options.acceptTimeoutMs ?? 15_000;
    this.chooseTimeoutMs = options.chooseTimeoutMs ?? 10_000;
    this.roomIdleTtlMs = options.roomIdleTtlMs ?? 4 * 60 * 60 * 1000;
    this.rateLimiter = options.rateLimiter ?? new PasswordRateLimiter();
    this.callbacks = {
      onAdminUpdate: callbacks?.onAdminUpdate ?? (() => {}),
      onPlayerUpdate: callbacks?.onPlayerUpdate ?? (() => {}),
      onDuelResult: callbacks?.onDuelResult ?? (() => {}),
      onDuelCancelled: callbacks?.onDuelCancelled ?? (() => {}),
      onPlayerKicked: callbacks?.onPlayerKicked ?? (() => {}),
      onRoomDestroyed: callbacks?.onRoomDestroyed ?? (() => {}),
    };
  }

  setCallbacks(callbacks: EngineCallbacks): void {
    this.callbacks = callbacks;
  }

  createRoom(params: {
    createdByAdmin: string;
    password: string;
    duelDurationSeconds?: number;
    blockDuplicateIp: boolean;
  }): Room {
    if (this.rooms.size > 0) {
      throw new Error('Já existe uma sala ativa. Desfaça a sala atual antes de criar outra.');
    }

    const trimmedPassword = params.password.trim();
    if (trimmedPassword.length < 3 || trimmedPassword.length > 64) {
      throw new Error('A senha da sala deve ter entre 3 e 64 caracteres.');
    }

    const duration = params.duelDurationSeconds ?? Math.round(this.chooseTimeoutMs / 1000);
    if (!Number.isInteger(duration) || duration < 5 || duration > 20) {
      throw new Error('O tempo do duelo deve ser entre 5 e 20 segundos.');
    }

    const id = generateRandomId(6); // 12 hex chars
    const room: Room = {
      id,
      passwordHash: hashPassword(trimmedPassword),
      createdByAdmin: params.createdByAdmin,
      maxPlayers: this.maxPlayersPerRoom,
      duelDurationSeconds: duration,
      blockDuplicateIp: params.blockDuplicateIp,
      lastActivityAt: Date.now(),
      players: new Map(),
      activeDuels: new Map(),
      roomHistory: [],
    };
    this.rooms.set(id, room);
    return room;
  }

  getActiveRoomId(): string | null {
    const first = this.rooms.keys().next();
    return first.done ? null : first.value;
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getRoomPublicInfo(roomId: string) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    return {
      exists: true,
      roomId: room.id,
      maxPlayers: room.maxPlayers,
      playerCount: room.players.size,
      blockDuplicateIp: room.blockDuplicateIp,
    };
  }

  getPlayerBySessionToken(roomId: string, sessionToken: string): Player | null {
    const room = this.rooms.get(roomId);
    if (!room || !sessionToken) return null;
    const tokenHash = hashToken(sessionToken);
    for (const player of room.players.values()) {
      if (player.sessionTokenHash === tokenHash) {
        return player;
      }
    }
    return null;
  }

  joinRoom(params: {
    roomId: string;
    rawName: unknown;
    password: string;
    ip: string;
    existingSessionToken?: string;
  }): { player: Player; sessionToken: string; reconnected: boolean } {
    const room = this.rooms.get(params.roomId);
    if (!room) {
      throw new Error('Sala não encontrada ou já encerrada.');
    }

    // Check rate limit first
    const rateKey = `${params.roomId}:${hashIp(params.ip, this.cookieSecret)}`;
    const rateCheck = this.rateLimiter.check(rateKey);
    if (!rateCheck.allowed) {
      throw new Error(
        `Muitas tentativas incorretas. Aguarde ${rateCheck.retryAfterSeconds}s para tentar novamente.`
      );
    }

    // F5 recovery via existing session cookie
    if (params.existingSessionToken) {
      const existing = this.getPlayerBySessionToken(params.roomId, params.existingSessionToken);
      if (existing) {
        existing.status = this.findActiveDuelForActor(room, existing.id) ? 'in_duel' : 'idle';
        room.lastActivityAt = Date.now();
        this.callbacks.onAdminUpdate(room.id);
        this.notifyAllPlayers(room.id);
        return { player: existing, sessionToken: params.existingSessionToken, reconnected: true };
      }
    }

    // Validate password
    if (!verifyPassword(params.password.trim(), room.passwordHash)) {
      const res = this.rateLimiter.recordFailure(rateKey);
      if (res.blocked) {
        throw new Error(
          `Senha incorreta. Acesso bloqueado por ${res.retryAfterSeconds}s por excesso de tentativas.`
        );
      }
      throw new Error('Senha da sala incorreta.');
    }

    this.rateLimiter.reset(rateKey);

    // Validate player name
    const cleanName = sanitizePlayerName(params.rawName);
    if (!cleanName) {
      throw new Error('Nome inválido. Use entre 2 e 24 caracteres (sem < ou >).');
    }

    // Check duplicate name (case-insensitive)
    const normalizedName = cleanName.toLowerCase();
    for (const p of room.players.values()) {
      if (p.name.toLowerCase() === normalizedName) {
        throw new Error('Já existe um jogador com esse nome nesta sala.');
      }
    }

    // Check room capacity
    if (room.players.size >= room.maxPlayers) {
      throw new Error(`Sala lotada (máximo de ${room.maxPlayers} jogadores).`);
    }

    // Check optional blockDuplicateIp
    const ipHash = hashIp(params.ip, this.cookieSecret);
    if (room.blockDuplicateIp) {
      for (const p of room.players.values()) {
        if (p.ipHash === ipHash) {
          throw new Error('Esta sala permite apenas 1 jogador por endereço IP.');
        }
      }
    }

    const sessionToken = generateRandomId(24);
    const player: Player = {
      id: generateRandomId(8),
      name: cleanName,
      status: 'idle',
      connected: true,
      sessionTokenHash: hashToken(sessionToken),
      ipHash,
      history: [],
    };

    room.players.set(player.id, player);
    room.lastActivityAt = Date.now();
    this.callbacks.onAdminUpdate(room.id);
    this.notifyAllPlayers(room.id);

    return { player, sessionToken, reconnected: false };
  }

  setPlayerConnectionState(roomId: string, playerId: string, connected: boolean): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(playerId);
    if (!player) return;

    player.connected = connected;
    if (connected) {
      player.status = this.findActiveDuelForActor(room, playerId) ? 'in_duel' : 'idle';
    } else {
      // Keep 'in_duel' if in an active duel so F5 / reconnect restores cleanly, or mark offline
      if (!this.findActiveDuelForActor(room, playerId)) {
        player.status = 'offline';
      }
    }
    room.lastActivityAt = Date.now();
    this.callbacks.onAdminUpdate(roomId);
    this.notifyAllPlayers(roomId);
  }

  cancelDuelByAdmin(roomId: string, duelId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    const duel = room.activeDuels.get(duelId);
    if (!duel) throw new Error('Duelo não encontrado ou já finalizado.');

    this.cancelDuelInternal(room, duel, 'Duelo cancelado pelo Narrador.');
  }

  kickPlayer(roomId: string, playerId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    const player = room.players.get(playerId);
    if (!player) throw new Error('Jogador não encontrado.');

    // Cancel any active duel involving this player
    const activeDuel = this.findActiveDuelForActor(room, playerId);
    if (activeDuel) {
      this.cancelDuelInternal(room, activeDuel, `${player.name} foi expulso da sala.`);
    }

    room.players.delete(playerId);
    room.lastActivityAt = Date.now();
    this.callbacks.onPlayerKicked(roomId, playerId);
    this.callbacks.onAdminUpdate(roomId);
    this.notifyAllPlayers(roomId);
  }

  destroyRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;

    for (const duel of room.activeDuels.values()) {
      if (duel.timer) clearTimeout(duel.timer);
    }
    room.activeDuels.clear();
    room.players.clear();
    this.rooms.delete(roomId);
    this.callbacks.onRoomDestroyed(roomId);
  }

  startDuel(roomId: string, actorAId: string, actorBId: string): Duel {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    if (actorAId === actorBId) throw new Error('Um jogador não pode duelar contra si mesmo.');

    const isAdminChallenger = actorAId === ADMIN_ACTOR_ID;
    let nameA = 'Narrador';
    if (isAdminChallenger) {
      if (this.findActiveDuelForActor(room, ADMIN_ACTOR_ID)) {
        throw new Error('O Narrador já está em um duelo ativo.');
      }
    } else {
      const playerA = room.players.get(actorAId);
      if (!playerA) throw new Error('Jogador A não encontrado.');
      if (playerA.status !== 'idle') throw new Error(`${playerA.name} não está disponível para duelo.`);
      if (this.findActiveDuelForActor(room, actorAId)) {
        throw new Error(`${playerA.name} já está em um duelo.`);
      }
      nameA = playerA.name;
    }

    const playerB = room.players.get(actorBId);
    if (!playerB) throw new Error('Jogador B não encontrado.');
    if (playerB.status !== 'idle') throw new Error(`${playerB.name} não está disponível para duelo.`);
    if (this.findActiveDuelForActor(room, actorBId)) {
      throw new Error(`${playerB.name} já está em um duelo.`);
    }

    const duel: Duel = {
      id: generateRandomId(8),
      playerAId: actorAId,
      playerAName: nameA,
      playerBId: actorBId,
      playerBName: playerB.name,
      acceptedA: isAdminChallenger, // Admin auto-accepts when challenging
      acceptedB: false,
      choiceA: null,
      choiceB: null,
      status: 'pending_accept',
      expiresAt: Date.now() + this.acceptTimeoutMs,
    };

    if (!isAdminChallenger) {
      room.players.get(actorAId)!.status = 'in_duel';
    }
    playerB.status = 'in_duel';

    duel.timer = setTimeout(() => {
      this.handleAcceptTimeout(roomId, duel.id);
    }, this.acceptTimeoutMs);

    room.activeDuels.set(duel.id, duel);
    room.lastActivityAt = Date.now();

    this.notifyDuelParticipantsAndAdmin(roomId, duel);
    return duel;
  }

  acceptDuel(roomId: string, duelId: string, actorId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    const duel = room.activeDuels.get(duelId);
    if (!duel || duel.status !== 'pending_accept') {
      throw new Error('Duelo não está mais aguardando aceite.');
    }

    if (duel.playerAId === actorId) {
      duel.acceptedA = true;
    } else if (duel.playerBId === actorId) {
      duel.acceptedB = true;
    } else {
      throw new Error('Você não participa deste duelo.');
    }

    room.lastActivityAt = Date.now();

    if (duel.acceptedA && duel.acceptedB) {
      if (duel.timer) clearTimeout(duel.timer);
      const chooseMs = room.duelDurationSeconds * 1000;
      duel.status = 'choosing';
      duel.expiresAt = Date.now() + chooseMs;
      duel.timer = setTimeout(() => {
        this.handleChooseTimeout(roomId, duel.id);
      }, chooseMs);
    }

    this.notifyDuelParticipantsAndAdmin(roomId, duel);
  }

  declineDuel(roomId: string, duelId: string, actorId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    const duel = room.activeDuels.get(duelId);
    if (!duel || duel.status !== 'pending_accept') {
      throw new Error('Duelo não pode ser recusado agora.');
    }
    if (duel.playerAId !== actorId && duel.playerBId !== actorId) {
      throw new Error('Você não participa deste duelo.');
    }

    const declinerName = duel.playerAId === actorId ? duel.playerAName : duel.playerBName;
    this.cancelDuelInternal(room, duel, `${declinerName} recusou o duelo.`);
  }

  submitChoice(roomId: string, duelId: string, actorId: string, choice: unknown): void {
    if (!isValidChoice(choice)) {
      throw new Error('Jogada inválida.');
    }
    const room = this.rooms.get(roomId);
    if (!room) throw new Error('Sala não encontrada.');
    const duel = room.activeDuels.get(duelId);
    if (!duel || duel.status !== 'choosing') {
      throw new Error('Este duelo não está na fase de escolha.');
    }

    if (duel.playerAId === actorId) {
      if (duel.choiceA !== null) throw new Error('Você já escolheu sua jogada.');
      duel.choiceA = choice;
    } else if (duel.playerBId === actorId) {
      if (duel.choiceB !== null) throw new Error('Você já escolheu sua jogada.');
      duel.choiceB = choice;
    } else {
      throw new Error('Você não participa deste duelo.');
    }

    room.lastActivityAt = Date.now();

    // Immediate resolution when both chose
    if (duel.choiceA !== null && duel.choiceB !== null) {
      if (duel.timer) clearTimeout(duel.timer);
      this.resolveDuel(room, duel);
      return;
    }

    // Notify without revealing the choice!
    this.notifyDuelParticipantsAndAdmin(roomId, duel);
  }

  private handleAcceptTimeout(roomId: string, duelId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const duel = room.activeDuels.get(duelId);
    if (!duel || duel.status !== 'pending_accept') return;

    this.cancelDuelInternal(room, duel, 'Tempo de aceite esgotado (15s).');
  }

  private handleChooseTimeout(roomId: string, duelId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const duel = room.activeDuels.get(duelId);
    if (!duel || duel.status !== 'choosing') return;

    if (duel.choiceA === null && duel.choiceB === null) {
      this.cancelDuelInternal(room, duel, 'Nenhum jogador escolheu a tempo (10s).');
      return;
    }

    // W.O. resolution
    this.resolveDuel(room, duel);
  }

  private resolveDuel(room: Room, duel: Duel): void {
    const { choiceA, choiceB } = duel;

    // Handle W.O.
    if (choiceA !== null && choiceB === null) {
      this.finishDuel(room, duel, duel.playerAId, duel.playerAName, 'wo');
      return;
    }
    if (choiceB !== null && choiceA === null) {
      this.finishDuel(room, duel, duel.playerBId, duel.playerBName, 'wo');
      return;
    }

    if (choiceA === null || choiceB === null) {
      this.cancelDuelInternal(room, duel, 'Duelo cancelado.');
      return;
    }

    const outcome = resolveJokenpo(choiceA, choiceB);
    if (outcome === 'tie') {
      this.finishDuel(room, duel, null, null, 'tie');
      return;
    }

    if (outcome === 'A') {
      this.finishDuel(room, duel, duel.playerAId, duel.playerAName, 'normal');
    } else {
      this.finishDuel(room, duel, duel.playerBId, duel.playerBName, 'normal');
    }
  }

  private finishDuel(
    room: Room,
    duel: Duel,
    winnerId: string | null,
    winnerName: string | null,
    reason: 'normal' | 'wo' | 'tie'
  ): void {
    if (duel.timer) clearTimeout(duel.timer);
    duel.status = 'finished';
    room.activeDuels.delete(duel.id);

    const result: DuelResult = {
      id: duel.id,
      playerAId: duel.playerAId,
      playerAName: duel.playerAName,
      playerBId: duel.playerBId,
      playerBName: duel.playerBName,
      choiceA: duel.choiceA,
      choiceB: duel.choiceB,
      winnerId,
      winnerName,
      reason,
      finishedAt: Date.now(),
    };

    room.roomHistory.unshift(result);
    if (room.roomHistory.length > 100) room.roomHistory.pop();

    const pA = duel.playerAId !== ADMIN_ACTOR_ID ? room.players.get(duel.playerAId) : undefined;
    const pB = room.players.get(duel.playerBId);

    if (pA) {
      pA.status = pA.connected ? 'idle' : 'offline';
      pA.history.unshift(result);
      if (pA.history.length > 50) pA.history.pop();
    }
    if (pB) {
      pB.status = pB.connected ? 'idle' : 'offline';
      pB.history.unshift(result);
      if (pB.history.length > 50) pB.history.pop();
    }

    room.lastActivityAt = Date.now();
    this.callbacks.onDuelResult(room.id, result);
    this.notifyDuelParticipantsAndAdmin(room.id, duel);
  }

  private cancelDuelInternal(room: Room, duel: Duel, reason: string): void {
    if (duel.timer) clearTimeout(duel.timer);
    room.activeDuels.delete(duel.id);

    if (duel.playerAId !== ADMIN_ACTOR_ID) {
      const pA = room.players.get(duel.playerAId);
      if (pA) pA.status = pA.connected ? 'idle' : 'offline';
    }
    const pB = room.players.get(duel.playerBId);
    if (pB) pB.status = pB.connected ? 'idle' : 'offline';

    room.lastActivityAt = Date.now();
    this.callbacks.onDuelCancelled(room.id, duel, reason);
    this.notifyDuelParticipantsAndAdmin(room.id, duel);
  }

  private findActiveDuelForActor(room: Room, actorId: string): Duel | undefined {
    for (const duel of room.activeDuels.values()) {
      if (duel.playerAId === actorId || duel.playerBId === actorId) {
        return duel;
      }
    }
    return undefined;
  }

  private notifyAllPlayers(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    for (const player of room.players.values()) {
      this.callbacks.onPlayerUpdate(roomId, player.id);
    }
  }

  private notifyDuelParticipantsAndAdmin(roomId: string, _duel: Duel): void {
    this.callbacks.onAdminUpdate(roomId);
    this.notifyAllPlayers(roomId);
  }

  getAdminRoomSnapshot(roomId: string): AdminRoomSnapshot | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    return {
      roomId: room.id,
      maxPlayers: room.maxPlayers,
      blockDuplicateIp: room.blockDuplicateIp,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
      })),
      activeDuels: Array.from(room.activeDuels.values()).map((d) => ({
        id: d.id,
        playerAId: d.playerAId,
        playerAName: d.playerAName,
        playerBId: d.playerBId,
        playerBName: d.playerBName,
        acceptedA: d.acceptedA,
        acceptedB: d.acceptedB,
        hasChosenA: d.choiceA !== null,
        hasChosenB: d.choiceB !== null,
        status: d.status,
        expiresAt: d.expiresAt,
      })),
      roomHistory: room.roomHistory,
    };
  }

  getPlayerSelfSnapshot(roomId: string, playerId: string): PlayerSelfSnapshot | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;

    const duel = this.findActiveDuelForActor(room, playerId);
    let activeDuel: PlayerDuelView | null = null;

    if (duel) {
      const isA = duel.playerAId === playerId;
      activeDuel = {
        id: duel.id,
        opponentId: isA ? duel.playerBId : duel.playerAId,
        opponentName: isA ? duel.playerBName : duel.playerAName,
        myAccepted: isA ? duel.acceptedA : duel.acceptedB,
        opponentAccepted: isA ? duel.acceptedB : duel.acceptedA,
        myChoice: isA ? duel.choiceA : duel.choiceB,
        opponentHasChosen: isA ? duel.choiceB !== null : duel.choiceA !== null,
        status: duel.status,
        expiresAt: duel.expiresAt,
      };
    }

    return {
      roomId: room.id,
      maxPlayers: room.maxPlayers,
      self: {
        id: player.id,
        name: player.name,
        status: player.status,
      },
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
      })),
      activeDuel,
      history: player.history,
    };
  }

  cleanupExpiredRooms(now = Date.now()): void {
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > this.roomIdleTtlMs) {
        this.destroyRoom(roomId);
      }
    }
    this.rateLimiter.cleanup(now);
  }
}
