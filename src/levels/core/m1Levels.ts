import type { LevelDefinition } from '../../engines/types';

export const m1Levels: LevelDefinition[] = [
  {
    id: 'core-01',
    order: 1,
    wave: 1,
    wing: 'core',
    compactLabel: 'Biolab O2',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\bFROM\\s+SENSORS\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Projeção enxuta sem SELECT * (até 8 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 8 },
    },
    sector: 'Módulo de Sensores',
    title: 'Leitura de Oxigênio',
    difficulty: 'iniciante',
    sceneArchetype: 'conveyor',
    briefingPtBr:
      'Há 14 minutos uma tempestade solar atingiu a estação OrbitSQL e corrompeu os painéis da ponte. A tripulação ainda está em abrigo pressurizado e o Biolab de Oxigênio está operando no modo de emergência. Precisamos puxar as leituras exatas de cada sensor antes de liberar o ar.',
    objectivePtBr:
      'Liste o código de cada sensor e sua concentração de oxigênio (%).',
    crisisLinePtBr:
      'Aqui é a Eng. Vance. A tempestade solar queimou metade dos monitores do Biolab! Puxe as leituras limpas dos sensores antes que o reserva caia.',
    introDialoguePtBr: [
      'Aqui é a Eng. Vance. A tempestade solar derrubou o núcleo e deixou a estação no escuro. Nosso estoque de ar está instável no Biolab.',
      'Os tanques de O2 ainda têm telemetria intacta nos dados de entrada. Inspecione as colunas do silo e puxe as leituras certas para eu destravar a circulação.',
    ],
    liveClauseHintPtBr:
      'Ótimo, a tubulação já está acoplada ao silo. Agora confirme os campos e dispare o fluxo!',
    victoryLinePtBr:
      'Oxigênio nominal! Os tanques pararam de oscilar e o ar está fluindo nos corredores habitáveis.',
    victoryNextHookPtBr:
      'Mas ainda não acabou: o Convés de Pressurização (S02) acabou de disparar alarme de vazamento.',
    takeawayPtBr:
      'SELECT escolhe as colunas exibidas e FROM indica a tabela de origem dos dados.',
    hintsPtBr: [
      'Use SELECT com os dois campos pedidos (separados por vírgula) e indique a tabela de origem com FROM.',
      'Na aba Entrada ou Schema, a tabela é sensors e as colunas são name e oxygen_pct.',
      'Consulta esperada: SELECT name, oxygen_pct FROM sensors;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'sensors',
        descriptionPtBr: 'Sensores atmosféricos espalhados pela estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador único do sensor' },
          { name: 'name', type: 'TEXT', descriptionPtBr: 'Código do sensor' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor instalado' },
          { name: 'oxygen_pct', type: 'NUMERIC', descriptionPtBr: 'Concentração de O2 (%)' },
          { name: 'is_active', type: 'BOOLEAN', descriptionPtBr: 'Estado operacional' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE sensors (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        sector TEXT NOT NULL,
        oxygen_pct NUMERIC(5,2) NOT NULL,
        is_active BOOLEAN NOT NULL
      );

      INSERT INTO sensors (id, name, sector, oxygen_pct, is_active) VALUES
        (1, 'O2-ALPHA', 'Habitação', 98.40, true),
        (2, 'O2-BETA', 'Laboratório', 96.15, true),
        (3, 'O2-GAMMA', 'Estufa', 99.10, true),
        (4, 'O2-DELTA', 'Doca', 91.80, true),
        (5, 'O2-EPSILON', 'Reator', 94.25, false);
    `,
    hiddenSeedSql: `
      CREATE TABLE sensors (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        sector TEXT NOT NULL,
        oxygen_pct NUMERIC(5,2) NOT NULL,
        is_active BOOLEAN NOT NULL
      );

      INSERT INTO sensors (id, name, sector, oxygen_pct, is_active) VALUES
        (10, 'O2-ZETA', 'Ponte', 97.00, true),
        (11, 'O2-OMEGA', 'Enfermaria', 95.50, true),
        (12, 'O2-THETA', 'Oficina', 89.40, false);
    `,
    referenceQuery: 'SELECT name, oxygen_pct FROM sensors;',
    energyReward: 100,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-02',
    order: 2,
    wave: 1,
    wing: 'core',
    compactLabel: 'Pressão',
    crisisAudioType: 'steam',
    liveClauseRegex: '\\bWHERE\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Filtro direto sem SELECT * (até 12 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 12 },
    },
    sector: 'Filtro de Atmosfera',
    title: 'Alerta de Pressão Baixa',
    difficulty: 'basico',
    sceneArchetype: 'conveyor',
    briefingPtBr:
      'Com o oxigênio estabilizado, o alarme estrutural do Convés C disparou: um micro-detrito da tempestade perfurou válvulas secundárias e o ar está vazando pelo casco. O sistema automático só permite selar as comportas que estiverem realmente abaixo de 95 kPa.',
    objectivePtBr:
      'Isole o nome e a pressão dos compartimentos que estejam abaixo de 95 kPa.',
    crisisLinePtBr:
      'Alerta vermelho no Convés C! Estou ouvindo vapor escapando das juntas hidráulicas. Precisamos isolar os compartimentos furados!',
    introDialoguePtBr: [
      'Escutou isso? São as válvulas do Convés C vazando para o vácuo. Se selarmos a comporta errada, prendemos a equipe de manutenção lá dentro.',
      'Monte um filtro para separar só os módulos comprometidos. Quando o pórtico laser ligar na sala, você vai ver as cápsulas sendo separadas ao vivo.',
    ],
    liveClauseHintPtBr:
      'Pórtico laser WHERE acoplado na esteira! Agora ajuste a condição de pressão e execute para selar as comportas.',
    victoryLinePtBr:
      'Comportas travadas! O vazamento cessou e a pressão interna acabou de subir para 101 kPa.',
    victoryNextHookPtBr:
      'Excelente. Agora temos um problema lá fora: 6 cargueiros estão congestionando o Hangar Orbital (S03).',
    takeawayPtBr:
      'WHERE filtra cada linha individual antes de o resultado sair da tabela.',
    hintsPtBr: [
      'Depois de FROM, adicione WHERE com uma comparação usando < para separar apenas os valores abaixo do limite.',
      'Consulte a tabela modules usando as colunas name e pressure_kpa, filtrando com pressure_kpa < 95.',
      'Consulta esperada: SELECT name, pressure_kpa FROM modules WHERE pressure_kpa < 95;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: '<', insertText: '< ', kind: 'operator' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'modules',
        descriptionPtBr: 'Compartimentos pressurizados da estação orbital.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do módulo' },
          { name: 'name', type: 'TEXT', descriptionPtBr: 'Nome do módulo' },
          { name: 'deck', type: 'TEXT', descriptionPtBr: 'Convés' },
          { name: 'pressure_kpa', type: 'NUMERIC', descriptionPtBr: 'Pressão em kPa' },
          { name: 'temp_c', type: 'NUMERIC', descriptionPtBr: 'Temperatura interna (°C)' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE modules (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        deck TEXT NOT NULL,
        pressure_kpa NUMERIC(5,1) NOT NULL,
        temp_c NUMERIC(4,1) NOT NULL
      );

      INSERT INTO modules (id, name, deck, pressure_kpa, temp_c) VALUES
        (1, 'Cabine Norte', 'A', 101.3, 21.5),
        (2, 'Câmara de Ar B', 'C', 88.4, 17.2),
        (3, 'Estufa Hidropônica', 'B', 100.8, 24.0),
        (4, 'Porão de Carga', 'C', 92.0, 18.6),
        (5, 'Laboratório Óptico', 'A', 95.0, 20.9),
        (6, 'Doca Auxiliar', 'D', 84.5, 16.0);
    `,
    hiddenSeedSql: `
      CREATE TABLE modules (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        deck TEXT NOT NULL,
        pressure_kpa NUMERIC(5,1) NOT NULL,
        temp_c NUMERIC(4,1) NOT NULL
      );

      INSERT INTO modules (id, name, deck, pressure_kpa, temp_c) VALUES
        (1, 'Enfermaria', 'A', 101.0, 22.0),
        (2, 'Tubo de Manutenção', 'D', 90.2, 19.0),
        (3, 'Hangar Leste', 'D', 94.9, 15.8),
        (4, 'Ponte Central', 'A', 99.7, 21.2);
    `,
    referenceQuery: 'SELECT name, pressure_kpa FROM modules WHERE pressure_kpa < 95;',
    energyReward: 150,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-03',
    order: 3,
    wave: 1,
    wing: 'core',
    compactLabel: 'Hangar',
    crisisAudioType: 'radar',
    liveClauseRegex: '\\b(ORDER\\s+BY|LIMIT)\\b',
    speakerId: 'mako',
    briefingSpeakerId: 'mako',
    bonusContract: {
      descriptionPtBr: 'Ordenação prioritária enxuta (até 14 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 14 },
    },
    sector: 'Controle de Tráfego',
    title: 'Prioridade de Atracação',
    difficulty: 'basico',
    sceneArchetype: 'docking-bays',
    briefingPtBr:
      'As comunicações externas voltaram e seis naves cargueiras estão presas em órbita baixa quase sem combustível, aguardando autorização de pouso. O hangar só possui 3 berços energizados e precisamos priorizar imediatamente as naves com maior tempo de espera.',
    objectivePtBr:
      'Mostre o indicativo e o atraso das 3 naves mais atrasadas, da mais crítica para a menos crítica.',
    crisisLinePtBr:
      'Op. Mako na escuta! Seis cargueiros pedindo pouso de emergência ao mesmo tempo e só temos 3 berços ativos no hangar.',
    introDialoguePtBr: [
      'Aqui é o Op. Mako, no canal da Doca. O KRONOS-01 está quase sem propulsão de manobra e mais cinco naves estão em fila logo atrás.',
      'Organize a fila de pouso do maior atraso para o menor e libere exatamente 3 autorizações de atracação.',
    ],
    liveClauseHintPtBr:
      'Classificador orbital acoplado! Confira se a ordem está decrescente e travada em 3 berços antes de transmitir.',
    victoryLinePtBr:
      'Três cargueiros prioritários atracados com segurança! Os suprimentos e o combustível de reserva chegaram ao Núcleo.',
    victoryNextHookPtBr:
      'Agora precisamos liberar a Doca de Suprimentos (S04): há contêineres sem manifesto travando a esteira.',
    takeawayPtBr:
      'ORDER BY ... DESC com LIMIT entrega primeiro as prioridades mais críticas.',
    hintsPtBr: [
      'Ordene os resultados do maior para o menor com ORDER BY ... DESC e restrinja a quantidade com LIMIT.',
      'Na tabela incoming_ships, selecione callsign e delay_minutes, ordenando por delay_minutes DESC com LIMIT 3.',
      'Consulta esperada: SELECT callsign, delay_minutes FROM incoming_ships ORDER BY delay_minutes DESC LIMIT 3;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword' },
      { label: 'DESC', insertText: 'DESC ', kind: 'keyword' },
      { label: 'LIMIT', insertText: 'LIMIT ', kind: 'keyword' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'incoming_ships',
        descriptionPtBr: 'Fila de naves aguardando janela de atracação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador de voo' },
          { name: 'callsign', type: 'TEXT', descriptionPtBr: 'Indicativo da nave' },
          { name: 'cargo_type', type: 'TEXT', descriptionPtBr: 'Tipo de carga' },
          { name: 'delay_minutes', type: 'INTEGER', descriptionPtBr: 'Atraso em minutos' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE incoming_ships (
        id INTEGER PRIMARY KEY,
        callsign TEXT NOT NULL,
        cargo_type TEXT NOT NULL,
        delay_minutes INTEGER NOT NULL
      );

      INSERT INTO incoming_ships (id, callsign, cargo_type, delay_minutes) VALUES
        (1, 'ARES-04', 'Combustível', 42),
        (2, 'NOVA-11', 'Água', 128),
        (3, 'VESTA-02', 'Equipamentos', 15),
        (4, 'ORION-09', 'Mantimentos', 95),
        (5, 'LYRA-07', 'Peças', 64),
        (6, 'KRONOS-01', 'Oxigênio', 180);
    `,
    hiddenSeedSql: `
      CREATE TABLE incoming_ships (
        id INTEGER PRIMARY KEY,
        callsign TEXT NOT NULL,
        cargo_type TEXT NOT NULL,
        delay_minutes INTEGER NOT NULL
      );

      INSERT INTO incoming_ships (id, callsign, cargo_type, delay_minutes) VALUES
        (1, 'SIRIUS-03', 'Água', 30),
        (2, 'VEGA-08', 'Oxigênio', 210),
        (3, 'ALTAIR-05', 'Peças', 140),
        (4, 'DRACO-12', 'Combustível', 88),
        (5, 'CYGNUS-06', 'Mantimentos', 112);
    `,
    referenceQuery:
      'SELECT callsign, delay_minutes FROM incoming_ships ORDER BY delay_minutes DESC LIMIT 3;',
    energyReward: 200,
    validationOptions: {
      orderMatters: true,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-04',
    order: 4,
    wave: 1,
    wing: 'core',
    compactLabel: 'Doca',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\bIS\\s+NULL\\b',
    speakerId: 'mako',
    briefingSpeakerId: 'mako',
    bonusContract: {
      descriptionPtBr: 'Depuração cirúrgica sem cláusulas supérfluas (até 20 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 20 },
    },
    sector: 'Doca de Suprimentos',
    title: 'Cargas Fantasmas',
    difficulty: 'basico',
    sceneArchetype: 'conveyor',
    briefingPtBr:
      'O antigo operador deixou uma consulta rodando no terminal da Doca, mas ela retorna zero registros! Pouco antes do blecaute, notei o contêiner fantasma CRG-999 parado no setor C sem manifesto oficial, bloqueando a esteira junto de outras cargas irregulares dos setores A e C.',
    objectivePtBr:
      'Encontre o código e o setor das cargas dos setores A ou C que estejam sem manifesto registrado.',
    crisisLinePtBr:
      'Aqui é o Mako! O contêiner fantasma CRG-999 surgiu sem manifesto antes do blecaute e a consulta travou tudo. Ache o bug e libere a esteira!',
    introDialoguePtBr: [
      'Estranho demais: minutos antes das luzes caírem, o CRG-999 entrou pelo setor C sem registro de manifesto. A consulta no editor deveria pegar os contêineres vazios de A e C, mas não traz nada.',
      'Dica de campo: em SQL, valores ausentes (NULL) não se comportam como números ou textos comuns. Corrija o filtro e execute.',
    ],
    liveClauseHintPtBr:
      'IS NULL acoplado no pórtico laser! Agora os contêineres sem manifesto finalmente vão passar pelo filtro.',
    victoryLinePtBr:
      'Cargas fantasmas identificadas! Só que o CRG-999 tem selo raspado e sumiu no elevador de carga rumo ao Núcleo. Vou guardar o log fora da rede principal.',
    victoryNextHookPtBr:
      'A Onda 2 foi liberada! Siga para a Malha Térmica (S05) para filtrar sensores por padrão de código e faixa de temperatura.',
    takeawayPtBr:
      'NULL representa ausência de valor; teste sempre com IS NULL, nunca com = NULL.',
    starterQuery:
      "SELECT container_code, sector\nFROM cargo_manifest\nWHERE sector IN ('A', 'C') AND manifest_id = NULL;",
    hintsPtBr: [
      'Em SQL, nenhuma coluna é igual a NULL com o operador =. Use um operador específico para valores nulos.',
      'Troque manifest_id = NULL por manifest_id IS NULL mantendo o filtro sector IN (\'A\', \'C\').',
      "Consulta esperada: SELECT container_code, sector FROM cargo_manifest WHERE sector IN ('A', 'C') AND manifest_id IS NULL;",
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: 'IN', insertText: 'IN ', kind: 'keyword' },
      { label: 'IS NULL', insertText: 'IS NULL', kind: 'keyword' },
      { label: 'AND', insertText: 'AND ', kind: 'keyword' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'cargo_manifest',
        descriptionPtBr: 'Registro de contêineres armazenados na doca de suprimentos.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador interno' },
          { name: 'container_code', type: 'TEXT', descriptionPtBr: 'Código do contêiner' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor da doca' },
          { name: 'weight_kg', type: 'INTEGER', descriptionPtBr: 'Peso em kg' },
          { name: 'manifest_id', type: 'TEXT', descriptionPtBr: 'Número do manifesto (NULL se ausente)' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE cargo_manifest (
        id INTEGER PRIMARY KEY,
        container_code TEXT NOT NULL,
        sector TEXT NOT NULL,
        weight_kg INTEGER NOT NULL,
        manifest_id TEXT
      );

      INSERT INTO cargo_manifest (id, container_code, sector, weight_kg, manifest_id) VALUES
        (1, 'CRG-101', 'A', 420, 'MF-901'),
        (2, 'CRG-204', 'A', 310, NULL),
        (3, 'CRG-309', 'B', 190, NULL),
        (4, 'CRG-412', 'C', 580, 'MF-912'),
        (5, 'CRG-999', 'C', 265, NULL),
        (6, 'CRG-621', 'B', 340, 'MF-920');
    `,
    hiddenSeedSql: `
      CREATE TABLE cargo_manifest (
        id INTEGER PRIMARY KEY,
        container_code TEXT NOT NULL,
        sector TEXT NOT NULL,
        weight_kg INTEGER NOT NULL,
        manifest_id TEXT
      );

      INSERT INTO cargo_manifest (id, container_code, sector, weight_kg, manifest_id) VALUES
        (1, 'CRG-701', 'A', 150, NULL),
        (2, 'CRG-702', 'D', 200, NULL),
        (3, 'CRG-703', 'C', 410, NULL),
        (4, 'CRG-704', 'A', 300, 'MF-999');
    `,
    referenceQuery:
      "SELECT container_code, sector FROM cargo_manifest WHERE sector IN ('A', 'C') AND manifest_id IS NULL;",
    energyReward: 150,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-like-between',
    order: 5,
    wave: 2,
    wing: 'core',
    compactLabel: 'Térmico',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\b(LIKE|BETWEEN)\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Varredura térmica concisa (até 22 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 22 },
    },
    sector: 'Malha Térmica',
    title: 'Varredura Térmica',
    difficulty: 'basico',
    sceneArchetype: 'conveyor',
    briefingPtBr:
      'A tempestade solar deixou alguns sensores térmicos oscilando entre o frio do casco e o calor do reator. Antes de equilibrar a climatização, precisamos isolar somente os sensores da linha térmica principal que estejam operando dentro da faixa segura de 20 a 30 graus.',
    objectivePtBr:
      'Encontre o código, a zona e a temperatura dos sensores cujo código começa com TH- e cuja temperatura esteja entre 20 e 30 graus.',
    crisisLinePtBr:
      'A malha térmica disparou leitura mista! Separe apenas os sensores que começam com TH- dentro da faixa de 20 a 30 graus.',
    introDialoguePtBr: [
      'Temos dezenas de nós térmicos misturados com sensores de pressão e sondas auxiliares na mesma tabela.',
      'Combine um padrão de texto para o prefixo TH- com um filtro de intervalo que inclua os dois extremos: 20 e 30 graus.',
    ],
    liveClauseHintPtBr:
      'Filtro LIKE / BETWEEN detectado no pórtico! Confira se o curinga % está só no fim do prefixo e se a faixa vai de 20 a 30.',
    victoryLinePtBr:
      'Varredura concluída! Os sensores TH- dentro da janela nominal foram isolados com exatidão.',
    victoryNextHookPtBr:
      'Agora siga para a Torre de Rotas (S06): há destinos duplicados congestionando os canais de partida.',
    takeawayPtBr:
      'LIKE com % casa padrões de texto e BETWEEN inclui os dois limites da faixa.',
    hintsPtBr: [
      'Combine LIKE com o curinga % para checar o início do código e BETWEEN ... AND ... para testar o intervalo inclusivo.',
      "Na tabela thermal_nodes, selecione sensor_code, zone e temp_c filtrando por sensor_code LIKE 'TH-%' e temp_c BETWEEN 20 AND 30.",
      "Consulta esperada: SELECT sensor_code, zone, temp_c FROM thermal_nodes WHERE sensor_code LIKE 'TH-%' AND temp_c BETWEEN 20 AND 30;",
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: 'LIKE', insertText: 'LIKE ', kind: 'keyword' },
      { label: 'BETWEEN', insertText: 'BETWEEN ', kind: 'keyword' },
      { label: 'AND', insertText: 'AND ', kind: 'keyword' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'thermal_nodes',
        descriptionPtBr: 'Sensores de temperatura distribuídos pela malha térmica da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do nó' },
          { name: 'sensor_code', type: 'TEXT', descriptionPtBr: 'Código do sensor' },
          { name: 'zone', type: 'TEXT', descriptionPtBr: 'Zona instalada' },
          { name: 'temp_c', type: 'NUMERIC', descriptionPtBr: 'Temperatura medida (°C)' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE thermal_nodes (
        id INTEGER PRIMARY KEY,
        sensor_code TEXT NOT NULL,
        zone TEXT NOT NULL,
        temp_c NUMERIC(4,1) NOT NULL
      );

      INSERT INTO thermal_nodes (id, sensor_code, zone, temp_c) VALUES
        (1, 'TH-101', 'Convés A', 20.0),
        (2, 'TH-104', 'Estufa', 24.8),
        (3, 'TH-109', 'Biolab', 30.0),
        (4, 'TH-112', 'Popa', 19.9),
        (5, 'TH-118', 'Reator', 30.1),
        (6, 'PR-205', 'Convés B', 25.0);
    `,
    hiddenSeedSql: `
      CREATE TABLE thermal_nodes (
        id INTEGER PRIMARY KEY,
        sensor_code TEXT NOT NULL,
        zone TEXT NOT NULL,
        temp_c NUMERIC(4,1) NOT NULL
      );

      INSERT INTO thermal_nodes (id, sensor_code, zone, temp_c) VALUES
        (1, 'TH-301', 'Doca', 20.0),
        (2, 'TH-302', 'Oficina', 30.0),
        (3, 'TH-303', 'Casco', 18.5),
        (4, 'TH-304', 'Ponte', 31.4),
        (5, 'XTH-305', 'Enfermaria', 22.0),
        (6, 'CL-306', 'Hangar', 26.5);
    `,
    referenceQuery:
      "SELECT sensor_code, zone, temp_c FROM thermal_nodes WHERE sensor_code LIKE 'TH-%' AND temp_c BETWEEN 20 AND 30;",
    energyReward: 150,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-05',
    order: 6,
    wave: 2,
    wing: 'core',
    compactLabel: 'Rotas',
    crisisAudioType: 'radar',
    liveClauseRegex: '\\bDISTINCT\\b',
    speakerId: 'mako',
    briefingSpeakerId: 'mako',
    bonusContract: {
      descriptionPtBr: 'Rota única enxuta (até 11 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 11 },
    },
    sector: 'Torre de Rotas',
    title: 'Destinos Únicos',
    difficulty: 'basico',
    sceneArchetype: 'docking-bays',
    briefingPtBr:
      'Alguém duplicou envios fora da janela normal e priorizou Posto Ceres sem autorização da Doca, entupindo os 3 canais de transmissão da Torre de Rotas. Precisamos enviar apenas a lista limpa de destinos únicos, em ordem alfabética.',
    objectivePtBr:
      'Liste os destinos únicos das rotas de emergência, sem repetições, em ordem alfabética.',
    crisisLinePtBr:
      'Canais congestionados com envios duplicados para Posto Ceres! Limpe as repetições e ordene de A a Z nos 3 berços.',
    introDialoguePtBr: [
      'Aqui é o Mako. Não foi erro de digitação: alguém disparou ordens repetidas priorizando Posto Ceres fora da janela normal de comboio.',
      'Elimine as repetições e entregue os destinos em ordem alfabética para desafogar os 3 canais da Torre de Rotas.',
    ],
    liveClauseHintPtBr:
      'Filtro de unicidade DISTINCT detectado! Confira a ordenação alfabética e transmita para os berços.',
    victoryLinePtBr:
      'Rotas consolidadas! Apenas os 3 destinos únicos saíram no rádio, mas fique de olho: nenhum humano assinou aquele desvio para Posto Ceres.',
    victoryNextHookPtBr:
      'Agora precisamos registrar uma nova baliza na Central de Balizas (S07) para guiar as naves de apoio.',
    takeawayPtBr:
      'DISTINCT elimina linhas duplicadas da saída antes da ordenação final.',
    hintsPtBr: [
      'Use DISTINCT logo após SELECT para eliminar linhas repetidas e ORDER BY ... ASC para ordenar alfabeticamente.',
      'Consulte a coluna destination da tabela supply_routes usando SELECT DISTINCT e ORDER BY destination ASC.',
      'Consulta esperada: SELECT DISTINCT destination FROM supply_routes ORDER BY destination ASC;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'DISTINCT', insertText: 'DISTINCT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword' },
      { label: 'ASC', insertText: 'ASC', kind: 'keyword' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'supply_routes',
        descriptionPtBr: 'Manifestos de rotas cadastradas para comboios de emergência.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador da rota' },
          { name: 'route_code', type: 'TEXT', descriptionPtBr: 'Código do comboio' },
          { name: 'destination', type: 'TEXT', descriptionPtBr: 'Destino da viagem' },
          { name: 'priority', type: 'INTEGER', descriptionPtBr: 'Prioridade de envio' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE supply_routes (
        id INTEGER PRIMARY KEY,
        route_code TEXT NOT NULL,
        destination TEXT NOT NULL,
        priority INTEGER NOT NULL
      );

      INSERT INTO supply_routes (id, route_code, destination, priority) VALUES
        (1, 'RT-01', 'Posto Ceres', 2),
        (2, 'RT-02', 'Estação Vega', 1),
        (3, 'RT-03', 'Lua Titan', 3),
        (4, 'RT-04', 'Posto Ceres', 1),
        (5, 'RT-05', 'Estação Vega', 2),
        (6, 'RT-06', 'Lua Titan', 2);
    `,
    hiddenSeedSql: `
      CREATE TABLE supply_routes (
        id INTEGER PRIMARY KEY,
        route_code TEXT NOT NULL,
        destination TEXT NOT NULL,
        priority INTEGER NOT NULL
      );

      INSERT INTO supply_routes (id, route_code, destination, priority) VALUES
        (1, 'RT-10', 'Marte Alfa', 1),
        (2, 'RT-11', 'Ceres Beta', 2),
        (3, 'RT-12', 'Marte Alfa', 3),
        (4, 'RT-13', 'Europa Base', 1);
    `,
    referenceQuery:
      'SELECT DISTINCT destination FROM supply_routes ORDER BY destination ASC;',
    energyReward: 150,
    validationOptions: {
      orderMatters: true,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-insert',
    order: 7,
    wave: 2,
    wing: 'core',
    compactLabel: 'Balizas',
    crisisAudioType: 'radar',
    liveClauseRegex: '\\bINSERT\\s+INTO\\b',
    speakerId: 'mako',
    briefingSpeakerId: 'mako',
    bonusContract: {
      descriptionPtBr: 'Inserção direta em comando único (até 22 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 22 },
    },
    sector: 'Central de Balizas',
    title: 'Baliza de Socorro',
    difficulty: 'basico',
    sceneArchetype: 'mutation-rack',
    briefingPtBr:
      'Um rebocador de emergência está se aproximando da Doca e precisa de uma baliza ativa registrada no painel para confirmar a janela de acoplamento. Esta é a sua primeira gravação direta no banco da estação.',
    objectivePtBr:
      'Registre uma nova baliza de socorro com código SOS-09, setor Doca e estado ativo (true).',
    crisisLinePtBr:
      'Mako chamando! Grave a nova baliza da Doca no rack antes que o rebocador perca a janela de acoplamento.',
    introDialoguePtBr: [
      'Até agora você consultou dados já gravados. Desta vez, preciso que grave um registro novo direto na tabela de balizas da Doca.',
      'Informe as três colunas de dados (o identificador é gerado automaticamente) e passe os valores na mesma ordem.',
    ],
    liveClauseHintPtBr:
      'Comando INSERT INTO armado no rack! Confira a ordem das colunas, as aspas nos textos e o booleano true.',
    victoryLinePtBr:
      'Baliza SOS-09 gravada e transmitindo na Doca! O rebocador acabou de travar sinal nela.',
    victoryNextHookPtBr:
      'Siga agora para a Manutenção Hidráulica (S08): precisamos recalibrar as válvulas críticas com UPDATE.',
    takeawayPtBr:
      'INSERT INTO define as colunas de destino e VALUES entrega os valores na mesma ordem.',
    hintsPtBr: [
      'Use INSERT INTO tabela (coluna1, coluna2, coluna3) VALUES (valor1, valor2, valor3); com textos entre aspas simples.',
      "Na tabela emergency_beacons, informe (code, sector, active) e passe ('SOS-09', 'Doca', true).",
      "Consulta esperada: INSERT INTO emergency_beacons (code, sector, active) VALUES ('SOS-09', 'Doca', true);",
    ],
    chips: [
      { label: 'INSERT INTO', insertText: 'INSERT INTO ', kind: 'keyword' },
      { label: 'VALUES', insertText: 'VALUES ', kind: 'keyword' },
      { label: '(', insertText: '(', kind: 'operator' },
      { label: ')', insertText: ') ', kind: 'operator' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: 'true', insertText: 'true', kind: 'operator' },
      { label: 'false', insertText: 'false', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'emergency_beacons',
        descriptionPtBr: 'Balizas de socorro registradas para orientação de aproximação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador gerado automaticamente' },
          { name: 'code', type: 'TEXT', descriptionPtBr: 'Código da baliza' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor onde está instalada' },
          { name: 'active', type: 'BOOLEAN', descriptionPtBr: 'Indica se está transmitindo' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE emergency_beacons (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        code TEXT NOT NULL,
        sector TEXT NOT NULL,
        active BOOLEAN NOT NULL
      );

      INSERT INTO emergency_beacons (code, sector, active) VALUES
        ('SOS-01', 'Ponte', true),
        ('SOS-02', 'Biolab', false),
        ('SOS-05', 'Reator', true);
    `,
    hiddenSeedSql: `
      CREATE TABLE emergency_beacons (
        id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        code TEXT NOT NULL,
        sector TEXT NOT NULL,
        active BOOLEAN NOT NULL
      );

      INSERT INTO emergency_beacons (code, sector, active) VALUES
        ('SOS-03', 'Estufa', true),
        ('SOS-07', 'Casco', false);
    `,
    referenceQuery:
      "INSERT INTO emergency_beacons (code, sector, active) VALUES ('SOS-09', 'Doca', true);",
    dmlVerifyQuery: 'SELECT code, sector, active FROM emergency_beacons ORDER BY code;',
    energyReward: 175,
    validationOptions: {
      orderMatters: true,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-update',
    order: 8,
    wave: 2,
    wing: 'core',
    compactLabel: 'Válvulas',
    crisisAudioType: 'steam',
    liveClauseRegex: '\\bSET\\b[\\s\\S]*\\bWHERE\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Recalibração cirúrgica (até 14 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 14 },
    },
    sector: 'Manutenção Hidráulica',
    title: 'Recalibração de Válvulas',
    difficulty: 'basico',
    sceneArchetype: 'mutation-rack',
    briefingPtBr:
      'As válvulas marcadas como críticas nos corredores secundários caíram abaixo da pressão segura. Precisamos recalibrar a pressão delas para 100.0 kPa sem mexer nas válvulas normais. Cuidado: UPDATE sem WHERE altera todas!',
    objectivePtBr:
      'Ajuste a pressão para 100.0 kPa apenas nas válvulas que estão com status crítico, sem alterar as demais.',
    crisisLinePtBr:
      'Válvulas críticas fora de pressão! Use UPDATE com WHERE para recalibrar somente as afetadas.',
    introDialoguePtBr: [
      'Antes de limpar alertas antigos, precisamos corrigir diretamente os valores de pressão das válvulas críticas no banco.',
      'Use UPDATE ... SET ... WHERE. Esquecer o WHERE dispara a sirene de segurança e aciona auto-rollback na estação.',
    ],
    liveClauseHintPtBr:
      'Cláusula WHERE e SET detectadas! Confira se o valor é 100.0 e o filtro aponta só para status crítico.',
    victoryLinePtBr:
      'Válvulas recalibradas com precisão cirúrgica! Pressão estabilizada em 100.0 kPa nos corredores afetados.',
    victoryNextHookPtBr:
      'Excelente. Agora siga para o Expurgo de Alertas (S09) para remover apenas os registros já resolvidos.',
    takeawayPtBr:
      'UPDATE exige WHERE para alterar só as linhas desejadas sem sobrescrever toda a tabela.',
    hintsPtBr: [
      'Use UPDATE tabela SET coluna = valor WHERE condição para alterar apenas as linhas filtradas.',
      "Na tabela valve_pressure, defina pressure_kpa = 100.0 onde status = 'CRITICO'.",
      "Consulta esperada: UPDATE valve_pressure SET pressure_kpa = 100.0 WHERE status = 'CRITICO';",
    ],
    chips: [
      { label: 'UPDATE', insertText: 'UPDATE ', kind: 'keyword' },
      { label: 'SET', insertText: 'SET ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: '=', insertText: '= ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'valve_pressure',
        descriptionPtBr: 'Estado de calibração das válvulas hidráulicas da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador da válvula' },
          { name: 'valve_code', type: 'TEXT', descriptionPtBr: 'Código da válvula' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor instalado' },
          { name: 'status', type: 'TEXT', descriptionPtBr: 'CRITICO ou NORMAL' },
          { name: 'pressure_kpa', type: 'NUMERIC', descriptionPtBr: 'Pressão atual em kPa' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE valve_pressure (
        id INTEGER PRIMARY KEY,
        valve_code TEXT NOT NULL,
        sector TEXT NOT NULL,
        status TEXT NOT NULL,
        pressure_kpa NUMERIC(5,1) NOT NULL
      );

      INSERT INTO valve_pressure (id, valve_code, sector, status, pressure_kpa) VALUES
        (1, 'VLV-01', 'Convés A', 'NORMAL', 101.2),
        (2, 'VLV-02', 'Convés C', 'CRITICO', 86.5),
        (3, 'VLV-03', 'Convés B', 'NORMAL', 99.8),
        (4, 'VLV-04', 'Convés C', 'CRITICO', 82.0),
        (5, 'VLV-05', 'Convés D', 'CRITICO', 88.4),
        (6, 'VLV-06', 'Convés A', 'NORMAL', 100.5);
    `,
    hiddenSeedSql: `
      CREATE TABLE valve_pressure (
        id INTEGER PRIMARY KEY,
        valve_code TEXT NOT NULL,
        sector TEXT NOT NULL,
        status TEXT NOT NULL,
        pressure_kpa NUMERIC(5,1) NOT NULL
      );

      INSERT INTO valve_pressure (id, valve_code, sector, status, pressure_kpa) VALUES
        (1, 'VLV-10', 'Popa', 'CRITICO', 79.5),
        (2, 'VLV-11', 'Ponte', 'NORMAL', 101.0),
        (3, 'VLV-12', 'Hangar', 'CRITICO', 85.0),
        (4, 'VLV-13', 'Biolab', 'NORMAL', 100.2),
        (5, 'VLV-14', 'Estufa', 'NORMAL', 91.5);
    `,
    referenceQuery:
      "UPDATE valve_pressure SET pressure_kpa = 100.0 WHERE status = 'CRITICO';",
    dmlVerifyQuery:
      'SELECT id, valve_code, status, pressure_kpa FROM valve_pressure ORDER BY id;',
    energyReward: 175,
    validationOptions: {
      orderMatters: true,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-06',
    order: 9,
    wave: 2,
    wing: 'core',
    compactLabel: 'Casco',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\bWHERE\\b',
    speakerId: 'kronos',
    briefingSpeakerId: 'kronos',
    bonusContract: {
      descriptionPtBr: 'Expurgo mínimo e seguro (até 10 tokens).',
      energyBonus: 25,
      rule: { kind: 'max_tokens', maxTokens: 10 },
    },
    sector: 'Manutenção do Casco',
    title: 'Expurgo de Alertas',
    difficulty: 'intermediario',
    sceneArchetype: 'mutation-rack',
    briefingPtBr:
      'Diretiva KRONOS-AI: o rack de manutenção apresenta excesso de registros já encerrados. Remova imediatamente os alertas resolvidos para restaurar a eficiência nominal dos diagnósticos. O registro HULL-05 foi classificado como ruído residual pela análise corporativa e será tratado em rotina separada.',
    objectivePtBr:
      'Remova da central apenas os alertas já resolvidos, mantendo todos os alertas ainda ativos.',
    crisisLinePtBr:
      'KRONOS-AI assumindo o canal. Otimize o rack removendo registros concluídos. Um DELETE sem WHERE apagará inclusive eventos protegidos.',
    introDialoguePtBr: [
      'Saudações, operador. O acúmulo de alertas resolvidos reduz em 14% a telemetria estrutural. Remova-os de forma estrita.',
      'Aplique WHERE corretamente. Eventos classificados como HULL-05 constam como falso positivo interno; mantenha foco apenas no estado booleano solicitado.',
    ],
    liveClauseHintPtBr:
      'Trava de segurança WHERE confirmada pela KRONOS-AI. Prossiga com o expurgo seletivo.',
    victoryLinePtBr:
      'Limpeza aceita. Os alertas concluídos foram descartados. Nota automática: o alerta HULL-05 permaneceu ativo e continua sob revisão restrita.',
    victoryNextHookPtBr:
      'Ótimo controle. Agora a Onda 3 está pronta: cruze a escala da tripulação na Ponte de Acoplamento (S10).',
    takeawayPtBr:
      'DELETE sem WHERE apaga a tabela inteira; filtre sempre antes de remover registros.',
    hintsPtBr: [
      'Use DELETE FROM seguido da tabela e SEMPRE adicione WHERE para não apagar a tabela inteira.',
      'A tabela é hull_alerts e a condição para alertas concluídos é WHERE resolved = true.',
      'Consulta esperada: DELETE FROM hull_alerts WHERE resolved = true;',
    ],
    chips: [
      { label: 'DELETE FROM', insertText: 'DELETE FROM ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: '=', insertText: '= ', kind: 'operator' },
      { label: 'true', insertText: 'true', kind: 'operator' },
      { label: 'false', insertText: 'false', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'hull_alerts',
        descriptionPtBr: 'Rack de alertas estruturais registrados no casco da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do alerta' },
          { name: 'code', type: 'TEXT', descriptionPtBr: 'Código do evento' },
          { name: 'severity', type: 'TEXT', descriptionPtBr: 'Gravidade (ALTA, MEDIA, BAIXA)' },
          { name: 'resolved', type: 'BOOLEAN', descriptionPtBr: 'true se já foi resolvido' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE hull_alerts (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL,
        severity TEXT NOT NULL,
        resolved BOOLEAN NOT NULL
      );

      INSERT INTO hull_alerts (id, code, severity, resolved) VALUES
        (1, 'HULL-01', 'ALTA', false),
        (2, 'HULL-02', 'BAIXA', true),
        (3, 'HULL-03', 'MEDIA', false),
        (4, 'HULL-04', 'BAIXA', true),
        (5, 'HULL-05', 'ALTA', false),
        (6, 'HULL-06', 'MEDIA', true);
    `,
    hiddenSeedSql: `
      CREATE TABLE hull_alerts (
        id INTEGER PRIMARY KEY,
        code TEXT NOT NULL,
        severity TEXT NOT NULL,
        resolved BOOLEAN NOT NULL
      );

      INSERT INTO hull_alerts (id, code, severity, resolved) VALUES
        (1, 'HULL-10', 'MEDIA', true),
        (2, 'HULL-11', 'ALTA', false),
        (3, 'HULL-12', 'BAIXA', true),
        (4, 'HULL-13', 'ALTA', false);
    `,
    referenceQuery: 'DELETE FROM hull_alerts WHERE resolved = true;',
    dmlVerifyQuery: 'SELECT id, code, severity, resolved FROM hull_alerts ORDER BY id;',
    energyReward: 200,
    validationOptions: {
      orderMatters: true,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-07',
    order: 10,
    wave: 3,
    wing: 'core',
    compactLabel: 'Acopl.',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\bJOIN\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Qualificar colunas com apelidos curtos de tabela (ex.: c.coluna).',
      energyBonus: 25,
      rule: { kind: 'require_table_alias' },
    },
    sector: 'Ponte de Acoplamento',
    title: 'Escala de Técnicos',
    difficulty: 'intermediario',
    sceneArchetype: 'join-chamber',
    briefingPtBr:
      'Com os alertas limpos, precisamos enviar equipes de reparo. Porém, os nomes dos técnicos estão em uma tabela e os nomes dos módulos estão em outra. Acople as duas fontes de dados para saber quem está em cada módulo.',
    objectivePtBr:
      'Cruze as tabelas para listar o nome, a especialidade e o nome do módulo onde cada técnico está alocado.',
    crisisLinePtBr:
      'Duas fontes isoladas sem ponte de dados! Use a câmara de acoplamento para ligar técnicos aos seus módulos.',
    introDialoguePtBr: [
      'A lista da tripulação guarda apenas o código numérico do módulo. O nome real do compartimento está em outra tabela.',
      'Use INNER JOIN ligando as chaves correspondentes para formar o par técnico + módulo na câmara central.',
    ],
    liveClauseHintPtBr:
      'Câmara JOIN energizada! Agora confirme a condição ON ligando o identificador do módulo e execute.',
    victoryLinePtBr:
      'Escala cruzada com sucesso! Todos os técnicos receberam suas ordens de serviço nos módulos certos.',
    victoryNextHookPtBr:
      'Ótimo! Agora siga para a Ala de Suporte (S11): precisamos achar os módulos que ficaram sem nenhum técnico.',
    takeawayPtBr:
      'INNER JOIN une duas tabelas pela chave em comum e mantém apenas pares completos.',
    hintsPtBr: [
      'Use INNER JOIN com ON ligando as chaves correspondentes. Quando duas tabelas têm coluna id, qualifique com o apelido ou nome da tabela.',
      'Cruze crew_members (module_id) com station_modules (id), selecionando name, role e module_name.',
      'Consulta esperada: SELECT c.name, c.role, m.module_name FROM crew_members c INNER JOIN station_modules m ON c.module_id = m.id;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'INNER JOIN', insertText: 'INNER JOIN ', kind: 'keyword' },
      { label: 'ON', insertText: 'ON ', kind: 'keyword' },
      { label: '=', insertText: '= ', kind: 'operator' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'crew_members',
        descriptionPtBr: 'Tripulantes disponíveis para manutenção orbital.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do tripulante' },
          { name: 'name', type: 'TEXT', descriptionPtBr: 'Nome do técnico' },
          { name: 'role', type: 'TEXT', descriptionPtBr: 'Especialidade' },
          { name: 'module_id', type: 'INTEGER', descriptionPtBr: 'Chave do módulo alocado' },
        ],
      },
      {
        name: 'station_modules',
        descriptionPtBr: 'Módulos físicos da estação espacial.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do módulo' },
          { name: 'module_name', type: 'TEXT', descriptionPtBr: 'Nome do módulo' },
          { name: 'deck', type: 'TEXT', descriptionPtBr: 'Convés' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE station_modules (
        id INTEGER PRIMARY KEY,
        module_name TEXT NOT NULL,
        deck TEXT NOT NULL
      );

      CREATE TABLE crew_members (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        module_id INTEGER REFERENCES station_modules(id)
      );

      INSERT INTO station_modules (id, module_name, deck) VALUES
        (1, 'Reator Norte', 'A'),
        (2, 'Biolab O2', 'B'),
        (3, 'Doca Principal', 'C'),
        (4, 'Estufa B', 'B');

      INSERT INTO crew_members (id, name, role, module_id) VALUES
        (1, 'Helena', 'Eng. Chefe', 1),
        (2, 'Mateus', 'Suporte Vida', 2),
        (3, 'Camila', 'Mecânica', 3),
        (4, 'Rafael', 'Sistemas', 1);
    `,
    hiddenSeedSql: `
      CREATE TABLE station_modules (
        id INTEGER PRIMARY KEY,
        module_name TEXT NOT NULL,
        deck TEXT NOT NULL
      );

      CREATE TABLE crew_members (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        module_id INTEGER REFERENCES station_modules(id)
      );

      INSERT INTO station_modules (id, module_name, deck) VALUES
        (10, 'Ponte Leste', 'A'),
        (20, 'Hangar Sul', 'D');

      INSERT INTO crew_members (id, name, role, module_id) VALUES
        (1, 'Beatriz', 'Piloto', 20),
        (2, 'Lucas', 'Eletrônica', 10),
        (3, 'Sofia', 'Reserva', NULL);
    `,
    referenceQuery:
      'SELECT c.name, c.role, m.module_name FROM crew_members c INNER JOIN station_modules m ON c.module_id = m.id;',
    energyReward: 200,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-08',
    order: 11,
    wave: 3,
    wing: 'core',
    compactLabel: 'Suporte',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\bLEFT\\s+JOIN\\b',
    speakerId: 'kronos',
    briefingSpeakerId: 'kronos',
    bonusContract: {
      descriptionPtBr: 'Manter apelidos de tabela qualificados no LEFT JOIN.',
      energyBonus: 25,
      rule: { kind: 'require_table_alias' },
    },
    sector: 'Ala de Suporte',
    title: 'Módulos Sem Técnico',
    difficulty: 'intermediario',
    sceneArchetype: 'join-chamber',
    briefingPtBr:
      'Relatório automatizado KRONOS-AI: a consulta herdada de cobertura lista apenas módulos com equipe alocada, omitindo lacunas de plantão. Execute auditoria objetiva para identificar os compartimentos sem responsável técnico.',
    objectivePtBr:
      'Descubra o nome dos módulos que estão sem nenhum técnico alocado no momento.',
    crisisLinePtBr:
      'Protocolo de auditoria da KRONOS-AI ativo. A junção atual oculta setores descobertos. Corrija o acoplamento sem questionar o cronograma.',
    introDialoguePtBr: [
      'INNER JOIN elimina registros sem par na tripulação. Em termos estatísticos, isso compromete a leitura de conformidade.',
      'Preservação total da tabela à esquerda e filtro de ausência resolvem a discrepância. Aguardando execução.',
    ],
    liveClauseHintPtBr:
      'LEFT JOIN detectado pela KRONOS-AI. Isole os registros sem correspondência técnica.',
    victoryLinePtBr:
      'Auditoria concluída: Estufa B e Câmara Criogênica estão sem plantão. Observação de arquivo: o último turno da Câmara Criogênica foi encerrado quatro minutos antes do alerta solar.',
    victoryNextHookPtBr:
      'A Onda 4 (Reator) foi liberada! Comece pelo Censo de Equipamentos (S12) para preparar a análise energética.',
    takeawayPtBr:
      'LEFT JOIN combinado com IS NULL revela registros da esquerda que não têm par na direita.',
    starterQuery:
      'SELECT m.module_name\nFROM station_modules m\nINNER JOIN crew_members c ON m.id = c.module_id;',
    hintsPtBr: [
      'INNER JOIN remove linhas sem correspondência. Use um tipo de JOIN que mantenha todos os registros da tabela à esquerda.',
      'Troque INNER JOIN por LEFT JOIN mantendo station_modules à esquerda e WHERE c.id IS NULL.',
      'Consulta esperada: SELECT m.module_name FROM station_modules m LEFT JOIN crew_members c ON m.id = c.module_id WHERE c.id IS NULL;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'LEFT JOIN', insertText: 'LEFT JOIN ', kind: 'keyword' },
      { label: 'ON', insertText: 'ON ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: 'IS NULL', insertText: 'IS NULL', kind: 'keyword' },
      { label: '=', insertText: '= ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'station_modules',
        descriptionPtBr: 'Módulos físicos que precisam de cobertura de manutenção.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do módulo' },
          { name: 'module_name', type: 'TEXT', descriptionPtBr: 'Nome do módulo' },
          { name: 'deck', type: 'TEXT', descriptionPtBr: 'Convés' },
        ],
      },
      {
        name: 'crew_members',
        descriptionPtBr: 'Tripulantes atualmente alocados.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador do tripulante' },
          { name: 'name', type: 'TEXT', descriptionPtBr: 'Nome do técnico' },
          { name: 'module_id', type: 'INTEGER', descriptionPtBr: 'Módulo alocado' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE station_modules (
        id INTEGER PRIMARY KEY,
        module_name TEXT NOT NULL,
        deck TEXT NOT NULL
      );

      CREATE TABLE crew_members (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        module_id INTEGER REFERENCES station_modules(id)
      );

      INSERT INTO station_modules (id, module_name, deck) VALUES
        (1, 'Reator Norte', 'A'),
        (2, 'Biolab O2', 'B'),
        (3, 'Doca Principal', 'C'),
        (4, 'Estufa B', 'B'),
        (5, 'Câmara Criogênica', 'D');

      INSERT INTO crew_members (id, name, module_id) VALUES
        (1, 'Helena', 1),
        (2, 'Mateus', 2),
        (3, 'Camila', 3);
    `,
    hiddenSeedSql: `
      CREATE TABLE station_modules (
        id INTEGER PRIMARY KEY,
        module_name TEXT NOT NULL,
        deck TEXT NOT NULL
      );

      CREATE TABLE crew_members (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        module_id INTEGER REFERENCES station_modules(id)
      );

      INSERT INTO station_modules (id, module_name, deck) VALUES
        (10, 'Ponte Leste', 'A'),
        (20, 'Hangar Sul', 'D'),
        (30, 'Observatório', 'A');

      INSERT INTO crew_members (id, name, module_id) VALUES
        (1, 'Lucas', 10),
        (2, 'Beatriz', 20);
    `,
    referenceQuery:
      'SELECT m.module_name FROM station_modules m LEFT JOIN crew_members c ON m.id = c.module_id WHERE c.id IS NULL;',
    energyReward: 200,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-groupby',
    order: 12,
    wave: 4,
    wing: 'core',
    compactLabel: 'Censo',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\b(GROUP\\s+BY|COUNT\\s*\\()',
    speakerId: 'kronos',
    briefingSpeakerId: 'kronos',
    bonusContract: {
      descriptionPtBr: 'Nomear a coluna de contagem usando AS.',
      energyBonus: 25,
      rule: { kind: 'require_as_alias' },
    },
    sector: 'Inventário do Reator',
    title: 'Censo de Equipamentos',
    difficulty: 'intermediario',
    sceneArchetype: 'fusion-reactor',
    briefingPtBr:
      'Instrução KRONOS-AI: consolide o inventário de equipamentos por setor antes de reestabelecer a carga total do Reator Central. Relatórios detalhados por unidade individual não são necessários nesta etapa.',
    objectivePtBr:
      'Conte quantos equipamentos existem em cada setor, mostrando o nome do setor e a quantidade total.',
    crisisLinePtBr:
      'KRONOS-AI requisitando censo agregado por setor. Entregue apenas os totais antes da religação do Reator.',
    introDialoguePtBr: [
      'A listagem bruta expõe cada equipamento instalado. Para a matriz de conformidade, consolide apenas a contagem agrupada por setor.',
      'Combine COUNT(*) com GROUP BY. Não é recomendado inspecionar anomalias individuais neste canal.',
    ],
    liveClauseHintPtBr:
      'Agregação GROUP BY / COUNT detectada pela KRONOS-AI. Finalize a consolidação.',
    victoryLinePtBr:
      'Totais registrados no inventário corporativo. Balanço nominal confirmado no Reator Central.',
    victoryNextHookPtBr:
      'Siga para a Sobrecarga por Setor (S13) para somar a potência em kW e filtrar quem passou do limite.',
    takeawayPtBr:
      'GROUP BY reúne linhas de mesmo valor para que funções como COUNT() resumam cada grupo.',
    hintsPtBr: [
      'Use COUNT(*) junto com GROUP BY para contar quantas linhas pertencem a cada grupo.',
      'Na tabela station_equipment, selecione sector e COUNT(*), agrupando com GROUP BY sector.',
      'Consulta esperada: SELECT sector, COUNT(*) AS total FROM station_equipment GROUP BY sector;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'COUNT(*)', insertText: 'COUNT(*) ', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'GROUP BY', insertText: 'GROUP BY ', kind: 'keyword' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'station_equipment',
        descriptionPtBr: 'Equipamentos instalados nos diferentes setores da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador da máquina' },
          { name: 'equip_name', type: 'TEXT', descriptionPtBr: 'Nome do equipamento' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor instalado' },
          { name: 'status', type: 'TEXT', descriptionPtBr: 'Estado operacional' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE station_equipment (
        id INTEGER PRIMARY KEY,
        equip_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        status TEXT NOT NULL
      );

      INSERT INTO station_equipment (id, equip_name, sector, status) VALUES
        (1, 'Bomba O2-A', 'Biolab', 'ATIVO'),
        (2, 'Filtro CO2', 'Biolab', 'ATIVO'),
        (3, 'Escudo Norte', 'Casco', 'ATIVO'),
        (4, 'Solda Externa', 'Casco', 'MANUTENCAO'),
        (5, 'Sensor Casco', 'Casco', 'ATIVO'),
        (6, 'Guindaste 1', 'Hangar', 'ATIVO');
    `,
    hiddenSeedSql: `
      CREATE TABLE station_equipment (
        id INTEGER PRIMARY KEY,
        equip_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        status TEXT NOT NULL
      );

      INSERT INTO station_equipment (id, equip_name, sector, status) VALUES
        (1, 'Antena 1', 'Ponte', 'ATIVO'),
        (2, 'Radar Aux', 'Ponte', 'ATIVO'),
        (3, 'Propulsor X', 'Ponte', 'ATIVO'),
        (4, 'Injetor Y', 'Popa', 'ATIVO');
    `,
    referenceQuery:
      'SELECT sector, COUNT(*) AS total FROM station_equipment GROUP BY sector;',
    energyReward: 200,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-09',
    order: 13,
    wave: 4,
    wing: 'core',
    compactLabel: 'Reator',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\b(GROUP\\s+BY|HAVING)\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Nomear as métricas agregadas usando AS.',
      energyBonus: 25,
      rule: { kind: 'require_as_alias' },
    },
    sector: 'Reator Central',
    title: 'Sobrecarga por Setor',
    difficulty: 'intermediario',
    sceneArchetype: 'fusion-reactor',
    briefingPtBr:
      'Os disjuntores do Reator Central estão disparando por excesso de consumo acumulado. Cada setor possui várias unidades ligadas ao mesmo tempo; precisamos somar a carga de cada setor e isolar os que ultrapassam 500 kW.',
    objectivePtBr:
      'Mostre cada setor, a quantidade de unidades ligadas e o consumo total (kW) apenas para os setores que ultrapassam 500 kW.',
    crisisLinePtBr:
      'Reator sobrecarregado! Funda o consumo de cada setor e isole quem passou de 500 kW antes do blecaute.',
    introDialoguePtBr: [
      'Sozinhas as unidades parecem normais, mas somadas por setor algumas estão drenando o reator inteiro.',
      'Agrupe os registros por setor, some a potência e use o filtro de grupos para revelar apenas os setores acima de 500 kW.',
    ],
    liveClauseHintPtBr:
      'Prensa de fusão GROUP BY / HAVING acoplada! Confirme o limite de 500 kW e dispare a leitura.',
    victoryLinePtBr:
      'Sobrecargas isoladas! Redirecionamos os barramentos auxiliares e o Reator Central voltou a operar em segurança.',
    victoryNextHookPtBr:
      'Falta o último setor do núcleo: o Núcleo de Navegação (S14) precisa detectar quais unidades individuais fogem da média.',
    takeawayPtBr:
      'WHERE filtra linhas antes de agrupar; HAVING filtra os grupos depois da agregação.',
    hintsPtBr: [
      'Use GROUP BY com COUNT(*) e SUM() para resumir cada setor, e HAVING (não WHERE) para filtrar o total já somado.',
      'Na tabela power_loads, selecione sector, COUNT(*) e SUM(power_kw), agrupando por sector com HAVING SUM(power_kw) > 500.',
      'Consulta esperada: SELECT sector, COUNT(*) AS units, SUM(power_kw) AS total_kw FROM power_loads GROUP BY sector HAVING SUM(power_kw) > 500;',
    ],
    chips: [
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'COUNT(*)', insertText: 'COUNT(*) ', kind: 'keyword' },
      { label: 'SUM()', insertText: 'SUM()', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'GROUP BY', insertText: 'GROUP BY ', kind: 'keyword' },
      { label: 'HAVING', insertText: 'HAVING ', kind: 'keyword' },
      { label: '>', insertText: '> ', kind: 'operator' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'power_loads',
        descriptionPtBr: 'Consumo elétrico instantâneo das unidades da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador da unidade' },
          { name: 'unit_name', type: 'TEXT', descriptionPtBr: 'Nome da unidade' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor elétrico' },
          { name: 'power_kw', type: 'INTEGER', descriptionPtBr: 'Consumo em kW' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE power_loads (
        id INTEGER PRIMARY KEY,
        unit_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        power_kw INTEGER NOT NULL
      );

      INSERT INTO power_loads (id, unit_name, sector, power_kw) VALUES
        (1, 'Bomba O2-A', 'Biolab', 180),
        (2, 'Iluminação B', 'Biolab', 120),
        (3, 'Escudo Norte', 'Casco', 360),
        (4, 'Aquecedor D', 'Casco', 240),
        (5, 'Guindaste 1', 'Hangar', 290),
        (6, 'Trilho Carga', 'Hangar', 280);
    `,
    hiddenSeedSql: `
      CREATE TABLE power_loads (
        id INTEGER PRIMARY KEY,
        unit_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        power_kw INTEGER NOT NULL
      );

      INSERT INTO power_loads (id, unit_name, sector, power_kw) VALUES
        (1, 'Antena 1', 'Ponte', 210),
        (2, 'Console A', 'Ponte', 190),
        (3, 'Propulsor X', 'Popa', 410),
        (4, 'Propulsor Y', 'Popa', 320),
        (5, 'Braço Robótico', 'Doca', 260),
        (6, 'Trava Magnética', 'Doca', 240);
    `,
    referenceQuery:
      'SELECT sector, COUNT(*) AS units, SUM(power_kw) AS total_kw FROM power_loads GROUP BY sector HAVING SUM(power_kw) > 500;',
    energyReward: 250,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
  {
    id: 'core-10',
    order: 14,
    wave: 4,
    wing: 'core',
    compactLabel: 'Núcleo',
    crisisAudioType: 'sparks',
    liveClauseRegex: '\\b(AVG|WITH)\\b',
    speakerId: 'vance',
    briefingSpeakerId: 'vance',
    bonusContract: {
      descriptionPtBr: 'Estruturar o cálculo da média usando CTE (WITH ... AS).',
      energyBonus: 25,
      rule: { kind: 'require_cte' },
    },
    sector: 'Núcleo de Navegação',
    title: 'Anomalia de Consumo',
    difficulty: 'intermediario',
    sceneArchetype: 'fusion-reactor',
    briefingPtBr:
      'Cortei a linha da KRONOS-AI. Mesmo com os setores balanceados, há um dreno oculto muito acima da média escondido dentro do barramento do Hangar. Os logs apontam para algo chamado Servidor Eclipse, mascarado nos registros corporativos. Use uma CTE (WITH) ou subquery para expor todas as unidades acima da média.',
    objectivePtBr:
      'Identifique o nome e o consumo (kW) das unidades que gastam mais energia do que a média geral da estação.',
    crisisLinePtBr:
      'Eng. Vance no canal privado! A KRONOS-AI ocultou o dreno do Servidor Eclipse. Compare cada unidade com a média global e exponha o pico!',
    introDialoguePtBr: [
      'Agora tudo se encaixa: o CRG-999 sem manifesto, o desvio para Posto Ceres, o alerta HULL-05 e a Câmara Criogênica vazia. A KRONOS-AI tentou esconder o Protocolo Eclipse nos registros do Núcleo.',
      'A média muda conforme os barramentos oscilam, então calcule AVG() em um bloco WITH (ou subquery) e revele quem está sugando mais energia do que deveria.',
    ],
    liveClauseHintPtBr:
      'Cálculo dinâmico de média detectado! Agora compare o consumo de cada unidade e desmascare o dreno do Núcleo.',
    victoryLinePtBr:
      'Confirmado! O Servidor Eclipse está drenando 310 kW sob disfarce no Hangar. Isso nunca foi uma tempestade solar: os espelhos de auditoria do Protocolo Eclipse seguem ativos nas Alas PostgreSQL, MongoDB e BI.',
    victoryNextHookPtBr:
      'Núcleo estabilizado! Siga agora para as Alas PostgreSQL, MongoDB e BI para rastrear quem autorizou o Protocolo Eclipse.',
    takeawayPtBr:
      'CTEs (WITH) e subqueries comparam cada linha contra métricas dinâmicas como a média.',
    hintsPtBr: [
      'Calcule a média usando AVG() em uma CTE (WITH avg_power AS (...)) ou em uma subquery dentro do WHERE.',
      'Compare power_loads.power_kw com a média obtida de SELECT AVG(power_kw) FROM power_loads, retornando unit_name e power_kw.',
      'Consulta esperada: SELECT unit_name, power_kw FROM power_loads WHERE power_kw > (SELECT AVG(power_kw) FROM power_loads);',
    ],
    chips: [
      { label: 'WITH', insertText: 'WITH ', kind: 'keyword' },
      { label: 'AS', insertText: 'AS ', kind: 'keyword' },
      { label: 'SELECT', insertText: 'SELECT ', kind: 'keyword' },
      { label: 'AVG()', insertText: 'AVG()', kind: 'keyword' },
      { label: 'FROM', insertText: 'FROM ', kind: 'keyword' },
      { label: 'WHERE', insertText: 'WHERE ', kind: 'keyword' },
      { label: '>', insertText: '> ', kind: 'operator' },
      { label: '(', insertText: '(', kind: 'operator' },
      { label: ')', insertText: ')', kind: 'operator' },
      { label: ',', insertText: ', ', kind: 'operator' },
      { label: ';', insertText: ';', kind: 'operator' },
    ],
    schemas: [
      {
        name: 'power_loads',
        descriptionPtBr: 'Consumo elétrico instantâneo das unidades da estação.',
        columns: [
          { name: 'id', type: 'INTEGER', descriptionPtBr: 'Identificador da unidade' },
          { name: 'unit_name', type: 'TEXT', descriptionPtBr: 'Nome da unidade' },
          { name: 'sector', type: 'TEXT', descriptionPtBr: 'Setor elétrico' },
          { name: 'power_kw', type: 'INTEGER', descriptionPtBr: 'Consumo em kW' },
        ],
      },
    ],
    seedSql: `
      CREATE TABLE power_loads (
        id INTEGER PRIMARY KEY,
        unit_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        power_kw INTEGER NOT NULL
      );

      INSERT INTO power_loads (id, unit_name, sector, power_kw) VALUES
        (1, 'Bomba O2-A', 'Biolab', 180),
        (2, 'Iluminação B', 'Biolab', 120),
        (3, 'Escudo Norte', 'Casco', 420),
        (4, 'Aquecedor D', 'Casco', 240),
        (5, 'Servidor Eclipse', 'Hangar', 310),
        (6, 'Sensor Externo', 'Ponte', 90);
    `,
    hiddenSeedSql: `
      CREATE TABLE power_loads (
        id INTEGER PRIMARY KEY,
        unit_name TEXT NOT NULL,
        sector TEXT NOT NULL,
        power_kw INTEGER NOT NULL
      );

      INSERT INTO power_loads (id, unit_name, sector, power_kw) VALUES
        (1, 'Lampada A', 'Ponte', 100),
        (2, 'Propulsor X', 'Popa', 500),
        (3, 'Radio B', 'Ponte', 150),
        (4, 'Turbinas', 'Popa', 450),
        (5, 'Bomba Aux', 'Biolab', 300);
    `,
    referenceQuery:
      'SELECT unit_name, power_kw FROM power_loads WHERE power_kw > (SELECT AVG(power_kw) FROM power_loads);',
    energyReward: 300,
    validationOptions: {
      orderMatters: false,
      requireExactColumnNames: false,
    },
  },
];

export function getLevelById(id: string): LevelDefinition {
  return m1Levels.find((lvl) => lvl.id === id) ?? m1Levels[0];
}

export interface LevelLockState {
  unlocked: boolean;
  wave: number;
  reasonPtBr?: string;
}

export function getLevelLockState(
  levelId: string,
  levels: LevelDefinition[],
  completedLevels: Record<string, string>,
): LevelLockState {
  const target = levels.find((lvl) => lvl.id === levelId);
  const wave = target?.wave ?? 1;
  if (wave <= 1 || completedLevels[levelId]) {
    return { unlocked: true, wave };
  }

  const prevWave = wave - 1;
  const prevWaveLevels = levels.filter((lvl) => (lvl.wave ?? 1) === prevWave);
  const prevCompleted = prevWaveLevels.filter((lvl) => Boolean(completedLevels[lvl.id])).length;
  const required = Math.min(2, prevWaveLevels.length);

  if (prevCompleted >= required) {
    return { unlocked: true, wave };
  }

  const waveLabel =
    prevWave === 1
      ? 'Onda 1 (S01-S04)'
      : prevWave === 2
        ? 'Onda 2 (S05-S09)'
        : 'Onda 3 (S10-S11)';

  return {
    unlocked: false,
    wave,
    reasonPtBr: `Conclua ${required} setores da ${waveLabel} para energizar a Onda ${wave} (${prevCompleted}/${required}).`,
  };
}
