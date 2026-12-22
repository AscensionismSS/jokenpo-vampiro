import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ADMIN_ACTOR_ID, resolveJokenpo, RoomManager } from './engine.js';

describe('resolveJokenpo', () => {
  it('follows Pedra, Papel, Tesoura e Bomba rules', () => {
    expect(resolveJokenpo('rock', 'scissors')).toBe('A');
    expect(resolveJokenpo('rock', 'paper')).toBe('B');
    expect(resolveJokenpo('rock', 'bomb')).toBe('B');

    expect(resolveJokenpo('paper', 'rock')).toBe('A');
    expect(resolveJokenpo('paper', 'scissors')).toBe('B');
    expect(resolveJokenpo('paper', 'bomb')).toBe('B');

    expect(resolveJokenpo('scissors', 'paper')).toBe('A');
    expect(resolveJokenpo('scissors', 'bomb')).toBe('A');
    expect(resolveJokenpo('scissors', 'rock')).toBe('B');

    expect(resolveJokenpo('bomb', 'rock')).toBe('A');
    expect(resolveJokenpo('bomb', 'paper')).toBe('A');
    expect(resolveJokenpo('bomb', 'scissors')).toBe('B');
    expect(resolveJokenpo('bomb', 'bomb')).toBe('tie');
  });
});

describe('RoomManager', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('enforces max 10 players, duplicate names, optional blockDuplicateIp, and F5 recovery', () => {
    const rm = new RoomManager({
      cookieSecret: 'test-secret-32-chars-minimum-length',
      maxPlayersPerRoom: 10,
    });

    const room = rm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      blockDuplicateIp: false,
    });

    // 2 players on same IP allowed when blockDuplicateIp = false
    const j1 = rm.joinRoom({ roomId: room.id, rawName: 'Alice', password: '123', ip: '1.1.1.1' });
    const j2 = rm.joinRoom({ roomId: room.id, rawName: 'Bob', password: '123', ip: '1.1.1.1' });

    // Duplicate name blocked
    expect(() =>
      rm.joinRoom({ roomId: room.id, rawName: 'alice', password: '123', ip: '2.2.2.2' })
    ).toThrow(/Já existe um jogador/);

    // F5 recovery with existing session token succeeds without duplicating
    const reconnect = rm.joinRoom({
      roomId: room.id,
      rawName: 'Alice',
      password: 'wrong-not-needed-with-token',
      ip: '1.1.1.1',
      existingSessionToken: j1.sessionToken,
    });
    expect(reconnect.reconnected).toBe(true);
    expect(reconnect.player.id).toBe(j1.player.id);

    // Fill up to 10
    for (let i = 3; i <= 10; i++) {
      rm.joinRoom({ roomId: room.id, rawName: `Player${i}`, password: '123', ip: `10.0.0.${i}` });
    }
    expect(() =>
      rm.joinRoom({ roomId: room.id, rawName: 'Player11', password: '123', ip: '10.0.0.11' })
    ).toThrow(/Sala lotada/);

    // Strict IP block room (use fresh RoomManager due to global single-room rule)
    const strictRm = new RoomManager({
      cookieSecret: 'test-secret-32-chars-minimum-length',
      maxPlayersPerRoom: 10,
    });
    const strictRoom = strictRm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      blockDuplicateIp: true,
    });
    strictRm.joinRoom({ roomId: strictRoom.id, rawName: 'JogadorA', password: '123', ip: '9.9.9.9' });
    expect(() =>
      strictRm.joinRoom({ roomId: strictRoom.id, rawName: 'JogadorB', password: '123', ip: '9.9.9.9' })
    ).toThrow(/apenas 1 jogador por endereço IP/);
    expect(j2.player.name).toBe('Bob');
  });

  it('enforces at most 1 active room globally until destroyed', () => {
    const rm = new RoomManager({ cookieSecret: 'test-secret' });
    expect(rm.getActiveRoomId()).toBeNull();

    const room1 = rm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      blockDuplicateIp: false,
    });
    expect(rm.getActiveRoomId()).toBe(room1.id);

    expect(() =>
      rm.createRoom({
        createdByAdmin: 'admin',
        password: '456',
        blockDuplicateIp: false,
      })
    ).toThrow(/Já existe uma sala ativa/);

    rm.destroyRoom(room1.id);
    expect(rm.getActiveRoomId()).toBeNull();

    const room2 = rm.createRoom({
      createdByAdmin: 'admin',
      password: '456',
      blockDuplicateIp: false,
    });
    expect(rm.getActiveRoomId()).toBe(room2.id);
  });

  it('rate-limits wrong room passwords', () => {
    const rm = new RoomManager({ cookieSecret: 'test-secret' });
    const room = rm.createRoom({
      createdByAdmin: 'admin',
      password: 'secret',
      blockDuplicateIp: false,
    });

    for (let i = 0; i < 4; i++) {
      expect(() =>
        rm.joinRoom({ roomId: room.id, rawName: 'Eve', password: 'bad', ip: '5.5.5.5' })
      ).toThrow(/Senha da sala incorreta/);
    }
    expect(() =>
      rm.joinRoom({ roomId: room.id, rawName: 'Eve', password: 'bad', ip: '5.5.5.5' })
    ).toThrow(/Acesso bloqueado/);
  });

  it('handles accept timeout (15s), immediate duel resolution, and zero-exposure snapshots', () => {
    const onDuelResult = vi.fn();
    const onDuelCancelled = vi.fn();
    const rm = new RoomManager(
      { cookieSecret: 'test-secret', acceptTimeoutMs: 15_000, chooseTimeoutMs: 10_000 },
      { onDuelResult, onDuelCancelled }
    );

    const room = rm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      blockDuplicateIp: false,
    });
    const { player: pA } = rm.joinRoom({ roomId: room.id, rawName: 'Alucard', password: '123', ip: '1.1.1.1' });
    const { player: pB } = rm.joinRoom({ roomId: room.id, rawName: 'Belmont', password: '123', ip: '2.2.2.2' });
    const { player: pC } = rm.joinRoom({ roomId: room.id, rawName: 'Observer', password: '123', ip: '3.3.3.3' });

    // Duel 1: accept timeout
    rm.startDuel(room.id, pA.id, pB.id);
    vi.advanceTimersByTime(15_000);
    expect(onDuelCancelled).toHaveBeenCalledTimes(1);

    // Duel 2: both accept -> choosing -> pA chooses bomb, pB must NOT see pA's choice!
    const duel2 = rm.startDuel(room.id, pA.id, pB.id);
    rm.acceptDuel(room.id, duel2.id, pA.id);
    rm.acceptDuel(room.id, duel2.id, pB.id);
    rm.submitChoice(room.id, duel2.id, pA.id, 'bomb');

    const snapB = rm.getPlayerSelfSnapshot(room.id, pB.id)!;
    expect(snapB.activeDuel?.opponentHasChosen).toBe(true);
    expect((snapB.activeDuel as unknown as Record<string, unknown>).choiceA).toBeUndefined();

    // Observer sees public room player list (name/status only) and ZERO other duels
    const snapC = rm.getPlayerSelfSnapshot(room.id, pC.id)!;
    expect(snapC.activeDuel).toBeNull();
    expect(snapC.history).toHaveLength(0);
    expect(snapC.players).toHaveLength(3);
    expect(Object.keys(snapC.players[0]).sort()).toEqual(['id', 'name', 'status']);

    // pB chooses paper -> immediate resolution (bomb beats paper)
    rm.submitChoice(room.id, duel2.id, pB.id, 'paper');
    expect(onDuelResult).toHaveBeenCalledTimes(1);
    expect(onDuelResult.mock.calls[0][1].winnerId).toBe(pA.id);
  });

  it('supports Admin vs Player, tie resolution, W.O., kick, and destroyRoom', () => {
    const onDuelResult = vi.fn();
    const onPlayerKicked = vi.fn();
    const onRoomDestroyed = vi.fn();

    const rm = new RoomManager(
      { cookieSecret: 'test-secret', acceptTimeoutMs: 15_000, chooseTimeoutMs: 10_000 },
      { onDuelResult, onPlayerKicked, onRoomDestroyed }
    );

    const room = rm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      blockDuplicateIp: false,
    });
    const { player: pA } = rm.joinRoom({ roomId: room.id, rawName: 'Nosferatu', password: '123', ip: '1.1.1.1' });

    const duel1 = rm.startDuel(room.id, ADMIN_ACTOR_ID, pA.id);
    rm.acceptDuel(room.id, duel1.id, pA.id);

    // Both pick rock -> finishes immediately as tie
    rm.submitChoice(room.id, duel1.id, ADMIN_ACTOR_ID, 'rock');
    rm.submitChoice(room.id, duel1.id, pA.id, 'rock');
    expect(onDuelResult).toHaveBeenCalledTimes(1);
    expect(onDuelResult.mock.calls[0][1]).toMatchObject({
      reason: 'tie',
      winnerId: null,
      choiceA: 'rock',
      choiceB: 'rock',
    });

    // New duel: Admin cannot start a second Admin vs Player duel while already in one
    const duel2 = rm.startDuel(room.id, ADMIN_ACTOR_ID, pA.id);
    rm.acceptDuel(room.id, duel2.id, pA.id);
    const { player: pB } = rm.joinRoom({ roomId: room.id, rawName: 'Alucard', password: '123', ip: '2.2.2.2' });
    expect(() => rm.startDuel(room.id, ADMIN_ACTOR_ID, pB.id)).toThrow(/Narrador já está em um duelo/);

    // Only pA picks scissors, Admin times out -> pA wins by W.O.
    rm.submitChoice(room.id, duel2.id, pA.id, 'scissors');
    vi.advanceTimersByTime(10_000);
    expect(onDuelResult).toHaveBeenCalledTimes(2);
    expect(onDuelResult.mock.calls[1][1].reason).toBe('wo');
    expect(onDuelResult.mock.calls[1][1].winnerId).toBe(pA.id);

    rm.kickPlayer(room.id, pA.id);
    expect(onPlayerKicked).toHaveBeenCalledWith(room.id, pA.id);

    rm.destroyRoom(room.id);
    expect(onRoomDestroyed).toHaveBeenCalledWith(room.id);
    expect(rm.getRoom(room.id)).toBeUndefined();
  });

  it('validates duelDurationSeconds (5..20) and lets Admin cancel an active duel without locking offline players', () => {
    const onDuelCancelled = vi.fn();
    const rm = new RoomManager({ cookieSecret: 'test-secret' }, { onDuelCancelled });

    expect(() =>
      rm.createRoom({
        createdByAdmin: 'admin',
        password: '123',
        duelDurationSeconds: 4,
        blockDuplicateIp: false,
      })
    ).toThrow(/entre 5 e 20 segundos/);

    expect(() =>
      rm.createRoom({
        createdByAdmin: 'admin',
        password: '123',
        duelDurationSeconds: 21,
        blockDuplicateIp: false,
      })
    ).toThrow(/entre 5 e 20 segundos/);

    const room = rm.createRoom({
      createdByAdmin: 'admin',
      password: '123',
      duelDurationSeconds: 15,
      blockDuplicateIp: false,
    });
    expect(room.duelDurationSeconds).toBe(15);

    const { player: pA } = rm.joinRoom({ roomId: room.id, rawName: 'Cain', password: '123', ip: '1.1.1.1' });
    const duel = rm.startDuel(room.id, ADMIN_ACTOR_ID, pA.id);
    rm.setPlayerConnectionState(room.id, pA.id, false);
    rm.cancelDuelByAdmin(room.id, duel.id);

    expect(onDuelCancelled).toHaveBeenCalledTimes(1);
    expect(pA.status).toBe('offline');
  });
});
