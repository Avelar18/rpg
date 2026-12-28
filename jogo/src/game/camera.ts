// Câmera orbital livre: matemática pura (testável no QA).
// Quem manda no ângulo é o jogador — arrastar na tela (celular) ou com o
// mouse (PC) gira ao redor do Kael, pinça/roda aproxima e afasta. A câmera
// NÃO persegue a direção dele: virar o personagem não gira a vista nem
// trava o movimento. Só existe uma tendência bem leve de alinhar atrás
// dele depois de andar um bom tempo sem o jogador mexer na câmera, e o
// toque duplo recentraliza atrás dele na hora, se o jogador quiser.

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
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
  const diff = angleDiff(targetAngle, state.yaw);
  const accel = omega * omega * diff - 2 * omega * state.vel;
  const vel = Math.max(-4.8, Math.min(4.8, state.vel + accel * dt));
  const yaw = state.yaw + vel * dt;
  if (Math.abs(diff) < 0.002 && Math.abs(vel) < 0.01) {
    return { yaw: targetAngle, vel: 0 };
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

export const ORBIT_DEFAULT_PITCH = 0.43;
export const ORBIT_DEFAULT_DIST = 8.6;
export const ORBIT_MIN_PITCH = 0.16;
export const ORBIT_MAX_PITCH = 1.02;
export const ORBIT_MIN_DIST = 5.2;
export const ORBIT_MAX_DIST = 12.5;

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
    yaw: state.yaw + dx * 0.0052,
    pitch: clamp(state.pitch + dy * 0.0038, ORBIT_MIN_PITCH, ORBIT_MAX_PITCH),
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
    dist: clamp(state.dist / factor, ORBIT_MIN_DIST, ORBIT_MAX_DIST),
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
  const idle = state.idle + dt;
  const moveTime = moving ? state.moveTime + dt : Math.max(0, state.moveTime - dt * 2);
  if (state.recentering) {
    const next = stepCameraYaw({ yaw: state.yaw, vel: state.vel }, playerAngle, dt, 3.4);
    const ease = Math.min(1, dt * 3.2);
    return {
      ...state,
      yaw: next.yaw,
      vel: next.vel,
      pitch: state.pitch + (ORBIT_DEFAULT_PITCH - state.pitch) * ease,
      dist: state.dist + (ORBIT_DEFAULT_DIST - state.dist) * ease,
      idle,
      moveTime,
      recentering: Math.abs(angleDiff(playerAngle, next.yaw)) > 0.02,
    };
  }
  let yaw = state.yaw;
  if (idle > 6 && moveTime > 3) {
    const diff = angleDiff(playerAngle, yaw);
    const maxStep = 0.09 * dt; // ~5°/s: tendência, não prisão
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
  const m = Math.hypot(rawX, rawY) || 1;
  const ux = rawX / m;
  const uy = rawY / m;
  const fwdX = Math.cos(yaw);
  const fwdY = Math.sin(yaw);
  const rightX = -Math.sin(yaw);
  const rightY = Math.cos(yaw);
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
  const mag = Math.min(1, Math.hypot(rawX, rawY));
  if (mag < 0.12) return { anchor: null, moveX: 0, moveY: 0 };
  const rawAngle = Math.atan2(rawY, rawX);
  let next = anchor;
  if (
    !next
    || Math.abs(angleDiff(rawAngle, next.rawAngle)) > 0.5
    || Math.abs(angleDiff(cameraYaw, next.cameraYaw)) > 0.12
  ) {
    const dir = cameraRelativeDirection(cameraYaw, rawX, rawY);
    next = { rawAngle, cameraYaw, worldX: dir.x, worldY: dir.y };
  }
  return { anchor: next, moveX: next.worldX * mag, moveY: next.worldY * mag };
}
