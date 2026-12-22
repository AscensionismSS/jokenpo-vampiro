import type { AdminRoomSnapshot, PlayerSelfSnapshot } from './types';

function friendlyHttpError(status: number, serverMessage?: string): string {
  if (serverMessage && !/^Erro HTTP \d+/i.test(serverMessage)) {
    return serverMessage;
  }
  if (status >= 500) {
    return 'Servidor indisponível no momento. Aguarde alguns segundos e tente novamente.';
  }
  if (status === 401 || status === 403) {
    return 'Sessão expirada ou sem permissão. Faça login novamente.';
  }
  if (status === 404) {
    return 'Sala ou recurso não encontrado.';
  }
  if (status === 429) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes.';
  }
  return 'Não foi possível concluir a solicitação. Tente novamente.';
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      ...options,
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Verifique sua internet ou tente novamente.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(friendlyHttpError(res.status, data?.error));
  }
  return data as T;
}

export const api = {
  getAdminMe: () =>
    requestJson<{ authenticated: boolean; user?: string; activeRoomId?: string | null }>(
      '/api/admin/me'
    ),

  adminLogin: (username: string, password: string) =>
    requestJson<{ ok: boolean; user: string; activeRoomId?: string | null }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  adminLogout: () =>
    requestJson<{ ok: boolean }>('/api/admin/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  createRoom: (payload: {
    password: string;
    duelDurationSeconds: number;
    blockDuplicateIp: boolean;
  }) =>
    requestJson<{ roomId: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRoomInfo: (roomId: string) =>
    requestJson<{
      exists: boolean;
      roomId: string;
      maxPlayers: number;
      playerCount: number;
      blockDuplicateIp: boolean;
    }>(`/api/rooms/${roomId}/info`),

  getRoomMe: (roomId: string) =>
    requestJson<
      | { role: 'admin'; adminUser: string; snapshot: AdminRoomSnapshot }
      | { role: 'player'; snapshot: PlayerSelfSnapshot }
      | { role: 'guest' }
    >(`/api/rooms/${roomId}/me`),

  joinRoom: (roomId: string, name: string, password: string) =>
    requestJson<{ ok: boolean; snapshot: PlayerSelfSnapshot }>(`/api/rooms/${roomId}/join`, {
      method: 'POST',
      body: JSON.stringify({ name, password }),
    }),
};
