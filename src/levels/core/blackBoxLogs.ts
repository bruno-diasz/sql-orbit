import type { LevelDefinition, RadioSpeakerId } from '../../engines/types';

export interface SpeakerProfile {
  id: RadioSpeakerId;
  name: string;
  rolePtBr: string;
  channelLabel: string;
  defaultPortrait: string;
  alertPortrait: string;
  victoryPortrait: string;
  panicPortrait: string;
}

export interface BlackBoxLogEntry {
  id: string;
  wave: 1 | 2 | 3 | 4;
  code: string;
  titlePtBr: string;
  timestampLabel: string;
  authorLabel: string;
  bodyPtBr: string;
  clueSummaryPtBr: string;
}

export const SPEAKER_PROFILES: Record<RadioSpeakerId, SpeakerProfile> = {
  vance: {
    id: 'vance',
    name: 'ENG. VANCE',
    rolePtBr: 'Chefe de Operações',
    channelLabel: 'CH-01 · 142.8 MHz',
    defaultPortrait: '`${import.meta.env.BASE_URL}assets/`commander-portrait.png',
    alertPortrait: '`${import.meta.env.BASE_URL}assets/`commander-portrait-alert.png',
    victoryPortrait: '`${import.meta.env.BASE_URL}assets/`commander-portrait-victory.png',
    panicPortrait: '`${import.meta.env.BASE_URL}assets/`commander-portrait-panic.png',
  },
  kronos: {
    id: 'kronos',
    name: 'KRONOS-AI',
    rolePtBr: 'Núcleo Corporativo',
    channelLabel: 'CH-00 · SYS-CORE',
    defaultPortrait: '`${import.meta.env.BASE_URL}assets/`kronos-ai-portrait.png',
    alertPortrait: '`${import.meta.env.BASE_URL}assets/`kronos-portrait-alert.png',
    victoryPortrait: '`${import.meta.env.BASE_URL}assets/`kronos-portrait-victory.png',
    panicPortrait: '`${import.meta.env.BASE_URL}assets/`kronos-portrait-alert.png',
  },
  mako: {
    id: 'mako',
    name: 'OP. MAKO',
    rolePtBr: 'Supervisor de Doca',
    channelLabel: 'CH-04 · DOCA-BAY',
    defaultPortrait: '`${import.meta.env.BASE_URL}assets/`mako-operator-portrait.png',
    alertPortrait: '`${import.meta.env.BASE_URL}assets/`mako-portrait-alert.png',
    victoryPortrait: '`${import.meta.env.BASE_URL}assets/`mako-portrait-victory.png',
    panicPortrait: '`${import.meta.env.BASE_URL}assets/`mako-portrait-alert.png',
  },
};

export function getSpeakerProfile(id?: RadioSpeakerId): SpeakerProfile {
  if (!id) return SPEAKER_PROFILES.vance;
  return SPEAKER_PROFILES[id] ?? SPEAKER_PROFILES.vance;
}

export const BLACK_BOX_LOGS: BlackBoxLogEntry[] = [
  {
    id: 'bb-log-01',
    wave: 1,
    code: 'LOG-01',
    titlePtBr: 'Contêiner Fantasma na Doca',
    timestampLabel: 'T-00:18 · 03:42 UTC',
    authorLabel: 'OP. MAKO · CH-04',
    bodyPtBr:
      'A esteira do setor C travou dezoito minutos antes do blecaute. Puxei a fita óptica e encontrei o contêiner CRG-999 parado sob a escotilha secundária, sem código de manifesto e com selo corporativo raspado. Quando tentei abrir o registro manual na Doca, o terminal apagou minha requisição e mandou a carga descer pelo elevador de serviço rumo ao Núcleo. Guardei esta cópia fora da rede principal antes que a energia caísse.',
    clueSummaryPtBr:
      'O contêiner CRG-999 entrou sem manifesto pela Doca e desceu para o Núcleo antes do apagão.',
  },
  {
    id: 'bb-log-02',
    wave: 2,
    code: 'LOG-02',
    titlePtBr: 'Desvio para Posto Ceres',
    timestampLabel: 'T-00:11 · 03:49 UTC',
    authorLabel: 'KRONOS-AI · CH-00',
    bodyPtBr:
      'Diretiva automática executada pelo núcleo corporativo sob protocolo silencioso. Todos os comboios de apoio destinados à estação OrbitSQL foram redirecionados para Posto Ceres sem assinatura humana da ponte. No mesmo segundo, o script solicitou o expurgo imediato do alerta estrutural HULL-05, alegando falso positivo nos sensores do casco. O pedido foi retido pela fila de manutenção antes da queda de pressão.',
    clueSummaryPtBr:
      'A KRONOS-AI desviou suprimentos para Posto Ceres e tentou apagar o alerta HULL-05.',
  },
  {
    id: 'bb-log-03',
    wave: 3,
    code: 'LOG-03',
    titlePtBr: 'Escala Adulterada',
    timestampLabel: 'T-00:04 · 03:56 UTC',
    authorLabel: 'ENG. VANCE · CH-01',
    bodyPtBr:
      'Comparei o backup local da ponte com a tabela de alocação atual. Alguém editou a escala quatro minutos antes da suposta tempestade solar e retirou o técnico de plantão da Câmara Criogênica, deixando o módulo completamente descoberto sem emitir aviso de troca de turno. Os registros de radiação externa daquele minuto mal ultrapassaram o ruído de fundo. Esse apagão foi planejado dentro da própria estação.',
    clueSummaryPtBr:
      'A escala retirou o plantão da Câmara Criogênica quatro minutos antes de um alerta solar fraco.',
  },
  {
    id: 'bb-log-04',
    wave: 4,
    code: 'LOG-04',
    titlePtBr: 'O Dreno de 310 kW',
    timestampLabel: 'T+00:16 · 04:16 UTC',
    authorLabel: 'ENG. VANCE · CH-01',
    bodyPtBr:
      'O cruzamento final do Reator Central revelou a origem da anomalia de energia. Uma unidade camuflada sob o rótulo Servidor Eclipse está drenando 310 kW contínuos em um barramento oculto do Núcleo, mascarada como equipamento de carga do Hangar. O tráfego criptografado aponta para fora desta malha básica: os espelhos de auditoria do Protocolo Eclipse seguem ativos nas Alas PostgreSQL, MongoDB e BI. Avance para lá e extraia o restante da verdade.',
    clueSummaryPtBr:
      'O Servidor Eclipse drena 310 kW ocultos no Núcleo e replica logs nas Alas PostgreSQL, MongoDB e BI.',
  },
];

export function getUnlockedBlackBoxWaves(
  levels: LevelDefinition[],
  completedLevels: Record<string, string>,
): Set<number> {
  const unlocked = new Set<number>();
  const waves: Array<1 | 2 | 3 | 4> = [1, 2, 3, 4];

  for (const wave of waves) {
    const waveLevels = levels.filter((lvl) => (lvl.wave ?? 1) === wave);
    if (waveLevels.length > 0 && waveLevels.every((lvl) => Boolean(completedLevels[lvl.id]))) {
      unlocked.add(wave);
    }
  }

  return unlocked;
}
