// Mapa aberto do Capítulo 1: dez zonas conectadas em um único território.
// Inclui os núcleos originais, quatro biomas de fronteira e três novas cidades.

export const WORLD_W = 9840;
export const WORLD_H = 7155;

export type RegionId = "vila" | "cemiterio" | "floresta" | "catedral" | "estrada" | "charco" | "planalto" | "coroa-boreal" | "ermos-leste" | "costa-cinzas" | "terras-crepusculo";

export interface Region {
  id: RegionId;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ground: string;
  groundAlt: string;
}

export const REGIONS: Region[] = [
  { id: "floresta", name: "Floresta Morta", x: 0, y: 0, w: 2000, h: 1400, ground: "#27402a", groundAlt: "#1c2f20" },
  { id: "catedral", name: "Catedral do Eclipse", x: 2000, y: 0, w: 1600, h: 1400, ground: "#2b3350", groundAlt: "#20263c" },
  { id: "vila", name: "Vila em Ruínas", x: 0, y: 1400, w: 1700, h: 1200, ground: "#3d4034", groundAlt: "#2e3128" },
  { id: "cemiterio", name: "Cemitério dos Sem-Nome", x: 1700, y: 1400, w: 1900, h: 1200, ground: "#273d33", groundAlt: "#1d2f28" },
  { id: "charco", name: "Charco das Lamentações", x: 3600, y: 0, w: 800, h: 3200, ground: "#23473a", groundAlt: "#1a362c" },
  { id: "planalto", name: "Planalto dos Exilados", x: 0, y: 2600, w: 3600, h: 600, ground: "#4d3f2c", groundAlt: "#3a2f21" },
  { id: "coroa-boreal", name: "Coroa Boreal", x: 4400, y: 0, w: 5440, h: 1800, ground: "#46586e", groundAlt: "#37485c" },
  { id: "ermos-leste", name: "Ermos do Leste", x: 4400, y: 1800, w: 5440, h: 1400, ground: "#52402c", groundAlt: "#40311f" },
  { id: "costa-cinzas", name: "Costa das Cinzas", x: 0, y: 3200, w: 4400, h: 3955, ground: "#37434f", groundAlt: "#2b353f" },
  { id: "terras-crepusculo", name: "Terras do Crepúsculo", x: 4400, y: 3200, w: 5440, h: 3955, ground: "#443858", groundAlt: "#352b47" },
];

// Poças grandes em pontos-chave: superfície lisa (rugosidade ~0) que espelha
// o céu do eclipse, as chamas das tochas e quem passa ao lado (reflexo planar).
export const PUDDLES: { x: number; y: number; rx: number; ry: number }[] = [
  { x: 2648, y: 1486, rx: 92, ry: 32 }, // diante do portão da catedral (oeste)
  { x: 3072, y: 1408, rx: 80, ry: 28 }, // diante do portão (leste)
  { x: 1036, y: 1018, rx: 94, ry: 33 }, // floresta morta, perto da tocha da trilha
  { x: 724, y: 1226, rx: 76, ry: 27 }, // floresta, descida para a vila
  { x: 486, y: 2196, rx: 88, ry: 30 }, // praça da vila
  { x: 2486, y: 2164, rx: 92, ry: 32 }, // cemitério, estrada sul
  { x: 2608, y: 1036, rx: 84, ry: 29 }, // pátio da catedral
  { x: 3124, y: 724, rx: 78, ry: 27 }, // nave da catedral
  { x: 1560, y: 1968, rx: 80, ry: 28 }, // estrada sul entre vila e cemitério
  { x: 3890, y: 1740, rx: 105, ry: 38 },
  { x: 4070, y: 980, rx: 82, ry: 30 },
  { x: 2450, y: 2910, rx: 112, ry: 36 },
  { x: 1180, y: 2790, rx: 78, ry: 28 },
  { x: 5480, y: 520, rx: 150, ry: 54 },
  { x: 8400, y: 1750, rx: 185, ry: 62 },
  { x: 7050, y: 2900, rx: 140, ry: 48 },
  { x: 1150, y: 4900, rx: 190, ry: 70 },
  { x: 3450, y: 6550, rx: 170, ry: 60 },
  { x: 6500, y: 5200, rx: 210, ry: 72 },
  { x: 9000, y: 6450, rx: 175, ry: 64 },
];

export function regionAt(x: number, y: number): Region {
  // O mapa é totalmente coberto pelas regiões. Consultas externas podem,
  // porém, trazer coordenadas fora dos limites ou valores não finitos.
  // Projeta essas consultas para a borda mais próxima.
  const safeX = Number.isFinite(x) ? Math.max(0, Math.min(WORLD_W - 1, x)) : 0;
  const safeY = Number.isFinite(y) ? Math.max(0, Math.min(WORLD_H - 1, y)) : 0;
  for (const r of REGIONS) {
    if (safeX >= r.x && safeX < r.x + r.w && safeY >= r.y && safeY < r.y + r.h) return r;
  }
  // Defesa adicional caso uma futura edição crie um buraco no mosaico.
  let nearest = REGIONS[0] as Region;
  let nearestDistance = Infinity;
  for (const r of REGIONS) {
    const dx = safeX < r.x ? r.x - safeX : safeX >= r.x + r.w ? safeX - (r.x + r.w - 1) : 0;
    const dy = safeY < r.y ? r.y - safeY : safeY >= r.y + r.h ? safeY - (r.y + r.h - 1) : 0;
    const distance = dx * dx + dy * dy;
    if (distance < nearestDistance) {
      nearest = r;
      nearestDistance = distance;
    }
  }
  return nearest;
}

// Zonas seguras das cidades: mobs não entram, não perseguem para dentro
// e não conseguem atacar quem está dentro (nem de longe).
export interface SafeZone { name: string; x: number; y: number; r: number }
export const SAFE_ZONES: SafeZone[] = [
  { name: "Vila em Ruínas", x: 700, y: 2050, r: 650 },
  { name: "Porto das Cinzas", x: 2240, y: 4920, r: 640 },
  { name: "Coroa Boreal", x: 7040, y: 760, r: 640 },
  { name: "Cidade do Crepúsculo", x: 7660, y: 5660, r: 640 },
];

// Cidade viva: distritos e rotas de moradores (praça -> mercado ->
// residencial -> portão). Os pontos ficam nas ruas largas, longe das
// casas e da estátua central; o motor faz os NPCs andarem entre eles.
export interface CityLifeDef {
  zone: SafeZone;
  routes: { role: string; points: { x: number; y: number }[] }[];
  guardPosts: { x: number; y: number; angle: number }[];
}
const route = (cx: number, cy: number, pts: [number, number][]) =>
  pts.map(([dx, dy]) => ({ x: cx + dx, y: cy + dy }));
export const CITY_LIFE: CityLifeDef[] = SAFE_ZONES.map((zone) => ({
  zone,
  routes: [
    { role: "Moradora", points: route(zone.x, zone.y, [[190, 70], [130, 215], [-70, 245], [-215, 95], [-195, -125], [-25, -225], [175, -175]]) },
    { role: "Mercador ambulante", points: route(zone.x, zone.y, [[255, 165], [365, 40], [330, -185], [130, -285], [-35, -150], [120, 25]]) },
    { role: "Morador", points: route(zone.x, zone.y, [[-265, 185], [-405, 55], [-395, -215], [-225, -335], [-45, -225], [-175, -35]]) },
    { role: "Peregrina", points: route(zone.x, zone.y, [[85, 335], [45, 515], [-95, 435], [-175, 245], [-15, 175], [150, 235]]) },
    { role: "Artesão", points: route(zone.x, zone.y, [[-150, 300], [65, 365], [285, 285], [360, 105], [205, -45], [-35, 95]]) },
  ],
  guardPosts: [
    { x: zone.x - 105, y: zone.y + zone.r - 95, angle: Math.PI / 2 },
    { x: zone.x + 105, y: zone.y + zone.r - 95, angle: Math.PI / 2 },
    { x: zone.x - zone.r + 85, y: zone.y - 170, angle: Math.PI },
    { x: zone.x + zone.r - 85, y: zone.y + 170, angle: 0 },
    { x: zone.x, y: zone.y - zone.r + 85, angle: -Math.PI / 2 },
  ],
}));

// Dungeon estruturada (salas e corredores conectados, entrada sul):
// vestibulo, cripta oeste, capela leste e santuário norte com loot.
export const DUNGEON = {
  name: "Cripta do Arquiteto",
  x: 5900, y: 4550, w: 980, h: 760,
  entrance: { x: 5900, y: 4930 },
  rooms: [
    { name: "Vestíbulo", x: 5900, y: 4740 },
    { name: "Cripta Oeste", x: 5530, y: 4740 },
    { name: "Capela Leste", x: 6270, y: 4740 },
    { name: "Santuário", x: 5900, y: 4360 },
  ],
};
export function safeZoneAt(x: number, y: number): SafeZone | null {
  for (const zone of SAFE_ZONES) {
    if (Math.hypot(x - zone.x, y - zone.y) <= zone.r) return zone;
  }
  return null;
}
export function isSafeZone(x: number, y: number): boolean {
  return safeZoneAt(x, y) !== null;
}

// Caminhos de paralelepípedo ligando as regiões (polilinhas desenhadas no chão).
export const PATHS: { x: number; y: number }[][] = [
  // Vila -> Cemitério (estrada sul)
  [
    { x: 650, y: 2280 },
    { x: 900, y: 2100 },
    { x: 1400, y: 2060 },
    { x: 2000, y: 2060 },
    { x: 2600, y: 2020 },
    { x: 3050, y: 1900 },
  ],
  // Vila -> Floresta (trilha norte)
  [
    { x: 700, y: 1950 },
    { x: 720, y: 1500 },
    { x: 800, y: 1050 },
    { x: 950, y: 700 },
    { x: 1300, y: 580 },
    { x: 1520, y: 540 },
  ],
  // Floresta -> Catedral (estrada do eclipse)
  [
    { x: 1520, y: 540 },
    { x: 1900, y: 620 },
    { x: 2300, y: 760 },
    { x: 2650, y: 1000 },
    { x: 2850, y: 1280 },
  ],
  // Cemitério -> Portão da catedral
  [
    { x: 2850, y: 2020 },
    { x: 2850, y: 1650 },
    { x: 2850, y: 1280 },
  ],
  // Praça da vila -> Marta
  [
    { x: 650, y: 2100 },
    { x: 760, y: 1960 },
    { x: 840, y: 1880 },
  ],
  // Cemitério -> Charco das Lamentações, trilha de tábuas e pedra.
  [
    { x: 3300, y: 1900 }, { x: 3650, y: 1840 }, { x: 3920, y: 1600 }, { x: 4140, y: 1240 },
  ],
  // Vila -> Planalto dos Exilados, estrada de altitude.
  [
    { x: 650, y: 2280 }, { x: 900, y: 2580 }, { x: 1450, y: 2800 }, { x: 2200, y: 2900 }, { x: 3000, y: 2860 },
  ],
  [{ x: 4100, y: 1500 }, { x: 4800, y: 1250 }, { x: 5600, y: 980 }, { x: 6700, y: 1120 }, { x: 7900, y: 720 }, { x: 9200, y: 900 }],
  [{ x: 4200, y: 2450 }, { x: 5000, y: 2850 }, { x: 6100, y: 2700 }, { x: 7300, y: 3000 }, { x: 8600, y: 2600 }, { x: 9500, y: 2200 }],
  [{ x: 900, y: 3100 }, { x: 1250, y: 3900 }, { x: 2100, y: 4700 }, { x: 3100, y: 5200 }, { x: 3900, y: 6100 }],
  [{ x: 3900, y: 6100 }, { x: 4800, y: 6600 }, { x: 6200, y: 6350 }, { x: 7600, y: 6800 }, { x: 9100, y: 6400 }],
  [{ x: 5600, y: 980 }, { x: 5900, y: 2100 }, { x: 6500, y: 3400 }, { x: 7200, y: 4600 }, { x: 7600, y: 6800 }],
  [{ x: 900, y: 3100 }, { x: 1350, y: 3900 }, { x: 1850, y: 4550 }, { x: 2240, y: 4920 }, { x: 2850, y: 5750 }],
  [{ x: 5600, y: 980 }, { x: 6300, y: 820 }, { x: 7040, y: 760 }, { x: 7900, y: 720 }],
  [{ x: 6500, y: 5200 }, { x: 7050, y: 5480 }, { x: 7660, y: 5660 }, { x: 8500, y: 6100 }],
  // Estrada da Cripta do Arquiteto (dungeon).
  [{ x: 6500, y: 5200 }, { x: 6180, y: 5080 }, { x: 5900, y: 4990 }],
];


// Casas ENTRÁVEIS: estruturas 3D com interior (piso, móveis, lareira).
// A colisão é feita por segmentos de parede com vão de porta; o teto e a
// parede da frente ficam translúcidos quando o Kael entra (renderer3d).
export interface EnterableHouse {
  id: string;
  name: string;
  x: number; y: number; w: number; h: number;
  seed: number;
  doorSide: 1 | -1; // 1 = porta ao sul, -1 = porta ao norte
  theme: "vila" | "porto" | "boreal" | "crepusculo" | "charco" | "fronteira";
}
export const ENTERABLE_HOUSES: EnterableHouse[] = [
  { id: "casa-vigilia", name: "Casa da Vigília", x: 1175, y: 2395, w: 200, h: 150, seed: 36, doorSide: 1, theme: "vila" },
  { id: "casa-porto", name: "Casa do Porto das Cinzas", x: 2630, y: 5250, w: 190, h: 150, seed: 8104, doorSide: 1, theme: "porto" },
  { id: "casa-boreal", name: "Casa da Coroa Boreal", x: 7430, y: 1090, w: 190, h: 150, seed: 8204, doorSide: 1, theme: "boreal" },
  { id: "casa-crepusculo", name: "Casa do Crepúsculo", x: 8050, y: 5990, w: 195, h: 150, seed: 8304, doorSide: 1, theme: "crepusculo" },
  { id: "cabana-charco", name: "Cabana do Charco", x: 3860, y: 2260, w: 190, h: 145, seed: 500, doorSide: 1, theme: "charco" },
  { id: "casa-fronteira-norte", name: "Casa da Fronteira Norte", x: 5200, y: 650, w: 210, h: 165, seed: 1200, doorSide: 1, theme: "fronteira" },
  { id: "casa-costa", name: "Casa da Costa das Cinzas", x: 900, y: 4300, w: 230, h: 180, seed: 1203, doorSide: -1, theme: "porto" },
  { id: "casa-observatorio", name: "Casa do Observatório", x: 7600, y: 3900, w: 250, h: 190, seed: 1206, doorSide: 1, theme: "crepusculo" },
];
export function enterableHouseAt(x: number, y: number, pad = 0): EnterableHouse | null {
  for (const house of ENTERABLE_HOUSES) {
    if (Math.abs(x - house.x) <= house.w / 2 + pad && Math.abs(y - house.y) <= house.h / 2 + pad) return house;
  }
  return null;
}

// ---- Relevo real do cenário ----------------------------------------------
// Altura analítica em metros: colinas suaves, encostas e depressões por
// bioma, achatada onde o jogo precisa ser plano e legível (cidades/safe
// zones, estradas, dungeon, catedral, casas e pontos de interesse).
// Personagem, mobs, NPCs, props e câmera amostram a mesma função, então
// ninguém flutua nem atravessa o chão.
const smooth01 = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
const PATH_SEGMENTS: { ax: number; ay: number; bx: number; by: number }[] = [];
for (const path of PATHS) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as { x: number; y: number };
    const b = path[i] as { x: number; y: number };
    PATH_SEGMENTS.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
  }
}
function segmentDistance(x: number, y: number, s: { ax: number; ay: number; bx: number; by: number }): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / Math.max(1, dx * dx + dy * dy)));
  return Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
}
// Colinas/depressões nomeadas (centro, raio, altura em metros).
const RELIEF_BUMPS: [number, number, number, number][] = [
  [620, 520, 760, 1.7], [1650, 1050, 620, 1.15], // floresta: morro noroeste
  [2250, 2250, 560, 0.85], [3350, 1550, 520, 1.0], // cemitério ondulado
  [3950, 900, 620, -0.75], [4000, 2650, 560, -0.6], // charco afundado
  [1500, 2920, 1050, 2.15], [2950, 2780, 760, 1.55], // planalto elevado
  [5450, 620, 900, 1.65], [8550, 620, 980, 1.95], [7050, 1500, 760, 1.1], // coroa boreal
  [5650, 2550, 900, 1.25], [8850, 2750, 860, 1.5], // ermos
  [1050, 4050, 900, 1.05], [1250, 5850, 980, -0.7], [3450, 4550, 820, 1.2], // costa
  [5550, 3950, 900, 1.35], [8450, 4650, 980, 1.7], [6250, 6450, 920, 1.15], [9150, 6550, 760, 1.4], // crepúsculo
];
const FLAT_POINTS: [number, number, number][] = [
  [650, 2280, 260], [840, 1880, 240], [980, 2210, 240], [1520, 545, 300],
  [2850, 1280, 340], [3050, 1720, 340], [2850, 430, 420],
];
export function terrainHeight(x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const cx = Math.max(0, Math.min(WORLD_W, x));
  const cy = Math.max(0, Math.min(WORLD_H, y));
  // Ondulação ampla multi-escala (sem granulado: só formas grandes).
  let h =
    Math.sin(cx * 0.00112 + Math.sin(cy * 0.00071) * 1.7) * Math.cos(cy * 0.00128 - Math.sin(cx * 0.00063) * 1.4) * 0.62 +
    Math.sin((cx + cy) * 0.00205 + 1.3) * 0.3 +
    Math.sin(cx * 0.0037 - cy * 0.0029) * 0.16;
  for (const [bx, by, radius, amp] of RELIEF_BUMPS) {
    const d = Math.hypot(cx - bx, cy - by) / radius;
    if (d < 1.6) h += amp * Math.exp(-d * d * 1.65);
  }
  // Bordas do mundo sobem como encosta (fecha o horizonte sem muro).
  const edge = Math.min(cx, cy, WORLD_W - cx, WORLD_H - cy);
  h += (1 - smooth01(edge / 520)) * 1.55;
  // Achata onde precisa ser jogável/plano.
  let flat = 1;
  for (const zone of SAFE_ZONES) {
    const d = Math.hypot(cx - zone.x, cy - zone.y);
    flat = Math.min(flat, smooth01((d - (zone.r + 30)) / 340));
  }
  // Estradas: piso plano com transição suave para a encosta.
  let pathDist = Infinity;
  for (const seg of PATH_SEGMENTS) {
    if (cx < Math.min(seg.ax, seg.bx) - 340 || cx > Math.max(seg.ax, seg.bx) + 340) continue;
    if (cy < Math.min(seg.ay, seg.by) - 340 || cy > Math.max(seg.ay, seg.by) + 340) continue;
    const d = segmentDistance(cx, cy, seg);
    if (d < pathDist) pathDist = d;
    if (pathDist < 70) break;
  }
  flat = Math.min(flat, smooth01((pathDist - 78) / 230));
  // Dungeon e catedral: piso de pedra plano.
  const dungeonDx = Math.max(0, Math.abs(cx - DUNGEON.x) - DUNGEON.w / 2);
  const dungeonDy = Math.max(0, Math.abs(cy - DUNGEON.y) - DUNGEON.h / 2);
  flat = Math.min(flat, smooth01(Math.hypot(dungeonDx, dungeonDy) / 260));
  const cathedralDx = Math.max(0, Math.abs(cx - 2750) - 800);
  const cathedralDy = Math.max(0, Math.abs(cy - 700) - 700);
  flat = Math.min(flat, 0.12 + 0.88 * smooth01(Math.hypot(cathedralDx, cathedralDy) / 320));
  for (const [fx, fy, radius] of FLAT_POINTS) {
    flat = Math.min(flat, smooth01((Math.hypot(cx - fx, cy - fy) - radius * 0.55) / (radius * 0.75)));
  }
  for (const house of ENTERABLE_HOUSES) {
    const dx = Math.max(0, Math.abs(cx - house.x) - house.w / 2);
    const dy = Math.max(0, Math.abs(cy - house.y) - house.h / 2);
    flat = Math.min(flat, smooth01(Math.hypot(dx, dy) / 210));
  }
  return h * flat;
}

export interface Obstacle {
  kind: "house" | "tomb" | "tree" | "pillar" | "wall" | "rock" | "mausoleum" | "forge" | "cage" | "altar" | "statue" | "structure" | "furniture";
  x: number;
  y: number;
  r: number; // raio de colisão
  w?: number; // para retângulos (house/wall/mausoleum)
  h?: number;
  seed: number;
  label?: string;
}

// RNG determinístico para o mapa ser sempre o mesmo.
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildObstacles(): Obstacle[] {
  const rnd = mulberry32(20261227);
  const obs: Obstacle[] = [];
  const add = (o: Obstacle) => obs.push(o);
  // Casa comum = sólido fechado. Casa entrável = paredes com vão de porta
  // + móveis com colisão, interior livre para andar (ver ENTERABLE_HOUSES).
  const addHouse = (x: number, y: number, w: number, h: number, seed: number) => {
    const enterable = ENTERABLE_HOUSES.find((house) => house.x === x && house.y === y);
    if (!enterable) {
      add({ kind: "house", x, y, r: Math.max(w, h) / 2, w, h, seed });
      return;
    }
    const t = 18; // espessura da parede (unidades do mapa)
    const doorGap = 78;
    const frontY = y + enterable.doorSide * (h / 2 - t / 2);
    const backY = y - enterable.doorSide * (h / 2 - t / 2);
    const segW = (w - doorGap) / 2;
    const wall = (wx: number, wy: number, ww: number, hh: number, s: number) =>
      add({ kind: "structure", x: wx, y: wy, r: Math.max(ww, hh) / 2, w: ww, h: hh, seed: s, label: "casa-entravel" });
    wall(x, backY, w, t, seed + 1);
    wall(x - (w / 2 - t / 2), y, t, h - t * 2, seed + 2);
    wall(x + (w / 2 - t / 2), y, t, h - t * 2, seed + 3);
    wall(x - (doorGap / 2 + segW / 2), frontY, segW, t, seed + 4);
    wall(x + (doorGap / 2 + segW / 2), frontY, segW, t, seed + 5);
    // Móveis (coordenadas locais: +y em direção à porta). O corredor da
    // porta até o centro fica livre; mesa/cama/lareira colidem de verdade.
    const furn = (lx: number, ly: number, fw: number, fh: number, s: number) =>
      add({
        kind: "furniture",
        x: x + (enterable.doorSide === 1 ? lx : -lx),
        y: y + enterable.doorSide * ly,
        r: Math.max(fw, fh) / 2, w: fw, h: fh, seed: s, label: "casa-entravel",
      });
    furn(-w * 0.27, h * 0.1, 64, 42, seed + 11); // mesa
    furn(w * 0.28, -h * 0.22, 56, 88, seed + 12); // cama
    furn(-w * 0.18, -h / 2 + 30, 72, 34, seed + 13); // lareira
    furn(-w / 2 + 28, -h * 0.16, 30, 78, seed + 14); // estante
    furn(w * 0.35, h * 0.3, 42, 42, seed + 15); // barris
    furn(-w * 0.37, h * 0.32, 38, 38, seed + 16); // caixa
  };

  // ---- Vila em Ruínas: casas quebradas ao redor da praça
  // Distritos espaçados: residencial a oeste/sul, mercado a leste,
  // praça livre no centro e ruas largas entre cada casa (com quintal).
  const houses: [number, number, number, number][] = [
    [205, 1785, 180, 140],
    [185, 2195, 185, 145],
    [355, 2460, 190, 145],
    [1025, 1645, 190, 145],
    [1270, 1975, 195, 150],
    [1175, 2395, 200, 150],
    [775, 2490, 185, 140],
  ];
  houses.forEach(([x, y, w, h], i) => addHouse(x, y, w, h, i * 7 + 1));
  // Forja da Marta + estátua da praça
  add({ kind: "forge", x: 900, y: 1830, r: 46, seed: 3 });
  add({ kind: "statue", x: 650, y: 2050, r: 34, seed: 5 });
  // Pedras e escombros da vila
  for (let i = 0; i < 16; i++) {
    add({ kind: "rock", x: 180 + rnd() * 1400, y: 1500 + rnd() * 1000, r: 16 + rnd() * 22, seed: i });
  }

  // ---- Cemitério: lápides, mausoléu e árvores secas
  add({ kind: "mausoleum", x: 3050, y: 1620, r: 130, w: 260, h: 170, seed: 9 });
  for (let i = 0; i < 70; i++) {
    const x = 1850 + rnd() * 1600;
    const y = 1520 + rnd() * 980;
    if (Math.abs(x - 2850) < 90) continue; // não bloquear a estrada
    if (Math.hypot(x - 3050, y - 1720) < 200) continue; // clareira do mausoléu
    add({ kind: "tomb", x, y, r: 15, seed: i * 3 });
  }
  for (let i = 0; i < 10; i++) {
    add({ kind: "tree", x: 1900 + rnd() * 1500, y: 1550 + rnd() * 900, r: 20, seed: 40 + i });
  }

  // ---- Floresta Morta: muitas árvores mortas
  for (let i = 0; i < 130; i++) {
    const x = 120 + rnd() * 1800;
    const y = 120 + rnd() * 1200;
    // manter a trilha principal transitável
    if (Math.abs(x - 800) < 70 && y > 600) continue;
    if (Math.hypot(x - 1520, y - 540) < 170) continue; // clareira do prisioneiro
    if (Math.hypot(x - 950, y - 700) < 130) continue;
    add({ kind: "tree", x, y, r: 19 + rnd() * 8, seed: 100 + i });
  }
  for (let i = 0; i < 14; i++) {
    add({ kind: "rock", x: 150 + rnd() * 1750, y: 150 + rnd() * 1150, r: 18 + rnd() * 26, seed: 200 + i });
  }
  add({ kind: "cage", x: 1520, y: 500, r: 40, seed: 7 });

  // ---- Novas fronteiras: charco e planalto (exploração sem corredores vazios).
  const hamlet = [[3860, 2260, 190, 145], [4160, 2520, 210, 155], [3820, 820, 170, 140]] as const;
  hamlet.forEach(([x, y, w, h], i) => addHouse(x, y, w, h, 500 + i));
  for (let i = 0; i < 95; i++) {
    const x = 3650 + rnd() * 680;
    const y = 100 + rnd() * 3000;
    if (Math.abs(x - (3650 + (y - 1800) * 0.42)) < 105) continue;
    add({ kind: i % 5 === 0 ? "rock" : "tree", x, y, r: 18 + rnd() * 22, seed: 600 + i });
  }
  for (let i = 0; i < 55; i++) {
    const x = 80 + rnd() * 3400;
    const y = 2660 + rnd() * 480;
    if (Math.abs(y - (2580 + (x - 900) * 0.12)) < 95) continue;
    add({ kind: i % 4 === 0 ? "rock" : "tree", x, y, r: 18 + rnd() * 24, seed: 800 + i });
  }
  for (let i = 0; i < 16; i++) {
    add({ kind: "tomb", x: 3720 + rnd() * 580, y: 260 + rnd() * 2780, r: 15, seed: 900 + i });
  }

  // ---- Catedral: muros do pátio com portão sul, pilares e altar
  // Muro sul (y=1280) com abertura do portão em x 2760..2940
  add({ kind: "wall", x: 2380, y: 1280, r: 380, w: 760, h: 44, seed: 1 });
  add({ kind: "wall", x: 3220, y: 1280, r: 280, w: 560, h: 44, seed: 2 });
  // Muros laterais e fundo
  add({ kind: "wall", x: 2000, y: 700, r: 580, w: 44, h: 1160, seed: 3 });
  add({ kind: "wall", x: 3500, y: 700, r: 580, w: 44, h: 1160, seed: 4 });
  add({ kind: "wall", x: 2750, y: 130, r: 750, w: 1500, h: 44, seed: 5 });
  // Pilares da nave
  for (const px of [2350, 3350]) {
    for (const py of [380, 640, 900, 1120]) {
      add({ kind: "pillar", x: px, y: py, r: 34, seed: px + py });
    }
  }
  add({ kind: "altar", x: 2850, y: 300, r: 62, seed: 11 });
  add({ kind: "statue", x: 2520, y: 320, r: 32, seed: 12 });
  add({ kind: "statue", x: 3180, y: 320, r: 32, seed: 13 });
  for (let i = 0; i < 10; i++) {
    add({ kind: "rock", x: 2150 + rnd() * 1250, y: 250 + rnd() * 950, r: 15 + rnd() * 20, seed: 300 + i });
  }


  // Fronteiras adicionais: vegetação, pedras e ruínas geradas de forma determinística.
  const frontier = mulberry32(20261228);
  const frontierHouses = [
    [5200, 650, 210, 165], [7200, 1450, 230, 170], [8900, 2550, 220, 170],
    [900, 4300, 230, 180], [2850, 5750, 240, 180], [5400, 5200, 210, 165],
    [7600, 3900, 250, 190], [9100, 6100, 230, 170], [6500, 6700, 220, 160],
  ] as const;
  const frontierRoutes = PATHS.slice(7);
  // Três novos núcleos urbanos: praça central, casas em anel e caminhos de acesso.
  // Os centros ficam livres para circulação; as patrulhas ocupam as aproximações.
  const settlements = [
    { x: 2240, y: 4920, seed: 8100, houses: [[-470,-300,185,145],[-120,-430,200,155],[300,-380,185,145],[520,-80,195,150],[390,330,190,150],[-40,460,200,155],[-470,250,185,145]] },
    { x: 7040, y: 760, seed: 8200, houses: [[-470,-300,190,150],[-120,-430,205,160],[300,-380,185,145],[520,-80,200,155],[390,330,190,150],[-40,460,205,160],[-470,250,190,150]] },
    { x: 7660, y: 5660, seed: 8300, houses: [[-470,-300,195,150],[-120,-430,210,160],[300,-380,190,150],[520,-80,200,155],[390,330,195,150],[-40,460,205,160],[-470,250,190,150]] },
  ] as const;
  settlements.forEach((town) => {
    town.houses.forEach(([dx, dy, w, h], i) => {
      addHouse(town.x + dx, town.y + dy, w, h, town.seed + i);
    });
    add({ kind: "statue", x: town.x, y: town.y, r: 38, seed: town.seed + 20 });
    add({ kind: "pillar", x: town.x - 95, y: town.y - 35, r: 18, seed: town.seed + 21 });
    add({ kind: "pillar", x: town.x + 95, y: town.y - 35, r: 18, seed: town.seed + 22 });
  });

  const routeDistance = (x: number, y: number, path: { x: number; y: number }[]) => {
    let best = Infinity;
    for (let j = 1; j < path.length; j++) {
      const a = path[j - 1]!, b = path[j]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)));
    }
    return best;
  };
  frontierHouses.forEach(([x, y, w, h], i) => addHouse(x, y, w, h, 1200 + i));
  // Marcos arquitetônicos para quebrar a repetição de floresta e ruínas.
  const shrines = [
    { x: 8400, y: 1320, seed: 7100 },
    { x: 8450, y: 2780, seed: 7200 },
    { x: 2500, y: 5600, seed: 7300 },
    { x: 7000, y: 5200, seed: 7400 },
  ];
  shrines.forEach(({ x, y, seed }) => {
    add({ kind: "altar", x, y, r: 42, seed });
    add({ kind: "pillar", x: x - 105, y: y - 70, r: 25, seed: seed + 1 });
    add({ kind: "pillar", x: x + 105, y: y - 70, r: 25, seed: seed + 2 });
    add({ kind: "pillar", x: x - 105, y: y + 70, r: 25, seed: seed + 3 });
    add({ kind: "pillar", x: x + 105, y: y + 70, r: 25, seed: seed + 4 });
    add({ kind: "statue", x: x + 165, y, r: 30, seed: seed + 5 });
  });
    const reserved: [number, number, number][] = [
      [2240, 4920, 680], [7040, 760, 680], [7660, 5660, 680], [5900, 4550, 620],
      [5400, 720, 230], [8400, 1320, 270], [8450, 2780, 270],
      [2500, 5600, 270], [7000, 5200, 270],
      ...frontierHouses.map(([hx, hy]) => [hx, hy, 190] as [number, number, number]),
    ];
  for (let i = 0; i < 1120; i++) {
    const x = 4480 + frontier() * (WORLD_W - 4560);
    const y = 80 + frontier() * (WORLD_H - 160);
    if (frontierRoutes.some((path) => routeDistance(x, y, path) < 150)) continue;
    if (reserved.some(([rx, ry, radius]) => Math.hypot(x - rx, y - ry) < radius)) continue;
    const roll = frontier();
    if (roll < 0.72) add({ kind: "tree", x, y, r: 20 + frontier() * 14, seed: 1300 + i });
    else if (roll < 0.93) add({ kind: "rock", x, y, r: 18 + frontier() * 30, seed: 2500 + i });
    else add({ kind: "tomb", x, y, r: 15, seed: 3800 + i });
  }
  for (let i = 0; i < 460; i++) {
    const x = 80 + frontier() * 4200;
    const y = 3300 + frontier() * 3750;
    if (frontierRoutes.some((path) => routeDistance(x, y, path) < 150)) continue;
    if (Math.hypot(x - 2240, y - 4920) < 700) continue;
    const roll = frontier();
    if (roll < 0.68) add({ kind: "tree", x, y, r: 20 + frontier() * 15, seed: 5000 + i });
    else if (roll < 0.92) add({ kind: "rock", x, y, r: 18 + frontier() * 28, seed: 5500 + i });
    else add({ kind: "tomb", x, y, r: 15, seed: 6000 + i });
  }
  for (let i = 0; i < 28; i++) {
    const x = 4700 + frontier() * 5000;
    const y = 120 + frontier() * 6900;
    add({ kind: "statue", x, y, r: 34, seed: 4200 + i });
  }

  // ---- Arquitetura gótica (structures.ts): colisão dos marcos novos.
  // Só o sólido principal colide; vãos de arco/ponte continuam transitáveis
  // e nenhuma estrada, NPC, baú ou objetivo fica bloqueado.
  const S_ = (x: number, y: number, r: number, seed: number) =>
    add({ kind: "structure", x, y, r, seed });
  const SR = (x: number, y: number, w: number, h: number, seed: number) =>
    add({ kind: "structure", x, y, r: Math.max(w, h) / 2, w, h, seed });
  SR(540, 1560, 300, 260, 9101); // igreja arruinada da vila (trilha passa a leste)
  S_(346, 1664, 62, 9102); // torre sineira da igreja
  S_(1700, 1935, 44, 9103); S_(1700, 2185, 44, 9104); // portal da estrada sul
  S_(2748, 1900, 42, 9105); S_(2952, 1900, 42, 9106); // portaria do cemitério
  SR(2310, 1515, 760, 110, 9107); // fileira de criptas norte
  SR(3465, 1680, 110, 270, 9108); SR(3465, 2160, 110, 270, 9129); // criptas leste (vão na trilha)
  S_(2480, 1700, 40, 9109); S_(3230, 2280, 40, 9110); S_(2150, 2320, 36, 9111); // anjos
  S_(2320, 150, 84, 9112); S_(3380, 150, 84, 9113); // flechas gêmeas da catedral
  S_(2705, 1445, 46, 9114); S_(2995, 1445, 46, 9115); // guardiões do portão
  S_(2728, 1560, 44, 9116); S_(2972, 1560, 44, 9117); // portal do pátio
  for (const py of [380, 640, 900, 1120]) {
    S_(1850, py, 46, 9120 + py); S_(3650, py, 46, 9130 + py); // contrafortes voadores
  }
  S_(1400, 330, 42, 9141); S_(1640, 330, 42, 9142); // arco do prisioneiro
  SR(545, 905, 250, 250, 9143); // capela da floresta
  SR(3935, 640, 270, 270, 9144); // capela afundada do charco
  S_(2430, 2745, 78, 9145); // torre de vigia do planalto
  SR(2050, 2720, 520, 60, 9146); SR(2820, 2735, 440, 60, 9147); // muralha do forte
  for (const town of [{ x: 2240, y: 4920 }, { x: 7040, y: 760 }, { x: 7660, y: 5660 }]) {
    S_(town.x - 610, town.y - 430, 82, 9150 + town.x); // torre de menagem
    S_(town.x + 640, town.y - 360, 60, 9160 + town.x);
    S_(town.x - 128, town.y + 590, 46, 9170 + town.x); // portal da cidade
    S_(town.x + 128, town.y + 590, 46, 9180 + town.x);
    SR(town.x - 430, town.y + 590, 430, 55, 9190 + town.x); // muros do portal
    SR(town.x + 430, town.y + 590, 430, 55, 9200 + town.x);
  }
  S_(8450, 880, 76, 9211); // torre nevada boreal
  SR(6250, 2330, 1040, 60, 9212); // aqueduto (vão quebrado continua aberto)
  SR(7080, 2330, 360, 60, 9213);
  S_(8776, 2330, 70, 9214); S_(9024, 2330, 70, 9215); // pilonos do templo
  S_(1480, 4580, 80, 9216); // farol quebrado
  S_(8200, 4120, 86, 9217); // observatório do crepúsculo
  S_(5050, 2150, 70, 9218); S_(5050, 6050, 70, 9219); // torres de fronteira
  S_(5654, 539, 46, 9220); S_(5906, 631, 46, 9221); // portal de gelo (só os pilares)
  S_(736, 1424, 52, 9222); // torre leste da igreja da vila
  S_(431, 1049, 54, 9223); // torre da capela da floresta
  S_(2430, 3030, 44, 9224); // pilar sul do portal do planalto
  S_(2694, 144, 30, 9225); S_(3006, 144, 30, 9226); // colunas do baldaquino do altar
  S_(2694, 456, 30, 9227); S_(3006, 456, 30, 9228);

  // ---- Cripta do Arquiteto: dungeon de salas/corredores conectados.
  // Paredes com vãos de porta largos (150-300): entrada sul -> vestíbulo
  // -> cripta/capela -> corredor central -> santuário norte.
  const DW = (x: number, y: number, w: number, h: number, seed: number) =>
    add({ kind: "structure", x, y, r: Math.max(w, h) / 2, w, h, seed, label: "Cripta do Arquiteto" });
  DW(5900, 4170, 980, 44, 9301); // norte
  DW(5410, 4550, 44, 760, 9302); // oeste
  DW(6390, 4550, 44, 760, 9303); // leste
  DW(5610, 4930, 400, 44, 9304); DW(6190, 4930, 400, 44, 9305); // sul c/ porta
  DW(5580, 4550, 340, 42, 9306); DW(6220, 4550, 340, 42, 9307); // corredor central
  DW(5750, 4235, 42, 130, 9308); DW(5750, 4500, 42, 100, 9309); // cripta norte
  DW(6050, 4235, 42, 130, 9310); DW(6050, 4500, 42, 100, 9311); // capela norte
  DW(5650, 4615, 42, 130, 9312); DW(5650, 4875, 42, 110, 9313); // cripta sul
  DW(6150, 4615, 42, 130, 9314); DW(6150, 4875, 42, 110, 9315); // capela sul
  S_(5720, 4930, 48, 9316); S_(6080, 4930, 48, 9317); // torres da entrada

  // ---- Arquiteto de árvores: nada em rua/praça/casa/caminho/dungeon.
  // Agrupadas com clareiras (máscara senoidal) e espaçamento mínimo,
  // como scatter com máscara de ruído dos geradores procedurais.
  const solids = obs.filter((o) => o.kind !== "tree");
  const keptTrees: Obstacle[] = [];
  const treeGrid = new Map<string, Obstacle[]>();
  const segDist = (x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
    return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
  };
  for (const tree of obs.filter((o) => o.kind === "tree")) {
    if (SAFE_ZONES.some((z) => Math.hypot(tree.x - z.x, tree.y - z.y) < z.r + 55)) continue;
    if (Math.abs(tree.x - DUNGEON.x) < DUNGEON.w / 2 + 90 && Math.abs(tree.y - DUNGEON.y) < DUNGEON.h / 2 + 90) continue;
    let bad = false;
    for (const path of PATHS) {
      for (let i = 1; i < path.length && !bad; i++) if (segDist(tree.x, tree.y, path[i - 1]!, path[i]!) < 118) bad = true;
      if (bad) break;
    }
    if (bad) continue;
    for (const o of solids) {
      const hw = (o.w ?? o.r * 2) / 2 + 62, hh = (o.h ?? o.r * 2) / 2 + 62;
      if (Math.abs(tree.x - o.x) < hw && Math.abs(tree.y - o.y) < hh) { bad = true; break; }
    }
    if (bad) continue;
    // Clareiras: a máscara derruba árvores isoladas em faixas abertas e
    // preserva bosques agrupados (floresta/cemitério mantêm densidade).
    const region = regionAt(tree.x, tree.y).id;
    const mask = Math.sin(tree.x * 0.0016 + Math.sin(tree.y * 0.0011) * 2.2) * Math.cos(tree.y * 0.0013 - Math.sin(tree.x * 0.0009) * 1.8);
    if (region !== "floresta" && mask < -0.62) continue;
    const cell = 86;
    const cx = Math.floor(tree.x / cell), cy = Math.floor(tree.y / cell);
    let crowded = false;
    for (let gx = cx - 1; gx <= cx + 1 && !crowded; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
      for (const other of treeGrid.get(gx + "," + gy) ?? []) {
        if (Math.hypot(tree.x - other.x, tree.y - other.y) < (region === "floresta" ? 64 : 82)) crowded = true;
      }
    }
    if (crowded) continue;
    keptTrees.push(tree);
    const key = cx + "," + cy;
    const bucket = treeGrid.get(key) ?? [];
    bucket.push(tree);
    treeGrid.set(key, bucket);
  }
  return [...solids, ...keptTrees];
}

export const OBSTACLES: Obstacle[] = buildObstacles();

// Grade espacial de colisão: consultas locais evitam varrer todo o mapa em cada frame.
const OBSTACLE_CELL = 420;
const obstacleGrid = new Map<string, Obstacle[]>();
// Insere a AABB completa: estruturas grandes atravessam várias células.
for (const obstacle of OBSTACLES) {
  const halfW = obstacle.w ? obstacle.w / 2 : obstacle.r;
  const halfH = obstacle.h ? obstacle.h / 2 : obstacle.r;
  const minX = Math.floor((obstacle.x - halfW) / OBSTACLE_CELL);
  const maxX = Math.floor((obstacle.x + halfW) / OBSTACLE_CELL);
  const minY = Math.floor((obstacle.y - halfH) / OBSTACLE_CELL);
  const maxY = Math.floor((obstacle.y + halfH) / OBSTACLE_CELL);
  for (let cx = minX; cx <= maxX; cx++) for (let cy = minY; cy <= maxY; cy++) {
    const key = cx + "," + cy;
    const cell = obstacleGrid.get(key) ?? [];
    cell.push(obstacle);
    obstacleGrid.set(key, cell);
  }
}
export function obstaclesNear(x: number, y: number, range = 420): Obstacle[] {
  const minX = Math.floor((x - range) / OBSTACLE_CELL);
  const maxX = Math.floor((x + range) / OBSTACLE_CELL);
  const minY = Math.floor((y - range) / OBSTACLE_CELL);
  const maxY = Math.floor((y + range) / OBSTACLE_CELL);
  const found = new Set<Obstacle>();
  for (let cx = minX; cx <= maxX; cx++) for (let cy = minY; cy <= maxY; cy++) {
    const cell = obstacleGrid.get(cx + "," + cy);
    if (cell) for (const obstacle of cell) found.add(obstacle);
  }
  return [...found];
}

// Portão da catedral (colisão some quando aberto).
export const GATE = { x: 2850, y: 1280, w: 180, h: 44 };

// Tochas acesas pelo mundo (luz + partículas).
export const TORCHES: { x: number; y: number }[] = [
  { x: 590, y: 1980 },
  { x: 720, y: 1980 },
  { x: 880, y: 1920 },
  { x: 545, y: 2195 }, // fora do eixo do spawn: não tampa o Kael ao nascer
  { x: 1400, y: 1990 },
  { x: 2050, y: 1990 },
  { x: 2780, y: 1960 },
  { x: 2960, y: 1830 },
  { x: 3140, y: 1830 },
  { x: 760, y: 1440 },
  { x: 880, y: 980 },
  { x: 1460, y: 600 },
  { x: 1580, y: 600 },
  { x: 2200, y: 700 },
  { x: 2760, y: 1200 },
  { x: 2940, y: 1200 },
  { x: 2420, y: 470 },
  { x: 3280, y: 470 },
  { x: 2760, y: 340 },
  { x: 2940, y: 340 },
  { x: 3710, y: 1940 }, { x: 4010, y: 1600 }, { x: 4200, y: 1120 },
  { x: 3820, y: 560 }, { x: 4100, y: 2680 }, { x: 2840, y: 2820 },
  { x: 2120, y: 2940 }, { x: 1320, y: 2750 },
  { x: 5200, y: 650 }, { x: 6900, y: 1100 }, { x: 8500, y: 2300 },
  { x: 900, y: 4300 }, { x: 2600, y: 5700 }, { x: 5200, y: 5200 },
  { x: 7600, y: 3900 }, { x: 9100, y: 6100 }, { x: 6500, y: 6700 },
  { x: 1990, y: 4790 }, { x: 2240, y: 4920 }, { x: 2480, y: 5050 },
  { x: 6790, y: 650 }, { x: 7040, y: 760 }, { x: 7300, y: 880 },
  { x: 7410, y: 5500 }, { x: 7660, y: 5660 }, { x: 7910, y: 5810 },
  // Cripta do Arquiteto: luz de dungeon por tochas em cada sala/corredor.
  { x: 5900, y: 4860 }, { x: 5530, y: 4740 }, { x: 6270, y: 4740 },
  { x: 5900, y: 4550 }, { x: 5580, y: 4360 }, { x: 6220, y: 4360 }, { x: 5900, y: 4260 },
];

export interface ChestDef {
  id: string;
  x: number;
  y: number;
  gold: number;
  potions: number;
  label: string;
}

export const CHESTS: ChestDef[] = [
  { id: "bau-vila", x: 300, y: 1560, gold: 70, potions: 1, label: "Baú da casa caída" },
  { id: "bau-cemiterio", x: 3380, y: 2400, gold: 110, potions: 1, label: "Baú do canto esquecido" },
  { id: "bau-floresta", x: 300, y: 300, gold: 130, potions: 2, label: "Baú sob a árvore-mãe" },
  { id: "bau-trilha", x: 1780, y: 1180, gold: 80, potions: 0, label: "Baú do peregrino" },
  { id: "bau-estrada", x: 1750, y: 1560, gold: 60, potions: 1, label: "Baú da estrada sul" },
  { id: "bau-catedral", x: 2240, y: 260, gold: 180, potions: 2, label: "Baú do sacristão" },
  { id: "bau-charco", x: 4140, y: 2860, gold: 145, potions: 2, label: "Baú do barqueiro perdido" },
  { id: "bau-planalto", x: 3100, y: 2860, gold: 160, potions: 1, label: "Baú do sentinela exilado" },
  { id: "bau-coroa", x: 5200, y: 420, gold: 210, potions: 2, label: "Baú da Coroa Boreal" },
  { id: "bau-ermida", x: 7350, y: 2250, gold: 235, potions: 2, label: "Baú da Ermida Perdida" },
  { id: "bau-penhasco", x: 9250, y: 2850, gold: 260, potions: 2, label: "Baú do Penhasco" },
  { id: "bau-costa", x: 850, y: 5200, gold: 220, potions: 2, label: "Baú da Costa das Cinzas" },
  { id: "bau-ruinas", x: 3050, y: 6250, gold: 270, potions: 3, label: "Baú das Ruínas Afundadas" },
  { id: "bau-crepusculo", x: 5550, y: 4850, gold: 290, potions: 2, label: "Baú do Crepúsculo" },
  { id: "bau-observatorio", x: 8200, y: 4300, gold: 320, potions: 3, label: "Baú do Observatório" },
  { id: "bau-fenda", x: 9250, y: 6650, gold: 350, potions: 3, label: "Baú da Fenda" },
  { id: "bau-peregrino", x: 4650, y: 3300, gold: 240, potions: 2, label: "Baú do Peregrino" },
  { id: "bau-cripta-arquiteto", x: 5900, y: 4285, gold: 390, potions: 3, label: "Baú do Santuário da Cripta" },
];

export type EnemyKind = "cultista" | "arqueiro" | "bruto" | "chefao" | "necromante" | "cavaleiro" | "espectro" | "golem" | "cacador";

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  y: number;
  // Multiplicador de força por região (catedral > floresta > cemitério > vila).
  power: number;
}

export const ENEMY_SPAWNS: EnemySpawn[] = [
  // Vila (início gentil)
  { kind: "cultista", x: 1420, y: 1780, power: 0.85 },
  { kind: "espectro", x: 120, y: 1510, power: 0.8 },
  { kind: "cultista", x: 1420, y: 2320, power: 0.9 },
  { kind: "arqueiro", x: 1350, y: 2000, power: 0.9 },
  // Emboscada na saída leste da vila: a primeira luta acontece a poucos
  // passos do portão, não depois de uma caminhada vazia.
  { kind: "cultista", x: 1500, y: 2060, power: 0.8 },
  { kind: "cultista", x: 1590, y: 2190, power: 0.85 },
  { kind: "espectro", x: 1540, y: 1930, power: 0.8 },
  // Estrada sul
  { kind: "cultista", x: 1650, y: 1980, power: 1 },
  { kind: "cultista", x: 1750, y: 2140, power: 1 },
  { kind: "arqueiro", x: 1900, y: 1950, power: 1 },
  // Cemitério
  { kind: "cultista", x: 2250, y: 1850, power: 1.05 },
  { kind: "cultista", x: 2450, y: 2200, power: 1.05 },
  { kind: "arqueiro", x: 2600, y: 1750, power: 1.05 },
  { kind: "cultista", x: 3200, y: 2100, power: 1.1 },
  { kind: "arqueiro", x: 3300, y: 1850, power: 1.1 },
  { kind: "bruto", x: 3050, y: 1850, power: 1.1 }, // guarda a Chave de Osso
  { kind: "cultista", x: 2900, y: 2350, power: 1.1 },
  // Floresta morta
  { kind: "cultista", x: 700, y: 1150, power: 1.15 },
  { kind: "arqueiro", x: 1050, y: 900, power: 1.15 },
  { kind: "cultista", x: 1150, y: 650, power: 1.2 },
  { kind: "cultista", x: 450, y: 600, power: 1.2 },
  { kind: "arqueiro", x: 500, y: 350, power: 1.25 },
  { kind: "bruto", x: 1750, y: 850, power: 1.25 },
  { kind: "cultista", x: 1650, y: 420, power: 1.25 },
  // Estrada do eclipse / arredores da catedral
  { kind: "cultista", x: 2150, y: 700, power: 1.3 },
  { kind: "arqueiro", x: 2450, y: 900, power: 1.3 },
  { kind: "cultista", x: 2620, y: 1120, power: 1.35 },
  { kind: "arqueiro", x: 3080, y: 1120, power: 1.35 },
  // Dentro da catedral
  { kind: "cultista", x: 2500, y: 950, power: 1.4 },
  { kind: "cultista", x: 3200, y: 950, power: 1.4 },
  { kind: "arqueiro", x: 2850, y: 820, power: 1.4 },
  { kind: "chefao", x: 2850, y: 470, power: 1 },
  // Charco das Lamentações: inimigos de patrulha e emboscada.
  { kind: "cultista", x: 3820, y: 1320, power: 1.35 },
  { kind: "arqueiro", x: 4050, y: 1840, power: 1.4 },
  { kind: "bruto", x: 4160, y: 2700, power: 1.5 },
  { kind: "cultista", x: 3740, y: 2380, power: 1.35 },
  { kind: "arqueiro", x: 4210, y: 680, power: 1.45 },
  // Planalto dos Exilados: área de maior risco e recompensa.
  { kind: "bruto", x: 2700, y: 3000, power: 1.55 },
  { kind: "cultista", x: 1980, y: 2810, power: 1.45 },
  { kind: "arqueiro", x: 1160, y: 3000, power: 1.45 },
  { kind: "cultista", x: 520, y: 2780, power: 1.4 },
  { kind: "cultista", x: 5200, y: 820, power: 1.45 },
  { kind: "arqueiro", x: 5900, y: 1050, power: 1.5 },
  { kind: "golem", x: 6500, y: 1250, power: 1.65 },
  { kind: "cultista", x: 8100, y: 1450, power: 1.55 },
  { kind: "arqueiro", x: 9200, y: 850, power: 1.65 },
  { kind: "bruto", x: 5000, y: 2450, power: 1.6 },
  { kind: "cultista", x: 6200, y: 2200, power: 1.55 },
  { kind: "arqueiro", x: 7600, y: 2850, power: 1.65 },
  { kind: "cultista", x: 8900, y: 2150, power: 1.7 },
  { kind: "bruto", x: 9500, y: 2950, power: 1.8 },
  { kind: "cultista", x: 700, y: 3850, power: 1.45 },
  { kind: "arqueiro", x: 1450, y: 4550, power: 1.55 },
  { kind: "bruto", x: 3000, y: 3800, power: 1.65 },
  { kind: "cultista", x: 3600, y: 5100, power: 1.6 },
  { kind: "arqueiro", x: 850, y: 6200, power: 1.7 },
  { kind: "bruto", x: 2800, y: 6600, power: 1.8 },
  { kind: "cultista", x: 5000, y: 3650, power: 1.55 },
  { kind: "arqueiro", x: 6100, y: 4400, power: 1.65 },
  { kind: "bruto", x: 7500, y: 3600, power: 1.7 },
  { kind: "cultista", x: 8700, y: 4800, power: 1.75 },
  { kind: "arqueiro", x: 9300, y: 5700, power: 1.8 },
  { kind: "bruto", x: 6700, y: 6350, power: 1.85 },
  { kind: "cultista", x: 4800, y: 6400, power: 1.65 },
  { kind: "arqueiro", x: 8200, y: 6750, power: 1.9 },
  // Patrulhas nas estradas e fronteiras; as praças permanecem como zonas seguras.
  { kind: "cultista", x: 1620, y: 4440, power: 1.55 },
  { kind: "arqueiro", x: 2920, y: 4520, power: 1.6 },
  { kind: "bruto", x: 3050, y: 5200, power: 1.75 },
  { kind: "cultista", x: 6380, y: 430, power: 1.6 },
  { kind: "arqueiro", x: 7720, y: 420, power: 1.7 },
  { kind: "bruto", x: 8100, y: 1050, power: 1.8 },
  { kind: "cultista", x: 6980, y: 5220, power: 1.7 },
  { kind: "arqueiro", x: 8350, y: 5400, power: 1.8 },
  { kind: "bruto", x: 8700, y: 6200, power: 1.9 },
  // Novos tipos espalhados pelas regiões (fora das zonas seguras).
  { kind: "espectro", x: 1550, y: 2380, power: 0.95 },
  { kind: "necromante", x: 2380, y: 1620, power: 1.1 },
  { kind: "cavaleiro", x: 3350, y: 2280, power: 1.15 },
  { kind: "cacador", x: 620, y: 820, power: 1.2 },
  { kind: "espectro", x: 1320, y: 320, power: 1.25 },
  { kind: "necromante", x: 2280, y: 980, power: 1.35 },
  { kind: "cavaleiro", x: 3180, y: 760, power: 1.4 },
  { kind: "golem", x: 3980, y: 980, power: 1.5 },
  { kind: "cacador", x: 2420, y: 2980, power: 1.5 },
  { kind: "necromante", x: 5750, y: 760, power: 1.55 },
  { kind: "cavaleiro", x: 8550, y: 1050, power: 1.7 },
  { kind: "golem", x: 5850, y: 2550, power: 1.65 },
  { kind: "espectro", x: 7050, y: 2380, power: 1.65 },
  { kind: "cacador", x: 9250, y: 2450, power: 1.75 },
  { kind: "necromante", x: 1650, y: 4200, power: 1.55 },
  { kind: "cavaleiro", x: 3350, y: 4850, power: 1.65 },
  { kind: "golem", x: 1250, y: 5750, power: 1.75 },
  { kind: "espectro", x: 5200, y: 4350, power: 1.65 },
  { kind: "necromante", x: 7950, y: 4450, power: 1.8 },
  { kind: "cavaleiro", x: 6950, y: 6100, power: 1.85 },
  { kind: "golem", x: 9050, y: 5050, power: 1.9 },
  { kind: "cacador", x: 6050, y: 6650, power: 1.8 },
  // Cripta do Arquiteto: guardiões por sala.
  { kind: "cultista", x: 5530, y: 4780, power: 1.75 },
  { kind: "arqueiro", x: 6270, y: 4780, power: 1.8 },
  { kind: "cavaleiro", x: 5580, y: 4380, power: 1.9 },
  { kind: "espectro", x: 6220, y: 4380, power: 1.85 },
  { kind: "necromante", x: 5900, y: 4400, power: 1.95 },
];

export const NPCS = {
  marta: { x: 840, y: 1880, name: "Marta, a ferreira" },
  prisioneiro: { x: 1520, y: 545, name: "Prisioneiro" },
  // Ivar acampa na praça da vila, a poucos passos do spawn: antes ele
  // ficava na Coroa Boreal e ninguém achava a loja no começo do jogo.
  mercador: { x: 980, y: 2210, name: "Ivar, o andarilho" },
};

export const KEY_POS = { x: 3050, y: 1745 };
export const SPAWN = { x: 650, y: 2280 };
// Renascimento após derrota: praça da vila (ou portão, se já aberto).
export const RESPAWN_VILA = { x: 650, y: 2150 };
export const RESPAWN_PORTAO = { x: 2850, y: 1400 };
