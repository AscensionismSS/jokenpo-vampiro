export type Choice = 'rock' | 'paper' | 'scissors' | 'bomb';
export type PlayerStatus = 'idle' | 'in_duel' | 'offline';
export type DuelStatus = 'pending_accept' | 'choosing' | 'finished';

export const ADMIN_ACTOR_ID = 'ADMIN';

export const CHOICE_META: Record<Choice, { label: string; emoji: string; beats: string }> = {
  rock: { label: 'Pedra', emoji: '🪨', beats: 'Ganha de Tesoura' },
  paper: { label: 'Papel', emoji: '📄', beats: 'Ganha de Pedra' },
  scissors: { label: 'Tesoura', emoji: '✂️', beats: 'Ganha de Papel e Bomba' },
  bomb: { label: 'Bomba', emoji: '💣', beats: 'Ganha de Pedra e Papel' },
};

export interface PublicPlayerCard {
  id: string;
  name: string;
  status: PlayerStatus;
}

export interface DuelResult {
  id: string;
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  choiceA: Choice | null;
  choiceB: Choice | null;
  winnerId: string | null;
  winnerName: string | null;
  reason: 'normal' | 'wo' | 'tie';
  finishedAt: number;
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
