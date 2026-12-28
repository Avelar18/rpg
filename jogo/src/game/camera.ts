// Câmera orbital livre: matemática pura (testável no QA).
// Quem manda no ângulo é o jogador — arrastar na tela (celular) ou com o
// mouse (PC) gira ao redor do Kael, pinça/roda aproxima e afasta. A câmera
// NÃO persegue a direção dele: virar o personagem não gira a vista nem
// trava o movimento. Só existe uma tendência bem leve de alinhar atrás
// dele depois de andar um bom tempo sem o jogador mexer na câmera, e o
// toque duplo recentraliza atrás dele na hora, se o jogador quiser.

export function angleDiff(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  const tau = Math.PI * 2;
  const delta = (a - b) % tau;
  return Number.isFinite(delta)
    ? ((delta + Math.PI) % tau + tau) % tau - Math.PI
    : 0;
}

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));

export interface CameraYawState {
  yaw: number;
  vel: number;
}

/** Mola do yaw — usada só no recentralizar (toque duplo), nunca no andar. */
export function stepCameraYaw(
  state: CameraYawState,
  targetAngle: number,
  dt: number,
  omega: number,
): CameraYawState {
  const safeYaw = Number.isFinite(state.yaw) ? state.yaw : 0;
  const safeTarget = Number.isFinite(targetAngle) ? targetAngle : safeYaw;
  const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
  const safeOmega = Number.isFinite(omega) ? clamp(omega, 0, 12) : 0;
  const safeVel = Number.isFinite(state.vel) ? state.vel : 0;
  const diff = angleDiff(safeTarget, safeYaw);
  const accel = safeOmega * safeOmega * diff - 2 * safeOmega * safeVel;
  const vel = clamp(safeVel + accel * safeDt, -4.8, 4.8);
  const yaw = safeYaw + vel * safeDt;
  if (Math.abs(diff) < 0.002 && Math.abs(vel) < 0.01) {
    return { yaw: safeTarget, vel: 0 };
  }
  return { yaw, vel };
}

export interface OrbitState {
  /** Direção de visão no mapa (rad): para onde a câmera olha. */
  yaw: number;
  /** Elevação da câmera sobre o Kael (rad): baixo = perto do chão. */
  pitch: number;
  /** Distância da câmera ao Kael (m). */
  dist: number;
  /** Segundos desde o último arrasto/zoom do jogador. */
  idle: number;
  /** Segundos andando sem parar (para a tendência leve de alinhar). */
  moveTime: number;
  /** Velocidade angular do recentralizar (toque duplo). */
  vel: number;
  /** Recentralizando atrás do Kael a pedido do jogador. */
  recentering: boolean;
}

// Mundo em escala grande (árvores/casas bem maiores): câmera um pouco
// mais alta e afastada por padrão para enxergar por cima das copas e
// das ruas largas, sem perder o Kael de vista.
export const ORBIT_DEFAULT_PITCH = 0.8; // enquadramento isométrico inclinado estilo ARPG
export const ORBIT_DEFAULT_DIST = 10.4;
export const ORBIT_MIN_PITCH = 0.22;
export const ORBIT_MAX_PITCH = 1.22;
export const ORBIT_MIN_DIST = 5.4;
export const ORBIT_MAX_DIST = 14.5;

export function newOrbitState(yaw: number): OrbitState {
  return {
    yaw,
    pitch: ORBIT_DEFAULT_PITCH,
    dist: ORBIT_DEFAULT_DIST,
    idle: 0,
    moveTime: 0,
    vel: 0,
    recentering: false,
  };
}

/** Arrasto do jogador: dx gira ao redor, dy sobe/desce a câmera. */
export function applyOrbitDrag(
  state: OrbitState,
  dx: number,
  dy: number,
): OrbitState {
  return {
    ...state,
    yaw: (Number.isFinite(state.yaw) ? state.yaw : 0) + (Number.isFinite(dx) ? clamp(dx, -2000, 2000) : 0) * 0.0052,
    pitch: clamp((Number.isFinite(state.pitch) ? state.pitch : ORBIT_DEFAULT_PITCH)
      + (Number.isFinite(dy) ? clamp(dy, -2000, 2000) : 0) * 0.0038, ORBIT_MIN_PITCH, ORBIT_MAX_PITCH),
    idle: 0,
    vel: 0,
    recentering: false,
  };
}

/** Pinça/roda do mouse: factor > 1 aproxima, < 1 afasta. */
export function applyOrbitZoom(state: OrbitState, factor: number): OrbitState {
  if (!Number.isFinite(factor) || factor <= 0) return state;
  return {
    ...state,
    dist: clamp((Number.isFinite(state.dist) ? state.dist : ORBIT_DEFAULT_DIST) / factor, ORBIT_MIN_DIST, ORBIT_MAX_DIST),
    idle: 0,
    recentering: false,
  };
}

/** Toque duplo: volta para trás do Kael, suave, a pedido do jogador. */
export function recenterOrbit(state: OrbitState): OrbitState {
  return { ...state, idle: 0, recentering: true };
}

/**
 * Um quadro da câmera orbital. Sem arrasto recente e sem recentralizar,
 * o yaw fica onde o jogador deixou — virar o Kael não gira a câmera.
 * A única exceção é a tendência leve: após 6 s sem mexer na câmera e
 * 3 s andando direto, ela desliza no máximo ~5°/s em direção às costas
 * dele (nunca prende: qualquer arrasto cancela na hora).
 */
export function stepOrbitCamera(
  state: OrbitState,
  playerAngle: number,
  moving: boolean,
  dt: number,
): OrbitState {
  const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
  const safeYaw = Number.isFinite(state.yaw) ? state.yaw : 0;
  const safePlayerAngle = Number.isFinite(playerAngle) ? playerAngle : safeYaw;
  const idle = (Number.isFinite(state.idle) ? Math.max(0, state.idle) : 0) + safeDt;
  const priorMoveTime = Number.isFinite(state.moveTime) ? Math.max(0, state.moveTime) : 0;
  const moveTime = moving ? priorMoveTime + safeDt : Math.max(0, priorMoveTime - safeDt * 2);
  if (state.recentering) {
    const next = stepCameraYaw({ yaw: state.yaw, vel: state.vel }, safePlayerAngle, safeDt, 3.4);
    const ease = Math.min(1, safeDt * 3.2);
    return {
      ...state,
      yaw: next.yaw,
      vel: next.vel,
      pitch: state.pitch + (ORBIT_DEFAULT_PITCH - state.pitch) * ease,
      dist: state.dist + (ORBIT_DEFAULT_DIST - state.dist) * ease,
      idle,
      moveTime,
      recentering: Math.abs(angleDiff(safePlayerAngle, next.yaw)) > 0.02,
    };
  }
  let yaw = safeYaw;
  if (idle > 6 && moveTime > 3) {
    const diff = angleDiff(safePlayerAngle, yaw);
    const maxStep = 0.09 * safeDt; // ~5°/s: tendência, não prisão
    yaw += clamp(diff, -maxStep, maxStep);
  }
  return { ...state, yaw, vel: 0, idle, moveTime };
}

/**
 * Converte o joystick/teclas (tela) para direção do mundo, relativo à
 * câmera atual: cima = para onde a câmera olha, direita = direita da tela.
 * Como a câmera é livre, o Kael pode andar de frente, de lado ou de costas
 * para ela — o movimento nunca inverte.
 */
export function cameraRelativeDirection(
  yaw: number,
  rawX: number,
  rawY: number,
): { x: number; y: number } {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const m = Math.hypot(x, y) || 1;
  const ux = x / m;
  const uy = y / m;
  const fwdX = Math.cos(safeYaw);
  const fwdY = Math.sin(safeYaw);
  const rightX = -Math.sin(safeYaw);
  const rightY = Math.cos(safeYaw);
  return {
    x: rightX * ux + fwdX * -uy,
    y: rightY * ux + fwdY * -uy,
  };
}

export interface InputAnchor {
  rawAngle: number;
  cameraYaw: number;
  worldX: number;
  worldY: number;
}

/**
 * Joystick relativo à câmera orbital: a direção do mundo é recalculada
 * quando o jogador muda de lado no joystick OU quando ele gira a câmera
 * (arrasto), para "cima" continuar sendo "para longe da câmera" na tela.
 * Girar o Kael, por si só, nunca muda a direção do movimento.
 */
export function resolveAnchoredMove(
  anchor: InputAnchor | null,
  rawX: number,
  rawY: number,
  cameraYaw: number,
): { anchor: InputAnchor | null; moveX: number; moveY: number } {
  const x = Number.isFinite(rawX) ? rawX : 0;
  const y = Number.isFinite(rawY) ? rawY : 0;
  const safeYaw = Number.isFinite(cameraYaw) ? cameraYaw : 0;
  const mag = Math.min(1, Math.hypot(x, y));
  if (!Number.isFinite(mag) || mag < 0.12) return { anchor: null, moveX: 0, moveY: 0 };
  const rawAngle = Math.atan2(y, x);
  let next = anchor;
  if (
    !next
    || Math.abs(angleDiff(rawAngle, next.rawAngle)) > 0.5
    || Math.abs(angleDiff(safeYaw, next.cameraYaw)) > 0.12
  ) {
    const dir = cameraRelativeDirection(safeYaw, x, y);
    next = { rawAngle, cameraYaw: safeYaw, worldX: dir.x, worldY: dir.y };
  }
  return { anchor: next, moveX: next.worldX * mag, moveY: next.worldY * mag };
}

/**
 * Fade anti-oclusão de árvore (unidades do mapa): se a copa está entre a
 * câmera e o Kael — ou colada na câmera — devolve a opacidade alvo baixa
 * (0,14: dá para ver o herói através dela); fora do caminho, 1. A borda
 * é suave (smoothstep na distância perpendicular) para não piscar quando
 * o jogador orbita. Árvore atrás do Kael nunca some: ela é cenário.
 */
export function treeOcclusionFade(
  camX: number, camY: number,
  playerX: number, playerY: number,
  treeX: number, treeY: number,
  canopyRadius: number,
): number {
  const values = [camX, camY, playerX, playerY, treeX, treeY, canopyRadius];
  if (!values.every(Number.isFinite) || canopyRadius <= 0) return 1;
  const dx = playerX - camX;
  const dy = playerY - camY;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1) return 1;
  const t = ((treeX - camX) * dx + (treeY - camY) * dy) / len2;
  const camDist = Math.hypot(treeX - camX, treeY - camY);
  // Copa colada na câmera tampa a tela inteira mesmo fora do eixo exato.
  const nearCamera = camDist < canopyRadius * 1.15;
  if (!nearCamera && (t < 0.04 || t > 0.94)) return 1;
  const qx = camX + dx * Math.max(0, Math.min(1, t)) - treeX;
  const qy = camY + dy * Math.max(0, Math.min(1, t)) - treeY;
  const perp = Math.hypot(qx, qy);
  const edge = canopyRadius * 1.08;
  if (!nearCamera && perp >= edge) return 1;
  const closeness = nearCamera
    ? 1
    : 1 - Math.max(0, Math.min(1, (perp - canopyRadius * 0.55) / (edge - canopyRadius * 0.55)));
  const smooth = closeness * closeness * (3 - 2 * closeness);
  return 1 - smooth * 0.86;
}
