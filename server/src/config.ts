import crypto from 'node:crypto';
import { hashPassword } from './security.js';

export interface AppConfig {
  port: number;
  clientOrigin: string;
  isProduction: boolean;
  adminUser: string;
  adminPasswordHash: string;
  cookieSecret: string;
  roomIdleTtlMs: number;
  acceptTimeoutMs: number;
  chooseTimeoutMs: number;
  maxPlayersPerRoom: number;
}

export function loadConfig(): AppConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieSecret =
    process.env.COOKIE_SECRET ||
    (isProduction
      ? (() => {
          throw new Error('COOKIE_SECRET must be set in production');
        })()
      : 'dev-only-change-this-secret-in-production-32chars');

  const adminUser = process.env.ADMIN_USER || 'admin';
  let adminPasswordHash = process.env.ADMIN_PASSWORD_HASH || '';

  if (!adminPasswordHash) {
    if (isProduction) {
      throw new Error('ADMIN_PASSWORD_HASH must be set in production');
    }
    // Dev-only fallback: admin / admin
    adminPasswordHash = hashPassword('admin');
    console.warn(
      '[WARN] ADMIN_PASSWORD_HASH not set. Using dev fallback credentials (admin / admin).'
    );
  }

  return {
    port: Number(process.env.PORT || 3001),
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    isProduction,
    adminUser,
    adminPasswordHash,
    cookieSecret,
    roomIdleTtlMs: 4 * 60 * 60 * 1000, // 4 horas sem atividade
    acceptTimeoutMs: 15_000, // 15s para aceitar duelo
    chooseTimeoutMs: 10_000, // 10s para escolher jogada
    maxPlayersPerRoom: 10,
  };
}

export function generateRandomId(bytes = 8): string {
  return crypto.randomBytes(bytes).toString('hex');
}
