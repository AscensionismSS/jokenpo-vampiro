import { useEffect, useState } from 'react';
import { CHOICE_META, type Choice, type DuelResult } from '../types';
import { ChoiceIcon } from './ChoiceIcon';

interface ActiveDuelProps {
  id: string;
  opponentName: string;
  myAccepted: boolean;
  opponentAccepted: boolean;
  myChoice: Choice | null;
  opponentHasChosen: boolean;
  status: 'pending_accept' | 'choosing' | 'finished';
  expiresAt: number;
}

interface DuelModalProps {
  duel: ActiveDuelProps | null;
  lastResult: DuelResult | null;
  myActorId: string;
  onAccept?: (duelId: string) => void;
  onDecline?: (duelId: string) => void;
  onChoose: (duelId: string, choice: Choice) => void;
  onCloseResult: () => void;
}

const CHOICES: Choice[] = ['rock', 'paper', 'scissors', 'bomb'];

export function DuelModal({
  duel,
  lastResult,
  myActorId,
  onAccept,
  onDecline,
  onChoose,
  onCloseResult,
}: DuelModalProps) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!duel) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [duel]);

  if (!duel && !lastResult) return null;

  if (duel) {
    const secondsLeft = Math.max(0, Math.ceil((duel.expiresAt - now) / 1000));

    return (
      <div className="modal-backdrop">
        <div className="modal stack">
          <div className="header-bar" style={{ marginBottom: 0 }}>
            <div>
              <h3>Duelo contra {duel.opponentName}</h3>
              <span className="muted">
                {duel.status === 'pending_accept' ? 'Aguardando aceite' : 'Escolha sua jogada!'}
              </span>
            </div>
            <span className="timer-pill">{secondsLeft}s</span>
          </div>

          {duel.status === 'pending_accept' && (
            <div className="stack">
              {!duel.myAccepted ? (
                <>
                  <p className="muted">
                    Você foi desafiado! Aceite em até 15s para iniciar o duelo.
                  </p>
                  <div className="row">
                    <button
                      className="primary"
                      style={{ flex: 1 }}
                      onClick={() => onAccept?.(duel.id)}
                    >
                      Aceitar Duelo
                    </button>
                    <button
                      className="danger"
                      onClick={() => onDecline?.(duel.id)}
                    >
                      Recusar
                    </button>
                  </div>
                </>
              ) : (
                <p className="muted">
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
                      onClick={() => onChoose(duel.id, c)}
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
      </div>
    );
  }

  if (lastResult) {
    const isWinner = lastResult.winnerId === myActorId;
    const isTie = lastResult.winnerId === null;
    const headline = isTie
      ? 'Empate!'
      : isWinner
        ? 'Você Venceu!'
        : `${lastResult.winnerName} Venceu`;

    return (
      <div className="modal-backdrop">
        <div className="modal stack">
          <h3>{headline}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {lastResult.reason === 'wo'
              ? 'Vitória por W.O. (tempo esgotado).'
              : lastResult.reason === 'tie'
                ? 'Ambos escolheram a mesma jogada.'
                : 'Resultado imediato:'}
          </p>

          <div className="card" style={{ background: 'var(--surface-2)' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>{lastResult.playerAName}</strong>
                <div className="muted">
                  {lastResult.choiceA ? (
                    <span className="choice-inline">
                      <ChoiceIcon choice={lastResult.choiceA} size={16} />
                      {CHOICE_META[lastResult.choiceA].label}
                    </span>
                  ) : (
                    'Sem jogada (W.O.)'
                  )}
                </div>
              </div>
              <span className="muted">VS</span>
              <div style={{ textAlign: 'right' }}>
                <strong>{lastResult.playerBName}</strong>
                <div className="muted">
                  {lastResult.choiceB ? (
                    <span className="choice-inline">
                      <ChoiceIcon choice={lastResult.choiceB} size={16} />
                      {CHOICE_META[lastResult.choiceB].label}
                    </span>
                  ) : (
                    'Sem jogada (W.O.)'
                  )}
                </div>
              </div>
            </div>
          </div>

          <button className="primary" onClick={onCloseResult}>
            Fechar
          </button>
        </div>
      </div>
    );
  }

  return null;
}
