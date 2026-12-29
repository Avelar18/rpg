// Motor do jogo: mundo aberto, combate hack and slash, IA e chefão.
// A apresentação é 3D (renderer3d.ts); o desenho canvas 2D abaixo é o
// fallback se o WebGL não estiver disponível.
import type { Item, SaveState } from "../save";
import { computeStats, xpForNext, OBJECTIVES, REGION_LEVELS, rollItem, itemSellValue, itemPower, RARITY_COLOR, weaponStyleFor, type Stats } from "./data";
import {
  WORLD_W,
  WORLD_H,
  REGIONS,
  PATHS,
  OBSTACLES,
  obstaclesNear,
  GATE,
  PUDDLES,
  TORCHES,
  CHESTS,
  ENEMY_SPAWNS,
  NPCS,
  CITY_LIFE,
  DUNGEON,
  ENTERABLE_HOUSES,
  enterableHouseAt,
  terrainHeight,
  SAFE_ZONES,
  safeZoneAt,
  KEY_POS,
  regionAt,
  type EnemyKind,
  type Obstacle,
} from "./world";

export type GameEvent =
  | { type: "death" }
  | { type: "boss-intro" }
  | { type: "boss-defeated" }
  | { type: "levelup"; level: number }
  | { type: "toast"; text: string }
  | { type: "region"; name: string }
  | { type: "save" }
  | { type: "sound"; name: SoundName };

export type SoundName =
  | "swing"
  | "hit"
  | "crit"
  | "dash"
  | "special"
  | "hurt"
  | "die"
  | "coin"
  | "potion"
  | "levelup"
  | "chest"
  | "key"
  | "gate"
  | "boss"
  | "bolt"
  | "slam"
  | "heavy"
  | "dagger"
  | "staff"
  | "spear"
  | "scythe";

export interface InteractTarget {
  kind: "marta" | "prisioneiro" | "mercador" | "bau" | "chave" | "portao";
  label: string;
  id?: string;
}

export interface TutorialHint {
  id: "mover" | "marta" | "atacar" | "esquivar" | "especial" | "loot" | "equipar" | "pocao";
  text: string;
  action: string;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  angle: number;
  speed: number;
  damage: number;
  xp: number;
  gold: number;
  radius: number;
  state: "idle" | "chase" | "windup" | "recover" | "return" | "dead" | "dormant";
  timer: number;
  attackCd: number;
  flash: number;
  kx: number; // velocidade de empurrão do golpe (decai com atrito)
  ky: number;
  walkPhase: number;
  power: number;
  level: number;
  name: string;
  // chefão
  summonStage?: number;
  specialTimer?: number;
  windupTotal: number;
  elite: boolean;
  affixes: string[];
  attackKind: "melee" | "ranged" | "slam" | "charge" | "radial";
  supportTimer: number;
  chargeVx?: number;
  chargeVy?: number;
}

export interface AmbientNpc {
  id: number; role: string; town: string;
  x: number; y: number; angle: number; speed: number;
  route: { x: number; y: number }[]; target: number;
  pause: number; walkPhase: number; moving: boolean; hue: number;
}
export interface CityGuard {
  id: number; town: string;
  x: number; y: number; homeX: number; homeY: number; angle: number;
  state: "patrulha" | "interceptando" | "atacando" | "voltando" | "socorrendo";
  targetId: number | null; attackCd: number; walkPhase: number; moving: boolean;
  // Socorrendo o Kael fora da borda (com leash: longe demais, volta à base).
  assisting: boolean;
  // Tempo preso em obstáculo (para contornar deslizando e trocar de lado).
  stuck: number;
  zoneX: number; zoneY: number; zoneR: number;
}

export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  hostile: boolean;
  life: number;
  kind: "bolt" | "eclipse" | "arcano";
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
}

export interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  size: number;
}

export interface Drop {
  kind: "gold" | "potion" | "item";
  item?: Item;
  x: number;
  y: number;
  vx: number;
  vy: number;
  amount: number;
  life: number;
}

const ENEMY_BASE: Record<
  EnemyKind,
  { hp: number; speed: number; damage: number; xp: number; gold: number; radius: number }
> = {
  // Balanceamento (playtest 2026-12-28): o comum caía em 2-3 golpes e
  // Malachar em ~12 s de spam no nível 1. Vida/dano sobem para o combo
  // inteiro importar e o chefão exigir esquiva, sem virar esponja no
  // nível esperado (3-5, com a lâmina da Marta).
  cultista: { hp: 88, speed: 196, damage: 14, xp: 22, gold: 11, radius: 20 },
  arqueiro: { hp: 62, speed: 158, damage: 13, xp: 26, gold: 14, radius: 19 },
  bruto: { hp: 300, speed: 104, damage: 30, xp: 70, gold: 52, radius: 34 },
  chefao: { hp: 1650, speed: 152, damage: 26, xp: 260, gold: 340, radius: 44 },
  necromante: { hp: 88, speed: 142, damage: 17, xp: 38, gold: 24, radius: 20 },
  cavaleiro: { hp: 185, speed: 156, damage: 22, xp: 48, gold: 34, radius: 24 },
  espectro: { hp: 58, speed: 248, damage: 15, xp: 34, gold: 18, radius: 18 },
  golem: { hp: 420, speed: 84, damage: 36, xp: 85, gold: 68, radius: 38 },
  cacador: { hp: 72, speed: 198, damage: 16, xp: 36, gold: 22, radius: 19 },
};

function dist(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}
function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Compacta arrays de efeitos sem criar um novo array a cada frame. */
function compactByLife<T extends { life: number }>(items: T[]) {
  let write = 0;
  for (let read = 0; read < items.length; read++) {
    const item = items[read];
    if (item && item.life > 0) items[write++] = item;
  }
  items.length = write;
}

export class Game {
  save: SaveState;
  stats: Stats;
  paused = false;
  private onEvent: (e: GameEvent) => void;
  private rngState = 0x6d2b79f5;

  /** PRNG Mulberry32: previsível para QA e independente de Math.random global. */
  private random() {
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // jogador
  px: number;
  py: number;
  hp: number;
  energy = 60;
  angle = -Math.PI / 2;
  moveX = 0;
  moveY = 0;
  private velocityX = 0;
  private velocityY = 0;
  private swingTimer = 0;
  private swingDuration = 0.26;
  private swingStep = -1;
  private swingCd = 0;
  private swingHitDone = false;
  private attackBuffer = 0;
  private dashTimer = 0;
  private dashCd = 0;
  private dashVx = 0;
  private dashVy = 0;
  private iframes = 0;
  private hurtFlash = 0;
  private walkPhase = 0;
  private specialTimer = 0;
  private specialDuration = 0.45;
  private insideHouseId: string | null = null;
  combo = 0;
  private comboTimer = 0;
  dead = false;

  enemies: Enemy[] = [];
  ambientNpcs: AmbientNpc[] = [];
  cityGuards: CityGuard[] = [];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private drops: Drop[] = [];
  private nextId = 1;
  private shake = 0;
  private hitStop = 0; // congelamento curtíssimo ao acertar (peso do golpe)
  private impacts: { x: number; y: number; crit: boolean; kill: boolean; life: number }[] = [];
  private time = 0;
  private regionName = "";
  private bossIntroDone = false;
  private saveTimer = 0;
  private queuedAttack = false;
  private queuedDash = false;
  private queuedSpecial = false;
  private queuedPotion = false;
  // efeitos gráficos: cinzas ambientes, rastro (motion blur do dash), ruído procedural
  private ash: { x: number; y: number; vx: number; vy: number; size: number; phase: number }[] = [];
  private trail: { x: number; y: number; angle: number; life: number }[] = [];
  private noisePattern: CanvasPattern | null = null;
  private dustTimer = 0;
  // Game design: onboarding contextual, pity de loot, morte que ensina.
  private tutorialDone = false;
  private tutorialFlags = { moved: false, attacked: false, dashed: false, special: false, looted: false, equipped: false };
  private movedDistance = 0;
  private killsSinceItem = 0;
  private lastHurtSource = "";
  private levelUpTimer = 0;

  constructor(save: SaveState, onEvent: (e: GameEvent) => void) {
    this.save = save;
    this.onEvent = onEvent;
    // Mesma gravação inicial gera a mesma sequência de encontros e recompensas.
    let seed = 2166136261;
    const seedText = [save.stage, save.level, save.x, save.y, save.gold, save.kills].join(":");
    for (let i = 0; i < seedText.length; i++) {
      seed ^= seedText.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    this.rngState = seed >>> 0 || 0x6d2b79f5;
    this.stats = computeStats(save);
    this.px = save.x;
    this.py = save.y;
    this.hp = this.stats.maxHp;
    this.spawnEnemies();
    this.spawnCityLife();
    this.tutorialDone = save.kills >= 3 || save.level > 1 || save.stage === "chefao" || save.stage === "vitoria";
    this.tutorialFlags.attacked = save.kills > 0;
    this.tutorialFlags.looted = save.inventory.length > 0;
    this.tutorialFlags.moved = save.stage !== "falar-marta" && save.stage !== "intro";
    this.regionName = regionAt(this.px, this.py).name;
  }

  private spawnEnemies() {
    this.enemies = [];
    for (const s of ENEMY_SPAWNS) {
      if (s.kind === "chefao" && this.save.stage === "vitoria") continue;
      this.enemies.push(this.makeEnemy(s.kind, s.x, s.y, s.power));
    }
  }

  private spawnCityLife() {
    this.ambientNpcs = [];
    this.cityGuards = [];
    let id = 1;
    for (const city of CITY_LIFE) {
      // Dois moradores por rota, defasados: a cidade nunca fica vazia.
      city.routes.forEach((routeDef, routeIndex) => {
        for (let copy = 0; copy < 2; copy++) {
          const start = (routeIndex * 2 + copy * 3) % routeDef.points.length;
          const point = routeDef.points[start]!;
          this.ambientNpcs.push({
            id: id++, role: routeDef.role, town: city.zone.name,
            x: point.x, y: point.y, angle: this.random() * Math.PI * 2,
            speed: 42 + this.random() * 34,
            route: routeDef.points, target: (start + 1) % routeDef.points.length,
            pause: this.random() * 2.5, walkPhase: this.random() * 6,
            moving: false, hue: (routeIndex * 47 + copy * 83) % 360,
          });
        }
      });
      for (const post of city.guardPosts) {
        this.cityGuards.push({
          id: id++, town: city.zone.name,
          x: post.x, y: post.y, homeX: post.x, homeY: post.y, angle: post.angle,
          state: "patrulha", targetId: null, attackCd: 0, assisting: false, stuck: 0,
          walkPhase: this.random() * 6, moving: false,
          zoneX: city.zone.x, zoneY: city.zone.y, zoneR: city.zone.r,
        });
      }
    }
  }

  private turnToward(current: number, target: number, dt: number, speed = 5.5) {
    return current + angleDiff(target, current) * Math.min(1, dt * speed);
  }

  private updateCityLife(dt: number) {
    for (const npc of this.ambientNpcs) {
      const near = Math.abs(npc.x - this.px) < 1500 && Math.abs(npc.y - this.py) < 1500;
      npc.moving = false;
      if (!near) continue; // longe da câmera não anima (celular)
      if (npc.pause > 0) { npc.pause -= dt; continue; }
      const target = npc.route[npc.target]!;
      const d = dist(npc.x, npc.y, target.x, target.y);
      if (d < 26) {
        npc.target = (npc.target + 1) % npc.route.length;
        npc.pause = 1.2 + this.random() * 4.2; // rotina: para, olha, segue
        continue;
      }
      npc.angle = this.turnToward(npc.angle, Math.atan2(target.y - npc.y, target.x - npc.x), dt, 4.5);
      const step = Math.min(d, npc.speed * dt);
      npc.x += Math.cos(npc.angle) * step;
      npc.y += Math.sin(npc.angle) * step;
      npc.walkPhase += dt * (6 + npc.speed * 0.055);
      npc.moving = true;
      this.collide(npc, 16);
    }
    for (const guard of this.cityGuards) {
      guard.attackCd -= dt;
      guard.moving = false;
      const playerZoneDist = dist(this.px, this.py, guard.zoneX, guard.zoneY);
      // Leash do socorro: Kael afastou demais da cidade, o guarda volta à base.
      if (guard.assisting && playerZoneDist > guard.zoneR + 780) {
        guard.assisting = false;
        guard.targetId = null;
      }
      // Ameaça de socorro: Kael sendo atacado perto da borda (fora da safe,
      // mas ainda ao alcance da cidade) — o guarda pode sair para ajudar.
      let assistThreat: Enemy | null = null;
      if (guard.assisting && guard.targetId !== null) {
        const current = this.enemies.find((e) => e.id === guard.targetId);
        if (current && current.state !== "dead" && current.state !== "dormant"
          && dist(current.x, current.y, guard.zoneX, guard.zoneY) <= guard.zoneR + 860) {
          assistThreat = current;
        } else {
          guard.assisting = false;
          guard.targetId = null;
        }
      }
      if (!assistThreat && !this.dead && playerZoneDist > guard.zoneR - 40
        && playerZoneDist <= guard.zoneR + 430) {
        let best = Infinity;
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant" || e.kind === "chefao") continue;
          if (e.state !== "chase" && e.state !== "windup") continue;
          if (dist(e.x, e.y, this.px, this.py) > 560) continue;
          if (dist(e.x, e.y, guard.zoneX, guard.zoneY) > guard.zoneR + 600) continue;
          const score = dist(guard.homeX, guard.homeY, e.x, e.y);
          if (score < best) { best = score; assistThreat = e; }
        }
        if (assistThreat && best > 820) assistThreat = null;
        if (assistThreat) {
          // Só os 3 guardas mais perto do posto saem; a cidade não fica vazia.
          const closer = this.cityGuards.filter((other) => other !== guard
            && other.zoneX === guard.zoneX && other.zoneY === guard.zoneY
            && dist(other.homeX, other.homeY, assistThreat!.x, assistThreat!.y) < best).length;
          if (closer >= 3) assistThreat = null;
        }
      }
      // Mob ameaçando a safe: perto da borda ou tentando entrar.
      let threat: Enemy | null = assistThreat;
      let threatScore = assistThreat ? 0 : Infinity;
      if (!threat) {
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant" || e.kind === "chefao") continue;
          const zoneDist = dist(e.x, e.y, guard.zoneX, guard.zoneY);
          const threatening = e.state === "chase" || e.state === "windup" || zoneDist < guard.zoneR + 135;
          if (!threatening || zoneDist > guard.zoneR + 330) continue;
          if (dist(guard.homeX, guard.homeY, e.x, e.y) > 620) continue;
          const score = dist(guard.x, guard.y, e.x, e.y) + Math.max(0, zoneDist - guard.zoneR) * 0.35;
          if (score < threatScore) { threatScore = score; threat = e; }
        }
      }
      const moveGuard = (tx: number, ty: number, speed: number) => {
        const td = dist(guard.x, guard.y, tx, ty);
        if (td <= 10) return;
        const a = Math.atan2(ty - guard.y, tx - guard.x);
        const beforeX = guard.x, beforeY = guard.y;
        guard.x += Math.cos(a) * Math.min(td, speed * dt);
        guard.y += Math.sin(a) * Math.min(td, speed * dt);
        this.collide(guard, 17);
        // Contorna casa/muro deslizando de lado em vez de travar; se ficar
        // preso, troca o lado do desvio até achar a passagem.
        if (Math.hypot(guard.x - beforeX, guard.y - beforeY) < speed * dt * 0.35) {
          guard.stuck += dt;
          // Lado do desvio: o que aproxima do destino; preso por muito
          // tempo num bolso entre obstáculos, tenta o outro lado.
          const step = speed * 1.05 * dt;
          const candA = { x: guard.x + Math.cos(a + Math.PI / 2) * step, y: guard.y + Math.sin(a + Math.PI / 2) * step };
          const candB = { x: guard.x + Math.cos(a - Math.PI / 2) * step, y: guard.y + Math.sin(a - Math.PI / 2) * step };
          let side = dist(candA.x, candA.y, tx, ty) <= dist(candB.x, candB.y, tx, ty) ? 1 : -1;
          if (guard.stuck > 1.8) side = -side;
          guard.x += Math.cos(a + side * Math.PI / 2) * step;
          guard.y += Math.sin(a + side * Math.PI / 2) * step;
          this.collide(guard, 17);
        } else {
          guard.stuck = 0;
        }
        guard.moving = true;
      };
      if (threat && threatScore < 760) {
        const assisting = threat === assistThreat;
        if (assisting && !guard.assisting) {
          this.floater(guard.x, guard.y - 52, "Segura, Kael!", "#f3d97b", 13);
        }
        guard.assisting = assisting;
        guard.targetId = threat.id;
        const d = dist(guard.x, guard.y, threat.x, threat.y);
        guard.angle = this.turnToward(guard.angle, Math.atan2(threat.y - guard.y, threat.x - guard.x), dt, 8);
        const reach = assisting ? 104 : 128;
        if (d > reach) {
          if (assisting) {
            // Socorro: sai da cidade e vai direto no mob que ataca o Kael.
            guard.state = "socorrendo";
            moveGuard(threat.x, threat.y, 278);
          } else {
            guard.state = "interceptando";
            // Intercepta na borda da safe.
            const zoneDist = Math.max(1, dist(threat.x, threat.y, guard.zoneX, guard.zoneY));
            const ux = (threat.x - guard.zoneX) / zoneDist;
            const uy = (threat.y - guard.zoneY) / zoneDist;
            const sideOffset = guard.id % 2 === 0 ? 58 : -58;
            const tx = guard.zoneX + ux * (guard.zoneR - 18) - uy * sideOffset;
            const ty = guard.zoneY + uy * (guard.zoneR - 18) + ux * sideOffset;
            if (dist(guard.x, guard.y, tx, ty) > 18) moveGuard(tx, ty, 238);
          }
        } else {
          guard.state = "atacando";
          if (guard.attackCd <= 0) {
            guard.attackCd = 0.85;
            threat.hp -= 34;
            threat.flash = 0.18;
            const a = Math.atan2(threat.y - guard.y, threat.x - guard.x);
            threat.kx += Math.cos(a) * 330;
            threat.ky += Math.sin(a) * 330;
            if (threat.state === "idle") threat.state = "return";
            this.floater(threat.x, threat.y - threat.radius - 18, "Recue!", "#f3d97b", 13);
            this.burst(threat.x, threat.y, 8, "#f3d97b", 170);
            this.onEvent({ type: "sound", name: "hit" });
            if (threat.hp <= 0 && threat.state !== "dead") {
              guard.assisting = false;
              guard.targetId = null;
              this.killEnemy(threat);
            }
          }
        }
      } else {
        guard.assisting = false;
        guard.targetId = null;
        const d = dist(guard.x, guard.y, guard.homeX, guard.homeY);
        if (d > 24) {
          guard.state = "voltando";
          guard.angle = this.turnToward(guard.angle, Math.atan2(guard.homeY - guard.y, guard.homeX - guard.x), dt, 6);
          moveGuard(guard.homeX, guard.homeY, 218);
        } else {
          guard.state = "patrulha";
          // Patrulha curta ao redor do posto, olhando para fora da cidade.
          const sway = Math.sin(this.time * 0.45 + guard.id * 1.7) * 52;
          const outward = Math.atan2(guard.homeY - guard.zoneY, guard.homeX - guard.zoneX);
          const tx = guard.homeX + Math.cos(outward + Math.PI / 2) * sway;
          const ty = guard.homeY + Math.sin(outward + Math.PI / 2) * sway;
          if (dist(guard.x, guard.y, tx, ty) > 8) moveGuard(tx, ty, 58);
          guard.angle = this.turnToward(guard.angle, outward + Math.sin(this.time * 0.3 + guard.id) * 0.35, dt, 3.5);
        }
      }
      if (guard.moving) guard.walkPhase += dt * 9;
      this.collide(guard, 17);
      // Leash absoluto: socorrendo, o guarda pode sair até bem além da borda;
      // patrulhando/interceptando, fica na cidade e na beira dela.
      const maxZoneDist = guard.state === "socorrendo" || guard.state === "atacando" || guard.state === "voltando"
        ? guard.zoneR + 860
        : guard.zoneR + 170;
      const zd = dist(guard.x, guard.y, guard.zoneX, guard.zoneY);
      if (zd > maxZoneDist) {
        guard.x = guard.zoneX + ((guard.x - guard.zoneX) / zd) * maxZoneDist;
        guard.y = guard.zoneY + ((guard.y - guard.zoneY) / zd) * maxZoneDist;
      }
    }
  }

  private makeEnemy(kind: EnemyKind, x: number, y: number, power: number): Enemy {
    const b = ENEMY_BASE[kind];
    const hp = Math.round(b.hp * power);
    const kindBonus = kind === "chefao" ? 6 : kind === "golem" || kind === "bruto" ? 3 : kind === "cavaleiro" || kind === "necromante" ? 2 : 0;
    const level = Math.max(1, Math.round(1 + (power - 0.8) * 6) + kindBonus);
    const names: Record<EnemyKind, string> = {
      cultista: "Cultista do Eclipse", arqueiro: "Esqueleto Arqueiro", bruto: "Bruto Corrompido",
      chefao: "Malachar", necromante: "Necromante", cavaleiro: "Cavaleiro Caído",
      espectro: "Espectro", golem: "Golem de Cinzas", cacador: "Caçador Sombrio",
    };
    const elite = kind !== "chefao" && power >= 1.45;
    const affixPool = ["Veloz", "Blindado", "Vampírico", "Explosivo", "Espinhoso"];
    const affixes = elite
      ? [affixPool[Math.floor(this.random() * affixPool.length)] as string,
         affixPool[Math.floor(this.random() * affixPool.length)] as string]
          .filter((a, i, arr) => arr.indexOf(a) === i)
      : [];
    return {
      id: this.nextId++,
      kind,
      x,
      y,
      homeX: x,
      homeY: y,
      hp: affixes.includes("Blindado") ? Math.round(hp * 1.45) : hp,
      maxHp: affixes.includes("Blindado") ? Math.round(hp * 1.45) : hp,
      angle: Math.PI / 2,
      speed: b.speed * (0.92 + this.random() * 0.16) * (affixes.includes("Veloz") ? 1.28 : 1),
      damage: b.damage * power,
      xp: Math.round(b.xp * power),
      gold: Math.round(b.gold * (0.7 + this.random() * 0.7)),
      radius: b.radius,
      state: kind === "chefao" ? "dormant" : "idle",
      timer: this.random() * 2,
      attackCd: 0,
      flash: 0,
      kx: 0,
      ky: 0,
      walkPhase: this.random() * 6,
      power,
      level,
      name: names[kind],
      summonStage: 0,
      specialTimer: kind === "chefao" ? 2.6 : 4,
      windupTotal: 0.5,
      attackKind: "melee",
      supportTimer: 2.5,
      elite,
      affixes,
    };
  }

  // ---- entrada -------------------------------------------------------------
  setMove(x: number, y: number) {
    if (this.dead) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    this.moveX = x;
    this.moveY = y;
  }
  queueAttack() {
    if (!this.dead) this.queuedAttack = true;
  }
  queueDash() {
    if (!this.dead) this.queuedDash = true;
  }
  queueSpecial() {
    if (!this.dead) this.queuedSpecial = true;
  }
  queuePotion() {
    if (!this.dead) this.queuedPotion = true;
  }

  refreshStats(healFraction = 0) {
    const oldMax = this.stats.maxHp;
    this.stats = computeStats(this.save);
    if (this.stats.maxHp > oldMax) this.hp += this.stats.maxHp - oldMax;
    if (healFraction > 0) this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.maxHp * healFraction);
    this.hp = Math.min(this.hp, this.stats.maxHp);
  }

  applyUpgrade(id: string) {
    this.save.upgrades[id] = (this.save.upgrades[id] ?? 0) + 1;
    if (id === "pocao") this.save.potions = Math.min(20, this.save.potions + 1);
    this.refreshStats(id === "vida" ? 0.4 : 0.15);
    this.burst(this.px, this.py, 26, "#f3d97b", 160);
    this.onEvent({ type: "save" });
  }

  /** Equipa um item da mochila, devolvendo a peça antiga para ela. */
  equipItem(itemId: string): boolean {
    const index = this.save.inventory.findIndex((item) => item.id === itemId);
    if (index < 0) return false;
    const [item] = this.save.inventory.splice(index, 1);
    if (!item) return false;
    const previous = this.save.equipment[item.slot];
    this.save.equipment[item.slot] = item;
    if (previous) this.save.inventory.push(previous);
    this.refreshStats(0);
    this.tutorialFlags.equipped = true;
    this.burst(this.px, this.py, 18, RARITY_COLOR[item.rarity], 130);
    this.onEvent({ type: "sound", name: "key" });
    this.onEvent({
      type: "toast",
      text: item.slot === "weapon"
        ? `${item.name} equipado · Especial: ${weaponStyleFor(item).specialName}`
        : `${item.name} equipado.`,
    });
    this.onEvent({ type: "save" });
    return true;
  }

  sellItem(itemId: string): boolean {
    const index = this.save.inventory.findIndex((item) => item.id === itemId);
    if (index < 0) return false;
    const [item] = this.save.inventory.splice(index, 1);
    if (!item) return false;
    const value = itemSellValue(item);
    this.save.gold += value;
    this.onEvent({ type: "sound", name: "coin" });
    this.onEvent({ type: "toast", text: `${item.name} vendido por ${value} de ouro.` });
    this.onEvent({ type: "save" });
    return true;
  }

  /** Crafting simples e legível no Ivar: cada receita usa materiais que
   *  caem de mobs/baús e melhora uma coisa só, sem menu de 3 escolhas. */
  craft(recipe: "arma" | "armadura" | "pocao" | "comprar-pocao"): { ok: boolean; message: string } {
    const m = this.save.materials;
    if (recipe === "comprar-pocao") {
      if (this.save.potions >= 20) return { ok: false, message: "Sua mochila já está cheia de poções." };
      if (this.save.gold < 35) return { ok: false, message: "Você precisa de 35 de ouro para a poção." };
      this.save.gold -= 35; this.save.potions += 1;
      this.onEvent({ type: "sound", name: "coin" }); this.onEvent({ type: "save" });
      return { ok: true, message: "Poção adicionada à mochila." };
    }
    if (recipe === "pocao") {
      if (this.save.potions >= 20) return { ok: false, message: "Sua mochila já está cheia de poções." };
      if (m.madeira < 2 || m.essencia < 1) return { ok: false, message: "Faltam materiais: 2 madeiras + 1 essência." };
      m.madeira -= 2; m.essencia -= 1; this.save.potions += 1;
      this.onEvent({ type: "sound", name: "potion" }); this.onEvent({ type: "save" });
      return { ok: true, message: "Poção preparada com madeira e essência." };
    }
    if (recipe === "arma") {
      const weapon = this.save.equipment.weapon;
      if (!weapon) return { ok: false, message: "Equipe uma arma antes de forjar." };
      if (m.pedra < 5 || m.essencia < 2) return { ok: false, message: "Faltam materiais: 5 pedras + 2 essências." };
      m.pedra -= 5; m.essencia -= 2; weapon.damage += 2; this.refreshStats(0);
      this.burst(this.px, this.py, 24, "#f3d97b", 170);
      this.onEvent({ type: "sound", name: "key" }); this.onEvent({ type: "save" });
      return { ok: true, message: `${weapon.name} reforjada: dano +2.` };
    }
    const armor = this.save.equipment.armor;
    if (!armor) return { ok: false, message: "Equipe uma armadura antes de reforçar." };
    if (m.madeira < 4 || m.pedra < 3) return { ok: false, message: "Faltam materiais: 4 madeiras + 3 pedras." };
    m.madeira -= 4; m.pedra -= 3;
    armor.defense = Math.min(40, armor.defense + 1); armor.hp += 6; this.refreshStats(0);
    this.burst(this.px, this.py, 24, "#8de0a8", 170);
    this.onEvent({ type: "sound", name: "key" }); this.onEvent({ type: "save" });
    return { ok: true, message: `${armor.name} reforçada: defesa +1% e vida +6.` };
  }

  /** Dica curta no contexto certo (sem texto longo tampando o Kael). */
  tutorialHint(): TutorialHint | null {
    if (this.tutorialDone || this.dead) return null;
    const f = this.tutorialFlags;
    if (this.hp < this.stats.maxHp * 0.35 && this.save.potions > 0)
      return { id: "pocao", text: "Vida baixa: use uma poção", action: "POÇÃO" };
    if (!f.moved) return { id: "mover", text: "Mova o Kael com o joystick", action: "MOVER" };
    if (this.drops.some((d) => d.kind === "item"))
      return { id: "loot", text: "Passe sobre o feixe para pegar o loot", action: "LOOT" };
    if (f.looted && !f.equipped && this.save.inventory.length > 0)
      return { id: "equipar", text: "Abra a mochila e equipe a peça melhor", action: "INVENTÁRIO" };
    const near = this.enemies.filter((e) => e.state !== "dead" && e.state !== "dormant"
      && dist(e.x, e.y, this.px, this.py) < 520);
    if (!f.dashed && near.some((e) => e.state === "windup"))
      return { id: "esquivar", text: "Área vermelha: saia com a esquiva", action: "ESQUIVA" };
    if (!f.attacked && near.length > 0)
      return { id: "atacar", text: "Ataque 3 vezes para o combo completo", action: "ATACAR" };
    if (f.attacked && !f.special && this.energy >= 40 && near.length > 0)
      return { id: "especial", text: "Energia cheia: solte o especial da arma", action: "ESPECIAL" };
    if (this.save.stage === "falar-marta" && !this.save.choices.marta)
      return { id: "marta", text: "Siga a seta dourada até Marta", action: "MISSÃO" };
    if (f.moved && f.attacked && f.dashed && f.special && f.looted && f.equipped) this.tutorialDone = true;
    return null;
  }

  playerInSafeZone(): boolean {
    return safeZoneAt(this.px, this.py) !== null;
  }

  respawn(x: number, y: number) {
    this.px = x;
    this.py = y;
    this.hp = this.stats.maxHp;
    this.energy = 60;
    this.dead = false;
    this.moveX = 0;
    this.moveY = 0;
    this.velocityX = 0;
    this.velocityY = 0;
    this.dashTimer = 0;
    this.dashCd = 0;
    this.iframes = 0.85;
    this.swingTimer = 0;
    this.swingCd = 0;
    this.swingHitDone = false;
    this.specialTimer = 0;
    this.queuedAttack = false;
    this.queuedDash = false;
    this.queuedSpecial = false;
    this.queuedPotion = false;
    this.combo = 0;
    this.projectiles = [];
    // Inimigos voltam aos postos (o mundo se recompõe), chefão restaura.
    this.spawnEnemies();
    this.bossIntroDone = this.save.stage === "chefao" ? this.bossIntroDone : false;
    this.save.x = x;
    this.save.y = y;
    this.onEvent({ type: "save" });
  }

  // ---- interação -----------------------------------------------------------
  interactTarget(): InteractTarget | null {
    if (this.dead) return null;
    if (dist(this.px, this.py, NPCS.mercador.x, NPCS.mercador.y) < 105)
      return { kind: "mercador", label: "Negociar com Ivar, o andarilho" };
    if (dist(this.px, this.py, NPCS.marta.x, NPCS.marta.y) < 95)
      return { kind: "marta", label: this.save.choices.marta ? "Falar com Marta" : "Falar com Marta, a ferreira" };
    if (!this.save.choices.prisioneiro && dist(this.px, this.py, NPCS.prisioneiro.x, NPCS.prisioneiro.y) < 100)
      return { kind: "prisioneiro", label: "Ouvir o prisioneiro" };
    if (!this.save.hasKey && dist(this.px, this.py, KEY_POS.x, KEY_POS.y) < 90)
      return { kind: "chave", label: "Pegar a Chave de Osso" };
    if (!this.save.gateOpen && dist(this.px, this.py, GATE.x, GATE.y + 40) < 130)
      return {
        kind: "portao",
        label: this.save.hasKey ? "Abrir o portão com a Chave de Osso" : "Portão trancado — falta a Chave de Osso",
      };
    for (const c of CHESTS) {
      if (this.save.chests.includes(c.id)) continue;
      if (dist(this.px, this.py, c.x, c.y) < 85) return { kind: "bau", label: `Abrir: ${c.label}`, id: c.id };
    }
    return null;
  }

  /** Executa interações que o motor resolve sozinho. Retorna true se resolveu. */
  doInteract(t: InteractTarget): boolean {
    if (t.kind === "bau" && t.id) {
      const chest = CHESTS.find((c) => c.id === t.id);
      if (!chest) return false;
      this.save.chests.push(chest.id);
      this.save.gold += chest.gold;
      this.save.potions = Math.min(20, this.save.potions + chest.potions);
      const wood = Math.max(1, Math.round(chest.gold / 100));
      const stone = Math.max(1, Math.round(chest.gold / 115));
      const essence = Math.max(0, Math.floor(chest.potions / 2));
      this.save.materials.madeira = Math.min(9999, this.save.materials.madeira + wood);
      this.save.materials.pedra = Math.min(9999, this.save.materials.pedra + stone);
      this.save.materials.essencia = Math.min(9999, this.save.materials.essencia + essence);
      this.burst(chest.x, chest.y, 30, "#f3d97b", 190);
      // Detalhe do baú vai no aviso lateral; no mundo, só o ouro, pequeno.
      this.floater(chest.x, chest.y - 40, `+${chest.gold} ouro`, "#f3d97b", 15);
      this.onEvent({ type: "sound", name: "chest" });
      this.onEvent({ type: "toast", text: `${chest.label}: +${chest.gold} ouro · +${wood} madeira · +${stone} pedra${essence ? ` · +${essence} essência` : ""}` });
      this.onEvent({ type: "save" });
      return true;
    }
    if (t.kind === "chave") {
      this.save.hasKey = true;
      this.burst(KEY_POS.x, KEY_POS.y, 30, "#e8e0cc", 170);
      this.onEvent({ type: "sound", name: "key" });
      this.onEvent({ type: "toast", text: "Chave de Osso obtida. Abra o portão da catedral." });
      if (this.save.stage === "chave") this.setStage("floresta");
      this.onEvent({ type: "save" });
      return true;
    }
    if (t.kind === "portao") {
      if (!this.save.hasKey) {
        this.onEvent({ type: "toast", text: "Trancado: falta a Chave de Osso (cemitério)." });
        return true;
      }
      this.save.gateOpen = true;
      this.shake = Math.max(this.shake, 6);
      this.burst(GATE.x, GATE.y, 40, "#9aa3b8", 220);
      this.onEvent({ type: "sound", name: "gate" });
      this.onEvent({ type: "toast", text: "O portão da Catedral do Eclipse se abre…" });
      if (this.save.stage === "portao" || this.save.stage === "floresta" || this.save.stage === "chave")
        this.setStage("chefao");
      this.onEvent({ type: "save" });
      return true;
    }
    return false;
  }

  setStage(stage: SaveState["stage"]) {
    this.save.stage = stage;
    this.onEvent({ type: "save" });
  }

  /** Chamado pelo App ao concluir diálogos com escolha. */
  afterMarta() {
    if (this.save.stage === "falar-marta") {
      this.setStage(this.save.hasKey ? "floresta" : "chave");
      this.onEvent({ type: "toast", text: "Portão leste: cultistas na estrada. Pegue o loot!" });
    }
  }
  afterPrisioneiro(libertou: boolean) {
    if (libertou) {
      // A floresta acorda: cultistas surgem ao redor.
      for (let i = 0; i < 2; i++) {
        const a = (i / 2) * Math.PI * 2 + 0.6;
        const e = this.makeEnemy("cultista", NPCS.prisioneiro.x + Math.cos(a) * 260, NPCS.prisioneiro.y + Math.sin(a) * 260, 1.2);
        e.state = "chase";
        this.enemies.push(e);
      }
      this.onEvent({ type: "toast", text: "O selo quebrou: cultistas na floresta!" });
    }
    if (this.save.stage === "floresta") this.setStage(this.save.hasKey ? "portao" : "chave");
  }

  boss(): Enemy | null {
    return this.enemies.find((e) => e.kind === "chefao" && e.state !== "dead") ?? null;
  }
  bossActive(): boolean {
    const b = this.boss();
    return !!b && b.state !== "dormant";
  }

  /** Estado de animação/efeitos para o renderizador 3D (somente leitura). */
  viewState() {
    return {
      swingTimer: Math.max(0, this.swingTimer),
      swingDuration: this.swingDuration,
      swingStep: this.swingStep,
      weaponKind: this.stats.weapon.kind,
      weaponColor: this.stats.weapon.color,
      weaponReach: this.stats.weapon.reach,
      dashTimer: Math.max(0, this.dashTimer),
      specialTimer: Math.max(0, this.specialTimer),
      specialDuration: this.specialDuration,
      hurtFlash: Math.max(0, this.hurtFlash),
      walkPhase: this.walkPhase,
      iframes: Math.max(0, this.iframes),
      shake: this.shake,
      impacts: this.impacts,
      trail: this.trail,
      time: this.time,
      projectiles: this.projectiles,
      particles: this.particles,
      floaters: this.floaters,
      drops: this.drops,
      ambientNpcs: this.ambientNpcs,
      cityGuards: this.cityGuards,
      levelUpTimer: Math.max(0, this.levelUpTimer),
    };
  }

  snapshot() {
    const b = this.boss();
    return {
      hp: Math.max(0, Math.ceil(this.hp)),
      maxHp: this.stats.maxHp,
      energy: Math.floor(this.energy),
      level: this.save.level,
      xp: this.save.xp,
      xpNext: xpForNext(this.save.level),
      gold: this.save.gold,
      potions: this.save.potions,
      combo: this.combo,
      stage: this.save.stage,
      x: this.px,
      y: this.py,
      angle: this.angle,
      region: this.regionName,
      bossHp: b && b.state !== "dormant" ? Math.max(0, b.hp / b.maxHp) : null,
      specialReady: this.energy >= 40,
      dashReady: this.dashCd <= 0,
      dashCdFrac: Math.max(0, Math.min(1, this.dashCd / Math.max(0.01, this.stats.dashCooldown))),
      dashCdSec: Math.max(0, this.dashCd),
      specialFrac: Math.max(0, Math.min(1, this.energy / 40)),
      // Alvo resumido p/ o cartão ao lado do minimapa (nada no centro):
      // mob engajado mais perto; sem engajado, o mais perto chegando.
      target: (() => {
        let best: Enemy | null = null; let bd = 720;
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant") continue;
          const engaged = e.state !== "idle" || e.hp < e.maxHp;
          const d = dist(this.px, this.py, e.x, e.y);
          if (d < bd && (engaged || d < 380)) { bd = d; best = e; }
        }
        if (!best) return null;
        const boss = best.kind === "chefao";
        return {
          name: boss ? "Malachar, o Arauto do Eclipse" : best.name,
          level: best.level, elite: best.elite, boss,
          affixes: best.affixes,
          hpFrac: Math.max(0, best.hp / best.maxHp),
          hp: Math.max(0, Math.ceil(best.hp)), maxHp: best.maxHp,
          phase: boss ? (best.hp / best.maxHp < 0.33 ? 3 : best.hp / best.maxHp < 0.66 ? 2 : 1) : null,
        };
      })(),
      // Loot de item mais perto, resumido p/ o mesmo cartão: nome,
      // raridade e ▲▼ de poder contra a peça equipada do mesmo slot.
      nearLoot: (() => {
        let best: Drop | null = null; let bd = 560;
        for (const d of this.drops) {
          if (d.kind !== "item" || !d.item) continue;
          const dd = dist(this.px, this.py, d.x, d.y);
          if (dd < bd) { bd = dd; best = d; }
        }
        if (!best?.item) return null;
        const equipped = this.save.equipment[best.item.slot];
        return {
          name: best.item.name, rarity: best.item.rarity, slot: best.item.slot,
          level: best.item.level,
          delta: Math.round(itemPower(best.item) - (equipped ? itemPower(equipped) : 0)),
        };
      })(),
      hasKey: this.save.hasKey,
      kills: this.save.kills,
      safeZone: safeZoneAt(this.px, this.py)?.name ?? null,
      weaponKind: this.stats.weapon.kind,
      weaponLabel: this.stats.weapon.label,
      attackName: this.stats.weapon.attackName,
      specialName: this.stats.weapon.specialName,
      weaponColor: this.stats.weapon.color,
      houseName: enterableHouseAt(this.px, this.py)?.name ?? null,
      tutorial: this.tutorialHint(),
      bossPhase: b && b.state !== "dormant" ? (b.hp / b.maxHp < 0.33 ? 3 : b.hp / b.maxHp < 0.66 ? 2 : 1) : null,
      regionLevel: REGION_LEVELS[this.regionName] ?? "",
      openedChests: [...this.save.chests],
      lowHp: this.hp > 0 && this.hp < this.stats.maxHp * 0.35,
      defeatTip: this.lastHurtSource
        ? `${this.lastHurtSource} te derrubou. ${/Arqueiro|Caçador|Necromante/.test(this.lastHurtSource) ? "Feche a distância com ESQUIVA e não fique na linha do tiro." : /Bruto|Golem|Malachar/.test(this.lastHurtSource) ? "Quando a área vermelha encher, saia com ESQUIVA antes do impacto." : "Bata, recue e use ESQUIVA quando a área vermelha aparecer."}`
        : "Bata, recue e use ESQUIVA quando a área vermelha aparecer.",
      secret: (() => {
        let best: { label: string; x: number; y: number; distance: number } | null = null;
        for (const chest of CHESTS) {
          if (this.save.chests.includes(chest.id)) continue;
          const d = dist(this.px, this.py, chest.x, chest.y);
          if (d < 720 && (!best || d < best.distance)) best = { label: chest.label, x: chest.x, y: chest.y, distance: d };
        }
        return best;
      })(),
      terrainH: terrainHeight(this.px, this.py),
    };
  }

  // ---- atualização ---------------------------------------------------------
  update(dt: number) {
    if (this.paused || this.dead) return;
    dt = Math.min(dt, 0.05);
    // Hit-stop: o mundo quase congela por milissegundos no impacto e volta
    // sozinho — é o que dá peso ao golpe sem travar a resposta do controle.
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt);
      dt *= 0.1;
    }
    for (const im of this.impacts) im.life -= dt;
    compactByLife(this.impacts);
    this.time += dt;
    this.updatePlayer(dt);
    this.updateCityLife(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateDrops(dt);
    // partículas e textos
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      const drag = Math.pow(0.92, dt * 60); // atrito igual em 30/60/120 Hz
      p.vx *= drag;
      p.vy *= drag;
    }
    compactByLife(this.particles);
    for (const f of this.floaters) {
      f.life -= dt;
      f.y -= 42 * dt;
    }
    compactByLife(this.floaters);
    this.shake = Math.max(0, this.shake - dt * 26);
    this.levelUpTimer = Math.max(0, this.levelUpTimer - dt);
    // poeira dos passos e rastro do dash (desfoque de movimento)
    this.dustTimer -= dt;
    const speedNow = Math.hypot(this.moveX, this.moveY);
    if ((speedNow > 0.3 || this.dashTimer > 0) && this.dustTimer <= 0) {
      this.dustTimer = this.dashTimer > 0 ? 0.02 : 0.09;
      this.particles.push({
        x: this.px + (this.random() - 0.5) * 18, y: this.py + 16,
        vx: (this.random() - 0.5) * 40, vy: -14 - this.random() * 26,
        life: 0.55, maxLife: 0.55, size: 5 + this.random() * 6,
        color: regionAt(this.px, this.py).id === "coroa-boreal" ? "rgba(190,211,224,0.42)"
          : regionAt(this.px, this.py).id === "terras-crepusculo" ? "rgba(151,119,176,0.38)"
          : regionAt(this.px, this.py).id === "charco" ? "rgba(112,148,121,0.34)"
          : "rgba(150,142,128,0.35)", gravity: -30,
      });
    }
    if (this.dashTimer > 0) this.trail.push({ x: this.px, y: this.py, angle: this.angle, life: 0.28 });
    for (const t of this.trail) t.life -= dt;
    compactByLife(this.trail);
    // cinzas voando pelo mundo (dispersão de luz: acendem perto das tochas)
    while (this.ash.length < 120) {
      this.ash.push({
        x: this.px + (this.random() - 0.5) * 1400, y: this.py + (this.random() - 0.5) * 1000,
        vx: -14 - this.random() * 22, vy: 10 + this.random() * 20,
        size: 1.3 + this.random() * 3, phase: this.random() * 6.28,
      });
    }
    for (const a of this.ash) {
      a.x += (a.vx + Math.sin(this.time * 1.4 + a.phase) * 16) * dt;
      a.y += a.vy * dt;
      if (Math.abs(a.x - this.px) > 800 || Math.abs(a.y - this.py) > 600) {
        a.x = this.px + (this.random() - 0.5) * 1400;
        a.y = this.py - 480 + this.random() * 200;
      }
    }
    // região atual
    const r = regionAt(this.px, this.py).name;
    if (r !== this.regionName) {
      this.regionName = r;
      this.onEvent({ type: "region", name: r });
    }
    // Entrar numa casa: aviso discreto com o nome (teto fica translúcido).
    const house = enterableHouseAt(this.px, this.py);
    if (house && house.id !== this.insideHouseId) {
      this.insideHouseId = house.id;
      this.onEvent({ type: "toast", text: house.name });
    } else if (!house) {
      this.insideHouseId = null;
    }
    // save periódico da posição
    this.saveTimer += dt;
    if (this.saveTimer > 6) {
      this.saveTimer = 0;
      this.save.x = Math.round(this.px);
      this.save.y = Math.round(this.py);
      this.onEvent({ type: "save" });
    }
  }

  private updatePlayer(dt: number) {
    const s = this.stats;
    this.swingCd -= dt;
    this.attackBuffer = Math.max(0, this.attackBuffer - dt);
    if (this.queuedAttack) { this.queuedAttack = false; this.attackBuffer = 0.34; }
    this.dashCd -= dt;
    this.iframes -= dt;
    this.hurtFlash -= dt;
    this.energy = clamp(this.energy + s.energyRegen * dt, 0, 100);
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    const moving = Math.hypot(this.moveX, this.moveY) > 0.12;
    if (moving && this.dashTimer <= 0) this.angle = Math.atan2(this.moveY, this.moveX);

    // dash
    if (this.queuedDash) {
      this.queuedDash = false;
      if (this.dashCd <= 0 && this.dashTimer <= 0) {
        // Dash cancela a recuperação do golpe: fluidez hack-and-slash.
        if (this.swingHitDone) this.swingTimer = 0;
        const dx = moving ? this.moveX : Math.cos(this.angle);
        const dy = moving ? this.moveY : Math.sin(this.angle);
        const m = Math.hypot(dx, dy) || 1;
        this.dashVx = (dx / m) * 780;
        this.dashVy = (dy / m) * 780;
        this.dashTimer = 0.19;
        this.tutorialFlags.dashed = true;
        this.dashCd = s.dashCooldown;
        this.iframes = Math.max(this.iframes, 0.26);
        this.onEvent({ type: "sound", name: "dash" });
      }
    }

    // Ataque especial: muda com o tipo de arma equipada.
    if (this.queuedSpecial) {
      this.queuedSpecial = false;
      if (this.energy >= 40 && this.specialTimer <= 0) {
        const w = s.weapon;
        this.energy -= 40;
        this.tutorialFlags.special = true;
        this.specialDuration = w.kind === "adaga" ? 0.32 : w.kind === "machado" || w.kind === "martelo" ? 0.62 : 0.48;
        this.specialTimer = this.specialDuration;
        this.swingTimer = 0;
        this.shake = Math.max(this.shake, w.kind === "machado" || w.kind === "martelo" ? 13 : 7);
        this.impacts.push({ x: this.px, y: this.py, crit: true, kill: false, life: 0.45 });
        this.onEvent({ type: "sound", name: w.kind === "cajado" ? "staff" : w.kind === "adaga" ? "dagger" : w.kind === "lanca" ? "spear" : w.kind === "foice" ? "scythe" : w.kind === "machado" || w.kind === "martelo" || w.kind === "maca" ? "heavy" : "special" });
        // Nome do especial já está no botão; nada de texto grande no centro.
        const alive = this.enemies.filter((e) => e.state !== "dead" && e.state !== "dormant");
        if (w.kind === "adaga") {
          // Dança das Sombras: surge atrás do alvo mais próximo e apunhala.
          let target: Enemy | null = null; let bestD = 460;
          for (const e of alive) { const d = dist(this.px, this.py, e.x, e.y); if (d < bestD) { bestD = d; target = e; } }
          if (target) {
            const a = Math.atan2(target.y - this.py, target.x - this.px);
            this.burst(this.px, this.py, 22, "#7dd3fc", 220);
            this.px = target.x - Math.cos(a) * (target.radius + 34);
            this.py = target.y - Math.sin(a) * (target.radius + 34);
            this.angle = a;
            this.iframes = Math.max(this.iframes, 0.45);
            this.collide(this, 20);
            this.damageEnemy(target, s.specialDamage * 1.35, a, 260);
            for (const e of alive) {
              if (e !== target && dist(this.px, this.py, e.x, e.y) < 130 + e.radius) {
                this.damageEnemy(e, s.specialDamage * 0.55, Math.atan2(e.y - this.py, e.x - this.px), 180);
              }
            }
          } else {
            this.ring(this.px, this.py, w.color);
          }
        } else if (w.kind === "lanca") {
          // Chuva de Lanças: perfura em linha reta à frente.
          for (let i = 0; i < 5; i++) {
            const spread = (i - 2) * 0.07;
            this.projectiles.push({
              x: this.px + Math.cos(this.angle + spread) * 30,
              y: this.py + Math.sin(this.angle + spread) * 30,
              vx: Math.cos(this.angle + spread) * 720,
              vy: Math.sin(this.angle + spread) * 720,
              damage: s.specialDamage * 0.62, hostile: false, life: 0.72, kind: "arcano",
            });
          }
          this.spray(this.px, this.py, this.angle, 26, w.color, 520, 0.22);
        } else if (w.kind === "cajado") {
          // Nova do Eclipse: anel de projéteis arcanos + explosão central.
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2 + this.angle;
            this.projectiles.push({
              x: this.px + Math.cos(a) * 26, y: this.py + Math.sin(a) * 26,
              vx: Math.cos(a) * 470, vy: Math.sin(a) * 470,
              damage: s.specialDamage * 0.5, hostile: false, life: 0.95, kind: "arcano",
            });
          }
          this.ring(this.px, this.py, w.color);
          for (const e of alive) {
            if (dist(this.px, this.py, e.x, e.y) < w.specialRadius + e.radius) {
              this.damageEnemy(e, s.specialDamage * 0.7, Math.atan2(e.y - this.py, e.x - this.px), 300);
            }
          }
        } else {
          // Área ao redor: giro (espada), terremoto (machado/martelo),
          // julgamento atordoante (maça) e colheita que cura (foice).
          this.ring(this.px, this.py, w.color);
          let hits = 0;
          for (const e of alive) {
            const d = dist(this.px, this.py, e.x, e.y);
            if (d >= w.specialRadius + e.radius) continue;
            hits += 1;
            if (w.kind === "maca" || w.kind === "martelo") {
              e.attackCd += 1.25;
              if (e.state === "windup") { e.state = "recover"; e.timer = Math.max(e.timer, 0.8); }
            }
            this.damageEnemy(e, s.specialDamage, Math.atan2(e.y - this.py, e.x - this.px), w.kind === "machado" || w.kind === "martelo" ? 520 : 340);
          }
          if (w.kind === "foice" && hits > 0) {
            const heal = Math.round(s.maxHp * 0.08 + hits * 4);
            this.hp = Math.min(s.maxHp, this.hp + heal);
            this.floater(this.px, this.py - 64, `+${heal} colheita`, "#c084fc", 14);
          }
          if (w.kind === "machado" || w.kind === "martelo") {
            this.burst(this.px, this.py, 42, "#d6c9a8", 360);
            this.impacts.push({ x: this.px, y: this.py, crit: true, kill: false, life: 0.55 });
          }
        }
      } else if (this.energy < 50) {
        this.floater(this.px, this.py - 46, "Sem energia", "#a78bfa", 13);
      }
    }
    this.specialTimer -= dt;

    // poção
    if (this.queuedPotion) {
      this.queuedPotion = false;
      if (this.save.potions > 0 && this.hp < s.maxHp) {
        this.save.potions -= 1;
        this.hp = Math.min(s.maxHp, this.hp + s.potionHeal);
        this.burst(this.px, this.py, 18, "#4ade80", 120);
        this.floater(this.px, this.py - 46, `+${s.potionHeal}`, "#4ade80", 16);
        this.onEvent({ type: "sound", name: "potion" });
        this.onEvent({ type: "save" });
      } else if (this.save.potions <= 0) {
        this.floater(this.px, this.py - 46, "Sem poções", "#f87171", 13);
      }
    }

    // Combo de 3 golpes — ritmo, alcance, arco e efeito mudam com a arma.
    if (this.attackBuffer > 0 && this.swingCd <= 0 && this.dashTimer <= 0) {
        const w = s.weapon;
        // mira assistida: vira para o inimigo mais próximo no alcance
        let best: Enemy | null = null;
        let bestD = w.projectile ? 520 : Math.max(190, w.reach + 70);
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant") continue;
          const d = dist(this.px, this.py, e.x, e.y);
          if (d < bestD) { bestD = d; best = e; }
        }
        if (best) this.angle = Math.atan2(best.y - this.py, best.x - this.px);
        this.swingStep = (this.swingStep + 1) % 3;
        this.attackBuffer = 0;
        this.swingDuration = w.swingTime * (this.swingStep === 2 ? 1.18 : 1);
        this.swingTimer = this.swingDuration;
        this.swingCd = w.cooldown * (this.swingStep === 2 ? 1.35 : 1);
        this.swingHitDone = false;
        this.onEvent({ type: "sound", name: w.kind === "cajado" ? "staff" : w.kind === "adaga" ? "dagger" : w.kind === "lanca" ? "spear" : w.kind === "foice" ? "scythe" : w.kind === "machado" || w.kind === "martelo" || w.kind === "maca" ? "heavy" : "swing" });
        // Rastro do golpe na cor da arma, varrendo o arco dela.
        const sweepDir = this.swingStep === 1 ? -1 : 1;
        const particles = w.kind === "adaga" ? 7 : w.kind === "machado" || w.kind === "martelo" ? 16 : 12;
        for (let i = 0; i < particles && this.particles.length < 420; i++) {
          const a = this.angle + sweepDir * (-w.arc / 2 + (i / Math.max(1, particles - 1)) * w.arc);
          const r = (w.projectile ? 46 : w.reach * (0.62 + this.random() * 0.3));
          this.particles.push({
            x: this.px + Math.cos(a) * r, y: this.py + Math.sin(a) * r - 14,
            vx: Math.cos(a + sweepDir * Math.PI / 2) * 260, vy: Math.sin(a + sweepDir * Math.PI / 2) * 260,
            life: 0.2, maxLife: 0.2, size: w.kind === "martelo" ? 4.4 : 3.4,
            color: this.swingStep === 2 ? w.color : "#fff3cf", gravity: 0,
          });
        }
        if (w.projectile) {
          // Cajado: seta arcana (o 3º golpe dispara três em leque).
          const shots = this.swingStep === 2 ? [-0.13, 0, 0.13] : [0];
          for (const spread of shots) {
            this.projectiles.push({
              x: this.px + Math.cos(this.angle + spread) * 30,
              y: this.py + Math.sin(this.angle + spread) * 30,
              vx: Math.cos(this.angle + spread) * 560,
              vy: Math.sin(this.angle + spread) * 560,
              damage: s.damage * (this.swingStep === 2 ? 0.78 : 1),
              hostile: false, life: 1.05, kind: "arcano",
            });
          }
          this.swingHitDone = true;
        }
        // pequeno avanço no golpe (impulso, sem teleporte/atravessar parede)
        const lunge = w.lunge * (this.swingStep === 2 ? 1.3 : 1);
        this.velocityX += Math.cos(this.angle) * lunge;
        this.velocityY += Math.sin(this.angle) * lunge;
    }
    if (this.swingTimer > 0) {
      this.swingTimer -= dt;
      if (!this.swingHitDone && this.swingTimer < this.swingDuration * 0.58) {
        this.swingHitDone = true;
        const w = s.weapon;
        const reach = w.reach * (this.swingStep === 2 ? 1.14 : 1);
        const arc = w.arc * (this.swingStep === 2 ? 1.18 : 1);
        const mult = [1, 1.12, 1.65][this.swingStep] ?? 1;
        let hits = 0;
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant") continue;
          const d = dist(this.px, this.py, e.x, e.y);
          if (d > reach + e.radius) continue;
          const a = Math.atan2(e.y - this.py, e.x - this.px);
          if (Math.abs(angleDiff(a, this.angle)) > arc / 2 && d > 46) continue;
          hits += 1;
          if (w.kind === "maca") e.attackCd += 0.35;
          this.damageEnemy(e, s.damage * mult, a, w.knock * (this.swingStep === 2 ? 1.55 : 1));
        }
        if (hits > 0 && w.kind === "foice") {
          this.energy = clamp(this.energy + hits * 2.5, 0, 100);
          if (this.swingStep === 2) this.hp = Math.min(s.maxHp, this.hp + hits * 2);
        }
        if (hits > 0 && (w.kind === "machado" || w.kind === "martelo") && this.swingStep === 2) {
          this.shake = Math.max(this.shake, 8);
          this.ring(this.px + Math.cos(this.angle) * 70, this.py + Math.sin(this.angle) * 70, w.color);
        }
      }
    } else if (this.swingCd < -0.55) {
      this.swingStep = -1; // próximo golpe recomeça no primeiro estágio
    }

    // Movimento com aceleração/desaceleração: elimina o efeito de "liga/desliga"
    // do joystick e mantém resposta rápida sem deixar Kael escorregadio.
    let vx = 0;
    let vy = 0;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      vx = this.dashVx;
      vy = this.dashVy;
      this.velocityX = vx;
      this.velocityY = vy;
      this.particles.push({
        x: this.px, y: this.py, vx: -vx * 0.08, vy: -vy * 0.08,
        life: 0.32, maxLife: 0.32, size: 13, color: "rgba(167,139,250,0.5)", gravity: 0,
      });
    } else {
      const slow = this.swingTimer > 0 ? s.weapon.moveSlow : 1;
      const targetX = this.moveX * s.speed * slow;
      const targetY = this.moveY * s.speed * slow;
      const accelerating = Math.hypot(this.moveX, this.moveY) > 0.08;
      const response = accelerating ? 17 : 22;
      const blend = 1 - Math.exp(-response * dt);
      this.velocityX += (targetX - this.velocityX) * blend;
      this.velocityY += (targetY - this.velocityY) * blend;
      if (!accelerating && Math.hypot(this.velocityX, this.velocityY) < 3) {
        this.velocityX = 0;
        this.velocityY = 0;
      }
      vx = this.velocityX;
      vy = this.velocityY;
      if (Math.hypot(vx, vy) > 8) this.walkPhase += dt * (8 + 4 * Math.min(1, Math.hypot(vx, vy) / Math.max(1, s.speed)));
    }
    this.px += vx * dt;
    this.py += vy * dt;
    this.movedDistance += Math.hypot(vx, vy) * dt;
    if (this.movedDistance > 170) this.tutorialFlags.moved = true;
    this.collide(this, 20);
    if (this.px <= 20 || this.px >= WORLD_W - 20) this.velocityX = 0;
    if (this.py <= 20 || this.py >= WORLD_H - 20) this.velocityY = 0;
    this.save.x = Math.round(this.px);
    this.save.y = Math.round(this.py);
  }

  private collide(body: { px?: number; py?: number; x?: number; y?: number }, radius: number) {
    const isPlayer = body === (this as unknown);
    let x = isPlayer ? this.px : (body.x ?? 0);
    let y = isPlayer ? this.py : (body.y ?? 0);
    x = clamp(x, 60, WORLD_W - 60);
    y = clamp(y, 60, WORLD_H - 60);
    const solids: { x: number; y: number; r: number; w?: number; h?: number }[] = obstaclesNear(x, y, 240);
    if (!this.save.gateOpen) solids.push({ x: GATE.x, y: GATE.y, r: 90, w: GATE.w, h: GATE.h });
    for (const o of solids) {
      // Rejeição pela caixa do obstáculo (muros longos colidem longe do centro).
      if (Math.abs(o.x - x) > (o.w ? o.w / 2 : o.r) + radius + 8) continue;
      if (Math.abs(o.y - y) > (o.h ? o.h / 2 : o.r) + radius + 8) continue;
      if (o.w && o.h) {
        const cx = clamp(x, o.x - o.w / 2, o.x + o.w / 2);
        const cy = clamp(y, o.y - o.h / 2, o.y + o.h / 2);
        const d = dist(x, y, cx, cy);
        if (d < radius) {
          if (d < 0.01) {
            y = o.y + o.h / 2 + radius;
          } else {
            x = cx + ((x - cx) / d) * radius;
            y = cy + ((y - cy) / d) * radius;
          }
        }
      } else {
        const d = dist(x, y, o.x, o.y);
        const min = radius + o.r * 0.82;
        if (d < min) {
          if (d <= 0.01) {
            // Centro exato: escolhe uma direção estável para nunca deixar o
            // jogador/inimigo preso dentro de uma árvore, rocha ou pilar.
            x = o.x + min;
            y = o.y;
          } else {
            x = o.x + ((x - o.x) / d) * min;
            y = o.y + ((y - o.y) / d) * min;
          }
        }
      }
    }
    if (isPlayer) {
      this.px = x;
      this.py = y;
    } else {
      body.x = x;
      body.y = y;
    }
  }

  private damageEnemy(e: Enemy, raw: number, angle: number, knock: number) {
    this.tutorialFlags.attacked = true;
    // Necromante é suporte: o selo dele protege aliados próximos. Matar o
    // necromante primeiro vira decisão tática, não só dano maior.
    if (e.kind !== "necromante" && e.kind !== "chefao") {
      const ward = this.enemies.some((o) => o !== e && o.kind === "necromante"
        && o.state !== "dead" && o.state !== "dormant" && dist(o.x, o.y, e.x, e.y) < 340);
      if (ward) {
        raw *= 0.72;
        // Selo do necromante se lê pelo anel/efeito, sem texto repetido.
      }
    }
    if (e.affixes.includes("Blindado")) raw *= 0.78;
    const crit = this.random() < this.stats.critChance;
    const dmg = Math.round(raw * (crit ? 2 : 1) * (0.9 + this.random() * 0.2));
    e.hp -= dmg;
    if (e.affixes.includes("Espinhoso") && e.hp > 0) this.hurtPlayer(dmg * 0.12, e.name);
    e.flash = 0.18;
    this.combo += 1;
    this.comboTimer = this.stats.comboWindow;
    this.energy = clamp(this.energy + 7, 0, 100);
    if (this.combo === 10 || this.combo === 25 || this.combo === 50) {
      // Combo já tem contador pequeno na borda direita.
      this.ring(this.px, this.py, "#f3d97b");
      this.energy = clamp(this.energy + 8, 0, 100);
    }
    // Empurrão com velocidade (desliza e para), não teleporte.
    const kb = e.kind === "chefao" || e.kind === "bruto" || e.kind === "golem" ? knock * 0.3 : e.kind === "cavaleiro" ? knock * 0.55 : knock;
    e.kx += Math.cos(angle) * kb * 1.9;
    e.ky += Math.sin(angle) * kb * 1.9;
    // Peso do golpe: hit-stop curto + tremor leve no crítico/finalizador.
    const finisher = knock >= 300;
    this.hitStop = Math.max(this.hitStop, crit ? 0.085 : finisher ? 0.06 : 0.035);
    if (crit || finisher) this.shake = Math.max(this.shake, crit ? 6.5 : 5);
    this.impacts.push({ x: e.x, y: e.y, crit, kill: e.hp <= 0, life: 0.32 });
    if (this.impacts.length > 14) this.impacts.shift();
    this.floater(e.x + (this.random() - 0.5) * 24, e.y - e.radius - 14, crit ? `${dmg}!` : `${dmg}`, crit ? "#fbbf24" : "#f5f0e1", crit ? 26 : 16);
    // Sangue e faíscas em cone na direção do golpe (leitura do impacto).
    this.spray(e.x, e.y, angle, crit ? 18 : 10, "#b91c1c", 300, 0.85);
    this.spray(e.x, e.y - 12, angle, crit ? 12 : 6, "#ffe9a8", 430, 0.55);
    this.burst(e.x, e.y, 4, "#7f1d1d", 150);
    this.onEvent({ type: "sound", name: crit ? "crit" : "hit" });
    if (e.state === "idle" || e.state === "return") e.state = "chase";
    if (e.hp <= 0 && e.state !== "dead") this.killEnemy(e);
  }

  private killEnemy(e: Enemy) {
    if (e.affixes.includes("Explosivo")) {
      this.spray(e.x, e.y, 0, 26, "#fb923c", 520, 0.8);
      this.impacts.push({ x: e.x, y: e.y, crit: true, kill: true, life: 0.5 });
      if (dist(this.px, this.py, e.x, e.y) < 150) this.hurtPlayer(e.damage * 0.9, e.name);
      // Explosão se lê pelo efeito; sem grito de texto no centro.
    }
    e.state = "dead";
    e.timer = 0.6;
    this.hitStop = Math.max(this.hitStop, e.kind === "chefao" ? 0.16 : 0.09);
    this.shake = Math.max(this.shake, e.kind === "chefao" ? 14 : 5);
    this.save.kills += 1;
    this.energy = clamp(this.energy + 14, 0, 100);
    this.burst(e.x, e.y, e.kind === "chefao" ? 90 : 30, e.kind === "chefao" ? "#a78bfa" : "#7f1d1d", 300);
    this.burst(e.x, e.y, 18, "#9aa3b8", 140);
    this.onEvent({ type: "sound", name: "die" });
    // loot
    const coins = e.kind === "chefao" ? 10 : 2 + Math.floor(this.random() * 3);
    // A soma das moedas é exatamente o ouro do inimigo (antes o
    // arredondamento por moeda comia parte do loot).
    let goldLeft = Math.max(coins, e.gold);
    for (let i = 0; i < coins; i++) {
      const a = this.random() * Math.PI * 2;
      const amount = i === coins - 1 ? goldLeft : Math.max(1, Math.round(goldLeft / (coins - i)));
      goldLeft -= amount;
      this.drops.push({
        kind: "gold", x: e.x, y: e.y,
        vx: Math.cos(a) * (50 + this.random() * 100), vy: Math.sin(a) * (50 + this.random() * 100),
        amount, life: 30,
      });
    }
    if (this.random() < 0.13 || e.kind === "bruto") {
      this.drops.push({ kind: "potion", x: e.x, y: e.y, vx: 40, vy: -30, amount: 1, life: 25 });
    }
    // Drop de equipamento: a progressão agora vem das peças dos mobs.
    // Materiais de crafting caem no ritmo da luta (não só de baú).
    const materialRoll = this.random();
    const material = e.kind === "necromante" || e.kind === "espectro" || e.kind === "chefao" ? "essencia"
      : e.kind === "golem" || e.kind === "bruto" || e.kind === "cavaleiro" ? "pedra" : "madeira";
    if (materialRoll < (e.kind === "chefao" || e.kind === "bruto" || e.kind === "golem" ? 1 : 0.34)) {
      const amount = e.kind === "chefao" ? 4 : 1;
      this.save.materials[material] = Math.min(9999, this.save.materials[material] + amount);
      this.floater(e.x, e.y - e.radius - 48, `+${amount} ${material === "essencia" ? "essência" : material}`, "#d8c99f", 13);
    }
    const dropChance = e.kind === "chefao" || e.kind === "bruto" || e.kind === "golem" ? 1
      : e.kind === "cavaleiro" || e.kind === "necromante" ? 0.72 : 0.52;
    // Primeira vitória e pity: nunca passar de 4 mortes sem equipamento.
    const guaranteedItem = this.save.kills <= 1 || this.killsSinceItem >= 3;
    if (guaranteedItem || this.random() < dropChance) {
      this.killsSinceItem = 0;
      const item = rollItem(() => this.random(), e.level,
        e.kind === "chefao" ? (this.random() < 0.35 ? "lendario" : "epico") : undefined);
      const a = this.random() * Math.PI * 2;
      this.drops.push({
        kind: "item", item, x: e.x, y: e.y,
        vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 40, amount: 1, life: 45,
      });
      // Sem nome do item flutuando no centro: o cartão do minimapa resume.
    } else {
      this.killsSinceItem += 1;
    }
    this.gainXp(e.xp, e.x, e.y);
    if (e.kind === "chefao") {
      this.shake = 14;
      this.setStage("vitoria");
      this.onEvent({ type: "boss-defeated" });
    }
    this.onEvent({ type: "save" });
  }

  private gainXp(amount: number, x: number, y: number) {
    this.floater(x, y - 52, `+${amount} XP`, "#93c5fd", 13);
    this.save.xp += amount;
    let need = xpForNext(this.save.level);
    let leveled = false;
    while (this.save.xp >= need) {
      this.save.xp -= need;
      this.save.level += 1;
      leveled = true;
      need = xpForNext(this.save.level);
    }
    if (leveled) {
      // Subir de nível não abre mais escolha de melhoria: só cura um pouco
      // e avisa. Quem deixa o Kael forte são os itens dropados.
      this.refreshStats(0.25);
      this.levelUpTimer = 2.4;
      // Nível novo vai no aviso lateral, não em texto grande sobre o Kael.
      this.ring(this.px, this.py, "#f3d97b");
      this.burst(this.px, this.py, 54, "#f3d97b", 300);
      this.burst(this.px, this.py, 30, "#a78bfa", 220);
      this.impacts.push({ x: this.px, y: this.py, crit: true, kill: false, life: 0.6 });
      this.onEvent({ type: "sound", name: "levelup" });
      this.onEvent({ type: "levelup", level: this.save.level });
      this.onEvent({ type: "save" });
    }
  }

  private hurtPlayer(raw: number, source = "") {
    if (this.iframes > 0 || this.dead) return;
    // Zona segura: nenhum mob consegue ferir quem está dentro da cidade.
    if (this.playerInSafeZone()) return;
    if (source) this.lastHurtSource = source;
    const dmg = Math.max(1, Math.round(raw * (1 - this.stats.armor)));
    this.hp -= dmg;
    // Afixo Vampírico: elites recuperam parte do dano real causado ao Kael.
    // O roubo só acontece quando o golpe atravessa a janela de invulnerabilidade
    // e a zona segura, evitando cura fantasma em ataques bloqueados.
    const vampiric = source
      ? this.enemies.find((enemy) => enemy.elite && enemy.affixes.includes("Vampírico")
        && enemy.name === source && enemy.state !== "dead" && enemy.state !== "dormant")
      : undefined;
    if (vampiric) {
      const healing = Math.max(1, Math.round(dmg * 0.45));
      const restored = Math.min(healing, vampiric.maxHp - vampiric.hp);
      if (restored > 0) {
        vampiric.hp += restored;
        this.floater(vampiric.x, vampiric.y - vampiric.radius - 34, `+${restored} dreno`, "#c084fc", 13);
        this.burst(vampiric.x, vampiric.y, 7, "#a855f7", 150);
      }
    }
    this.iframes = 0.55;
    this.hurtFlash = 0.35;
    this.hitStop = Math.max(this.hitStop, 0.04);
    this.shake = Math.max(this.shake, 7);
    this.combo = 0;
    this.floater(this.px, this.py - 50, `-${dmg}`, "#f87171", 16);
    this.burst(this.px, this.py, 12, "#b91c1c", 200);
    this.onEvent({ type: "sound", name: "hurt" });
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.save.deaths += 1;
      this.burst(this.px, this.py, 50, "#e8e0cc", 260);
      this.onEvent({ type: "save" });
      this.onEvent({ type: "death" });
    }
  }

  private updateEnemies(dt: number) {
    const mobCell = 180;
    const mobGrid = new Map<string, Enemy[]>();
    for (const mob of this.enemies) {
      if (mob.state === "dead" || mob.state === "dormant") continue;
      // Separação só importa perto do jogador; longe nem entra na grade.
      if (Math.abs(mob.x - this.px) > 1150 || Math.abs(mob.y - this.py) > 1150) continue;
      const key = Math.floor(mob.x / mobCell) + "," + Math.floor(mob.y / mobCell);
      const bucket = mobGrid.get(key) ?? [];
      bucket.push(mob);
      mobGrid.set(key, bucket);
    }
    for (const e of this.enemies) {
      e.flash -= dt;
      e.attackCd -= dt;
      // Suporte do necromante: cura o aliado mais ferido por perto.
      if (e.kind === "necromante" && e.state !== "dead" && e.state !== "dormant") {
        e.supportTimer -= dt;
        if (e.supportTimer <= 0) {
          let ally: Enemy | null = null;
          let worst = 0.92;
          for (const o of this.enemies) {
            if (o === e || o.state === "dead" || o.state === "dormant") continue;
            if (dist(o.x, o.y, e.x, e.y) > 380) continue;
            const frac = o.hp / o.maxHp;
            if (frac < worst) { worst = frac; ally = o; }
          }
          if (ally) {
            const heal = Math.round(ally.maxHp * 0.1);
            ally.hp = Math.min(ally.maxHp, ally.hp + heal);
            this.floater(ally.x, ally.y - ally.radius - 34, `+${heal} selo`, "#c4a5ff", 13);
            this.burst(ally.x, ally.y, 16, "#a78bfa", 170);
            this.burst(e.x, e.y, 12, "#a78bfa", 150);
            e.supportTimer = 5;
          } else e.supportTimer = 1;
        }
      }
      if (e.kx !== 0 || e.ky !== 0) {
        e.x += e.kx * dt;
        e.y += e.ky * dt;
        const fric = Math.pow(0.0015, dt); // para em ~0,25 s
        e.kx *= fric;
        e.ky *= fric;
        if (Math.hypot(e.kx, e.ky) < 6) { e.kx = 0; e.ky = 0; }
        if (e.state !== "dead") this.collide(e, e.radius * 0.7);
      }
      if (e.state === "dead") {
        e.timer -= dt;
        continue;
      }
      const dPlayer = dist(e.x, e.y, this.px, this.py);
      const aggroRange = e.kind === "chefao" ? 620 : e.kind === "arqueiro" || e.kind === "cacador" || e.kind === "necromante" ? 500 : e.kind === "espectro" ? 480 : 430;
      // Zona segura: mob nunca fica dentro da cidade. Se um empurrão ou
      // patrulha o colocar lá dentro, ele é devolvido para a borda e
      // desiste da perseguição.
      const zone = safeZoneAt(e.x, e.y);
      if (zone && e.kind !== "chefao") {
        const dx = e.x - zone.x, dy = e.y - zone.y;
        const d = Math.hypot(dx, dy) || 1;
        e.x = zone.x + (dx / d) * (zone.r + e.radius + 6);
        e.y = zone.y + (dy / d) * (zone.r + e.radius + 6);
        e.kx = 0; e.ky = 0;
        if (e.state === "chase" || e.state === "windup") e.state = "return";
      }
      // Jogador dentro da cidade: ninguém persegue nem prepara ataque.
      if (this.playerInSafeZone() && e.kind !== "chefao"
        && (e.state === "chase" || e.state === "windup")) {
        e.state = "return";
      }

      if (e.state === "dormant") {
        if (dPlayer < 470 && this.save.gateOpen) {
          e.state = "chase";
          if (!this.bossIntroDone) {
            this.bossIntroDone = true;
            this.onEvent({ type: "sound", name: "boss" });
            this.onEvent({ type: "boss-intro" });
          }
        }
        continue;
      }

      // Longe do jogador, patrulha/retorno sem colisão nem separação:
      // eram 71 inimigos colidindo a cada quadro no mundo inteiro.
      if (dPlayer > 1050 && (e.state === "idle" || e.state === "return")) {
        if (e.state === "return") {
          e.angle = Math.atan2(e.homeY - e.y, e.homeX - e.x);
          e.x += Math.cos(e.angle) * e.speed * 0.8 * dt;
          e.y += Math.sin(e.angle) * e.speed * 0.8 * dt;
          if (dist(e.x, e.y, e.homeX, e.homeY) < 30) e.state = "idle";
        } else {
          e.timer -= dt;
          if (e.timer <= 0) {
            e.timer = 2 + this.random() * 3;
            e.angle = this.random() * Math.PI * 2;
          }
          const homeDistance = dist(e.x, e.y, e.homeX, e.homeY);
          if (homeDistance > 125) e.angle = Math.atan2(e.homeY - e.y, e.homeX - e.x);
          const patrolSpeed = homeDistance > 125 ? 38 : 22;
          e.x += Math.cos(e.angle) * patrolSpeed * dt;
          e.y += Math.sin(e.angle) * patrolSpeed * dt;
        }
        e.walkPhase += dt * 4;
        e.x = clamp(e.x, 40, WORLD_W - 40);
        e.y = clamp(e.y, 40, WORLD_H - 40);
        if (Math.abs(e.homeX - DUNGEON.x) < DUNGEON.w / 2 && Math.abs(e.homeY - DUNGEON.y) < DUNGEON.h / 2) {
          e.x = clamp(e.x, DUNGEON.x - DUNGEON.w / 2 + 70, DUNGEON.x + DUNGEON.w / 2 - 70);
          e.y = clamp(e.y, DUNGEON.y - DUNGEON.h / 2 + 70, DUNGEON.y + DUNGEON.h / 2 - 70);
        }
        continue;
      }

      if (e.state === "idle") {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.timer = 2 + this.random() * 3;
          e.angle = this.random() * Math.PI * 2;
        }
        const homeDistance = dist(e.x, e.y, e.homeX, e.homeY);
        if (homeDistance > 125) e.angle = Math.atan2(e.homeY - e.y, e.homeX - e.x);
        const patrolSpeed = homeDistance > 125 ? 38 : 22;
        e.x += Math.cos(e.angle) * patrolSpeed * dt;
        e.y += Math.sin(e.angle) * patrolSpeed * dt;
        e.walkPhase += dt * 4;
        if (dPlayer < aggroRange && !this.playerInSafeZone()) {
          e.state = "chase";
          for (const ally of this.enemies) {
            if (ally !== e && (ally.state === "idle" || ally.state === "return")
              && dist(ally.x, ally.y, e.x, e.y) < 250) ally.state = "chase";
          }
        }
      } else if (e.state === "return") {
        const dHome = dist(e.x, e.y, e.homeX, e.homeY);
        e.angle = Math.atan2(e.homeY - e.y, e.homeX - e.x);
        e.x += Math.cos(e.angle) * e.speed * 0.8 * dt;
        e.y += Math.sin(e.angle) * e.speed * 0.8 * dt;
        e.walkPhase += dt * 8;
        if (dHome < 30) {
          e.state = "idle";
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.5);
        }
        if (dPlayer < aggroRange * 0.8 && !this.playerInSafeZone()) e.state = "chase";
      } else if (e.state === "windup") {
        e.timer -= dt;
        e.angle = Math.atan2(this.py - e.y, this.px - e.x);
        if (this.playerInSafeZone() && e.kind !== "chefao") e.state = "return";
        else if (e.timer <= 0) this.enemyStrike(e, dPlayer);
      } else if (e.state === "recover") {
        e.timer -= dt;
        if (e.timer <= 0) e.state = "chase";
      } else if (e.state === "chase") {
        // desistir se o jogador fugiu para muito longe do posto
        if (e.kind !== "chefao" && dPlayer > 980 && dist(e.x, e.y, e.homeX, e.homeY) > 700) {
          e.state = "return";
          continue;
        }
        e.angle = Math.atan2(this.py - e.y, this.px - e.x);
        this.enemyChase(e, dt, dPlayer);
      }

      // Corpo sólido: Kael não atravessa nem fica dentro do inimigo
      // batendo sem risco. Comuns são empurrados; bruto/chefão empurram
      // o Kael (peso), o que quebra o spam colado no Malachar.
      if (!this.dead) {
        const minBody = e.radius + 19;
        if (dPlayer > 0.01 && dPlayer < minBody) {
          const push = minBody - dPlayer;
          const ux = (e.x - this.px) / dPlayer;
          const uy = (e.y - this.py) / dPlayer;
          if (e.kind === "chefao" || e.kind === "bruto" || e.kind === "golem") {
            this.px -= ux * push * 0.75;
            this.py -= uy * push * 0.75;
            e.x += ux * push * 0.25;
            e.y += uy * push * 0.25;
          } else {
            e.x += ux * push * 0.8;
            e.y += uy * push * 0.8;
          }
        }
      }
      // Separação consulta somente a célula atual e as oito vizinhas.
      const cx = Math.floor(e.x / mobCell);
      const cy = Math.floor(e.y / mobCell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const nearby = mobGrid.get(gx + "," + gy);
        if (!nearby) continue;
        for (const o of nearby) {
          if (o === e || o.state === "dead" || o.state === "dormant") continue;
          const d = dist(e.x, e.y, o.x, o.y);
          const min = e.radius + o.radius;
          if (d < min && d > 0.01) {
            e.x += ((e.x - o.x) / d) * (min - d) * 0.4;
            e.y += ((e.y - o.y) / d) * (min - d) * 0.4;
          }
        }
      }
      e.x = clamp(e.x, 40, WORLD_W - 40);
      e.y = clamp(e.y, 40, WORLD_H - 40);
      this.collide(e, e.radius * 0.8);
      // A fronteira da zona segura é sólida para mobs, mesmo perseguindo.
      if (e.kind !== "chefao") {
        for (const zone of SAFE_ZONES) {
          const dx = e.x - zone.x, dy = e.y - zone.y;
          const d = Math.hypot(dx, dy);
          const min = zone.r + e.radius + 4;
          if (d < min) {
            const ux = d > 0.01 ? dx / d : 1;
            const uy = d > 0.01 ? dy / d : 0;
            e.x = zone.x + ux * min;
            e.y = zone.y + uy * min;
          }
        }
      }
    }
    this.enemies = this.enemies.filter((e) => !(e.state === "dead" && e.timer <= 0));
  }

  private startWindup(e: Enemy, timer: number, kind: Enemy["attackKind"]) {
    e.state = "windup";
    e.timer = timer;
    e.windupTotal = timer;
    e.attackKind = kind;
  }

  private enemyChase(e: Enemy, dt: number, dPlayer: number) {
    const move = (speed: number, toward = true) => {
      const dir = toward ? 1 : -1;
      e.x += Math.cos(e.angle) * speed * dir * dt;
      e.y += Math.sin(e.angle) * speed * dir * dt;
      e.walkPhase += dt * 9;
    };
    if (e.kind === "cultista" || e.kind === "espectro") {
      const reach = e.kind === "espectro" ? 52 : 58;
      if (dPlayer > reach) move(e.speed);
      else if (e.attackCd <= 0) {
        this.startWindup(e, e.kind === "espectro" ? 0.3 : 0.44, "melee");
      }
    } else if (e.kind === "cavaleiro") {
      if (dPlayer > 72) move(e.speed);
      else if (e.attackCd <= 0) {
        this.startWindup(e, 0.55, "melee");
      }
    } else if (e.kind === "necromante") {
      if (dPlayer < 260) move(e.speed * 0.85, false);
      else if (dPlayer > 400) move(e.speed);
      if (e.attackCd <= 0 && dPlayer < 470) {
        this.startWindup(e, 0.7, "ranged");
      }
    } else if (e.kind === "cacador") {
      if (dPlayer < 210) move(e.speed, false);
      else if (dPlayer > 340) move(e.speed);
      if (e.attackCd <= 0 && dPlayer < 430) {
        this.startWindup(e, 0.48, "ranged");
      }
    } else if (e.kind === "golem") {
      if (dPlayer > 104) move(e.speed);
      else if (e.attackCd <= 0) {
        this.startWindup(e, 0.95, "slam");
      }
    } else if (e.kind === "arqueiro") {
      if (dPlayer < 240) move(e.speed * 0.9, false);
      else if (dPlayer > 380) move(e.speed);
      if (e.attackCd <= 0 && dPlayer < 460) {
        this.startWindup(e, 0.6, "ranged");
      }
    } else if (e.kind === "bruto") {
      if (dPlayer > 92) move(e.speed);
      else if (e.attackCd <= 0) {
        this.startWindup(e, 0.8, "slam");
      }
    } else if (e.kind === "chefao") {
      this.bossChase(e, dt, dPlayer, move);
    }
  }

  private bossChase(e: Enemy, dt: number, dPlayer: number, move: (s: number, t?: boolean) => void) {
    const frac = e.hp / e.maxHp;
    // invocações em 66% e 33%
    const stage = frac < 0.33 ? 2 : frac < 0.66 ? 1 : 0;
    if (stage > (e.summonStage ?? 0)) {
      e.summonStage = stage;
      this.onEvent({ type: "toast", text: stage === 2 ? "Fase final: esquive da área vermelha!" : "Fase 2: cultistas do Eclipse!" });
      this.onEvent({ type: "sound", name: "boss" });
      for (let i = 0; i < 2; i++) {
        const a = this.random() * Math.PI * 2;
        const c = this.makeEnemy("cultista", e.x + Math.cos(a) * 190, e.y + Math.sin(a) * 190, 1.4);
        c.state = "chase";
        this.enemies.push(c);
        this.burst(c.x, c.y, 22, "#a78bfa", 180);
      }
    }
    e.specialTimer = (e.specialTimer ?? 4) - dt;
    if ((e.specialTimer ?? 0) <= 0 && dPlayer > 150) {
      // chuva de projéteis do eclipse em leque / radial
      e.specialTimer = frac < 0.4 ? 2.8 : 3.6;
      this.startWindup(e, 0.8, "radial");
      e.chargeVx = 9999; // marca: ataque especial à distância
      return;
    }
    if (dPlayer > 105) {
      move(e.speed * (frac < 0.4 ? 1.25 : 1));
      // investida ocasional
      if (dPlayer > 300 && dPlayer < 560 && e.attackCd <= 0 && this.random() < dt * 0.35) {
        this.startWindup(e, 0.68, "charge");
        e.chargeVx = Math.cos(e.angle);
        e.chargeVy = Math.sin(e.angle);
      }
    } else if (e.attackCd <= 0) {
      this.startWindup(e, e.hp / e.maxHp < 0.4 ? 0.48 : 0.58, "slam");
      e.chargeVx = 0;
      e.chargeVy = 0;
    }
  }

  private enemyStrike(e: Enemy, dPlayer: number) {
    e.state = "recover";
    if (e.kind === "cultista") {
      e.timer = 0.55;
      e.attackCd = 1.05;
      e.x += Math.cos(e.angle) * 26;
      e.y += Math.sin(e.angle) * 26;
      if (dPlayer < 92) this.hurtPlayer(e.damage, e.name);
    } else if (e.kind === "arqueiro") {
      e.timer = 0.6;
      e.attackCd = 2.3;
      const a = Math.atan2(this.py - e.y, this.px - e.x);
      this.projectiles.push({
        x: e.x + Math.cos(a) * 24, y: e.y + Math.sin(a) * 24,
        vx: Math.cos(a) * 430, vy: Math.sin(a) * 430,
        damage: e.damage, hostile: true, life: 1.6, kind: "bolt",
      });
      this.onEvent({ type: "sound", name: "bolt" });
    } else if (e.kind === "espectro") {
      e.timer = 0.4;
      e.attackCd = 0.85;
      e.x += Math.cos(e.angle) * 34;
      e.y += Math.sin(e.angle) * 34;
      this.burst(e.x, e.y, 10, "#a78bfa", 160);
      if (dPlayer < 88) this.hurtPlayer(e.damage, e.name);
    } else if (e.kind === "cavaleiro") {
      e.timer = 0.65;
      e.attackCd = 1.5;
      e.x += Math.cos(e.angle) * 30;
      e.y += Math.sin(e.angle) * 30;
      this.ring(e.x, e.y, "#f87171");
      if (dPlayer < 108) this.hurtPlayer(e.damage, e.name);
    } else if (e.kind === "necromante") {
      e.timer = 0.7;
      e.attackCd = 2.6;
      const base = Math.atan2(this.py - e.y, this.px - e.x);
      for (const spread of [-0.16, 0, 0.16]) {
        this.projectiles.push({
          x: e.x + Math.cos(base + spread) * 24, y: e.y + Math.sin(base + spread) * 24,
          vx: Math.cos(base + spread) * 360, vy: Math.sin(base + spread) * 360,
          damage: e.damage, hostile: true, life: 1.8, kind: "eclipse",
        });
      }
      this.onEvent({ type: "sound", name: "special" });
    } else if (e.kind === "cacador") {
      e.timer = 0.5;
      e.attackCd = 1.7;
      const a = Math.atan2(this.py - e.y, this.px - e.x);
      for (const spread of [-0.07, 0.07]) {
        this.projectiles.push({
          x: e.x + Math.cos(a + spread) * 24, y: e.y + Math.sin(a + spread) * 24,
          vx: Math.cos(a + spread) * 500, vy: Math.sin(a + spread) * 500,
          damage: e.damage, hostile: true, life: 1.4, kind: "bolt",
        });
      }
      this.onEvent({ type: "sound", name: "bolt" });
    } else if (e.kind === "golem") {
      e.timer = 1.05;
      e.attackCd = 2.3;
      this.shake = Math.max(this.shake, 9);
      this.ring(e.x, e.y, "#d6c9a8");
      this.burst(e.x, e.y, 34, "#8b93a7", 280);
      this.onEvent({ type: "sound", name: "slam" });
      if (dPlayer < 158) this.hurtPlayer(e.damage, e.name);
    } else if (e.kind === "bruto") {
      e.timer = 0.9;
      e.attackCd = 1.9;
      this.shake = Math.max(this.shake, 6);
      this.ring(e.x, e.y, "#d6c9a8");
      this.burst(e.x, e.y, 24, "#8b93a7", 240);
      this.onEvent({ type: "sound", name: "slam" });
      if (dPlayer < 138) this.hurtPlayer(e.damage, e.name);
    } else if (e.kind === "chefao") {
      if (e.chargeVx === 9999) {
        // leque radial de projéteis do eclipse
        e.timer = 0.8;
        e.attackCd = 1.2;
        const base = Math.atan2(this.py - e.y, this.px - e.x);
        const n = e.hp / e.maxHp < 0.4 ? 14 : 9;
        for (let i = 0; i < n; i++) {
          const a = base + (i - (n - 1) / 2) * 0.24;
          this.projectiles.push({
            x: e.x + Math.cos(a) * 40, y: e.y + Math.sin(a) * 40,
            vx: Math.cos(a) * 330, vy: Math.sin(a) * 330,
            damage: 16, hostile: true, life: 2.2, kind: "eclipse",
          });
        }
        this.onEvent({ type: "sound", name: "special" });
        e.chargeVx = 0;
      } else if ((e.chargeVx ?? 0) !== 0 || (e.chargeVy ?? 0) !== 0) {
        // investida
        e.timer = 0.7;
        e.attackCd = 2.2;
        e.x += (e.chargeVx ?? 0) * 300;
        e.y += (e.chargeVy ?? 0) * 300;
        this.burst(e.x, e.y, 26, "#a78bfa", 220);
        this.shake = Math.max(this.shake, 8);
        this.onEvent({ type: "sound", name: "slam" });
        if (dist(e.x, e.y, this.px, this.py) < 135) this.hurtPlayer(34, e.name);
        e.chargeVx = 0;
        e.chargeVy = 0;
      } else {
        // golpe de espadão em arco
        e.timer = 0.62;
        e.attackCd = 1.3;
        this.ring(e.x, e.y, "#b91c1c");
        this.onEvent({ type: "sound", name: "swing" });
        // Fúria final: abaixo de 40% o espadão dói mais.
        if (dPlayer < 190) this.hurtPlayer(e.damage * (e.hp / e.maxHp < 0.4 ? 1.3 : 1), e.name);
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      // Projétil inimigo se desfaz na fronteira da zona segura.
      if (p.hostile && safeZoneAt(p.x, p.y)) {
        p.life = 0;
        continue;
      }
      if (p.hostile && dist(p.x, p.y, this.px, this.py) < 24) {
        p.life = 0;
        this.hurtPlayer(p.damage, p.kind === "bolt" ? "Um tiro inimigo" : "Magia do Eclipse");
      }
      if (!p.hostile) {
        for (const e of this.enemies) {
          if (e.state === "dead" || e.state === "dormant") continue;
          if (dist(p.x, p.y, e.x, e.y) < e.radius + 18) {
            p.life = 0;
            this.burst(p.x, p.y, 12, "#a78bfa", 220);
            this.damageEnemy(e, p.damage, Math.atan2(p.vy, p.vx), 150);
            break;
          }
        }
      }
    }
    compactByLife(this.projectiles);
  }

  private updateDrops(dt: number) {
    for (const d of this.drops) {
      d.life -= dt;
      const dd = dist(d.x, d.y, this.px, this.py);
      const magnetRange = d.kind === "item" ? 240 : 320;
      if (dd < magnetRange) {
        const a = Math.atan2(this.py - d.y, this.px - d.x);
        d.vx += Math.cos(a) * 1900 * dt;
        d.vy += Math.sin(a) * 1900 * dt;
      }
      // Atrito exponencial: preserva a resposta de 60 Hz sem depender do dt recebido.
      const drag = Math.pow(0.88, dt * 60);
      d.vx *= drag;
      d.vy *= drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (dd < 48) {
        d.life = 0;
        if (d.kind === "gold") {
          this.save.gold += d.amount;
          this.floater(this.px + (this.random() - 0.5) * 30, this.py - 44, `+${d.amount} ouro`, "#f3d97b", 13);
          this.onEvent({ type: "sound", name: "coin" });
        } else if (d.kind === "item" && d.item) {
          if (this.save.inventory.length < 60) {
            this.save.inventory.push(d.item);
            this.tutorialFlags.looted = true;
            this.floater(this.px, this.py - 56, "+ item", RARITY_COLOR[d.item.rarity], 14);
          } else {
            const value = itemSellValue(d.item);
            this.save.gold += value;
            this.floater(this.px, this.py - 56, `+${value} ouro`, "#f3d97b", 14);
          }
          this.onEvent({ type: "sound", name: "key" });
          this.onEvent({ type: "save" });
        } else {
          this.save.potions = Math.min(20, this.save.potions + 1);
          this.floater(this.px, this.py - 48, "+1 poção", "#4ade80", 14);
          this.onEvent({ type: "sound", name: "potion" });
          this.onEvent({ type: "save" });
        }
      }
    }
    compactByLife(this.drops);
  }

  private burst(x: number, y: number, n: number, color: string, speed: number) {
    for (let i = 0; i < n && this.particles.length < 420; i++) {
      const a = this.random() * Math.PI * 2;
      const v = speed * (0.25 + this.random() * 0.75);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
        life: 0.35 + this.random() * 0.5, maxLife: 0.8,
        size: 2 + this.random() * 4, color, gravity: 260,
      });
    }
  }
  /** Jato de partículas em cone (sangue/faíscas na direção do golpe). */
  private spray(x: number, y: number, angle: number, n: number, color: string, speed: number, spread: number) {
    for (let i = 0; i < n && this.particles.length < 420; i++) {
      const a = angle + (this.random() - 0.5) * 2 * spread;
      const v = speed * (0.35 + this.random() * 0.85);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 55,
        life: 0.3 + this.random() * 0.4, maxLife: 0.7,
        size: 2 + this.random() * 3.6, color, gravity: 330,
      });
    }
  }
  private ring(x: number, y: number, color: string) {
    for (let i = 0; i < 36 && this.particles.length < 420; i++) {
      const a = (i / 36) * Math.PI * 2;
      this.particles.push({
        x: x + Math.cos(a) * 30, y: y + Math.sin(a) * 30,
        vx: Math.cos(a) * 330, vy: Math.sin(a) * 330,
        life: 0.34, maxLife: 0.34, size: 4, color, gravity: 0,
      });
    }
  }
  private floater(x: number, y: number, text: string, color: string, size: number) {
    // Texto flutuante é só número/fala curta, pequeno e rápido: informação
    // de verdade vive no aviso lateral e no cartão do minimapa, nunca
    // empilhada no centro tampando o Kael (pedido do Luiz).
    const capped = Math.min(size, 20);
    // Mesmo texto no mesmo lugar: só renova a vida, não empilha cópia.
    const dup = this.floaters.find((f) => f.text === text && Math.hypot(f.x - x, f.y - y) < 160);
    if (dup) { dup.life = Math.max(dup.life, 0.8); return; }
    // No máximo um texto longo por vez na tela inteira.
    if (text.length > 14 && this.floaters.some((f) => f.text.length > 14)) return;
    if (text.length > 10 && this.floaters.some((f) => f.text.length > 10 && Math.hypot(f.x - x, f.y - y) < 300)) return;
    // Escada: quem nasce perto de outros sobe e desloca para o lado,
    // em vez de cair exatamente em cima e virar borrão ilegível.
    const near = this.floaters.filter((f) => Math.abs(f.x - x) < 150 && Math.abs(f.y - y) < 60).length;
    const slot = near % 4;
    const fx = x + (slot === 1 ? -52 : slot === 2 ? 52 : slot === 3 ? -26 : 0);
    const fy = y - Math.min(near, 3) * 30;
    this.floaters.push({ x: fx, y: fy, text, color, life: 0.8, size: capped });
    // Teto baixo: combate legível vale mais que todos os números.
    if (this.floaters.length > 10) this.floaters.shift();
  }

  // ---- desenho -------------------------------------------------------------
  draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const zoom = clamp(Math.min(w, h) / 560, 0.6, 1.12);
    const vw = w / zoom;
    const vh = h / zoom;
    let camX = clamp(this.px - vw / 2, 0, Math.max(0, WORLD_W - vw));
    let camY = clamp(this.py - vh / 2, 0, Math.max(0, WORLD_H - vh));
    if (WORLD_W < vw) camX = (WORLD_W - vw) / 2;
    if (WORLD_H < vh) camY = (WORLD_H - vh) / 2;
    const shX = (this.random() - 0.5) * this.shake;
    const shY = (this.random() - 0.5) * this.shake;

    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camX + shX, -camY + shY);

    const view = { x: camX - 80, y: camY - 80, w: vw + 160, h: vh + 160 };
    this.drawGround(ctx, view);
    this.drawPaths(ctx, view);
    this.drawGroundDetail(ctx, view);
    this.drawPuddles(ctx, view);

    // entidades ordenadas por Y (profundidade)
    type Drawable = { y: number; draw: () => void };
    const drawables: Drawable[] = [];
    for (const o of OBSTACLES) {
      if (o.x < view.x - 260 || o.x > view.x + view.w + 260 || o.y < view.y - 320 || o.y > view.y + view.h + 200) continue;
      drawables.push({ y: o.y + (o.h ? o.h / 2 : o.r * 0.4), draw: () => this.drawObstacle(ctx, o) });
    }
    // portão
    if (GATE.x > view.x - 300 && GATE.x < view.x + view.w + 300 && GATE.y > view.y - 300 && GATE.y < view.y + view.h + 300) {
      drawables.push({ y: GATE.y + 30, draw: () => this.drawGate(ctx) });
    }
    // Moradores e guardas da cidade viva (fallback 2D).
    for (const npc of this.ambientNpcs) {
      if (npc.x < view.x - 60 || npc.x > view.x + view.w + 60 || npc.y < view.y - 60 || npc.y > view.y + view.h + 60) continue;
      drawables.push({ y: npc.y + 14, draw: () => {
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.beginPath(); ctx.ellipse(npc.x, npc.y + 13, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `hsl(${npc.hue} 32% 34%)`;
        ctx.beginPath(); ctx.moveTo(npc.x - 11, npc.y + 14); ctx.lineTo(npc.x, npc.y - 22); ctx.lineTo(npc.x + 11, npc.y + 14); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#c9a186";
        ctx.beginPath(); ctx.arc(npc.x, npc.y - 24, 7, 0, Math.PI * 2); ctx.fill();
      } });
    }
    for (const guard of this.cityGuards) {
      if (guard.x < view.x - 60 || guard.x > view.x + view.w + 60 || guard.y < view.y - 60 || guard.y > view.y + view.h + 60) continue;
      drawables.push({ y: guard.y + 14, draw: () => {
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath(); ctx.ellipse(guard.x, guard.y + 14, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#33415e";
        ctx.beginPath(); ctx.moveTo(guard.x - 12, guard.y + 15); ctx.lineTo(guard.x, guard.y - 26); ctx.lineTo(guard.x + 12, guard.y + 15); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#d8c690"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(guard.x + 13, guard.y + 12); ctx.lineTo(guard.x + 13, guard.y - 38); ctx.stroke();
        ctx.fillStyle = "#c9a186";
        ctx.beginPath(); ctx.arc(guard.x, guard.y - 27, 7, 0, Math.PI * 2); ctx.fill();
      } });
    }
    // baús, chave, NPCs
    for (const c of CHESTS) {
      if (c.x < view.x || c.x > view.x + view.w || c.y < view.y || c.y > view.y + view.h) continue;
      drawables.push({ y: c.y + 14, draw: () => this.drawChest(ctx, c.x, c.y, this.save.chests.includes(c.id)) });
    }
    if (!this.save.hasKey) {
      drawables.push({ y: KEY_POS.y + 10, draw: () => this.drawKey(ctx) });
    }
    drawables.push({ y: NPCS.marta.y + 16, draw: () => this.drawMarta(ctx) });
    if (!this.save.choices.prisioneiro || this.save.choices.prisioneiro === "deixar") {
      drawables.push({ y: NPCS.prisioneiro.y + 16, draw: () => this.drawPrisoner(ctx) });
    }
    for (const d of this.drops) {
      drawables.push({ y: d.y, draw: () => this.drawDrop(ctx, d) });
    }
    for (const e of this.enemies) {
      if (e.x < view.x - 120 || e.x > view.x + view.w + 120 || e.y < view.y - 160 || e.y > view.y + view.h + 120) continue;
      drawables.push({ y: e.y + e.radius * 0.5, draw: () => this.drawEnemy(ctx, e) });
    }
    if (!this.dead) drawables.push({ y: this.py + 14, draw: () => this.drawPlayer(ctx) });
    // fantasmas do dash (desfoque de movimento)
    for (const t of this.trail) {
      ctx.save();
      ctx.globalAlpha = (t.life / 0.28) * 0.4;
      ctx.translate(t.x, t.y);
      ctx.scale(Math.cos(t.angle) >= 0 ? 1 : -1, 1);
      ctx.fillStyle = "#8b5cf6";
      ctx.beginPath();
      ctx.moveTo(-10, -40);
      ctx.quadraticCurveTo(16, -44, 16, -16);
      ctx.lineTo(12, 22);
      ctx.lineTo(-14, 22);
      ctx.quadraticCurveTo(-18, -16, -10, -40);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    // projéteis
    for (const p of this.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      if (p.kind === "bolt") {
        ctx.strokeStyle = "#d6c9a8";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(10, 0);
        ctx.stroke();
        ctx.fillStyle = "#e8e0cc";
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(8, -4);
        ctx.lineTo(8, 4);
        ctx.closePath();
        ctx.fill();
      } else {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 16);
        g.addColorStop(0, "#e9d5ff");
        g.addColorStop(0.4, "#a78bfa");
        g.addColorStop(1, "rgba(124,58,237,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // ondas de impacto (fallback 2D)
    for (const im of this.impacts) {
      const prog = 1 - clamp(im.life / 0.34, 0, 1);
      ctx.globalAlpha = (1 - prog) * 0.8;
      ctx.strokeStyle = im.kill ? "#a78bfa" : im.crit ? "#fbbf24" : "#f3d97b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(im.x, im.y + 8, 14 + prog * (im.crit || im.kill ? 74 : 44), 6 + prog * 26, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // partículas
    for (const p of this.particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // luz das tochas
    ctx.globalCompositeOperation = "lighter";
    for (const t of TORCHES) {
      if (t.x < view.x - 200 || t.x > view.x + view.w + 200 || t.y < view.y - 200 || t.y > view.y + view.h + 200) continue;
      const flicker = 0.9 + Math.sin(this.time * 9 + t.x) * 0.08 + this.random() * 0.05;
      const g = ctx.createRadialGradient(t.x, t.y - 26, 4, t.x, t.y - 26, 168 * flicker);
      g.addColorStop(0, "rgba(255,178,72,0.42)");
      g.addColorStop(0.45, "rgba(255,128,44,0.2)");
      g.addColorStop(1, "rgba(255,100,30,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(t.x, t.y - 26, 168 * flicker, 0, Math.PI * 2);
      ctx.fill();
      // fachos volumétricos tremulando na névoa
      for (let r = 0; r < 3; r++) {
        const ra = -Math.PI / 2 + (r - 1) * 0.55 + Math.sin(this.time * 2.6 + t.x + r * 2) * 0.09;
        const len = 168 * flicker;
        const grad = ctx.createLinearGradient(t.x, t.y - 32, t.x + Math.cos(ra) * len, t.y - 32 + Math.sin(ra) * len);
        grad.addColorStop(0, "rgba(255,186,92,0.34)");
        grad.addColorStop(1, "rgba(255,140,50,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y - 32);
        ctx.lineTo(t.x + Math.cos(ra - 0.16) * len, t.y - 32 + Math.sin(ra - 0.16) * len);
        ctx.lineTo(t.x + Math.cos(ra + 0.16) * len, t.y - 32 + Math.sin(ra + 0.16) * len);
        ctx.closePath();
        ctx.fill();
      }
      // chama
      ctx.fillStyle = "#ffb347";
      ctx.beginPath();
      ctx.ellipse(t.x, t.y - 34 - Math.sin(this.time * 11 + t.y) * 2, 5, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff3c4";
      ctx.beginPath();
      ctx.ellipse(t.x, t.y - 30, 2.5, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // halo do jogador
    const pg = ctx.createRadialGradient(this.px, this.py, 10, this.px, this.py, 190);
    pg.addColorStop(0, "rgba(232,224,204,0.10)");
    pg.addColorStop(1, "rgba(232,224,204,0)");
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(this.px, this.py, 190, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    // 8) Dispersão de luz: cinzas e folhas acendem por dentro perto das
    // tochas (halo quente) e contra o eclipse; longe da luz, foscas e frias.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const a of this.ash) {
      if (a.x < view.x || a.x > view.x + view.w || a.y < view.y || a.y > view.y + view.h) continue;
      let glow = 0;
      for (const t of TORCHES) {
        const d = Math.hypot(a.x - t.x, a.y - t.y);
        if (d < 230) glow = Math.max(glow, 1 - d / 230);
      }
      const ay = a.y + Math.sin(this.time * 2 + a.phase) * 4;
      if (glow > 0.12) {
        const halo = ctx.createRadialGradient(a.x, ay, 0, a.x, ay, a.size * 5.5);
        halo.addColorStop(0, `rgba(255,224,168,${0.85 * glow})`);
        halo.addColorStop(0.4, `rgba(255,170,84,${0.4 * glow})`);
        halo.addColorStop(1, "rgba(255,150,60,0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(a.x, ay, a.size * 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = glow > 0.12 ? `rgba(255,236,196,${0.55 + glow * 0.45})` : "rgba(198,206,224,0.5)";
      ctx.beginPath();
      ctx.arc(a.x, ay, a.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // névoa rasteira que acende por dentro: quente onde cruza luz de tocha
    // ou os raios do eclipse, fria e azulada na sombra
    for (let i = 0; i < 9; i++) {
      const fx = camX + ((i * 397 + this.time * 14) % (vw + 500)) - 250;
      const fy = camY + ((i * 271) % Math.max(1, vh));
      let warm = 0;
      for (const t of TORCHES) {
        const d = Math.hypot(fx - t.x, fy - t.y);
        if (d < 340) warm = Math.max(warm, 1 - d / 340);
      }
      const fog = ctx.createRadialGradient(fx, fy, 10, fx, fy, 260);
      if (warm > 0.15) {
        fog.addColorStop(0, `rgba(255,196,128,${0.16 * warm + 0.04})`);
        fog.addColorStop(1, "rgba(255,180,110,0)");
      } else {
        fog.addColorStop(0, "rgba(168,182,212,0.1)");
        fog.addColorStop(1, "rgba(168,182,212,0)");
      }
      ctx.fillStyle = fog;
      ctx.beginPath();
      ctx.ellipse(fx, fy, 260, 58, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // textos flutuantes
    ctx.textAlign = "center";
    for (const f of this.floaters) {
      ctx.globalAlpha = clamp(f.life / 0.6, 0, 1);
      ctx.font = `700 ${f.size}px Spectral, Georgia, serif`;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineWidth = 4;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // céu de eclipse tingindo a cena: quente no topo, frio embaixo (ambiente)
    const amb = ctx.createLinearGradient(0, 0, 0, h);
    amb.addColorStop(0, "rgba(255,166,88,0.055)");
    amb.addColorStop(0.45, "rgba(90,80,140,0.05)");
    amb.addColorStop(1, "rgba(16,28,54,0.10)");
    ctx.fillStyle = amb;
    ctx.fillRect(0, 0, w, h);
    // raios do eclipse atravessando a névoa (volumétrico)
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      const bx = w * (0.16 + i * 0.24) + Math.sin(this.time * 0.24 + i * 1.7) * 26;
      const grad = ctx.createLinearGradient(bx, 0, bx + w * 0.22, h);
      grad.addColorStop(0, "rgba(255,204,128,0.1)");
      grad.addColorStop(1, "rgba(255,196,110,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx, -10);
      ctx.lineTo(bx + w * 0.09, -10);
      ctx.lineTo(bx + w * 0.31, h + 10);
      ctx.lineTo(bx + w * 0.2, h + 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // correção de cor cinematográfica: sombras azul-petróleo, luzes quentes
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    const grade = ctx.createLinearGradient(0, 0, w, h);
    grade.addColorStop(0, "rgba(255,170,90,0.30)");
    grade.addColorStop(0.5, "rgba(70,80,120,0.20)");
    grade.addColorStop(1, "rgba(10,40,60,0.34)");
    ctx.fillStyle = grade;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // marcador do objetivo (seta na borda da tela)
    this.drawObjectiveMarker(ctx, w, h, camX, camY, zoom);

    // vinheta + flash de dano
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(2,3,8,0.4)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    if (this.hurtFlash > 0) {
      ctx.fillStyle = `rgba(153,27,27,${clamp(this.hurtFlash, 0, 0.35) * 0.55})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.hp < this.stats.maxHp * 0.28 && !this.dead) {
      const pulse = 0.16 + Math.sin(this.time * 5) * 0.07;
      const lg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.max(w, h) * 0.72);
      lg.addColorStop(0, "rgba(153,27,27,0)");
      lg.addColorStop(1, `rgba(153,27,27,${pulse})`);
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawObjectiveMarker(ctx: CanvasRenderingContext2D, w: number, h: number, camX: number, camY: number, zoom: number) {
    const obj = OBJECTIVES[this.save.stage];
    if (!obj.marker || this.dead) return;
    const sx = (obj.marker.x - camX) * zoom;
    const sy = (obj.marker.y - camY) * zoom;
    const margin = 54;
    const onScreen = sx > margin && sx < w - margin && sy > margin + 60 && sy < h - margin - 90;
    const bob = Math.sin(this.time * 3.2) * 5;
    ctx.save();
    if (onScreen) {
      ctx.translate(sx, sy - 64 + bob);
      ctx.fillStyle = "#f3d97b";
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(-10, -6);
      ctx.lineTo(10, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -16, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const cx = clamp(sx, margin, w - margin);
      const cy = clamp(sy, margin + 70, h - margin - 100);
      const ang = Math.atan2(sy - h / 2, sx - w / 2);
      const meters = Math.round(dist(this.px, this.py, obj.marker.x, obj.marker.y) / 12);
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = "rgba(13,16,24,0.82)";
      ctx.strokeStyle = "rgba(201,162,39,0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f3d97b";
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-ang);
      ctx.font = "600 12px Spectral, Georgia, serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineWidth = 3;
      ctx.strokeText(`${meters}m`, 0, 36);
      ctx.fillStyle = "#f3d97b";
      ctx.fillText(`${meters}m`, 0, 36);
    }
    ctx.restore();
  }

  private drawGround(ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }) {
    for (const r of REGIONS) {
      const x = Math.max(r.x, view.x);
      const y = Math.max(r.y, view.y);
      const x2 = Math.min(r.x + r.w, view.x + view.w);
      const y2 = Math.min(r.y + r.h, view.y + view.h);
      if (x2 <= x || y2 <= y) continue;
      ctx.fillStyle = r.ground;
      ctx.fillRect(x, y, x2 - x, y2 - y);
      // ladrilhos alternados
      const tile = 96;
      ctx.fillStyle = r.groundAlt;
      const startTx = Math.floor(x / tile);
      const startTy = Math.floor(y / tile);
      for (let tx = startTx; tx * tile < x2; tx++) {
        for (let ty = startTy; ty * tile < y2; ty++) {
          if ((tx + ty) % 2 === 0) continue;
          ctx.fillRect(Math.max(tx * tile, x), Math.max(ty * tile, y), Math.min(tile, x2 - tx * tile), Math.min(tile, y2 - ty * tile));
        }
      }
    }
    // Relevo no modo leve: células grandes clareiam no alto e escurecem
    // nas depressões (mesma terrainHeight do 3D, sem granulado).
    {
      const cell = 150;
      for (let gx = Math.floor(view.x / cell) * cell; gx < view.x + view.w; gx += cell) {
        for (let gy = Math.floor(view.y / cell) * cell; gy < view.y + view.h; gy += cell) {
          const hgt = terrainHeight(gx + cell / 2, gy + cell / 2);
          if (Math.abs(hgt) < 0.12) continue;
          ctx.fillStyle = hgt > 0
            ? `rgba(226,232,246,${Math.min(0.16, hgt * 0.055)})`
            : `rgba(4,8,14,${Math.min(0.2, -hgt * 0.14)})`;
          ctx.fillRect(gx, gy, cell, cell);
        }
      }
    }
    // Piso das casas entráveis (interior visível no modo leve).
    for (const house of ENTERABLE_HOUSES) {
      if (house.x + house.w < view.x || house.x - house.w > view.x + view.w) continue;
      if (house.y + house.h < view.y || house.y - house.h > view.y + view.h) continue;
      ctx.fillStyle = "#4a3520";
      ctx.fillRect(house.x - house.w / 2, house.y - house.h / 2, house.w, house.h);
      ctx.strokeStyle = "rgba(0,0,0,0.45)";
      ctx.lineWidth = 2;
      for (let i = 1; i < 6; i++) {
        const yy = house.y - house.h / 2 + (house.h / 6) * i;
        ctx.beginPath(); ctx.moveTo(house.x - house.w / 2, yy); ctx.lineTo(house.x + house.w / 2, yy); ctx.stroke();
      }
      ctx.fillStyle = "rgba(93,18,32,0.85)";
      ctx.fillRect(house.x - 42, house.y - 30, 84, 60);
      ctx.strokeStyle = "rgba(243,217,123,0.55)";
      ctx.strokeRect(house.x - 42, house.y - 30, 84, 60);
    }
    // 1) Ruído procedural em várias escalas: grão fino de pedra/terra, manchas
    // de cinza clara, terra escura e musgo — o chão nunca é uma cor chapada.
    if (!this.noisePattern) {
      const tile = document.createElement("canvas");
      tile.width = 512;
      tile.height = 512;
      const tctx = tile.getContext("2d");
      if (tctx) {
        let seed = 987654321;
        const rnd = () => {
          seed = (seed * 1103515245 + 12345) >>> 0;
          return (seed % 10000) / 10000;
        };
        const img = tctx.createImageData(512, 512);
        for (let py = 0; py < 512; py++) {
          for (let px = 0; px < 512; px++) {
            // valor multi-oitava (células de 64/16/4 px) = pedra irregular
            const cell = (s: number) => {
              const cx = Math.floor(px / s) % 64;
              const cy = Math.floor(py / s) % 64;
              let h = (cx * 374761393 + cy * 668265263 + s * 1442695041) >>> 0;
              h = Math.imul(h ^ (h >> 13), 1274126177);
              return ((h ^ (h >> 16)) % 1000) / 1000;
            };
            const v = cell(64) * 0.62 + cell(16) * 0.38;
            const g = 52 + Math.floor(v * 168);
            const i = (py * 512 + px) * 4;
            img.data[i] = g;
            img.data[i + 1] = g - 3;
            img.data[i + 2] = g + 10;
            img.data[i + 3] = 255;
          }
        }
        tctx.putImageData(img, 0, 0);
        // manchas grandes: cinza pálida, terra úmida, musgo, pedra clara
        const stains = [
          "rgba(196,200,210,0.20)", // cinza acumulada
          "rgba(24,20,16,0.26)", // terra escura
          "rgba(58,84,54,0.20)", // musgo
          "rgba(150,158,178,0.18)", // pedra lavada
          "rgba(96,74,52,0.20)", // barro
        ];
        for (let i = 0; i < 340; i++) {
          tctx.fillStyle = stains[Math.floor(rnd() * stains.length)] ?? "rgba(120,120,130,0.2)";
          tctx.beginPath();
          tctx.ellipse(rnd() * 512, rnd() * 512, 14 + rnd() * 64, 8 + rnd() * 34, rnd() * 3, 0, Math.PI * 2);
          tctx.fill();
        }
        // grão grosso: pedrinhas claras e escuras com ponto de luz
        for (let i = 0; i < 130; i++) {
          const x = rnd() * 512;
          const y = rnd() * 512;
          const r = 1 + rnd() * 3.2;
          tctx.fillStyle = rnd() < 0.5 ? "rgba(210,216,230,0.5)" : "rgba(8,10,16,0.55)";
          tctx.beginPath();
          tctx.ellipse(x, y, r, r * 0.65, rnd() * 3, 0, Math.PI * 2);
          tctx.fill();
        }
        this.noisePattern = ctx.createPattern(tile, "repeat");
      }
    }
    if (this.noisePattern) {
      ctx.save();
      ctx.globalAlpha = 0.035;
      ctx.globalCompositeOperation = "overlay";
      ctx.fillStyle = this.noisePattern;
      ctx.fillRect(view.x, view.y, view.w, view.h);
      ctx.globalAlpha = 0.012;
      ctx.globalCompositeOperation = "soft-light";
      ctx.fillRect(view.x + 173, view.y + 97, view.w, view.h);
      ctx.restore();
    }
    // manchas de variação por região (cinza no cemitério, musgo na floresta…)
    const stainCell = 210;
    for (let cx = Math.floor(view.x / stainCell); cx * stainCell < view.x + view.w; cx++) {
      for (let cy = Math.floor(view.y / stainCell); cy * stainCell < view.y + view.h; cy++) {
        let seed = (cx * 2246822519 + cy * 3266489917) >>> 0;
        const rnd = () => {
          seed = (seed * 1103515245 + 12345) >>> 0;
          return (seed % 10000) / 10000;
        };
        const sx = cx * stainCell + rnd() * stainCell;
        const sy = cy * stainCell + rnd() * stainCell;
        const region = regionAt(sx, sy).id;
        const color =
          region === "floresta"
            ? "rgba(52,92,52,0.20)"
            : region === "cemiterio"
              ? "rgba(188,196,204,0.15)"
              : region === "catedral"
                ? "rgba(112,96,168,0.13)"
                : "rgba(150,118,84,0.16)";
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 60 + rnd() * 90, 30 + rnd() * 48, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 2) Relevo (normais): juntas afundadas — sulco escuro + fio de luz forte
    // na borda voltada para o eclipse; cada ladrilho tem topo e lateral.
    const jt = 96;
    for (let x = Math.floor(view.x / jt) * jt; x < view.x + view.w; x += jt) {
      ctx.strokeStyle = "rgba(0,0,0,0.62)";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, view.y); ctx.lineTo(x, view.y + view.h); ctx.stroke();
      ctx.strokeStyle = "rgba(226,234,250,0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + 3, view.y); ctx.lineTo(x + 3, view.y + view.h); ctx.stroke();
    }
    for (let y = Math.floor(view.y / jt) * jt; y < view.y + view.h; y += jt) {
      ctx.strokeStyle = "rgba(0,0,0,0.62)";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(view.x, y); ctx.lineTo(view.x + view.w, y); ctx.stroke();
      ctx.strokeStyle = "rgba(226,234,250,0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(view.x, y + 3); ctx.lineTo(view.x + view.w, y + 3); ctx.stroke();
    }
    // mosaico do eclipse no altar da catedral
    ctx.save();
    ctx.translate(2850, 560);
    ctx.strokeStyle = "rgba(201,162,39,0.28)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(124,58,237,0.3)";
    ctx.beginPath();
    ctx.arc(0, 0, 180, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(5,6,12,0.75)";
    ctx.beginPath();
    ctx.arc(0, 0, 92, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(243,217,123,0.65)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
    // fronteira das zonas seguras: anel dourado suave no chão
    for (const zone of SAFE_ZONES) {
      if (zone.x + zone.r < view.x || zone.x - zone.r > view.x + view.w || zone.y + zone.r < view.y || zone.y - zone.r > view.y + view.h) continue;
      ctx.save();
      ctx.strokeStyle = "rgba(243,217,123,0.4)";
      ctx.lineWidth = 5;
      ctx.setLineDash([26, 18]);
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, zone.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(243,217,123,0.05)";
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, zone.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // praça da vila
    ctx.save();
    ctx.translate(650, 2050);
    ctx.strokeStyle = "rgba(154,163,184,0.22)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 170, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawPaths(ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const path of PATHS) {
      const trace = () => {
        ctx.beginPath();
        path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      };
      // borda escura afundada (oclusão do caminho no terreno)
      ctx.strokeStyle = "rgba(16,13,10,0.95)";
      ctx.lineWidth = 104;
      trace();
      // piso sólido de paralelepípedo: base de pedra fria com juntas
      ctx.strokeStyle = "rgba(52,56,64,0.98)";
      ctx.lineWidth = 92;
      trace();
      ctx.strokeStyle = "rgba(74,79,88,0.98)";
      ctx.lineWidth = 78;
      trace();
      ctx.strokeStyle = "rgba(92,97,106,0.9)";
      ctx.lineWidth = 58;
      trace();
      // sulcos de rodas/pés: dois trilhos escuros com fio de luz (relevo)
      for (const off of [-19, 19]) {
        for (const [style, width, dy] of [
          ["rgba(30,24,18,0.55)", 9, 0],
          ["rgba(214,196,164,0.20)", 3, 5],
        ] as const) {
          ctx.strokeStyle = style;
          ctx.lineWidth = width;
          ctx.beginPath();
          path.forEach((p, i) => {
            const q = path[Math.min(i + 1, path.length - 1)] ?? p;
            const prev = path[Math.max(i - 1, 0)] ?? p;
            const ang = Math.atan2(q.y - prev.y, q.x - prev.x) + Math.PI / 2;
            const x = p.x + Math.cos(ang) * off;
            const y = p.y + Math.sin(ang) * off + dy;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
      }
      // pedras, cinza e torrões espalhados deterministicamente pela estrada
      for (let s = 0; s < path.length - 1; s++) {
        const a = path[s];
        const b = path[s + 1];
        if (!a || !b) continue;
        if (Math.max(a.x, b.x) < view.x - 80 || Math.min(a.x, b.x) > view.x + view.w + 80) continue;
        if (Math.max(a.y, b.y) < view.y - 80 || Math.min(a.y, b.y) > view.y + view.h + 80) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.floor(len / 34);
        for (let i = 0; i <= steps; i++) {
          let seed = (s * 100003 + i * 9176 + Math.floor(a.x)) >>> 0;
          const rnd = () => {
            seed = (seed * 1103515245 + 12345) >>> 0;
            return (seed % 10000) / 10000;
          };
          const t = steps === 0 ? 0 : i / steps;
          const px = a.x + (b.x - a.x) * t + (rnd() - 0.5) * 74;
          const py = a.y + (b.y - a.y) * t + (rnd() - 0.5) * 54;
          // paralelepípedos alinhados à estrada (fileiras desencontradas)
          if (i % 2 === 0) {
            const ang = Math.atan2(b.y - a.y, b.x - a.x);
            for (const off of [-27, -9, 9, 27]) {
              const cxp = a.x + (b.x - a.x) * t - Math.sin(ang) * off + ((i / 2 + off) % 2) * 7;
              const cyp = a.y + (b.y - a.y) * t + Math.cos(ang) * off;
              ctx.save();
              ctx.translate(cxp, cyp);
              ctx.rotate(ang);
              ctx.fillStyle = "rgba(18,20,26,0.55)";
              ctx.fillRect(-13, -7, 26, 14);
              ctx.fillStyle = rnd() > 0.5 ? "rgba(128,134,144,0.9)" : "rgba(104,110,120,0.9)";
              ctx.fillRect(-12, -8, 24, 13);
              ctx.fillStyle = "rgba(226,230,238,0.28)";
              ctx.fillRect(-12, -8, 24, 3);
              ctx.restore();
            }
          }
          const kind = rnd();
          if (kind < 0.2) {
            // pedra com sombra de contato e topo iluminado
            const r = 4 + rnd() * 8;
            ctx.fillStyle = "rgba(0,0,0,0.45)";
            ctx.beginPath(); ctx.ellipse(px + 3, py + 4, r, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(146,152,170,0.75)";
            ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.62, rnd() * 3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(232,238,250,0.55)";
            ctx.beginPath(); ctx.ellipse(px - r * 0.3, py - r * 0.3, r * 0.45, r * 0.22, -0.4, 0, Math.PI * 2); ctx.fill();
          } else if (kind < 0.75) {
            ctx.fillStyle = "rgba(198,202,212,0.28)"; // monte de cinza fosca
            ctx.beginPath(); ctx.ellipse(px, py, 12 + rnd() * 22, 6 + rnd() * 10, rnd() * 3, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.fillStyle = "rgba(40,32,24,0.5)"; // torrão de terra
            ctx.beginPath(); ctx.ellipse(px, py, 8 + rnd() * 14, 5 + rnd() * 7, rnd() * 3, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    }
  }

  private drawGroundDetail(ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }) {
    // Detalhes determinísticos por célula: tufos, rachaduras, pedras, cinza.
    const cell = 92;
    const x0 = Math.floor(view.x / cell);
    const x1 = Math.floor((view.x + view.w) / cell);
    const y0 = Math.floor(view.y / cell);
    const y1 = Math.floor((view.y + view.h) / cell);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        let seed = (cx * 374761393 + cy * 668265263) >>> 0;
        const rnd = () => {
          seed = (seed * 1103515245 + 12345) >>> 0;
          return (seed % 10000) / 10000;
        };
        const px = cx * cell + rnd() * cell;
        const py = cy * cell + rnd() * cell;
        const kind = rnd();
        if (kind < 0.34) {
          // tufo de mato morto com sombra de contato e pontas contra a luz
          ctx.fillStyle = "rgba(0,0,0,0.4)";
          ctx.beginPath(); ctx.ellipse(px + 5, py + 4, 17, 6, 0.3, 0, Math.PI * 2); ctx.fill();
          for (let i = 0; i < 9; i++) {
            const a = -Math.PI / 2 + (rnd() - 0.5) * 1.5;
            const len = 17 + rnd() * 15;
            ctx.strokeStyle = i % 3 === 0 ? "rgba(196,178,120,0.75)" : "rgba(104,126,88,0.8)";
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.quadraticCurveTo(px + Math.cos(a) * len * 0.6, py + Math.sin(a) * len * 0.7, px + Math.cos(a) * len, py + Math.sin(a) * len);
            ctx.stroke();
          }
        } else if (kind < 0.58) {
          // 2) rachadura afundada: sulco preto largo + fio de luz forte ao lado
          const cx2 = px + (rnd() - 0.5) * 84;
          const cy2 = py + (rnd() - 0.5) * 48;
          const cx3 = px + (rnd() - 0.5) * 132;
          const cy3 = py + (rnd() - 0.5) * 82;
          const traceCrack = (dx: number, dy: number) => {
            ctx.beginPath();
            ctx.moveTo(px + dx, py + dy);
            ctx.lineTo(cx2 + dx, cy2 + dy);
            ctx.lineTo(cx3 + dx, cy3 + dy);
            ctx.stroke();
          };
          ctx.strokeStyle = "rgba(230,238,252,0.42)";
          ctx.lineWidth = 2.6;
          traceCrack(3.5, 3.5);
          ctx.strokeStyle = "rgba(0,0,0,0.85)";
          ctx.lineWidth = 4.4;
          traceCrack(0, 0);
          // ramificação
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(cx2, cy2);
          ctx.lineTo(cx2 + (rnd() - 0.5) * 60, cy2 + 18 + rnd() * 30);
          ctx.stroke();
        } else if (kind < 0.78) {
          // pedra: lateral sombreada, topo iluminado, sombra de contato (AO)
          const r = 10 + rnd() * 15;
          ctx.fillStyle = "rgba(0,0,0,0.55)";
          ctx.beginPath(); ctx.ellipse(px + r * 0.45, py + r * 0.5, r * 1.05, r * 0.42, 0.25, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(52,58,76,0.95)";
          ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.68, rnd() * 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(148,158,182,0.9)";
          ctx.beginPath(); ctx.ellipse(px - r * 0.16, py - r * 0.24, r * 0.78, r * 0.46, -0.3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(238,244,255,0.65)";
          ctx.beginPath(); ctx.ellipse(px - r * 0.38, py - r * 0.42, r * 0.36, r * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
        } else if (kind < 0.9) {
          // monte de cinza pálida e fosca (rugosidade alta: zero brilho)
          ctx.fillStyle = "rgba(0,0,0,0.35)";
          ctx.beginPath(); ctx.ellipse(px + 6, py + 7, 30, 11, 0.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(186,190,200,0.34)";
          ctx.beginPath(); ctx.ellipse(px, py, 26 + rnd() * 22, 10 + rnd() * 8, rnd() * 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(214,218,228,0.3)";
          ctx.beginPath(); ctx.ellipse(px - 8, py - 4, 15 + rnd() * 12, 6 + rnd() * 5, -0.3, 0, Math.PI * 2); ctx.fill();
        } else if (kind < 0.96) {
          // poça d'água: superfície lisa espelhando o céu do eclipse
          const pw = 34 + rnd() * 52;
          const ph = pw * 0.36;
          const pg = ctx.createLinearGradient(px, py - ph, px, py + ph);
          pg.addColorStop(0, "rgba(96,116,158,0.92)");
          pg.addColorStop(0.45, "rgba(38,50,80,0.94)");
          pg.addColorStop(1, "rgba(12,17,32,0.96)");
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.ellipse(px, py, pw, ph, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,0.55)";
          ctx.lineWidth = 3;
          ctx.stroke();
          // coroa do eclipse refletida, bem acesa
          ctx.strokeStyle = "rgba(255,214,130,0.9)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(px - pw * 0.25, py - ph * 0.2, pw * 0.3, ph * 0.46, 0, Math.PI * 1.02, Math.PI * 1.98);
          ctx.stroke();
          ctx.fillStyle = "rgba(8,10,20,0.85)";
          ctx.beginPath();
          ctx.ellipse(px - pw * 0.25, py - ph * 0.2, pw * 0.24, ph * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
          // brilho especular (rugosidade ~0 da água contra a cinza fosca)
          ctx.fillStyle = "rgba(238,246,255,0.75)";
          ctx.beginPath();
          ctx.ellipse(px + pw * 0.32, py - ph * 0.38, pw * 0.24, ph * 0.17, -0.3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // vela votiva
          ctx.fillStyle = "#d8cfb4";
          ctx.fillRect(px - 2.5, py - 8, 5, 9);
          ctx.fillStyle = "rgba(255,190,90,0.9)";
          ctx.beginPath();
          ctx.ellipse(px, py - 12, 2.4, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // 7) Reflexo planar: a poça é um espelho — céu do eclipse, chamas das
  // tochas próximas e a silhueta invertida de quem está ao lado, com ondulação.
  private drawPuddles(ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }) {
    for (const p of PUDDLES) {
      if (p.x < view.x - p.rx - 60 || p.x > view.x + view.w + p.rx + 60) continue;
      if (p.y < view.y - p.ry - 60 || p.y > view.y + view.h + p.ry + 60) continue;
      // margem irregular (nada de disco perfeito) + oclusão da água no terreno
      const blob = (scale: number, dy: number) => {
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const wob = 1 + Math.sin(a * 3 + p.x * 0.01) * 0.1 + Math.sin(a * 5 + p.y * 0.013) * 0.06;
          const x = p.x + Math.cos(a) * p.rx * scale * wob;
          const y = p.y + dy + Math.sin(a) * p.ry * scale * wob;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };
      ctx.fillStyle = "rgba(6,8,14,0.55)";
      blob(1.08, 5);
      ctx.fill();
      ctx.save();
      blob(1, 0);
      ctx.clip();
      // céu refletido: claro no topo (horizonte do eclipse), fundo escuro
      const sky = ctx.createLinearGradient(p.x, p.y - p.ry, p.x, p.y + p.ry);
      sky.addColorStop(0, "#42557c");
      sky.addColorStop(0.38, "#22314f");
      sky.addColorStop(0.72, "#1c2745");
      sky.addColorStop(1, "#0d1428");
      ctx.fillStyle = sky;
      ctx.fillRect(p.x - p.rx, p.y - p.ry, p.rx * 2, p.ry * 2);
      // eclipse espelhado: disco negro com coroa dourada acesa
      const ex = p.x - p.rx * 0.34;
      const ey = p.y - p.ry * 0.28 + Math.sin(this.time * 1.7 + p.x) * 1.6;
      const corona = ctx.createRadialGradient(ex, ey, 4, ex, ey, p.rx * 0.38);
      corona.addColorStop(0, "rgba(255,226,160,0.8)");
      corona.addColorStop(0.45, "rgba(255,186,92,0.34)");
      corona.addColorStop(1, "rgba(255,160,70,0)");
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.ellipse(ex, ey, p.rx * 0.38, p.ry * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#05070f";
      ctx.beginPath();
      ctx.ellipse(ex, ey, p.rx * 0.15, p.ry * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,230,170,0.95)";
      ctx.lineWidth = 2.6;
      ctx.stroke();
      // chamas das tochas próximas refletidas em riscos verticais tremulantes
      for (const t of TORCHES) {
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d > 520) continue;
        const fx = p.x + clamp((t.x - p.x) * 0.55, -p.rx * 0.85, p.rx * 0.85);
        const strength = 1 - d / 520;
        for (let i = 0; i < 5; i++) {
          const wob = Math.sin(this.time * 6 + i * 1.9 + t.x) * (3 + i * 1.6);
          ctx.strokeStyle = `rgba(255,${150 + i * 14},60,${0.75 * strength * (1 - i * 0.16)})`;
          ctx.lineWidth = 5 - i * 0.7;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(fx + wob, p.y - p.ry * 0.55 + i * p.ry * 0.3);
          ctx.lineTo(fx - wob, p.y - p.ry * 0.55 + (i + 0.72) * p.ry * 0.3);
          ctx.stroke();
        }
      }
      // silhueta invertida do herói (e de inimigos) ao lado da poça
      const reflectFigure = (fx: number, fy: number, scale: number, cape: string) => {
        const dx = fx - p.x;
        if (Math.abs(dx) > p.rx * 1.7 || Math.abs(fy - p.y) > 240) return;
        const rx = p.x + dx * 0.82 + Math.sin(this.time * 3.1 + fy) * 2.4;
        const ry = p.y + p.ry * 0.34;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.scale(scale, -scale * 0.62); // espelhado e achatado pela perspectiva
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = cape;
        ctx.beginPath();
        ctx.moveTo(-13, -34);
        ctx.quadraticCurveTo(-30, -10, -26, 24);
        ctx.lineTo(-8, 14);
        ctx.lineTo(2, 28);
        ctx.lineTo(12, 10);
        ctx.quadraticCurveTo(16, -16, 12, -34);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#10141f";
        ctx.beginPath();
        ctx.ellipse(1, -44, 11, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(232,238,250,0.85)";
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(14, -22);
        ctx.lineTo(44, -4);
        ctx.stroke();
        ctx.restore();
      };
      if (!this.dead) reflectFigure(this.px, this.py, 1.05, "#5c1220");
      for (const e of this.enemies) {
        if (e.state !== "dead" && e.state !== "dormant") reflectFigure(e.x, e.y, e.radius / 22, "#1d1628");
      }
      // ondulações: anéis finos atravessando o espelho
      ctx.strokeStyle = "rgba(220,232,255,0.34)";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 4; i++) {
        const rr = ((this.time * 22 + i * 37 + p.x) % 90) / 90;
        ctx.globalAlpha = 0.5 * (1 - rr);
        ctx.beginPath();
        ctx.ellipse(p.x + p.rx * 0.3, p.y + p.ry * 0.12, 12 + rr * p.rx * 0.55, 4 + rr * p.ry * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // brilho especular duro (rugosidade ~0) cortando a superfície
      const spec = ctx.createLinearGradient(p.x - p.rx, p.y - p.ry, p.x + p.rx, p.y + p.ry);
      spec.addColorStop(0.32, "rgba(255,255,255,0)");
      spec.addColorStop(0.5, "rgba(240,247,255,0.16)");
      spec.addColorStop(0.62, "rgba(255,255,255,0)");
      ctx.fillStyle = spec;
      ctx.fillRect(p.x - p.rx, p.y - p.ry, p.rx * 2, p.ry * 2);
      ctx.restore();
      // fio de luz na borda superior da água
      ctx.strokeStyle = "rgba(226,238,255,0.5)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * (1.06 + (i / 10) * 0.88);
        const wob = 1 + Math.sin(a * 3 + p.x * 0.01) * 0.1 + Math.sin(a * 5 + p.y * 0.013) * 0.06;
        const x = p.x + Math.cos(a) * p.rx * wob;
        const y = p.y + Math.sin(a) * p.ry * wob;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  private shadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number) {
    // 6) Sombra suave longa: a luz do eclipse (noroeste) deita a sombra para
    // sudeste, desfocando e clareando com a distância (penumbra em camadas).
    for (let i = 5; i >= 1; i--) {
      ctx.fillStyle = `rgba(2,4,10,${0.085 + (5 - i) * 0.038})`;
      ctx.beginPath();
      ctx.ellipse(
        x + rx * 0.42 * i,
        y + rx * 0.15 * i,
        rx * (0.92 + i * 0.3),
        rx * 0.38 * (1 + i * 0.16),
        0.3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    // 4) Oclusão de ambiente: contato bem escuro colado na base.
    const ao = ctx.createRadialGradient(x, y, rx * 0.1, x, y, rx * 1.3);
    ao.addColorStop(0, "rgba(0,0,0,0.82)");
    ao.addColorStop(0.55, "rgba(0,0,0,0.52)");
    ao.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = ao;
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 1.3, rx * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sombra longa de parede/casa: polígono projetado para sudeste com penumbra.
  private longRectShadow(ctx: CanvasRenderingContext2D, w: number, h: number, depth: number) {
    for (let i = 4; i >= 1; i--) {
      const ox = depth * i * 0.34;
      const oy = depth * i * 0.13;
      ctx.fillStyle = `rgba(2,4,10,${0.1 + (4 - i) * 0.045})`;
      ctx.beginPath();
      ctx.moveTo(-w / 2, h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.lineTo(w / 2 + ox, h / 2 + oy + i * 7);
      ctx.lineTo(-w / 2 + ox * 0.72, h / 2 + oy + i * 7);
      ctx.closePath();
      ctx.fill();
    }
    // faixa de oclusão colada na base sul da parede
    const ao = ctx.createLinearGradient(0, h / 2 - 4, 0, h / 2 + 46);
    ao.addColorStop(0, "rgba(0,0,0,0.72)");
    ao.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = ao;
    ctx.fillRect(-w / 2 - 6, h / 2 - 4, w + 12, 50);
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, o: Obstacle) {
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.kind === "furniture") {
      const w = o.w ?? 40; const h = o.h ?? 40;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(-w / 2 + 4, -h / 2 + 7, w, h);
      ctx.fillStyle = "#5d4126";
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "rgba(243,217,123,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    } else if (o.kind === "structure" && o.label === "casa-entravel") {
      const w = o.w ?? 40; const h = o.h ?? 18;
      ctx.fillStyle = "#6b5a44";
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "rgba(20,14,8,0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    } else if (o.kind === "structure") {
      // Marco gótico no modo leve: bloco de pedra com arco ogival e flecha.
      const w = o.w ?? o.r * 2;
      const h = o.h ?? o.r * 2;
      this.longRectShadow(ctx, w, h, 170);
      const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      grad.addColorStop(0, "#3a4054");
      grad.addColorStop(0.5, "#272c3c");
      grad.addColorStop(1, "#141824");
      ctx.fillStyle = grad;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      // Arco ogival com vitral violeta na face sul.
      const aw = Math.min(54, w * 0.34);
      const ah = Math.min(96, h * 0.72);
      ctx.fillStyle = "rgba(139,92,246,0.75)";
      ctx.beginPath();
      ctx.moveTo(-aw / 2, h / 2);
      ctx.lineTo(-aw / 2, h / 2 - ah * 0.55);
      ctx.quadraticCurveTo(-aw * 0.4, h / 2 - ah * 0.9, 0, h / 2 - ah);
      ctx.quadraticCurveTo(aw * 0.4, h / 2 - ah * 0.9, aw / 2, h / 2 - ah * 0.55);
      ctx.lineTo(aw / 2, h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(232,224,204,0.5)";
      ctx.stroke();
      // Flecha/pináculo deslocado para o norte (altura na vista inclinada).
      ctx.fillStyle = "#1d2130";
      ctx.beginPath();
      ctx.moveTo(-26, -h / 2 - 6);
      ctx.lineTo(0, -h / 2 - 92);
      ctx.lineTo(26, -h / 2 - 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(255,196,120,0.45)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-26, -h / 2 - 6);
      ctx.lineTo(0, -h / 2 - 92);
      ctx.lineTo(26, -h / 2 - 6);
      ctx.stroke();
    } else if (o.kind === "house") {
      const w = o.w ?? 200;
      const h = o.h ?? 160;
      this.longRectShadow(ctx, w, h, 150);
      // paredes de pedra: lateral leste sombreada, oeste pegando luz
      const wallGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      wallGrad.addColorStop(0, "#313849");
      wallGrad.addColorStop(0.45, "#232733");
      wallGrad.addColorStop(1, "#12151f");
      ctx.fillStyle = wallGrad;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 2;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2, -h / 2 + (h / 5) * i);
        ctx.lineTo(w / 2, -h / 2 + (h / 5) * i);
        ctx.stroke();
      }
      // telhado quebrado (vista de cima, deslocado)
      ctx.fillStyle = o.seed % 2 ? "#211a24" : "#1d1f2e";
      ctx.beginPath();
      ctx.moveTo(-w / 2 - 12, -h / 2 - 34);
      ctx.lineTo(0, -h / 2 - 78);
      ctx.lineTo(w / 2 + 12, -h / 2 - 34);
      ctx.lineTo(w / 2 - 22, h / 2 - 44);
      ctx.lineTo(-w / 2 + 30, h / 2 - 30);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.stroke();
      // cumeeira iluminada pelo eclipse + telhas com relevo
      ctx.strokeStyle = "rgba(255,196,120,0.5)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-w / 2 - 12, -h / 2 - 34);
      ctx.lineTo(0, -h / 2 - 78);
      ctx.lineTo(w / 2 + 12, -h / 2 - 34);
      ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.4)";
      ctx.lineWidth = 2;
      for (let i = 1; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(-w / 2 + (w / 6) * i, -h / 2 - 40);
        ctx.lineTo(-w / 2 + (w / 6) * i + 14, h / 2 - 40);
        ctx.stroke();
      }
      // buraco no telhado + viga caída
      ctx.fillStyle = "#0d0f16";
      ctx.beginPath();
      ctx.ellipse(w * 0.16, -h * 0.42, w * 0.2, 26, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#4a3520";
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(-w * 0.34, -h * 0.62);
      ctx.lineTo(w * 0.1, -h * 0.18);
      ctx.stroke();
      // janela acesa ou escura
      ctx.fillStyle = o.seed % 3 === 0 ? "rgba(255,180,80,0.85)" : "#0a0c12";
      ctx.fillRect(-w * 0.3, h * 0.08, 26, 34);
      ctx.strokeStyle = "#3d4356";
      ctx.lineWidth = 3;
      ctx.strokeRect(-w * 0.3, h * 0.08, 26, 34);
      // porta
      ctx.fillStyle = "#17110a";
      ctx.fillRect(w * 0.12, h / 2 - 52, 36, 52);
      ctx.strokeStyle = "#5a4632";
      ctx.lineWidth = 3;
      ctx.strokeRect(w * 0.12, h / 2 - 52, 36, 52);
      // segunda janela + luz quente vazando (casa habitada/refinada)
      const lit = o.seed % 3 !== 1;
      if (lit) {
        const glow = ctx.createRadialGradient(w * 0.3, h * 0.18, 2, w * 0.3, h * 0.18, 58);
        glow.addColorStop(0, "rgba(255,190,100,0.4)");
        glow.addColorStop(1, "rgba(255,190,100,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(w * 0.3 - 58, h * 0.18 - 58, 116, 116);
      }
      ctx.fillStyle = lit ? "rgba(255,196,105,0.95)" : "#0a0c12";
      ctx.fillRect(w * 0.24, h * 0.02, 24, 32);
      ctx.strokeStyle = "#3d4356";
      ctx.strokeRect(w * 0.24, h * 0.02, 24, 32);
      ctx.beginPath();
      ctx.moveTo(w * 0.24 + 12, h * 0.02); ctx.lineTo(w * 0.24 + 12, h * 0.02 + 32);
      ctx.moveTo(w * 0.24, h * 0.02 + 16); ctx.lineTo(w * 0.24 + 24, h * 0.02 + 16);
      ctx.stroke();
      // fundação de pedra + chaminé com fumaça leve
      ctx.fillStyle = "rgba(70,76,88,0.9)";
      ctx.fillRect(-w / 2 - 4, h / 2 - 10, w + 8, 12);
      ctx.fillStyle = "#3a3f4d";
      ctx.fillRect(w * 0.28, -h / 2 - 72, 26, 44);
      ctx.fillStyle = "rgba(210,214,224,0.28)";
      ctx.beginPath(); ctx.ellipse(w * 0.28 + 18, -h / 2 - 88, 16, 9, 0.3, 0, Math.PI * 2); ctx.fill();
    } else if (o.kind === "wall") {
      const w = o.w ?? 200;
      const h = o.h ?? 44;
      const horizontal = w >= h;
      if (horizontal) this.longRectShadow(ctx, w, h, 170);
      else {
        // muro vertical: sombra longa para leste + oclusão na base
        for (let i = 4; i >= 1; i--) {
          ctx.fillStyle = `rgba(2,4,10,${0.1 + (4 - i) * 0.045})`;
          ctx.fillRect(w / 2, -h / 2 + i * 9, 34 * i, h);
        }
        const aoV = ctx.createLinearGradient(w / 2, 0, w / 2 + 52, 0);
        aoV.addColorStop(0, "rgba(0,0,0,0.7)");
        aoV.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = aoV;
        ctx.fillRect(w / 2, -h / 2, 52, h);
      }
      // face sul na sombra, topo pegando a luz do eclipse (relevo)
      const face = ctx.createLinearGradient(0, -h / 2 - 26, 0, h / 2);
      face.addColorStop(0, "#39415a");
      face.addColorStop(0.3, "#262b3a");
      face.addColorStop(1, "#141824");
      ctx.fillStyle = face;
      ctx.fillRect(-w / 2, -h / 2 - 26, w, h + 26);
      ctx.fillStyle = "#4d5878";
      ctx.fillRect(-w / 2, -h / 2 - 26, w, 13);
      ctx.fillStyle = "rgba(255,205,140,0.4)";
      ctx.fillRect(-w / 2, -h / 2 - 26, w, 3.5);
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 2;
      const step = 64;
      for (let x = -w / 2 + step; x < w / 2; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, -h / 2 - 10);
        ctx.lineTo(x, h / 2);
        ctx.stroke();
      }
      // ameias
      ctx.fillStyle = "#39415a";
      for (let x = -w / 2 + 8; x < w / 2 - 20; x += 58) {
        ctx.fillRect(x, -h / 2 - 44, 30, 20);
      }
    } else if (o.kind === "pillar") {
      this.shadow(ctx, 6, 18, 52);
      ctx.fillStyle = "#2b3145";
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#39415a";
      ctx.beginPath();
      ctx.arc(0, -8, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(201,162,39,0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -8, 27, 0.4, 2.4);
      ctx.stroke();
      ctx.fillStyle = "#454f6e";
      ctx.beginPath();
      ctx.arc(-6, -14, 15, 0, Math.PI * 2);
      ctx.fill();
      // especular no mármore polido do topo (rugosidade baixa)
      ctx.fillStyle = "rgba(240,246,255,0.7)";
      ctx.beginPath();
      ctx.ellipse(-13, -22, 9, 4.5, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,205,140,0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -8, 27, Math.PI * 1.05, Math.PI * 1.55);
      ctx.stroke();
    } else if (o.kind === "tree") {
      // 6) A floresta deita na estrada: cada galho projeta uma faixa longa e
      // desfocada para sudeste; 4) a base fica em oclusão quase preta.
      ctx.lineCap = "round";
      for (let i = 0; i < 7; i++) {
        const a = 0.32 + (i / 7) * 0.85 + ((o.seed * (i + 2)) % 10) * 0.035;
        const len = 190 + ((o.seed * (i + 5)) % 130);
        for (const [width, alpha] of [[26, 0.1], [15, 0.14], [7, 0.2]] as const) {
          ctx.strokeStyle = `rgba(2,5,9,${alpha})`;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(6, 12);
          ctx.quadraticCurveTo(
            Math.cos(a) * len * 0.55,
            12 + Math.sin(a) * len * 0.55 + 16,
            Math.cos(a) * len,
            12 + Math.sin(a) * len + 34,
          );
          ctx.stroke();
        }
      }
      this.shadow(ctx, 8, 16, 58);
      // galhos retorcidos
      ctx.strokeStyle = "#1c1712";
      ctx.lineCap = "round";
      const branches = 6;
      for (let i = 0; i < branches; i++) {
        const a = (i / branches) * Math.PI * 2 + (o.seed % 10) * 0.35;
        const len = 58 + ((o.seed * (i + 3)) % 40);
        ctx.lineWidth = 9 - i * 0.7;
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.quadraticCurveTo(Math.cos(a) * len * 0.5, -30 + Math.sin(a) * len * 0.35, Math.cos(a) * len, -44 + Math.sin(a) * len * 0.55);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * len * 0.7, -38 + Math.sin(a) * len * 0.45);
        ctx.lineTo(Math.cos(a + 0.6) * len * 1.05, -58 + Math.sin(a + 0.6) * len * 0.6);
        ctx.stroke();
      }
      // tronco
      const tg = ctx.createLinearGradient(-16, 0, 16, 0);
      tg.addColorStop(0, "#120e0a");
      tg.addColorStop(0.5, "#33261a");
      tg.addColorStop(1, "#120e0a");
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(-17, 16);
      ctx.lineTo(-9, -34);
      ctx.lineTo(9, -34);
      ctx.lineTo(17, 16);
      ctx.closePath();
      ctx.fill();
      // contorno quente do eclipse no lado noroeste do tronco (dispersão)
      ctx.strokeStyle = "rgba(255,176,96,0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-15, 14);
      ctx.lineTo(-8, -32);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,196,130,0.28)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const a = -2.4 + i * 0.7 + (o.seed % 5) * 0.2;
        ctx.beginPath();
        ctx.moveTo(-4, -30);
        ctx.lineTo(Math.cos(a) * 62, -44 + Math.sin(a) * 34);
        ctx.stroke();
      }
      // variação de copa por semente/região: pinheiro, copa musgosa ou morta
      const variant = Math.abs(o.seed) % 4;
      const regionId = regionAt(o.x, o.y).id;
      if (variant === 0 || regionId === "coroa-boreal") {
        ctx.fillStyle = regionId === "coroa-boreal" ? "rgba(52,78,72,0.92)" : "rgba(38,62,44,0.9)";
        for (let layer = 0; layer < 3; layer++) {
          const wdt = 58 - layer * 14;
          const yy = -34 - layer * 30;
          ctx.beginPath();
          ctx.moveTo(-wdt / 2, yy);
          ctx.lineTo(0, yy - 44);
          ctx.lineTo(wdt / 2, yy);
          ctx.closePath();
          ctx.fill();
        }
        if (regionId === "coroa-boreal") {
          ctx.fillStyle = "rgba(226,238,246,0.55)";
          ctx.beginPath(); ctx.ellipse(0, -112, 16, 7, 0, 0, Math.PI * 2); ctx.fill();
        }
      } else if (variant === 1) {
        ctx.fillStyle = regionId === "terras-crepusculo" ? "rgba(74,58,96,0.88)" : "rgba(52,74,48,0.88)";
        for (const [cx, cy, r] of [[-26, -58, 30], [24, -66, 34], [0, -88, 36]] as const) {
          ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.72, 0.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "rgba(220,228,210,0.16)";
        ctx.beginPath(); ctx.ellipse(-12, -92, 24, 12, -0.3, 0, Math.PI * 2); ctx.fill();
      } else if (variant === 2) {
        ctx.fillStyle = "rgba(96,84,52,0.75)";
        for (const [cx, cy, r] of [[-34, -52, 18], [30, -70, 20], [2, -92, 16]] as const) {
          ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.6, 0.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      // raízes
      ctx.strokeStyle = "#241a10";
      ctx.lineWidth = 6;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + o.seed;
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.lineTo(Math.cos(a) * 34, 16 + Math.sin(a) * 12);
        ctx.stroke();
      }
    } else if (o.kind === "tomb") {
      this.shadow(ctx, 3, 14, 30);
      ctx.save();
      ctx.rotate(((o.seed % 7) - 3) * 0.06);
      const tombGrad = ctx.createLinearGradient(-15, 0, 15, 0);
      tombGrad.addColorStop(0, o.seed % 4 === 0 ? "#4d5878" : "#3d465f");
      tombGrad.addColorStop(0.55, "#2e3448");
      tombGrad.addColorStop(1, "#161a26");
      ctx.fillStyle = tombGrad;
      ctx.beginPath();
      ctx.moveTo(-15, 14);
      ctx.lineTo(-15, -16);
      ctx.quadraticCurveTo(0, -32, 15, -16);
      ctx.lineTo(15, 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.55)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // fio de luz no topo curvo da lápide (relevo)
      ctx.strokeStyle = "rgba(255,214,150,0.65)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-15, -14);
      ctx.quadraticCurveTo(0, -33, 13, -18);
      ctx.stroke();
      ctx.strokeStyle = "rgba(232,224,204,0.55)";
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(0, -6);
      ctx.moveTo(-6, -16);
      ctx.lineTo(6, -16);
      ctx.stroke();
      ctx.restore();
    } else if (o.kind === "mausoleum") {
      const w = o.w ?? 260;
      const h = o.h ?? 170;
      this.longRectShadow(ctx, w, h, 190);
      ctx.fillStyle = "#222839";
      ctx.fillRect(-w / 2, -h / 2, w, h);
      // frontão triangular
      ctx.fillStyle = "#2e3550";
      ctx.beginPath();
      ctx.moveTo(-w / 2 - 16, -h / 2);
      ctx.lineTo(0, -h / 2 - 84);
      ctx.lineTo(w / 2 + 16, -h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(201,162,39,0.4)";
      ctx.lineWidth = 3;
      ctx.stroke();
      // colunas
      for (const cx of [-w / 2 + 26, -46, 46, w / 2 - 26]) {
        ctx.fillStyle = "#39415a";
        ctx.fillRect(cx - 11, -h / 2 + 6, 22, h - 6);
        ctx.fillStyle = "#454f6e";
        ctx.fillRect(cx - 11, -h / 2 + 6, 7, h - 6);
      }
      // porta de bronze entreaberta com luz violeta
      ctx.fillStyle = "#0a0614";
      ctx.fillRect(-34, -h / 2 + 34, 68, h - 34);
      ctx.fillStyle = "rgba(139,92,246,0.5)";
      ctx.fillRect(-3, -h / 2 + 34, 6, h - 34);
      ctx.fillStyle = "#4a3a14";
      ctx.fillRect(-34, -h / 2 + 34, 28, h - 34);
      ctx.fillRect(8, -h / 2 + 34, 26, h - 34);
    } else if (o.kind === "forge") {
      this.shadow(ctx, 6, 30, 56);
      ctx.fillStyle = "#2b2f3d";
      ctx.beginPath();
      ctx.ellipse(0, 8, 52, 34, 0, 0, Math.PI * 2);
      ctx.fill();
      const fg = ctx.createRadialGradient(0, 0, 2, 0, 0, 40);
      fg.addColorStop(0, "#fff3c4");
      fg.addColorStop(0.35, "#ff9a3c");
      fg.addColorStop(1, "rgba(185,28,28,0.15)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.ellipse(0, 2, 38, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      // bigorna
      ctx.fillStyle = "#454f6e";
      ctx.fillRect(-14, 34, 44, 12);
      ctx.fillRect(-4, 46, 22, 14);
      // chaminé
      ctx.fillStyle = "#232733";
      ctx.fillRect(30, -66, 26, 62);
    } else if (o.kind === "cage") {
      this.shadow(ctx, 4, 26, 48);
      ctx.strokeStyle = "#39415a";
      ctx.lineWidth = 5;
      ctx.strokeRect(-42, -58, 84, 92);
      ctx.lineWidth = 3.5;
      for (let x = -28; x <= 28; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, -58);
        ctx.lineTo(x, 34);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-42, -12);
      ctx.lineTo(42, -12);
      ctx.stroke();
      if (!this.save.choices.prisioneiro) {
        // selo do eclipse
        ctx.fillStyle = "#1a1030";
        ctx.beginPath();
        ctx.arc(0, -12, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#a78bfa";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    } else if (o.kind === "altar") {
      this.shadow(ctx, 8, 44, 84);
      ctx.fillStyle = "#262b3a";
      ctx.fillRect(-78, -18, 156, 58);
      ctx.fillStyle = "#313849";
      ctx.fillRect(-88, -34, 176, 20);
      ctx.strokeStyle = "rgba(201,162,39,0.5)";
      ctx.lineWidth = 3;
      ctx.strokeRect(-88, -34, 176, 20);
      // coração de cinzas flutuando
      const bobY = Math.sin(this.time * 2) * 5;
      const hg = ctx.createRadialGradient(0, -66 + bobY, 2, 0, -66 + bobY, 44);
      hg.addColorStop(0, "rgba(255,220,150,0.95)");
      hg.addColorStop(0.4, "rgba(255,140,60,0.55)");
      hg.addColorStop(1, "rgba(185,28,28,0)");
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, -66 + bobY, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2a1a12";
      ctx.beginPath();
      ctx.moveTo(0, -46 + bobY);
      ctx.bezierCurveTo(-20, -66 + bobY, -12, -88 + bobY, 0, -78 + bobY);
      ctx.bezierCurveTo(12, -88 + bobY, 20, -66 + bobY, 0, -46 + bobY);
      ctx.fill();
      ctx.strokeStyle = "#ffb347";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (o.kind === "statue") {
      this.shadow(ctx, 5, 24, 36);
      ctx.fillStyle = "#2e3448";
      ctx.fillRect(-24, 8, 48, 22);
      // anjo de pedra
      ctx.fillStyle = "#454f6e";
      ctx.beginPath();
      ctx.moveTo(-12, 10);
      ctx.quadraticCurveTo(-16, -38, 0, -52);
      ctx.quadraticCurveTo(16, -38, 12, 10);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -58, 11, 0, Math.PI * 2);
      ctx.fill();
      // asas
      ctx.fillStyle = "#39415a";
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 8, -44);
        ctx.quadraticCurveTo(s * 46, -70, s * 40, -18);
        ctx.quadraticCurveTo(s * 22, -26, s * 10, -14);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // rock
      this.shadow(ctx, 4, o.r * 0.5, o.r);
      ctx.fillStyle = "#2c3247";
      ctx.beginPath();
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = o.r * (0.75 + ((o.seed * (i + 2)) % 10) / 28);
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr * 0.72 - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(232,224,204,0.13)";
      ctx.beginPath();
      ctx.ellipse(-o.r * 0.25, -o.r * 0.4, o.r * 0.42, o.r * 0.2, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawGate(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(GATE.x, GATE.y);
    // sombra longa do portão deitando na estrada + oclusão na base das torres
    this.longRectShadow(ctx, 262, 64, 210);
    this.shadow(ctx, -104, 36, 52);
    this.shadow(ctx, 104, 36, 52);
    // torres do portão
    for (const s of [-1, 1]) {
      ctx.fillStyle = "#262b3a";
      ctx.fillRect(s * 104 - 26, -96, 52, 130);
      ctx.fillStyle = "#39415a";
      ctx.beginPath();
      ctx.moveTo(s * 104 - 32, -96);
      ctx.lineTo(s * 104, -140);
      ctx.lineTo(s * 104 + 32, -96);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,180,80,0.9)";
      ctx.fillRect(s * 104 - 6, -76, 12, 20);
      // aresta oeste da torre pegando luz; face leste em sombra
      ctx.fillStyle = "rgba(255,205,140,0.45)";
      ctx.fillRect(s * 104 - 26, -96, 4, 130);
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.fillRect(s * 104 + 14, -96, 12, 130);
    }
    if (!this.save.gateOpen) {
      // grades de ferro com selo
      ctx.fillStyle = "#141824";
      ctx.fillRect(-90, -72, 180, 104);
      ctx.strokeStyle = "#454f6e";
      ctx.lineWidth = 6;
      for (let x = -78; x <= 78; x += 22) {
        ctx.beginPath();
        ctx.moveTo(x, -72);
        ctx.lineTo(x, 32);
        ctx.stroke();
      }
      // fio especular no ferro das grades (rugosidade baixa do metal)
      ctx.strokeStyle = "rgba(226,236,252,0.75)";
      ctx.lineWidth = 1.8;
      for (let x = -80; x <= 76; x += 22) {
        ctx.beginPath();
        ctx.moveTo(x, -72);
        ctx.lineTo(x, 32);
        ctx.stroke();
      }
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-90, -40);
      ctx.lineTo(90, -40);
      ctx.moveTo(-90, 8);
      ctx.lineTo(90, 8);
      ctx.stroke();
      // fechadura de osso
      ctx.fillStyle = "#e8e0cc";
      ctx.beginPath();
      ctx.arc(0, -16, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#141824";
      ctx.beginPath();
      ctx.arc(0, -20, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-3, -20, 6, 14);
    } else {
      // grades abertas encostadas
      ctx.strokeStyle = "#454f6e";
      ctx.lineWidth = 6;
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(s * (86 - i * 8), -72);
          ctx.lineTo(s * (86 - i * 8), 32);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawChest(ctx: CanvasRenderingContext2D, x: number, y: number, opened: boolean) {
    ctx.save();
    ctx.translate(x, y);
    this.shadow(ctx, 3, 16, 32);
    if (!opened) {
      const g = ctx.createRadialGradient(0, -8, 2, 0, -8, 52);
      g.addColorStop(0, "rgba(243,217,123,0.35)");
      g.addColorStop(1, "rgba(243,217,123,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -8, 52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#3a2a16";
    ctx.fillRect(-28, -8, 56, 26);
    ctx.fillStyle = opened ? "#241a0d" : "#4a3520";
    ctx.beginPath();
    ctx.moveTo(-28, -8);
    ctx.quadraticCurveTo(0, opened ? -44 : -34, 28, -8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#c9a227";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, -22);
    ctx.lineTo(-14, 18);
    ctx.moveTo(14, -22);
    ctx.lineTo(14, 18);
    ctx.stroke();
    if (!opened) {
      ctx.fillStyle = "#f3d97b";
      ctx.fillRect(-6, -14, 12, 14);
    } else {
      ctx.fillStyle = "rgba(243,217,123,0.25)";
      ctx.beginPath();
      ctx.ellipse(0, -12, 20, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawKey(ctx: CanvasRenderingContext2D) {
    const bobY = Math.sin(this.time * 2.6) * 5;
    ctx.save();
    ctx.translate(KEY_POS.x, KEY_POS.y + bobY);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 58);
    g.addColorStop(0, "rgba(232,224,204,0.4)");
    g.addColorStop(1, "rgba(232,224,204,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(-0.6);
    ctx.strokeStyle = "#e8e0cc";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(-16, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(30, 0);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(20, 12);
    ctx.moveTo(30, 0);
    ctx.lineTo(30, 15);
    ctx.stroke();
    ctx.restore();
  }

  private drawDrop(ctx: CanvasRenderingContext2D, d: Drop) {
    ctx.save();
    ctx.translate(d.x, d.y + Math.sin(this.time * 5 + d.x) * 2);
    if (d.kind === "gold") {
      ctx.fillStyle = "#f3d97b";
      ctx.strokeStyle = "#92600a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 7, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,252,230,0.95)";
      ctx.beginPath();
      ctx.ellipse(-2.4, -2, 2.6, 1.5, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (d.kind === "item" && d.item) {
      const color = RARITY_COLOR[d.item.rarity];
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.28;
      ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      if (d.item.slot === "weapon") {
        ctx.beginPath(); ctx.moveTo(-12, 12); ctx.lineTo(12, -14); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(4, 10); ctx.stroke();
      } else if (d.item.slot === "helmet") {
        ctx.beginPath(); ctx.arc(0, 2, 12, Math.PI, 0); ctx.lineTo(12, 10); ctx.lineTo(-12, 10); ctx.closePath(); ctx.stroke();
      } else {
        ctx.strokeRect(-11, -13, 22, 26);
        ctx.beginPath(); ctx.moveTo(-11, -4); ctx.lineTo(11, -4); ctx.stroke();
      }
    } else {
      ctx.fillStyle = "rgba(74,222,128,0.9)";
      ctx.beginPath();
      ctx.arc(0, 2, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14532d";
      ctx.fillRect(-3, -12, 6, 7);
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.beginPath();
      ctx.arc(-3, -1, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- personagens ---------------------------------------------------------
  private drawPlayer(ctx: CanvasRenderingContext2D) {
    const blink = this.iframes > 0 && Math.floor(this.time * 18) % 2 === 0 && this.dashTimer <= 0;
    ctx.save();
    ctx.translate(this.px, this.py);
    this.shadow(ctx, 0, 18, 26);
    if (blink) ctx.globalAlpha = 0.45;
    const bob = Math.abs(Math.sin(this.walkPhase)) * 3;
    ctx.translate(0, -bob);
    ctx.scale(1.14, 1.14);
    // anel de luz sob o herói para leitura no meio da luta
    ctx.strokeStyle = "rgba(243,217,123,0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 20, 27, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    const facing = Math.cos(this.angle) >= 0 ? 1 : -1;
    ctx.scale(facing, 1);
    const tilt = clamp(Math.sin(this.angle), -1, 1) * 0.08;
    ctx.rotate(tilt);

    // capa vermelha rasgada atrás
    const capeWave = Math.sin(this.time * 6 + this.walkPhase) * 5;
    ctx.fillStyle = "#6d1420";
    ctx.beginPath();
    ctx.moveTo(-8, -34);
    ctx.quadraticCurveTo(-34, -18, -38 - capeWave, 16);
    ctx.lineTo(-26, 8);
    ctx.lineTo(-30 - capeWave, 26);
    ctx.lineTo(-16, 14);
    ctx.lineTo(-12, 30);
    ctx.quadraticCurveTo(-6, 6, -4, -20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.moveTo(-8, -34);
    ctx.quadraticCurveTo(-26, -14, -28, 18);
    ctx.lineTo(-16, 10);
    ctx.quadraticCurveTo(-12, -12, -4, -24);
    ctx.closePath();
    ctx.fill();

    // pernas / botas
    const legSwing = Math.sin(this.walkPhase) * 9;
    ctx.strokeStyle = "#1f2433";
    ctx.lineWidth = 9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.lineTo(-4 + legSwing, 20);
    ctx.moveTo(6, 2);
    ctx.lineTo(6 - legSwing, 20);
    ctx.stroke();
    ctx.fillStyle = "#11141f";
    ctx.beginPath();
    ctx.ellipse(-2 + legSwing, 22, 7, 4, 0, 0, Math.PI * 2);
    ctx.ellipse(8 - legSwing, 22, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3) Rugosidade: armadura polida brilha; capa e couro ficam foscos.
    const armor = ctx.createLinearGradient(-14, -36, 16, 6);
    armor.addColorStop(0, "#5a6788");
    armor.addColorStop(0.32, "#39415a");
    armor.addColorStop(0.55, "#232839");
    armor.addColorStop(1, "#10131e");
    ctx.fillStyle = armor;
    ctx.beginPath();
    ctx.moveTo(-13, -34);
    ctx.quadraticCurveTo(14, -38, 15, -18);
    ctx.lineTo(11, 6);
    ctx.lineTo(-9, 6);
    ctx.quadraticCurveTo(-15, -16, -13, -34);
    ctx.closePath();
    ctx.fill();
    // faixa especular dura no peitoral + contorno quente do eclipse
    ctx.strokeStyle = "rgba(240,246,255,0.85)";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-9, -33);
    ctx.quadraticCurveTo(-3, -20, -5, -4);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,196,120,0.6)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-13, -32);
    ctx.quadraticCurveTo(-15, -16, -10, 4);
    ctx.stroke();
    // filete dourado e emblema do eclipse
    ctx.strokeStyle = "rgba(201,162,39,0.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-11, -14);
    ctx.quadraticCurveTo(2, -8, 13, -15);
    ctx.stroke();
    ctx.fillStyle = "#0b0e14";
    ctx.beginPath();
    ctx.arc(2, -24, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f3d97b";
    ctx.stroke();
    // cinto
    ctx.fillStyle = "#3a2a16";
    ctx.fillRect(-10, 2, 22, 6);
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(0, 3, 6, 4);

    // ombreiras
    ctx.fillStyle = "#2e3550";
    ctx.beginPath();
    ctx.ellipse(-13, -32, 10, 8, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(14, -32, 11, 9, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(201,162,39,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(14, -32, 11, 9, 0.4, 0.2, 2.2);
    ctx.stroke();
    // ponto de brilho nas ombreiras polidas
    ctx.fillStyle = "rgba(245,249,255,0.9)";
    ctx.beginPath();
    ctx.ellipse(9, -38, 5.5, 2.8, -0.5, 0, Math.PI * 2);
    ctx.ellipse(-17, -37, 4.5, 2.4, -0.5, 0, Math.PI * 2);
    ctx.fill();

    // braço do escudo (esquerdo)
    ctx.strokeStyle = "#232839";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-13, -28);
    ctx.lineTo(-20, -10);
    ctx.stroke();
    ctx.fillStyle = "#1a1f2e";
    ctx.beginPath();
    ctx.moveTo(-27, -22);
    ctx.lineTo(-13, -24);
    ctx.lineTo(-14, -2);
    ctx.quadraticCurveTo(-20, 6, -26, -2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(201,162,39,0.6)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // braço da espada + golpe
    let swordAngle = 0.7; // repouso, ponta para baixo-frente
    if (this.specialTimer > 0) {
      swordAngle = (0.45 - this.specialTimer) * 14;
    } else if (this.swingTimer > 0) {
      const t = 1 - this.swingTimer / 0.22;
      const dir = this.swingStep === 1 ? -1 : 1;
      swordAngle = dir * (-1.9 + t * 3.4);
    }
    const handX = 16;
    const handY = -22;
    ctx.strokeStyle = "#232839";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(14, -30);
    ctx.lineTo(handX + Math.cos(swordAngle) * 8, handY + Math.sin(swordAngle) * 8);
    ctx.stroke();
    // arco do golpe
    if (this.swingTimer > 0 || this.specialTimer > 0) {
      ctx.save();
      ctx.translate(2, -18);
      const arcA = this.specialTimer > 0 ? swordAngle : swordAngle * 0.9;
      const slashR = this.specialTimer > 0 ? Math.min(190, this.stats.weapon.specialRadius * 0.8) : this.stats.weapon.reach;
      const grad = ctx.createRadialGradient(0, 0, 30, 0, 0, slashR);
      grad.addColorStop(0, "rgba(232,224,204,0)");
      grad.addColorStop(0.75, this.stats.weapon.color + "88");
      grad.addColorStop(1, "rgba(232,224,204,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, slashR, arcA - this.stats.weapon.arc / 2, arcA + this.stats.weapon.arc / 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // espada
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(swordAngle);
    ctx.fillStyle = "#3a2a16";
    ctx.fillRect(-3, -3, 14, 6);
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(10, -9, 4, 18);
    const blade = ctx.createLinearGradient(0, -4, 0, 4);
    blade.addColorStop(0, "#ffffff");
    blade.addColorStop(0.45, "#dbe4f2");
    blade.addColorStop(0.62, "#7e8aa5");
    blade.addColorStop(1, "#454f6e");
    ctx.fillStyle = blade;
    ctx.beginPath();
    ctx.moveTo(14, -3.5);
    ctx.lineTo(66, -2);
    ctx.lineTo(78, 0);
    ctx.lineTo(66, 2);
    ctx.lineTo(14, 3.5);
    ctx.closePath();
    ctx.fill();
    // fio da lâmina quase branco + faísca de luz deslizando pelo aço
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(15, -3.2);
    ctx.lineTo(72, -0.6);
    ctx.stroke();
    const glintX = 22 + ((this.time * 46) % 48);
    const glint = ctx.createRadialGradient(glintX, -1, 0, glintX, -1, 13);
    glint.addColorStop(0, "rgba(255,255,255,0.95)");
    glint.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glint;
    ctx.beginPath();
    ctx.arc(glintX, -1, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // elmo com viseira e pluma
    ctx.fillStyle = "#2e3550";
    ctx.beginPath();
    ctx.arc(1, -46, 13, Math.PI * 0.95, Math.PI * 2.05);
    ctx.lineTo(12, -36);
    ctx.lineTo(-10, -36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#39415a";
    ctx.beginPath();
    ctx.ellipse(-2, -52, 9, 6, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(245,249,255,0.85)";
    ctx.beginPath();
    ctx.ellipse(-6, -55, 5, 2.4, -0.5, 0, Math.PI * 2);
    ctx.fill();
    // fenda da viseira com brilho
    ctx.fillStyle = "#05070d";
    ctx.fillRect(2, -47, 11, 4);
    ctx.fillStyle = "#f3d97b";
    ctx.fillRect(8, -46.2, 4, 2.4);
    // pluma vermelha
    ctx.strokeStyle = "#8c1d2f";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-4, -58);
    ctx.quadraticCurveTo(-20, -66 + capeWave * 0.4, -30, -50 + capeWave * 0.6);
    ctx.stroke();
    ctx.restore();
  }

  private drawMarta(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(NPCS.marta.x, NPCS.marta.y);
    this.shadow(ctx, 0, 18, 24);
    const bob = Math.sin(this.time * 2.2) * 1.6;
    ctx.translate(0, -bob);
    // saia/avental de couro
    ctx.fillStyle = "#3d2c1c";
    ctx.beginPath();
    ctx.moveTo(-13, -16);
    ctx.lineTo(13, -16);
    ctx.lineTo(17, 22);
    ctx.lineTo(-17, 22);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#5a4128";
    ctx.fillRect(-10, -14, 20, 30);
    // torso e braços fortes
    ctx.fillStyle = "#54402a";
    ctx.beginPath();
    ctx.ellipse(0, -26, 15, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#8a6248";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    const hammer = Math.sin(this.time * 3.4) * 0.5;
    ctx.beginPath();
    ctx.moveTo(13, -30);
    ctx.lineTo(24, -16 + hammer * 8);
    ctx.moveTo(-13, -30);
    ctx.lineTo(-20, -12);
    ctx.stroke();
    // martelo
    ctx.save();
    ctx.translate(24, -16 + hammer * 8);
    ctx.rotate(-0.7 + hammer);
    ctx.fillStyle = "#3a2a16";
    ctx.fillRect(-2, -20, 5, 22);
    ctx.fillStyle = "#6b7694";
    ctx.fillRect(-9, -30, 20, 11);
    ctx.restore();
    // cabeça, cabelo grisalho preso, bandana
    ctx.fillStyle = "#c99b78";
    ctx.beginPath();
    ctx.arc(0, -46, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#9aa3b8";
    ctx.beginPath();
    ctx.arc(0, -52, 11, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-11, -52, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6d1420";
    ctx.fillRect(-11, -54, 22, 5);
    this.nameTag(ctx, "Marta", -74);
    ctx.restore();
  }

  private drawPrisoner(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(NPCS.prisioneiro.x, NPCS.prisioneiro.y);
    this.shadow(ctx, 0, 16, 20);
    const shake = Math.sin(this.time * 7) * 1.2;
    ctx.translate(shake, 0);
    // farrapos
    ctx.fillStyle = "#4c463c";
    ctx.beginPath();
    ctx.moveTo(-11, -28);
    ctx.lineTo(11, -28);
    ctx.lineTo(14, 20);
    ctx.lineTo(6, 14);
    ctx.lineTo(0, 22);
    ctx.lineTo(-7, 13);
    ctx.lineTo(-14, 20);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#a37c5c";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-10, -24);
    ctx.lineTo(-22, -34 + Math.sin(this.time * 5) * 3);
    ctx.moveTo(10, -24);
    ctx.lineTo(22, -34 + Math.cos(this.time * 5) * 3);
    ctx.stroke();
    ctx.fillStyle = "#c99b78";
    ctx.beginPath();
    ctx.arc(0, -40, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2c2418";
    ctx.beginPath();
    ctx.arc(0, -46, 10, Math.PI * 0.9, Math.PI * 2.1);
    ctx.fill();
    if (!this.save.choices.prisioneiro) this.nameTag(ctx, "Socorro!", -66);
    ctx.restore();
  }

  private nameTag(ctx: CanvasRenderingContext2D, text: string, y: number) {
    ctx.font = "600 14px Spectral, Georgia, serif";
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.lineWidth = 4;
    ctx.strokeText(text, 0, y);
    ctx.fillStyle = "#f3d97b";
    ctx.fillText(text, 0, y);
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy) {
    ctx.save();
    ctx.translate(e.x, e.y);
    if (e.state === "dead") ctx.globalAlpha = clamp(e.timer / 0.6, 0, 1);
    this.shadow(ctx, 0, e.radius * 0.72, e.radius * 1.05);
    // telegraph do ataque
    if (e.state === "windup") {
      const range = e.kind === "golem" ? 158 : e.kind === "bruto" ? 138 : e.kind === "chefao" ? 165 : e.kind === "cavaleiro" ? 108 : e.kind === "cultista" || e.kind === "espectro" ? 92 : 0;
      if (range > 0) {
        ctx.fillStyle = "rgba(185,28,28,0.16)";
        ctx.strokeStyle = "rgba(248,113,113,0.65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    const bob = Math.abs(Math.sin(e.walkPhase)) * 3;
    ctx.translate(0, -bob);
    const facing = Math.cos(e.angle) >= 0 ? 1 : -1;
    ctx.scale(facing, 1);
    const flash = e.flash > 0;
    const windupLean = e.state === "windup" ? -0.16 : 0;
    ctx.rotate(windupLean);

    if (e.kind === "cultista" || e.kind === "necromante" || e.kind === "espectro") {
      if (e.kind === "espectro") ctx.globalAlpha *= 0.72;
      this.drawCultist(ctx, e, flash);
    } else if (e.kind === "arqueiro" || e.kind === "cacador") this.drawArcher(ctx, e, flash);
    else if (e.kind === "bruto" || e.kind === "golem" || e.kind === "cavaleiro") this.drawBrute(ctx, e, flash);
    else this.drawBoss(ctx, e, flash);

    ctx.restore();

    // nível pequeno acima do mob
    if (e.state !== "dead") {
      ctx.font = "700 11px Spectral, Georgia, serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineWidth = 3;
      const label = `Nv. ${e.level}`;
      ctx.strokeText(label, e.x, e.y - e.radius - 40);
      ctx.fillStyle = "#e8e0cc";
      ctx.fillText(label, e.x, e.y - e.radius - 40);
    }
    // barra de vida (menos chefão, que tem barra grande no HUD)
    if (e.kind !== "chefao" && e.hp < e.maxHp && e.state !== "dead") {
      const w = e.radius * 2;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(e.x - w / 2, e.y - e.radius - 34, w, 6);
      ctx.fillStyle = "#b91c1c";
      ctx.fillRect(e.x - w / 2 + 1, e.y - e.radius - 33, (w - 2) * clamp(e.hp / e.maxHp, 0, 1), 4);
    }
  }

  private drawCultist(ctx: CanvasRenderingContext2D, e: Enemy, flash: boolean) {
    const robe = flash ? "#f5f0e1" : "#2a2138";
    // manto
    ctx.fillStyle = robe;
    ctx.beginPath();
    ctx.moveTo(-12, -30);
    ctx.quadraticCurveTo(14, -34, 14, -12);
    ctx.lineTo(18, 22);
    ctx.lineTo(8, 15);
    ctx.lineTo(2, 24);
    ctx.lineTo(-5, 14);
    ctx.lineTo(-13, 23);
    ctx.quadraticCurveTo(-16, -8, -12, -30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = flash ? "#fff" : "#1d1628";
    ctx.beginPath();
    ctx.moveTo(-12, -30);
    ctx.quadraticCurveTo(-2, -20, -4, 20);
    ctx.lineTo(-13, 23);
    ctx.quadraticCurveTo(-16, -8, -12, -30);
    ctx.closePath();
    ctx.fill();
    // cinto de corda e símbolo do eclipse
    ctx.strokeStyle = "#8a6d3b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-11, -6);
    ctx.lineTo(13, -8);
    ctx.stroke();
    ctx.fillStyle = "#0b0e14";
    ctx.beginPath();
    ctx.arc(2, -20, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#a78bfa";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // capuz e máscara branca
    ctx.fillStyle = flash ? "#fff" : "#342a47";
    ctx.beginPath();
    ctx.moveTo(-13, -34);
    ctx.quadraticCurveTo(0, -58, 14, -40);
    ctx.quadraticCurveTo(16, -28, 8, -26);
    ctx.lineTo(-8, -26);
    ctx.quadraticCurveTo(-15, -28, -13, -34);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = flash ? "#fff" : "#e8e0cc";
    ctx.beginPath();
    ctx.ellipse(4, -38, 8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b0e14";
    ctx.beginPath();
    ctx.ellipse(7, -41, 2.2, 3.4, 0, 0, Math.PI * 2);
    ctx.ellipse(1, -41, 2.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(2, -32, 5, 2);
    // braço com adaga
    const raise = e.state === "windup" ? -1.5 : e.state === "recover" ? 0.9 : 0.35;
    ctx.strokeStyle = robe;
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(11, -26);
    ctx.lineTo(11 + Math.cos(raise) * 16, -26 + Math.sin(raise) * 16);
    ctx.stroke();
    ctx.save();
    ctx.translate(11 + Math.cos(raise) * 16, -26 + Math.sin(raise) * 16);
    ctx.rotate(raise + 0.4);
    ctx.fillStyle = "#dbe4f2";
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.lineTo(24, 0);
    ctx.lineTo(0, 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(1, -2.2);
    ctx.lineTo(23, -0.2);
    ctx.stroke();
    ctx.restore();
  }

  private drawArcher(ctx: CanvasRenderingContext2D, e: Enemy, flash: boolean) {
    const cloth = flash ? "#f5f0e1" : "#22301f";
    // pernas
    const legSwing = Math.sin(e.walkPhase) * 8;
    ctx.strokeStyle = "#1a2418";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.lineTo(-3 + legSwing, 20);
    ctx.moveTo(6, 0);
    ctx.lineTo(6 - legSwing, 20);
    ctx.stroke();
    // túnica e capa curta
    ctx.fillStyle = flash ? "#fff" : "#31402a";
    ctx.beginPath();
    ctx.moveTo(-12, -32);
    ctx.quadraticCurveTo(13, -36, 13, -14);
    ctx.lineTo(10, 8);
    ctx.lineTo(-9, 8);
    ctx.quadraticCurveTo(-14, -14, -12, -32);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = cloth;
    ctx.beginPath();
    ctx.moveTo(-12, -32);
    ctx.quadraticCurveTo(-24, -6, -20, 18);
    ctx.lineTo(-9, 8);
    ctx.quadraticCurveTo(-12, -14, -8, -30);
    ctx.closePath();
    ctx.fill();
    // aljava
    ctx.fillStyle = "#3a2a16";
    ctx.save();
    ctx.rotate(0.5);
    ctx.fillRect(-16, -34, 9, 26);
    ctx.strokeStyle = "#d6c9a8";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-14 + i * 3, -34);
      ctx.lineTo(-15 + i * 3, -44);
      ctx.stroke();
    }
    ctx.restore();
    // capuz e rosto na sombra, olhos violeta
    ctx.fillStyle = flash ? "#fff" : "#28361f";
    ctx.beginPath();
    ctx.moveTo(-12, -36);
    ctx.quadraticCurveTo(0, -58, 13, -42);
    ctx.quadraticCurveTo(14, -30, 6, -28);
    ctx.lineTo(-7, -28);
    ctx.quadraticCurveTo(-13, -30, -12, -36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0d120b";
    ctx.beginPath();
    ctx.ellipse(4, -38, 7.5, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c4b5fd";
    ctx.fillRect(4, -41, 3, 2.4);
    ctx.fillRect(9, -41, 3, 2.4);
    // arco
    const aim = e.state === "windup" ? 0 : 0.5;
    ctx.save();
    ctx.translate(16, -22);
    ctx.rotate(aim);
    ctx.strokeStyle = "#4a3520";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 26, -1.25, 1.25);
    ctx.stroke();
    ctx.strokeStyle = "rgba(232,224,204,0.8)";
    ctx.lineWidth = 1.6;
    const pull = e.state === "windup" ? -12 : 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(-1.25) * 26, Math.sin(-1.25) * 26);
    ctx.lineTo(pull, 0);
    ctx.lineTo(Math.cos(1.25) * 26, Math.sin(1.25) * 26);
    ctx.stroke();
    if (e.state === "windup") {
      ctx.strokeStyle = "#d6c9a8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(pull, 0);
      ctx.lineTo(30, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBrute(ctx: CanvasRenderingContext2D, e: Enemy, flash: boolean) {
    const skin = flash ? "#f5f0e1" : "#5c4a3a";
    const dark = flash ? "#fff" : "#453628";
    // pernas grossas
    const legSwing = Math.sin(e.walkPhase) * 7;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 15;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-12, 6);
    ctx.lineTo(-14 + legSwing, 32);
    ctx.moveTo(14, 6);
    ctx.lineTo(16 - legSwing, 32);
    ctx.stroke();
    // torso enorme
    const torso = ctx.createLinearGradient(-30, -50, 32, 14);
    torso.addColorStop(0, flash ? "#fff" : "#6e5844");
    torso.addColorStop(1, dark);
    ctx.fillStyle = torso;
    ctx.beginPath();
    ctx.moveTo(-28, -44);
    ctx.quadraticCurveTo(30, -54, 32, -22);
    ctx.lineTo(24, 14);
    ctx.lineTo(-20, 14);
    ctx.quadraticCurveTo(-32, -18, -28, -44);
    ctx.closePath();
    ctx.fill();
    // correias e placa de ferro
    ctx.strokeStyle = "#2c2118";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-24, -42);
    ctx.lineTo(24, 8);
    ctx.moveTo(26, -44);
    ctx.lineTo(-18, 10);
    ctx.stroke();
    ctx.fillStyle = "#39415a";
    ctx.beginPath();
    ctx.ellipse(2, -18, 15, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(201,162,39,0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // braço esquerdo
    ctx.strokeStyle = skin;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(-27, -38);
    ctx.lineTo(-40, -6 + Math.sin(e.walkPhase) * 5);
    ctx.stroke();
    // braço direito com clava (levanta no windup)
    const raise = e.state === "windup" ? -2.2 : e.state === "recover" ? 0.8 : 0.2;
    const handX = 28 + Math.cos(raise) * 30;
    const handY = -38 + Math.sin(raise) * 30;
    ctx.beginPath();
    ctx.moveTo(28, -38);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(raise + 1.1);
    ctx.fillStyle = "#3a2a16";
    ctx.fillRect(-4, -6, 58, 11);
    ctx.fillStyle = "#2c3247";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(34 + i * 8, -6);
      ctx.lineTo(38 + i * 8, -17);
      ctx.lineTo(42 + i * 8, -6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // cabeça com chifres e mandíbula
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.ellipse(2, -62, 17, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.ellipse(8, -52, 12, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8e0cc";
    for (const tx of [2, 9, 15]) {
      ctx.beginPath();
      ctx.moveTo(tx, -56);
      ctx.lineTo(tx + 3, -56);
      ctx.lineTo(tx + 1.5, -48);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = "#d8cfb4";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 12, -72);
      ctx.quadraticCurveTo(s * 30, -84, s * 34, -62);
      ctx.stroke();
    }
    ctx.fillStyle = "#f87171";
    ctx.fillRect(6, -66, 5, 3.4);
    ctx.fillRect(14, -66, 5, 3.4);
  }

  private drawBoss(ctx: CanvasRenderingContext2D, e: Enemy, flash: boolean) {
    const dormant = e.state === "dormant";
    // aura do eclipse
    const aura = ctx.createRadialGradient(0, -30, 10, 0, -30, 120);
    aura.addColorStop(0, dormant ? "rgba(124,58,237,0.10)" : "rgba(124,58,237,0.28)");
    aura.addColorStop(1, "rgba(124,58,237,0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -30, 120, 0, Math.PI * 2);
    ctx.fill();
    // manto longo negro-violeta
    const wave = Math.sin(this.time * 3.4) * 6;
    ctx.fillStyle = flash ? "#f5f0e1" : "#171126";
    ctx.beginPath();
    ctx.moveTo(-16, -66);
    ctx.quadraticCurveTo(-52, -30, -56 - wave, 44);
    ctx.lineTo(-38, 30);
    ctx.lineTo(-34 - wave, 52);
    ctx.lineTo(-16, 34);
    ctx.lineTo(-8, 54);
    ctx.lineTo(16, 40);
    ctx.lineTo(30, 52);
    ctx.quadraticCurveTo(36, -6, 22, -58);
    ctx.quadraticCurveTo(2, -74, -16, -66);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = flash ? "#fff" : "#241839";
    ctx.beginPath();
    ctx.moveTo(-16, -66);
    ctx.quadraticCurveTo(-38, -26, -40 - wave, 40);
    ctx.lineTo(-24, 28);
    ctx.quadraticCurveTo(-22, -24, -6, -58);
    ctx.closePath();
    ctx.fill();
    // armadura cerimonial
    const armor = ctx.createLinearGradient(-22, -70, 26, 0);
    armor.addColorStop(0, flash ? "#fff" : "#3c3358");
    armor.addColorStop(1, flash ? "#eee" : "#1d1730");
    ctx.fillStyle = armor;
    ctx.beginPath();
    ctx.moveTo(-20, -64);
    ctx.quadraticCurveTo(24, -70, 24, -38);
    ctx.lineTo(17, 2);
    ctx.lineTo(-14, 2);
    ctx.quadraticCurveTo(-23, -34, -20, -64);
    ctx.closePath();
    ctx.fill();
    // eclipse no peito
    ctx.fillStyle = "#05030d";
    ctx.beginPath();
    ctx.arc(3, -46, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f3d97b";
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // ombreiras com espinhos
    ctx.fillStyle = flash ? "#fff" : "#2c2347";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * 24, -62, 15, 11, s * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 30, -70);
      ctx.lineTo(s * 44, -92);
      ctx.lineTo(s * 20, -74);
      ctx.closePath();
      ctx.fill();
    }
    // braço e espadão
    const raise = e.state === "windup" ? -2.1 : e.state === "recover" ? 0.85 : 0.45;
    const handX = 24 + Math.cos(raise) * 26;
    const handY = -52 + Math.sin(raise) * 26;
    ctx.strokeStyle = flash ? "#fff" : "#241839";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(22, -58);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(raise + 0.5);
    ctx.fillStyle = "#171126";
    ctx.fillRect(-4, -4, 20, 8);
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(15, -14, 5, 28);
    const blade = ctx.createLinearGradient(20, 0, 110, 0);
    blade.addColorStop(0, "#6d5aa8");
    blade.addColorStop(0.5, "#c4b5fd");
    blade.addColorStop(1, "#8b5cf6");
    ctx.fillStyle = blade;
    ctx.beginPath();
    ctx.moveTo(20, -6);
    ctx.lineTo(96, -3);
    ctx.lineTo(114, 0);
    ctx.lineTo(96, 3);
    ctx.lineTo(20, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // cabeça: máscara pálida e coroa de chifres
    ctx.fillStyle = flash ? "#fff" : "#ddd3bd";
    ctx.beginPath();
    ctx.ellipse(2, -84, 14, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b0616";
    ctx.beginPath();
    ctx.ellipse(7, -88, 3, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(-3, -88, 3, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!dormant) {
      ctx.fillStyle = "#c4b5fd";
      ctx.fillRect(6, -89, 2.4, 2.4);
      ctx.fillRect(-4, -89, 2.4, 2.4);
    }
    ctx.fillStyle = "#0b0616";
    ctx.fillRect(-1, -74, 7, 2.4);
    ctx.strokeStyle = flash ? "#fff" : "#171126";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 10, -96);
      ctx.quadraticCurveTo(s * 34, -118, s * 40, -88);
      ctx.stroke();
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(s * 22, -108);
      ctx.quadraticCurveTo(s * 40, -122, s * 52, -108);
      ctx.stroke();
      ctx.lineWidth = 7;
    }
    // halo quebrado do eclipse
    ctx.strokeStyle = "rgba(243,217,123,0.75)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(2, -112, 26, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
}
