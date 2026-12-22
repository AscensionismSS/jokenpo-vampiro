import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import { api } from '../api';
import { ChoiceIcon } from '../components/ChoiceIcon';
import {
  ADMIN_ACTOR_ID,
  CHOICE_META,
  type AdminRoomSnapshot,
  type Choice,
  type DuelResult,
  type PlayerSelfSnapshot,
} from '../types';

const STATUS_LABEL: Record<string, string> = {
  idle: 'Disponível',
  in_duel: 'Em Duelo',
  offline: 'Offline',
};

const CHOICES: Choice[] = ['rock', 'paper', 'scissors', 'bomb'];

export function RoomPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const socketRef = useRef<Socket | null>(null);

  const [loading, setLoading] = useState(true);
  const [roomExists, setRoomExists] = useState(true);
  const [role, setRole] = useState<'admin' | 'player' | 'guest'>('guest');
  const roleRef = useRef<'admin' | 'player' | 'guest'>('guest');
  const [error, setError] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  // Guest join form
  const [playerName, setPlayerName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');

  // Snapshots
  const [adminState, setAdminState] = useState<AdminRoomSnapshot | null>(null);
  const [playerState, setPlayerState] = useState<PlayerSelfSnapshot | null>(null);

  // Admin UI state
  const [selectedForPair, setSelectedForPair] = useState<string[]>([]);
  const [historyModalPlayerId, setHistoryModalPlayerId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [now, setNow] = useState(Date.now());

  // Duel modal feedback
  const [lastResult, setLastResult] = useState<DuelResult | null>(null);
  const [adminMyChoice, setAdminMyChoice] = useState<Choice | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        await api.getRoomInfo(roomId);
        const me = await api.getRoomMe(roomId);
        if (!active) return;

        if (me.role === 'admin') {
          roleRef.current = 'admin';
          setRole('admin');
          setAdminState(me.snapshot);
          connectSocket();
        } else if (me.role === 'player') {
          roleRef.current = 'player';
          setRole('player');
          setPlayerState(me.snapshot);
          connectSocket();
        } else {
          roleRef.current = 'guest';
          setRole('guest');
        }
      } catch {
        if (active) setRoomExists(false);
      } finally {
        if (active) setLoading(false);
      }
    }

    init();

    return () => {
      active = false;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [roomId]);

  function connectSocket() {
    if (socketRef.current) {
      socketRef.current.disconnect();
    }

    const socket = io({
      withCredentials: true,
      auth: { roomId },
    });

    socket.on('admin:state', (snapshot: AdminRoomSnapshot) => {
      setAdminState(snapshot);
      if (snapshot.activeDuels.length > 0) {
        setLastResult(null);
      }
    });

    socket.on('player:state', (snapshot: PlayerSelfSnapshot) => {
      setPlayerState(snapshot);
    });

    socket.on('duel:result', (result: DuelResult) => {
      setAdminMyChoice(null);
      setLastResult(result);
    });

    socket.on('duel:cancelled', (payload: { reason: string }) => {
      setAdminMyChoice(null);
      setInfoBanner(payload.reason);
      setTimeout(() => setInfoBanner(null), 5000);
    });

    socket.on('player:kicked', (payload: { message?: string }) => {
      setError(payload.message || 'Você foi expulso da sala.');
      roleRef.current = 'guest';
      setRole('guest');
      setPlayerState(null);
      socket.disconnect();
    });

    socket.on('room:destroyed', () => {
      setRoomExists(false);
      socket.disconnect();
    });

    socketRef.current = socket;
  }

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.joinRoom(roomId, playerName, roomPassword);
      setPlayerState(res.snapshot);
      roleRef.current = 'player';
      setRole('player');
      setRoomPassword('');
      connectSocket();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function emitWithAck(event: string, payload: unknown) {
    setError(null);
    socketRef.current?.emit(event, payload, (ack: { ok: boolean; error?: string }) => {
      if (ack && !ack.ok && ack.error) {
        setError(ack.error);
      }
    });
  }

  function togglePairSelection(playerId: string) {
    setSelectedForPair((prev) => {
      if (prev.includes(playerId)) return prev.filter((id) => id !== playerId);
      if (prev.length >= 2) return [prev[1], playerId];
      return [...prev, playerId];
    });
  }

  function handlePairDuel() {
    if (selectedForPair.length !== 2) return;
    emitWithAck('admin:start_duel', {
      actorAId: selectedForPair[0],
      actorBId: selectedForPair[1],
    });
    setSelectedForPair([]);
  }

  function handleCopyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  if (loading) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">Conectando à sala...</div>
      </div>
    );
  }

  if (!roomExists) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card stack">
          <div className="brand-header">
            <div className="brand-icons">
              <ChoiceIcon choice="rock" size={26} />
              <ChoiceIcon choice="paper" size={26} />
              <ChoiceIcon choice="scissors" size={26} />
              <ChoiceIcon choice="bomb" size={26} />
            </div>
            <h2>Sala não encontrada</h2>
            <p className="muted" style={{ margin: 0 }}>
              O Narrador pode ter desfeito a sala ou ela expirou por inatividade.
            </p>
          </div>
          <button className="primary" onClick={() => navigate('/')}>
            Voltar ao início
          </button>
        </div>
      </div>
    );
  }

  if (role === 'guest') {
    return (
      <div className="auth-wrapper">
        <div className="auth-card stack">
          <div className="brand-header">
            <div className="brand-icons">
              <ChoiceIcon choice="rock" size={26} />
              <ChoiceIcon choice="paper" size={26} />
              <ChoiceIcon choice="scissors" size={26} />
              <ChoiceIcon choice="bomb" size={26} />
            </div>
            <h2>Rito de Desafio</h2>
            <p className="muted" style={{ margin: 0 }}>
              Mesa #{roomId}
            </p>
          </div>
          {error && <div className="alert">{error}</div>}
          <form className="stack" onSubmit={handleJoin}>
            <label className="field">
              Seu Nome
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Ex.: Alucard"
                minLength={2}
                maxLength={24}
                required
              />
            </label>
            <label className="field">
              Senha da Sala
              <input
                type="password"
                value={roomPassword}
                onChange={(e) => setRoomPassword(e.target.value)}
                placeholder="Digite a senha"
                required
              />
            </label>
            <button type="submit" className="primary" style={{ padding: '12px' }}>
              Entrar na Sala
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (role === 'admin' && adminState) {
    const modalPlayer = historyModalPlayerId
      ? adminState.players.find((p) => p.id === historyModalPlayerId) || null
      : null;

    const modalPlayerHistory = historyModalPlayerId
      ? adminState.roomHistory.filter(
          (h) => h.playerAId === historyModalPlayerId || h.playerBId === historyModalPlayerId
        )
      : [];

    const modalWins = modalPlayerHistory.filter((h) => h.winnerId === historyModalPlayerId).length;
    const modalTies = modalPlayerHistory.filter((h) => h.winnerId === null).length;
    const modalLosses = modalPlayerHistory.length - modalWins - modalTies;
    const isAdminBusy = adminState.activeDuels.some(
      (d) => d.playerAId === ADMIN_ACTOR_ID || d.playerBId === ADMIN_ACTOR_ID
    );

    return (
      <div className="room-shell">
        {/* Topbar */}
        <div className="topbar">
          <div>
            <h2 style={{ margin: 0 }}>Sala #{adminState.roomId} — Narrador</h2>
            <div className="muted" style={{ marginTop: 4 }}>
              Jogadores: <strong>{adminState.players.length}/{adminState.maxPlayers}</strong>
            </div>
          </div>

          <div className="row">
            <button onClick={handleCopyLink}>
              {copiedLink ? '✓ Link copiado!' : 'Copiar Link da Sala'}
            </button>
            <button
              className="danger"
              onClick={() => {
                if (confirm('Desfazer a sala e desconectar todos os jogadores?')) {
                  emitWithAck('admin:destroy_room', {});
                }
              }}
            >
              Desfazer Sala
            </button>
          </div>
        </div>

        {error && <div className="alert">{error}</div>}

        {/* 3-Column Dashboard: Left (History), Center (Arena), Right (Players) */}
        <div className="admin-grid">
          {/* LEFT: General Room History (Admin only) */}
          <aside className="panel admin-col-history">
            <div className="panel-header">
              <h3 className="panel-title">Histórico da Sala</h3>
              <span className="muted">{adminState.roomHistory.length} duelo(s)</span>
            </div>

            {adminState.roomHistory.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Nenhum duelo finalizado ainda.
              </p>
            ) : (
              <div className="history-list">
                {adminState.roomHistory.map((h) => (
                  <div key={h.id} className="history-item">
                    <div className="history-item-top">
                      <span>
                        <strong>{h.playerAName}</strong> vs <strong>{h.playerBName}</strong>
                      </span>
                      <strong>{h.winnerName ? `🏆 ${h.winnerName}` : 'Empate'}</strong>
                    </div>
                    <div className="muted choice-inline" style={{ fontSize: '0.78rem' }}>
                      {h.choiceA ? (
                        <span className="choice-inline">
                          <ChoiceIcon choice={h.choiceA} size={15} />
                          {CHOICE_META[h.choiceA].label}
                        </span>
                      ) : (
                        'W.O.'
                      )}
                      <span>×</span>
                      {h.choiceB ? (
                        <span className="choice-inline">
                          <ChoiceIcon choice={h.choiceB} size={15} />
                          {CHOICE_META[h.choiceB].label}
                        </span>
                      ) : (
                        'W.O.'
                      )}
                      {h.reason === 'wo' ? ' (W.O.)' : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>

          {/* CENTER: Arena (Active Participants & Pairing) */}
          <main className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Arena de Duelos</h3>
              <span className="muted">{adminState.activeDuels.length} ativo(s)</span>
            </div>

            {selectedForPair.length > 0 && (() => {
              const pairA = adminState.players.find((p) => p.id === selectedForPair[0]);
              const pairB = selectedForPair[1]
                ? adminState.players.find((p) => p.id === selectedForPair[1])
                : undefined;

              return (
                <div className="arena-box pair-banner" style={{ flex: '0 0 auto' }}>
                  <div className="pair-banner-info">
                    <span className="muted" style={{ fontSize: '0.8rem' }}>
                      Pareamento ({selectedForPair.length}/2)
                    </span>
                    <div className="pair-names">
                      <strong>{pairA?.name ?? 'Jogador 1'}</strong>
                      <span className="vs-badge" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                        VS
                      </span>
                      {pairB ? (
                        <strong>{pairB.name}</strong>
                      ) : (
                        <span className="muted">Selecione o 2º jogador</span>
                      )}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 10 }}>
                    <button className="pair-clear-btn" onClick={() => setSelectedForPair([])}>
                      Limpar
                    </button>
                    <button
                      className="primary pair-start-btn"
                      disabled={selectedForPair.length !== 2}
                      onClick={handlePairDuel}
                    >
                      Iniciar Duelo
                    </button>
                  </div>
                </div>
              );
            })()}

            {adminState.activeDuels.length === 0 ? (
              lastResult ? (
                <div className="arena-box" style={{ textAlign: 'center', padding: '28px 20px' }}>
                  <div>
                    <h2 style={{ margin: 0 }}>
                      {lastResult.winnerName ? `🏆 ${lastResult.winnerName} Venceu!` : '🤝 Empate!'}
                    </h2>
                    <p className="muted" style={{ margin: '6px 0 0' }}>
                      {lastResult.reason === 'wo'
                        ? 'Vitória por W.O. (tempo esgotado)'
                        : lastResult.reason === 'tie'
                          ? 'Ambos escolheram a mesma jogada'
                          : 'Duelo finalizado'}
                    </p>
                  </div>

                  <div className="duel-vs-row" style={{ margin: '8px 0' }}>
                    <div
                      className={`duel-fighter ${
                        lastResult.winnerId === lastResult.playerAId ? 'winner' : ''
                      }`}
                    >
                      <strong style={{ fontSize: '1.05rem' }}>{lastResult.playerAName}</strong>
                      <div
                        className="choice-inline"
                        style={{ justifyContent: 'center', marginTop: 10, fontSize: '0.95rem' }}
                      >
                        {lastResult.choiceA ? (
                          <>
                            <ChoiceIcon choice={lastResult.choiceA} size={28} />
                            <span>{CHOICE_META[lastResult.choiceA].label}</span>
                          </>
                        ) : (
                          <span className="muted">Sem jogada (W.O.)</span>
                        )}
                      </div>
                    </div>

                    <span className="vs-badge">VS</span>

                    <div
                      className={`duel-fighter ${
                        lastResult.winnerId === lastResult.playerBId ? 'winner' : ''
                      }`}
                    >
                      <strong style={{ fontSize: '1.05rem' }}>{lastResult.playerBName}</strong>
                      <div
                        className="choice-inline"
                        style={{ justifyContent: 'center', marginTop: 10, fontSize: '0.95rem' }}
                      >
                        {lastResult.choiceB ? (
                          <>
                            <ChoiceIcon choice={lastResult.choiceB} size={28} />
                            <span>{CHOICE_META[lastResult.choiceB].label}</span>
                          </>
                        ) : (
                          <span className="muted">Sem jogada (W.O.)</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <button onClick={() => setLastResult(null)}>Limpar</button>
                  </div>
                </div>
              ) : (
                <div className="arena-box" style={{ textAlign: 'center', padding: '36px 18px' }}>
                  <div style={{ fontSize: '2rem' }}>⚔️</div>
                  <strong>Nenhum duelo acontecendo agora</strong>
                  <p className="muted" style={{ margin: 0 }}>
                    Clique em <strong>Desafiar</strong> em um jogador à direita, ou selecione{' '}
                    <strong>2 jogadores (Parear / Arrastar)</strong> para colocá-los na arena.
                  </p>
                </div>
              )
            ) : (
              <div className="stack">
                {adminState.activeDuels.map((d) => {
                  const secondsLeft = Math.max(0, Math.ceil((d.expiresAt - now) / 1000));
                  const isAdminInDuel = d.playerAId === ADMIN_ACTOR_ID;

                  return (
                    <div key={d.id} className="duel-live-card">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <span className="badge in_duel">
                          {d.status === 'pending_accept' ? 'Aguardando aceite' : 'Escolhendo jogada'}
                        </span>
                        <div className="row">
                          <span className="timer-pill">{secondsLeft}s</span>
                          <button
                            className="danger sm"
                            title="Cancelar duelo atual (desbloqueia jogadores)"
                            onClick={() => emitWithAck('admin:cancel_duel', { duelId: d.id })}
                          >
                            Cancelar Duelo
                          </button>
                        </div>
                      </div>

                      <div className="duel-vs-row">
                        <div className="duel-fighter">
                          <strong>{d.playerAName}</strong>
                          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                            {d.status === 'pending_accept'
                              ? d.acceptedA
                                ? '✓ Aceitou'
                                : '⏳ Pendente'
                              : d.hasChosenA
                                ? '✓ Escolheu'
                                : '⏳ Pensando...'}
                          </div>
                        </div>
                        <span className="vs-badge">VS</span>
                        <div className="duel-fighter">
                          <strong>{d.playerBName}</strong>
                          <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                            {d.status === 'pending_accept'
                              ? d.acceptedB
                                ? '✓ Aceitou'
                                : '⏳ Pendente'
                              : d.hasChosenB
                                ? '✓ Escolheu'
                                : '⏳ Pensando...'}
                          </div>
                        </div>
                      </div>

                      {/* Admin inline controls when Admin is fighting */}
                      {isAdminInDuel && d.status === 'choosing' && (
                        <div className="moves-grid">
                          {CHOICES.map((c) => {
                            const meta = CHOICE_META[c];
                            const isChosen = d.hasChosenA && adminMyChoice === c;
                            return (
                              <button
                                key={c}
                                className={`move-btn ${isChosen ? 'chosen' : ''}`}
                                disabled={d.hasChosenA}
                                onClick={() => {
                                  setAdminMyChoice(c);
                                  emitWithAck('admin:submit_choice', { duelId: d.id, choice: c });
                                }}
                              >
                                <ChoiceIcon choice={c} size={30} />
                                <strong>{meta.label}</strong>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </main>

          {/* RIGHT: Players List OR Individual Player History */}
          <aside className="panel">
            {historyModalPlayerId ? (
              <>
                <div className="panel-header">
                  <h3 className="panel-title">Histórico: {modalPlayer?.name ?? 'Jogador'}</h3>
                  <button
                    className="sm"
                    title="Fechar histórico"
                    onClick={() => setHistoryModalPlayerId(null)}
                  >
                    ✕
                  </button>
                </div>

                <div className="stats-row">
                  <span className="stat-pill win">Vitórias: {modalWins}</span>
                  <span className="stat-pill loss">Derrotas: {modalLosses}</span>
                  <span className="stat-pill tie">Empates: {modalTies}</span>
                </div>

                {modalPlayerHistory.length === 0 ? (
                  <p className="muted" style={{ margin: 0, flex: 1 }}>
                    Este jogador ainda não participou de nenhum duelo.
                  </p>
                ) : (
                  <div className="history-list">
                    {modalPlayerHistory.map((h) => {
                      const isWin = h.winnerId === historyModalPlayerId;
                      const isTie = h.winnerId === null;
                      return (
                        <div key={h.id} className="history-item">
                          <div className="history-item-top">
                            <span>
                              <strong>{h.playerAName}</strong> vs <strong>{h.playerBName}</strong>
                            </span>
                            <strong>
                              {isWin ? '🏆 Vitória' : isTie ? 'Empate' : 'Derrota'}
                            </strong>
                          </div>
                          <div className="muted choice-inline" style={{ fontSize: '0.78rem' }}>
                            {h.choiceA ? (
                              <span className="choice-inline">
                                <ChoiceIcon choice={h.choiceA} size={15} />
                                {CHOICE_META[h.choiceA].label}
                              </span>
                            ) : (
                              'W.O.'
                            )}
                            <span>×</span>
                            {h.choiceB ? (
                              <span className="choice-inline">
                                <ChoiceIcon choice={h.choiceB} size={15} />
                                {CHOICE_META[h.choiceB].label}
                              </span>
                            ) : (
                              'W.O.'
                            )}
                            {h.reason === 'wo' ? ' (W.O.)' : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  style={{ width: '100%', flexShrink: 0 }}
                  onClick={() => setHistoryModalPlayerId(null)}
                >
                  Voltar para Jogadores
                </button>
              </>
            ) : (
              <>
                <div className="panel-header">
                  <h3 className="panel-title">Jogadores ({adminState.players.length}/10)</h3>
                </div>

                {adminState.players.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Nenhum jogador entrou ainda. Copie o link acima e envie com a senha!
                  </p>
                ) : (
                  <div className="players-list">
                    {adminState.players.map((p) => {
                      const isSelected = selectedForPair.includes(p.id);
                      const canDuel = p.status === 'idle';

                      return (
                        <div
                          key={p.id}
                          className={`player-card ${isSelected ? 'selected' : ''}`}
                          draggable={canDuel}
                          onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const sourceId = e.dataTransfer.getData('text/plain');
                            const sourcePlayer = adminState.players.find((pl) => pl.id === sourceId);
                            if (
                              sourceId &&
                              sourceId !== p.id &&
                              canDuel &&
                              sourcePlayer?.status === 'idle'
                            ) {
                              emitWithAck('admin:start_duel', {
                                actorAId: sourceId,
                                actorBId: p.id,
                              });
                              setSelectedForPair([]);
                            }
                          }}
                        >
                          <div className="row" style={{ justifyContent: 'space-between' }}>
                            <strong>{p.name}</strong>
                            <span className={`badge ${p.status}`}>{STATUS_LABEL[p.status]}</span>
                          </div>

                          <div className="player-actions-grid">
                            <button
                              className="primary sm"
                              disabled={!canDuel || isAdminBusy}
                              title={isAdminBusy ? 'Você já está em um duelo ativo' : undefined}
                              onClick={() =>
                                emitWithAck('admin:start_duel', {
                                  actorAId: ADMIN_ACTOR_ID,
                                  actorBId: p.id,
                                })
                              }
                            >
                              Desafiar
                            </button>
                            <button
                              className={`sm ${isSelected ? 'pair-btn-active' : ''}`}
                              disabled={!canDuel}
                              onClick={() => togglePairSelection(p.id)}
                            >
                              {isSelected ? '✓ Par' : 'Parear'}
                            </button>
                            <button
                              className="sm"
                              title="Ver histórico individual deste jogador"
                              onClick={() => setHistoryModalPlayerId(p.id)}
                            >
                              Histórico
                            </button>
                            <button
                              className="danger sm"
                              title="Expulsar da sala"
                              onClick={() => emitWithAck('admin:kick_player', { playerId: p.id })}
                            >
                              Kick
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    );
  }

  // Player View (Zero Exposure — same 3-column layout without Admin controls)
  if (role === 'player' && playerState) {
    const duel = playerState.activeDuel;
    const duelSecondsLeft = duel ? Math.max(0, Math.ceil((duel.expiresAt - now) / 1000)) : 0;

    return (
      <div className="room-shell">
        {/* Topbar */}
        <div className="topbar">
          <div>
            <h2 style={{ margin: 0 }}>Mesa #{playerState.roomId} — {playerState.self.name}</h2>
            <div className="muted" style={{ marginTop: 4 }}>
              Seus duelos e seu histórico são privados nesta mesa.
            </div>
          </div>

          <span className={`badge ${playerState.self.status}`}>
            {STATUS_LABEL[playerState.self.status]}
          </span>
        </div>

        {error && <div className="alert">{error}</div>}

        {/* 3-Column Dashboard: Left (My History), Center (Arena), Right (My Profile) */}
        <div className="admin-grid">
          {/* LEFT: Player's Private History */}
          <aside className="panel admin-col-history">
            <div className="panel-header">
              <h3 className="panel-title">Seu Histórico</h3>
              <span className="muted">{playerState.history.length} duelo(s)</span>
            </div>

            {playerState.history.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Você ainda não participou de nenhum duelo.
              </p>
            ) : (
              <div className="history-list">
                {playerState.history.map((h) => (
                  <div key={h.id} className="history-item">
                    <div className="history-item-top">
                      <span>
                        <strong>{h.playerAName}</strong> vs <strong>{h.playerBName}</strong>
                      </span>
                      <strong>
                        {h.winnerId === playerState.self.id
                          ? '🏆 Vitória'
                          : h.winnerId === null
                            ? 'Empate'
                            : 'Derrota'}
                      </strong>
                    </div>
                    <div className="muted choice-inline" style={{ fontSize: '0.78rem' }}>
                      {h.choiceA ? (
                        <span className="choice-inline">
                          <ChoiceIcon choice={h.choiceA} size={15} />
                          {CHOICE_META[h.choiceA].label}
                        </span>
                      ) : (
                        'W.O.'
                      )}
                      <span>×</span>
                      {h.choiceB ? (
                        <span className="choice-inline">
                          <ChoiceIcon choice={h.choiceB} size={15} />
                          {CHOICE_META[h.choiceB].label}
                        </span>
                      ) : (
                        'W.O.'
                      )}
                      {h.reason === 'wo' ? ' (W.O.)' : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>

          {/* CENTER: Arena de Duelos (Player) */}
          <main className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Arena de Duelos</h3>
              <span className="muted">{duel ? '1 ativo' : 'Aguardando'}</span>
            </div>

            {duel ? (
              <div className="duel-live-card">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="badge in_duel">
                    {duel.status === 'pending_accept' ? 'Aguardando aceite' : 'Escolha sua jogada!'}
                  </span>
                  <span className="timer-pill">{duelSecondsLeft}s</span>
                </div>

                <div className="duel-vs-row">
                  <div className="duel-fighter">
                    <strong>{playerState.self.name} (Você)</strong>
                    <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                      {duel.status === 'pending_accept'
                        ? duel.myAccepted
                          ? '✓ Aceito'
                          : '⏳ Pendente'
                        : duel.myChoice
                          ? `✓ ${CHOICE_META[duel.myChoice].label}`
                          : '⏳ Sua vez'}
                    </div>
                  </div>
                  <span className="vs-badge">VS</span>
                  <div className="duel-fighter">
                    <strong>{duel.opponentName}</strong>
                    <div className="muted" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                      {duel.status === 'pending_accept'
                        ? duel.opponentAccepted
                          ? '✓ Aceitou'
                          : '⏳ Pendente'
                        : duel.opponentHasChosen
                          ? '✓ Escolheu'
                          : '⏳ Pensando...'}
                    </div>
                  </div>
                </div>

                {duel.status === 'pending_accept' && (
                  <div className="stack">
                    {!duel.myAccepted ? (
                      <>
                        <p className="muted" style={{ margin: 0, textAlign: 'center' }}>
                          Você foi desafiado! Aceite em até 15s para iniciar o duelo.
                        </p>
                        <div className="row">
                          <button
                            className="primary"
                            style={{ flex: 1 }}
                            onClick={() => emitWithAck('player:accept_duel', { duelId: duel.id })}
                          >
                            Aceitar Duelo
                          </button>
                          <button
                            className="danger"
                            onClick={() => emitWithAck('player:decline_duel', { duelId: duel.id })}
                          >
                            Recusar
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="muted" style={{ margin: 0, textAlign: 'center' }}>
                        Você aceitou. Aguardando {duel.opponentName} aceitar...
                      </p>
                    )}
                  </div>
                )}

                {duel.status === 'choosing' && (
                  <div className="stack">
                    <div className="moves-grid">
                      {CHOICES.map((c) => {
                        const meta = CHOICE_META[c];
                        const isChosen = duel.myChoice === c;
                        return (
                          <button
                            key={c}
                            className={`move-btn ${isChosen ? 'chosen' : ''}`}
                            disabled={duel.myChoice !== null}
                            onClick={() =>
                              emitWithAck('player:submit_choice', { duelId: duel.id, choice: c })
                            }
                          >
                            <ChoiceIcon choice={c} size={34} />
                            <strong>{meta.label}</strong>
                            <span className="muted" style={{ fontSize: '0.75rem' }}>
                              {meta.beats}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="muted" style={{ textAlign: 'center', margin: 0 }}>
                      {duel.myChoice
                        ? duel.opponentHasChosen
                          ? 'Resolvendo...'
                          : `Jogada travada (${CHOICE_META[duel.myChoice].label}). Aguardando ${duel.opponentName}...`
                        : duel.opponentHasChosen
                          ? `${duel.opponentName} já escolheu! Escolha rápido!`
                          : 'Assim que os dois escolherem, o duelo resolve na hora.'}
                    </p>
                  </div>
                )}
              </div>
            ) : lastResult ? (
              <div className="arena-box" style={{ textAlign: 'center', padding: '28px 20px' }}>
                <div>
                  <h2 style={{ margin: 0 }}>
                    {lastResult.winnerId === null
                      ? '🤝 Empate!'
                      : lastResult.winnerId === playerState.self.id
                        ? '🏆 Você Venceu!'
                        : `${lastResult.winnerName} Venceu`}
                  </h2>
                  <p className="muted" style={{ margin: '6px 0 0' }}>
                    {lastResult.reason === 'wo'
                      ? 'Vitória por W.O. (tempo esgotado)'
                      : lastResult.reason === 'tie'
                        ? 'Ambos escolheram a mesma jogada'
                        : 'Duelo finalizado'}
                  </p>
                </div>

                <div className="duel-vs-row" style={{ margin: '8px 0' }}>
                  <div
                    className={`duel-fighter ${
                      lastResult.winnerId === lastResult.playerAId ? 'winner' : ''
                    }`}
                  >
                    <strong style={{ fontSize: '1.05rem' }}>{lastResult.playerAName}</strong>
                    <div
                      className="choice-inline"
                      style={{ justifyContent: 'center', marginTop: 10, fontSize: '0.95rem' }}
                    >
                      {lastResult.choiceA ? (
                        <>
                          <ChoiceIcon choice={lastResult.choiceA} size={28} />
                          <span>{CHOICE_META[lastResult.choiceA].label}</span>
                        </>
                      ) : (
                        <span className="muted">Sem jogada (W.O.)</span>
                      )}
                    </div>
                  </div>
                  <span className="vs-badge">VS</span>
                  <div
                    className={`duel-fighter ${
                      lastResult.winnerId === lastResult.playerBId ? 'winner' : ''
                    }`}
                  >
                    <strong style={{ fontSize: '1.05rem' }}>{lastResult.playerBName}</strong>
                    <div
                      className="choice-inline"
                      style={{ justifyContent: 'center', marginTop: 10, fontSize: '0.95rem' }}
                    >
                      {lastResult.choiceB ? (
                        <>
                          <ChoiceIcon choice={lastResult.choiceB} size={28} />
                          <span>{CHOICE_META[lastResult.choiceB].label}</span>
                        </>
                      ) : (
                        <span className="muted">Sem jogada (W.O.)</span>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <button className="primary" onClick={() => setLastResult(null)}>
                    Fechar
                  </button>
                </div>
              </div>
            ) : (
              <div className="arena-box" style={{ textAlign: 'center', padding: '36px 18px' }}>
                <div style={{ fontSize: '2rem' }}>⚔️</div>
                <strong>Aguardando desafio do Narrador</strong>
                <p className="muted" style={{ margin: 0 }}>
                  {infoBanner || 'Quando o Narrador iniciar um duelo para você, ele aparecerá aqui.'}
                </p>
              </div>
            )}
          </main>

          {/* RIGHT: Players in Room (read-only list for Player) */}
          <aside className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                Jogadores na Sala ({playerState.players.length}/{playerState.maxPlayers})
              </h3>
            </div>

            <div className="players-list">
              {playerState.players.map((p) => (
                <div key={p.id} className="player-card">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>
                      {p.name}
                      {p.id === playerState.self.id ? ' (Você)' : ''}
                    </strong>
                    <span className={`badge ${p.status}`}>{STATUS_LABEL[p.status]}</span>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return null;
}
