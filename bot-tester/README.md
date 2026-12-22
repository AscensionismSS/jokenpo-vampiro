# Bot de Teste Desacoplado (Jokenpô)

Este bot simula um jogador real usando exclusivamente a API HTTP + Socket.IO pública da sala, sem nenhum acoplamento com o código do servidor ou frontend.

## Instalação

```bash
cd bot-tester
npm install
```

## Uso

```bash
node bot.mjs <roomId> <senha> [nomeDoBot] [serverUrl]
```

Exemplo (abre 2 bots na mesma sala para testar Pareamento / Duelos simultâneos):

```bash
node bot.mjs 442db5f0a62e 123456 BotAlucard
node bot.mjs 442db5f0a62e 123456 BotBelmont
```
