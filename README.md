# Jokenpô — Engine & Sala em Tempo Real (Projeto Independente)

Projeto **100% desacoplado** do `ProjetoVampiro` (sem banco de dados, sem vínculo com o backend principal). Pode ser aberto e implementado em um repositório próprio.

---

## 1. Stack Definida (Leve, Segura e em Memória)

Como o fluxo depende de **aceite com timeout (15s)**, **timer de escolha (10s)** e **resolução imediata** assim que ambos escolhem, a comunicação é feita em **tempo real (WebSocket)**:

- **Backend:** Node.js + TypeScript (**Fastify + Socket.IO**), com estado 100% em memória RAM (`Map`) e expiração automática de salas por inatividade.
- **Frontend:** **React + Vite**.

> **Sem banco de dados:** Salas, jogadores, duelos e histórico vivem apenas em memória RAM (apagados ao desfazer a sala ou após X horas sem atividade).
> **Apenas o Admin tem login:** Credenciais fixas via variáveis de ambiente (`ADMIN_USER` + `ADMIN_PASSWORD_HASH` + `COOKIE_SECRET`). Jogadores não precisam criar conta.

---

## 2. Regras das Jogadas (Pedra, Papel, Tesoura e Bomba)

Além das 3 jogadas clássicas, existe a **Bomba** (jogada especial de Vampiro):

| Jogada | Ganha de | Perde para | Empata com |
| :--- | :--- | :--- | :--- |
| **Pedra** (`rock`) | Tesoura | Papel, **Bomba** | Pedra |
| **Papel** (`paper`) | Pedra | Tesoura, **Bomba** | Papel |
| **Tesoura** (`scissors`) | Papel, **Bomba** | Pedra | Tesoura |
| **Bomba** (`bomb`) | Pedra, Papel | **Tesoura** | Bomba |

Na Engine, a resolução é uma tabela pura (`O(1)`):
```text
beats = {
  rock:     ["scissors"],
  paper:    ["rock"],
  scissors: ["paper", "bomb"],
  bomb:     ["rock", "paper"]
}
```

---

## 3. Autenticação, Sessão (F5) e Controle de Acesso

### Login & Criação da Sala (Somente Admin)
1. O **Admin (Narrador)** faz login com usuário e senha configurados no servidor (`ADMIN_USER` / `ADMIN_PASSWORD_HASH`).
2. O servidor emite um **cookie `HttpOnly` assinado** (`SameSite=Lax`, `Secure` em produção), garantindo que o Admin **não perca o controle ao dar F5** e sem expor tokens no `localStorage`.
3. Apenas o Admin autenticado pode criar salas (ex.: `/sala/2334421d2ij1`), configurando:
   - `roomId` (gerado automaticamente, aleatório)
   - `password` (senha obrigatória para jogadores entrarem, armazenada como hash em memória)
   - `rematchOnTie` (opcional: reteste automático no empate)
   - `blockDuplicateIp` (opcional: exigir no máximo 1 jogador por IP na sala; desligado por padrão para permitir Wi-Fi compartilhado em eventos)
4. O Admin compartilha o **link** (`/sala/2334421d2ij1`) + **senha**.

### Entrada dos Jogadores & Reconexão (F5)
1. O jogador acessa o link, informa **Nome** e **Senha da Sala** (limite máximo de **10 jogadores por sala**).
2. **Nomes duplicados são bloqueados** na mesma sala.
3. Ao entrar, o servidor emite um **cookie `HttpOnly` assinado** vinculado ao `playerId` e `roomId`:
   - **Sobrevive ao F5:** Se o jogador atualizar a página, reconecta automaticamente no mesmo lugar (inclusive no meio de um duelo ativo).
   - **Anti-XSS & Anti-duplicidade:** Protege o token contra leitura via JavaScript e impede que o mesmo navegador abra 2 abas como 2 jogadores diferentes.

---

## 4. Segurança & Privacidade ("Zero Exposição")

- **Privacidade Máxima na Sala:**
  - **Jogador comum** vê **apenas o próprio card** e **apenas os próprios duelos/resultados** (não vê a lista de outros jogadores nem resultados de terceiros).
  - **Somente o Admin** vê a lista completa de cards (`Disponível` | `Em Duelo` | `Offline`) e o histórico completo da sala.
- **Zero Vazamento de Rede/Identidade:** O servidor **nunca** envia IP, User-Agent, tokens ou `playerId` de terceiros nos eventos HTTP/WebSocket.
- **Anti-Cheat no Duelo:** A jogada escolhida (`rock` | `paper` | `scissors` | `bomb`) fica retida no servidor e só é revelada aos envolvidos (e ao Admin) após ambos escolherem ou o timer expirar.
- **Anti-Brute-Force:** Rate limit na tentativa de senha da sala (ex.: 5 erros = bloqueio temporário de 5 minutos por IP).
- **Sanitização:** Validação rigorosa de tamanho e caracteres do nome do jogador para evitar XSS e flood.
- **Controle de IP Flexível:** Permite múltiplos jogadores no mesmo Wi-Fi por padrão (com bloqueio de sessão duplicada no mesmo navegador) e oferece a trava estrita por IP (`blockDuplicateIp`) como opção por sala.

---

## 5. Poderes do Admin & Fluxo do Duelo

### Ações do Admin na Sala
- **Desafiar (Admin vs Jogador):** Admin desafia diretamente um jogador disponível.
- **Parear (Jogador vs Jogador):** Admin seleciona 2 cards (2 cliques no mobile/desktop ou Drag & Drop no desktop) e inicia o duelo — permitindo **múltiplos duelos simultâneos** na sala sem travar o Admin (cada jogador participa de no máximo 1 duelo ativo por vez).
- **Expulsar (Kick simples):** Desconecta o jogador imediatamente e invalida o cookie de sessão dele na sala (ele só pode voltar se souber a senha e houver vaga).
- **Desfazer Sala:** Encerra a sala imediatamente, desconecta todos os participantes e apaga todos os dados da memória.

### Fluxo do Duelo (Aceite 15s + Escolha 10s)
1. **Aceite (15s):** O(s) jogador(es) desafiado(s) recebem o convite e precisam clicar em **Aceitar** em até **15 segundos** (evita W.O. injusto se alguém estiver distraído). Se recusar ou o tempo de aceite expirar, o duelo é cancelado.
2. **Escolha (10s):** Após o aceite, inicia-se o cronômetro de **10 segundos** no servidor. Cada participante escolhe entre `Pedra`, `Papel`, `Tesoura` ou `Bomba`.
3. **Resolução Imediata:** Assim que os dois escolherem (mesmo em 2 segundos), o servidor resolve na hora sem esperar os 10s.
   - **Empate:** Se `rematchOnTie` estiver ativo, abre automaticamente mais 10s de escolha.
   - **Timeout (10s):** Se apenas um escolheu, quem escolheu vence por W.O.; se ninguém escolheu, o duelo é cancelado.
4. **F5 durante o Duelo:** O cronômetro continua rodando no servidor. Se o jogador der F5 dentro do prazo, ele reconecta direto no modal do duelo com o tempo restante.
5. **Resultado:** O resultado é enviado apenas aos participantes do duelo e registrado no histórico completo visível para o Admin.

---

## 6. Modelo Mínimo de Dados (Em Memória)

```text
Room
├── id: string ("2334421d2ij1")
├── passwordHash: string
├── createdByAdmin: string
├── maxPlayers: 10
├── rematchOnTie: boolean
├── blockDuplicateIp: boolean
├── lastActivityAt: timestamp
├── players: Map<playerId, Player>
│   ├── id, name, status ("idle" | "in_duel" | "offline")
│   ├── sessionTokenHash: string
│   ├── ipHash?: string (usado apenas no servidor se blockDuplicateIp = true)
│   └── history: DuelResult[]
├── activeDuels: Map<duelId, Duel>
│   ├── id, playerAId, playerBId
│   ├── acceptedA: boolean, acceptedB: boolean
│   ├── choiceA?, choiceB? ("rock" | "paper" | "scissors" | "bomb")
│   ├── status ("pending_accept" | "choosing" | "finished")
│   └── expiresAt: timestamp (+15s aceite ou +10s escolha)
└── roomHistory: DuelResult[] (visível apenas para o Admin)
```
