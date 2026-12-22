# OrbitSQL — Equipe de Especialistas & Fluxo de Trabalho

A partir daqui, toda modificação no projeto **OrbitSQL** passa pelos especialistas correspondentes às áreas tocadas antes de ser concluída.

## 1. Roster Oficial (11 Especialistas)

### Programação
- **`gameplay-programmer` (Gameplay Programmer):** dá vida às mecânicas interativas, controles, transições de estado e game feel (`src/App.tsx`, `src/store/progressStore.ts`, `src/components/TacticalRadio.tsx`, `src/components/SqlEditor.tsx`).
- **`engine-graphics-programmer` (Engine / Graphics Programmer):** garante desempenho, engines em Web Worker, validação, renderização Canvas 2D HiDPI a 60 FPS e estabilidade técnica (`src/engines/`).

### Game Design
- **`game-systems-designer` (Game / Systems Designer):** define regras, ondas de progressão, economia de Energia/Estrelas e balanceamento sem abrir mão do aprendizado real.
- **`level-designer` (Level Designer & Educador SQL):** projeta fases (`src/levels/`), curva cognitiva, objetivos naturais em PT-BR (sem spoiler), dicas em 3 degraus e Dual-Seed (`seedSql` + `hiddenSeedSql`).

### Arte Visual
- **`artist-2d` (2D / 3D Artist):** produz e dirige personagens, cenários e máquinas em 16-bit HD pixel art coerentes com a paleta do OrbitSQL.
- **`technical-artist` (Technical Artist):** integra, faz chroma-key (`magick`), verifica transparência, anima partículas/arquétipos e otimiza arte em `public/assets/` e `src/game/world/StationWorldCanvas.tsx`.

### Interface e Experiência
- **`ui-ux-designer` (UI/UX Designer):** cria menus, HUD, ergonomia do console, legibilidade, zero truncamento/duplicação e acessibilidade (`src/components/`, `src/index.css`).

### Áudio
- **`sound-designer` (Sound Designer):** cria e implementa efeitos sonoros e foley contextual via Web Audio API (`src/game/audio/soundEngine.ts`).
- **`composer` (Composer):** compõe e equilibra a trilha sonora adaptativa calma vs. crise (`src/game/audio/soundEngine.ts`).

### Produção e Qualidade
- **`producer` (Producer):** organiza cronograma, escopo (M4: PostgreSQL, MongoDB, BI) e roteamento entre especialistas.
- **`qa-analyst` (QA Tester / Analyst):** caça bugs, testa casos de borda e executa o gate de qualidade obrigatório.

---

## 2. Matriz de Roteamento por Tipo de Mudança

| Tipo de mudança | Especialistas obrigatórios |
|---|---|
| **Nova fase / ajuste de currículo** | `level-designer` + `game-systems-designer` + `technical-artist` (se mudar visual) + `qa-analyst` |
| **Nova mecânica / fluxo de execução** | `gameplay-programmer` + `game-systems-designer` + `ui-ux-designer` + `qa-analyst` |
| **Nova engine / ala (PostgreSQL, MongoDB, BI)** | `producer` + `engine-graphics-programmer` + `level-designer` + `ui-ux-designer` + `qa-analyst` |
| **Sprites, cenários ou expressões** | `artist-2d` + `technical-artist` + `qa-analyst` |
| **HUD, menus, editor ou acessibilidade** | `ui-ux-designer` + `gameplay-programmer` + `qa-analyst` |
| **Efeitos sonoros ou foley** | `sound-designer` + `gameplay-programmer` (se houver novo gatilho) + `qa-analyst` |
| **Trilha sonora adaptativa** | `composer` + `sound-designer` + `qa-analyst` |
| **Planejamento de marco / escopo** | `producer` + `game-systems-designer` |

---

## 3. Gate Obrigatório de Qualidade (`qa-analyst`)
Toda entrega deve passar por:
1. Checagem de zero travessões (`—`) em `src/` e `index.html`.
2. `mise exec -- pnpm exec tsc --noEmit` (zero erros).
3. `mise exec -- pnpm test` (quando houver mudança de lógica, validador ou fases).
4. **Sem `pnpm build` rotineiro** (manter fluxo leve em modo dev com HMR; só rodar build de produção quando solicitado explicitamente).
