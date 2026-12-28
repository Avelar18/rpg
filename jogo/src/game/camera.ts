// Câmera atrás do personagem: matemática pura (testável no QA).
// O yaw é a direção de visão no mapa; ele persegue a direção do Kael com
// mola criticamente amortecida, então o personagem fica sempre de costas
// e a vista gira suave junto quando ele vira — sem salto, sem enjoo.

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export interface CameraYawState {
  yaw: number;
  vel: number;
}

/** Um passo da mola do yaw em direção à direção do personagem. */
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

/**
 * Converte o joystick/teclas (tela) para direção do mundo, relativo à
 * câmera: cima = para onde o Kael olha, direita = direita da tela.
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
  worldX: number;
  worldY: number;
}

/**
 * Joystick ancorado: a direção do mundo é fixada quando o jogador aponta
 * para um lado. Segurando o mesmo lado, a câmera gira para trás do Kael
 * sem inverter o movimento (segurar "para baixo" faz ele virar para a
 * câmera, a câmera gira junto e ele continua de costas, andando reto).
 * Só quando o jogador muda de lado (>~28°) a direção é recalculada.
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
  if (!next || Math.abs(angleDiff(rawAngle, next.rawAngle)) > 0.5) {
    const dir = cameraRelativeDirection(cameraYaw, rawX, rawY);
    next = { rawAngle, worldX: dir.x, worldY: dir.y };
  }
  return { anchor: next, moveX: next.worldX * mag, moveY: next.worldY * mag };
}
