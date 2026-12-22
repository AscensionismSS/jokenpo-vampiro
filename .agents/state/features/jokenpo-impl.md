# Feature: jokenpo-impl

## O que foi concluído e validado
- Especificação completa documentada em `README.md`.
- **Backend (`server/`):**
  - Fastify + Socket.IO em memória (`RoomManager`), regras de Pedra, Papel, Tesoura e Bomba (`resolveJokenpo`), limite de 10 jogadores, tempo de duelo configurável (5s–20s, padrão 10s), aceite de 15s, empate finalizando o duelo normalmente (`reason: 'tie'`, `winnerId: null` — opção e lógica `rematchOnTie` removidas), bloqueio opcional de IP duplicado (`blockDuplicateIp`), rate limit na senha (5 erros = 5 min), kick simples, cancelamento de duelo pelo Admin (`admin:cancel_duel`), desfazer sala (`admin:destroy_room`), proteção `player.connected` e `setErrorHandler` global.
  - **Regra de sala única global:** `RoomManager` permite no máximo 1 sala ativa (`getActiveRoomId()`), bloqueando criação de segunda sala enquanto houver ativa; `GET /api/admin/me` e `POST /api/admin/login` retornam `activeRoomId`.
  - **Bloqueio de múltiplos desafios do Admin:** `startDuel` bloqueia o Admin de iniciar um segundo duelo seu enquanto já estiver em um duelo ativo (`findActiveDuelForActor(room, ADMIN_ACTOR_ID)`), mantendo livre o pareamento paralelo entre outros jogadores `idle`.
  - Validado: `Set-Location server; npm.cmd test` -> **7/7 testes passaram** (`src/engine.test.ts`); `Set-Location server; npm.cmd run build` -> `tsc` OK.
- **Frontend (`client/`):**
  - `HomePage.tsx` e `styles.css`: redirecionamento automático do Admin autenticado para `/sala/:roomId` quando `activeRoomId` existe; tema **Rito de Desafio** sem pills no topo/usuário/tempo; slider customizado com ticks `5s`, `10s`, `15s`, `20s` alinhados ao centro do thumb (`18px` via `margin: 2px 9px 0` + `left: ((sec - 5) / 15) * 100%` + `translateX(-50%)`) e toggle de bloqueio de IP repetido (sem toggle `rematchOnTie`).
  - `ChoiceIcon.tsx`: ícones SVG customizados para `rock`, `paper`, `scissors` e `bomb`.
  - `RoomPage.tsx`:
    - Visão do **Admin** em 3 colunas: Esquerda (`Histórico da Sala` geral fixo), Centro (`Arena de Duelos` com resultado final + botão `Limpar`, sem snacks quebrando layout), Direita (`Jogadores` com botões em grade 2×2 e histórico individual inline com `✕` no topo e botão fixo `Voltar para Jogadores` no rodapé; `Desafiar` desabilitado se `isAdminBusy`).
    - Visão do **Jogador** idêntica em 3 colunas: Esquerda (`Seu Histórico`), Centro (`Arena de Duelos` com aceite/jogadas/resultado + botão `Fechar`), Direita (`Jogadores na Sala (X/10)` somente leitura com nome e status de todos os jogadores, sem botões de Admin e mantendo duelos/histórico privados).
  - Validado: `Set-Location client; npm.cmd run build` -> `tsc -b && vite build` OK.
- **Bot de teste desacoplado (`bot-tester/`):**
  - `bot-tester/bot.mjs` testado com 3 bots simultâneos (`BotAlucard`, `BotBelmont`, `BotNosferatu`).

## Próxima tarefa imediata
- **Deploy no Render (preparado):** `@fastify/static` configurado em `server/src/server.ts` para servir `client/dist` com fallback SPA, `package.json` na raiz (`npm run build` / `npm start`), `render.yaml` e `.gitignore` criados. Falta apenas subir o repositório para o GitHub, gerar `ADMIN_PASSWORD_HASH` via `npm --prefix server run hash-password -- "<senha>"` e criar o Web Service no Render.
