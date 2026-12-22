# OrbitSQL — Game Design & Arquitetura Técnica

## 1. Visão Geral

**OrbitSQL** é um jogo de navegador 2.5D isométrico de engenharia e simulação espacial onde o jogador aprende SQL do zero absoluto até especializações em uma tríade prática de paradigmas: **PostgreSQL** (SQL avançado), **MongoDB** (NoSQL orientado a documentos) e **Business Intelligence / Power BI**.

Diferente dos jogos tradicionais de SQL focados apenas em texto e investigação, o **OrbitSQL** transforma cada consulta em um **sistema vivo, visual e tátil**: o jogador opera os dutos de dados de uma estação espacial em órbita e vê suas queries ganharem vida na tela enquanto expande a estação.

### Pilares de Design
1. **Satisfação Visual e Tátil ("Juice"):** Toda query executada anima cápsulas de dados percorrendo dutos, sendo filtradas por portões, acopladas em câmaras e energizando módulos da estação, acompanhadas de feedback sonoro procedural.
2. **SQL Real no Navegador (Zero Backend):** Execução instantânea 100% client-side usando WebAssembly (**PGlite** para PostgreSQL real), sem login obrigatório, sem custo de servidor e sem latência.
3. **Progressão em Árvore (Do Fácil à Especialização):** Começa acessível com assistência progressiva e evolui até recursos reais de bancos específicos e dashboards interativos estilo Power BI.
4. **Padrão de Mercado:** Narrativa, missões e interface em **Português (PT-BR)**, com nomes de tabelas e colunas em **Inglês** (preparado para i18n futuro).
5. **Cenário Único e Coerente (Missão + SQL):** Toda fase deve ter um ambiente visual próprio coerente com a crise física daquele setor da estação (arquitetura, iluminação, medidores e sinais de dano) **e** comportamento de máquinas, cápsulas e esteira coerente com as cláusulas SQL escritas pelo jogador. Nenhum setor deve parecer apenas a repetição do mesmo tubo e caixa.
6. **Desafio na Medida Certa (Sem Entregar o SQL):** Os objetivos sempre descrevem o problema operacional em português natural, sem citar os nomes crus das tabelas e colunas em inglês (e sem chips que entreguem a resposta). O jogador investiga as abas `Entrada` e `Schema` para descobrir quais tabelas e colunas usar, mantendo a validação clara e sem adivinhação injusta.

---

## 2. Experiência de Jogo & Loop Principal

O jogo combina **duas escalas visuais** complementares:

### 2.1 Visão Macro — Mapa da Estação OrbitSQL (2.5D Isométrico)
- A estação começa com apenas o **Núcleo Central** energizado e vários conectores apagados no espaço.
- Cada módulo representa um conjunto de fases/habilidades (ex.: *Suporte de Vida*, *Doca de Carga*, *Reator*, *Ala PostgreSQL*, *Ponte de Comando*).
- Ao concluir fases, o jogador acumula **Energia** que acopla novos módulos, acende luzes, ativa naves de suprimento e expande visualmente a estação.

### 2.2 Visão Micro — Arquétipos Visuais por Conceito SQL
Dentro de cada fase, a tela é dividida entre o **Painel Visual Interativo (Canvas 2D HiDPI)** e o **Console de Query (`CodeMirror 6`)**. Em vez de repetir sempre o mesmo tubo e a mesma caixa, cada setor escolhe um dos **5 arquétipos visuais** coerente com o conceito SQL:

| Arquétipo (`sceneArchetype`) | Conceitos SQL | Comportamento visual na sala |
|---|---|---|
| **1. Duto & Pórtico Laser (`conveyor`)** | `SELECT`, `WHERE`, `IN`, `BETWEEN`, `LIKE`, `IS NULL` | Fluxo contínuo de cápsulas com desvio e descarte no portão laser |
| **2. Pista / Berços Numerados (`docking-bays`)** | `ORDER BY`, `LIMIT`, `DISTINCT` | Naves ou cargas em órbita de espera se alinham em vagas numeradas (`#1`, `#2`, `#3`) |
| **3. Convergência em Y (`join-chamber`)** | `INNER JOIN`, `LEFT JOIN` | Dois dutos convergindo numa câmara de acoplamento por chave |
| **4. Reator / Prensa de Fusão (`fusion-reactor`)** | `GROUP BY`, `HAVING`, `COUNT`, `SUM`, `AVG` | Várias cápsulas são compactadas em um único núcleo agregado por grupo |
| **5. Grade de Racks (`mutation-rack`)** | `INSERT`, `UPDATE`, `DELETE` | Slots físicos sendo inseridos, recalibrados ou ejetados (rodar sem `WHERE` dispara sirene e auto-rollback) |

Controles e feedback de depuração na sala:
- **Controle de Animação:** botão simples para **ativar ou pausar** a animação da esteira (o resultado SQL já aparece instantaneamente, e pausar permite inspecionar cada cápsula com calma).
- **Modo Enxame (Escala Logarítmica):** em tabelas grandes (ex.: 50.000 linhas em fases de performance), o pipeline representa o volume com fluxo de enxame em escala logarítmica em vez de tentar desenhar uma cápsula por linha.
- **Cápsulas Fantasmas (Feedback de "quase lá"):** quando o resultado diverge do esperado, o duto exibe cápsulas fantasmas tracejadas para indicar registros faltantes ou perdidos (ex.: usar `INNER JOIN` no lugar de `LEFT JOIN` e perder um registro `NULL`).

### 2.3 Editor Híbrido Progressivo
- **Fases Iniciais (Fácil):** O editor SQL já é real e oferece **chips clicáveis apenas de gramática e operadores SQL** (`SELECT`, `FROM`, `WHERE`, `<`, `,`, `;`) abaixo do editor, para ajudar na sintaxe sem entregar a resposta. Os nomes das tabelas e colunas ficam clicáveis nas abas `Entrada` e `Schema`, incentivando a investigação.
- **Fases Intermediárias e Especializações:** Os chips dão lugar a **autocomplete inteligente** (schema-aware), dicas graduais em 3 níveis (conceito → nomes de tabelas/colunas → gabarito) e análise de plano de execução (`EXPLAIN`).

### 2.4 Recompensa, Áudio e Persistência
- **Energia & Estrelas (1 a 3):**
  - 1 estrela: objetivo concluído (resultado correto).
  - 2–3 estrelas (em fases intermediárias/avançadas): bônus por query limpa, sem dicas ou com boa eficiência (ex.: uso de índice / menor custo no `EXPLAIN`).
- **Áudio Procedural Adaptativo (Web Audio API):** Em setores danificados, a trilha muda para uma atmosfera mais tensa com pulso grave e foley ambiental coerente com a falha (faíscas elétricas, chiado de vapor ou pings de radar). Ao validar a consulta, o caos corta na hora com som de comporta travando e retorno à harmonia limpa. Controles independentes de **Música** e **Efeitos**.
- **Save Instantâneo & Portável:** Progresso, estrelas, soluções salvas e estado da estação armazenados em `localStorage` (abre e joga imediatamente, sem necessidade de conta), com opções de **Exportar / Importar Save (`.json`)** para não perder a estação ao trocar de navegador.

### 2.5 Regras de Diversão & Engajamento (Game Feel)
Para evitar que o jogo pareça apenas uma lista de exercícios SQL com tema espacial, toda nova fase deve seguir estas diretrizes:
1. **Reação Física ao Erro:** Erros não devem exibir apenas texto vermelho. Uma consulta errada dispara curto-circuito no gerador (flash de emergência, faíscas, fumaça, tremor breve e fala específica da Eng. Vance reagindo ao problema).
2. **Variedade de Formatos no M3/M4:** Alternar o ritmo entre **Reparo Direto**, **Debug de SQL quebrado** (consertar uma query bugada que já abre no editor), **Investigação Multi-tabela** (descobrir uma pista antes de montar a query final), **Incidente DML** (`UPDATE`/`DELETE` sem `WHERE` dispara sirene e auto-rollback) e **Otimização de Performance** (`EXPLAIN` + `CREATE INDEX`).
3. **Reconstrução Visível da Estação:** Cada setor concluído altera permanentemente o Mapa Orbital (apaga fumaça/faíscas, acende condutos verdes, aumenta a energia do Núcleo e aproxima o desbloqueio das próximas alas).

#### Pacote Completo de Engajamento (Protocolo Eclipse & Telemetria)
4. **Elenco de 3 Vozes & Caixa-Preta (Protocolo Eclipse):** As transmissões de rádio alternam entre três vozes com identidades distintas (`speakerId` / `briefingSpeakerId`): **Eng. Vance** (operação de campo e crises), **KRONOS-AI** (diagnóstico analítico e anomalias de dados) e **Op. Mako** (doca, rotas e atalhos técnicos). Ao concluir ondas inteiras, o jogador desbloqueia registros da **Caixa-Preta** revelando o arco **Protocolo Eclipse**.
5. **Histogramas de Telemetria (Estilo Zachtronics):** Ao validar uma consulta, o painel compara a solução do jogador com a referência em duas curvas determinísticas de 7 barras: **Concisão SQL** (`tokens`, com o alvo de referência no índice 2) e **Pulso de Execução** (`ms`, referência em `5 ms`), incentivando refatoração voluntária sem bloquear a progressão.
6. **Contratos de Engenharia Bônus (+25 Energia opcional):** Missões podem definir um `bonusContract` opcional (`max_tokens`, `require_cte`, `require_table_alias` ou `require_as_alias`). Qualquer contrato rejeita `SELECT *` (exceto `COUNT(*)`) para recompensar SQL limpo e intencional.
7. **Link Tátil Bidirecional & Fluxo Rápido:** Interações na **Tabela de Resultados/Entrada** destacam a cápsula correspondente na **Sala 2.5D** e vice-versa, acompanhadas de atalhos de teclado dedicados (`Alt+Enter` e `Ctrl+Shift+Enter`) para avançar rápido sem tirar as mãos do teclado.

---

## 3. Currículo & Escopo do MVP (Vertical Slice Completo)

A arquitetura nasce modular para suportar todas as trilhas, mas o **MVP** foca em um **Vertical Slice Completo** — jogável do início ao fim, provando todas as camadas da experiência:

### Fase 1 (MVP): Vertical Slice Completo

#### A. Núcleo da Estação — SQL Fundamental (12 a 14 fases)
| Setor da Estação | Fases / Conceitos | Exemplo de Missão |
|---|---|---|
| **Módulo de Sensores** | `SELECT`, projeção de colunas | Listar sensores ativos e suas leituras de oxigênio. |
| **Filtro de Atmosfera** | `WHERE`, `=`, `>`, `<`, `AND`, `OR` | Isolar módulos com pressão crítica ou temperatura alta. |
| **Doca de Suprimentos** | `IN`, `BETWEEN`, `LIKE`, `IS NULL` | Encontrar cargas sem manifesto ou em setores específicos. |
| **Controle de Tráfego** | `ORDER BY`, `LIMIT`, `DISTINCT` | Identificar as 5 naves mais atrasadas para pouso prioritário. |
| **Manutenção da Estação** | `INSERT`, `UPDATE`, `DELETE` | Registrar novo módulo, recalibrar pressão e remover alertas obsoletos. *(Rodar `UPDATE`/`DELETE` sem `WHERE` dispara sirene vermelha mostrando todos os registros sendo sugados, seguido de auto-rollback instantâneo!)* |
| **Ponte de Acoplamento** | `INNER JOIN`, `LEFT JOIN` | Cruzar `crew_members` com `modules` e encontrar módulos sem técnico. |
| **Reator Central** | `COUNT`, `SUM`, `AVG`, `GROUP BY`, `HAVING` | Somar consumo de energia por setor e isolar os que excedem o limite. |
| **Núcleo de Navegação** | `Subqueries` e `CTEs (WITH)` | Comparar o consumo de cada módulo com a média geral da estação. |

#### B. 1ª Ala de Especialização — PostgreSQL Real (4 a 5 fases)
Rodando em **PostgreSQL real via PGlite**:
1. **Telemetria JSONB:** Extrair e filtrar campos aninhados de logs de sensores (`->`, `->>`, `@>`).
2. **Arrays & `UNNEST`:** Analisar tags de manutenção armazenadas em colunas `TEXT[]`.
3. **Window Functions:** Ranquear eficiência de geradores por setor com `RANK() OVER (PARTITION BY ...)`.
4. **Otimização & `EXPLAIN`:** Criar um índice (`CREATE INDEX`) para transformar um `Seq Scan` lento em `Index Scan` e acelerar a esteira de dados em tempo real.

#### C. Preview da Ponte de Comando — BI / Power BI (2 a 3 fases)
Uma prévia jogável da camada de Analytics da estação:
1. **Montagem do Painel:** Conectar o resultado de uma query SQL a um **widget visual interativo** (gráfico de barras/linhas + cartão KPI) na Ponte de Comando.
2. **Filtros Cruzados (Cross-filtering):** Configurar segmentadores (ex.: por setor ou turno) para responder perguntas da Comandante.
3. **Métricas Estilo DAX (Subconjunto Enxuto):** Escrever expressões guiadas com um conjunto delimitado de funções (`SUM`, `AVERAGE`, `COUNTROWS`, `DIVIDE` e `CALCULATE(medida, tabela[coluna] = valor)`), compiladas diretamente para SQL no PGlite por baixo dos panos. Isso ensina o modelo mental real do Power BI (*Medida vs Coluna* e *Contexto de Filtro*) sem exigir um interpretador DAX completo.

### Fase 2 (Pós-MVP): Expansão das Alas (Tríade SQL + NoSQL + BI)
- **Ala PostgreSQL (SQL Avançado):** `JSONB`, arrays com `UNNEST`, Window Functions e otimização com `EXPLAIN` / `CREATE INDEX`.
- **Ala MongoDB (NoSQL):** Engine `Mingo` rodando no navegador (`find`, `$match`, `$group`, `$lookup`, `$unwind`) com animação de documentos JSON nos dutos.
- **Ponte de Comando BI (Power BI):** Modelagem Estrela (Tabela Fato vs Dimensão), relacionamentos 1:N, gráficos interativos e medidas estilo DAX.

---

## 4. Arquitetura Técnica (100% Client-Side)

### 4.1 Stack Tecnológica
- **Core Web:** `Vite` + `React 19` + `TypeScript`
- **Estilização UI:** `Tailwind CSS` (HUD sci-fi limpa, alto contraste e responsiva)
- **Renderização 2D / 2.5D:** `Canvas 2D` nativo (`HiDPI`) + overlays HTML/SVG para o mapa isométrico da estação e a animação de dutos/partículas a 60 FPS (zero KB extras, sem perda de contexto WebGL no React 19 e texto nítido dentro das cápsulas)
- **Editor SQL:** `CodeMirror 6` (`@codemirror/lang-sql` com autocomplete dinâmico baseado no schema da fase)
- **Engine SQL/Postgres:** `@electric-sql/pglite` (PostgreSQL real em WebAssembly) rodando em **`Web Worker`** dedicado
- **Gráficos BI (Ponte de Comando):** `Recharts` ou `Apache ECharts`
- **Estado & Persistência:** `Zustand` com middleware `persist` (`localStorage` + exportar/importar `.json`)
- **Áudio:** Sintetizador leve em `Web Audio API` (zero assets pesados)

> **Por que Web Nativa (sem Godot / sem Blender MCP)?**
> Um jogo de SQL depende criticamente de um editor de código excelente, tabelas interativas, gráficos de BI e execução de engines WebAssembly (`PGlite`). Construir em React + Canvas 2D elimina atrito de build, mantém o carregamento instantâneo e permite polimento visual 2.5D de alta qualidade sem pipeline 3D pesado.

### 4.2 Execução Segura do PGlite (Web Worker + Isolamento)
- **Main thread livre:** o `PGlite` roda em um `Web Worker` com *preload* em background enquanto o jogador navega no mapa da estação.
- **Proteção contra travamentos:** cada execução usa `statement_timeout` (~2s) e limite de linhas no preview para que um produto cartesiano acidental (`JOIN` sem `ON`) nunca congele o navegador nem a animação a 60 FPS.
- **Reset em `< 5ms`:** uma única instância WASM em memória é reutilizada entre fases, com isolamento via `SCHEMA` / `ROLLBACK` em vez de recriar o banco inteiro a cada tentativa.

### 4.3 Arquitetura Modular de Engines

Para que novas alas (MongoDB, BI) sejam plugadas sem reescrever o jogo, todas as engines implementam uma interface comum:

```ts
export type EngineKind = 'postgres' | 'mongodb' | 'bi-dax';

export interface ExecutionStage {
  type: 'from' | 'join' | 'where' | 'group' | 'order' | 'select' | 'index';
  label: string;
  inputRows: number;
  outputRows: number;
  sampleRows: Record<string, unknown>[];
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  executionTimeMs: number;
  planSummary?: {
    usesIndex: boolean;
    estimatedCost?: number;
    rawPlan?: unknown;
  };
  stages: ExecutionStage[]; // alimenta a animação dos dutos na cena 2.5D
  error?: {
    message: string;
    friendlyHintPtBr: string;
    line?: number;
  };
}

export interface QueryEngine {
  kind: EngineKind;
  init(seedSqlOrData: string): Promise<void>;
  execute(query: string): Promise<QueryResult>;
  reset(): Promise<void>;
}
```

### 4.4 Estratégia do `pipelineAnalyzer` (Dados Reais na Animação)
Como o SQL é declarativo e o Postgres retorna apenas o resultado final mais o plano físico (`EXPLAIN`), o `pipelineAnalyzer` combina duas fontes para alimentar `stages`:
1. **`EXPLAIN (ANALYZE, FORMAT JSON)`:** fornece contagens reais de linhas por etapa, tempo de execução e detecção de uso de índice (`Seq Scan` vs `Index Scan`).
2. **Amostragem de Entrada (`LIMIT 12`):** lê uma amostra pequena das tabelas de origem para animar cápsulas reais passando pelo duto, permitindo que o jogador passe o mouse numa cápsula desviada pelo laser `WHERE` e veja o motivo da ejeção.
3. **Modo Enxame:** acima de um limite de volume (ex.: tabelas de performance com 50.000 linhas), a cena comuta para representação em enxame com escala logarítmica.

### 4.5 Motor de Validação de Fases
Cada fase é definida de forma declarativa (JSON/TypeScript) contendo:
- **Seed isolado:** banco isolado via `SCHEMA` / `ROLLBACK` em memória para a fase.
- **Query de referência (gabarito)** ou **conjunto esperado de resultados**.
- **Regras de validação:**
  - **Comparação por posição e valores:** o nome do alias só é exigido quando a missão pedir explicitamente, evitando frustrar quem acertou a lógica (`SELECT COUNT(*)` vs `AS total`).
  - **Tolerância numérica (`epsilon`):** evita falsos erros em cálculos de ponto flutuante (`AVG`, percentuais).
  - **`orderMatters`:** `true` quando a fase cobra `ORDER BY`, `false` caso contrário.
  - **Dual-Seed Validation:** executa a query do jogador no seed visível e em um micro-seed oculto dentro de `BEGIN...ROLLBACK` para impedir hardcoding (ex.: `SELECT 'Setor A', 42`) sem depender de regex frágeis.
  - **`performanceCheck`:** para fases de otimização Postgres, verifica via `EXPLAIN (FORMAT JSON)` se houve uso de índice.

### 4.6 Estrutura de Pastas Proposta

```text
sql-curse/
├── docs/
│   └── DESIGN.md                  # Este documento
├── src/
│   ├── app/                       # Rotas/telas (Mapa da Estação, Fase, Ponte de Comando)
│   ├── engines/
│   │   ├── types.ts               # Interface QueryEngine e QueryResult
│   │   ├── pglite.worker.ts       # Web Worker dedicado com timeout e isolamento por SCHEMA
│   │   ├── pgliteEngine.ts        # Cliente RPC do Worker + parser de EXPLAIN
│   │   ├── pipelineAnalyzer.ts    # Combina EXPLAIN + amostra LIMIT 12 para animar os dutos
│   │   ├── validator.ts           # Dual-Seed Validation, epsilon e detecção de cápsulas fantasmas
│   │   └── biEngine.ts            # Compilador do subconjunto estilo DAX para SQL no PGlite
│   ├── game/
│   │   ├── station/               # Cena 2.5D isométrica (Canvas 2D HiDPI) do mapa da estação
│   │   ├── pipeline/              # Cena animada dos dutos, portões WHERE, câmaras JOIN e modo enxame
│   │   └── audio/                 # Efeitos sonoros procedurais (Web Audio API)
│   ├── levels/
│   │   ├── core/                  # 12-14 fases do Núcleo SQL (inclui INSERT/UPDATE/DELETE)
│   │   ├── postgres/              # 4-5 fases da Ala PostgreSQL
│   │   └── bi/                    # 2-3 fases da Ponte de Comando
│   ├── components/
│   │   ├── SqlEditor.tsx          # CodeMirror 6 + chips clicáveis progressivos
│   │   ├── SchemaViewer.tsx       # Cartões visuais das tabelas/colunas
│   │   ├── ResultTable.tsx        # Tabela interativa com diff de erro amigável
│   │   └── BiDashboard.tsx        # Gráficos interativos + KPIs da Ponte de Comando
│   ├── store/
│   │   └── progressStore.ts       # Estado da estação, energia, estrelas e save (.json export/import)
│   └── i18n/
│       └── pt-BR.ts               # Textos centralizados (pronto para EN futuro)
└── package.json
```

---

## 5. Plano de Implementação do MVP (Milestones)

1. **M1 — Fundação & Engine Real:** Scaffold Vite + React + TS + Tailwind + `PGlite` em `Web Worker` com isolamento por `SCHEMA` e `statement_timeout` + validador (Dual-Seed + `epsilon`) + `SqlEditor` com chips clicáveis.
2. **M2 — Visual & "Juice" (Canvas 2D + Pipeline + Áudio):** Cena animada dos dutos reagindo à execução (`FROM` → `WHERE` → `JOIN` → `GROUP BY` → `SELECT`) com controles `1x` / `3x` / `Passo a Passo`, cápsulas fantasmas, modo enxame, mapa isométrico inicial da estação e sintetizador Web Audio.
3. **M3 — Núcleo da Estação (12–14 fases):** Criação completa das fases de SQL Fundamental (incluindo *Manutenção da Estação* com `INSERT`/`UPDATE`/`DELETE` e sirene de auto-rollback), sistema de Energia/Estrelas, dicas progressivas e save local com exportar/importar `.json`.
4. **M4 — Ala PostgreSQL + Preview BI:** 4–5 fases de Postgres real (`JSONB`, arrays, Window Functions, `EXPLAIN`/índices) + 2–3 fases interativas na Ponte de Comando com gráficos e subconjunto DAX compilado para SQL.
5. **M5 — Polimento & Deploy:** Ajustes de performance, responsividade, feedback visual/sonoro e publicação estática (Vercel / Cloudflare Pages / GitHub Pages).
