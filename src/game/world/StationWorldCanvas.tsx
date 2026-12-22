import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExecutionStage,
  LevelDefinition,
  QueryResult,
  StarEvaluation,
  TablePreview,
  ValidationResult,
} from '../../engines/types';
import { getRowShortLabel, parseLiveDraftStages } from '../../engines/pipelineHelper';
import { getLevelLockState } from '../../levels/core/m1Levels';
import { soundEngine } from '../audio/soundEngine';
import type { StarCount } from '../../store/progressStore';
import type { WorldMode } from '../../components/GameHudBar';
import { StarRating } from '../../components/StarRating';
import { TelemetryHistogram } from '../../components/TelemetryHistogram';

interface StationWorldCanvasProps {
  mode: WorldMode;
  levels: LevelDefinition[];
  activeLevel: LevelDefinition;
  completedLevels: Record<string, string>;
  levelStars: Record<string, StarCount>;
  lastStarEval: StarEvaluation | null;
  totalEnergy: number;
  draftQuery: string;
  lastExecutedQuery: string | null;
  queryResult: QueryResult | null;
  validation: ValidationResult | null;
  tablePreviews?: TablePreview[];
  runNonce: number;
  hasNextLevel: boolean;
  lastSolveFirstTry?: boolean;
  highlightedRowKey?: string | null;
  onHoverRowKey?: (key: string | null) => void;
  bonusAchieved?: boolean;
  onSelectLevel: (levelId: string) => void;
  onEnterOrbital: () => void;
  onNextLevel: () => void;
  onInspectSilo: () => void;
}

interface WorldSprites {
  orbitalBackdrop?: HTMLImageElement;
  engineRoomBg?: HTMLImageElement;
  maintenanceDeckBg?: HTMLImageElement;
  reactorChamberBg?: HTMLImageElement;
  stationHub?: HTMLImageElement;
  stationBay?: HTMLImageElement;
  cargoShuttle?: HTMLImageElement;
  machineSilo?: HTMLImageElement;
  machineGate?: HTMLImageElement;
  machineCore?: HTMLImageElement;
  machineJoin?: HTMLImageElement;
  machineReactor?: HTMLImageElement;
  repairDrone?: HTMLImageElement;
}

const BASE = import.meta.env.BASE_URL;

const ASSET_MANIFEST: Partial<Record<keyof WorldSprites, string>> = {
  orbitalBackdrop: `${BASE}assets/orbital-backdrop.jpg`,
  engineRoomBg: `${BASE}assets/engine-room-bg.jpg`,
  maintenanceDeckBg: `${BASE}assets/maintenance-deck-bg.jpg`,
  reactorChamberBg: `${BASE}assets/reactor-chamber-bg.jpg`,
  stationHub: `${BASE}assets/station-hub.png`,
  stationBay: `${BASE}assets/station-bay.png`,
  cargoShuttle: `${BASE}assets/cargo-shuttle.png`,
  machineSilo: `${BASE}assets/machine-silo.png`,
  machineGate: `${BASE}assets/machine-gate-25d.png`,
  machineCore: `${BASE}assets/machine-core.png`,
  machineJoin: `${BASE}assets/machine-join.png`,
  machineReactor: `${BASE}assets/machine-reactor.png`,
  repairDrone: `${BASE}assets/repair-drone.png`,
};

interface HitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle: string;
  details: string[];
  tone: 'ok' | 'rejected' | 'ghost' | 'neutral';
  action?: 'inspect-silo';
  rowKey?: string;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  tint: 'smoke' | 'steam';
}

interface CapsuleItem {
  id: string;
  label: string;
  row: Record<string, unknown>;
  delay: number;
}

interface OrbitalBay {
  id: string;
  code: string;
  title: string;
  sector: string;
  status: 'completed' | 'active' | 'pending' | 'locked' | 'future';
  stars: number;
  dx: number;
  dy: number;
  level?: LevelDefinition;
  description: string;
  energyReward?: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function hexToRgba(color: string, alpha: number): string {
  const clean = color.trim();
  if (clean.startsWith('#') && (clean.length === 7 || clean.length === 4)) {
    const full =
      clean.length === 4
        ? `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`
        : clean;
    const r = parseInt(full.slice(1, 3), 16);
    const g = parseInt(full.slice(3, 5), 16);
    const b = parseInt(full.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return clean;
}

function getWaveAccentColor(wave?: number): string {
  switch (wave) {
    case 2:
      return '#f5a524';
    case 3:
      return '#a78bfa';
    case 4:
      return '#2dd4a0';
    case 1:
    default:
      return '#58b4e6';
  }
}

function drawChamferRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c: number,
): void {
  const ch = Math.max(0, Math.min(c, w / 3, h / 3));
  ctx.beginPath();
  ctx.moveTo(x + ch, y);
  ctx.lineTo(x + w - ch, y);
  ctx.lineTo(x + w, y + ch);
  ctx.lineTo(x + w, y + h - ch);
  ctx.lineTo(x + w - ch, y + h);
  ctx.lineTo(x + ch, y + h);
  ctx.lineTo(x, y + h - ch);
  ctx.lineTo(x, y + ch);
  ctx.closePath();
}

function drawBolt(ctx: CanvasRenderingContext2D, bx: number, by: number, r = 2.2): void {
  ctx.fillStyle = '#070a0f';
  ctx.beginPath();
  ctx.arc(bx, by, r + 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#49617d';
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#18222e';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(bx - r * 0.65, by - r * 0.35);
  ctx.lineTo(bx + r * 0.65, by + r * 0.35);
  ctx.stroke();
}

function drawMachineFloorPad(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  padW: number,
  padH: number,
  accentColor: string,
  glowAlpha: number,
): void {
  ctx.save();
  const chamfer = Math.max(8, Math.min(padW, padH) * 0.24);
  const px = cx - padW / 2;
  const py = cy - padH / 2;

  // Reflected status light on surrounding floor
  if (glowAlpha > 0.005) {
    const glowR = Math.max(padW, padH) * 0.95;
    const bounce = ctx.createRadialGradient(cx, cy, Math.min(padW, padH) * 0.14, cx, cy, glowR);
    bounce.addColorStop(0, hexToRgba(accentColor, glowAlpha));
    bounce.addColorStop(0.55, hexToRgba(accentColor, glowAlpha * 0.32));
    bounce.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bounce;
    ctx.beginPath();
    ctx.ellipse(cx, cy, glowR, glowR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Elliptical contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.58)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 5, padW * 0.56, padH * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lower extruded base lip
  drawChamferRectPath(ctx, px, py + 4, padW, padH, chamfer);
  ctx.fillStyle = '#070a0f';
  ctx.fill();

  // Main beveled metallic anchoring plate
  drawChamferRectPath(ctx, px, py, padW, padH, chamfer);
  const plateGrad = ctx.createLinearGradient(0, py, 0, py + padH);
  plateGrad.addColorStop(0, '#141d29');
  plateGrad.addColorStop(0.45, '#0d131b');
  plateGrad.addColorStop(1, '#090e14');
  ctx.fillStyle = plateGrad;
  ctx.fill();

  const edgeGrad = ctx.createLinearGradient(0, py, 0, py + padH);
  edgeGrad.addColorStop(0, '#2e4056');
  edgeGrad.addColorStop(0.5, '#1a2533');
  edgeGrad.addColorStop(1, '#070a0f');
  ctx.strokeStyle = edgeGrad;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Subtle recessed inner seam with status tint
  drawChamferRectPath(ctx, px + 5, py + 4, Math.max(8, padW - 10), Math.max(6, padH - 8), Math.max(4, chamfer - 3));
  ctx.strokeStyle = hexToRgba(accentColor, 0.28);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Corner anchor bolts
  const insetX = Math.max(8, chamfer * 0.72);
  const insetY = Math.max(6, chamfer * 0.56);
  drawBolt(ctx, px + insetX, py + insetY, 2.1);
  drawBolt(ctx, px + padW - insetX, py + insetY, 2.1);
  drawBolt(ctx, px + insetX, py + padH - insetY, 2.1);
  drawBolt(ctx, px + padW - insetX, py + padH - insetY, 2.1);

  ctx.restore();
}

function drawConveyorTrack25D(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  railY: number,
  beltH: number,
  scrollPx: number,
  stateTone: 'ok' | 'amber' | 'err' | 'idle',
  isGlassTube: boolean,
  isHazardBelt: boolean,
  nowSec: number,
  reduceMotion: boolean,
): void {
  const span = Math.max(0, x2 - x1);
  if (span <= 2) return;
  const topY = railY - beltH / 2;
  const botY = railY + beltH / 2;
  const toneColor =
    stateTone === 'ok'
      ? '#2dd4a0'
      : stateTone === 'amber'
        ? '#f5a524'
        : stateTone === 'err'
          ? '#f05d5e'
          : '#3e5370';

  ctx.save();

  // Bolted support legs underneath the conveyor roughly every ~76px
  const legCount = Math.max(2, Math.round(span / 76) + 1);
  for (let i = 0; i < legCount; i += 1) {
    const frac = legCount === 1 ? 0.5 : i / (legCount - 1);
    const lx = x1 + 14 + Math.max(0, span - 28) * frac;
    if (lx < x1 + 8 || lx > x2 - 8) continue;
    // Foot shadow
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.beginPath();
    ctx.ellipse(lx, botY + 15.5, 9, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Leg column
    ctx.fillStyle = '#0d141d';
    ctx.fillRect(Math.round(lx - 4), botY + 6, 8, 9);
    ctx.fillStyle = '#253549';
    ctx.fillRect(Math.round(lx - 3), botY + 6, 2, 8);
    // Floor foot flange
    ctx.fillStyle = '#1b2635';
    ctx.fillRect(Math.round(lx - 7), botY + 12.5, 14, 3);
    ctx.fillStyle = '#49617d';
    ctx.fillRect(Math.round(lx - 5.5), botY + 13.5, 1.5, 1.5);
    ctx.fillRect(Math.round(lx + 4), botY + 13.5, 1.5, 1.5);
  }

  // Projected floor shadow below the extruded skirt
  ctx.fillStyle = 'rgba(0,0,0,0.54)';
  ctx.fillRect(x1, botY + 6, span, 7);

  // Lower extruded metallic side skirt (7px)
  const skirtGrad = ctx.createLinearGradient(0, botY, 0, botY + 7);
  skirtGrad.addColorStop(0, '#192433');
  skirtGrad.addColorStop(0.55, '#121a24');
  skirtGrad.addColorStop(1, '#0a0f16');
  ctx.fillStyle = skirtGrad;
  ctx.fillRect(x1, botY, span, 7);
  ctx.fillStyle = '#0a0f16';
  ctx.fillRect(x1, botY + 6, span, 1.2);
  ctx.fillStyle = '#2c3d52';
  for (let rx = x1 + 20; rx < x2 - 12; rx += 38) {
    ctx.fillRect(Math.round(rx), botY + 2, 2, 3);
  }

  // Belt bed (glass pressurized tube for core-01, ribbed industrial rollers otherwise)
  ctx.save();
  ctx.beginPath();
  ctx.rect(x1, topY, span, beltH);
  ctx.clip();

  if (isGlassTube) {
    const tubeGrad = ctx.createLinearGradient(0, topY, 0, botY);
    tubeGrad.addColorStop(0, 'rgba(130, 218, 232, 0.24)');
    tubeGrad.addColorStop(0.28, 'rgba(14, 48, 56, 0.72)');
    tubeGrad.addColorStop(0.76, 'rgba(8, 28, 36, 0.88)');
    tubeGrad.addColorStop(1, 'rgba(4, 14, 20, 0.94)');
    ctx.fillStyle = tubeGrad;
    ctx.fillRect(x1, topY, span, beltH);

    // Subtle internal pneumatic rib rings
    ctx.strokeStyle = 'rgba(110, 198, 216, 0.22)';
    ctx.lineWidth = 1.6;
    for (let sx = x1 - 24 + (scrollPx % 36); sx < x2 + 24; sx += 36) {
      ctx.beginPath();
      ctx.moveTo(sx, topY + 2);
      ctx.quadraticCurveTo(sx + 4, railY, sx, botY - 2);
      ctx.stroke();
    }

    // Translucent top specular reflection
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x1, topY + 3, span, 3.2);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x1, botY - 5, span, 1.5);
  } else {
    const bedGrad = ctx.createLinearGradient(0, topY, 0, botY);
    bedGrad.addColorStop(0, '#0b1017');
    bedGrad.addColorStop(0.5, '#0f1620');
    bedGrad.addColorStop(1, '#090e14');
    ctx.fillStyle = bedGrad;
    ctx.fillRect(x1, topY, span, beltH);

    // Moving segmented roller slats
    const step = 20;
    const offset = ((scrollPx % step) + step) % step;
    for (let sx = x1 - step + offset; sx < x2 + step; sx += step) {
      const slatX = Math.round(sx);
      ctx.fillStyle = '#182230';
      ctx.fillRect(slatX, topY + 2, 10, beltH - 4);
      ctx.fillStyle = '#26364a';
      ctx.fillRect(slatX, topY + 2, 2, beltH - 4);
      ctx.fillStyle = '#090e14';
      ctx.fillRect(slatX + 9, topY + 2, 1.5, beltH - 4);

      if (isHazardBelt) {
        ctx.fillStyle =
          stateTone === 'ok'
            ? 'rgba(45, 212, 160, 0.24)'
            : 'rgba(245, 165, 36, 0.30)';
        ctx.beginPath();
        ctx.moveTo(slatX + 2, topY + 2);
        ctx.lineTo(slatX + 7, topY + 2);
        ctx.lineTo(slatX + 3, botY - 2);
        ctx.lineTo(slatX - 2, botY - 2);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Central luminous guidance filament
  const glowPulse = reduceMotion ? 0.68 : 0.52 + 0.24 * Math.sin(nowSec * 3.4);
  ctx.fillStyle = hexToRgba(toneColor, glowPulse * 0.28);
  ctx.fillRect(x1, railY - 3, span, 6);
  ctx.fillStyle = hexToRgba(toneColor, stateTone === 'idle' ? 0.42 : 0.88);
  ctx.fillRect(x1, railY - 0.9, span, 1.8);

  // Subtle directional chevrons riding the central guide
  const chStep = 34;
  const chOffset = ((scrollPx * 1.15) % chStep + chStep) % chStep;
  ctx.strokeStyle = hexToRgba(toneColor, stateTone === 'idle' ? 0.26 : 0.62);
  ctx.lineWidth = 1.3;
  for (let cxPos = x1 - chStep + chOffset; cxPos < x2 + 8; cxPos += chStep) {
    ctx.beginPath();
    ctx.moveTo(cxPos - 4, railY - 4);
    ctx.lineTo(cxPos + 2, railY);
    ctx.lineTo(cxPos - 4, railY + 4);
    ctx.stroke();
  }

  ctx.restore();

  // Beveled metallic upper and lower rails with specular edge highlight
  ctx.fillStyle = '#2a3b4f';
  ctx.fillRect(x1, topY - 2.5, span, 3.5);
  ctx.fillStyle = '#587291';
  ctx.fillRect(x1, topY - 2.5, span, 1.4);
  ctx.fillStyle = '#090d13';
  ctx.fillRect(x1, topY + 0.8, span, 1);

  ctx.fillStyle = '#1d2a3a';
  ctx.fillRect(x1, botY - 1, span, 3.4);
  ctx.fillStyle = '#3c526b';
  ctx.fillRect(x1, botY - 1, span, 1.1);
  ctx.fillStyle = '#0a0f16';
  ctx.fillRect(x1, botY + 2.2, span, 1);

  ctx.restore();
}

function drawDiscardChute25D(
  ctx: CanvasRenderingContext2D,
  wx: number,
  chuteTopY: number,
  rejectLaneY: number,
  trayX: number,
  trayW: number,
  trayH: number,
  accentColor: string,
): void {
  const rampBotY = Math.max(chuteTopY + 8, rejectLaneY - 6);
  const topHalfW = 14;
  const botHalfW = 24;

  ctx.save();

  // Ramp shadow on floor
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.moveTo(wx - topHalfW - 4, chuteTopY + 4);
  ctx.lineTo(wx + topHalfW + 6, chuteTopY + 4);
  ctx.lineTo(wx + botHalfW + 9, rampBotY + 4);
  ctx.lineTo(wx - botHalfW - 5, rampBotY + 4);
  ctx.closePath();
  ctx.fill();

  // Ramp inner bed
  const rampGrad = ctx.createLinearGradient(0, chuteTopY, 0, rampBotY);
  rampGrad.addColorStop(0, '#1c1216');
  rampGrad.addColorStop(0.55, '#121822');
  rampGrad.addColorStop(1, '#0b0f16');
  ctx.fillStyle = rampGrad;
  ctx.beginPath();
  ctx.moveTo(wx - topHalfW, chuteTopY);
  ctx.lineTo(wx + topHalfW, chuteTopY);
  ctx.lineTo(wx + botHalfW, rampBotY);
  ctx.lineTo(wx - botHalfW, rampBotY);
  ctx.closePath();
  ctx.fill();

  // Recessed chute guide grooves
  ctx.strokeStyle = 'rgba(240, 93, 94, 0.25)';
  ctx.lineWidth = 1.1;
  const grooveCount = 3;
  for (let g = 1; g <= grooveCount; g += 1) {
    const t = g / (grooveCount + 1);
    const gy = chuteTopY + (rampBotY - chuteTopY) * t;
    const hw = topHalfW + (botHalfW - topHalfW) * t - 3;
    ctx.beginPath();
    ctx.moveTo(wx - hw, gy);
    ctx.lineTo(wx + hw, gy);
    ctx.stroke();
  }

  // Left beveled side rail flange
  ctx.fillStyle = '#33465c';
  ctx.beginPath();
  ctx.moveTo(wx - topHalfW - 4, chuteTopY);
  ctx.lineTo(wx - topHalfW, chuteTopY);
  ctx.lineTo(wx - botHalfW, rampBotY);
  ctx.lineTo(wx - botHalfW - 5, rampBotY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#587291';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(wx - topHalfW - 4, chuteTopY);
  ctx.lineTo(wx - botHalfW - 5, rampBotY);
  ctx.stroke();

  // Right beveled side rail flange
  ctx.fillStyle = '#1f2c3b';
  ctx.beginPath();
  ctx.moveTo(wx + topHalfW, chuteTopY);
  ctx.lineTo(wx + topHalfW + 4, chuteTopY);
  ctx.lineTo(wx + botHalfW + 5, rampBotY);
  ctx.lineTo(wx + botHalfW, rampBotY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#3b5169';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(wx + topHalfW + 4, chuteTopY);
  ctx.lineTo(wx + botHalfW + 5, rampBotY);
  ctx.stroke();

  // Recessed floor collector tray under rejectLaneY
  const trayY = rejectLaneY - 5;
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  drawChamferRectPath(ctx, trayX - 2, trayY + 4, trayW + 4, trayH + 2, 7);
  ctx.fill();

  drawChamferRectPath(ctx, trayX, trayY, trayW, trayH, 6);
  ctx.fillStyle = '#090d13';
  ctx.fill();

  const trayBorder = ctx.createLinearGradient(0, trayY, 0, trayY + trayH);
  trayBorder.addColorStop(0, '#0a0f16');
  trayBorder.addColorStop(0.5, '#253549');
  trayBorder.addColorStop(1, '#3d536e');
  ctx.strokeStyle = trayBorder;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Inner top shadow lip inside the recessed basin
  ctx.fillStyle = 'rgba(0,0,0,0.56)';
  ctx.fillRect(trayX + 6, trayY + 1.5, Math.max(0, trayW - 12), 4);

  // Subtle status rim line
  ctx.fillStyle = hexToRgba(accentColor, 0.35);
  ctx.fillRect(trayX + 10, trayY + trayH - 2.5, Math.max(0, trayW - 20), 1.4);

  // Subtle label beneath collector tray
  ctx.font = '700 9px ui-monospace, Menlo, monospace';
  ctx.fillStyle = '#9bb0c9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('DESCARTE WHERE', trayX + trayW / 2, trayY + trayH + 4);

  ctx.restore();
}

function drawDataCapsule25D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  label: string,
  accentColor: string,
  fillColor: string,
  isRejected: boolean,
): void {
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = 4;
  const capEndW = 4;

  ctx.save();

  // Cast shadow on belt (+3px Y)
  drawRoundedRect(ctx, x + 1, y + 4.5, w, h, r);
  ctx.fillStyle = 'rgba(0,0,0,0.46)';
  ctx.fill();

  // Lower 3D extrusion (3px)
  drawRoundedRect(ctx, x, y + 3, w, h, r);
  ctx.fillStyle = fillColor;
  ctx.fill();
  drawRoundedRect(ctx, x, y + 3, w, h, r);
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accentColor, isRejected ? 0.55 : 0.45);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Main rounded body
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fillColor;
  ctx.fill();

  // Metallic end caps (left & right)
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();

  ctx.fillStyle = '#384c63';
  ctx.fillRect(x, y, capEndW, h);
  ctx.fillRect(x + w - capEndW, y, capEndW, h);

  ctx.fillStyle = '#627e9e';
  ctx.fillRect(x, y, capEndW, 4);
  ctx.fillRect(x + w - capEndW, y, capEndW, 4);

  ctx.fillStyle = '#1b2635';
  ctx.fillRect(x, y + h - 4, capEndW, 4);
  ctx.fillRect(x + w - capEndW, y + h - 4, capEndW, 4);

  // Inner cap seams
  ctx.fillStyle = '#0c1219';
  ctx.fillRect(x + capEndW, y, 1, h);
  ctx.fillRect(x + w - capEndW - 1, y, 1, h);

  // Fine upper specular highlight
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + capEndW + 2, y + 1.5, Math.max(0, w - capEndW * 2 - 4), 2.2);
  ctx.restore();

  // Outer accent border
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Status micro-LED on the left
  const ledX = x + capEndW + 5.5;
  const ledY = cy;
  ctx.fillStyle = hexToRgba(accentColor, 0.35);
  ctx.beginPath();
  ctx.arc(ledX, ledY, 4.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(ledX, ledY, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Monospace label centered inside usable interior (excluding caps + LED)
  const textLeft = ledX + 4.5;
  const textRight = x + w - capEndW - 2;
  const usableW = Math.max(18, textRight - textLeft);
  const textCx = (textLeft + textRight) * 0.5;
  ctx.font = '600 9px ui-monospace, Menlo, monospace';
  ctx.fillStyle = isRejected ? '#ffd6d6' : '#e8eff7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxChars = Math.max(3, Math.floor(usableW / 5.7));
  const clipped = label.length > maxChars ? `${label.slice(0, maxChars - 2)}..` : label;
  ctx.fillText(clipped, textCx, cy + 0.5, usableW);

  ctx.restore();
}

function drawPipeFlange(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(-3.5, -6, 7, 15);
  ctx.fillStyle = '#2c3d52';
  ctx.fillRect(-3.5, -7.5, 7, 15);
  ctx.fillStyle = '#5c7899';
  ctx.fillRect(-3.5, -7.5, 7, 2.5);
  ctx.fillStyle = '#0c1219';
  ctx.fillRect(-3.5, 5, 7, 2.5);
  ctx.restore();
}

function drawPipeConduit25D(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cxCtrl: number | undefined,
  cyCtrl: number | undefined,
  accentColor: string,
  pulsePhase: number,
  reduceMotion: boolean,
): void {
  const isQuad = cxCtrl !== undefined && cyCtrl !== undefined;
  const trace = (offsetY: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1 + offsetY);
    if (isQuad) {
      ctx.quadraticCurveTo(cxCtrl, cyCtrl + offsetY, x2, y2 + offsetY);
    } else {
      ctx.lineTo(x2, y2 + offsetY);
    }
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Projected floor shadow
  trace(4);
  ctx.strokeStyle = 'rgba(0,0,0,0.48)';
  ctx.lineWidth = 14;
  ctx.stroke();

  // Outer dark rim
  trace(0);
  ctx.strokeStyle = '#0b1017';
  ctx.lineWidth = 11.5;
  ctx.stroke();

  // Cylindrical metallic casing
  trace(0);
  ctx.strokeStyle = '#1b2736';
  ctx.lineWidth = 10;
  ctx.stroke();

  // Upper specular ridge
  trace(-2);
  ctx.strokeStyle = '#49617d';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Luminous inner core
  trace(0);
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Travelling luminous pulses along the conduit
  if (!reduceMotion) {
    const pulseCount = 2;
    for (let i = 0; i < pulseCount; i += 1) {
      const t = (((pulsePhase + i / pulseCount) % 1) + 1) % 1;
      let px: number;
      let py: number;
      if (isQuad) {
        const omt = 1 - t;
        px = omt * omt * x1 + 2 * omt * t * cxCtrl + t * t * x2;
        py = omt * omt * y1 + 2 * omt * t * cyCtrl + t * t * y2;
      } else {
        px = x1 + (x2 - x1) * t;
        py = y1 + (y2 - y1) * t;
      }
      ctx.fillStyle = hexToRgba(accentColor, 0.38);
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8f8ff';
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Metallic flange rings at both ends
  const startAngle = isQuad
    ? Math.atan2(cyCtrl - y1, cxCtrl - x1)
    : Math.atan2(y2 - y1, x2 - x1);
  const endAngle = isQuad
    ? Math.atan2(y2 - cyCtrl, x2 - cxCtrl)
    : startAngle;
  drawPipeFlange(ctx, x1, y1, startAngle);
  drawPipeFlange(ctx, x2, y2, endAngle);

  ctx.restore();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  alignY = 0.5,
): void {
  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * alignY, dw, dh);
}

function drawContainSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
): void {
  const iw = img.naturalWidth || 1;
  const ih = img.naturalHeight || 1;
  const scale = Math.min(maxW / iw, maxH / ih);
  const dw = Math.round(iw * scale);
  const dh = Math.round(ih * scale);
  const prevSmooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, Math.round(cx - dw / 2), Math.round(cy - dh / 2), dw, dh);
  ctx.imageSmoothingEnabled = prevSmooth;
}

function drawRepairDrone(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLImageElement | undefined,
  anchorX: number,
  anchorY: number,
  targetX: number,
  targetY: number,
  solved: boolean,
  reduceMotion: boolean,
  loopPaused: boolean,
  nowSec: number,
  patrolAmpX: number,
  sizePx: number,
): void {
  const bobX = reduceMotion || loopPaused ? 0 : Math.sin(nowSec * 1.45) * patrolAmpX;
  const bobY = reduceMotion || loopPaused ? 0 : Math.sin(nowSec * 2.9) * 5;
  const dx = anchorX + bobX;
  const dy = anchorY + bobY;

  // Welding cone in crisis, emerald scan light when solved
  const flicker =
    reduceMotion || loopPaused ? 1 : 0.78 + 0.22 * Math.abs(Math.sin(nowSec * 16));
  const beamOriginX = dx + sizePx * 0.22;
  const beamOriginY = dy + sizePx * 0.2;
  const spread = solved ? 20 : 14;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(beamOriginX, beamOriginY);
  ctx.lineTo(targetX - spread, targetY);
  ctx.lineTo(targetX + spread, targetY);
  ctx.closePath();
  ctx.fillStyle = solved
    ? `rgba(45, 212, 160, ${0.14 * flicker})`
    : `rgba(245, 165, 36, ${0.22 * flicker})`;
  ctx.fill();

  if (!solved && !reduceMotion && !loopPaused) {
    ctx.fillStyle = `rgba(255, 232, 168, ${0.75 * flicker})`;
    ctx.fillRect(Math.round(targetX - 2 + Math.sin(nowSec * 24) * 3), Math.round(targetY - 2), 4, 4);
  }
  ctx.restore();

  // Subtle ambient halo behind drone
  const halo = ctx.createRadialGradient(dx, dy, 4, dx, dy, sizePx * 0.65);
  halo.addColorStop(
    0,
    solved ? 'rgba(45, 212, 160, 0.22)' : 'rgba(245, 165, 36, 0.18)',
  );
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(dx, dy, sizePx * 0.65, 0, Math.PI * 2);
  ctx.fill();

  if (sprite) {
    drawContainSprite(ctx, sprite, dx, dy, sizePx, Math.round(sizePx * 0.78));
  } else {
    ctx.fillStyle = '#243246';
    ctx.fillRect(Math.round(dx - 11), Math.round(dy - 6), 22, 12);
    ctx.strokeStyle = solved ? '#2dd4a0' : '#f5a524';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(Math.round(dx - 11), Math.round(dy - 6), 22, 12);
  }
}

function drawCanvasStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  filled: boolean,
): void {
  const innerR = outerR * 0.45;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = -Math.PI / 2 + (Math.PI / 5) * i;
    const px = cx + Math.cos(ang) * r;
    const py = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = filled ? '#f5a524' : '#141c27';
  ctx.fill();
  ctx.strokeStyle = filled ? '#f5a524' : '#3b4c63';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function formatRowDetails(row: Record<string, unknown>): string[] {
  return Object.entries(row)
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${v === null || v === undefined ? 'NULL' : String(v)}`);
}

function getLastNumericValue(row: Record<string, unknown>): number | null {
  const vals = Object.values(row);
  for (let i = vals.length - 1; i >= 0; i -= 1) {
    const v = vals[i];
    if (
      v !== null &&
      v !== undefined &&
      v !== '' &&
      typeof v !== 'boolean' &&
      !Number.isNaN(Number(v))
    ) {
      return Number(v);
    }
  }
  return null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const CONVEYOR_CYCLE_MS = 4200;
const MAX_SPARKS = 80;
const MAX_SMOKE = 60;

function useWorldSprites(): { sprites: WorldSprites; loadedCount: number } {
  const spritesRef = useRef<WorldSprites>({});
  const [loadedCount, setLoadedCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (Object.entries(ASSET_MANIFEST) as Array<[keyof WorldSprites, string]>).forEach(
      ([key, url]) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (cancelled) return;
          spritesRef.current[key] = img;
          setLoadedCount((c) => c + 1);
        };
        img.src = url;
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return { sprites: spritesRef.current, loadedCount };
}

function updateAndDrawParticles(
  ctx: CanvasRenderingContext2D,
  sparks: SparkParticle[],
  smoke: SmokePuff[],
  dtSec: number,
): void {
  // Smoke / Steam puffs (crisp pixel squares)
  for (let i = smoke.length - 1; i >= 0; i -= 1) {
    const p = smoke[i];
    p.life += dtSec;
    if (p.life >= p.maxLife) {
      smoke.splice(i, 1);
      continue;
    }
    p.x += p.vx * dtSec;
    p.y += p.vy * dtSec;
    p.r += (p.tint === 'steam' ? 8 : 6) * dtSec;
    const progress = p.life / p.maxLife;
    const alpha = (1 - progress) * (p.tint === 'steam' ? 0.44 : 0.42);
    ctx.fillStyle =
      p.tint === 'steam'
        ? `rgba(218, 236, 250, ${alpha})`
        : `rgba(110, 122, 138, ${alpha})`;
    const sz = Math.round(p.r);
    ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
  }

  // Sparks
  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const p = sparks[i];
    p.life += dtSec;
    if (p.life >= p.maxLife) {
      sparks.splice(i, 1);
      continue;
    }
    p.x += p.vx * dtSec;
    p.y += p.vy * dtSec;
    p.vy += 170 * dtSec;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = 1 - p.life / p.maxLife;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawHighlightedHitBoxes(
  ctx: CanvasRenderingContext2D,
  hitBoxes: HitBox[],
  highlightedRowKey: string | null | undefined,
): void {
  if (!highlightedRowKey) return;
  ctx.save();
  for (let i = 0; i < hitBoxes.length; i += 1) {
    const hb = hitBoxes[i];
    if (!hb.rowKey || hb.rowKey !== highlightedRowKey) continue;
    drawRoundedRect(ctx, hb.x - 3, hb.y - 3, hb.w + 6, hb.h + 6, 6);
    ctx.fillStyle = 'rgba(124, 196, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = '#7cc4ff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawHazardEdgeStripes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  solved: boolean,
): void {
  const stripH = 6;
  const topY = 39;
  const botY = h - 54;
  const step = 18;
  ctx.save();
  [topY, botY].forEach((sy) => {
    ctx.fillStyle = 'rgba(10, 14, 19, 0.78)';
    ctx.fillRect(0, sy, w, stripH);
    ctx.beginPath();
    ctx.rect(0, sy, w, stripH);
    ctx.clip();
    ctx.fillStyle = solved ? 'rgba(45, 212, 160, 0.24)' : 'rgba(245, 165, 36, 0.28)';
    for (let sx = -stripH; sx < w + step; sx += step) {
      ctx.beginPath();
      ctx.moveTo(sx, sy + stripH);
      ctx.lineTo(sx + 8, sy + stripH);
      ctx.lineTo(sx + 13, sy);
      ctx.lineTo(sx + 5, sy);
      ctx.closePath();
      ctx.fill();
    }
  });
  ctx.restore();
}

function drawSectorEnvironment(
  ctx: CanvasRenderingContext2D,
  levelId: string,
  w: number,
  h: number,
  nowSec: number,
  solved: boolean,
  isNarrow: boolean,
  reduceMotion: boolean,
  sprites: WorldSprites,
): { gaugeTitle: string; gaugeValue: string; gaugeTone: 'ok' | 'err' | 'amber' } {
  const drawBackdrop = (img: HTMLImageElement | undefined, fallbackColor = '#080c11', alignY = 0.5) => {
    if (img) {
      drawCoverImage(ctx, img, w, h, alignY);
    } else {
      ctx.fillStyle = fallbackColor;
      ctx.fillRect(0, 0, w, h);
    }
  };

  // Distinct sector atmosphere + architectural props per wave
  if (levelId === 'core-01') {
    drawBackdrop(sprites.engineRoomBg);
    // BIOLAB DE OXIGÊNIO: cool cyan-emerald atmosphere + 2 bubbling O2 tanks
    ctx.fillStyle = solved ? 'rgba(10, 38, 34, 0.28)' : 'rgba(20, 26, 36, 0.42)';
    ctx.fillRect(0, 0, w, h);

    if (!isNarrow) {
      const tankXs = [w * 0.28, w * 0.72];
      tankXs.forEach((tx, ti) => {
        const tw = 42;
        const th = Math.min(118, h * 0.25);
        const ty = 48;
        const capH = 12;
        const accent = solved ? '#2dd4a0' : '#f5a524';
        const left = tx - tw / 2;

        ctx.save();
        // Projected wall shadow
        drawRoundedRect(ctx, left + 6, ty + 6, tw, th, 10);
        ctx.fillStyle = 'rgba(0,0,0,0.48)';
        ctx.fill();

        // Glass body clip
        const glassTop = ty + capH - 2;
        const glassH = th - capH * 2 + 4;
        ctx.fillStyle = 'rgba(8, 22, 28, 0.86)';
        ctx.fillRect(left + 2, glassTop, tw - 4, glassH);

        // Rising liquid column with bright meniscus
        const fillPct = solved ? 0.84 : 0.36 + 0.05 * Math.sin(nowSec * 2 + ti);
        const lh = Math.round((glassH - 6) * fillPct);
        const liqTop = glassTop + glassH - lh;
        const liqGrad = ctx.createLinearGradient(left + 2, 0, left + tw - 2, 0);
        if (solved) {
          liqGrad.addColorStop(0, 'rgba(20, 128, 96, 0.62)');
          liqGrad.addColorStop(0.35, 'rgba(72, 232, 182, 0.66)');
          liqGrad.addColorStop(1, 'rgba(12, 82, 64, 0.62)');
        } else {
          liqGrad.addColorStop(0, 'rgba(148, 86, 18, 0.56)');
          liqGrad.addColorStop(0.35, 'rgba(245, 185, 78, 0.62)');
          liqGrad.addColorStop(1, 'rgba(96, 52, 12, 0.56)');
        }
        ctx.fillStyle = liqGrad;
        ctx.fillRect(left + 3, liqTop, tw - 6, lh);

        // Meniscus top ellipse highlight
        ctx.fillStyle = hexToRgba(accent, 0.72);
        ctx.beginPath();
        ctx.ellipse(tx, liqTop, (tw - 6) / 2, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rising circular bubbles with specular dot
        if (!reduceMotion) {
          for (let b = 0; b < 4; b += 1) {
            const bp = (nowSec * 0.52 + b * 0.25 + ti * 0.19) % 1;
            const by = glassTop + glassH - 6 - bp * Math.max(12, lh - 8);
            const bx = tx + Math.sin(nowSec * 3.8 + b * 2.1 + ti) * 8;
            const br = 2 + (b % 2);
            ctx.fillStyle = 'rgba(220, 255, 246, 0.58)';
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.fillRect(bx - br * 0.4, by - br * 0.45, 1.3, 1.3);
          }
        }

        // Cylindrical horizontal glass shading
        const cylGrad = ctx.createLinearGradient(left, 0, left + tw, 0);
        cylGrad.addColorStop(0, 'rgba(130, 195, 215, 0.22)');
        cylGrad.addColorStop(0.22, 'rgba(255, 255, 255, 0.04)');
        cylGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0.22)');
        cylGrad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
        ctx.fillStyle = cylGrad;
        ctx.fillRect(left + 2, glassTop, tw - 4, glassH);

        // Vertical specular reflection on left side
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(left + 7, glassTop + 4, 4, glassH - 8);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
        ctx.fillRect(left + 13, glassTop + 6, 2, glassH - 12);

        // Glass walls border
        ctx.strokeStyle = solved ? '#2dd4a0' : '#4a6480';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(left + 2, glassTop);
        ctx.lineTo(left + 2, glassTop + glassH);
        ctx.moveTo(left + tw - 2, glassTop);
        ctx.lineTo(left + tw - 2, glassTop + glassH);
        ctx.stroke();

        // Domed metallic top & bottom caps with bolts
        [ty, ty + th - capH].forEach((capY, capIdx) => {
          const capGrad = ctx.createLinearGradient(left, 0, left + tw, 0);
          capGrad.addColorStop(0, '#2a3a4d');
          capGrad.addColorStop(0.32, '#536d8a');
          capGrad.addColorStop(0.72, '#243344');
          capGrad.addColorStop(1, '#121a24');
          drawRoundedRect(ctx, left - 1, capY, tw + 2, capH, 5);
          ctx.fillStyle = capGrad;
          ctx.fill();
          ctx.strokeStyle = capIdx === 0 ? '#6887a8' : '#0b1017';
          ctx.lineWidth = 1.3;
          ctx.stroke();
          drawBolt(ctx, left + 7, capY + capH / 2, 1.8);
          drawBolt(ctx, left + tw - 7, capY + capH / 2, 1.8);
        });

        // Subtle pressure graduation ticks on the right
        ctx.fillStyle = 'rgba(210, 232, 245, 0.35)';
        for (let t = 0; t < 4; t += 1) {
          const tickY = glassTop + 12 + t * ((glassH - 24) / 3);
          ctx.fillRect(left + tw - 9, tickY, 5, 1.2);
        }

        ctx.restore();
      });
    }

    return {
      gaugeTitle: 'OXIGÊNIO (O2)',
      gaugeValue: solved ? '98.4% NOMINAL' : '61.2% CRÍTICO',
      gaugeTone: solved ? 'ok' : 'err',
    };
  }

  if (levelId === 'core-02') {
    drawBackdrop(sprites.engineRoomBg);
    // CONVÉS DE PRESSURIZAÇÃO: warm alert tint + hydraulic blast doors on left & right walls
    ctx.fillStyle = solved ? 'rgba(10, 26, 24, 0.26)' : 'rgba(56, 20, 18, 0.32)';
    ctx.fillRect(0, 0, w, h);

    // Side hydraulic bulkhead doors (ajar while leaking, sealed tight when solved!)
    const doorW = isNarrow ? 22 : 34;
    const gapH = solved ? 2 : 34;
    const midY = h * 0.47;
    const topDoorH = Math.max(24, midY - 46 - gapH / 2);
    const botDoorY = midY + gapH / 2;
    const botDoorH = Math.max(24, h - 56 - botDoorY);
    const sealColor = solved ? '#2dd4a0' : '#f05d5e';

    [
      { dx: 0, isLeft: true },
      { dx: w - doorW, isLeft: false },
    ].forEach(({ dx, isLeft }) => {
      ctx.save();
      // Chrome hydraulic pistons anchoring the doors into the bulkhead wall
      const pistonYs = [46 + topDoorH * 0.34, botDoorY + botDoorH * 0.66];
      pistonYs.forEach((py) => {
        const rodX = isLeft ? dx + doorW - 2 : dx - 12;
        const rodGrad = ctx.createLinearGradient(0, py - 4, 0, py + 4);
        rodGrad.addColorStop(0, '#7c96b2');
        rodGrad.addColorStop(0.35, '#d2e2f2');
        rodGrad.addColorStop(0.75, '#465c75');
        rodGrad.addColorStop(1, '#1d2836');
        ctx.fillStyle = rodGrad;
        ctx.fillRect(rodX, py - 3.5, 14, 7);
        ctx.fillStyle = '#0d131b';
        ctx.fillRect(isLeft ? dx + doorW : dx - 4, py - 6, 4, 12);
      });

      [
        { y: 46, dh: topDoorH },
        { y: botDoorY, dh: botDoorH },
      ].forEach((leaf) => {
        // Door cast shadow
        ctx.fillStyle = 'rgba(0,0,0,0.46)';
        ctx.fillRect(isLeft ? dx + 4 : dx - 4, leaf.y + 4, doorW, leaf.dh);

        // Armored beveled leaf
        const leafGrad = ctx.createLinearGradient(dx, 0, dx + doorW, 0);
        if (isLeft) {
          leafGrad.addColorStop(0, '#131b26');
          leafGrad.addColorStop(0.65, '#253344');
          leafGrad.addColorStop(1, '#34475e');
        } else {
          leafGrad.addColorStop(0, '#34475e');
          leafGrad.addColorStop(0.35, '#253344');
          leafGrad.addColorStop(1, '#131b26');
        }
        drawChamferRectPath(ctx, dx, leaf.y, doorW, leaf.dh, 4);
        ctx.fillStyle = leafGrad;
        ctx.fill();
        ctx.strokeStyle = sealColor;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Diagonal hazard stripes
        ctx.save();
        ctx.beginPath();
        ctx.rect(dx + 4, leaf.y + 6, doorW - 8, Math.max(0, leaf.dh - 12));
        ctx.clip();
        ctx.fillStyle = solved ? 'rgba(45, 212, 160, 0.25)' : 'rgba(245, 165, 36, 0.55)';
        for (let sy = leaf.y + 8; sy < leaf.y + leaf.dh + 12; sy += 20) {
          ctx.beginPath();
          ctx.moveTo(dx + 4, sy);
          ctx.lineTo(dx + doorW - 4, sy - 6);
          ctx.lineTo(dx + doorW - 4, sy - 1);
          ctx.lineTo(dx + 4, sy + 5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      });

      // Illuminated central interlock latch
      const latchX = isLeft ? dx + doorW - 5 : dx - 2;
      ctx.fillStyle = hexToRgba(sealColor, solved ? 0.85 : 0.45);
      ctx.fillRect(latchX, midY - 6, 7, 12);
      ctx.fillStyle = solved ? '#b8f7e2' : '#ffaaaa';
      ctx.fillRect(latchX + 2, midY - 3, 3, 6);
      ctx.restore();
    });

    return {
      gaugeTitle: 'PRESSÃO DO CASCO',
      gaugeValue: solved ? '101.3 kPa SELADO' : '84.5 kPa VAZAMENTO',
      gaugeTone: solved ? 'ok' : 'err',
    };
  }

  // Onda 2 + Doca: maintenanceDeckBg with subtle industrial hazard stripes
  if (
    levelId === 'core-04' ||
    levelId === 'core-like-between' ||
    levelId === 'core-insert' ||
    levelId === 'core-update' ||
    levelId === 'core-06'
  ) {
    drawBackdrop(sprites.maintenanceDeckBg ?? sprites.engineRoomBg);

    if (levelId === 'core-04') {
      ctx.fillStyle = solved ? 'rgba(10, 28, 24, 0.28)' : 'rgba(34, 24, 14, 0.36)';
      ctx.fillRect(0, 0, w, h);
      drawHazardEdgeStripes(ctx, w, h, solved);
      ctx.fillStyle = solved ? '#1f4f40' : '#5e431c';
      for (let sx = 24; sx < w - 24; sx += 44) {
        ctx.fillRect(sx, 48, 22, 4);
      }
      return {
        gaugeTitle: 'DOCA DE CARGA',
        gaugeValue: solved ? 'MANIFESTO OK' : 'CARGAS SEM REGISTRO',
        gaugeTone: solved ? 'ok' : 'amber',
      };
    }

    if (levelId === 'core-like-between') {
      ctx.fillStyle = solved ? 'rgba(10, 36, 30, 0.30)' : 'rgba(46, 24, 14, 0.40)';
      ctx.fillRect(0, 0, w, h);
      drawHazardEdgeStripes(ctx, w, h, solved);

      if (!isNarrow) {
        const bandColors = solved
          ? ['rgba(45, 212, 160, 0.28)', 'rgba(45, 212, 160, 0.48)', 'rgba(45, 212, 160, 0.28)']
          : ['rgba(245, 165, 36, 0.34)', 'rgba(240, 93, 94, 0.42)', 'rgba(88, 180, 230, 0.30)'];
        bandColors.forEach((col, bi) => {
          const by = 64 + bi * 22;
          ctx.fillStyle = col;
          ctx.fillRect(16, by, 6, 14);
          ctx.fillRect(w - 22, by, 6, 14);
        });
      }

      return {
        gaugeTitle: 'SENSORES TÉRMICOS',
        gaugeValue: solved ? 'FAIXA NOMINAL' : 'FORA DA FAIXA',
        gaugeTone: solved ? 'ok' : 'amber',
      };
    }

    if (levelId === 'core-insert') {
      ctx.fillStyle = solved ? 'rgba(10, 32, 26, 0.30)' : 'rgba(42, 20, 18, 0.38)';
      ctx.fillRect(0, 0, w, h);
      drawHazardEdgeStripes(ctx, w, h, solved);

      const pulse = reduceMotion ? 0.8 : 0.35 + 0.65 * Math.abs(Math.sin(nowSec * 3.8));
      ctx.fillStyle = solved
        ? `rgba(45, 212, 160, ${0.65 * pulse})`
        : `rgba(240, 93, 94, ${0.72 * pulse})`;
      ctx.beginPath();
      ctx.arc(28, 52, 4, 0, Math.PI * 2);
      ctx.arc(w - 28, 52, 4, 0, Math.PI * 2);
      ctx.fill();

      return {
        gaugeTitle: 'BALIZAS DE SOCORRO',
        gaugeValue: solved ? 'SINAL ATIVO' : 'BALIZA AUSENTE',
        gaugeTone: solved ? 'ok' : 'err',
      };
    }

    if (levelId === 'core-update') {
      ctx.fillStyle = solved ? 'rgba(10, 32, 26, 0.32)' : 'rgba(48, 22, 14, 0.36)';
      ctx.fillRect(0, 0, w, h);
      drawHazardEdgeStripes(ctx, w, h, solved);
      return {
        gaugeTitle: 'VÁLVULAS DE PRESSÃO',
        gaugeValue: solved ? '100.0 kPa CALIBRADO' : '3 VÁLVULAS CRÍTICAS',
        gaugeTone: solved ? 'ok' : 'err',
      };
    }

    // core-06
    ctx.fillStyle = solved ? 'rgba(10, 28, 24, 0.34)' : 'rgba(44, 16, 18, 0.38)';
    ctx.fillRect(0, 0, w, h);
    drawHazardEdgeStripes(ctx, w, h, solved);
    return {
      gaugeTitle: 'RACKS DE ALERTAS',
      gaugeValue: solved ? '3 ATIVOS (LIMPO)' : '6/6 SATURADO',
      gaugeTone: solved ? 'ok' : 'err',
    };
  }

  // Onda 3 - Ponte de Acoplamento: engineRoomBg + horizontal optical cyan/violet conduits
  if (levelId === 'core-07' || levelId === 'core-08') {
    drawBackdrop(sprites.engineRoomBg);
    ctx.fillStyle = solved ? 'rgba(10, 34, 28, 0.3)' : 'rgba(14, 24, 38, 0.42)';
    ctx.fillRect(0, 0, w, h);

    const railConfigs = [
      { y: 42, color: 'rgba(124, 196, 255, 0.28)', pulseColor: '#7cc4ff', dir: 1, speed: 0.22 },
      { y: 49, color: 'rgba(167, 139, 250, 0.26)', pulseColor: '#a78bfa', dir: -1, speed: 0.17 },
      { y: h - 56, color: 'rgba(167, 139, 250, 0.26)', pulseColor: '#a78bfa', dir: 1, speed: 0.19 },
      { y: h - 49, color: 'rgba(124, 196, 255, 0.28)', pulseColor: '#7cc4ff', dir: -1, speed: 0.25 },
    ];
    ctx.save();
    railConfigs.forEach((rail, idx) => {
      ctx.fillStyle = rail.color;
      ctx.fillRect(0, rail.y, w, 2);
      if (!reduceMotion) {
        const segW = Math.min(72, Math.max(36, w * 0.1));
        for (let p = 0; p < 2; p += 1) {
          const raw = (nowSec * rail.speed + idx * 0.21 + p * 0.5) % 1;
          const u = rail.dir > 0 ? raw : 1 - raw;
          const px = u * (w + segW) - segW;
          const grad = ctx.createLinearGradient(px, 0, px + segW, 0);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(0.5, rail.pulseColor);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(px, rail.y - 0.5, segW, 3);
        }
      }
    });
    ctx.restore();

    return {
      gaugeTitle: levelId === 'core-08' ? 'ALA DE SUPORTE' : 'ACOPLAMENTO',
      gaugeValue:
        levelId === 'core-08'
          ? solved
            ? 'COBERTURA MAPEADA'
            : 'MÓDULOS OCULTOS'
          : solved
            ? 'ESCALA SINCRONIZADA'
            : 'FONTES ISOLADAS',
      gaugeTone: solved ? 'ok' : 'amber',
    };
  }

  // Onda 4 - Reator & Núcleo: reactorChamberBg + subtle energy ring aligned to octagonal pit (44%, 52%)
  if (levelId === 'core-groupby' || levelId === 'core-09' || levelId === 'core-10') {
    drawBackdrop(sprites.reactorChamberBg ?? sprites.engineRoomBg);
    ctx.fillStyle = solved ? 'rgba(10, 34, 28, 0.28)' : 'rgba(42, 20, 14, 0.34)';
    ctx.fillRect(0, 0, w, h);

    const ringCx = w * 0.44;
    const ringCy = h * 0.52;
    const baseR = Math.min(w, h) * 0.19;
    const pulseWave = reduceMotion ? 0 : Math.sin(nowSec * (solved ? 1.8 : 4.2));
    const ringAlpha = solved
      ? 0.22 + 0.06 * pulseWave
      : 0.22 + 0.14 * Math.abs(pulseWave);
    const ringColor = solved
      ? `rgba(45, 212, 160, ${ringAlpha})`
      : pulseWave >= 0
        ? `rgba(245, 165, 36, ${ringAlpha})`
        : `rgba(240, 93, 94, ${ringAlpha})`;

    ctx.save();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ringCx, ringCy, baseR + (reduceMotion ? 0 : pulseWave * 4), 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([8, 10]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(
      ringCx,
      ringCy,
      baseR * 1.18,
      reduceMotion ? 0 : nowSec * 0.25,
      reduceMotion ? Math.PI * 2 : nowSec * 0.25 + Math.PI * 2,
    );
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    return {
      gaugeTitle:
        levelId === 'core-groupby'
          ? 'INVENTÁRIO DO REATOR'
          : levelId === 'core-09'
            ? 'REATOR CENTRAL'
            : 'NÚCLEO DE ENERGIA',
      gaugeValue:
        levelId === 'core-groupby'
          ? solved
            ? 'CENSO CONCLUÍDO'
            : 'EQUIPAMENTOS SOLTOS'
          : levelId === 'core-09'
            ? solved
              ? 'CARGAS ISOLADAS'
              : 'SOBRECARGA > 500 kW'
            : solved
              ? 'PICOS CONTROLADOS'
              : 'ANOMALIA DE MÉDIA',
      gaugeTone: solved ? 'ok' : levelId === 'core-groupby' ? 'amber' : 'err',
    };
  }

  // core-03 / core-05: HANGAR & TORRE DE ROTAS (full-viewport orbital bay backdrop)
  if (levelId === 'core-03' || levelId === 'core-05') {
    drawBackdrop(sprites.orbitalBackdrop, '#05080d', 0.55);

    ctx.fillStyle = 'rgba(6, 10, 16, 0.44)';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar rings anchored behind holding orbit
    ctx.strokeStyle = solved ? 'rgba(45, 212, 160, 0.14)' : 'rgba(245, 165, 36, 0.14)';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    for (let r = 1; r <= 3; r += 1) {
      ctx.beginPath();
      ctx.arc(w * 0.22, h * 0.5, r * Math.min(w, h) * 0.14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Top & bottom metallic hangar frame strips
    ctx.fillStyle = 'rgba(13, 19, 28, 0.88)';
    ctx.fillRect(0, 0, w, 40);
    ctx.fillRect(0, h - 48, w, 48);
    ctx.fillStyle = solved ? '#1f4f40' : '#4a3520';
    ctx.fillRect(0, 39, w, 1.5);
    ctx.fillRect(0, h - 48, w, 1.5);

    if (levelId === 'core-05') {
      return {
        gaugeTitle: 'ROTAS ORBITAIS',
        gaugeValue: solved ? '3/3 ÚNICAS' : 'DUPLICADAS',
        gaugeTone: solved ? 'ok' : 'amber',
      };
    }

    return {
      gaugeTitle: 'HANGAR ORBITAL',
      gaugeValue: solved ? '3/3 ATRACADAS' : '6 EM ESPERA',
      gaugeTone: solved ? 'ok' : 'amber',
    };
  }

  // Fallback for any other levelId
  drawBackdrop(sprites.engineRoomBg, '#080c11');
  ctx.fillStyle = solved ? 'rgba(10, 32, 26, 0.28)' : 'rgba(16, 22, 32, 0.36)';
  ctx.fillRect(0, 0, w, h);
  return {
    gaugeTitle: 'STATUS DO SETOR',
    gaugeValue: solved ? 'NOMINAL' : 'ALERTA',
    gaugeTone: solved ? 'ok' : 'amber',
  };
}

export function StationWorldCanvas({
  mode,
  levels,
  activeLevel,
  completedLevels,
  levelStars,
  lastStarEval,
  totalEnergy,
  draftQuery,
  lastExecutedQuery,
  queryResult,
  validation,
  tablePreviews = [],
  runNonce,
  hasNextLevel,
  lastSolveFirstTry = false,
  highlightedRowKey = null,
  onHoverRowKey,
  bonusAchieved = false,
  onSelectLevel,
  onEnterOrbital,
  onNextLevel,
  onInspectSilo,
}: StationWorldCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitBoxesRef = useRef<HitBox[]>([]);
  const bayHitBoxesRef = useRef<Array<{ bay: OrbitalBay; x: number; y: number; w: number; h: number }>>([]);
  const sparksRef = useRef<SparkParticle[]>([]);
  const smokeRef = useRef<SmokePuff[]>([]);
  const lastCycleIndexRef = useRef<number>(-1);
  const rejectedSoundCycleRef = useRef<string>('');
  const successBurstNonceRef = useRef<number>(-1);
  const errorBurstNonceRef = useRef<number>(-1);
  const errorFlashEndRef = useRef<number>(0);
  const prevStageSigRef = useRef<string>('');
  const prevLiveClauseRef = useRef<boolean>(false);
  const drawOnceRef = useRef<(() => void) | null>(null);
  const shakeEndTimeRef = useRef<number>(0);
  const animStartMsRef = useRef<number>(performance.now());
  const renderStateRef = useRef<{
    activeLevel: LevelDefinition;
    levels: LevelDefinition[];
    defaultTableName: string;
    sprites: WorldSprites;
    draftQuery: string;
    hoveredBayId: string | null;
    highlightedRowKey?: string | null;
    stages: ExecutionStage[];
    validation: ValidationResult | null;
    queryResult: QueryResult | null;
    tablePreviews: TablePreview[];
    orbitalBays: OrbitalBay[];
    acceptedCapsules: CapsuleItem[];
    rejectedCapsules: CapsuleItem[];
    nextPendingLevel: LevelDefinition | null;
    totalEnergy: number;
    completedLevels: Record<string, string>;
    isSwarmMode: boolean;
    maxInputRows: number;
    hasActiveRun: boolean;
    isSectorCompleted: boolean;
  } | null>(null);

  const { sprites, loadedCount } = useWorldSprites();
  const [size, setSize] = useState({ width: 720, height: 500 });
  const [hoveredBox, setHoveredBox] = useState<HitBox | null>(null);
  const [hoveredBayId, setHoveredBayId] = useState<string | null>(null);
  const [loopPaused, setLoopPaused] = useState(false);
  const [victoryDismissedForNonce, setVictoryDismissedForNonce] = useState<number>(-1);
  const [victoryVisibleForNonce, setVictoryVisibleForNonce] = useState<number>(-1);

  useEffect(() => {
    if (mode !== 'sector' || !validation?.passed) {
      return;
    }
    const timer = window.setTimeout(() => {
      setVictoryVisibleForNonce(runNonce);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [mode, runNonce, validation?.passed]);

  const isSectorCompleted = Boolean(completedLevels[activeLevel.id]);

  const orbitalBays = useMemo<OrbitalBay[]>(() => {
    const playable: OrbitalBay[] = levels.map((lvl, idx) => {
      const done = Boolean(completedLevels[lvl.id]);
      const lock = getLevelLockState(lvl.id, levels, completedLevels);
      const isActive = lvl.id === activeLevel.id;
      let dx = 0;
      let dy = 0;
      if (levels.length <= 3) {
        const legacy = [
          { dx: -0.96, dy: -0.78 },
          { dx: 0.96, dy: -0.78 },
          { dx: -0.96, dy: 0.8 },
        ];
        dx = legacy[idx]?.dx ?? 0;
        dy = legacy[idx]?.dy ?? 1;
      } else {
        // Full 2*PI elliptical ring around the central hub (no collision with right-edge future dock)
        const angle = -Math.PI * 0.78 + (idx / levels.length) * Math.PI * 2;
        dx = Math.cos(angle) * 0.94;
        dy = Math.sin(angle) * 0.92;
      }
      return {
        id: lvl.id,
        code: `S${String(lvl.order).padStart(2, '0')}`,
        title: lvl.title,
        sector: lvl.sector,
        status: done ? 'completed' : !lock.unlocked ? 'locked' : isActive ? 'active' : 'pending',
        stars: levelStars[lvl.id] ?? (done ? 3 : 0),
        dx,
        dy,
        level: lvl,
        description: !lock.unlocked ? (lock.reasonPtBr ?? lvl.objectivePtBr) : lvl.objectivePtBr,
        energyReward: lvl.energyReward,
      };
    });

    const future: OrbitalBay[] = [
      {
        id: 'future-postgres',
        code: 'PG',
        title: 'Ala PostgreSQL (Em breve)',
        sector: 'PostgreSQL',
        status: 'future',
        stars: 0,
        dx: levels.length <= 3 ? 0.96 : 1.18,
        dy: levels.length <= 3 ? 0.8 : -0.78,
        description: 'JSONB, arrays UNNEST, Window Functions e índices com EXPLAIN (M4).',
      },
      {
        id: 'future-mongo',
        code: 'MG',
        title: 'Ala MongoDB (Em breve)',
        sector: 'MongoDB',
        status: 'future',
        stars: 0,
        dx: levels.length <= 3 ? -0.96 : 1.22,
        dy: levels.length <= 3 ? 0 : 0.0,
        description: 'NoSQL orientado a documentos: find, $match, $group, $lookup e $unwind (M4).',
      },
      {
        id: 'future-bi',
        code: 'BI',
        title: 'Ponte de Comando BI (Em breve)',
        sector: 'BI / DAX',
        status: 'future',
        stars: 0,
        dx: levels.length <= 3 ? 0 : 1.18,
        dy: levels.length <= 3 ? -1.16 : 0.78,
        description: 'Dashboards interativos, filtros cruzados e medidas estilo DAX (M4).',
      },
    ];

    return [...playable, ...future];
  }, [activeLevel.id, completedLevels, levelStars, levels]);

  const hoveredBay = useMemo(
    () => orbitalBays.find((b) => b.id === hoveredBayId) ?? null,
    [orbitalBays, hoveredBayId],
  );

  const nextPendingLevel = useMemo(
    () =>
      levels.find(
        (lvl) =>
          !completedLevels[lvl.id] &&
          getLevelLockState(lvl.id, levels, completedLevels).unlocked,
      ) ?? null,
    [completedLevels, levels],
  );

  const defaultTableName = activeLevel.schemas[0]?.name ?? 'tabela';
  const hasExecutedCurrentDraft =
    Boolean(queryResult && !queryResult.error && queryResult.stages.length > 0) &&
    lastExecutedQuery !== null &&
    draftQuery.trim() === lastExecutedQuery.trim();

  const stages: ExecutionStage[] = useMemo(() => {
    if (hasExecutedCurrentDraft && queryResult) {
      return queryResult.stages;
    }
    return parseLiveDraftStages(draftQuery, defaultTableName);
  }, [defaultTableName, draftQuery, hasExecutedCurrentDraft, queryResult]);

  const hasActiveRun = hasExecutedCurrentDraft;
  const stageSignature = stages.map((s) => s.label).join('|');

  useEffect(() => {
    prevStageSigRef.current = '';
    prevLiveClauseRef.current = false;
  }, [activeLevel.id]);

  useEffect(() => {
    let liveClauseMatched = false;
    if (activeLevel.liveClauseRegex) {
      try {
        liveClauseMatched = new RegExp(activeLevel.liveClauseRegex, 'i').test(draftQuery);
      } catch {
        liveClauseMatched = false;
      }
    }

    if (mode !== 'sector') {
      prevStageSigRef.current = stageSignature;
      prevLiveClauseRef.current = liveClauseMatched;
      return;
    }

    if (!hasActiveRun) {
      const prevCount = prevStageSigRef.current ? prevStageSigRef.current.split('|').length : 0;
      const stageAdded =
        Boolean(prevStageSigRef.current) &&
        prevStageSigRef.current !== stageSignature &&
        stages.length > prevCount;
      const liveClauseTriggered =
        !prevLiveClauseRef.current &&
        liveClauseMatched &&
        draftQuery.trim() !== (activeLevel.starterQuery ?? '').trim();

      if (stageAdded || liveClauseTriggered) {
        soundEngine.playMachineAttach();
      }
    }

    prevStageSigRef.current = stageSignature;
    prevLiveClauseRef.current = liveClauseMatched;
  }, [
    activeLevel.liveClauseRegex,
    activeLevel.starterQuery,
    draftQuery,
    hasActiveRun,
    mode,
    stageSignature,
    stages.length,
  ]);

  const maxInputRows = useMemo(
    () => stages.reduce((max, s) => Math.max(max, s.inputRows), 0),
    [stages],
  );
  const isSwarmMode = hasActiveRun && maxInputRows > 24;

  const { acceptedCapsules, rejectedCapsules } = useMemo(() => {
    if (!hasActiveRun) {
      return { acceptedCapsules: [] as CapsuleItem[], rejectedCapsules: [] as CapsuleItem[] };
    }
    const fromStage = stages[0];
    const whereStage = stages.find((s) => s.type === 'where');
    const rejectedList = whereStage?.rejectedRows ?? [];
    const acceptedList = fromStage.sampleRows.filter((row) => !rejectedList.includes(row));

    return {
      acceptedCapsules: acceptedList.slice(0, 5).map((row, i) => ({
        id: `acc-${i}`,
        label: getRowShortLabel(row),
        row,
        delay: i * 0.11,
      })),
      rejectedCapsules: rejectedList.slice(0, 4).map((row, i) => ({
        id: `rej-${i}`,
        label: getRowShortLabel(row),
        row,
        delay: 0.08 + i * 0.11,
      })),
    };
  }, [hasActiveRun, stages]);

  renderStateRef.current = {
    activeLevel,
    levels,
    defaultTableName,
    sprites,
    draftQuery,
    hoveredBayId,
    highlightedRowKey,
    stages,
    validation,
    queryResult,
    tablePreviews,
    orbitalBays,
    acceptedCapsules,
    rejectedCapsules,
    nextPendingLevel,
    totalEnergy,
    completedLevels,
    isSwarmMode,
    maxInputRows,
    hasActiveRun,
    isSectorCompleted,
  };

  useEffect(() => {
    if (loopPaused && mode === 'sector') {
      drawOnceRef.current?.();
    }
  }, [highlightedRowKey, loopPaused, mode]);

  useEffect(() => {
    setLoopPaused(false);
    sparksRef.current = [];
    smokeRef.current = [];
    lastCycleIndexRef.current = -1;
    rejectedSoundCycleRef.current = '';
    animStartMsRef.current = performance.now();
    setHoveredBox(null);
  }, [runNonce, activeLevel.id, mode]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.max(280, Math.round(rect.width));
      const fallbackH = mode === 'orbital' ? 460 : 380;
      const nextH = rect.height >= 240 ? Math.round(rect.height) : fallbackH;
      setSize((prev) =>
        Math.abs(prev.width - nextW) <= 1 && Math.abs(prev.height - nextH) <= 1
          ? prev
          : { width: nextW, height: nextH },
      );
    };
    updateSize();
    const obs = new ResizeObserver(updateSize);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(size.width * dpr);
    const targetH = Math.round(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const reduceMotion = prefersReducedMotion();
    let rafId: number | null = null;
    const startFrameMs = performance.now();
    let lastFrameMs = startFrameMs;

    const spawnSparks = (x: number, y: number, color: string, count: number) => {
      if (reduceMotion) return;
      for (let i = 0; i < count; i += 1) {
        if (sparksRef.current.length >= MAX_SPARKS) break;
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        const speed = 40 + Math.random() * 95;
        sparksRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed - 26,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.25,
          color,
          size: i % 2 === 0 ? 3 : 2,
        });
      }
    };

    const drawOrbitalFrame = (nowMs: number, dtSec: number) => {
      const state = renderStateRef.current;
      if (!state) return;
      const {
        levels,
        sprites,
        hoveredBayId,
        orbitalBays,
        nextPendingLevel,
        totalEnergy,
        completedLevels,
      } = state;
      const w = size.width;
      const h = size.height;
      const nowSec = nowMs / 1000;

      if (sprites.orbitalBackdrop) {
        drawCoverImage(ctx, sprites.orbitalBackdrop, w, h, 0.85);
        const grad = ctx.createLinearGradient(0, h - 90, 0, h);
        grad.addColorStop(0, 'rgba(6, 9, 13, 0)');
        grad.addColorStop(1, 'rgba(6, 9, 13, 0.82)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, h - 90, w, 90);
      } else {
        ctx.fillStyle = '#06090d';
        ctx.fillRect(0, 0, w, h);
      }

      const isNarrow = w < 560;
      const isDenseRing = levels.length > 4;
      const cx = isNarrow || !isDenseRing ? w * 0.5 : w * 0.43;
      const cy = isNarrow ? h * 0.39 : h * 0.46;
      const spreadX = isNarrow
        ? Math.min(180, Math.max(96, w * 0.34))
        : isDenseRing
          ? Math.min(248, Math.max(115, w * 0.25))
          : Math.min(285, Math.max(108, w * 0.27));
      const spreadY = isNarrow
        ? Math.min(115, Math.max(72, h * 0.2))
        : Math.min(158, Math.max(88, h * 0.26));

      const futureBaysList = orbitalBays.filter((b) => b.status === 'future');
      const getBayPos = (bay: OrbitalBay): { bx: number; by: number } => {
        if (bay.status === 'future' && isDenseRing) {
          const fIdx = Math.max(0, futureBaysList.indexOf(bay));
          if (isNarrow) {
            const xs = [w * 0.22, w * 0.5, w * 0.78];
            return { bx: xs[fIdx] ?? w * 0.5, by: h - 78 };
          }
          const ys = [h * 0.24, h * 0.47, h * 0.7];
          return { bx: w - 68, by: ys[fIdx] ?? h * 0.47 };
        }
        return {
          bx: Math.max(54, Math.min(w - (isDenseRing && !isNarrow ? 156 : 62), cx + bay.dx * spreadX)),
          by: Math.max(58, Math.min(h - (isDenseRing && isNarrow ? 132 : 76), cy + bay.dy * spreadY)),
        };
      };

      // Subtle two-layer starfield for orbital depth (deterministic, no flicker noise)
      ctx.save();
      for (let s = 0; s < 48; s += 1) {
        const sx = ((s * 97.31 + 19) % 100) * 0.01 * w;
        const sy = ((s * 61.73 + 11) % 100) * 0.01 * h;
        const isBrightLayer = s % 4 === 0;
        const twinkle =
          isBrightLayer && !reduceMotion
            ? 0.58 + 0.42 * Math.sin(nowSec * (1.2 + (s % 5) * 0.35) + s)
            : 1;
        ctx.fillStyle = isBrightLayer
          ? `rgba(218, 236, 255, ${0.42 * twinkle})`
          : 'rgba(162, 194, 224, 0.22)';
        const sz = isBrightLayer ? 1.8 : 1.1;
        ctx.fillRect(sx, sy, sz, sz);
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(92, 130, 175, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, spreadX * 1.12, spreadY * 1.12, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle rotating orbital radar sweep around central hub
      const radarR = Math.max(spreadX, spreadY) * 1.12;
      const sweepAngle = reduceMotion ? -0.55 : nowSec * 0.42;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radarR, sweepAngle - 0.58, sweepAngle);
      ctx.closePath();
      const sweepGrad = ctx.createRadialGradient(0, 0, 14, 0, 0, radarR);
      sweepGrad.addColorStop(0, 'rgba(45, 212, 160, 0.08)');
      sweepGrad.addColorStop(0.7, 'rgba(45, 212, 160, 0.045)');
      sweepGrad.addColorStop(1, 'rgba(45, 212, 160, 0)');
      ctx.fillStyle = sweepGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(45, 212, 160, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(sweepAngle) * radarR, Math.sin(sweepAngle) * radarR);
      ctx.stroke();
      ctx.restore();

      // Subtle divider label for the future specialization wings dock (desktop)
      if (isDenseRing && !isNarrow) {
        ctx.font = '700 9px ui-monospace, Menlo, monospace';
        ctx.fillStyle = '#6e849e';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ALAS FUTURAS', w - 68, Math.max(26, h * 0.12));
      }

      // 2.5D orbital truss bridges connecting Hub to every bay
      const pulse = reduceMotion ? 0.5 : (nowSec * 0.48) % 1;
      orbitalBays.forEach((bay) => {
        const { bx, by } = getBayPos(bay);
        const isUnpowered = bay.status === 'future' || bay.status === 'locked';
        const waveAccent = getWaveAccentColor(bay.level?.wave);
        const dxB = bx - cx;
        const dyB = by - cy;
        const len = Math.hypot(dxB, dyB) || 1;
        const nx = -dyB / len;
        const ny = dxB / len;
        const halfTruss = isNarrow ? 3.5 : 5;

        ctx.save();
        if (isUnpowered) {
          ctx.strokeStyle = 'rgba(61, 78, 102, 0.52)';
          ctx.lineWidth = 2.6;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // Truss cast shadow
          ctx.strokeStyle = 'rgba(0,0,0,0.44)';
          ctx.lineWidth = halfTruss * 2 + 4;
          ctx.beginPath();
          ctx.moveTo(cx, cy + 3);
          ctx.lineTo(bx, by + 3);
          ctx.stroke();

          // Dark structural beam body
          ctx.strokeStyle = '#111924';
          ctx.lineWidth = halfTruss * 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          // Parallel metallic edge rails
          ctx.strokeStyle = '#334861';
          ctx.lineWidth = 1.2;
          [-1, 1].forEach((side) => {
            ctx.beginPath();
            ctx.moveTo(cx + nx * halfTruss * side, cy + ny * halfTruss * side);
            ctx.lineTo(bx + nx * halfTruss * side, by + ny * halfTruss * side);
            ctx.stroke();
          });

          // Subtle diagonal lattice cross-bracing
          const segLen = 22;
          const steps = Math.max(2, Math.floor(len / segLen));
          ctx.strokeStyle = 'rgba(72, 98, 128, 0.42)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          for (let s = 1; s < steps; s += 1) {
            const t0 = (s - 0.5) / steps;
            const t1 = s / steps;
            const p0x = cx + dxB * t0;
            const p0y = cy + dyB * t0;
            const p1x = cx + dxB * t1;
            const p1y = cy + dyB * t1;
            const side = s % 2 === 0 ? 1 : -1;
            ctx.moveTo(p0x + nx * halfTruss * side, p0y + ny * halfTruss * side);
            ctx.lineTo(p1x - nx * halfTruss * side, p1y - ny * halfTruss * side);
          }
          ctx.stroke();

          // Central energy conduit color-coded by status / wave
          const conduitColor = bay.status === 'completed' ? '#2dd4a0' : waveAccent;
          ctx.strokeStyle = hexToRgba(conduitColor, bay.status === 'completed' ? 0.92 : 0.62);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(bx, by);
          ctx.stroke();

          if (bay.status === 'completed' && !reduceMotion) {
            for (let k = 0; k < 2; k += 1) {
              const p = (pulse + k * 0.5) % 1;
              ctx.fillStyle = '#7bf2cb';
              ctx.beginPath();
              ctx.arc(bx + (cx - bx) * p, by + (cy - by) * p, 3.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();
      });

      // Full Cargo Shuttle trajectory: anchored to the actual core-03 bay position
      if (sprites.cargoShuttle && !isNarrow) {
        const dockBay = orbitalBays.find((b) => b.id === 'core-03');
        const cycleSec = 14;
        const u = reduceMotion ? 0.5 : (nowSec % cycleSec) / cycleSec;
        const dockPos = dockBay ? getBayPos(dockBay) : { bx: cx - spreadX * 0.96, by: cy + spreadY * 0.8 };
        const dockX = Math.max(44, Math.min(w - 60, dockPos.bx - 58));
        const dockY = Math.max(60, Math.min(h - 62, dockPos.by + 2));
        let sx = -120;
        let sy = dockY + 50;
        let angle = -0.16;
        let showFlame = false;
        let showTransferPulse = false;

        if (u < 0.42) {
          const t = u / 0.42;
          const eased = 1 - Math.pow(1 - t, 2.4);
          sx = -56 + (dockX - -56) * eased;
          sy = dockY + 52 + (dockY - (dockY + 52)) * eased;
          showFlame = t < 0.9;
        } else if (u < 0.62) {
          sx = dockX;
          sy = dockY;
          angle = 0;
          showTransferPulse = true;
        } else if (u < 0.92) {
          const t = (u - 0.62) / 0.3;
          const eased = t * t;
          sx = dockX + (-56 - dockX) * eased;
          sy = dockY + (dockY - 36 - dockY) * eased;
          angle = Math.PI + 0.14;
          showFlame = true;
        }

        if (sx > -90) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(angle);
          if (showFlame) {
            const flicker = reduceMotion ? 1 : 0.75 + 0.35 * Math.abs(Math.sin(nowSec * 14));
            ctx.fillStyle = 'rgba(245, 165, 36, 0.85)';
            ctx.fillRect(-29 * flicker, -5, 11 * flicker, 3);
            ctx.fillRect(-29 * flicker, 2, 11 * flicker, 3);
          }
          drawContainSprite(ctx, sprites.cargoShuttle, 0, 0, 48, 32);
          ctx.restore();

          if (showTransferPulse) {
            const tp = (((u - 0.42) / 0.2) * 3) % 1;
            ctx.fillStyle = '#2dd4a0';
            ctx.beginPath();
            ctx.arc(dockX + 26 + tp * 30, dockY, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Central hub
      const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, isNarrow ? 54 : 88);
      halo.addColorStop(0, 'rgba(245, 165, 36, 0.34)');
      halo.addColorStop(1, 'rgba(245, 165, 36, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, isNarrow ? 54 : 88, 0, Math.PI * 2);
      ctx.fill();

      if (sprites.stationHub) {
        drawContainSprite(ctx, sprites.stationHub, cx, cy, isNarrow ? 168 : 310, isNarrow ? 110 : 190);
      }

      const completedCountOrbital = levels.filter((lvl) => Boolean(completedLevels[lvl.id])).length;
      const integrityPct = levels.length > 0 ? Math.round((completedCountOrbital / levels.length) * 100) : 0;
      const coreTagW = isNarrow ? 136 : 168;
      const coreTagY = cy + (isNarrow ? 34 : 58);
      drawRoundedRect(ctx, cx - coreTagW / 2, coreTagY, coreTagW, 22, 4);
      ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
      ctx.fill();
      ctx.strokeStyle = integrityPct === 100 ? '#2dd4a0' : '#f5a524';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.font = '700 10px ui-monospace, Menlo, monospace';
      ctx.fillStyle = integrityPct === 100 ? '#2dd4a0' : '#f5a524';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`NÚCLEO: ${integrityPct}% | ${totalEnergy} EN`, cx, coreTagY + 11.5);

      // Station bays (damaged bays smoke & spark until repaired!)
      const baySpriteW = isNarrow ? 60 : isDenseRing ? 78 : 132;
      const baySpriteH = isNarrow ? 48 : isDenseRing ? 64 : 106;
      const nextBays: Array<{ bay: OrbitalBay; x: number; y: number; w: number; h: number }> = [];

      orbitalBays.forEach((bay) => {
        const { bx, by } = getBayPos(bay);
        const isHovered = hoveredBayId === bay.id;
        const isBroken = bay.status === 'pending' || bay.status === 'active';
        const isUnpowered = bay.status === 'future' || bay.status === 'locked';
        const waveAccent = getWaveAccentColor(bay.level?.wave);
        const ringColor =
          bay.status === 'completed'
            ? '#2dd4a0'
            : isUnpowered
              ? '#3d4e66'
              : waveAccent;

        // Spawn live smoke & electric sparks on broken uncompleted bays!
        if (isBroken && !reduceMotion && !loopPaused) {
          if (smokeRef.current.length < MAX_SMOKE && Math.random() < 0.14 * 60 * dtSec) {
            smokeRef.current.push({
              x: bx + (Math.random() - 0.5) * 28,
              y: by - 14,
              vx: (Math.random() - 0.5) * 14,
              vy: -24 - Math.random() * 20,
              r: 5 + Math.random() * 5,
              life: 0,
              maxLife: 1.2 + Math.random() * 0.6,
              tint: 'smoke',
            });
          }
          if (sparksRef.current.length < MAX_SPARKS && Math.random() < 0.045 * 60 * dtSec) {
            spawnSparks(
              bx + (Math.random() - 0.5) * 34,
              by + (Math.random() - 0.5) * 18,
              Math.random() < 0.5 ? '#f5a524' : '#f05d5e',
              5,
            );
          }
        }

        // Glow aura
        if (bay.status === 'completed' || isBroken || isHovered) {
          const auraColor =
            bay.status === 'completed'
              ? 'rgba(45, 212, 160, 0.25)'
              : isBroken
                ? hexToRgba(waveAccent, 0.22)
                : 'rgba(155, 176, 201, 0.18)';
          const bayAura = ctx.createRadialGradient(bx, by, 6, bx, by, isNarrow ? 48 : 68);
          bayAura.addColorStop(0, auraColor);
          bayAura.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = bayAura;
          ctx.beginPath();
          ctx.arc(bx, by, isNarrow ? 48 : 68, 0, Math.PI * 2);
          ctx.fill();
        }

        // Docking indicator ring colored by wave (solid emerald when completed, dashed slate when future/locked)
        ctx.save();
        ctx.strokeStyle = hexToRgba(ringColor, isUnpowered ? 0.55 : isHovered ? 0.92 : 0.65);
        ctx.lineWidth = bay.status === 'completed' || bay.status === 'active' ? 1.8 : 1.25;
        if (isUnpowered) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.ellipse(bx, by - 4, baySpriteW * 0.44, baySpriteH * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        ctx.save();
        if (isUnpowered) {
          ctx.globalAlpha = isHovered ? 0.56 : 0.42;
        }
        if (sprites.stationBay) {
          drawContainSprite(ctx, sprites.stationBay, bx, by - 6, baySpriteW, baySpriteH);
        }
        ctx.restore();

        // Flashing emergency beacon on broken bays
        if (isBroken) {
          const blink = reduceMotion ? 0.9 : 0.3 + 0.7 * Math.abs(Math.sin(nowSec * 4.5));
          ctx.fillStyle = `rgba(240, 93, 94, ${blink})`;
          ctx.beginPath();
          ctx.arc(bx + baySpriteW * 0.28, by - baySpriteH * 0.28, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle PRIORIDADE badge above the next recommended pending sector
        if (isBroken && nextPendingLevel?.id === bay.id) {
          const badgeW = 78;
          const badgeH = 18;
          const badgeY = by - baySpriteH * 0.5 - 24;
          drawRoundedRect(ctx, bx - badgeW / 2, badgeY, badgeW, badgeH, 3);
          ctx.fillStyle = '#241c10';
          ctx.fill();
          ctx.strokeStyle = '#f5a524';
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.font = '700 9px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#f5a524';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('PRIORIDADE', bx, badgeY + badgeH / 2 + 0.5);
        }

        // Reticle brackets on active/hover
        if (isHovered || bay.status === 'active') {
          const rw = baySpriteW * 0.52;
          const rh = baySpriteH * 0.44;
          const cLen = 8;
          ctx.strokeStyle = bay.status === 'completed' ? '#66e8be' : '#f5a524';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(bx - rw, by - 6 - rh + cLen);
          ctx.lineTo(bx - rw, by - 6 - rh);
          ctx.lineTo(bx - rw + cLen, by - 6 - rh);
          ctx.moveTo(bx + rw - cLen, by - 6 - rh);
          ctx.lineTo(bx + rw, by - 6 - rh);
          ctx.lineTo(bx + rw, by - 6 - rh + cLen);
          ctx.moveTo(bx - rw, by - 6 + rh - cLen);
          ctx.lineTo(bx - rw, by - 6 + rh);
          ctx.lineTo(bx - rw + cLen, by - 6 + rh);
          ctx.moveTo(bx + rw - cLen, by - 6 + rh);
          ctx.lineTo(bx + rw, by - 6 + rh);
          ctx.lineTo(bx + rw, by - 6 + rh - cLen);
          ctx.stroke();
        }

        // Nameplate
        const compactName = bay.level?.compactLabel ?? bay.sector;
        const plateText =
          bay.status === 'future'
            ? `${bay.code} (Breve)`
            : bay.status === 'locked'
              ? `${bay.code} [BLOQ]`
              : isDenseRing
                ? `${bay.code} ${compactName}`
                : isBroken
                  ? `${bay.code} ${isNarrow ? compactName : bay.sector} [ALERTA]`
                  : `${bay.code} ${isNarrow ? compactName : bay.sector}`;

        ctx.font = isNarrow || isDenseRing
          ? '600 9.5px ui-monospace, Menlo, monospace'
          : '600 10.5px ui-monospace, Menlo, monospace';
        const textW = ctx.measureText(plateText).width;
        const plateW = Math.max(isNarrow ? 76 : isDenseRing ? 88 : 122, textW + 22);
        const plateH = bay.stars > 0 ? 32 : 21;
        const plateX = Math.max(8, Math.min(w - plateW - 8, bx - plateW / 2));
        const plateY = by + (isNarrow ? 20 : isDenseRing ? 26 : 36);

        drawRoundedRect(ctx, plateX, plateY, plateW, plateH, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
        ctx.fill();
        ctx.strokeStyle =
          bay.status === 'completed'
            ? '#2dd4a0'
            : isBroken
              ? waveAccent
              : '#3d4e66';
        ctx.lineWidth = isHovered ? 1.8 : 1.25;
        if (isUnpowered) ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle =
          bay.status === 'completed' ? '#2dd4a0' : isBroken ? waveAccent : '#4a5f7a';
        ctx.beginPath();
        ctx.arc(plateX + 9, plateY + 11, 2.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = bay.status === 'future' ? '#9bb0c9' : '#e8eff7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(plateText, plateX + plateW / 2 + 4, plateY + 11.5);

        if (bay.stars > 0) {
          for (let s = 0; s < 3; s += 1) {
            drawCanvasStar(
              ctx,
              plateX + plateW / 2 + (s - 1) * 13,
              plateY + 25,
              4.5,
              s < bay.stars,
            );
          }
        }

        nextBays.push({
          bay,
          x: Math.min(bx - baySpriteW / 2, plateX),
          y: by - baySpriteH / 2 - 6,
          w: Math.max(baySpriteW, plateW),
          h: plateY + plateH - (by - baySpriteH / 2 - 6),
        });
      });

      bayHitBoxesRef.current = nextBays;
      updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);
    };

    const drawSectorFrame = (nowMs: number, dtSec: number) => {
      const state = renderStateRef.current;
      if (!state) return;
      const {
        activeLevel,
        defaultTableName,
        sprites,
        draftQuery,
        stages,
        validation,
        queryResult,
        tablePreviews,
        acceptedCapsules,
        rejectedCapsules,
        isSwarmMode,
        maxInputRows,
        hasActiveRun,
        isSectorCompleted,
      } = state;
      const w = size.width;
      const h = size.height;
      const isNarrow = w < 460;
      const nowSec = nowMs / 1000;
      const sectorSolvedNow = Boolean(validation?.passed) || isSectorCompleted;

      const elapsed = nowMs - animStartMsRef.current;
      let progress = 0;
      let cycleIdx = 0;
      if (hasActiveRun) {
        if (loopPaused) {
          progress = 0.85;
        } else {
          cycleIdx = Math.floor(elapsed / CONVEYOR_CYCLE_MS);
          progress = (elapsed % CONVEYOR_CYCLE_MS) / CONVEYOR_CYCLE_MS;
        }
      }

      if (cycleIdx !== lastCycleIndexRef.current) {
        lastCycleIndexRef.current = cycleIdx;
        if (cycleIdx > 0 && validation?.passed && !loopPaused) {
          spawnSparks(w - (isNarrow ? 24 : 62) - 36, Math.round(h * 0.56), '#2dd4a0', 9);
        }
      }

      // Micro camera shake on validation victory
      let shakeX = 0;
      let shakeY = 0;
      if (!reduceMotion && nowMs < shakeEndTimeRef.current) {
        const intensity = ((shakeEndTimeRef.current - nowMs) / 180) * 3.2;
        shakeX = (Math.random() - 0.5) * 2 * intensity;
        shakeY = (Math.random() - 0.5) * 2 * intensity;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(shakeX, shakeY);

      // Unique sector architecture & gauge
      const gauge = drawSectorEnvironment(
        ctx,
        activeLevel.id,
        w,
        h,
        nowSec,
        sectorSolvedNow,
        isNarrow,
        reduceMotion,
        sprites,
      );

      // Emergency red-amber ambient vignette while sector is broken!
      if (!sectorSolvedNow) {
        const pulseA = reduceMotion ? 0.14 : 0.08 + 0.1 * Math.abs(Math.sin(nowSec * 2.8));
        const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, `rgba(240, 93, 94, ${pulseA})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }

      // Top-right Live Environmental Gauge (measured dynamically so text never overflows)
      const gaugeText = `${gauge.gaugeTitle}: ${gauge.gaugeValue}`;
      ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
      const gW = Math.min(w - 28, Math.max(132, Math.ceil(ctx.measureText(gaugeText).width) + 22));
      const gColor =
        gauge.gaugeTone === 'ok' ? '#2dd4a0' : gauge.gaugeTone === 'err' ? '#f05d5e' : '#f5a524';
      drawRoundedRect(ctx, w - gW - 14, 10, gW, 24, 4);
      ctx.fillStyle = 'rgba(11, 15, 20, 0.9)';
      ctx.fill();
      ctx.strokeStyle = gColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = gColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gaugeText, w - gW / 2 - 14, 22.5);

      // Top-left Sector nameplate (capped so it never overlaps the gauge)
      const sectorText = `S${String(activeLevel.order).padStart(2, '0')} ${activeLevel.sector.toUpperCase()} // ${sectorSolvedNow ? 'ONLINE' : 'EM CRISE'
        }`;
      const maxNameW = Math.max(110, w - gW - 38);
      ctx.font = '700 10px ui-monospace, Menlo, monospace';
      const nameW = Math.min(maxNameW, Math.ceil(ctx.measureText(sectorText).width) + 18);
      drawRoundedRect(ctx, 14, 10, nameW, 24, 4);
      ctx.fillStyle = 'rgba(11, 15, 20, 0.88)';
      ctx.fill();
      ctx.strokeStyle = sectorSolvedNow ? '#1d4c3e' : '#5a2a31';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = sectorSolvedNow ? '#2dd4a0' : '#f05d5e';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(sectorText, 22, 22.5, Math.max(60, nameW - 16));

      const isDockingArchetype = activeLevel.sceneArchetype === 'docking-bays';
      const isMutationArchetype = activeLevel.sceneArchetype === 'mutation-rack';
      const isJoinArchetype = activeLevel.sceneArchetype === 'join-chamber';
      const isFusionArchetype = activeLevel.sceneArchetype === 'fusion-reactor';
      const nextHitBoxes: HitBox[] = [];

      if (isFusionArchetype) {
        // Archetype #4: REATOR / PRENSA DE FUSÃO (GROUP BY / HAVING / CTE / AVG)
        const upperDraft = draftQuery.toUpperCase();
        const hasAggClause =
          /\bGROUP\s+BY\b/.test(upperDraft) ||
          /\bHAVING\b/.test(upperDraft) ||
          /\bAVG\s*\(/.test(upperDraft) ||
          /\bWITH\b/.test(upperDraft);

        const topY = 54;
        const bottomY = h - 58;
        const stageH = Math.max(160, bottomY - topY);
        const midY = h * 0.52;
        const leftX = isNarrow ? 58 : 88;
        const hubX = w * 0.44;
        const rightX = w - (isNarrow ? 136 : 184);
        const blockW = isNarrow ? 116 : 160;
        const pipeAccentIn = hasAggClause || hasActiveRun ? '#f5a524' : '#31445c';
        const pipeAccentOut = validation?.passed
          ? '#2dd4a0'
          : hasActiveRun
            ? '#f05d5e'
            : hasAggClause
              ? '#f5a524'
              : '#31445c';
        const pipePhase = loopPaused ? 0.35 : (nowSec * 0.55) % 1;

        const previewTable = tablePreviews[0];
        const inputRows: Record<string, unknown>[] = previewTable
          ? previewTable.rows.map((arr) => {
            const obj: Record<string, unknown> = {};
            previewTable.columns.forEach((col, ci) => {
              obj[col] = arr[ci];
            });
            return obj;
          })
          : [];

        // Output rows prepared early so feeder pipes can terminate at capacitor terminals
        const outRows = hasActiveRun && queryResult ? queryResult.rows.slice(0, 5) : [];
        const blockH =
          outRows.length > 0
            ? Math.min(48, Math.max(36, Math.floor((stageH - 20) / outRows.length) - 8))
            : 52;
        const totalOutH =
          outRows.length > 0 ? outRows.length * blockH + (outRows.length - 1) * 8 : blockH;
        const outStartY = midY - totalOutH / 2;

        // Anchored octagonal floor pad under the Fusion Reactor aligned with reactor-chamber-bg pit (44%, 52%)
        const reactorAccent = validation?.passed ? '#2dd4a0' : hasAggClause ? '#f5a524' : '#f05d5e';
        drawMachineFloorPad(
          ctx,
          hubX,
          midY + 6,
          isNarrow ? 98 : 132,
          isNarrow ? 64 : 84,
          reactorAccent,
          validation?.passed ? 0.28 : hasAggClause ? 0.24 : 0.18,
        );

        // 2.5D conduits: incoming units -> Fusion Reactor -> capacitor bus
        drawPipeConduit25D(
          ctx,
          leftX + 44,
          midY,
          hubX - (isNarrow ? 34 : 46),
          midY,
          undefined,
          undefined,
          pipeAccentIn,
          pipePhase,
          reduceMotion || loopPaused,
        );
        drawPipeConduit25D(
          ctx,
          hubX + (isNarrow ? 34 : 46),
          midY,
          rightX - 10,
          midY,
          undefined,
          undefined,
          pipeAccentOut,
          pipePhase + 0.25,
          reduceMotion || loopPaused,
        );

        // Branching bus stubs connecting main conduit to each capacitor bank terminal
        if (outRows.length > 0) {
          outRows.forEach((_, idx) => {
            const by = outStartY + idx * (blockH + 8);
            const termY = by + blockH / 2;
            const branchX = rightX - 14;
            ctx.save();
            ctx.strokeStyle = 'rgba(0,0,0,0.42)';
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.moveTo(branchX, midY + 2);
            ctx.lineTo(branchX, termY + 2);
            ctx.lineTo(rightX, termY + 2);
            ctx.stroke();

            ctx.strokeStyle = '#1d2938';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(branchX, midY);
            ctx.lineTo(branchX, termY);
            ctx.lineTo(rightX, termY);
            ctx.stroke();

            ctx.strokeStyle = pipeAccentOut;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(branchX, midY);
            ctx.lineTo(branchX, termY);
            ctx.lineTo(rightX, termY);
            ctx.stroke();
            ctx.restore();
          });
        }

        // Left incoming column plaque (clickable to inspect Entrada)
        const srcPlaqueW = Math.min(126, isNarrow ? 94 : 126);
        drawRoundedRect(ctx, leftX - srcPlaqueW / 2, topY + 2, srcPlaqueW, 24, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#58b4e6';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.font = '700 9px ui-monospace, Menlo, monospace';
        ctx.fillStyle = '#58b4e6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${defaultTableName} (${inputRows.length})`, leftX, topY + 14.5, srcPlaqueW - 10);
        nextHitBoxes.push({
          x: leftX - srcPlaqueW / 2,
          y: topY,
          w: srcPlaqueW,
          h: stageH,
          title: `Entradas: ${defaultTableName}`,
          subtitle: 'Clique para inspecionar as unidades na aba Entrada.',
          details: [`Total de registros: ${inputRows.length}`],
          tone: 'neutral',
          action: 'inspect-silo',
        });

        // 2.5D mini energy unit cartridges stacked on the left
        const shownIn = inputRows.slice(0, 6);
        const inGap = Math.max(25, Math.floor((stageH - 46) / Math.max(1, shownIn.length)));
        shownIn.forEach((row, idx) => {
          const uy = topY + 42 + idx * inGap;
          const isGroupBy = activeLevel.id === 'core-groupby';
          const lbl = isGroupBy
            ? `${String(row.equip_name ?? getRowShortLabel(row)).slice(0, 8)} (${String(row.sector ?? '')})`
            : `${String(row.unit_name ?? getRowShortLabel(row)).slice(0, 10)} ${Number(row.power_kw ?? 0)}`;
          drawDataCapsule25D(
            ctx,
            leftX,
            uy,
            isNarrow ? 84 : 96,
            20,
            lbl,
            '#58b4e6',
            'rgba(16, 26, 38, 0.94)',
            false,
          );
        });

        // Center Fusion Reactor Hub
        const pulseR = reduceMotion ? 44 : 42 + 4 * Math.sin(nowSec * (hasActiveRun ? 5 : 2.5));
        const rHalo = ctx.createRadialGradient(hubX, midY, 6, hubX, midY, pulseR + 18);
        rHalo.addColorStop(
          0,
          validation?.passed
            ? 'rgba(45, 212, 160, 0.36)'
            : hasAggClause
              ? 'rgba(245, 165, 36, 0.3)'
              : 'rgba(240, 93, 94, 0.24)',
        );
        rHalo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rHalo;
        ctx.beginPath();
        ctx.arc(hubX, midY, pulseR + 18, 0, Math.PI * 2);
        ctx.fill();

        const reactorSprite = sprites.machineReactor ?? sprites.machineCore;
        if (reactorSprite) {
          drawContainSprite(ctx, reactorSprite, hubX, midY - 10, isNarrow ? 76 : 108, isNarrow ? 92 : 124);
        }
        drawRoundedRect(ctx, hubX - 66, midY + 56, 132, 24, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = reactorAccent;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
        ctx.fillStyle = validation?.passed ? '#2dd4a0' : '#f5a524';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          activeLevel.id === 'core-groupby'
            ? 'AGRUPAR POR SETOR'
            : activeLevel.id === 'core-09'
              ? 'LIMITE > 500 kW'
              : 'ACIMA DA MÉDIA',
          hubX,
          midY + 68.5,
        );

        // Right 2.5D Capacitor Banks with terminals, lower extrusion & segmented charge cells
        if (outRows.length === 0) {
          drawRoundedRect(ctx, rightX, midY - 26 + 4, blockW, 52, 5);
          ctx.fillStyle = 'rgba(0,0,0,0.46)';
          ctx.fill();
          drawRoundedRect(ctx, rightX, midY - 26, blockW, 52, 5);
          ctx.fillStyle = 'rgba(11, 15, 20, 0.88)';
          ctx.fill();
          ctx.strokeStyle = '#3b4e68';
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.25;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '600 9.5px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#9bb0c9';
          ctx.textAlign = 'center';
          ctx.fillText('AGUARDANDO SQL', rightX + blockW / 2, midY + 0.5);
        } else {
          const maxVal = Math.max(
            1,
            ...outRows.map((row) => getLastNumericValue(row) ?? 0),
          );

          outRows.forEach((row, idx) => {
            const by = outStartY + idx * (blockH + 8);
            const vals = Object.values(row);
            const nameLbl = String(vals[0] ?? getRowShortLabel(row));
            const numVal = getLastNumericValue(row) ?? Number.NaN;
            const barPct = maxVal > 0 && !Number.isNaN(numVal) ? Math.min(1, numVal / maxVal) : 0.4;
            const bColor = validation?.passed ? '#2dd4a0' : '#f5a524';
            const fillTop = validation?.passed ? '#14332b' : '#291f14';
            const fillBot = validation?.passed ? '#0b1c17' : '#16110b';

            ctx.save();
            // Cast floor shadow
            drawChamferRectPath(ctx, rightX + 1, by + 5, blockW, blockH, 5);
            ctx.fillStyle = 'rgba(0,0,0,0.48)';
            ctx.fill();

            // Lower 3D metallic extrusion
            drawChamferRectPath(ctx, rightX, by + 3.5, blockW, blockH, 5);
            ctx.fillStyle = '#070a0f';
            ctx.fill();

            // Metallic left terminal lug attached to the bus
            ctx.fillStyle = '#3e546e';
            ctx.fillRect(rightX - 6, by + blockH / 2 - 5, 7, 10);
            ctx.fillStyle = '#6f8fb3';
            ctx.fillRect(rightX - 6, by + blockH / 2 - 5, 7, 2.5);
            ctx.fillStyle = bColor;
            ctx.fillRect(rightX - 2, by + blockH / 2 - 2, 2.5, 4);

            // Capacitor bank housing body
            const capGrad = ctx.createLinearGradient(0, by, 0, by + blockH);
            capGrad.addColorStop(0, fillTop);
            capGrad.addColorStop(1, fillBot);
            drawChamferRectPath(ctx, rightX, by, blockW, blockH, 5);
            ctx.fillStyle = capGrad;
            ctx.fill();

            // Upper specular bevel strip
            ctx.fillStyle = 'rgba(255,255,255,0.12)';
            ctx.fillRect(rightX + 6, by + 1.5, blockW - 12, 2.4);

            ctx.strokeStyle = bColor;
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // Segmented luminous charge cells bar
            const cellCount = 10;
            const barX = rightX + 8;
            const barY = by + blockH - 12;
            const totalBarW = blockW - 16;
            const cellGap = 2.5;
            const cellW = (totalBarW - cellGap * (cellCount - 1)) / cellCount;
            const activeCells = Math.max(1, Math.round(barPct * cellCount));
            for (let c = 0; c < cellCount; c += 1) {
              const cxCell = barX + c * (cellW + cellGap);
              const lit = c < activeCells;
              ctx.fillStyle = lit ? bColor : 'rgba(255,255,255,0.08)';
              ctx.fillRect(cxCell, barY, cellW, 6);
              if (lit) {
                ctx.fillStyle = 'rgba(255,255,255,0.28)';
                ctx.fillRect(cxCell, barY, cellW, 1.8);
              }
            }

            // Text readout + terminal LED
            ctx.font = '700 10px ui-monospace, Menlo, monospace';
            ctx.fillStyle = '#e8eff7';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(nameLbl, rightX + 9, by + 13, blockW - 58);
            const unitSuffix = activeLevel.id === 'core-groupby' ? ' unid.' : ' kW';
            ctx.fillStyle = bColor;
            ctx.textAlign = 'right';
            ctx.fillText(
              Number.isNaN(numVal) ? '' : `${numVal}${unitSuffix}`,
              rightX + blockW - 9,
              by + 13,
            );
            ctx.restore();

            nextHitBoxes.push({
              x: rightX,
              y: by,
              w: blockW,
              h: blockH,
              title: `${nameLbl}: ${Number.isNaN(numVal) ? '' : `${numVal}${unitSuffix}`}`,
              subtitle: validation?.passed
                ? activeLevel.id === 'core-groupby'
                  ? 'Equipamentos contabilizados.'
                  : 'Energia estabilizada.'
                : 'Verifique o agrupamento ou filtro.',
              details: formatRowDetails(row),
              tone: validation?.passed ? 'ok' : 'neutral',
              rowKey: getRowShortLabel(row),
            });
          });
        }

        if (hasActiveRun && validation?.passed && successBurstNonceRef.current !== runNonce) {
          successBurstNonceRef.current = runNonce;
          spawnSparks(hubX, midY, '#2dd4a0', 22);
          if (!reduceMotion) shakeEndTimeRef.current = nowMs + 180;
        }
        if (hasActiveRun && validation && !validation.passed && errorBurstNonceRef.current !== runNonce) {
          errorBurstNonceRef.current = runNonce;
          spawnSparks(hubX, midY, '#f05d5e', 18);
          if (!reduceMotion) {
            shakeEndTimeRef.current = nowMs + 160;
            errorFlashEndRef.current = nowMs + 480;
          }
        }
        if (!reduceMotion && nowMs < errorFlashEndRef.current) {
          const tLeft = (errorFlashEndRef.current - nowMs) / 480;
          ctx.fillStyle = `rgba(240, 93, 94, ${tLeft * 0.22})`;
          ctx.fillRect(0, 0, w, h);
        }
        drawHighlightedHitBoxes(ctx, nextHitBoxes, state.highlightedRowKey);
        updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);
        ctx.restore();
        hitBoxesRef.current = nextHitBoxes;
        return;
      }

      if (isMutationArchetype) {
        // Archetype #5: GRADE DE RACKS (INSERT / UPDATE / DELETE + no-WHERE siren!)
        const topY = 52;
        const isInsertMode = activeLevel.id === 'core-insert';
        const isUpdateMode = activeLevel.id === 'core-update';
        const previewTable = tablePreviews[0];
        const previewObjects: Record<string, unknown>[] = previewTable
          ? previewTable.rows.map((rowArr) => {
            const obj: Record<string, unknown> = {};
            previewTable.columns.forEach((col, ci) => {
              obj[col] = rowArr[ci];
            });
            return obj;
          })
          : [];
        const getRowKey = (r: Record<string, unknown>): string =>
          String(r.id ?? r.beacon_code ?? r.code ?? r.valve_code ?? getRowShortLabel(r));

        const baseRows =
          !isInsertMode && hasActiveRun && stages[0]?.sampleRows.length
            ? stages[0].sampleRows
            : previewObjects;
        const survivingRows =
          hasActiveRun && queryResult && !queryResult.dmlUnsafeAllRows
            ? queryResult.rows
            : baseRows;
        const survivingIds = new Set(survivingRows.map((r) => getRowKey(r)));
        const baseIds = new Set(previewObjects.map((r) => getRowKey(r)));
        const isUnsafeAll = Boolean(hasActiveRun && queryResult?.dmlUnsafeAllRows);

        // For INSERT mode: combine existing preview rows + any newly inserted rows from queryResult
        const insertedKeys = new Set<string>();
        let mergedRows: Record<string, unknown>[] = baseRows;
        if (isInsertMode) {
          mergedRows = [...previewObjects];
          if (hasActiveRun && queryResult && !queryResult.dmlUnsafeAllRows) {
            queryResult.rows.forEach((r) => {
              const k = getRowKey(r);
              if (!baseIds.has(k)) {
                insertedKeys.add(k);
                mergedRows.push(r);
              }
            });
          }
        }

        // Header plaque (click to inspect silo)
        const headerW = Math.min(w - 32, 248);
        const headerX = (w - headerW) / 2;
        drawRoundedRect(ctx, headerX, topY, headerW, 24, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
        ctx.fill();
        ctx.strokeStyle = isUnsafeAll ? '#f05d5e' : sectorSolvedNow ? '#2dd4a0' : '#f5a524';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
        ctx.fillStyle = isUnsafeAll ? '#f05d5e' : '#e8eff7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          isUnsafeAll ? 'ALERTA: AUTO-ROLLBACK ATIVO' : `RACK ${defaultTableName} | ver dados`,
          w / 2,
          topY + 12.5,
        );
        nextHitBoxes.push({
          x: headerX,
          y: topY,
          w: headerW,
          h: 24,
          title: `Rack ${defaultTableName}`,
          subtitle: 'Clique para inspecionar todos os registros na aba Entrada.',
          details: [`Slots exibidos: ${mergedRows.length}`],
          tone: 'neutral',
          action: 'inspect-silo',
        });

        // 2x3 (or up to 3x3 for INSERT) 2.5D Server Rack Chassis + Extractable Cartridges
        const cols = isNarrow ? 2 : 3;
        const displayRows = isInsertMode ? mergedRows.slice(0, 9) : mergedRows.slice(0, 6);
        const gridGap = 12;
        const gridPadX = isNarrow ? 24 : 44;
        const gridW = Math.max(200, w - gridPadX * 2);
        const cardW = Math.floor((gridW - gridGap * (cols - 1)) / cols);
        const startY = topY + 46;
        const rows = Math.ceil(Math.max(1, displayRows.length) / cols);
        const maxGridBottom = h - 124;
        const availGridH = maxGridBottom - startY - gridGap * Math.max(0, rows - 1);
        const cardH = Math.min(82, Math.max(40, Math.floor(availGridH / rows)));
        const suckP = isUnsafeAll && !loopPaused ? Math.min(1, (elapsed % 2200) / 1100) : isUnsafeAll ? 0.5 : 0;

        // Surrounding 2.5D metallic server rack cabinet
        const chassisPadX = isNarrow ? 12 : 16;
        const chassisPadTop = 18;
        const chassisPadBot = 14;
        const chX = gridPadX - chassisPadX;
        const chY = startY - chassisPadTop;
        const chW = gridW + chassisPadX * 2;
        const chH = rows * cardH + Math.max(0, rows - 1) * gridGap + chassisPadTop + chassisPadBot;

        ctx.save();
        // Cabinet floor shadow
        drawChamferRectPath(ctx, chX + 2, chY + 8, chW, chH, 8);
        ctx.fillStyle = 'rgba(0,0,0,0.58)';
        ctx.fill();
        // Lower extruded base
        drawChamferRectPath(ctx, chX, chY + 5, chW, chH, 8);
        ctx.fillStyle = '#070a0f';
        ctx.fill();
        // Main cabinet frame
        const chGrad = ctx.createLinearGradient(0, chY, 0, chY + chH);
        chGrad.addColorStop(0, '#182230');
        chGrad.addColorStop(0.18, '#121a24');
        chGrad.addColorStop(1, '#0b1017');
        drawChamferRectPath(ctx, chX, chY, chW, chH, 8);
        ctx.fillStyle = chGrad;
        ctx.fill();
        ctx.strokeStyle = isUnsafeAll ? '#f05d5e' : '#2e4056';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Dark inner bay recess
        ctx.fillStyle = '#080c12';
        ctx.fillRect(gridPadX - 6, startY - 4, gridW + 12, rows * cardH + Math.max(0, rows - 1) * gridGap + 8);
        ctx.strokeStyle = '#1d2a3a';
        ctx.lineWidth = 1;
        ctx.strokeRect(gridPadX - 6, startY - 4, gridW + 12, rows * cardH + Math.max(0, rows - 1) * gridGap + 8);

        // Vertical side rack rails with bolts
        [chX + 3, chX + chW - 8].forEach((railX) => {
          ctx.fillStyle = '#202e40';
          ctx.fillRect(railX, chY + 14, 5, chH - 28);
          for (let ry = chY + 20; ry < chY + chH - 18; ry += 26) {
            ctx.fillStyle = '#4f6885';
            ctx.fillRect(railX + 1.5, ry, 2, 2);
          }
        });

        // Top cabling strip & discrete telemetry LEDs
        ctx.fillStyle = '#1f2e40';
        ctx.fillRect(chX + 20, chY + 5, chW - 40, 6);
        for (let l = 0; l < 6; l += 1) {
          const lx = chX + 28 + l * 14;
          const ledBlink = reduceMotion ? 1 : 0.45 + 0.55 * Math.abs(Math.sin(nowSec * 3.1 + l * 0.9));
          ctx.fillStyle = isUnsafeAll
            ? `rgba(240, 93, 94, ${ledBlink})`
            : l % 3 === 0
              ? `rgba(45, 212, 160, ${ledBlink})`
              : `rgba(88, 180, 230, ${0.45 * ledBlink})`;
          ctx.beginPath();
          ctx.arc(lx, chY + 8, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        drawBolt(ctx, chX + 11, chY + 9, 1.9);
        drawBolt(ctx, chX + chW - 11, chY + 9, 1.9);
        drawBolt(ctx, chX + 11, chY + chH - 9, 1.9);
        drawBolt(ctx, chX + chW - 11, chY + chH - 9, 1.9);
        ctx.restore();

        displayRows.forEach((row, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const baseX = gridPadX + c * (cardW + gridGap);
          const baseY = startY + r * (cardH + gridGap);
          const key = getRowKey(row);
          const isInserted = isInsertMode && insertedKeys.has(key);
          const updatedRow = survivingRows.find((sr) => getRowKey(sr) === key);
          const removed =
            !isUpdateMode && !isInsertMode && hasActiveRun && !isUnsafeAll && !survivingIds.has(key);
          const isResolved = row.resolved === true;
          const isCriticalValve = row.status === 'CRITICO';
          const wasCalibrated =
            isUpdateMode &&
            hasActiveRun &&
            !isUnsafeAll &&
            updatedRow !== undefined &&
            Number(updatedRow.pressure_kpa) !== Number(row.pressure_kpa);
          const label = isUpdateMode
            ? String(row.valve_code ?? getRowShortLabel(row))
            : isInsertMode
              ? String(row.beacon_code ?? row.code ?? row.name ?? getRowShortLabel(row))
              : String(row.code ?? getRowShortLabel(row));
          const sev = String(row.severity ?? row.sector ?? row.status ?? '');
          const shownPressure =
            isUpdateMode && updatedRow
              ? String(updatedRow.pressure_kpa ?? row.pressure_kpa ?? '')
              : String(row.pressure_kpa ?? '');

          // Suction effect when DELETE/UPDATE executed without WHERE
          const cx = isUnsafeAll
            ? baseX + cardW / 2 + (w / 2 - (baseX + cardW / 2)) * suckP * 0.72
            : baseX + cardW / 2;
          const cy = isUnsafeAll
            ? baseY + cardH / 2 + (h - 70 - (baseY + cardH / 2)) * suckP * 0.78
            : baseY + cardH / 2;
          const scale = isUnsafeAll ? Math.max(0.45, 1 - suckP * 0.45) : 1;
          const accent = isUnsafeAll
            ? '#f05d5e'
            : removed
              ? '#4b5c73'
              : isInsertMode
                ? isInserted
                  ? '#2dd4a0'
                  : '#4d627d'
                : isUpdateMode
                  ? wasCalibrated
                    ? '#2dd4a0'
                    : isCriticalValve
                      ? '#f05d5e'
                      : '#5a6e87'
                  : isResolved
                    ? '#6c7c92'
                    : validation?.passed
                      ? '#2dd4a0'
                      : '#f5a524';
          const fillHex = isUnsafeAll
            ? 'rgba(62, 16, 20, 0.96)'
            : removed
              ? 'rgba(18, 22, 28, 0.85)'
              : isInsertMode
                ? isInserted
                  ? 'rgba(14, 44, 34, 0.96)'
                  : 'rgba(20, 27, 36, 0.94)'
                : isUpdateMode
                  ? wasCalibrated
                    ? 'rgba(14, 36, 29, 0.96)'
                    : isCriticalValve
                      ? 'rgba(42, 20, 18, 0.96)'
                      : 'rgba(22, 28, 36, 0.94)'
                  : isResolved
                    ? 'rgba(26, 30, 38, 0.94)'
                    : validation?.passed
                      ? 'rgba(14, 36, 29, 0.96)'
                      : 'rgba(38, 20, 18, 0.96)';

          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(scale, scale);
          if (removed) ctx.globalAlpha = 0.45;
          if (isInserted) {
            const pulseGlow = reduceMotion ? 0.25 : 0.16 + 0.16 * Math.abs(Math.sin(nowSec * 4));
            ctx.fillStyle = `rgba(45, 212, 160, ${pulseGlow})`;
            drawRoundedRect(ctx, -cardW / 2 - 4, -cardH / 2 - 4, cardW + 8, cardH + 8, 7);
            ctx.fill();
          }

          // Extractable 2.5D hardware cartridge shadow & lower extrusion
          drawRoundedRect(ctx, -cardW / 2 + 1, -cardH / 2 + 4.5, cardW, cardH, 5);
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.fill();
          drawRoundedRect(ctx, -cardW / 2, -cardH / 2 + 3.5, cardW, cardH, 5);
          ctx.fillStyle = '#070a0f';
          ctx.fill();

          // Cartridge faceplate
          drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 5);
          ctx.fillStyle = fillHex;
          ctx.fill();

          // Top chamfer highlight
          ctx.fillStyle = 'rgba(255,255,255,0.11)';
          ctx.fillRect(-cardW / 2 + 6, -cardH / 2 + 1.5, cardW - 12, 2.2);

          // Outer border
          ctx.strokeStyle = accent;
          ctx.lineWidth = isInserted ? 2.1 : 1.5;
          if (removed) ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          // Side metallic extraction handle (right side)
          ctx.fillStyle = '#384c63';
          ctx.fillRect(cardW / 2 - 8, -cardH * 0.24, 3.5, cardH * 0.48);
          ctx.fillStyle = '#6886a8';
          ctx.fillRect(cardW / 2 - 8, -cardH * 0.24, 1.5, cardH * 0.48);

          // Circular status LED (left top)
          const ledX = -cardW / 2 + 10;
          const ledY = -cardH / 2 + 10;
          ctx.fillStyle = hexToRgba(accent, 0.35);
          ctx.beginPath();
          ctx.arc(ledX, ledY, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(ledX, ledY, 2.3, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = '700 11px ui-monospace, Menlo, monospace';
          ctx.fillStyle = removed ? '#8da0b8' : isInserted ? '#b8f7e2' : '#e8eff7';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, 0, -9, cardW - 26);

          ctx.font = '600 9.5px ui-monospace, Menlo, monospace';
          const statusTxt = isUnsafeAll
            ? 'SUGADO!'
            : isInsertMode
              ? isInserted
                ? 'INSERIDA!'
                : sev
                  ? `${sev} | EXISTENTE`
                  : 'EXISTENTE'
              : isUpdateMode
                ? wasCalibrated
                  ? `${shownPressure} kPa | CALIBRADA`
                  : `${shownPressure} kPa | ${String(row.status ?? '')}`
                : removed
                  ? 'REMOVIDO'
                  : isResolved
                    ? `${sev} | RESOLVIDO`
                    : `${sev} | ATIVO`;
          ctx.fillStyle = isUnsafeAll
            ? '#f05d5e'
            : isInsertMode
              ? isInserted
                ? '#2dd4a0'
                : '#9bb0c9'
              : isUpdateMode
                ? wasCalibrated
                  ? '#2dd4a0'
                  : isCriticalValve
                    ? '#f5a524'
                    : '#9bb0c9'
                : removed
                  ? '#9bb0c9'
                  : isResolved
                    ? '#9bb0c9'
                    : validation?.passed
                      ? '#2dd4a0'
                      : '#f5a524';
          ctx.fillText(statusTxt, 0, 10, cardW - 22);
          ctx.restore();

          nextHitBoxes.push({
            x: baseX,
            y: baseY,
            w: cardW,
            h: cardH,
            title: `Slot ${label}`,
            subtitle: isUnsafeAll
              ? 'Quase alterado sem WHERE! Auto-rollback ativo.'
              : isInsertMode
                ? isInserted
                  ? 'Nova linha inserida pelo seu INSERT INTO.'
                  : 'Registro existente na tabela antes da inserção.'
                : isUpdateMode
                  ? wasCalibrated
                    ? 'Válvula recalibrada pelo UPDATE.'
                    : isCriticalValve
                      ? 'Válvula crítica aguardando recalibração.'
                      : 'Válvula normal (não deve mudar).'
                  : removed
                    ? 'Removido pela consulta DELETE.'
                    : isResolved
                      ? 'Alerta antigo já resolvido.'
                      : 'Alerta ativo que deve permanecer.',
            details: formatRowDetails(updatedRow ?? row),
            tone: isUnsafeAll
              ? 'rejected'
              : isInsertMode
                ? isInserted
                  ? 'ok'
                  : 'neutral'
                : isUpdateMode
                  ? wasCalibrated
                    ? 'ok'
                    : isCriticalValve
                      ? 'ghost'
                      : 'neutral'
                  : removed
                    ? 'neutral'
                    : isResolved
                      ? 'ghost'
                      : 'ok',
            rowKey: getRowShortLabel(updatedRow ?? row),
          });
        });

        // Patrolling repair drone in mutation-rack room
        const droneSize = isNarrow ? 44 : 58;
        if (!isUnsafeAll) {
          const droneY = Math.min(h - 80, startY + rows * (cardH + gridGap) + 22);
          const droneAmp = isNarrow ? 54 : Math.min(130, w * 0.18);
          const droneTargetY = startY + rows * (cardH + gridGap) - gridGap - 4;
          drawRepairDrone(
            ctx,
            sprites.repairDrone,
            w * 0.5,
            droneY,
            w * 0.5 + (reduceMotion || loopPaused ? 0 : Math.sin(nowSec * 1.45) * droneAmp),
            Math.max(startY + 12, droneTargetY),
            sectorSolvedNow,
            reduceMotion,
            loopPaused,
            nowSec,
            droneAmp,
            droneSize,
          );
        } else if (!isNarrow) {
          drawRepairDrone(
            ctx,
            sprites.repairDrone,
            w - 64,
            topY + 18,
            w - 92,
            startY + 8,
            false,
            reduceMotion,
            loopPaused,
            nowSec,
            10,
            46,
          );
        }

        // Siren strobe & centered rollback banner when unsafe DML runs
        if (isUnsafeAll) {
          const strobe = reduceMotion ? 0.24 : 0.12 + 0.18 * Math.abs(Math.sin(nowSec * 14));
          ctx.fillStyle = `rgba(240, 93, 94, ${strobe})`;
          ctx.fillRect(0, 0, w, h);

          const bannerW = Math.min(w - 32, 390);
          const bannerH = 44;
          const bx = (w - bannerW) / 2;
          const by = h - 110;
          drawRoundedRect(ctx, bx, by, bannerW, bannerH, 6);
          ctx.fillStyle = 'rgba(40, 10, 14, 0.96)';
          ctx.fill();
          ctx.strokeStyle = '#f05d5e';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.font = '700 11px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#f05d5e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('SIRENE! DELETE/UPDATE SEM WHERE', w / 2, by + 15);
          ctx.font = '500 10px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#e8eff7';
          ctx.fillText('Auto-rollback protegeu a estação. Adicione WHERE.', w / 2, by + 31);
        }

        if (hasActiveRun && validation?.passed && successBurstNonceRef.current !== runNonce) {
          successBurstNonceRef.current = runNonce;
          spawnSparks(w / 2, h * 0.45, '#2dd4a0', 22);
          if (!reduceMotion) shakeEndTimeRef.current = nowMs + 180;
        }
        if (hasActiveRun && validation && !validation.passed && errorBurstNonceRef.current !== runNonce) {
          errorBurstNonceRef.current = runNonce;
          spawnSparks(w / 2, h * 0.45, '#f05d5e', 18);
          if (!reduceMotion) {
            shakeEndTimeRef.current = nowMs + 220;
            errorFlashEndRef.current = nowMs + 520;
          }
        }
        drawHighlightedHitBoxes(ctx, nextHitBoxes, state.highlightedRowKey);
        updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);
        ctx.restore();
        hitBoxesRef.current = nextHitBoxes;
        return;
      }

      if (isJoinArchetype) {
        // Archetype #3: CONVERGÊNCIA EM Y (INNER JOIN / LEFT JOIN)
        const upperDraft = draftQuery.toUpperCase();
        const hasJoinTyped = /\bJOIN\b/.test(upperDraft);
        const leftTable = activeLevel.schemas[0]?.name ?? 'origem_a';
        const rightTable = activeLevel.schemas[1]?.name ?? 'origem_b';
        const midY = h * 0.5;
        const topYPos = midY - Math.min(92, h * 0.21);
        const botYPos = midY + Math.min(92, h * 0.21);
        const leftX = isNarrow ? 58 : 88;
        const hubX = w * 0.48;
        const outX = w - (isNarrow ? 64 : 96);

        // Y-shaped 2.5D converging conduits
        const inAccent = hasJoinTyped || hasActiveRun ? '#f5a524' : '#31445c';
        const outAccent = validation?.passed
          ? '#2dd4a0'
          : hasActiveRun
            ? '#f05d5e'
            : hasJoinTyped
              ? '#f5a524'
              : '#31445c';
        const pipePhase = loopPaused ? 0.35 : (nowSec * 0.55) % 1;

        // Floor anchor pads under both source silos, central JOIN chamber & SELECT receiver
        drawMachineFloorPad(ctx, leftX, topYPos + 14, isNarrow ? 70 : 90, isNarrow ? 42 : 52, '#58b4e6', 0.16);
        drawMachineFloorPad(ctx, leftX, botYPos + 14, isNarrow ? 70 : 90, isNarrow ? 42 : 52, '#2dd4a0', 0.16);
        drawMachineFloorPad(
          ctx,
          hubX,
          midY + 14,
          isNarrow ? 94 : 126,
          isNarrow ? 54 : 68,
          inAccent,
          hasJoinTyped || hasActiveRun ? 0.24 : 0.1,
        );
        drawMachineFloorPad(
          ctx,
          outX,
          midY + 14,
          isNarrow ? 76 : 98,
          isNarrow ? 46 : 56,
          validation?.passed ? '#2dd4a0' : '#f05d5e',
          validation?.passed ? 0.28 : 0.18,
        );

        drawPipeConduit25D(
          ctx,
          leftX + 18,
          topYPos,
          hubX - 24,
          midY,
          hubX - 50,
          topYPos,
          inAccent,
          pipePhase,
          reduceMotion || loopPaused,
        );
        drawPipeConduit25D(
          ctx,
          leftX + 18,
          botYPos,
          hubX - 24,
          midY,
          hubX - 50,
          botYPos,
          inAccent,
          pipePhase + 0.18,
          reduceMotion || loopPaused,
        );
        drawPipeConduit25D(
          ctx,
          hubX + 24,
          midY,
          outX - 18,
          midY,
          undefined,
          undefined,
          outAccent,
          pipePhase + 0.35,
          reduceMotion || loopPaused,
        );

        // Source silos on the left (clickable to inspect Entrada)
        [
          { name: leftTable, y: topYPos, color: '#58b4e6' },
          { name: rightTable, y: botYPos, color: '#2dd4a0' },
        ].forEach((src) => {
          if (sprites.machineSilo) {
            drawContainSprite(ctx, sprites.machineSilo, leftX, src.y - 6, isNarrow ? 54 : 74, isNarrow ? 54 : 74);
          }
          ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
          const pw = Math.max(88, Math.ceil(ctx.measureText(src.name).width) + 22);
          drawRoundedRect(ctx, leftX - pw / 2, src.y + 26, pw, 22, 4);
          ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
          ctx.fill();
          ctx.strokeStyle = src.color;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.fillStyle = src.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(src.name, leftX, src.y + 37.5);
          nextHitBoxes.push({
            x: leftX - pw / 2,
            y: src.y - 38,
            w: pw,
            h: 88,
            title: `Silo ${src.name}`,
            subtitle: 'Clique para inspecionar as colunas na aba Entrada.',
            details: ['Chave usada para cruzar os dados no JOIN.'],
            tone: 'neutral',
            action: 'inspect-silo',
          });
        });

        // Central JOIN chamber
        const joinSprite = sprites.machineJoin ?? sprites.machineGate;
        if (joinSprite) {
          drawContainSprite(ctx, joinSprite, hubX, midY - 6, isNarrow ? 76 : 108, isNarrow ? 68 : 96);
        }
        drawRoundedRect(ctx, hubX - 54, midY + 34, 108, 22, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = hasJoinTyped || hasActiveRun ? '#f5a524' : '#3d516c';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
        ctx.fillStyle = hasJoinTyped || hasActiveRun ? '#f5a524' : '#9bb0c9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('CÂMARA JOIN', hubX, midY + 45.5);

        // Right SELECT receiver core
        if (sprites.machineCore) {
          drawContainSprite(ctx, sprites.machineCore, outX, midY - 4, isNarrow ? 60 : 84, isNarrow ? 60 : 84);
        }
        drawRoundedRect(ctx, outX - 42, midY + 34, 84, 22, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = validation?.passed ? '#2dd4a0' : '#f05d5e';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.fillStyle = validation?.passed ? '#2dd4a0' : '#e8eff7';
        ctx.fillText('SELECT', outX, midY + 45.5);

        // Moving fused capsules from JOIN chamber to SELECT
        if (hasActiveRun && queryResult && queryResult.rows.length > 0) {
          const fused = queryResult.rows.slice(0, 4);
          const span = Math.max(40, outX - hubX);
          const baseP = (elapsed / CONVEYOR_CYCLE_MS) % 1;
          fused.forEach((row, idx) => {
            const t = loopPaused ? (idx + 0.5) / fused.length : (baseP + idx / fused.length) % 1;
            const px = hubX + span * t;
            const alpha = loopPaused ? 1 : Math.min(1, t / 0.1, (1 - t) / 0.1);
            const vals = Object.values(row);
            const pairLbl =
              vals.length >= 2
                ? `${String(vals[0])} + ${String(vals[1])}`
                : activeLevel.id === 'core-08'
                  ? `${String(vals[0] ?? getRowShortLabel(row))} + NULL`
                  : getRowShortLabel(row);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.font = '600 9px ui-monospace, Menlo, monospace';
            const cw = Math.min(114, Math.max(72, Math.ceil(ctx.measureText(pairLbl).width) + 28));
            drawDataCapsule25D(
              ctx,
              px,
              midY,
              cw,
              22,
              pairLbl,
              validation?.passed ? '#2dd4a0' : '#f5a524',
              validation?.passed ? '#0f241e' : '#1e1912',
              false,
            );
            ctx.restore();
            nextHitBoxes.push({
              x: px - cw / 2,
              y: midY - 11,
              w: cw,
              h: 22,
              title: `Par acoplado: ${pairLbl}`,
              subtitle: 'Registro combinado na câmara JOIN.',
              details: formatRowDetails(row),
              tone: validation?.passed ? 'ok' : 'neutral',
              rowKey: getRowShortLabel(row),
            });
          });
        }

        if (hasActiveRun && validation?.passed && successBurstNonceRef.current !== runNonce) {
          successBurstNonceRef.current = runNonce;
          spawnSparks(outX, midY - 6, '#2dd4a0', 22);
          if (!reduceMotion) shakeEndTimeRef.current = nowMs + 180;
        }
        if (hasActiveRun && validation && !validation.passed && errorBurstNonceRef.current !== runNonce) {
          errorBurstNonceRef.current = runNonce;
          spawnSparks(hubX, midY - 6, '#f05d5e', 16);
          if (!reduceMotion) {
            shakeEndTimeRef.current = nowMs + 160;
            errorFlashEndRef.current = nowMs + 480;
          }
        }
        if (!reduceMotion && nowMs < errorFlashEndRef.current) {
          const tLeft = (errorFlashEndRef.current - nowMs) / 480;
          ctx.fillStyle = `rgba(240, 93, 94, ${tLeft * 0.22})`;
          ctx.fillRect(0, 0, w, h);
        }
        drawHighlightedHitBoxes(ctx, nextHitBoxes, state.highlightedRowKey);
        updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);
        ctx.restore();
        hitBoxesRef.current = nextHitBoxes;
        return;
      }

      if (isDockingArchetype) {
        // Archetype #2: PISTA / BERÇOS NUMERADOS (ORDER BY + LIMIT)
        const upperDraft = draftQuery.toUpperCase();
        const hasSortClause = /\bORDER\s+BY\b/.test(upperDraft) || /\bLIMIT\b/.test(upperDraft);
        const topY = 48;
        const bottomY = h - 54;
        const stageH = Math.max(168, bottomY - topY);

        const orbitCx = w * (isNarrow ? 0.21 : 0.22);
        const orbitW = Math.min(200, w * 0.34);
        const orbitH = Math.max(120, stageH - 42);
        const laneStartX = Math.round(orbitCx + orbitW * 0.38);

        const berthW = isNarrow ? Math.min(180, w * 0.52) : Math.min(258, w * 0.42);
        const berthGapY = 12;
        const berthH = Math.min(78, Math.max(52, Math.floor((stageH - berthGapY * 2 - 28) / 3)));
        const totalBerthsH = berthH * 3 + berthGapY * 2;
        const berthsStartY = topY + Math.round((stageH - totalBerthsH - 12) / 2);
        const berthX = w - berthW - (isNarrow ? 14 : 28);

        const returnedRows = hasActiveRun && queryResult ? queryResult.rows : [];
        const totalIncoming = tablePreviews[0]?.rows.length || 6;
        const dockedCount = Math.min(3, returnedRows.length);
        const waitingCount = hasActiveRun
          ? Math.max(0, totalIncoming - dockedCount)
          : totalIncoming;

        // Holding orbit plaque (clickable to inspect silo data)
        const plaqueW = Math.min(orbitW, 174);
        const plaqueX = Math.max(10, orbitCx - plaqueW / 2);
        const plaqueY = Math.max(topY, berthsStartY - 30);
        drawRoundedRect(ctx, plaqueX, plaqueY, plaqueW, 24, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
        ctx.fill();
        ctx.strokeStyle = hasActiveRun ? '#2dd4a0' : '#f5a524';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
        ctx.fillStyle = '#e8eff7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          `ESPERA (${waitingCount}) | ver dados`,
          plaqueX + plaqueW / 2,
          plaqueY + 12.5,
        );

        nextHitBoxes.push({
          x: Math.max(8, orbitCx - orbitW / 2),
          y: plaqueY,
          w: orbitW,
          h: orbitH + 28,
          title: `Órbita de espera (${defaultTableName})`,
          subtitle: 'Clique para inspecionar a fila completa na aba Entrada.',
          details: [`Registros em espera: ${waitingCount}`],
          tone: 'neutral',
          action: 'inspect-silo',
        });

        // Waiting ships drifting gently on the left, aligned to berth centerlines
        for (let s = 0; s < waitingCount; s += 1) {
          const col = s % 2;
          const rowIdx = Math.floor(s / 2);
          const berthRowCenterY = berthsStartY + rowIdx * (berthH + berthGapY) + berthH / 2;
          const sx =
            orbitCx +
            (isNarrow ? 0 : col === 0 ? -32 : 32) +
            (reduceMotion || loopPaused ? 0 : Math.sin(nowSec * 1.4 + s * 1.2) * 4);
          const sy =
            berthRowCenterY +
            (reduceMotion || loopPaused ? 0 : Math.cos(nowSec * 1.9 + s) * 3);

          if (sprites.cargoShuttle) {
            if (!reduceMotion && !loopPaused) {
              const flicker = 0.72 + 0.28 * Math.abs(Math.sin(nowSec * 15 + s));
              const thrust = ctx.createRadialGradient(sx - 18, sy, 1, sx - 24, sy, 11 * flicker);
              thrust.addColorStop(0, 'rgba(255, 224, 148, 0.75)');
              thrust.addColorStop(0.5, 'rgba(245, 165, 36, 0.42)');
              thrust.addColorStop(1, 'rgba(245, 165, 36, 0)');
              ctx.fillStyle = thrust;
              ctx.beginPath();
              ctx.arc(sx - 20, sy, 11 * flicker, 0, Math.PI * 2);
              ctx.fill();
            }
            drawContainSprite(ctx, sprites.cargoShuttle, sx, sy, isNarrow ? 42 : 52, isNarrow ? 26 : 32);
          } else {
            ctx.fillStyle = '#2c3d54';
            ctx.fillRect(sx - 18, sy - 8, 36, 16);
          }

          if (!sectorSolvedNow) {
            const blink = reduceMotion ? 0.85 : 0.35 + 0.65 * Math.abs(Math.sin(nowSec * 4 + s));
            ctx.fillStyle = `rgba(240, 93, 94, ${blink})`;
            ctx.beginPath();
            ctx.arc(sx + 16, sy - 8, 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Approach corridor lanes + 3 numbered docking berths
        for (let b = 0; b < 3; b += 1) {
          const by = berthsStartY + b * (berthH + berthGapY);
          const centerY = by + berthH / 2;
          const dockedRow = hasActiveRun ? returnedRows[b] : undefined;

          // Dashed guidance corridor
          const corridorColor =
            hasActiveRun && dockedRow
              ? validation?.passed
                ? 'rgba(45, 212, 160, 0.72)'
                : validation?.reason === 'order_mismatch'
                  ? 'rgba(245, 165, 36, 0.72)'
                  : 'rgba(240, 93, 94, 0.65)'
              : hasSortClause
                ? 'rgba(245, 165, 36, 0.45)'
                : 'rgba(72, 96, 126, 0.35)';

          ctx.strokeStyle = corridorColor;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(laneStartX, centerY);
          ctx.lineTo(berthX, centerY);
          ctx.stroke();
          ctx.setLineDash([]);

          // Animated approach chevrons when sort/limit typed or active run
          if ((hasSortClause || hasActiveRun) && !loopPaused && !reduceMotion) {
            const cSpan = Math.max(10, berthX - laneStartX);
            const cScroll = (nowMs * 0.04) % 28;
            ctx.strokeStyle = corridorColor;
            ctx.lineWidth = 1.5;
            for (let cxPos = laneStartX + cScroll; cxPos < berthX - 6; cxPos += 28) {
              ctx.beginPath();
              ctx.moveTo(cxPos - 4, centerY - 4);
              ctx.lineTo(cxPos + 2, centerY);
              ctx.lineTo(cxPos - 4, centerY + 4);
              ctx.stroke();
            }
            void cSpan;
          }

          // Sequential runway guidance beacons running toward the berth
          const beaconSpan = Math.max(10, berthX - laneStartX);
          const beaconCount = Math.max(4, Math.floor(beaconSpan / 26));
          for (let bi = 0; bi < beaconCount; bi += 1) {
            const frac = (bi + 0.5) / beaconCount;
            const bxPos = laneStartX + beaconSpan * frac;
            const waveIdx = reduceMotion || loopPaused ? 0 : (nowSec * 5.2 - bi * 0.7) % beaconCount;
            const nearWave = Math.abs(((waveIdx + beaconCount) % beaconCount) - 0) < 1.35;
            const litAlpha = reduceMotion || loopPaused ? 0.55 : nearWave ? 0.95 : 0.28;
            ctx.fillStyle = hexToRgba(corridorColor, litAlpha * 0.35);
            ctx.beginPath();
            ctx.arc(bxPos, centerY - 12, 4.5, 0, Math.PI * 2);
            ctx.arc(bxPos, centerY + 12, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = hexToRgba(corridorColor, litAlpha);
            ctx.beginPath();
            ctx.arc(bxPos, centerY - 12, 2.0, 0, Math.PI * 2);
            ctx.arc(bxPos, centerY + 12, 2.0, 0, Math.PI * 2);
            ctx.fill();
          }

          // Recessed 2.5D hangar landing berth
          const berthBorder =
            hasActiveRun && dockedRow
              ? validation?.passed
                ? '#2dd4a0'
                : validation?.reason === 'order_mismatch'
                  ? '#f5a524'
                  : '#f05d5e'
              : hasActiveRun
                ? '#f5a524'
                : '#354963';

          // Outer metallic lip shadow
          drawChamferRectPath(ctx, berthX - 1, by + 3, berthW + 2, berthH + 1, 7);
          ctx.fillStyle = 'rgba(0,0,0,0.52)';
          ctx.fill();

          // Recessed deck basin
          drawChamferRectPath(ctx, berthX, by, berthW, berthH, 6);
          ctx.fillStyle =
            hasActiveRun && dockedRow
              ? validation?.passed
                ? 'rgba(10, 28, 23, 0.94)'
                : validation?.reason === 'order_mismatch'
                  ? 'rgba(28, 21, 12, 0.94)'
                  : 'rgba(32, 14, 18, 0.94)'
              : 'rgba(9, 13, 18, 0.9)';
          ctx.fill();

          // Inner recessed top shadow
          ctx.fillStyle = 'rgba(0,0,0,0.52)';
          ctx.fillRect(berthX + 8, by + 1.5, berthW - 16, 4);

          ctx.strokeStyle = berthBorder;
          ctx.lineWidth = dockedRow ? 1.8 : 1.25;
          if (!dockedRow) ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);

          // Mechanical docking claws on top & bottom edges of the berth
          const clawBaseX = berthX + (isNarrow ? 60 : 66);
          const clawClosed = Boolean(dockedRow);
          const clawOffsetY = clawClosed ? 4 : 0;
          [by, by + berthH].forEach((edgeY, ei) => {
            const dir = ei === 0 ? 1 : -1;
            ctx.fillStyle = '#33465c';
            ctx.fillRect(clawBaseX - 10, edgeY - (dir > 0 ? 2 : 5), 20, 7);
            ctx.strokeStyle = '#607d9e';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(clawBaseX - 7, edgeY + dir * 2);
            ctx.lineTo(clawBaseX - 7, edgeY + dir * (9 + clawOffsetY));
            ctx.lineTo(clawBaseX - 2, edgeY + dir * (12 + clawOffsetY));
            ctx.moveTo(clawBaseX + 7, edgeY + dir * 2);
            ctx.lineTo(clawBaseX + 7, edgeY + dir * (9 + clawOffsetY));
            ctx.lineTo(clawBaseX + 2, edgeY + dir * (12 + clawOffsetY));
            ctx.stroke();
          });

          // Berth number badge (#1, #2, #3), vertically centered on berth axis
          drawRoundedRect(ctx, berthX + 10, centerY - 9, 26, 18, 3);
          ctx.fillStyle = dockedRow ? berthBorder : '#1b2636';
          ctx.fill();
          ctx.font = '700 10px ui-monospace, Menlo, monospace';
          ctx.fillStyle = dockedRow ? '#0b0f14' : '#9bb0c9';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`#${b + 1}`, berthX + 23, centerY + 0.5);

          if (!hasActiveRun) {
            ctx.font = '600 10px ui-monospace, Menlo, monospace';
            ctx.fillStyle = hasSortClause ? '#f5a524' : '#6e849e';
            ctx.textAlign = 'center';
            ctx.fillText(
              hasSortClause ? 'PRONTO PARA RECEBER' : 'AGUARDANDO SQL',
              berthX + 38 + (berthW - 44) / 2,
              centerY + 0.5,
            );
          } else if (dockedRow) {
            // Smooth ship flight directly along the corridor centerline into the berth
            const rawFlight = loopPaused ? 1 : Math.max(0, Math.min(1, (elapsed - b * 180) / 1050));
            const easedFlight = 1 - Math.pow(1 - rawFlight, 3);
            const shipDockX = berthX + (isNarrow ? 64 : 70);
            const shipX = laneStartX + (shipDockX - laneStartX) * easedFlight;
            if (sprites.cargoShuttle) {
              const thrustStrength = rawFlight < 0.98 ? 1 : 0.45;
              const flicker = reduceMotion || loopPaused ? 0.85 : 0.72 + 0.28 * Math.abs(Math.sin(nowSec * 16 + b));
              const tx = shipX - (isNarrow ? 18 : 22);
              const tGrad = ctx.createRadialGradient(tx, centerY, 1, tx - 8 * thrustStrength, centerY, 14 * flicker * thrustStrength);
              tGrad.addColorStop(0, `rgba(255, 228, 158, ${0.82 * thrustStrength})`);
              tGrad.addColorStop(0.45, `rgba(245, 165, 36, ${0.5 * thrustStrength})`);
              tGrad.addColorStop(1, 'rgba(245, 165, 36, 0)');
              ctx.fillStyle = tGrad;
              ctx.beginPath();
              ctx.ellipse(tx - 4 * thrustStrength, centerY, 14 * flicker * thrustStrength, 7 * flicker, 0, 0, Math.PI * 2);
              ctx.fill();
              drawContainSprite(ctx, sprites.cargoShuttle, shipX, centerY, isNarrow ? 42 : 52, isNarrow ? 26 : 32);
            }

            const shipLabel = getRowShortLabel(dockedRow);
            const delayVal = dockedRow.delay_minutes;
            const subLabel =
              typeof delayVal === 'number' || typeof delayVal === 'string'
                ? `${delayVal} min atraso`
                : formatRowDetails(dockedRow)[1] ?? '';

            const textStartX = berthX + (isNarrow ? 92 : 106);
            const textMaxW = Math.max(40, berthX + berthW - textStartX - 10);
            ctx.textAlign = 'left';
            ctx.font = '700 11px ui-monospace, Menlo, monospace';
            ctx.fillStyle = '#e8eff7';
            ctx.fillText(shipLabel, textStartX, centerY - 7, textMaxW);
            if (subLabel) {
              ctx.font = '500 9.5px ui-monospace, Menlo, monospace';
              ctx.fillStyle = validation?.passed ? '#2dd4a0' : '#f5a524';
              ctx.fillText(subLabel, textStartX, centerY + 8, textMaxW);
            }

            nextHitBoxes.push({
              x: berthX,
              y: by,
              w: berthW,
              h: berthH,
              title: `Berço #${b + 1}: ${shipLabel}`,
              subtitle: validation?.passed
                ? 'Nave priorizada corretamente.'
                : 'Verifique a ordem (ORDER BY) e o limite (LIMIT).',
              details: formatRowDetails(dockedRow),
              tone: validation?.passed ? 'ok' : validation?.reason === 'order_mismatch' ? 'ghost' : 'rejected',
              rowKey: shipLabel,
            });
          } else {
            ctx.font = '600 10px ui-monospace, Menlo, monospace';
            ctx.fillStyle = '#f5a524';
            ctx.textAlign = 'center';
            ctx.fillText('? BERÇO VAZIO', berthX + berthW / 2 + 10, centerY + 1);
          }
        }

        // Overflow alert if more than 3 rows were returned
        if (hasActiveRun && returnedRows.length > 3) {
          const overflowMsg =
            activeLevel.id === 'core-05'
              ? `+${returnedRows.length - 3} rota(s) duplicada(s) (use DISTINCT)`
              : `+${returnedRows.length - 3} nave(s) sem berço (use LIMIT 3)`;
          const ovY = Math.min(bottomY - 22, berthsStartY + totalBerthsH + 8);
          drawRoundedRect(ctx, berthX, ovY, berthW, 20, 4);
          ctx.fillStyle = 'rgba(42, 16, 20, 0.95)';
          ctx.fill();
          ctx.strokeStyle = '#f05d5e';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#f05d5e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(overflowMsg, berthX + berthW / 2, ovY + 10.5, berthW - 12);
        }

        // Trigger victory sparks + shake once per fresh pass
        if (
          hasActiveRun &&
          validation?.passed &&
          successBurstNonceRef.current !== runNonce
        ) {
          successBurstNonceRef.current = runNonce;
          spawnSparks(berthX + berthW * 0.5, berthsStartY + berthH, '#2dd4a0', 22);
          if (!reduceMotion) shakeEndTimeRef.current = nowMs + 180;
        }

        // Dramatic short-circuit burst when validation fails
        if (
          hasActiveRun &&
          validation &&
          !validation.passed &&
          errorBurstNonceRef.current !== runNonce
        ) {
          errorBurstNonceRef.current = runNonce;
          spawnSparks(berthX + berthW * 0.5, berthsStartY + totalBerthsH * 0.5, '#f05d5e', 16);
          if (!reduceMotion) {
            shakeEndTimeRef.current = nowMs + 160;
            errorFlashEndRef.current = nowMs + 480;
          }
        }

        if (!reduceMotion && nowMs < errorFlashEndRef.current) {
          const tLeft = (errorFlashEndRef.current - nowMs) / 480;
          ctx.fillStyle = `rgba(240, 93, 94, ${tLeft * 0.22})`;
          ctx.fillRect(0, 0, w, h);
        }

        drawHighlightedHitBoxes(ctx, nextHitBoxes, state.highlightedRowKey);
        updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);
        ctx.restore();
        hitBoxesRef.current = nextHitBoxes;
        return;
      }

      // Conveyor layout (Archetype #1: Duto & Pórtico Laser 2.5D)
      const padX = isNarrow ? 26 : 58;
      const usableW = Math.max(120, w - padX * 2);
      const count = stages.length;
      const railY = activeLevel.id === 'core-03' ? Math.round(h * 0.62) : Math.round(h * 0.56);
      const rejectLaneY = Math.min(h - 90, railY + (isNarrow ? 78 : 88));
      const spriteSize = isNarrow ? 66 : 94;
      const gateSpriteSize = isNarrow ? 84 : 116;
      const stepSpan = count > 1 ? (usableW - spriteSize) / (count - 1) : 0;

      const nodeCenters = stages.map((_, idx) => ({
        x: padX + spriteSize / 2 + idx * stepSpan,
        y: railY,
      }));
      const firstX = nodeCenters[0].x;
      const lastX = nodeCenters[nodeCenters.length - 1].x;
      const whereIdx = stages.findIndex((s) => s.type === 'where');
      const beltH = isNarrow ? 20 : 26;

      // Anchored 2.5D floor pads under every machine along the conveyor
      stages.forEach((stage, idx) => {
        const cx = nodeCenters[idx].x;
        const isLast = idx === stages.length - 1;
        const isGateType = stage.type !== 'from' && stage.type !== 'index' && stage.type !== 'select';
        const padAccent =
          isLast && hasActiveRun && validation
            ? validation.passed
              ? '#2dd4a0'
              : '#f05d5e'
            : stage.type === 'where' && hasActiveRun
              ? '#f5a524'
              : sectorSolvedNow
                ? '#2dd4a0'
                : isLast
                  ? '#f05d5e'
                  : '#58b4e6';
        drawMachineFloorPad(
          ctx,
          cx,
          railY + (isGateType ? 28 : 22),
          isGateType ? gateSpriteSize * 0.94 : spriteSize * 0.98,
          isGateType ? (isNarrow ? 34 : 44) : isNarrow ? 36 : 48,
          padAccent,
          isLast && hasActiveRun && validation ? 0.28 : stage.type === 'where' && hasActiveRun ? 0.22 : 0.14,
        );
      });

      // Continuous live smoke & sparks when sector is broken!
      if (!sectorSolvedNow && !reduceMotion && !loopPaused) {
        if (smokeRef.current.length < MAX_SMOKE && Math.random() < 0.28 * 60 * dtSec) {
          smokeRef.current.push({
            x: lastX + (Math.random() - 0.5) * 32,
            y: railY - 18,
            vx: (Math.random() - 0.5) * 16,
            vy: -30 - Math.random() * 24,
            r: 6 + Math.random() * 6,
            life: 0,
            maxLife: 1.15 + Math.random() * 0.55,
            tint: 'smoke',
          });
        }
        if (sparksRef.current.length < MAX_SPARKS && Math.random() < 0.09 * 60 * dtSec) {
          spawnSparks(
            lastX + (Math.random() - 0.5) * 28,
            railY - 12,
            Math.random() < 0.55 ? '#f5a524' : '#f05d5e',
            6,
          );
        }
        if (
          activeLevel.id === 'core-02' &&
          smokeRef.current.length < MAX_SMOKE &&
          Math.random() < 0.35 * 60 * dtSec
        ) {
          const fromLeft = Math.random() < 0.5;
          smokeRef.current.push({
            x: fromLeft ? 22 : w - 22,
            y: h * 0.47 + (Math.random() - 0.5) * 16,
            vx: fromLeft ? 48 + Math.random() * 28 : -48 - Math.random() * 28,
            vy: -12 + Math.random() * 24,
            r: 5 + Math.random() * 5,
            life: 0,
            maxLife: 0.9,
            tint: 'steam',
          });
        }
      }

      // Discard chute ramp + recessed collector tray below WHERE gate (drawn beneath belt rim)
      const missingCountForTray =
        validation && !validation.passed ? validation.missingRows.length : 0;
      const maxTrayW = missingCountForTray > 0 ? Math.max(120, w - padX * 2 - 140) : w - padX * 2;
      const rejCountForTray = Math.max(1, rejectedCapsules.length);
      const rejGap = 8;
      const rejW = Math.min(
        isNarrow ? 66 : 88,
        Math.max(46, Math.floor((maxTrayW - Math.max(0, rejCountForTray - 1) * rejGap) / rejCountForTray)),
      );
      const totalRejW = rejCountForTray * rejW + Math.max(0, rejCountForTray - 1) * rejGap;
      if (whereIdx >= 0) {
        const wx = nodeCenters[whereIdx].x;
        const trayPad = 14;
        const trayW = Math.min(maxTrayW, Math.max(120, totalRejW + trayPad * 2));
        const trayX = Math.max(padX - 6, Math.min(padX + maxTrayW - trayW + 6, wx - trayW / 2));
        drawDiscardChute25D(
          ctx,
          wx,
          railY + beltH / 2 + 4,
          rejectLaneY,
          trayX,
          trayW,
          32,
          rejectedCapsules.length > 0 ? '#f05d5e' : '#5a2a31',
        );
      }

      // 2.5D conveyor track (glass pneumatic tube on S01, hazard armored belt on S02, industrial belt otherwise)
      const beltRunning = hasActiveRun && !loopPaused;
      const beltSpeed = 0.055;
      const beltScroll = beltRunning ? nowMs * beltSpeed : 0;
      const beltTone: 'ok' | 'amber' | 'err' | 'idle' = !hasActiveRun
        ? sectorSolvedNow
          ? 'ok'
          : 'idle'
        : validation?.passed
          ? 'ok'
          : validation && !validation.passed
            ? 'err'
            : 'amber';

      drawConveyorTrack25D(
        ctx,
        firstX,
        lastX,
        railY,
        beltH,
        beltScroll,
        beltTone,
        activeLevel.id === 'core-01',
        activeLevel.id === 'core-02',
        nowSec,
        reduceMotion || !beltRunning,
      );

      // Trigger victory sparks + shake once per fresh pass
      if (
        hasActiveRun &&
        validation?.passed &&
        progress >= 0.8 &&
        successBurstNonceRef.current !== runNonce
      ) {
        successBurstNonceRef.current = runNonce;
        spawnSparks(lastX, railY - 8, '#2dd4a0', 22);
        if (!reduceMotion) shakeEndTimeRef.current = nowMs + 180;
      }

      // Dramatic short-circuit burst when validation fails
      if (
        hasActiveRun &&
        validation &&
        !validation.passed &&
        errorBurstNonceRef.current !== runNonce
      ) {
        errorBurstNonceRef.current = runNonce;
        spawnSparks(lastX, railY - 8, '#f05d5e', 16);
        for (let s = 0; s < 3; s += 1) {
          if (smokeRef.current.length >= MAX_SMOKE) break;
          smokeRef.current.push({
            x: lastX + (Math.random() - 0.5) * 28,
            y: railY - 14,
            vx: (Math.random() - 0.5) * 26,
            vy: -34 - Math.random() * 20,
            r: 7 + Math.random() * 5,
            life: 0,
            maxLife: 0.9 + Math.random() * 0.4,
            tint: 'smoke',
          });
        }
        if (!reduceMotion) {
          shakeEndTimeRef.current = nowMs + 160;
          errorFlashEndRef.current = nowMs + 480;
        }
      }

      // Brief emergency red flash overlay right after a failed execution
      if (!reduceMotion && nowMs < errorFlashEndRef.current) {
        const tLeft = (errorFlashEndRef.current - nowMs) / 480;
        ctx.fillStyle = `rgba(240, 93, 94, ${tLeft * 0.22})`;
        ctx.fillRect(0, 0, w, h);
      }

      // Moving 2.5D capsules DIRECTLY ON THE CONVEYOR BELT (pass right through machineGate opening!)
      if (hasActiveRun && isSwarmMode) {
        const packetCount = Math.min(30, Math.max(10, Math.round(Math.log2(maxInputRows) * 3)));
        for (let i = 0; i < packetCount; i += 1) {
          const offset = (i / packetCount) * 0.65;
          const localP = Math.max(0, Math.min(1, (progress - offset) / 0.52));
          if (localP <= 0 || localP >= 1) continue;
          const px = firstX + (lastX - firstX) * localP;
          const jitter = ((i % 3) - 1) * 5;
          ctx.fillStyle = i % 5 === 0 && whereIdx >= 0 ? '#f05d5e' : '#f5a524';
          ctx.fillRect(px - 4, railY + jitter - 2, 7, 4);
        }
      } else if (hasActiveRun) {
        // Accepted capsules riding continuously & evenly spaced on railY (FROM -> SELECT)
        const beltSpan = Math.max(1, lastX - firstX);
        const laneCount = Math.max(1, acceptedCapsules.length);
        const capW = Math.min(
          isNarrow ? 64 : 84,
          Math.max(48, Math.floor((beltSpan / laneCount) * 0.78)),
        );
        const capH = isNarrow ? 18 : 20;
        const basePhase = (elapsed / CONVEYOR_CYCLE_MS) % 1;

        acceptedCapsules.forEach((cap, idx) => {
          const t = loopPaused ? (idx + 0.5) / laneCount : (basePhase + idx / laneCount) % 1;

          const cxPos = firstX + beltSpan * t;
          const edgeAlpha = loopPaused ? 1 : Math.min(1, t / 0.08, (1 - t) / 0.08);
          const strokeColor = validation?.passed
            ? '#2dd4a0'
            : validation && !validation.passed
              ? '#f05d5e'
              : '#f5a524';

          ctx.save();
          ctx.globalAlpha = edgeAlpha;
          drawDataCapsule25D(
            ctx,
            cxPos,
            railY,
            capW,
            capH,
            cap.label,
            strokeColor,
            validation?.passed ? '#0f241e' : '#1e1912',
            false,
          );
          ctx.restore();

          nextHitBoxes.push({
            x: cxPos - capW / 2,
            y: railY - capH / 2,
            w: capW,
            h: capH,
            title: `Cápsula: ${cap.label}`,
            subtitle: 'Em trânsito na esteira até o gerador.',
            details: formatRowDetails(cap.row),
            tone: validation?.passed ? 'ok' : 'neutral',
            rowKey: cap.label,
          });
        });

        // Rejected capsules peel off directly from WHERE down the 2.5D chute into the collector tray
        if (whereIdx >= 0 && rejectedCapsules.length > 0) {
          const wx = nodeCenters[whereIdx].x;
          const rejStartX = Math.max(padX, Math.min(padX + maxTrayW - totalRejW, wx - totalRejW / 2));

          rejectedCapsules.forEach((cap, idx) => {
            const tRaw = (progress - (0.28 + cap.delay)) / 0.36;
            const t = loopPaused ? 1 : Math.max(0, Math.min(1, tRaw));
            if (t <= 0) return;

            const soundKey = `${runNonce}-${cycleIdx}-${cap.id}`;
            if (cycleIdx === 0 && !reduceMotion && rejectedSoundCycleRef.current !== soundKey && idx === 0) {
              rejectedSoundCycleRef.current = soundKey;
              soundEngine.playFilterReject();
              spawnSparks(wx, railY, '#f05d5e', 10);
            }

            const targetX = rejStartX + idx * (rejW + rejGap);
            const eased = 1 - Math.pow(1 - t, 3);
            const bx = wx - rejW / 2 + (targetX - (wx - rejW / 2)) * eased;
            const startDropY = Math.min(rejectLaneY - 6, railY + beltH / 2 + 12);
            const by = startDropY + (rejectLaneY - startDropY) * eased;

            drawDataCapsule25D(
              ctx,
              bx + rejW / 2,
              by + 11,
              rejW,
              21,
              cap.label,
              '#f05d5e',
              '#261317',
              true,
            );

            nextHitBoxes.push({
              x: bx,
              y: by,
              w: rejW,
              h: 22,
              title: `Descartada no WHERE: ${cap.label}`,
              subtitle: 'Barrada pelo portão laser da consulta.',
              details: formatRowDetails(cap.row),
              tone: 'rejected',
              rowKey: cap.label,
            });
          });
        }
      }

      // Draw industrial machine sprites OVER the belt so capsules enter/exit silos and ride through machineGate's open bay!
      stages.forEach((stage, idx) => {
        const cx = nodeCenters[idx].x;
        const isFirst = idx === 0;
        const isLast = idx === stages.length - 1;
        const isGateType = stage.type !== 'from' && stage.type !== 'index' && stage.type !== 'select';
        const drawSz = isGateType ? gateSpriteSize : spriteSize;

        if (isLast && hasActiveRun && validation) {
          const gColor = validation.passed
            ? 'rgba(45, 212, 160, 0.3)'
            : 'rgba(240, 93, 94, 0.28)';
          const mHalo = ctx.createRadialGradient(cx, railY - 6, 6, cx, railY - 6, drawSz * 0.72);
          mHalo.addColorStop(0, gColor);
          mHalo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = mHalo;
          ctx.beginPath();
          ctx.arc(cx, railY - 6, drawSz * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }

        // Laser curtain inside machine-gate-25d open bay (y=44.5%..72.6% -> centered at +8.6% below sprite center)
        if (stage.type === 'where' && hasActiveRun) {
          const gateCenterY = railY - 0.086 * gateSpriteSize;
          const beamTop = gateCenterY - 0.06 * gateSpriteSize;
          const beamBot = gateCenterY + 0.225 * gateSpriteSize;
          const laserAlpha = reduceMotion ? 0.65 : 0.42 + 0.42 * Math.abs(Math.sin(nowSec * 12));
          ctx.save();
          // Translucent vertical laser curtain
          const curtainGrad = ctx.createLinearGradient(cx - gateSpriteSize * 0.14, 0, cx + gateSpriteSize * 0.14, 0);
          curtainGrad.addColorStop(0, 'rgba(245, 165, 36, 0)');
          curtainGrad.addColorStop(0.5, `rgba(245, 165, 36, ${0.24 * laserAlpha})`);
          curtainGrad.addColorStop(1, 'rgba(245, 165, 36, 0)');
          ctx.fillStyle = curtainGrad;
          ctx.fillRect(cx - gateSpriteSize * 0.14, beamTop, gateSpriteSize * 0.28, beamBot - beamTop);

          // 3 aligned emitter beams
          [-0.105, 0, 0.105].forEach((offsetFrac, bi) => {
            const lx = cx + offsetFrac * gateSpriteSize;
            ctx.strokeStyle =
              bi === 1
                ? `rgba(255, 198, 92, ${laserAlpha})`
                : `rgba(245, 165, 36, ${laserAlpha * 0.65})`;
            ctx.lineWidth = bi === 1 ? 2.2 : 1.2;
            ctx.beginPath();
            ctx.moveTo(lx, beamTop);
            ctx.lineTo(lx, beamBot);
            ctx.stroke();
          });

          // Bright impact spot on the conveyor centerline
          const spot = ctx.createRadialGradient(cx, railY, 1, cx, railY, 10);
          spot.addColorStop(0, `rgba(255, 240, 188, ${0.85 * laserAlpha})`);
          spot.addColorStop(0.5, `rgba(245, 165, 36, ${0.42 * laserAlpha})`);
          spot.addColorStop(1, 'rgba(245, 165, 36, 0)');
          ctx.fillStyle = spot;
          ctx.beginPath();
          ctx.arc(cx, railY, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        const sprite =
          stage.type === 'from' || stage.type === 'index'
            ? sprites.machineSilo
            : stage.type === 'select'
              ? sprites.machineCore
              : sprites.machineGate;

        if (sprite) {
          const spriteCenterY = isGateType
            ? railY - 0.086 * gateSpriteSize
            : railY - (stage.type === 'select' ? 4 : 10);
          drawContainSprite(ctx, sprite, cx, spriteCenterY, drawSz, drawSz);
        }

        const plaqueW = Math.min(isNarrow ? 84 : 118, Math.max(68, stepSpan > 0 ? stepSpan - 10 : 112));
        const px = cx - plaqueW / 2;
        const py = isGateType
          ? railY + gateSpriteSize * 0.36
          : railY + spriteSize * 0.36;
        const border =
          isLast && hasActiveRun && validation
            ? validation.passed
              ? '#2dd4a0'
              : '#f05d5e'
            : isLast && !sectorSolvedNow
              ? '#f05d5e'
              : '#2d3f57';

        drawRoundedRect(ctx, px, py, plaqueW, 32, 4);
        ctx.fillStyle = 'rgba(11, 15, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = '700 9.5px ui-monospace, Menlo, monospace';
        ctx.fillStyle = '#e8eff7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const maxChars = isNarrow ? 11 : 14;
        const shortLabel =
          stage.label.length > maxChars
            ? `${stage.label.slice(0, maxChars - 2)}..`
            : stage.label;
        ctx.fillText(shortLabel, cx, py + 10.5);

        ctx.font = '500 9px ui-monospace, Menlo, monospace';
        ctx.fillStyle =
          isFirst && !hasActiveRun ? '#f5a524' : isLast && !sectorSolvedNow ? '#f05d5e' : '#9bb0c9';
        const subText = hasActiveRun
          ? `${stage.inputRows} -> ${stage.outputRows}`
          : isFirst
            ? 'ver dados'
            : stage.type === 'select'
              ? sectorSolvedNow
                ? 'pronto'
                : 'danificado'
              : 'acoplado';
        ctx.fillText(subText, cx, py + 23);

        if (isFirst) {
          nextHitBoxes.push({
            x: cx - spriteSize / 2,
            y: railY - spriteSize / 2 - 10,
            w: spriteSize,
            h: spriteSize + 32,
            title: `Silo ${stage.label.replace(/^FROM\s+/i, '')}`,
            subtitle: 'Clique para inspecionar os dados na aba Entrada.',
            details: [`Registros: ${stage.inputRows || activeLevel.schemas[0]?.columns.length || ''}`],
            tone: 'neutral',
            action: 'inspect-silo',
          });
        }
      });

      // Patrolling repair drone across all conveyor rooms (replaces primitive core-01 block)
      {
        const droneAnchorX = activeLevel.id === 'core-01' ? firstX : (firstX + lastX) * 0.5;
        const droneAmpX =
          activeLevel.id === 'core-01'
            ? isNarrow
              ? 18
              : 32
            : Math.min(isNarrow ? 34 : 84, Math.max(18, (lastX - firstX) * 0.25));
        const droneY = Math.max(66, railY - spriteSize * 0.92);
        const beamTargetX =
          activeLevel.id === 'core-01'
            ? firstX
            : lastX;
        drawRepairDrone(
          ctx,
          sprites.repairDrone,
          droneAnchorX,
          droneY,
          beamTargetX,
          railY - 18,
          sectorSolvedNow,
          reduceMotion,
          loopPaused,
          nowSec,
          droneAmpX,
          isNarrow ? 48 : 66,
        );
      }

      // Ghost capsules when missing expected rows
      const missingCount =
        hasActiveRun && validation && !validation.passed ? validation.missingRows.length : 0;
      if (missingCount > 0 && (progress >= 0.45 || loopPaused || reduceMotion)) {
        const ghostVisible = Math.min(3, missingCount);
        const gw = 26;
        const gh = 18;
        const gGap = 6;
        const totalGW = ghostVisible * gw + (ghostVisible - 1) * gGap;
        const gStartX = Math.min(w - padX - totalGW, lastX - totalGW / 2);
        const gy = rejectLaneY + 2;

        for (let g = 0; g < ghostVisible; g += 1) {
          const gx = gStartX + g * (gw + gGap);
          ctx.save();
          ctx.setLineDash([3, 2]);
          drawRoundedRect(ctx, gx, gy, gw, gh, 4);
          ctx.fillStyle = 'rgba(245, 165, 36, 0.16)';
          ctx.fill();
          ctx.strokeStyle = '#f5a524';
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '700 10px ui-monospace, Menlo, monospace';
          ctx.fillStyle = '#f5a524';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('?', gx + gw / 2, gy + gh / 2 + 0.5);
          ctx.restore();

          nextHitBoxes.push({
            x: gx,
            y: gy,
            w: gw,
            h: gh,
            title: 'Cápsula fantasma (ausente)',
            subtitle: `${missingCount} linha(s) esperada(s) não chegaram ao gerador.`,
            details: ['Revise o filtro WHERE, JOIN ou LIMIT da consulta.'],
            tone: 'ghost',
          });
        }

        ctx.font = '600 10px ui-monospace, Menlo, monospace';
        ctx.fillStyle = '#f5a524';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`+${missingCount} faltante(s)`, gStartX + totalGW / 2, gy + gh + 5);
      }

      // Highlight linked row boxes + draw smoke/steam and sparks on top
      drawHighlightedHitBoxes(ctx, nextHitBoxes, state.highlightedRowKey);
      updateAndDrawParticles(ctx, sparksRef.current, smokeRef.current, dtSec);

      ctx.restore();
      hitBoxesRef.current = nextHitBoxes;
    };

    drawOnceRef.current = () => {
      if (mode === 'sector') {
        drawSectorFrame(performance.now(), 0);
      }
    };

    const tick = (nowMs: number) => {
      rafId = null;
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      if (mode === 'orbital') {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawOrbitalFrame(nowMs, dtSec);
        ctx.restore();
      } else {
        drawSectorFrame(nowMs, dtSec);
      }

      if (!loopPaused && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (!loopPaused && rafId === null) {
        lastFrameMs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    tick(startFrameMs);
    return () => {
      drawOnceRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [mode, size, loopPaused, activeLevel.id, loadedCount, runNonce]);

  const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;

    if (mode === 'orbital') {
      const hit = bayHitBoxesRef.current.find(
        (b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h,
      );
      setHoveredBayId(hit?.bay.id ?? null);
    } else {
      const hit = hitBoxesRef.current.find(
        (b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h,
      );
      setHoveredBox(hit ?? null);
      onHoverRowKey?.(hit?.rowKey ?? null);
    }
  };

  const handleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;

    if (mode === 'orbital') {
      const hit = bayHitBoxesRef.current.find(
        (b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h,
      );
      if (
        hit &&
        hit.bay.status !== 'future' &&
        hit.bay.status !== 'locked' &&
        hit.bay.level
      ) {
        soundEngine.playClick();
        onSelectLevel(hit.bay.level.id);
      } else if (hit && hit.bay.status === 'locked') {
        soundEngine.playError();
      }
    } else {
      const hit = hitBoxesRef.current.find(
        (b) => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h,
      );
      if (hit?.action === 'inspect-silo') {
        soundEngine.playClick();
        onInspectSilo();
      }
    }
  };

  const allCoreCompleted = levels.every((lvl) => Boolean(completedLevels[lvl.id]));
  const isCoreFinale = allCoreCompleted && activeLevel.id === 'core-10';
  const totalCoreStars = levels.reduce(
    (sum, lvl) => sum + (levelStars[lvl.id] ?? (completedLevels[lvl.id] ? 3 : 0)),
    0,
  );
  const showVictoryOverlay =
    mode === 'sector' &&
    Boolean(validation?.passed) &&
    victoryVisibleForNonce === runNonce &&
    victoryDismissedForNonce !== runNonce;

  const isPointerInteractive =
    (mode === 'orbital' &&
      Boolean(hoveredBay && hoveredBay.status !== 'future' && hoveredBay.status !== 'locked')) ||
    (mode === 'sector' && hoveredBox?.action === 'inspect-silo');

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-[420px] flex-1 flex-col overflow-hidden bg-[#06090d] lg:min-h-0"
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${size.width}px`, height: `${size.height}px` }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setHoveredBayId(null);
          setHoveredBox(null);
          onHoverRowKey?.(null);
        }}
        onClick={handleClick}
        className={`block flex-1 ${isPointerInteractive ? 'cursor-pointer' : 'cursor-default'}`}
      />

      {mode === 'orbital' && !hoveredBay && (
        <div className="pointer-events-none absolute left-4 top-4 z-20 hidden max-w-[335px] items-start gap-2.5 rounded-md border border-[#2c3d54] bg-[#0e141c]/92 p-2.5 text-xs sm:flex">
          <img
            src={`${import.meta.env.BASE_URL}assets/commander-portrait.png`}
            alt="Engenheira-Chefe Helena Vance"
            width={44}
            height={44}
            className="h-11 w-11 shrink-0 rounded border border-[#3b4e68] object-cover [image-rendering:pixelated]"
          />
          <div className="space-y-0.5">
            <p className="font-mono text-[10px] font-bold text-[#f5a524]">
              ENG. VANCE // PONTE ORBITAL
            </p>
            <p className="leading-snug text-[#e8eff7]">
              {nextPendingLevel
                ? `Emergência no setor S${String(nextPendingLevel.order).padStart(2, '0')} (${nextPendingLevel.title}). Há fumaça e faíscas nos módulos em alerta.`
                : 'Todos os setores do núcleo estão estáveis! Escolha qualquer módulo para buscar 3 estrelas.'}
            </p>
          </div>
        </div>
      )}

      {mode === 'orbital' && hoveredBay && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute left-4 top-4 z-20 max-w-[285px] rounded border bg-[#121821]/95 p-3 text-xs ${hoveredBay.status === 'completed'
            ? 'border-[#2dd4a0]'
            : hoveredBay.status === 'active'
              ? 'border-[#f5a524]'
              : 'border-[#263347]'
            }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono font-bold text-[#e8eff7]">
              {hoveredBay.code} | {hoveredBay.title}
            </p>
            {hoveredBay.stars > 0 && <StarRating stars={hoveredBay.stars} size="sm" />}
          </div>
          <p className="mt-1 leading-relaxed text-[#9bb0c9]">{hoveredBay.description}</p>
          {hoveredBay.energyReward !== undefined && (
            <p className="mt-1.5 font-mono text-[#f5a524]">
              Recompensa: +{hoveredBay.energyReward} Energia
            </p>
          )}
        </div>
      )}

      {mode === 'orbital' && nextPendingLevel && (
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onSelectLevel(nextPendingLevel.id);
          }}
          className="absolute bottom-3 left-3 z-20 min-h-[36px] max-w-[calc(100%-130px)] truncate rounded border border-[#f5a524] bg-[#241c10]/95 px-3 font-mono text-xs font-bold text-[#f5a524] transition-colors hover:bg-[#f5a524] hover:text-[#0b0f14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5a524] focus-visible:ring-offset-2 focus-visible:ring-offset-[#06090d]"
        >
          Ir para S{String(nextPendingLevel.order).padStart(2, '0')}: {nextPendingLevel.title}
        </button>
      )}

      {mode === 'orbital' && (
        <button
          type="button"
          aria-pressed={loopPaused}
          onClick={() => {
            soundEngine.playClick();
            setLoopPaused((p) => !p);
          }}
          className="absolute bottom-3 right-3 z-20 min-h-[34px] rounded border border-[#263347] bg-[#0e141c]/90 px-2.5 font-mono text-[11px] text-[#9bb0c9] transition-colors hover:border-[#9bb0c9] hover:text-[#e8eff7]"
        >
          {loopPaused ? 'Retomar cena' : 'Pausar cena'}
        </button>
      )}

      {mode === 'sector' && hoveredBox && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute right-3 top-11 z-20 max-w-[245px] rounded border bg-[#121821]/95 p-2.5 text-xs ${hoveredBox.tone === 'rejected'
            ? 'border-[#f05d5e]'
            : hoveredBox.tone === 'ok'
              ? 'border-[#2dd4a0]'
              : hoveredBox.tone === 'ghost'
                ? 'border-[#f5a524]'
                : 'border-[#263347]'
            }`}
        >
          <p className="font-semibold text-[#e8eff7]">{hoveredBox.title}</p>
          <p className="mt-0.5 text-[#9bb0c9]">{hoveredBox.subtitle}</p>
          <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-[#e8eff7]">
            {hoveredBox.details.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {showVictoryOverlay && (
        <div
          role="status"
          className="absolute bottom-16 left-3 z-20 max-h-[calc(100%-84px)] w-[calc(100%-24px)] max-w-[350px] space-y-2.5 overflow-y-auto rounded-md border border-[#2dd4a0] bg-[#0d1f1a]/95 p-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-mono text-xs font-bold tracking-wide text-[#2dd4a0]">
                  {isCoreFinale ? 'NÚCLEO 100% ESTABILIZADO' : 'SETOR REPARADO'}
                </p>
                {lastStarEval && <StarRating stars={lastStarEval.stars} size="md" />}
                {lastSolveFirstTry && (
                  <span className="rounded border border-[#f5a524] bg-[#241c10] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#f5a524]">
                    Reparo de 1ª
                  </span>
                )}
              </div>
              <p className="font-mono text-xs text-[#f5a524]">
                {isCoreFinale
                  ? `+${activeLevel.energyReward} Energia | Total: ${totalCoreStars}/${levels.length * 3} estrelas`
                  : `+${activeLevel.energyReward} Energia`}
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar aviso de setor reparado"
              onClick={() => setVictoryDismissedForNonce(runNonce)}
              className="min-h-[28px] rounded border border-[#1f4d3f] px-2 font-mono text-[10px] text-[#9bb0c9] hover:text-[#e8eff7]"
            >
              X
            </button>
          </div>

          {lastStarEval && (
            <p className="text-[11.5px] leading-snug text-[#e8eff7]">
              {lastStarEval.reasonPtBr}
            </p>
          )}

          {activeLevel.takeawayPtBr && (
            <div className="rounded border border-[#1f4d3f] bg-[#091612] px-2.5 py-2">
              <p className="font-mono text-[10px] font-bold tracking-wide text-[#2dd4a0]">
                REGRA DE OURO
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#d6e9e1]">
                {activeLevel.takeawayPtBr}
              </p>
            </div>
          )}

          <TelemetryHistogram
            playerQuery={lastExecutedQuery ?? draftQuery}
            referenceQuery={activeLevel.referenceQuery}
            executionTimeMs={queryResult?.executionTimeMs ?? 1}
            bonusContract={activeLevel.bonusContract}
            bonusAchieved={bonusAchieved}
          />

          <details className="rounded border border-[#1f4d3f] bg-[#091612] px-2.5 py-1.5 text-[11px]">
            <summary className="cursor-pointer font-mono text-[10.5px] font-semibold text-[#9bb0c9] hover:text-[#e8eff7]">
              Comparar com referência
            </summary>
            <div className="mt-2 space-y-2 pb-0.5">
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-wide text-[#9bb0c9]">
                  Sua query
                </p>
                <pre className="mt-0.5 overflow-x-auto rounded border border-[#1e2a38] bg-[#0b0f14] p-2 font-mono text-[10.5px] text-[#e8eff7]">
                  {(lastExecutedQuery ?? draftQuery).trim()}
                </pre>
              </div>
              <div>
                <p className="font-mono text-[9.5px] uppercase tracking-wide text-[#2dd4a0]">
                  Referência
                </p>
                <pre className="mt-0.5 overflow-x-auto rounded border border-[#1f4d3f] bg-[#0b0f14] p-2 font-mono text-[10.5px] text-[#b8f7e2]">
                  {activeLevel.referenceQuery.trim()}
                </pre>
              </div>
            </div>
          </details>

          <div className="flex flex-wrap gap-2">
            {hasNextLevel && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onNextLevel();
                }}
                className="min-h-[36px] rounded bg-[#2dd4a0] px-3 font-mono text-xs font-bold text-[#0b0f14] hover:bg-[#5ce5b9]"
              >
                Próximo setor (Alt+Enter)
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onEnterOrbital();
              }}
              className="min-h-[36px] rounded border border-[#2dd4a0] bg-[#102620] px-3 font-mono text-xs font-medium text-[#e8eff7] hover:bg-[#16362d]"
            >
              Ver estação
            </button>
          </div>
        </div>
      )}

      {mode === 'sector' && (
        <div className="absolute bottom-2.5 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded border border-[#263347] bg-[#0e141c]/95 px-2.5 py-1.5">
          <p className="truncate font-mono text-[11px] text-[#9bb0c9]">
            {activeLevel.sceneArchetype === 'docking-bays'
              ? !hasActiveRun
                ? activeLevel.id === 'core-05'
                  ? 'Use DISTINCT e ORDER BY para enviar os 3 destinos únicos.'
                  : 'Use ORDER BY e LIMIT para alinhar as 3 naves nos berços.'
                : loopPaused
                  ? 'Atracação pausada. Passe o mouse nos berços #1 a #3.'
                  : 'Berços preenchidos na ordem do seu SQL. Passe o mouse nos berços.'
              : activeLevel.sceneArchetype === 'mutation-rack'
                ? queryResult?.dmlUnsafeAllRows
                  ? activeLevel.id === 'core-update'
                    ? 'Auto-rollback executado! Adicione WHERE ao seu UPDATE.'
                    : 'Auto-rollback executado! Adicione WHERE ao seu DELETE.'
                  : activeLevel.id === 'core-insert'
                    ? 'Use INSERT INTO ... VALUES (...) para registrar a nova baliza de socorro.'
                    : activeLevel.id === 'core-update'
                      ? 'Cuidado: UPDATE sem WHERE altera todas as válvulas e dispara sirene.'
                      : 'Cuidado: DELETE sem WHERE dispara sirene e quase apaga todos os racks.'
                : activeLevel.sceneArchetype === 'join-chamber'
                  ? !hasActiveRun
                    ? activeLevel.id === 'core-08'
                      ? 'Troque INNER JOIN por LEFT JOIN para revelar módulos com técnico NULL.'
                      : 'Use INNER JOIN e ON para cruzar as duas fontes na câmara central.'
                    : 'Pares acoplados fluindo da câmara JOIN. Passe o mouse nas cápsulas.'
                  : activeLevel.sceneArchetype === 'fusion-reactor'
                    ? !hasActiveRun
                      ? activeLevel.id === 'core-groupby'
                        ? 'Use COUNT(*) e GROUP BY para contar os equipamentos de cada setor.'
                        : activeLevel.id === 'core-09'
                          ? 'Use GROUP BY, SUM() e HAVING > 500 para isolar setores em sobrecarga.'
                          : 'Use WITH (ou subquery) com AVG() para achar unidades acima da média.'
                      : activeLevel.id === 'core-groupby'
                        ? 'Totais agrupados por setor. Passe o mouse nos blocos para detalhes.'
                        : 'Blocos de energia processados pelo reator. Passe o mouse para detalhes.'
                    : !hasActiveRun
                      ? stages.length > 2
                        ? 'Circuito pré-montado pelo seu SQL. Clique em Executar.'
                        : 'Digite WHERE, JOIN ou ORDER BY para acoplar máquinas.'
                      : isSwarmMode
                        ? `Modo Enxame (${maxInputRows} linhas)`
                        : loopPaused
                          ? 'Animação pausada. Passe o mouse nas cápsulas na esteira.'
                          : 'Fluxo contínuo na esteira. Passe o mouse nas cápsulas.'}
          </p>

          <button
            type="button"
            aria-pressed={loopPaused}
            onClick={() => {
              soundEngine.playClick();
              setLoopPaused((p) => !p);
            }}
            className="min-h-[30px] rounded border border-[#263347] bg-[#192230] px-3 font-mono text-[11px] text-[#e8eff7] transition-colors hover:border-[#f5a524]"
          >
            {loopPaused ? 'Ativar animação' : 'Pausar animação'}
          </button>
        </div>
      )}
    </div>
  );
}
