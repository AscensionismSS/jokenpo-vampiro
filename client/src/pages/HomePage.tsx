import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { ChoiceIcon } from '../components/ChoiceIcon';

export function HomePage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [adminUser, setAdminUser] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Login state
  const [username, setUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Create room state
  const [roomPassword, setRoomPassword] = useState('');
  const [duelDurationSeconds, setDuelDurationSeconds] = useState(10);
  const [blockDuplicateIp, setBlockDuplicateIp] = useState(false);

  useEffect(() => {
    api
      .getAdminMe()
      .then((res) => {
        if (res.authenticated && res.user) {
          if (res.activeRoomId) {
            navigate(`/sala/${res.activeRoomId}`, { replace: true });
            return;
          }
          setAdminUser(res.user);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [navigate]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.adminLogin(username, loginPassword);
      setLoginPassword('');
      if (res.activeRoomId) {
        navigate(`/sala/${res.activeRoomId}`, { replace: true });
        return;
      }
      setAdminUser(res.user);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.createRoom({
        password: roomPassword,
        duelDurationSeconds,
        blockDuplicateIp,
      });
      navigate(`/sala/${res.roomId}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleLogout() {
    await api.adminLogout();
    setAdminUser(null);
  }

  if (loading) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">Carregando...</div>
      </div>
    );
  }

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
          <h1>Rito de Desafio</h1>
          <p className="muted" style={{ margin: 0 }}>
            {adminUser
              ? 'Disputas da noite em sigilo • Mesa do Narrador'
              : 'Entre como Narrador para conduzir os desafios da noite.'}
          </p>
        </div>

        {error && <div className="alert">{error}</div>}

        {!adminUser ? (
          <form className="stack" onSubmit={handleLogin}>
            <label className="field">
              Usuário Admin
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                required
              />
            </label>
            <label className="field">
              Senha Admin
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </label>
            <button type="submit" className="primary" style={{ padding: '12px' }}>
              Entrar como Narrador
            </button>
          </form>
        ) : (
          <form className="stack" onSubmit={handleCreateRoom}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="muted">
                Narrador: <strong style={{ color: 'var(--text)' }}>{adminUser}</strong>
              </span>
              <button type="button" className="sm" onClick={handleLogout}>
                Sair
              </button>
            </div>

            <label className="field">
              Senha da Sala (para os jogadores)
              <input
                type="password"
                value={roomPassword}
                onChange={(e) => setRoomPassword(e.target.value)}
                placeholder="Mínimo 3 caracteres"
                minLength={3}
                required
              />
            </label>

            <div className="field-block">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="field-label">Tempo de escolha no duelo</span>
                <strong className="duration-value">{duelDurationSeconds}s</strong>
              </div>
              <input
                className="range-slider"
                type="range"
                min={5}
                max={20}
                step={1}
                value={duelDurationSeconds}
                onChange={(e) => setDuelDurationSeconds(Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--crimson) ${((duelDurationSeconds - 5) / 15) * 100}%, var(--surface-3) ${((duelDurationSeconds - 5) / 15) * 100}%)`,
                }}
              />
              <div className="range-ticks">
                {[5, 10, 15, 20].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`range-tick ${duelDurationSeconds === sec ? 'active' : ''}`}
                    style={{ left: `${((sec - 5) / 15) * 100}%` }}
                    onClick={() => setDuelDurationSeconds(sec)}
                  >
                    <span className="range-tick-dot" />
                    <span>{sec}s</span>
                  </button>
                ))}
              </div>
            </div>

            <label className="toggle-card">
              <span className="toggle-text">
                <strong>Bloquear IP repetido na sala</strong>
                <span className="muted">Desative se jogadores dividirem o mesmo Wi-Fi</span>
              </span>
              <input
                className="toggle-input"
                type="checkbox"
                checked={blockDuplicateIp}
                onChange={(e) => setBlockDuplicateIp(e.target.checked)}
              />
              <span className="toggle-track" aria-hidden="true" />
            </label>

            <button type="submit" className="primary btn-lg">
              Criar Sala
            </button>
            <div className="muted" style={{ textAlign: 'center', fontSize: '0.78rem' }}>
              Limite de 10 jogadores • 1 sala ativa por vez
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
