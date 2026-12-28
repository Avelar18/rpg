// Personagens 3D de Cinzas de Valdris.
//
// Direção pedida pelo Luiz: boneco humanoide padrão, bonito e detalhado,
// sem nada redondo/bolinha. Todos os atores (Kael, NPCs, moradores,
// guardas, os 9 tipos de mob e o chefão) são construídos aqui com peças
// angulares chanfradas (troncos de pirâmide e prismas), proporções
// humanas, cabeça/torso/braços/pernas articulados, roupa ou armadura e
// arma própria. Nada de esfera, cápsula ou cone nos personagens.
//
// Performance no celular: geometrias compartilhadas em cache e peças
// estáticas fundidas por material dentro de cada nó animado, então um
// personagem inteiro custa ~15-28 draw calls mesmo com dezenas de peças.
import * as THREE from "three";
import type { WeaponKind } from "./data";

export type CharacterKind =
  | "kael" | "marta" | "ivar" | "prisioneiro" | "resident"
  | "cultista" | "arqueiro" | "bruto" | "chefao" | "necromante"
  | "cavaleiro" | "espectro" | "golem" | "cacador";

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  cape?: THREE.Group;
  capeSegments: THREE.Group[];
  armR: THREE.Group;
  foreR: THREE.Group;
  armL: THREE.Group;
  foreL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  weapon: THREE.Group;
  weaponVariants: Partial<Record<WeaponKind, THREE.Group>>;
  wings: THREE.Group[];
  guardGear: THREE.Object3D[];
  residentGear: THREE.Object3D[];
  clothMats: THREE.MeshStandardMaterial[];
  base: Map<THREE.Object3D, THREE.Euler>;
  mats: THREE.MeshStandardMaterial[];
  deadT: number;
  seen: boolean;
}

// ---- geometrias angulares compartilhadas -----------------------------------

const geoCache = new Map<string, THREE.BufferGeometry>();

/** Caixa chanfrada: base e topo com larguras diferentes (tronco de pirâmide). */
function frustumGeo(w: number, h: number, d: number, topW: number, topD: number): THREE.BufferGeometry {
  const key = `f:${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${topW.toFixed(3)},${topD.toFixed(3)}`;
  const cached = geoCache.get(key);
  if (cached) return cached;
  const bw = w / 2, bd = d / 2, tw = topW / 2, td = topD / 2, hh = h / 2;
  // 8 vértices: base (y=-hh) e topo (y=+hh), frente = +Z.
  const v: [number, number, number][] = [
    [-bw, -hh, -bd], [bw, -hh, -bd], [bw, -hh, bd], [-bw, -hh, bd],
    [-tw, hh, -td], [tw, hh, -td], [tw, hh, td], [-tw, hh, td],
  ];
  const faces: [number, number, number, number][] = [
    [3, 2, 6, 7], // frente
    [1, 0, 4, 5], // costas
    [2, 1, 5, 6], // direita
    [0, 3, 7, 4], // esquerda
    [7, 6, 5, 4], // topo
    [0, 1, 2, 3], // base
  ];
  const pos: number[] = [];
  for (const [a, b, c, dd] of faces) {
    for (const i of [a, b, c, a, c, dd]) {
      const p = v[i] as [number, number, number];
      pos.push(p[0], p[1], p[2]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.computeVertexNormals(); // não-indexada: normais planas, leitura angular
  geoCache.set(key, geo);
  return geo;
}

/** Prisma a partir de um polígono 2D (lâminas, asas, escudos, saias). */
function prismGeo(points: [number, number][], depth: number): THREE.BufferGeometry {
  const key = `p:${points.map((p) => `${p[0].toFixed(3)}:${p[1].toFixed(3)}`).join(";")},${depth.toFixed(3)}`;
  const cached = geoCache.get(key);
  if (cached) return cached;
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (!flat.getAttribute("uv")) {
    flat.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(flat.getAttribute("position").count * 2), 2));
  }
  geoCache.set(key, flat);
  return flat;
}

interface PartOpts {
  rx?: number; ry?: number; rz?: number;
  topW?: number; topD?: number;
}

/** Coleta peças e funde por material: detalhe sem explodir draw calls. */
class Parts {
  private byMat = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();

  box(mat: THREE.MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number, o: PartOpts = {}) {
    const geo = frustumGeo(w, h, d, o.topW ?? w, o.topD ?? d).clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)),
      new THREE.Vector3(1, 1, 1),
    );
    geo.applyMatrix4(m);
    const list = this.byMat.get(mat) ?? [];
    list.push(geo);
    this.byMat.set(mat, list);
  }

  prism(mat: THREE.MeshStandardMaterial, points: [number, number][], depth: number, x: number, y: number, z: number, o: PartOpts = {}) {
    const geo = prismGeo(points, depth).clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)),
      new THREE.Vector3(1, 1, 1),
    );
    geo.applyMatrix4(m);
    const list = this.byMat.get(mat) ?? [];
    list.push(geo);
    this.byMat.set(mat, list);
  }

  build(parent: THREE.Object3D) {
    for (const [mat, geos] of this.byMat) {
      let total = 0;
      for (const g of geos) total += g.getAttribute("position").count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let off = 0;
      for (const g of geos) {
        const p = g.getAttribute("position");
        const n = g.getAttribute("normal");
        const u = g.getAttribute("uv");
        pos.set(p.array as Float32Array, off * 3);
        nor.set(n.array as Float32Array, off * 3);
        if (u) uv.set(u.array as Float32Array, off * 2);
        off += p.count;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      merged.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      merged.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      parent.add(mesh);
    }
    this.byMat.clear();
  }
}

// ---- paletas e proporções ---------------------------------------------------

interface Palette {
  primary: number;   // roupa/armadura dominante
  secondary: number; // tecido/couro de apoio
  dark: number;      // botas, cinto, sombras da peça
  skin: number;      // pele, osso ou pedra do rosto
  metal: number;
  accent: number;    // emissivo de identidade (olhos, runas, cristal)
  cape: number;
}

interface Proportions {
  shoulder: number;  // meia-largura dos ombros
  chestW: number;
  waistW: number;
  hipW: number;
  armThick: number;
  legThick: number;
  headScale: number;
  hunch: number;     // inclinação base do torso
  armLen: number;    // multiplicador do braço
  legLen: number;
}

const PALETTES: Record<CharacterKind, Palette> = {
  kael:        { primary: 0x46536e, secondary: 0x6e3442, dark: 0x2a211c, skin: 0xd2a982, metal: 0xb6c2d4, accent: 0xf3d97b, cape: 0x8a2436 },
  marta:       { primary: 0x5d4630, secondary: 0x3d3a44, dark: 0x241a12, skin: 0xb98a68, metal: 0x7d8798, accent: 0xffb35c, cape: 0x4a3524 },
  ivar:        { primary: 0x3f4a3a, secondary: 0x6b5636, dark: 0x201a12, skin: 0xc79b78, metal: 0x9a8a5c, accent: 0xffc98a, cape: 0x33402f },
  prisioneiro: { primary: 0x6a6257, secondary: 0x4c463e, dark: 0x2a2620, skin: 0xb08a6a, metal: 0x555c66, accent: 0x8a93a5, cape: 0x4c463e },
  resident:    { primary: 0x5d4a38, secondary: 0x44506b, dark: 0x241c14, skin: 0xc79b78, metal: 0x8f9bb0, accent: 0xd8c99f, cape: 0x4a3a2c },
  cultista:    { primary: 0x3b2a56, secondary: 0x241a3a, dark: 0x140f22, skin: 0xd8d2c4, metal: 0x6b5a8a, accent: 0xa78bfa, cape: 0x2c1f47 },
  arqueiro:    { primary: 0xcfc4a8, secondary: 0x4c4438, dark: 0x2c2618, skin: 0xe2dbc8, metal: 0x8a8272, accent: 0x9fe870, cape: 0x3a3428 },
  bruto:       { primary: 0x6e3a34, secondary: 0x3a2c2c, dark: 0x201414, skin: 0x9a6a58, metal: 0x6e6258, accent: 0xff5a3c, cape: 0x40201c },
  chefao:      { primary: 0x23202e, secondary: 0x3a2440, dark: 0x100e16, skin: 0xb8a8c8, metal: 0x5c5470, accent: 0xb79aff, cape: 0x1c1426 },
  necromante:  { primary: 0x2a2140, secondary: 0x171126, dark: 0x0e0a1a, skin: 0xcabfd8, metal: 0x7a6a9a, accent: 0xc084fc, cape: 0x1e1832 },
  cavaleiro:   { primary: 0x4a4f5c, secondary: 0x5e1f28, dark: 0x1c1e26, skin: 0x9aa0ae, metal: 0xa8b2c2, accent: 0xff6a5c, cape: 0x4a1620 },
  espectro:    { primary: 0x7fa8c8, secondary: 0x4a6a8a, dark: 0x24384c, skin: 0xcfe4f4, metal: 0x8ab8d8, accent: 0x9fe8ff, cape: 0x5a84a8 },
  golem:       { primary: 0x5c6068, secondary: 0x3e4248, dark: 0x22252a, skin: 0x7a7e86, metal: 0x4c5058, accent: 0xffa63a, cape: 0x3e4248 },
  cacador:     { primary: 0x3a4632, secondary: 0x2c2418, dark: 0x181410, skin: 0xb08a68, metal: 0x7a8474, accent: 0xa8d85c, cape: 0x2c3826 },
};

const PROPORTIONS: Record<CharacterKind, Proportions> = {
  kael:        { shoulder: 0.29, chestW: 0.48, waistW: 0.34, hipW: 0.36, armThick: 0.12, legThick: 0.145, headScale: 1.08, hunch: 0.03, armLen: 1, legLen: 1 },
  marta:       { shoulder: 0.26, chestW: 0.44, waistW: 0.36, hipW: 0.4, armThick: 0.125, legThick: 0.15, headScale: 1, hunch: 0.05, armLen: 0.98, legLen: 0.97 },
  ivar:        { shoulder: 0.24, chestW: 0.42, waistW: 0.36, hipW: 0.37, armThick: 0.11, legThick: 0.14, headScale: 1, hunch: 0.08, armLen: 1, legLen: 1 },
  prisioneiro: { shoulder: 0.22, chestW: 0.38, waistW: 0.3, hipW: 0.33, armThick: 0.09, legThick: 0.115, headScale: 1.02, hunch: 0.22, armLen: 1.02, legLen: 0.98 },
  resident:    { shoulder: 0.24, chestW: 0.42, waistW: 0.35, hipW: 0.37, armThick: 0.11, legThick: 0.14, headScale: 1, hunch: 0.04, armLen: 1, legLen: 1 },
  cultista:    { shoulder: 0.24, chestW: 0.42, waistW: 0.32, hipW: 0.36, armThick: 0.105, legThick: 0.13, headScale: 1, hunch: 0.1, armLen: 1.05, legLen: 1 },
  arqueiro:    { shoulder: 0.23, chestW: 0.38, waistW: 0.26, hipW: 0.32, armThick: 0.075, legThick: 0.095, headScale: 1.05, hunch: 0.06, armLen: 1.04, legLen: 1.02 },
  bruto:       { shoulder: 0.4, chestW: 0.72, waistW: 0.52, hipW: 0.52, armThick: 0.2, legThick: 0.21, headScale: 0.92, hunch: 0.3, armLen: 1.18, legLen: 0.92 },
  chefao:      { shoulder: 0.36, chestW: 0.64, waistW: 0.44, hipW: 0.46, armThick: 0.16, legThick: 0.18, headScale: 0.98, hunch: 0.06, armLen: 1.08, legLen: 1.04 },
  necromante:  { shoulder: 0.27, chestW: 0.44, waistW: 0.32, hipW: 0.36, armThick: 0.105, legThick: 0.13, headScale: 1, hunch: 0.12, armLen: 1.1, legLen: 1.02 },
  cavaleiro:   { shoulder: 0.3, chestW: 0.52, waistW: 0.38, hipW: 0.4, armThick: 0.14, legThick: 0.16, headScale: 1, hunch: 0.04, armLen: 1, legLen: 1 },
  espectro:    { shoulder: 0.23, chestW: 0.4, waistW: 0.3, hipW: 0.34, armThick: 0.09, legThick: 0.11, headScale: 1.04, hunch: 0.14, armLen: 1.12, legLen: 0.96 },
  golem:       { shoulder: 0.42, chestW: 0.78, waistW: 0.58, hipW: 0.56, armThick: 0.24, legThick: 0.24, headScale: 0.85, hunch: 0.18, armLen: 1.22, legLen: 0.9 },
  cacador:     { shoulder: 0.24, chestW: 0.42, waistW: 0.32, hipW: 0.35, armThick: 0.105, legThick: 0.135, headScale: 1, hunch: 0.1, armLen: 1, legLen: 1.02 },
};

type MatRole = keyof Palette;

function makeMats(palette: Palette, ghost: boolean): Record<MatRole, THREE.MeshStandardMaterial> {
  const std = (color: number, roughness: number, metalness = 0, emissive = 0, emissiveIntensity = 0) =>
    new THREE.MeshStandardMaterial({
      color, roughness, metalness, emissive, emissiveIntensity,
      envMapIntensity: metalness > 0.5 ? 1.45 : 0.65,
      flatShading: true,
      transparent: ghost, opacity: ghost ? 0.78 : 1,
      depthWrite: !ghost,
    });
  return {
    primary: std(palette.primary, 0.62, 0.28),
    secondary: std(palette.secondary, 0.92),
    dark: std(palette.dark, 0.95),
    skin: std(palette.skin, 0.82),
    metal: std(palette.metal, 0.2, 0.9),
    accent: std(palette.accent, 0.26, 0.35, palette.accent, 1.5),
    cape: std(palette.cape, 0.96),
  };
}

// ---- armas ------------------------------------------------------------------

function buildWeapon(kind: WeaponKind | "arco" | "besta" | "martelo-forja" | "lanterna" | "clava" | "garras" | "punho-pedra" | "espadao" | "adaga-ritual" | "cajado-osso",
  mats: Record<MatRole, THREE.MeshStandardMaterial>): THREE.Group {
  const g = new THREE.Group();
  const p = new Parts();
  const blade: [number, number][] = [[-0.035, 0], [0.035, 0], [0.028, 0.72], [0, 0.92], [-0.028, 0.72]];
  switch (kind) {
    case "espada":
    case "espadao": {
      const s = kind === "espadao" ? 1.35 : 1;
      p.prism(mats.metal, blade.map(([x, y]) => [x * (kind === "espadao" ? 1.7 : 1), y * s] as [number, number]), 0.028, 0, 0.08, 0);
      p.box(mats.accent, 0.012, 0.6 * s, 0.034, 0, 0.42 * s, 0); // fio de runa
      p.box(mats.dark, 0.26, 0.045, 0.06, 0, 0.05, 0); // guarda
      p.box(mats.secondary, 0.05, 0.17, 0.05, 0, -0.05, 0); // cabo
      p.prism(mats.accent, [[-0.045, 0], [0.045, 0], [0, -0.09]], 0.05, 0, -0.14, 0); // pomo
      break;
    }
    case "adaga":
    case "adaga-ritual": {
      p.prism(mats.metal, [[-0.03, 0], [0.03, 0], [0.02, 0.34], [0, 0.48], [-0.02, 0.34]], 0.024, 0, 0.06, 0);
      p.box(mats.dark, 0.17, 0.04, 0.05, 0, 0.04, 0);
      p.box(mats.secondary, 0.045, 0.14, 0.045, 0, -0.04, 0);
      if (kind === "adaga-ritual") p.prism(mats.accent, [[-0.05, 0], [0.05, 0], [0, 0.12]], 0.04, 0, 0.16, 0);
      break;
    }
    case "machado": {
      p.box(mats.secondary, 0.055, 0.95, 0.055, 0, 0.32, 0);
      p.prism(mats.metal, [[0, 0.52], [0.3, 0.62], [0.34, 0.86], [0.08, 0.94], [0, 0.82]], 0.045, 0.02, 0, 0);
      p.prism(mats.metal, [[0, 0.6], [-0.16, 0.72], [0, 0.86]], 0.04, -0.02, 0, 0);
      p.box(mats.accent, 0.07, 0.1, 0.07, 0, 0.82, 0);
      break;
    }
    case "maca":
    case "martelo-forja": {
      p.box(mats.secondary, 0.055, 0.72, 0.055, 0, 0.26, 0);
      if (kind === "maca") {
        p.box(mats.metal, 0.17, 0.24, 0.17, 0, 0.72, 0, { topW: 0.12, topD: 0.12 });
        for (const [x, z] of [[0.11, 0], [-0.11, 0], [0, 0.11], [0, -0.11]] as const) {
          p.prism(mats.metal, [[-0.035, 0], [0.035, 0], [0, 0.13]], 0.05, x, 0.66, z, { rz: x ? -Math.sign(x) * Math.PI / 2 : 0, rx: z ? Math.sign(z) * Math.PI / 2 : 0 });
        }
      } else {
        p.box(mats.metal, 0.3, 0.16, 0.16, 0, 0.68, 0);
        p.box(mats.dark, 0.07, 0.07, 0.07, 0, 0.82, 0);
      }
      break;
    }
    case "martelo": {
      p.box(mats.secondary, 0.06, 1.0, 0.06, 0, 0.38, 0);
      p.box(mats.metal, 0.42, 0.24, 0.24, 0, 0.92, 0, { topW: 0.34, topD: 0.2 });
      p.box(mats.accent, 0.1, 0.26, 0.26, 0, 0.92, 0);
      p.prism(mats.metal, [[-0.05, 0], [0.05, 0], [0, 0.16]], 0.08, 0, 1.06, 0);
      break;
    }
    case "lanca": {
      p.box(mats.secondary, 0.045, 1.7, 0.045, 0, 0.55, 0);
      p.prism(mats.metal, [[-0.055, 0], [0.055, 0], [0.02, 0.3], [0, 0.46], [-0.02, 0.3]], 0.03, 0, 1.38, 0);
      p.box(mats.accent, 0.1, 0.16, 0.02, 0.07, 1.28, 0, { rz: 0.25 }); // flâmula
      break;
    }
    case "foice": {
      p.box(mats.dark, 0.05, 1.45, 0.05, 0, 0.5, 0);
      p.prism(mats.metal, [[0, 1.18], [0.34, 1.3], [0.62, 1.22], [0.78, 0.98], [0.6, 1.08], [0.3, 1.12], [0, 1.04]], 0.03, 0, 0, 0);
      p.prism(mats.accent, [[-0.04, 0], [0.04, 0], [0, 0.14]], 0.04, 0, 1.24, 0);
      break;
    }
    case "cajado":
    case "cajado-osso": {
      p.box(kind === "cajado-osso" ? mats.skin : mats.dark, 0.05, 1.55, 0.05, 0, 0.55, 0);
      p.prism(mats.accent, [[-0.09, 0], [0.09, 0], [0.05, 0.2], [0, 0.34], [-0.05, 0.2]], 0.09, 0, 1.34, 0);
      for (const s of [-1, 1]) {
        p.box(mats.metal, 0.04, 0.3, 0.04, s * 0.1, 1.32, 0, { rz: s * -0.5 });
      }
      break;
    }
    case "arco": {
      // Arco angular em três segmentos + corda fina.
      p.box(mats.secondary, 0.045, 0.62, 0.045, 0, 0.3, 0.06, { rx: 0.32 });
      p.box(mats.secondary, 0.045, 0.62, 0.045, 0, -0.3, 0.06, { rx: -0.32 });
      p.box(mats.dark, 0.012, 1.14, 0.012, 0, 0, -0.12);
      p.box(mats.metal, 0.03, 0.14, 0.03, 0, 0.62, 0.16);
      p.box(mats.metal, 0.03, 0.14, 0.03, 0, -0.62, 0.16);
      break;
    }
    case "besta": {
      p.box(mats.secondary, 0.07, 0.09, 0.62, 0, 0, 0.18);
      p.box(mats.dark, 0.78, 0.05, 0.06, 0, 0.03, 0.42, { ry: 0.06 });
      p.box(mats.metal, 0.03, 0.03, 0.4, 0, 0.07, 0.3);
      p.prism(mats.metal, [[-0.035, 0], [0.035, 0], [0, 0.12]], 0.03, 0, 0.07, 0.52, { rx: Math.PI / 2 });
      break;
    }
    case "lanterna": {
      p.box(mats.dark, 0.03, 0.22, 0.03, 0, 0.16, 0);
      p.box(mats.metal, 0.17, 0.05, 0.17, 0, 0.05, 0, { topW: 0.11, topD: 0.11 });
      p.box(mats.accent, 0.12, 0.2, 0.12, 0, -0.08, 0);
      p.box(mats.metal, 0.16, 0.04, 0.16, 0, -0.2, 0);
      break;
    }
    case "clava": {
      p.box(mats.secondary, 0.09, 0.95, 0.09, 0, 0.34, 0, { topW: 0.15, topD: 0.15 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        p.prism(mats.skin, [[-0.04, 0], [0.04, 0], [0, 0.16]], 0.05, Math.cos(a) * 0.11, 0.72, Math.sin(a) * 0.11, { rz: -Math.cos(a) * 1.2, rx: Math.sin(a) * 1.2 });
      }
      break;
    }
    case "garras": {
      for (const off of [-0.07, 0, 0.07]) {
        p.prism(mats.accent, [[-0.022, 0], [0.022, 0], [0.01, 0.3], [0, 0.44], [-0.01, 0.3]], 0.02, off, 0.02, 0, { rz: off * 2.2 });
      }
      break;
    }
    case "punho-pedra": {
      p.box(mats.primary, 0.3, 0.34, 0.3, 0, 0.05, 0, { topW: 0.24, topD: 0.24 });
      p.box(mats.accent, 0.06, 0.2, 0.02, 0.08, 0.08, 0.16, { rz: 0.4 });
      break;
    }
  }
  p.build(g);
  return g;
}

function buildShield(mats: Record<MatRole, THREE.MeshStandardMaterial>, big: boolean): THREE.Group {
  const g = new THREE.Group();
  const p = new Parts();
  const w = big ? 0.34 : 0.27;
  const h = big ? 0.78 : 0.58;
  p.prism(mats.metal, [[-w, h / 2], [w, h / 2], [w * 0.92, -h * 0.12], [0, -h / 2], [-w * 0.92, -h * 0.12]], 0.05, 0, 0, 0);
  p.prism(mats.secondary, [[-w * 0.78, h * 0.38], [w * 0.78, h * 0.38], [w * 0.7, -h * 0.1], [0, -h * 0.36], [-w * 0.7, -h * 0.1]], 0.02, 0, 0, 0.035);
  p.prism(mats.accent, [[-0.07, 0.12], [0.07, 0.12], [0, -0.14]], 0.04, 0, 0.05, 0.05);
  p.build(g);
  return g;
}

// ---- construção do boneco ----------------------------------------------------

const ARMORED: ReadonlySet<CharacterKind> = new Set(["kael", "cavaleiro", "chefao", "golem", "bruto"]);
const ROBED: ReadonlySet<CharacterKind> = new Set(["cultista", "necromante", "espectro", "ivar"]);
const HOODED: ReadonlySet<CharacterKind> = new Set(["cultista", "necromante", "espectro", "cacador", "kael"]);
const CAPED: ReadonlySet<CharacterKind> = new Set(["kael", "cavaleiro", "chefao", "cacador", "necromante"]);

export function buildCharacter(kind: CharacterKind): CharacterRig {
  const palette = PALETTES[kind];
  const prop = PROPORTIONS[kind];
  const ghost = kind === "espectro";
  const mats = makeMats(palette, ghost);
  const root = new THREE.Group();
  root.name = `personagem-${kind}`;

  const legLen = 0.88 * prop.legLen;
  const hips = new THREE.Group();
  hips.position.y = legLen + 0.04;
  root.add(hips);

  // Pelve + cinto + saiote/faixas.
  {
    const p = new Parts();
    p.box(mats.secondary, prop.hipW, 0.2, 0.24, 0, 0.02, 0, { topW: prop.waistW, topD: 0.2 });
    p.box(mats.dark, prop.waistW + 0.05, 0.09, 0.26, 0, 0.14, 0);
    p.prism(mats.metal, [[-0.055, 0.05], [0.055, 0.05], [0.04, -0.05], [-0.04, -0.05]], 0.03, 0, 0.14, 0.14);
    if (ARMORED.has(kind)) {
      for (const s of [-1, 1]) {
        p.box(mats.metal, 0.17, 0.3, 0.05, s * (prop.hipW / 2 + 0.03), -0.1, 0.02, { rz: s * 0.14, topW: 0.13 });
      }
      p.box(mats.secondary, 0.2, 0.34, 0.04, 0, -0.16, 0.13, { rx: 0.1, topW: 0.16 }); // tabardo
    }
    if (ROBED.has(kind)) {
      // Painéis da túnica: frente, costas e laterais, pontas angulares.
      const panel: [number, number][] = [[-0.17, 0], [0.17, 0], [0.24, -0.62], [0.08, -0.52], [0, -0.7], [-0.08, -0.52], [-0.24, -0.62]];
      p.prism(mats.primary, panel, 0.035, 0, 0.06, 0.15, { rx: 0.08 });
      p.prism(mats.primary, panel, 0.035, 0, 0.06, -0.15, { rx: -0.08 });
      for (const s of [-1, 1]) {
        p.prism(mats.secondary, panel, 0.035, s * 0.19, 0.06, 0, { ry: Math.PI / 2, rz: s * 0.06 });
      }
    }
    if (kind === "marta") {
      p.box(mats.dark, 0.34, 0.5, 0.035, 0, -0.18, 0.15, { rx: 0.06, topW: 0.28 }); // avental
    }
    if (kind === "prisioneiro") {
      for (let i = 0; i < 5; i++) {
        p.box(mats.metal, 0.07, 0.035, 0.035, -0.14 + i * 0.07, 0.2 - Math.abs(i - 2) * 0.02, 0.13, { rz: (i % 2 ? 0.5 : -0.5) });
      }
    }
    p.build(hips);
  }

  // Torso articulado sobre o quadril.
  const torso = new THREE.Group();
  torso.position.y = 0.14;
  torso.rotation.x = prop.hunch;
  hips.add(torso);
  {
    const p = new Parts();
    // Tronco: cintura estreita, peito largo, profundidade menor que a largura.
    p.box(mats.primary, prop.waistW, 0.52, 0.24, 0, 0.26, 0, { topW: prop.chestW, topD: 0.28 });
    p.box(mats.secondary, prop.chestW * 0.94, 0.14, 0.3, 0, 0.5, 0, { topW: prop.chestW * 0.8, topD: 0.24 }); // ombros/clavícula
    if (kind === "arqueiro") {
      // Costelas expostas sobre o tronco fino.
      for (let i = 0; i < 4; i++) {
        p.box(mats.skin, prop.chestW * (0.96 - i * 0.07), 0.045, 0.3, 0, 0.44 - i * 0.11, 0);
      }
      p.box(mats.skin, 0.07, 0.5, 0.07, 0, 0.26, 0.13);
    } else if (ARMORED.has(kind)) {
      // Peitoral angular em duas placas + faixa central + emblema.
      for (const s of [-1, 1]) {
        p.box(mats.metal, prop.chestW * 0.46, 0.34, 0.06, s * prop.chestW * 0.24, 0.36, 0.14, { ry: s * -0.16, topW: prop.chestW * 0.4 });
        p.box(mats.metal, prop.chestW * 0.42, 0.16, 0.05, s * prop.chestW * 0.22, 0.14, 0.13, { ry: s * -0.12 });
      }
      p.box(mats.dark, 0.07, 0.48, 0.05, 0, 0.3, 0.155);
      p.prism(mats.accent, [[-0.06, 0.09], [0.06, 0.09], [0.035, -0.05], [0, -0.12], [-0.035, -0.05]], 0.035, 0, 0.4, 0.17);
      // Placa das costas (é o que a câmera vê): omoplatas + coluna.
      for (const s of [-1, 1]) {
        p.box(mats.metal, prop.chestW * 0.44, 0.36, 0.055, s * prop.chestW * 0.23, 0.36, -0.145, { ry: s * 0.15, topW: prop.chestW * 0.36 });
      }
      p.box(mats.dark, 0.09, 0.5, 0.05, 0, 0.28, -0.15);
    } else {
      // Colete/túnica: abertura em V, faixa diagonal, bolsos.
      p.prism(mats.secondary, [[-0.13, 0.52], [0.13, 0.52], [0, 0.22]], 0.03, 0, 0, 0.14);
      p.box(mats.dark, prop.chestW * 1.02, 0.09, 0.03, 0, 0.34, 0.145, { rz: 0.5 });
      p.box(mats.secondary, 0.13, 0.15, 0.04, -prop.chestW * 0.28, 0.1, 0.13);
      p.box(mats.secondary, prop.chestW * 0.9, 0.4, 0.035, 0, 0.3, -0.14, { topW: prop.chestW * 0.78 }); // costas da roupa
    }
    if (kind === "golem" || kind === "chefao") {
      // Núcleo de cristal no peito.
      p.prism(mats.accent, [[-0.11, 0.14], [0.11, 0.14], [0.06, -0.1], [0, -0.2], [-0.06, -0.1]], 0.09, 0, 0.36, 0.16);
    }
    if (kind === "bruto" || kind === "golem") {
      for (const s of [-1, 1]) {
        p.prism(mats.skin, [[-0.05, 0], [0.05, 0], [0, 0.3]], 0.07, s * prop.shoulder * 0.82, 0.56, -0.04, { rz: s * -0.45 }); // espinhos do ombro
      }
    }
    if (kind === "ivar" || kind === "cacador") {
      p.box(mats.dark, 0.16, 0.2, 0.09, -prop.chestW * 0.42, 0.06, -0.08, { rz: 0.12 }); // alforje
      p.box(mats.secondary, 0.05, 0.34, 0.05, prop.chestW * 0.3, 0.42, -0.16, { rz: 0.5 }); // alça nas costas
    }
    if (kind === "arqueiro" || kind === "cacador") {
      // Aljava nas costas com flechas angulares.
      p.box(mats.dark, 0.13, 0.42, 0.11, 0.14, 0.34, -0.19, { rz: -0.35 });
      for (let i = 0; i < 3; i++) {
        p.box(mats.skin, 0.025, 0.3, 0.025, 0.2 + i * 0.045, 0.62, -0.2, { rz: -0.35 });
      }
    }
    p.build(torso);
  }

  // Cabeça: crânio chanfrado, mandíbula, nariz, olhos — nada de bola.
  const head = new THREE.Group();
  head.position.y = 0.6;
  head.scale.setScalar(prop.headScale);
  torso.add(head);
  {
    const p = new Parts();
    p.box(mats.skin, 0.13, 0.12, 0.13, 0, -0.02, 0); // pescoço
    p.box(mats.skin, 0.21, 0.26, 0.23, 0, 0.15, 0, { topW: 0.24, topD: 0.25 }); // crânio
    p.box(mats.skin, 0.16, 0.12, 0.19, 0, 0.0, 0.015, { topW: 0.2, topD: 0.22 }); // mandíbula
    p.prism(mats.skin, [[-0.03, 0.05], [0.03, 0.05], [0, -0.05]], 0.07, 0, 0.12, 0.13); // nariz
    p.box(mats.dark, 0.2, 0.045, 0.04, 0, 0.21, 0.115); // sobrancelha
    for (const s of [-1, 1]) {
      p.box(mats.accent, 0.045, 0.028, 0.02, s * 0.058, 0.165, 0.12); // olhos
      p.box(mats.skin, 0.035, 0.09, 0.06, s * 0.125, 0.14, 0); // orelhas
    }
    if (kind === "arqueiro") {
      p.box(mats.dark, 0.17, 0.07, 0.03, 0, 0.17, 0.115); // órbitas
      for (let i = 0; i < 4; i++) p.box(mats.skin, 0.028, 0.07, 0.02, -0.05 + i * 0.033, -0.03, 0.1); // dentes
    }
    if (kind === "cultista" || kind === "necromante") {
      // Máscara ritual angular.
      p.prism(mats.skin, [[-0.11, 0.3], [0.11, 0.3], [0.08, 0.02], [0, -0.08], [-0.08, 0.02]], 0.035, 0, 0, 0.12);
      p.prism(mats.accent, [[-0.035, 0.1], [0.035, 0.1], [0, -0.06]], 0.03, 0, 0.2, 0.145);
    }
    if (HOODED.has(kind) && kind !== "kael") {
      // Capuz em painéis com ponta para trás.
      p.box(mats.primary, 0.3, 0.3, 0.05, 0, 0.17, -0.14, { rx: -0.12, topW: 0.24 });
      for (const s of [-1, 1]) p.box(mats.primary, 0.05, 0.32, 0.26, s * 0.145, 0.14, -0.01, { rz: s * 0.1, topW: 0.04 });
      p.box(mats.primary, 0.3, 0.06, 0.3, 0, 0.33, -0.01, { topW: 0.18, topD: 0.2 });
      p.prism(mats.primary, [[-0.09, 0], [0.09, 0], [0, -0.3]], 0.04, 0, 0.3, -0.18, { rx: 0.5 });
    }
    if (kind === "kael") {
      // Cabelo escuro em painéis + faixa de couro (rosto livre).
      p.box(mats.secondary, 0.26, 0.1, 0.27, 0, 0.3, -0.01, { topW: 0.2, topD: 0.21 });
      p.box(mats.secondary, 0.26, 0.24, 0.05, 0, 0.16, -0.13);
      for (const s of [-1, 1]) p.box(mats.secondary, 0.05, 0.2, 0.2, s * 0.13, 0.18, -0.03);
      p.box(mats.dark, 0.27, 0.05, 0.28, 0, 0.245, 0);
      p.box(mats.secondary, 0.17, 0.1, 0.04, 0, -0.03, 0.09, { topW: 0.14 }); // barba curta
    }
    if (kind === "marta") {
      p.box(mats.dark, 0.26, 0.12, 0.27, 0, 0.3, -0.01, { topW: 0.2, topD: 0.21 });
      p.box(mats.dark, 0.13, 0.13, 0.13, 0, 0.36, -0.14, { rx: 0.4 }); // coque angular
      for (const s of [-1, 1]) p.box(mats.dark, 0.05, 0.3, 0.16, s * 0.13, 0.12, -0.05);
    }
    if (kind === "ivar") {
      p.box(mats.secondary, 0.44, 0.035, 0.44, 0, 0.27, 0); // aba do chapéu
      p.box(mats.primary, 0.26, 0.16, 0.26, 0, 0.36, 0, { topW: 0.2, topD: 0.2 });
      p.box(mats.dark, 0.18, 0.16, 0.05, 0, -0.05, 0.09, { topW: 0.15 }); // barba
    }
    if (kind === "prisioneiro" || kind === "resident") {
      p.box(mats.dark, 0.26, 0.09, 0.27, 0, 0.3, -0.01, { topW: 0.21, topD: 0.22 });
      p.box(mats.dark, 0.25, 0.18, 0.05, 0, 0.18, -0.13);
    }
    if (kind === "cavaleiro" || kind === "chefao") {
      // Elmo fechado: coroa, viseira, protetores de bochecha e crista.
      p.box(mats.metal, 0.29, 0.3, 0.31, 0, 0.18, -0.01, { topW: 0.23, topD: 0.25 });
      p.box(mats.dark, 0.2, 0.045, 0.03, 0, 0.18, 0.145);
      p.box(mats.metal, 0.05, 0.2, 0.04, 0, 0.06, 0.14);
      for (const s of [-1, 1]) p.box(mats.metal, 0.05, 0.22, 0.24, s * 0.145, 0.05, 0.01);
      if (kind === "cavaleiro") {
        p.prism(mats.secondary, [[-0.03, 0], [0.03, 0], [0.02, 0.34], [-0.02, 0.34]], 0.3, 0, 0.34, -0.06, { rx: 0.35 }); // pluma
      } else {
        for (const s of [-1, 1]) {
          // Chifres segmentados do chefão.
          p.box(mats.dark, 0.07, 0.34, 0.07, s * 0.2, 0.36, -0.02, { rz: s * -0.55, topW: 0.04, topD: 0.04 });
          p.box(mats.dark, 0.05, 0.3, 0.05, s * 0.34, 0.52, -0.04, { rz: s * -0.2, topW: 0.015, topD: 0.015 });
        }
        p.prism(mats.accent, [[-0.05, 0], [0.05, 0], [0, 0.22]], 0.05, 0, 0.36, 0.05); // coroa-cristal
      }
    }
    if (kind === "necromante") {
      for (let i = -2; i <= 2; i++) {
        p.prism(mats.metal, [[-0.03, 0], [0.03, 0], [0, 0.2 - Math.abs(i) * 0.035]], 0.04, i * 0.07, 0.36, -0.02, { rz: i * -0.14 });
      }
    }
    if (kind === "bruto" || kind === "golem") {
      for (const s of [-1, 1]) {
        p.box(mats.skin, 0.06, 0.26, 0.06, s * 0.17, 0.3, -0.02, { rz: s * -0.6, topW: 0.02, topD: 0.02 }); // chifres
      }
      p.box(mats.dark, 0.22, 0.06, 0.05, 0, 0.2, 0.12); // sobrancelha pesada
      for (const s of [-1, 1]) p.prism(mats.skin, [[-0.025, 0], [0.025, 0], [0, 0.09]], 0.03, s * 0.06, -0.02, 0.11); // presas
    }
    p.build(head);
  }

  // Braços articulados: ombro -> cotovelo -> mão.
  const makeArm = (side: 1 | -1) => {
    const arm = new THREE.Group();
    arm.position.set(side * (prop.shoulder + 0.02), 0.5, 0);
    arm.rotation.z = side * 0.1;
    torso.add(arm);
    const upperLen = 0.34 * prop.armLen;
    const foreLen = 0.32 * prop.armLen;
    {
      const p = new Parts();
      if (ARMORED.has(kind) || kind === "necromante") {
        // Ombreira em camadas angulares.
        p.box(mats.metal, 0.24, 0.13, 0.26, side * 0.04, 0.03, 0, { rz: side * 0.18, topW: 0.17, topD: 0.2 });
        p.box(mats.metal, 0.2, 0.1, 0.22, side * 0.07, -0.06, 0, { rz: side * 0.28, topW: 0.15, topD: 0.17 });
        p.prism(mats.accent, [[-0.04, 0.05], [0.04, 0.05], [0, -0.05]], 0.03, side * 0.13, 0.02, 0.1, { ry: side * 0.5 });
      } else {
        p.box(mats.primary, 0.17, 0.16, 0.19, side * 0.02, 0.0, 0, { rz: side * 0.15, topW: 0.13, topD: 0.15 });
      }
      p.box(mats.primary, prop.armThick + 0.03, upperLen, prop.armThick + 0.03, 0, -upperLen / 2, 0,
        { topW: prop.armThick + 0.05, topD: prop.armThick + 0.05 });
      p.build(arm);
    }
    const fore = new THREE.Group();
    fore.position.y = -upperLen;
    arm.add(fore);
    {
      const p = new Parts();
      p.box(kind === "arqueiro" || kind === "espectro" ? mats.skin : mats.secondary,
        prop.armThick, foreLen, prop.armThick, 0, -foreLen / 2, 0,
        { topW: prop.armThick + 0.025, topD: prop.armThick + 0.025 });
      if (ARMORED.has(kind)) {
        p.box(mats.metal, prop.armThick + 0.045, foreLen * 0.72, prop.armThick + 0.045, 0, -foreLen * 0.42, 0,
          { topW: prop.armThick + 0.02, topD: prop.armThick + 0.02 }); // braçal
      }
      // Mão angular com dedos agrupados.
      p.box(mats.skin, 0.09, 0.13, 0.1, 0, -foreLen - 0.05, 0.01, { topW: 0.075, topD: 0.085 });
      p.box(mats.skin, 0.035, 0.09, 0.04, side * -0.055, -foreLen - 0.03, 0.045, { rz: side * 0.4 }); // polegar
      p.build(fore);
    }
    return { arm, fore, foreLen };
  };
  const right = makeArm(1);
  const left = makeArm(-1);

  // Pernas articuladas: quadril -> joelho -> bota.
  const makeLeg = (side: 1 | -1) => {
    const leg = new THREE.Group();
    leg.position.set(side * prop.hipW * 0.34, -0.04, 0);
    hips.add(leg);
    const thighLen = legLen * 0.52;
    const shinLen = legLen * 0.48;
    {
      const p = new Parts();
      p.box(ROBED.has(kind) ? mats.primary : mats.secondary, prop.legThick + 0.03, thighLen, prop.legThick + 0.04,
        0, -thighLen / 2, 0, { topW: prop.legThick + 0.06, topD: prop.legThick + 0.07 });
      if (ARMORED.has(kind)) {
        p.box(mats.metal, prop.legThick + 0.05, thighLen * 0.62, 0.05, 0, -thighLen * 0.42, (prop.legThick + 0.04) / 2 + 0.015);
      }
      p.build(leg);
    }
    const shin = new THREE.Group();
    shin.position.y = -thighLen;
    leg.add(shin);
    {
      const p = new Parts();
      p.box(kind === "arqueiro" || kind === "espectro" ? mats.skin : mats.dark,
        prop.legThick, shinLen, prop.legThick + 0.01, 0, -shinLen / 2, 0,
        { topW: prop.legThick + 0.03, topD: prop.legThick + 0.04 });
      if (ARMORED.has(kind)) {
        p.box(mats.metal, prop.legThick + 0.04, shinLen * 0.7, 0.045, 0, -shinLen * 0.45, (prop.legThick + 0.01) / 2 + 0.02); // greva
        p.prism(mats.metal, [[-0.05, 0.06], [0.05, 0.06], [0, -0.05]], 0.04, 0, -0.02, 0.09); // joelheira
      }
      // Bota/pé angular apontando para a frente (+Z).
      p.box(mats.dark, 0.11, 0.09, 0.26, 0, -shinLen - 0.015, 0.055, { topW: 0.095, topD: 0.2 });
      p.prism(mats.dark, [[-0.05, 0.045], [0.05, 0.045], [0.035, -0.045], [-0.035, -0.045]], 0.09, 0, -shinLen - 0.01, 0.19, { rx: Math.PI / 2 });
      p.build(shin);
    }
    return { leg, shin };
  };
  const legR = makeLeg(1);
  const legL = makeLeg(-1);

  // Capa segmentada (mola no pose) ou asas do chefão.
  const capeSegments: THREE.Group[] = [];
  const wings: THREE.Group[] = [];
  let cape: THREE.Group | undefined;
  if (CAPED.has(kind)) {
    cape = new THREE.Group();
    cape.position.set(0, 0.54, -0.16);
    torso.add(cape);
    let parent: THREE.Group = cape;
    const widths = [prop.chestW * 0.8, prop.chestW * 0.9, prop.chestW * 1.0];
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.y = i === 0 ? 0 : -0.3;
      parent.add(seg);
      const p = new Parts();
      const w = widths[i] as number;
      p.box(mats.cape, w, 0.32, 0.035, 0, -0.15, -0.02 - i * 0.012, { topW: w * 0.92 });
      if (i === 2) {
        // Barra recortada em pontas.
        for (const off of [-0.3, 0, 0.3]) {
          p.prism(mats.cape, [[-w * 0.16, 0], [w * 0.16, 0], [0, -0.15]], 0.035, off * w, -0.31, -0.045);
        }
      }
      if (i === 0) {
        for (const s of [-1, 1]) p.prism(mats.accent, [[-0.04, 0.04], [0.04, 0.04], [0, -0.05]], 0.03, s * w * 0.42, -0.03, 0.1);
      }
      p.build(seg);
      capeSegments.push(seg);
      parent = seg;
    }
  }
  if (kind === "chefao") {
    for (const s of [-1, 1]) {
      const wing = new THREE.Group();
      wing.position.set(s * 0.2, 0.52, -0.18);
      wing.rotation.z = s * 0.5;
      torso.add(wing);
      const p = new Parts();
      p.box(mats.dark, 0.09, 0.85, 0.09, s * 0.28, 0.3, 0, { rz: s * -0.7, topW: 0.05, topD: 0.05 });
      p.prism(mats.cape, [[0, 0.55], [s * 0.85, 0.75], [s * 0.7, 0.1], [s * 0.45, 0.28], [s * 0.3, -0.25], [0, -0.05]], 0.03, 0, 0, -0.03);
      p.prism(mats.accent, [[-0.04, 0], [0.04, 0], [0, 0.16]], 0.04, s * 0.82, 0.78, 0);
      p.build(wing);
      wings.push(wing);
    }
  }

  // Arma na mão direita; escudo/arco na esquerda.
  const weapon = new THREE.Group();
  weapon.position.set(0, -right.foreLen - 0.08, 0.03);
  weapon.rotation.x = -0.35;
  right.fore.add(weapon);
  const weaponVariants: Partial<Record<WeaponKind, THREE.Group>> = {};
  if (kind === "kael") {
    const kinds: WeaponKind[] = ["espada", "adaga", "machado", "maca", "lanca", "foice", "martelo", "cajado"];
    for (const wk of kinds) {
      const variant = buildWeapon(wk, mats);
      variant.visible = wk === "espada";
      weapon.add(variant);
      weaponVariants[wk] = variant;
    }
  } else {
    const fixed: Partial<Record<CharacterKind, Parameters<typeof buildWeapon>[0]>> = {
      marta: "martelo-forja", ivar: "lanterna", cultista: "adaga-ritual",
      bruto: "clava", chefao: "espadao", necromante: "cajado-osso",
      cavaleiro: "espada", espectro: "garras", golem: "punho-pedra", cacador: "besta",
    };
    const wk = fixed[kind];
    if (wk) weapon.add(buildWeapon(wk, mats));
    if (kind === "golem") {
      const leftFist = buildWeapon("punho-pedra", mats);
      leftFist.position.set(0, -left.foreLen - 0.08, 0.03);
      left.fore.add(leftFist);
    }
    if (kind === "espectro") {
      const leftClaws = buildWeapon("garras", mats);
      leftClaws.position.set(0, -left.foreLen - 0.08, 0.03);
      leftClaws.rotation.x = -0.35;
      left.fore.add(leftClaws);
    }
  }
  if (kind === "arqueiro") {
    const bow = buildWeapon("arco", mats);
    bow.position.set(0, -left.foreLen - 0.08, 0.05);
    bow.rotation.x = 0.15;
    left.fore.add(bow);
    const arrow = new Parts();
    arrow.box(mats.skin, 0.025, 0.025, 0.72, 0, 0, 0.2);
    arrow.prism(mats.metal, [[-0.035, 0], [0.035, 0], [0, 0.11]], 0.025, 0, 0, 0.56, { rx: Math.PI / 2 });
    const arrowGroup = new THREE.Group();
    arrow.build(arrowGroup);
    arrowGroup.position.set(0, -right.foreLen - 0.08, 0.05);
    right.fore.add(arrowGroup);
  }
  if (kind === "kael" || kind === "cavaleiro" || kind === "chefao") {
    const shield = buildShield(mats, kind !== "kael");
    shield.position.set(-0.1, -left.foreLen + 0.05, 0.1);
    shield.rotation.y = -0.25;
    left.fore.add(shield);
  }

  // Morador/garda no mesmo pool: equipamento alternável.
  const guardGear: THREE.Object3D[] = [];
  const residentGear: THREE.Object3D[] = [];
  if (kind === "resident") {
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa6b5, roughness: 0.18, metalness: 0.9, flatShading: true, envMapIntensity: 1.5 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a44d, roughness: 0.26, metalness: 0.85, flatShading: true, envMapIntensity: 1.4 });
    const plumeMat = new THREE.MeshStandardMaterial({ color: 0x7a2432, roughness: 0.9, flatShading: true });
    const guardMats = { ...mats, metal: steel, accent: gold };
    // Couraça + ombreiras sobre o torso.
    const cuirass = new THREE.Group();
    {
      const p = new Parts();
      for (const s of [-1, 1]) {
        p.box(steel, 0.22, 0.36, 0.06, s * 0.12, 0.36, 0.15, { ry: s * -0.15 });
        p.box(steel, 0.22, 0.36, 0.055, s * 0.12, 0.36, -0.15, { ry: s * 0.15 });
        p.box(steel, 0.24, 0.12, 0.26, s * 0.3, 0.55, 0, { rz: s * 0.2, topW: 0.17, topD: 0.2 });
      }
      p.prism(gold, [[-0.06, 0.09], [0.06, 0.09], [0, -0.12]], 0.035, 0, 0.42, 0.18);
      p.build(cuirass);
    }
    torso.add(cuirass);
    guardGear.push(cuirass);
    // Elmo com crista.
    const helmet = new THREE.Group();
    {
      const p = new Parts();
      p.box(steel, 0.3, 0.24, 0.32, 0, 0.24, -0.01, { topW: 0.22, topD: 0.24 });
      p.box(gold, 0.32, 0.045, 0.34, 0, 0.13, -0.01);
      p.box(steel, 0.05, 0.18, 0.04, 0, 0.05, 0.14);
      p.prism(plumeMat, [[-0.035, 0], [0.035, 0], [0.025, 0.3], [-0.025, 0.3]], 0.34, 0, 0.36, -0.08, { rx: 0.4 });
      p.build(helmet);
    }
    head.add(helmet);
    guardGear.push(helmet);
    // Lança e escudo.
    const spear = buildWeapon("lanca", guardMats);
    spear.position.set(0, -right.foreLen - 0.08, 0.03);
    spear.rotation.x = 0.3;
    right.fore.add(spear);
    guardGear.push(spear);
    const shield = buildShield(guardMats, false);
    shield.position.set(-0.1, -left.foreLen + 0.05, 0.1);
    shield.rotation.y = -0.25;
    left.fore.add(shield);
    guardGear.push(shield);
    // Morador: bolsa e chapéu simples.
    const satchel = new THREE.Group();
    {
      const p = new Parts();
      p.box(mats.dark, 0.2, 0.24, 0.1, -0.3, 0.02, 0.02, { rz: 0.1, topW: 0.16 });
      p.box(mats.secondary, 0.22, 0.07, 0.11, -0.3, 0.15, 0.02);
      p.build(satchel);
    }
    torso.add(satchel);
    residentGear.push(satchel);
    const hat = new THREE.Group();
    {
      const p = new Parts();
      p.box(mats.secondary, 0.4, 0.035, 0.4, 0, 0.28, 0);
      p.box(mats.primary, 0.24, 0.14, 0.24, 0, 0.36, 0, { topW: 0.18, topD: 0.18 });
      p.build(hat);
    }
    head.add(hat);
    residentGear.push(hat);
    for (const gear of guardGear) gear.visible = false;
  }

  const allMats = Object.values(mats);
  const rig: CharacterRig = {
    root, hips, torso, head, cape, capeSegments,
    armR: right.arm, foreR: right.fore, armL: left.arm, foreL: left.fore,
    legR: legR.leg, shinR: legR.shin, legL: legL.leg, shinL: legL.shin,
    weapon, weaponVariants, wings, guardGear, residentGear,
    clothMats: [mats.primary, mats.secondary, mats.cape],
    base: new Map(),
    mats: allMats,
    deadT: 0,
    seen: false,
  };
  for (const node of [hips, torso, head, cape, ...capeSegments, right.arm, right.fore, left.arm, left.fore,
    legR.leg, legR.shin, legL.leg, legL.shin, weapon, ...wings]) {
    if (node) rig.base.set(node, node.rotation.clone());
  }
  return rig;
}
