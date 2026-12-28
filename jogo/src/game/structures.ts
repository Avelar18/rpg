// Estruturas góticas de Valdris — arquitetura densa no padrão de qualidade
// dos ARPGs sombrios clássicos (referência de estilo, tudo original):
// arcos ogivais, colunatas quebradas, torres com pináculos e gárgulas,
// estátuas aladas, rosáceas de vitral, pontes, aqueduto, criptas, cercas
// de ferro, estandartes e props ricos por bioma.
//
// Performance no celular: cada peça vira instância de um InstancedMesh por
// (geometria, material, bloco de 24 m) com bounding sphere manual e culling
// por bloco igual ao resto do cenário; variação de cor por instância dá o
// desgaste da pedra sem textura nova. No perfil leve somem detalhes finos
// (merlões densos, raios da rosácea, hera, gárgulas) e o scatter cai,
// mas as silhuetas principais ficam em todos os perfis.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  CITY_LAMPS,
  CITY_SHOPS,
  OBSTACLES,
  PATHS,
  WORLD_H,
  WORLD_W,
  mulberry32,
  obstaclesNear,
  regionAt,
  terrainHeight,
  type RegionId,
  type ShopKind,
} from "./world";

const S = 1 / 40;
const wx = (x: number) => (x - WORLD_W / 2) * S;
const wz = (y: number) => (y - WORLD_H / 2) * S;

export interface GothicStructuresOptions {
  quality: number; // 0 leve (celular), 1 médio, 2 alto (PC)
  registerChunk: (objects: THREE.Object3D[], cx: number, cz: number) => void;
  applySurface: (material: THREE.MeshStandardMaterial) => void;
  /** Texturas PBR CC0 (Poly Haven) por família de material. */
  textures?: {
    stone: string; stoneNormal: string; medieval: string; medievalNormal: string;
    wood: string; woodNormal: string; roof: string; roofNormal: string; plaster: string;
  };
  /** Cede a thread entre etapas pesadas (tela de carregamento continua viva). */
  yieldControl?: () => Promise<void>;
}

// ---------------------------------------------------------------- materiais
type MatId =
  | "stonePale" | "stoneMid" | "stoneDark" | "stoneWarm" | "mossStone"
  | "basalt" | "snowStone" | "sandStone" | "twilightStone" | "roofSlate"
  | "timber" | "iron" | "bronze" | "bone" | "snow" | "sand" | "ashDrift"
  | "moss" | "glassViolet" | "glassAmber" | "glassTeal" | "glassIce"
  | "clothRed" | "clothViolet" | "clothTeal" | "clothBlue" | "clothAsh"
  | "crystalViolet" | "crystalIce" | "darkVoid" | "goldTrim";

function buildMaterials(applySurface: (m: THREE.MeshStandardMaterial) => void, textures?: GothicStructuresOptions["textures"]) {
  const defs: Record<MatId, { name: string; color: number; roughness: number; metalness?: number; emissive?: number; emissiveIntensity?: number; flat?: boolean }> = {
    stonePale: { name: "pedra calcaria gasta", color: 0x5f646e, roughness: 0.92 },
    stoneMid: { name: "pedra cinzenta gasta", color: 0x4e515d, roughness: 0.95 },
    stoneDark: { name: "pedra escura gasta", color: 0x30333e, roughness: 0.97 },
    stoneWarm: { name: "pedra quente da vila", color: 0x66553f, roughness: 0.94 },
    mossStone: { name: "pedra com musgo", color: 0x49584c, roughness: 0.98 },
    basalt: { name: "pedra basalto", color: 0x34373f, roughness: 0.9, flat: true },
    snowStone: { name: "pedra boreal fria", color: 0x6d7a88, roughness: 0.82 },
    sandStone: { name: "pedra arenito", color: 0x655741, roughness: 0.96 },
    twilightStone: { name: "pedra crepuscular", color: 0x544b66, roughness: 0.93 },
    roofSlate: { name: "pedra ardósia do telhado", color: 0x252b3a, roughness: 0.85, metalness: 0.06 },
    timber: { name: "madeira escura gasta", color: 0x36271a, roughness: 0.9 },
    iron: { name: "ferro forjado", color: 0x23262e, roughness: 0.45, metalness: 0.85 },
    bronze: { name: "ferro bronze envelhecido", color: 0x6e5636, roughness: 0.38, metalness: 0.9 },
    bone: { name: "osso antigo", color: 0x9a8c70, roughness: 0.6 },
    snow: { name: "neve acumulada", color: 0xa9bccb, roughness: 0.65 },
    sand: { name: "areia acumulada", color: 0x77644a, roughness: 1 },
    ashDrift: { name: "cinza acumulada", color: 0x565b61, roughness: 1 },
    moss: { name: "musgo e hera", color: 0x33452f, roughness: 1, flat: true },
    glassViolet: { name: "vitral violeta", color: 0x2a1650, roughness: 0.25, emissive: 0x7c4dff, emissiveIntensity: 1.55 },
    glassAmber: { name: "vitral ambar", color: 0x3a2008, roughness: 0.25, emissive: 0xff9a3c, emissiveIntensity: 1.25 },
    glassTeal: { name: "vitral verde charco", color: 0x0a2e2a, roughness: 0.25, emissive: 0x2dd4bf, emissiveIntensity: 1.1 },
    glassIce: { name: "vitral gelo", color: 0x16303e, roughness: 0.2, emissive: 0x7dd3fc, emissiveIntensity: 1.2 },
    clothRed: { name: "tecido estandarte carmim", color: 0x5e1f28, roughness: 0.95 },
    clothViolet: { name: "tecido estandarte violeta", color: 0x3d2a5e, roughness: 0.95 },
    clothTeal: { name: "tecido estandarte verde", color: 0x1f4038, roughness: 0.95 },
    clothBlue: { name: "tecido estandarte azul", color: 0x27354f, roughness: 0.95 },
    clothAsh: { name: "tecido estandarte cinza", color: 0x4a4d55, roughness: 0.95 },
    crystalViolet: { name: "cristal violeta", color: 0x5b3a8c, roughness: 0.3, emissive: 0x6d28d9, emissiveIntensity: 0.85, flat: true },
    crystalIce: { name: "cristal gelo", color: 0x8fb8ca, roughness: 0.28, emissive: 0x2c5a75, emissiveIntensity: 0.7, flat: true },
    darkVoid: { name: "pedra vao escuro", color: 0x0c0e14, roughness: 1 },
    goldTrim: { name: "ferro dourado filete", color: 0xa8842c, roughness: 0.35, metalness: 0.9, emissive: 0x5a430c, emissiveIntensity: 0.35 },
  };
  const mats = {} as Record<MatId, THREE.MeshStandardMaterial>;
  for (const [id, d] of Object.entries(defs) as [MatId, (typeof defs)[MatId]][]) {
    const m = new THREE.MeshStandardMaterial({
      color: d.color,
      roughness: d.roughness,
      metalness: d.metalness ?? 0,
      emissive: d.emissive ?? 0x000000,
      emissiveIntensity: d.emissiveIntensity ?? 1,
      flatShading: d.flat ?? false,
    });
    m.name = d.name;
    m.envMapIntensity = 0.5;
    // Textura real CC0 por família: pedra, madeira, telha e reboco.
    if (textures) {
      const load = (url: string, srgb: boolean) => {
        const tex = new THREE.TextureLoader().load(url);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1.6, 1.6);
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 4;
        return tex;
      };
      const family = /pedra|stone|rocha|basalto|arenito/.test(d.name) ? [textures.stone, textures.stoneNormal]
        : /madeira|timber/.test(d.name) ? [textures.wood, textures.woodNormal]
        : /telhado|ardósia/.test(d.name) ? [textures.roof, textures.roofNormal]
        : null;
      if (family) {
        m.map = load(family[0]!, true);
        m.normalMap = load(family[1]!, false);
        m.normalScale = new THREE.Vector2(0.38, 0.38);
        // A foto é clara; a cor do material tinge para o eclipse.
        m.color.lerp(new THREE.Color(0xd8dce4), 0.3);
      }
    }
    // Fade anti-oclusão por instância (aFade): nada tampa o Kael —
    // casa, toldo, placa, torre e banca clareiam entre câmera e herói.
    // alphaHash (passada opaca, sem ordenação) em vez de transparent:
    // milhares de instâncias translúcidas ordenadas travariam o celular.
    m.alphaHash = true;
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aFade; varying float vFade;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = aFade;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vFade;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vFade;");
    };
    m.customProgramCacheKey = () => "structure-occlusion-fade";
    applySurface(m);
    mats[id] = m;
  }
  return mats;
}

interface Palette {
  stone: MatId;
  dark: MatId;
  glass: MatId;
  cloth: MatId;
  drift?: MatId; // neve/areia/cinza acumulada na base
}

const PALETTES: Record<RegionId, Palette> = {
  vila: { stone: "stoneWarm", dark: "stoneDark", glass: "glassAmber", cloth: "clothRed" },
  cemiterio: { stone: "mossStone", dark: "stoneDark", glass: "glassViolet", cloth: "clothViolet" },
  floresta: { stone: "mossStone", dark: "stoneDark", glass: "glassAmber", cloth: "clothRed" },
  catedral: { stone: "stonePale", dark: "stoneDark", glass: "glassViolet", cloth: "clothViolet" },
  estrada: { stone: "stoneMid", dark: "stoneDark", glass: "glassAmber", cloth: "clothRed" },
  charco: { stone: "mossStone", dark: "basalt", glass: "glassTeal", cloth: "clothTeal" },
  planalto: { stone: "basalt", dark: "stoneDark", glass: "glassAmber", cloth: "clothRed", drift: "ashDrift" },
  "coroa-boreal": { stone: "snowStone", dark: "stoneMid", glass: "glassIce", cloth: "clothBlue", drift: "snow" },
  "ermos-leste": { stone: "sandStone", dark: "stoneWarm", glass: "glassAmber", cloth: "clothRed", drift: "sand" },
  "costa-cinzas": { stone: "basalt", dark: "stoneDark", glass: "glassTeal", cloth: "clothAsh", drift: "ashDrift" },
  "terras-crepusculo": { stone: "twilightStone", dark: "stoneDark", glass: "glassViolet", cloth: "clothViolet" },
};

// ---------------------------------------------------------------- geometrias
type GeoId =
  | "box" | "cyl" | "cylTaper" | "cone" | "sphere" | "torus" | "arch" | "archRound"
  | "statue" | "wings" | "gargoyle" | "crypt" | "rubble" | "barrel" | "crate"
  | "fence" | "lamp" | "banner" | "pinnacle" | "buttress" | "prism" | "crystal"
  | "basaltCol" | "shipRib" | "brazier" | "obelisk" | "standingStone" | "disc"
  | "cross" | "sack" | "wellRing";

function xform(
  geo: THREE.BufferGeometry,
  x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = 1, sz = 1,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")),
    new THREE.Vector3(sx, sy, sz),
  );
  return geo.clone().applyMatrix4(m);
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  xform(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
const cy = (rTop: number, rBot: number, h: number, seg: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  xform(new THREE.CylinderGeometry(rTop, rBot, h, seg), x, y, z, rx, ry, rz);
const cn = (r: number, h: number, seg: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  xform(new THREE.ConeGeometry(r, h, seg), x, y, z, rx, ry, rz);
const sp = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  xform(new THREE.SphereGeometry(r, 10, 8), x, y, z, 0, 0, 0, sx, sy, sz);

function archShape(w: number, h: number, pointed: boolean): THREE.Shape {
  const s = new THREE.Shape();
  const spring = pointed ? h * 0.58 : h - w / 2;
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, spring);
  if (pointed) {
    s.quadraticCurveTo(-w * 0.42, h * 0.88, 0, h);
    s.quadraticCurveTo(w * 0.42, h * 0.88, w / 2, spring);
  } else {
    s.absarc(0, spring, w / 2, Math.PI, 0, true);
  }
  s.lineTo(w / 2, 0);
  s.closePath();
  return s;
}

function archFrameGeo(pointed: boolean): THREE.BufferGeometry {
  const outer = archShape(2, 3, pointed);
  const inner = archShape(1.34, 2.42, pointed);
  outer.holes.push(new THREE.Path(inner.getPoints(14)));
  const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.55, bevelEnabled: false, curveSegments: 7 });
  geo.translate(0, 0, -0.275);
  return geo;
}

function bannerGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.36, 0);
  s.lineTo(0.36, 0);
  s.lineTo(0.36, -1.35);
  s.lineTo(0, -1.08);
  s.lineTo(-0.36, -1.35);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: false });
  geo.translate(0, 0, -0.0175);
  // Ondulação do tecido assada na geometria (sem custo por quadro).
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.min(1, -y / 1.35);
    pos.setZ(i, pos.getZ(i) + Math.sin(t * 4.4 + pos.getX(i) * 2.2) * 0.07 * t);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Funde peças primitivas; normaliza indexado/não-indexado (dodecaedro etc.). */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized);
  if (!merged) throw new Error("falha ao fundir geometria de estrutura");
  return merged;
}

function buildGeometries(): Record<GeoId, THREE.BufferGeometry> {
  const statue = mergeParts([
    cn(0.58, 1.75, 9, 0, 0.875, 0), // manto
    cy(0.3, 0.42, 0.75, 9, 0, 1.95, 0), // torso
    sp(0.34, 0, 2.28, 0, 1.25, 0.62, 0.9), // ombros
    sp(0.21, 0, 2.62, 0.02), // cabeça
    cn(0.3, 0.62, 9, 0, 2.78, -0.04), // capuz
    cy(0.09, 0.11, 0.95, 7, -0.38, 1.85, 0.16, 0.5, 0, 0.35), // braço esq
    cy(0.09, 0.11, 0.95, 7, 0.38, 1.85, 0.16, 0.5, 0, -0.35), // braço dir
    bx(0.09, 1.55, 0.035, 0, 1.05, 0.42), // lâmina cravada
    bx(0.42, 0.07, 0.07, 0, 1.86, 0.42), // guarda
    sp(0.09, 0, 2.02, 0.42), // pomo
  ]) as THREE.BufferGeometry;
  const wings = mergeParts([
    bx(0.16, 1.9, 0.5, -0.62, 2.5, -0.34, 0, 0.25, 0.52),
    bx(0.14, 1.45, 0.44, -0.98, 2.05, -0.4, 0, 0.3, 0.72),
    bx(0.12, 1.0, 0.38, -1.22, 1.6, -0.44, 0, 0.35, 0.92),
    bx(0.16, 1.9, 0.5, 0.62, 2.5, -0.34, 0, -0.25, -0.52),
    bx(0.14, 1.45, 0.44, 0.98, 2.05, -0.4, 0, -0.3, -0.72),
    bx(0.12, 1.0, 0.38, 1.22, 1.6, -0.44, 0, -0.35, -0.92),
  ]) as THREE.BufferGeometry;
  const gargoyle = mergeParts([
    sp(0.34, 0, 0.42, 0, 1, 1.15, 1.25),
    sp(0.22, 0, 0.86, 0.18),
    cn(0.07, 0.34, 6, -0.16, 1.08, 0.1, 0, 0, 0.5),
    cn(0.07, 0.34, 6, 0.16, 1.08, 0.1, 0, 0, -0.5),
    bx(0.1, 0.85, 0.42, -0.42, 0.78, -0.22, 0, 0.3, 0.55),
    bx(0.1, 0.85, 0.42, 0.42, 0.78, -0.22, 0, -0.3, -0.55),
    cy(0.07, 0.09, 0.6, 6, -0.24, 0.3, 0.3, 0.7, 0, 0.2),
    cy(0.07, 0.09, 0.6, 6, 0.24, 0.3, 0.3, 0.7, 0, -0.2),
  ]) as THREE.BufferGeometry;
  const crypt = mergeParts([
    bx(1.7, 1.5, 2.4, 0, 0.75, 0),
    bx(1.95, 0.18, 2.65, 0, 1.58, 0),
    xform(new THREE.CylinderGeometry(0.98, 0.98, 2.5, 3, 1), 0, 1.95, 0, Math.PI / 2, 0, Math.PI),
    bx(0.14, 0.62, 0.14, 0, 2.85, 0.9),
    bx(0.42, 0.13, 0.13, 0, 2.92, 0.9),
    bx(0.24, 1.1, 0.24, -0.78, 0.55, 1.14),
    bx(0.24, 1.1, 0.24, 0.78, 0.55, 1.14),
  ]) as THREE.BufferGeometry;
  const rubble = mergeParts([
    xform(new THREE.DodecahedronGeometry(0.42, 0), 0, 0.26, 0, 0.4, 0.7, 0.2),
    xform(new THREE.DodecahedronGeometry(0.3, 0), 0.48, 0.18, 0.22, 1.1, 0.2, 0.6),
    xform(new THREE.DodecahedronGeometry(0.26, 0), -0.44, 0.15, 0.3, 0.2, 1.4, 0.9),
    bx(0.62, 0.3, 0.42, 0.14, 0.42, -0.3, 0.3, 0.5, 0.15),
    bx(0.5, 0.24, 0.36, -0.3, 0.12, -0.42, -0.2, 1.1, 0.3),
  ]) as THREE.BufferGeometry;
  const barrel = mergeParts([
    cy(0.3, 0.3, 0.78, 10, 0, 0.39, 0),
    xform(new THREE.TorusGeometry(0.31, 0.03, 6, 14), 0, 0.18, 0, Math.PI / 2),
    xform(new THREE.TorusGeometry(0.32, 0.03, 6, 14), 0, 0.6, 0, Math.PI / 2),
  ]) as THREE.BufferGeometry;
  const crate = mergeParts([
    bx(0.72, 0.72, 0.72, 0, 0.36, 0),
    bx(0.78, 0.1, 0.78, 0, 0.7, 0),
    bx(0.78, 0.1, 0.78, 0, 0.06, 0),
  ]) as THREE.BufferGeometry;
  const fenceParts: THREE.BufferGeometry[] = [
    bx(2.1, 0.07, 0.07, 0, 0.95, 0),
    bx(2.1, 0.07, 0.07, 0, 0.45, 0),
  ];
  for (let i = 0; i < 7; i++) {
    const fx = -0.95 + i * (1.9 / 6);
    fenceParts.push(cy(0.028, 0.028, 1.15, 6, fx, 0.575, 0));
    fenceParts.push(cn(0.06, 0.2, 6, fx, 1.25, 0));
  }
  fenceParts.push(cy(0.07, 0.09, 1.35, 7, -1.05, 0.675, 0), cy(0.07, 0.09, 1.35, 7, 1.05, 0.675, 0));
  fenceParts.push(sp(0.1, -1.05, 1.42, 0), sp(0.1, 1.05, 1.42, 0));
  const fence = mergeParts(fenceParts) as THREE.BufferGeometry;
  const lamp = mergeParts([
    cy(0.16, 0.24, 0.4, 8, 0, 0.2, 0),
    cy(0.045, 0.06, 2.7, 7, 0, 1.55, 0),
    bx(0.34, 0.08, 0.34, 0, 3.02, 0),
    cn(0.3, 0.34, 4, 0, 3.24, 0, 0, Math.PI / 4),
    cy(0.03, 0.03, 0.3, 6, 0, 2.82, 0),
  ]) as THREE.BufferGeometry;
  const pinnacle = mergeParts([
    bx(0.42, 0.5, 0.42, 0, 0.25, 0),
    cy(0.13, 0.18, 0.55, 8, 0, 0.78, 0),
    cn(0.24, 0.85, 8, 0, 1.48, 0),
    sp(0.09, 0, 1.98, 0),
  ]) as THREE.BufferGeometry;
  const buttress = mergeParts([
    bx(0.85, 1.1, 0.95, 0, 0.55, 0.1),
    bx(0.72, 1.0, 0.72, 0, 1.55, -0.02),
    bx(0.58, 0.95, 0.5, 0, 2.5, -0.13),
    bx(0.62, 0.16, 0.56, 0, 3.04, -0.13, 0.35),
  ]) as THREE.BufferGeometry;
  const prismShape = new THREE.Shape();
  prismShape.moveTo(-0.5, 0);
  prismShape.lineTo(0.5, 0);
  prismShape.lineTo(0, 0.62);
  prismShape.closePath();
  const prism = new THREE.ExtrudeGeometry(prismShape, { depth: 1, bevelEnabled: false });
  prism.translate(0, 0, -0.5);
  const brazier = mergeParts([
    cy(0.07, 0.1, 0.85, 7, 0, 0.425, 0),
    cn(0.42, 0.34, 9, 0, 1.02, 0, Math.PI),
    cy(0.3, 0.36, 0.16, 9, 0, 0.1, 0),
  ]) as THREE.BufferGeometry;
  const obelisk = mergeParts([
    bx(0.9, 0.5, 0.9, 0, 0.25, 0),
    cy(0.24, 0.4, 2.9, 4, 0, 1.95, 0, 0, Math.PI / 4),
    cn(0.34, 0.55, 4, 0, 3.68, 0, 0, Math.PI / 4),
  ]) as THREE.BufferGeometry;
  const cross = mergeParts([
    bx(0.13, 1.15, 0.13, 0, 0.575, 0),
    bx(0.62, 0.13, 0.13, 0, 0.85, 0),
  ]) as THREE.BufferGeometry;

  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    cylTaper: new THREE.CylinderGeometry(0.42, 0.5, 1, 12),
    cone: new THREE.ConeGeometry(0.5, 1, 9),
    sphere: new THREE.SphereGeometry(0.5, 10, 8),
    torus: new THREE.TorusGeometry(0.5, 0.07, 7, 20),
    arch: archFrameGeo(true),
    archRound: archFrameGeo(false),
    statue,
    wings,
    gargoyle,
    crypt,
    rubble,
    barrel,
    crate,
    fence,
    lamp,
    banner: bannerGeo(),
    pinnacle,
    buttress,
    prism,
    crystal: xform(new THREE.OctahedronGeometry(0.5, 0), 0, 0.5, 0, 0, 0, 0, 1, 2.1, 1),
    basaltCol: new THREE.CylinderGeometry(0.5, 0.56, 1, 6),
    shipRib: xform(new THREE.TorusGeometry(1, 0.09, 6, 14, Math.PI * 0.85), 0, 0, 0, 0, 0, Math.PI * 0.08),
    brazier,
    obelisk,
    standingStone: cy(0.34, 0.48, 1, 5, 0, 0.5, 0),
    disc: new THREE.CircleGeometry(0.5, 20),
    cross,
    sack: sp(0.42, 0, 0.34, 0, 1, 0.82, 1),
    wellRing: mergeParts([
      cy(0.85, 0.95, 0.75, 11, 0, 0.375, 0),
      xform(new THREE.TorusGeometry(0.82, 0.11, 7, 18), 0, 0.78, 0, Math.PI / 2),
    ]) as THREE.BufferGeometry,
  };
}

// ------------------------------------------------------------------- peças
interface Part {
  geo: GeoId;
  mat: MatId;
  x: number; // unidades do mapa
  y: number;
  h: number; // altura da origem, metros
  ry: number;
  rx: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  cast: boolean;
  tinted: boolean;
}

interface Frame {
  ox: number;
  oy: number;
  rot: number;
  scale: number;
}

interface PartOpts {
  ry?: number;
  rx?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  cast?: boolean;
  tinted?: boolean;
}

class Builder {
  parts: Part[] = [];
  rnd = mulberry32(20261228);
  constructor(public quality: number) {}

  /** Peça em coordenadas locais do frame (metros; +z = frente/sul). */
  p(f: Frame, geo: GeoId, mat: MatId, lx: number, lz: number, h: number, o: PartOpts = {}) {
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    const scale = f.scale;
    this.parts.push({
      geo,
      mat,
      x: f.ox + (lx * c + lz * s) * 40 * scale,
      y: f.oy + (-lx * s + lz * c) * 40 * scale,
      h: h * scale,
      ry: f.rot + (o.ry ?? 0),
      rx: o.rx ?? 0,
      rz: o.rz ?? 0,
      sx: (o.sx ?? 1) * scale,
      sy: (o.sy ?? 1) * scale,
      sz: (o.sz ?? 1) * scale,
      cast: o.cast ?? true,
      tinted: o.tinted ?? true,
    });
  }

  frame(x: number, y: number, rot = 0, scale = 1): Frame {
    return { ox: x, oy: y, rot, scale };
  }

  /** Sub-frame deslocado/girado a partir de outro (metros locais). */
  sub(f: Frame, lx: number, lz: number, rot = 0, scale = 1): Frame {
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    return {
      ox: f.ox + (lx * c + lz * s) * 40 * f.scale,
      oy: f.oy + (-lx * s + lz * c) * 40 * f.scale,
      rot: f.rot + rot,
      scale: f.scale * scale,
    };
  }

  box(f: Frame, mat: MatId, lx: number, lz: number, h: number, w: number, height: number, d: number, o: PartOpts = {}) {
    this.p(f, "box", mat, lx, lz, h, { ...o, sx: w, sy: height, sz: d });
  }

  drift(f: Frame, pal: Palette, lx: number, lz: number, radius: number) {
    if (!pal.drift) return;
    this.p(f, "sphere", pal.drift, lx, lz, 0.02, {
      sx: radius * 2, sy: radius * 0.42, sz: radius * 1.5, cast: false,
    });
  }

  ivy(f: Frame, lx: number, lz: number, h: number, size = 1) {
    if (this.quality === 0) return;
    this.p(f, "sphere", "moss", lx, lz, h, {
      sx: 1.1 * size, sy: 1.5 * size, sz: 0.3, cast: false,
    });
  }

  /** Coluna clássica: base, fuste com anéis, capitel. Quebrada = sem capitel. */
  column(f: Frame, lx: number, lz: number, height: number, radius: number, pal: Palette, broken = false) {
    const d = radius * 2;
    this.box(f, pal.dark, lx, lz, 0.18, d * 1.7, 0.36, d * 1.7);
    this.p(f, "cyl", pal.stone, lx, lz, 0.36 + (height - 0.36) / 2, { sx: d, sy: height - 0.36, sz: d });
    if (height > 2.4) {
      this.p(f, "torus", pal.dark, lx, lz, height * 0.38, { rx: Math.PI / 2, sx: d * 1.14, sy: d * 1.14, sz: 1.6 });
      this.p(f, "torus", pal.dark, lx, lz, height * 0.72, { rx: Math.PI / 2, sx: d * 1.1, sy: d * 1.1, sz: 1.6 });
    }
    if (broken) {
      this.box(f, pal.stone, lx + radius * 0.4, lz, height + 0.12, d * 0.8, 0.3, d * 0.8, { rz: 0.22, ry: this.rnd() });
      // Tambor caído ao lado.
      this.p(f, "cyl", pal.stone, lx + radius * 2.6, lz + 0.5, radius * 0.92, {
        rz: Math.PI / 2, ry: this.rnd() * 0.8, sx: d * 0.92, sy: 1.15, sz: d * 0.92,
      });
    } else {
      this.p(f, "cyl", pal.dark, lx, lz, height + 0.14, { sx: d * 1.45, sy: 0.28, sz: d * 1.45 });
      this.box(f, pal.dark, lx, lz, height + 0.42, d * 1.8, 0.3, d * 1.8);
    }
    this.drift(f, pal, lx + radius, lz + radius * 0.6, radius * 1.5);
  }

  /** Pilar agrupado gótico: núcleo + 4 fustes de canto + base/capitel. */
  pier(f: Frame, lx: number, lz: number, height: number, width: number, pal: Palette, pinnacle = false) {
    this.box(f, pal.dark, lx, lz, 0.25, width * 1.35, 0.5, width * 1.35);
    this.box(f, pal.stone, lx, lz, height / 2 + 0.2, width, height, width);
    const off = width * 0.52;
    for (const [cx, cz] of [[-off, -off], [off, -off], [-off, off], [off, off]] as const) {
      this.p(f, "cyl", pal.stone, lx + cx, lz + cz, height / 2 + 0.2, {
        sx: width * 0.34, sy: height, sz: width * 0.34,
      });
    }
    this.box(f, pal.dark, lx, lz, height * 0.45, width * 1.22, 0.24, width * 1.22);
    this.box(f, pal.dark, lx, lz, height + 0.32, width * 1.3, 0.34, width * 1.3);
    if (pinnacle) this.p(f, "pinnacle", pal.stone, lx, lz, height + 0.49, { sx: 1.15, sy: 1.15, sz: 1.15 });
    this.drift(f, pal, lx + width * 0.7, lz + width * 0.5, width * 0.85);
  }

  /** Rosácea: anel, vitral emissivo e raios de pedra. */
  rose(f: Frame, lx: number, lz: number, h: number, radius: number, pal: Palette) {
    this.p(f, "disc", pal.glass, lx, lz, h, {
      sx: radius * 1.92, sy: radius * 1.92, sz: 1, cast: false, tinted: false,
    });
    this.p(f, "torus", pal.dark, lx, lz, h, { sx: radius * 2, sy: radius * 2, sz: 1.5 });
    this.p(f, "torus", pal.stone, lx, lz, h, { sx: radius * 1.05, sy: radius * 1.05, sz: 1.1 });
    if (this.quality > 0) {
      for (let i = 0; i < 6; i++) {
        this.box(f, pal.dark, lx, lz + 0.02, h, 0.09, radius * 1.86, 0.07, { rz: (i * Math.PI) / 6 });
      }
    }
    this.p(f, "sphere", pal.dark, lx, lz + 0.03, h, { sx: radius * 0.34, sy: radius * 0.34, sz: 0.16 });
  }

  /** Janela ogival com vitral (ou vão escuro) sobre uma face (+z local). */
  window(f: Frame, lx: number, lz: number, h: number, w: number, height: number, pal: Palette, lit = true) {
    this.p(f, "arch", pal.dark, lx, lz, h, { sx: w / 2, sy: height / 3, sz: 0.32 });
    this.p(f, "arch", lit ? pal.glass : "darkVoid", lx, lz + 0.05, h + height * 0.04, {
      sx: (w * 0.72) / 2, sy: (height * 0.9) / 3, sz: 0.2, cast: false, tinted: false,
    });
    if (this.quality > 0 && w > 0.8) {
      this.box(f, pal.dark, lx, lz + 0.1, h + height * 0.42, 0.07, height * 0.8, 0.06);
    }
  }

  banner(f: Frame, lx: number, lz: number, h: number, pal: Palette, scale = 1) {
    this.box(f, "timber", lx, lz, h, 0.95 * scale, 0.07, 0.07);
    this.p(f, "banner", pal.cloth, lx, lz + 0.03, h - 0.04, { sx: scale, sy: scale, sz: scale });
    this.p(f, "sphere", "bronze", lx - 0.5 * scale, lz, h, { sx: 0.13, sy: 0.13, sz: 0.13 });
    this.p(f, "sphere", "bronze", lx + 0.5 * scale, lz, h, { sx: 0.13, sy: 0.13, sz: 0.13 });
  }

  lampPost(f: Frame, lx: number, lz: number, pal: Palette) {
    this.p(f, "lamp", "iron", lx, lz, 0);
    this.box(f, pal.glass, lx, lz, 2.72, 0.2, 0.3, 0.2, { cast: false, tinted: false });
  }

  brazier(f: Frame, lx: number, lz: number, pal: Palette) {
    this.p(f, "brazier", "iron", lx, lz, 0, { sx: 1.15, sy: 1.15, sz: 1.15 });
    this.p(f, "sphere", pal.glass, lx, lz, 1.28, {
      sx: 0.62, sy: 0.26, sz: 0.62, cast: false, tinted: false,
    });
  }

  statue(f: Frame, lx: number, lz: number, scale: number, pal: Palette, wings = false, plinthH = 0.9) {
    this.box(f, pal.dark, lx, lz, 0.14, 2.5 * scale, 0.28, 2.5 * scale);
    this.box(f, pal.stone, lx, lz, 0.28 + plinthH / 2, 1.55 * scale, plinthH, 1.55 * scale);
    this.box(f, pal.dark, lx, lz, 0.28 + plinthH + 0.09, 1.85 * scale, 0.18, 1.85 * scale);
    const baseH = 0.46 + plinthH;
    this.p(f, "statue", pal.stone, lx, lz, baseH, { sx: scale, sy: scale, sz: scale });
    if (wings) this.p(f, "wings", pal.dark, lx, lz, baseH, { sx: scale, sy: scale, sz: scale });
    this.drift(f, pal, lx + scale, lz + scale * 0.7, scale * 1.1);
  }

  gargoyle(f: Frame, lx: number, lz: number, h: number, pal: Palette, ry = 0) {
    if (this.quality === 0) return;
    this.p(f, "gargoyle", pal.dark, lx, lz, h, { ry, sx: 1.05, sy: 1.05, sz: 1.05 });
  }

  /** Portal ogival monumental entre dois pilares agrupados. */
  archGate(f: Frame, span: number, pierH: number, pal: Palette, opts: { rose?: boolean; banners?: boolean; broken?: boolean } = {}) {
    const pw = Math.max(1.1, span * 0.24);
    this.pier(f, -span / 2 - pw / 2, 0, pierH, pw, pal, true);
    this.pier(f, span / 2 + pw / 2, 0, pierH, pw, pal, !opts.broken);
    const archH = pierH * 0.92;
    const archW = span + pw * 1.7;
    this.p(f, "arch", pal.stone, 0, 0, pierH * 0.34, {
      sx: archW / 2, sy: archH / 3, sz: (pw * 1.05) / 0.55,
      rz: opts.broken ? 0.045 : 0,
    });
    // Filete dourado no intradorso + chave do arco.
    this.box(f, "goldTrim", 0, pw * 0.56, pierH * 0.34 + archH * 0.97, 0.34, 0.85, 0.12);
    this.p(f, "pinnacle", pal.dark, 0, 0, pierH * 0.34 + archH * 0.99, { sx: 0.9, sy: 0.9, sz: 0.9 });
    if (opts.rose) this.rose(f, 0, pw * 0.58, pierH * 0.34 + archH * 0.72, span * 0.17, pal);
    if (opts.banners) {
      this.banner(f, -span / 2 - pw / 2, pw * 0.72, pierH * 0.86, pal, 1.15);
      this.banner(f, span / 2 + pw / 2, pw * 0.72, pierH * 0.86, pal, 1.15);
    }
    // Degraus de pedra atravessando o vão.
    for (let i = 0; i < 3; i++) {
      this.box(f, i === 1 ? pal.stone : pal.dark, 0, 0, 0.05 + i * 0.02, span + pw, 0.1, 2.6 - i * 0.55);
    }
    this.brazier(f, -span / 2 - pw * 1.25, pw * 1.15, pal);
    this.brazier(f, span / 2 + pw * 1.25, pw * 1.15, pal);
  }

  /** Muro arruinado com topo irregular, contrafortes, merlões e nichos. */
  wallRun(f: Frame, length: number, height: number, pal: Palette, opts: { broken?: number; niches?: boolean; merlons?: boolean } = {}) {
    const seg = 1.7;
    const n = Math.max(2, Math.round(length / seg));
    const broken = opts.broken ?? 0.35;
    for (let i = 0; i < n; i++) {
      const lx = -length / 2 + seg * (i + 0.5);
      const edge = Math.min(i, n - 1 - i);
      const jag = 1 - broken * Math.max(0, 1 - edge / 2.2) * (0.55 + this.rnd() * 0.45);
      const h = height * (0.72 + 0.28 * jag) * (0.92 + this.rnd() * 0.14);
      this.box(f, pal.stone, lx, 0, h / 2, seg * 1.02, h, 0.85);
      this.box(f, pal.dark, lx, 0, h + 0.09, seg * 1.06, 0.18, 1.05);
      if (pal.drift === "snow") this.box(f, "snow", lx, 0, h + 0.22, seg * 0.92, 0.1, 0.9, { cast: false });
      if (opts.merlons !== false && h > height * 0.86) {
        const step = this.quality === 0 ? 1.7 : 0.85;
        for (let mx = -seg / 2 + 0.3; mx < seg / 2; mx += step) {
          if (this.rnd() < broken * 0.5) continue;
          this.box(f, pal.dark, lx + mx, 0, h + 0.42, 0.42, 0.5, 0.6);
        }
      }
      if (opts.niches && i % 2 === 0 && h > height * 0.8) {
        this.window(f, lx, 0.44, h * 0.34, 0.85, Math.min(2.1, h * 0.5), pal, this.rnd() < 0.55);
      }
      if (i % 2 === 1) {
        this.p(f, "buttress", pal.stone, lx, 0.72, 0, { sx: 1, sy: Math.min(1.5, height / 3.2), sz: 1 });
      }
      if (this.rnd() < 0.3) this.ivy(f, lx + (this.rnd() - 0.5), 0.48, h * (0.3 + this.rnd() * 0.4), 0.8 + this.rnd() * 0.7);
      if (this.rnd() < 0.22) this.p(f, "rubble", pal.dark, lx + (this.rnd() - 0.5) * 1.4, 1.15, 0, { ry: this.rnd() * 3, sx: 0.8, sy: 0.7, sz: 0.8 });
    }
    this.p(f, "pinnacle", pal.stone, -length / 2, 0, height * 0.94, { sx: 1.05, sy: 1.05, sz: 1.05 });
    this.p(f, "pinnacle", pal.stone, length / 2, 0, height * 0.94, { sx: 1.05, sy: 1.05, sz: 1.05 });
  }

  /** Torre redonda com anéis, seteiras de vitral, contrafortes e flecha. */
  tower(f: Frame, radius: number, height: number, pal: Palette, opts: { spire?: boolean; broken?: boolean; banner?: boolean } = {}) {
    const d = radius * 2;
    this.p(f, "cyl", pal.dark, 0, 0, 0.35, { sx: d * 1.18, sy: 0.7, sz: d * 1.18 });
    this.p(f, "cylTaper", pal.stone, 0, 0, height / 2 + 0.4, { sx: d, sy: height, sz: d });
    for (const t of [0.3, 0.58, 0.86]) {
      const rr = radius * (1.02 - t * 0.14);
      this.p(f, "torus", pal.dark, 0, 0, height * t + 0.4, {
        rx: Math.PI / 2, sx: rr * 2.06, sy: rr * 2.06, sz: 2.2,
      });
    }
    // Contrafortes radiais.
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const sub = this.sub(f, Math.sin(a) * radius * 0.98, Math.cos(a) * radius * 0.98, a);
      this.p(sub, "buttress", pal.stone, 0, 0.25, 0, { sx: 1.15, sy: Math.min(2.1, height / 3.4), sz: 1.15 });
    }
    // Seteiras/janelas em volta (frente e laterais acesas).
    const levels = Math.max(2, Math.floor(height / 3.4));
    for (let lv = 0; lv < levels; lv++) {
      const h = 2.1 + lv * 3.1;
      if (h > height - 0.8) break;
      for (const a of [-0.85, 0, 0.85, Math.PI]) {
        if (a === Math.PI && lv % 2 === 1) continue;
        const rr = radius * (0.99 - (h / height) * 0.13);
        const sub = this.sub(f, Math.sin(a) * rr, Math.cos(a) * rr, a);
        this.window(sub, 0, 0.03, h, 0.62, 1.5, pal, a !== Math.PI && (lv + (a === 0 ? 0 : 1)) % 2 === 0);
      }
    }
    const topH = height + 0.4;
    this.p(f, "cyl", pal.dark, 0, 0, topH + 0.16, { sx: d * 0.94, sy: 0.32, sz: d * 0.94 });
    if (opts.spire && !opts.broken) {
      this.p(f, "cone", "roofSlate", 0, 0, topH + radius * 1.25, {
        sx: d * 0.92, sy: radius * 2.5, sz: d * 0.92,
      });
      if (pal.drift === "snow") {
        this.p(f, "cone", "snow", 0, 0, topH + radius * 1.72, { sx: d * 0.58, sy: radius * 1.55, sz: d * 0.58, cast: false });
      }
      this.p(f, "sphere", "goldTrim", 0, 0, topH + radius * 2.55, { sx: 0.3, sy: 0.3, sz: 0.3 });
      this.p(f, "cross", "goldTrim", 0, 0, topH + radius * 2.62, { sx: 0.8, sy: 0.8, sz: 0.8 });
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        this.p(f, "pinnacle", pal.stone, Math.sin(a) * radius * 0.88, Math.cos(a) * radius * 0.88, topH + 0.3, { sx: 0.85, sy: 0.85, sz: 0.85 });
        this.gargoyle(f, Math.sin(a) * radius * 1.02, Math.cos(a) * radius * 1.02, topH + 0.32, pal, a);
      }
    } else {
      // Topo quebrado com merlões irregulares.
      const merlons = this.quality === 0 ? 7 : 11;
      for (let i = 0; i < merlons; i++) {
        const a = (i / merlons) * Math.PI * 2;
        if (opts.broken && a > 2.1 && a < 3.4) continue;
        const sub = this.sub(f, Math.sin(a) * radius * 0.84, Math.cos(a) * radius * 0.84, a);
        this.box(sub, pal.dark, 0, 0, topH + 0.55, 0.5, 0.55 + this.rnd() * 0.3, 0.42);
      }
      if (opts.broken) {
        this.p(f, "rubble", pal.stone, radius * 0.4, radius * 0.5, topH + 0.3, { sx: 1.3, sy: 1, sz: 1.3 });
        this.p(f, "cone", "roofSlate", radius * 1.5, radius * 0.9, 0.7, { rz: 1.25, sx: d * 0.7, sy: radius * 1.9, sz: d * 0.7 });
      }
    }
    if (opts.banner) this.banner(f, 0, radius * 1.04, Math.min(height * 0.82, height - 1.2), pal, 1.35);
    this.drift(f, pal, radius * 0.9, radius * 0.7, radius * 1.15);
    this.ivy(f, -radius * 0.72, radius * 0.72, height * 0.3, 1.3);
  }

  /** Colunata com arcos entre colunas; algumas quebradas. */
  colonnade(f: Frame, count: number, spacing: number, height: number, pal: Palette, brokenAt: number[] = []) {
    for (let i = 0; i < count; i++) {
      const lx = (i - (count - 1) / 2) * spacing;
      const broken = brokenAt.includes(i);
      this.column(f, lx, 0, broken ? height * (0.42 + this.rnd() * 0.25) : height, 0.42, pal, broken);
    }
    for (let i = 0; i < count - 1; i++) {
      if (brokenAt.includes(i) || brokenAt.includes(i + 1)) continue;
      const lx = (i - (count - 2) / 2) * spacing;
      this.p(f, "arch", pal.stone, lx, 0, height * 0.52, {
        sx: (spacing + 0.9) / 2, sy: (height * 0.62) / 3, sz: 0.85 / 0.55,
      });
      this.box(f, pal.dark, lx, 0, height + 0.72, spacing + 0.7, 0.3, 1.05);
    }
  }

  /** Baldaquino sobre altar/santuário: 4 colunas, arcos e flecha. */
  canopy(f: Frame, radius: number, height: number, pal: Palette) {
    const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [cx, cz] of corners) {
      this.column(f, cx * radius, cz * radius, height, 0.34, pal);
      this.p(f, "pinnacle", pal.dark, cx * radius, cz * radius, height + 0.55, { sx: 0.8, sy: 0.8, sz: 0.8 });
    }
    for (const rot of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const sub = this.sub(f, Math.sin(rot) * radius, Math.cos(rot) * radius, rot);
      this.p(sub, "arch", pal.stone, 0, 0, height * 0.55, {
        sx: (radius * 2 + 0.7) / 2, sy: (height * 0.58) / 3, sz: 0.7 / 0.55,
      });
    }
    this.p(f, "cone", "roofSlate", 0, 0, height + radius * 0.95, {
      ry: Math.PI / 4, sx: radius * 2.9, sy: radius * 1.9, sz: radius * 2.9,
    });
    this.p(f, "sphere", pal.glass, 0, 0, height + radius * 1.95, {
      sx: 0.42, sy: 0.42, sz: 0.42, cast: false, tinted: false,
    });
    this.brazier(f, -radius * 1.45, radius * 1.3, pal);
    this.brazier(f, radius * 1.45, radius * 1.3, pal);
  }

  /** Ponte de pedra baixa e transitável, com parapeitos e arcos laterais. */
  bridge(f: Frame, length: number, width: number, pal: Palette) {
    const segs = Math.max(5, Math.round(length / 1.6));
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const lx = (t - 0.5) * length;
      const rise = Math.sin(t * Math.PI) * 0.34;
      this.box(f, pal.stone, lx, 0, 0.1 + rise, length / segs * 1.04, 0.32, width);
      for (const side of [-1, 1]) {
        this.box(f, pal.dark, lx, side * (width / 2 - 0.14), 0.62 + rise, length / segs * 1.04, 0.72, 0.28);
        if (i % 2 === 0) this.box(f, pal.stone, lx, side * (width / 2 - 0.14), 1.14 + rise, 0.42, 0.34, 0.36);
      }
    }
    for (const side of [-1, 1]) {
      this.p(f, "archRound", pal.dark, 0, side * (width / 2 + 0.02), -0.55, {
        sx: (length * 0.62) / 2, sy: 1.5 / 3, sz: 0.5,
      });
    }
    for (const end of [-1, 1]) {
      this.pier(f, end * (length / 2 + 0.4), -width / 2 + 0.3, 1.7, 0.85, pal, true);
      this.pier(f, end * (length / 2 + 0.4), width / 2 - 0.3, 1.7, 0.85, pal, true);
      this.lampPost(f, end * (length / 2 - 0.5), width / 2 + 0.55, pal);
    }
  }

  /** Aqueduto arruinado: fileira de arcos redondos sobre pilares altos. */
  aqueduct(f: Frame, bays: number, bayW: number, height: number, pal: Palette, brokenBay = -1) {
    for (let i = 0; i <= bays; i++) {
      const lx = (i - bays / 2) * bayW;
      const broken = i === brokenBay || i === brokenBay + 1;
      this.pier(f, lx, 0, broken ? height * 0.55 : height, 1.25, pal, false);
    }
    for (let i = 0; i < bays; i++) {
      const lx = (i - (bays - 1) / 2) * bayW;
      if (i === brokenBay) {
        this.p(f, "rubble", pal.stone, lx, 1.6, 0, { sx: 2.2, sy: 1.4, sz: 2.2, ry: this.rnd() * 3 });
        this.p(f, "archRound", pal.stone, lx + bayW * 0.3, 2.6, 0.35, {
          sx: (bayW + 0.8) / 2, sy: (height * 0.5) / 3, sz: 1.4, rx: 1.15,
        });
        continue;
      }
      this.p(f, "archRound", pal.stone, lx, 0, height * 0.42, {
        sx: (bayW + 1.1) / 2, sy: (height * 0.66) / 3, sz: 1.15 / 0.55,
      });
      this.box(f, pal.dark, lx, 0, height + 0.62, bayW + 0.9, 0.42, 1.5);
      this.box(f, pal.stone, lx, 0, height + 1.05, bayW + 0.9, 0.45, 1.05);
      if (pal.drift) this.box(f, pal.drift, lx, 0, height + 1.32, bayW * 0.9, 0.1, 0.8, { cast: false });
    }
  }

  crypt(f: Frame, lx: number, lz: number, pal: Palette, ry = 0) {
    const sub = this.sub(f, lx, lz, ry);
    this.p(sub, "crypt", pal.stone, 0, 0, 0, { sx: 1.15, sy: 1.15, sz: 1.15 });
    this.p(sub, "arch", "iron", 0, 1.42, 0.06, { sx: 0.42, sy: 0.52, sz: 0.22 });
    this.window(sub, 0, 1.44, 1.95, 0.5, 0.85, pal, this.rnd() < 0.5);
    this.drift(sub, pal, 1.1, 1.2, 1.1);
    this.ivy(sub, -0.95, 1.1, 1.1, 0.9);
  }

  fenceRun(f: Frame, length: number, pal: Palette) {
    const n = Math.max(1, Math.round(length / 2.1));
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * 2.1;
      if (this.rnd() < 0.08) continue; // trecho caído
      this.p(f, "fence", "iron", lx, 0, 0, { rz: (this.rnd() - 0.5) * 0.03 });
    }
    this.box(f, pal.dark, 0, 0, 0.09, length, 0.18, 0.55);
  }

  stall(f: Frame, pal: Palette) {
    for (const [cx, cz] of [[-1.1, -0.7], [1.1, -0.7], [-1.1, 0.7], [1.1, 0.7]] as const) {
      this.p(f, "cyl", "timber", cx, cz, 1.15, { sx: 0.14, sy: 2.3, sz: 0.14 });
    }
    this.box(f, "timber", 0, 0.55, 0.85, 2.5, 0.14, 0.85);
    this.box(f, pal.dark, 0, 0.55, 0.42, 2.3, 0.72, 0.7);
    this.box(f, pal.cloth, 0, 0, 2.42, 2.85, 0.09, 1.95, { rx: 0.24 });
    this.box(f, pal.cloth, 0, 0.98, 2.12, 2.85, 0.5, 0.06);
    this.p(f, "crate", "timber", -1.55, 0.7, 0, { ry: 0.4 });
    this.p(f, "barrel", "timber", 1.6, 0.65, 0);
    this.p(f, "sack", pal.cloth, 0.7, 1.25, 0);
    this.p(f, "sphere", pal.glass, -0.8, 0.55, 1.12, { sx: 0.34, sy: 0.34, sz: 0.34, cast: false, tinted: false });
    this.lampPost(f, 1.85, 1.1, pal);
  }

  /** Loja identificável: balcão/vitrine, toldo, placa luminosa e
   *  mercadoria própria — mercador (caixas/ouro), ferreiro (bigorna/
   *  brasas) e poções (frascos brilhantes na prateleira). */
  shop(f: Frame, pal: Palette, kind: ShopKind) {
    const cloth: MatId = kind === "mercador" ? pal.cloth : kind === "ferreiro" ? "clothAsh" : "clothTeal";
    const signGlass: MatId = kind === "pocoes" ? "glassTeal" : "glassAmber";
    for (const [cx, cz] of [[-1.5, -0.9], [1.5, -0.9], [-1.5, 0.9], [1.5, 0.9]] as const) {
      this.p(f, "cyl", "timber", cx, cz, 1.5, { sx: 0.18, sy: 3.0, sz: 0.18 });
    }
    // Balcão com vitrine de vidro e prateleira ao fundo.
    this.box(f, "timber", 0, 0.75, 0.55, 3.4, 1.1, 0.9);
    this.box(f, pal.glass, 0, 1.22, 1.05, 3.1, 0.75, 0.06, { cast: false, tinted: false });
    this.box(f, "timber", 0, 0.75, 1.14, 3.55, 0.1, 1.05);
    this.box(f, "timber", 0, -0.85, 1.15, 3.2, 0.1, 0.55);
    this.box(f, "timber", 0, -0.85, 1.85, 3.2, 0.1, 0.55);
    // Toldo inclinado + faixa frontal.
    this.box(f, cloth, 0, 0.1, 3.15, 3.9, 0.1, 2.7, { rx: 0.26 });
    this.box(f, cloth, 0, 1.32, 2.78, 3.9, 0.62, 0.07);
    // Placa luminosa pendurada no poste lateral, virada para a praça.
    this.p(f, "cyl", "iron", 2.15, 1.15, 1.9, { sx: 0.13, sy: 3.8, sz: 0.13 });
    this.box(f, "iron", 1.72, 1.15, 3.62, 0.95, 0.09, 0.09);
    this.box(f, "timber", 1.45, 1.15, 3.05, 1.35, 0.85, 0.1);
    this.box(f, signGlass, 1.45, 1.22, 3.05, 1.08, 0.58, 0.05, { cast: false, tinted: false });
    this.p(f, "sphere", signGlass, 2.15, 1.15, 3.95, { sx: 0.24, sy: 0.24, sz: 0.24, cast: false, tinted: false });
    if (kind === "mercador") {
      this.p(f, "crate", "timber", -2.1, 0.9, 0, { ry: 0.4 });
      this.p(f, "crate", "timber", -2.0, 0.85, 0.78, { ry: -0.2, sx: 0.8, sy: 0.8, sz: 0.8 });
      this.p(f, "barrel", "timber", 2.05, 0.2, 0);
      this.p(f, "sack", pal.cloth, -0.9, 1.45, 0);
      this.box(f, "goldTrim", 0.55, 0.75, 1.28, 0.55, 0.16, 0.4, { tinted: false });
      this.p(f, "sphere", "goldTrim", -0.45, 0.75, 1.32, { sx: 0.3, sy: 0.2, sz: 0.3, tinted: false });
    } else if (kind === "ferreiro") {
      this.box(f, "iron", -1.9, 1.05, 0.42, 1.05, 0.84, 0.55);
      this.box(f, "iron", -1.9, 1.05, 0.95, 1.35, 0.22, 0.4);
      this.box(f, "glassAmber", 1.85, 0.75, 0.62, 0.95, 0.5, 0.95, { cast: false, tinted: false });
      this.box(f, pal.dark, 1.85, 0.75, 0.3, 1.25, 0.6, 1.25);
      this.p(f, "barrel", "timber", 2.15, -0.35, 0);
      this.p(f, "disc", "glassTeal", 2.15, -0.35, 0.92, { rx: -Math.PI / 2, sx: 0.72, sy: 0.72, sz: 1, cast: false, tinted: false });
      for (const lx of [-0.9, 0, 0.9]) {
        this.box(f, "iron", lx, -0.85, 1.45, 0.12, 0.62, 0.3);
      }
    } else {
      for (const shelfH of [1.32, 2.02]) {
        for (let i = 0; i < 5; i++) {
          const glass: MatId = i % 2 === 0 ? "glassTeal" : "glassViolet";
          this.p(f, "cyl", glass, -1.25 + i * 0.62, -0.85, shelfH + 0.22, {
            sx: 0.3, sy: 0.44, sz: 0.3, cast: false, tinted: false,
          });
          this.p(f, "sphere", glass, -1.25 + i * 0.62, -0.85, shelfH + 0.5, {
            sx: 0.2, sy: 0.2, sz: 0.2, cast: false, tinted: false,
          });
        }
      }
      for (let i = 0; i < 3; i++) {
        this.p(f, "sphere", i === 1 ? "glassViolet" : "glassTeal", -0.7 + i * 0.7, 0.75, 1.38, {
          sx: 0.34, sy: 0.4, sz: 0.34, cast: false, tinted: false,
        });
      }
      this.p(f, "crate", "timber", 2.05, 0.65, 0, { ry: 0.3 });
    }
    this.lampPost(f, -2.05, 1.35, pal);
  }

  well(f: Frame, pal: Palette) {
    this.p(f, "wellRing", pal.dark, 0, 0, 0);
    this.p(f, "disc", "darkVoid", 0, 0, 0.72, { rx: -Math.PI / 2, sx: 1.5, sy: 1.5, sz: 1, cast: false });
    for (const side of [-1, 1]) this.p(f, "cyl", "timber", side * 0.95, 0, 1.35, { sx: 0.15, sy: 2.7, sz: 0.15 });
    this.p(f, "prism", "roofSlate", 0, 0, 2.62, { sx: 2.7, sy: 1.15, sz: 2.1 });
    this.p(f, "cyl", "timber", 0, 0, 2.28, { rz: Math.PI / 2, sx: 0.13, sy: 1.9, sz: 0.13 });
    this.p(f, "barrel", "timber", 0, 0, 1.55, { sx: 0.62, sy: 0.62, sz: 0.62 });
    this.brazier(f, 1.7, 1.1, pal);
  }

  crystals(f: Frame, lx: number, lz: number, mat: MatId, scale = 1) {
    const n = this.quality === 0 ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.rnd();
      const dist = i === 0 ? 0 : 0.55 + this.rnd() * 0.5;
      const s = scale * (i === 0 ? 1.5 : 0.65 + this.rnd() * 0.6);
      this.p(f, "crystal", mat, lx + Math.cos(a) * dist, lz + Math.sin(a) * dist, 0, {
        ry: a, rz: (this.rnd() - 0.5) * 0.42, sx: s, sy: s, sz: s, tinted: false,
      });
    }
  }

  basaltCluster(f: Frame, lx: number, lz: number, scale = 1) {
    const n = this.quality === 0 ? 5 : 8;
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const dist = this.rnd() * 1.5;
      const h = (1.1 + this.rnd() * 2.6) * scale;
      this.p(f, "basaltCol", "basalt", lx + Math.cos(a) * dist, lz + Math.sin(a) * dist, h / 2, {
        ry: this.rnd() * 3, rz: (this.rnd() - 0.5) * 0.09, sx: 0.85 * scale, sy: h, sz: 0.85 * scale,
      });
    }
  }

  standingStones(f: Frame, radius: number, count: number, pal: Palette) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (i === count - 1) continue; // entrada sul
      const h = 2.1 + this.rnd() * 1.3;
      this.p(f, "standingStone", pal.stone, Math.sin(a) * radius, Math.cos(a) * radius, 0, {
        ry: a + (this.rnd() - 0.5) * 0.4, rz: (this.rnd() - 0.5) * 0.13,
        sx: 1.5, sy: h, sz: 0.85,
      });
      if (pal.drift) this.drift(f, pal, Math.sin(a) * radius + 0.7, Math.cos(a) * radius + 0.5, 1.2);
    }
    this.box(f, pal.dark, 0, 0, 0.42, 2.1, 0.84, 1.25);
    this.p(f, "cross", pal.stone, 0, -0.2, 0.84, { sx: 1.1, sy: 1.1, sz: 1.1 });
    this.brazier(f, -1.9, 1.3, pal);
    this.brazier(f, 1.9, 1.3, pal);
  }
}

// ------------------------------------------------------------- marcos do mapa
function placeLandmarks(b: Builder) {
  const P = PALETTES;

  // ---- Vila em Ruínas: igreja arruinada ao norte da praça + mercado.
  {
    const pal = P.vila;
    const f = b.frame(540, 1560);
    // Nave: paredes laterais, fachada sul com rosácea e porta ogival.
    b.wallRun(b.sub(f, -3.4, 0, Math.PI / 2), 6.4, 6.0, pal, { broken: 0.5, niches: true });
    b.wallRun(b.sub(f, 3.4, 0, -Math.PI / 2), 6.4, 6.8, pal, { broken: 0.3, niches: true });
    b.wallRun(b.sub(f, 0, -3.2), 6.8, 7.3, pal, { broken: 0.25, niches: false });
    const facade = b.sub(f, 0, 3.2);
    b.box(facade, pal.stone, -2.35, 0, 2.9, 2.1, 5.8, 0.85);
    b.box(facade, pal.stone, 2.35, 0, 2.9, 2.1, 5.8, 0.85);
    b.box(facade, pal.stone, 0, 0, 5.15, 2.7, 1.5, 0.85);
    b.p(facade, "prism", pal.dark, 0, 0, 5.9, { sx: 7.4, sy: 2.6, sz: 1.05 });
    b.rose(facade, 0, 0.48, 4.55, 1.05, pal);
    b.p(facade, "arch", "iron", 0, 0.3, 0.05, { sx: 0.95, sy: 1.45, sz: 0.5 });
    b.window(facade, -2.35, 0.46, 2.2, 0.95, 2.3, pal);
    b.window(facade, 2.35, 0.46, 2.2, 0.95, 2.3, pal, false);
    b.banner(facade, -1.45, 0.55, 3.6, pal, 1.1);
    b.banner(facade, 1.45, 0.55, 3.6, pal, 1.1);
    b.statue(b.sub(f, -4.6, 4.3), 0, 0, 1.05, pal, true);
    b.statue(b.sub(f, 4.6, 4.3), 0, 0, 1.05, pal, true);
    // Telhado parcialmente caído sobre a nave.
    b.p(f, "prism", "roofSlate", 0, -1.7, 5.55, { sx: 7.5, sy: 2.4, sz: 3.4 });
    b.box(f, "roofSlate", 1.6, 1.9, 4.4, 3.6, 0.16, 2.9, { rx: 0.5, rz: 0.18 });
    b.p(f, "rubble", pal.dark, 0.6, 2.2, 0.1, { sx: 1.8, sy: 1.1, sz: 1.8 });
    // Torre sineira quebrada no canto sudoeste.
    b.tower(b.sub(f, -4.9, 2.6), 1.9, 12.5, pal, { broken: true, banner: true });
    b.tower(b.sub(f, 4.9, -3.4), 1.55, 10, pal, { spire: true });
    // Praça: mercado, poço, lampiões e estandartes ao redor da estátua.
    for (const shop of CITY_SHOPS.filter((entry) => entry.town === "Vila em Ruínas")) {
      b.shop(b.frame(shop.x, shop.y, shop.angle), pal, shop.kind);
    }
    b.well(b.frame(465, 1925), pal);
    for (const [lx, ly] of [[565, 1960], [735, 1960]] as const) {
      b.lampPost(b.frame(lx, ly), 0, 0, pal);
    }
    b.banner(b.frame(558, 2205), 0, 0, 3.1, pal, 1.25);
    b.banner(b.frame(742, 2205), 0, 0, 3.1, pal, 1.25);
    b.p(b.frame(558, 2205), "cyl", "timber", 0, 0, 1.9, { sx: 0.16, sy: 3.8, sz: 0.16 });
    b.p(b.frame(742, 2205), "cyl", "timber", 0, 0, 1.9, { sx: 0.16, sy: 3.8, sz: 0.16 });
    b.fenceRun(b.frame(330, 1900, 0), 7.5, pal);
    b.fenceRun(b.frame(1010, 1960, Math.PI / 2), 6.5, pal);
  }

  // ---- Estrada sul: portal ogival entre vila e cemitério.
  b.archGate(b.frame(1700, 2060, Math.PI / 2), 5.2, 6.4, P.estrada, { rose: true, banners: true });
  b.statue(b.frame(1590, 1930, 0.5), 0, 0, 0.95, P.estrada, false);
  b.statue(b.frame(1815, 2190, -2.6), 0, 0, 0.95, P.estrada, false);

  // ---- Cemitério: portaria, criptas, cerca de ferro, anjos e obeliscos.
  {
    const pal = P.cemiterio;
    b.archGate(b.frame(2850, 1900), 4.6, 6.0, pal, { banners: true });
    b.fenceRun(b.frame(2580, 1900), 9.5, pal);
    b.fenceRun(b.frame(3120, 1900), 9.5, pal);
    // Fileira de criptas ao norte e a leste.
    for (let i = 0; i < 5; i++) b.crypt(b.frame(1980 + i * 165, 1515), 0, 0, pal);
    for (const cy of [1600, 1760, 2080, 2240]) b.crypt(b.frame(3465, cy), 0, 0, pal, -Math.PI / 2); // vão na trilha do charco
    // Pórtico do mausoléu (colunas + frontão + flecha).
    const mp = b.frame(3050, 1745);
    for (const cx of [-2.6, -0.9, 0.9, 2.6]) b.column(mp, cx, 0, 3.6, 0.34, pal);
    b.box(mp, pal.dark, 0, 0, 4.35, 6.6, 0.42, 1.15);
    b.p(mp, "prism", pal.stone, 0, 0, 4.56, { sx: 6.8, sy: 1.7, sz: 1.2 });
    b.rose(mp, 0, 0.62, 4.95, 0.52, pal);
    b.p(mp, "pinnacle", pal.stone, -3.1, 0, 4.5, { sx: 1.1, sy: 1.1, sz: 1.1 });
    b.p(mp, "pinnacle", pal.stone, 3.1, 0, 4.5, { sx: 1.1, sy: 1.1, sz: 1.1 });
    b.brazier(mp, -3.6, 1.2, pal);
    b.brazier(mp, 3.6, 1.2, pal);
    // Anjos de pedra e cluster de obeliscos.
    b.statue(b.frame(2480, 1700, 0.4), 0, 0, 1.15, pal, true, 1.2);
    b.statue(b.frame(3230, 2280, -0.7), 0, 0, 1.15, pal, true, 1.2);
    b.statue(b.frame(2150, 2320, 0.2), 0, 0, 1.0, pal, true);
    const ob = b.frame(1920, 1600);
    b.p(ob, "obelisk", pal.stone, 0, 0, 0, { sx: 1.5, sy: 1.9, sz: 1.5 });
    b.p(ob, "obelisk", pal.dark, 2.2, 0.8, 0, { sx: 1, sy: 1.25, sz: 1, rz: 0.05 });
    b.p(ob, "obelisk", pal.stone, -2.1, 1.0, 0, { sx: 0.85, sy: 1.0, sz: 0.85, rz: -0.16 });
    b.colonnade(b.frame(2280, 1520), 5, 3.4, 5.2, pal, [1, 3]);
  }

  // ---- Catedral do Eclipse: flechas gêmeas, arcadas da nave, contrafortes
  //      voadores, baldaquino do altar e guardiões do portão.
  {
    const pal = P.catedral;
    b.tower(b.frame(2320, 150), 2.05, 14.5, pal, { spire: true, banner: true });
    b.tower(b.frame(3380, 150), 2.05, 14.5, pal, { spire: true, banner: true });
    // Arcadas longitudinais entre os pilares da nave.
    for (const px of [2350, 3350]) {
      for (const [y1, y2] of [[380, 640], [640, 900], [900, 1120]] as const) {
        const midY = (y1 + y2) / 2;
        const spanM = (y2 - y1) / 40;
        const f = b.frame(px, midY, Math.PI / 2);
        b.p(f, "arch", pal.stone, 0, 0, 3.4, {
          sx: (spanM + 1.1) / 2, sy: 4.6 / 3, sz: 1.0 / 0.55,
        });
        b.box(f, pal.dark, 0, 0, 8.15, spanM + 0.8, 0.34, 1.2);
      }
    }
    // Contrafortes voadores externos (oeste e leste).
    for (const [wallX, dir] of [[2000, -1], [3500, 1]] as const) {
      for (const py of [380, 640, 900, 1120]) {
        const pierX = wallX + dir * 150;
        b.pier(b.frame(pierX, py), 0, 0, 6.8, 1.15, pal, true);
        const f = b.frame((wallX + pierX) / 2, py, dir > 0 ? Math.PI / 2 : -Math.PI / 2);
        b.box(f, pal.stone, 0, 0, 6.1, 4.6, 0.42, 0.62, { rz: 0.42 });
        b.box(f, pal.dark, 0, 0, 5.55, 4.2, 0.3, 0.5, { rz: 0.42 });
      }
    }
    // Baldaquino monumental sobre o altar do coração.
    b.canopy(b.frame(2850, 300), 3.9, 6.4, pal);
    b.statue(b.frame(2590, 330, 0.35), 0, 0, 1.25, pal, true, 1.3);
    b.statue(b.frame(3110, 330, -0.35), 0, 0, 1.25, pal, true, 1.3);
    // Guardiões e braseiros na aproximação do portão.
    b.statue(b.frame(2705, 1445, 0.25), 0, 0, 1.35, pal, true, 1.4);
    b.statue(b.frame(2995, 1445, -0.25), 0, 0, 1.35, pal, true, 1.4);
    b.archGate(b.frame(2850, 1560), 5.4, 7.0, pal, { rose: true, banners: true });
    // Rosácea livre no pátio oeste + colunata quebrada.
    b.colonnade(b.frame(2280, 1080, Math.PI / 2), 4, 3.6, 6.0, pal, [2]);
    b.crypt(b.frame(3300, 1080), 0, 0, pal, Math.PI / 2);
    b.crypt(b.frame(3300, 930), 0, 0, pal, Math.PI / 2);
  }

  // ---- Floresta Morta: anel do prisioneiro, círculo de pedras, capela.
  {
    const pal = P.floresta;
    const ring = b.frame(1520, 540);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      if (i === 6 || i === 7) continue; // entrada oeste/sudoeste
      const broken = i % 3 === 1;
      b.column(ring, Math.sin(a) * 4.9, Math.cos(a) * 4.9, broken ? 2.6 : 5.4, 0.42, pal, broken);
    }
    b.archGate(b.frame(1520, 330), 4.4, 6.2, pal, { banners: true, broken: true });
    b.standingStones(b.frame(430, 430), 4.6, 9, pal);
    const chapel = b.frame(545, 905, 0.35);
    b.wallRun(b.sub(chapel, -2.8, 0, Math.PI / 2), 5.6, 4.0, pal, { broken: 0.65, niches: true });
    b.wallRun(b.sub(chapel, 2.8, 0, -Math.PI / 2), 5.6, 3.4, pal, { broken: 0.8, niches: true });
    b.wallRun(b.sub(chapel, 0, -2.8), 5.6, 4.4, pal, { broken: 0.45 });
    b.tower(b.sub(chapel, -3.9, 2.4), 1.3, 7.8, pal, { broken: true });
    b.statue(b.sub(chapel, 0, 0.4), 0, 0, 0.95, pal, true);
    b.colonnade(b.frame(1050, 300, 0.2), 5, 3.5, 5.6, pal, [0, 3]);
  }

  // ---- Charco das Lamentações: capela afundada, passarela, ponte, lanternas.
  {
    const pal = P.charco;
    const chapel = b.frame(3935, 640, -0.18);
    b.wallRun(b.sub(chapel, -3.0, 0, Math.PI / 2), 6.0, 4.2, pal, { broken: 0.55, niches: true });
    b.wallRun(b.sub(chapel, 3.0, 0, -Math.PI / 2), 6.0, 3.6, pal, { broken: 0.7, niches: true });
    b.wallRun(b.sub(chapel, 0, 3.0), 6.0, 4.8, pal, { broken: 0.4, niches: true });
    const tilted = b.sub(chapel, -4.2, -2.6);
    b.tower(tilted, 1.45, 9.0, pal, { broken: true, banner: true });
    b.statue(b.sub(chapel, 0, -0.6), 0, 0, 1.0, pal, true);
    // Ponte sobre a poça grande da trilha.
    b.bridge(b.frame(3895, 1735, -0.72), 11, 3.4, pal);
    // Passarela de tábuas ao longo da trilha do charco.
    const walk: [number, number][] = [[3650, 1840], [3920, 1600], [4140, 1240], [4200, 900], [4100, 560]];
    for (let i = 1; i < walk.length; i++) {
      const [ax, ay] = walk[i - 1] as [number, number];
      const [bx2, by2] = walk[i] as [number, number];
      const len = Math.hypot(bx2 - ax, by2 - ay);
      const steps = Math.floor(len / 34);
      const ang = Math.atan2(bx2 - ax, by2 - ay);
      for (let sIdx = 0; sIdx < steps; sIdx++) {
        const t = (sIdx + 0.5) / steps;
        const px = ax + (bx2 - ax) * t;
        const py = ay + (by2 - ay) * t;
        const f = b.frame(px, py, ang);
        b.box(f, "timber", (b.rnd() - 0.5) * 0.14, 0, 0.07, 2.5, 0.13, 0.72, { ry: (b.rnd() - 0.5) * 0.07 });
        if (sIdx % 7 === 3) b.lampPost(f, 1.65, 0, pal);
      }
    }
    b.standingStones(b.frame(4020, 2620), 4.2, 8, pal);
  }

  // ---- Planalto dos Exilados: torre de vigia, muralha do forte, ponte.
  {
    const pal = P.planalto;
    b.tower(b.frame(2430, 2745), 1.9, 12.5, pal, { spire: true, banner: true });
    b.wallRun(b.frame(2050, 2720, 0.12), 13, 5.4, pal, { broken: 0.45, niches: true });
    b.wallRun(b.frame(2820, 2735, -0.1), 11, 5.0, pal, { broken: 0.6, niches: true });
    b.archGate(b.frame(2430, 2905, Math.PI / 2), 4.8, 6.2, pal, { banners: true });
    b.bridge(b.frame(2450, 2915, Math.PI / 2), 10, 3.6, pal);
    b.statue(b.frame(1500, 2720, 0.3), 0, 0, 1.1, pal, false, 1.2);
    b.colonnade(b.frame(3200, 2760, -0.15), 5, 3.6, 5.8, pal, [2, 4]);
  }

  // ---- Cidades: portal, torre de menagem, arco da estátua, mercado.
  const towns: { x: number; y: number; region: RegionId }[] = [
    { x: 2240, y: 4920, region: "costa-cinzas" },
    { x: 7040, y: 760, region: "coroa-boreal" },
    { x: 7660, y: 5660, region: "terras-crepusculo" },
  ];
  for (const town of towns) {
    const pal = P[town.region];
    b.archGate(b.frame(town.x, town.y + 850), 7.6, 9.6, pal, { rose: true, banners: true });
    b.wallRun(b.frame(town.x - 580, town.y + 850), 14.5, 6.4, pal, { broken: 0.3, niches: true });
    b.wallRun(b.frame(town.x + 580, town.y + 850), 14.5, 6.4, pal, { broken: 0.3, niches: true });
    b.tower(b.frame(town.x - 880, town.y - 620), 2.6, 17.5, pal, { spire: true, banner: true });
    b.tower(b.frame(town.x + 860, town.y - 490), 1.9, 12.5, pal, { broken: town.region !== "coroa-boreal" });
    // Arco de fundo atrás da estátua da praça.
    const backdrop = b.frame(town.x, town.y - 140);
    b.p(backdrop, "arch", pal.stone, 0, 0, 0.4, { sx: 3.6, sy: 3.4, sz: 2.0 });
    b.rose(backdrop, 0, 0.6, 8.0, 1.3, pal);
    b.p(backdrop, "pinnacle", pal.dark, 0, 0, 10.4, { sx: 1.5, sy: 1.5, sz: 1.5 });
    // Lojas identificáveis nos cantos da praça + banca de mercado no
    // quarto canto; poço e cercas dos quintais completam os quarteirões.
    const townName = town.region === "costa-cinzas" ? "Porto das Cinzas"
      : town.region === "coroa-boreal" ? "Coroa Boreal" : "Cidade do Crepúsculo";
    for (const shop of CITY_SHOPS.filter((entry) => entry.town === townName)) {
      b.shop(b.frame(shop.x, shop.y, shop.angle), pal, shop.kind);
    }
    b.stall(b.frame(town.x + 360, town.y + 330, -Math.PI * 0.75), pal);
    b.well(b.frame(town.x - 350, town.y + 120), pal);
    b.fenceRun(b.frame(town.x - 570, town.y - 320, Math.PI / 2), 11, pal);
    b.fenceRun(b.frame(town.x + 600, town.y - 300, Math.PI / 2), 11, pal);
  }

  // ---- Coroa Boreal: portal de gelo do mercador, cristais, torre nevada.
  {
    const pal = P["coroa-boreal"];
    b.archGate(b.frame(5780, 585, -0.35), 5.4, 7.4, pal, { rose: true, banners: true });
    b.crystals(b.frame(5600, 470), 0, 0, "crystalIce", 1.7);
    b.crystals(b.frame(5960, 720), 0, 0, "crystalIce", 1.25);
    b.tower(b.frame(8450, 880), 1.85, 12.5, pal, { spire: true, banner: true });
    b.colonnade(b.frame(6600, 420, 0.1), 6, 3.7, 6.2, pal, [1, 4]);
    b.standingStones(b.frame(9200, 1250), 4.8, 9, pal);
    b.statue(b.frame(5050, 1050, 0.6), 0, 0, 1.2, pal, true, 1.3);
  }

  // ---- Ermos do Leste: aqueduto monumental e templo de pilonos.
  {
    const pal = P["ermos-leste"];
    b.aqueduct(b.frame(6600, 2330, 0.04), 8, 4.1, 8.6, pal, 5);
    const temple = b.frame(8900, 2330);
    for (const side of [-1, 1]) {
      const sub = b.sub(temple, side * 3.1, 0);
      b.p(sub, "cylTaper", pal.stone, 0, 0, 4.6, { ry: Math.PI / 4, sx: 3.4, sy: 9.2, sz: 2.2 });
      b.box(sub, pal.dark, 0, 0, 9.45, 2.9, 0.5, 2.0);
      b.p(sub, "pinnacle", pal.dark, 0, 0, 9.7, { sx: 1.2, sy: 1.2, sz: 1.2 });
      b.window(sub, 0, 1.12, 3.4, 0.8, 2.6, pal);
      b.banner(sub, 0, 1.3, 7.6, pal, 1.3);
    }
    b.box(temple, pal.dark, 0, 0, 8.9, 9.4, 0.65, 1.9);
    b.rose(temple, 0, 1.0, 8.9, 0.85, pal);
    b.colonnade(b.sub(temple, 0, -4.6), 5, 3.3, 5.6, pal, [2]);
    b.statue(b.sub(temple, -5.6, 3.4, 0.4), 0, 0, 1.2, pal, false, 1.3);
    b.statue(b.sub(temple, 5.6, 3.4, -0.4), 0, 0, 1.2, pal, false, 1.3);
    b.tower(b.frame(5050, 2150), 1.7, 11, pal, { broken: true, banner: true });
  }

  // ---- Costa das Cinzas: farol quebrado, basalto, naufrágio, píer.
  {
    const pal = P["costa-cinzas"];
    b.tower(b.frame(1480, 4580), 1.95, 13.5, pal, { broken: true, banner: true });
    b.p(b.frame(1480, 4580), "sphere", pal.glass, 0, 0, 13.2, {
      sx: 0.85, sy: 0.85, sz: 0.85, cast: false, tinted: false,
    });
    b.basaltCluster(b.frame(3450, 6380), 0, 0, 1.35);
    b.basaltCluster(b.frame(1150, 5650), 0, 0, 1.0);
    const wreck = b.frame(880, 5420, 0.7);
    for (let i = 0; i < 6; i++) {
      b.p(wreck, "shipRib", "timber", (i - 2.5) * 1.35, 0, 0.1, {
        sx: 2.5 - Math.abs(i - 2.5) * 0.28, sy: 2.5 - Math.abs(i - 2.5) * 0.28, sz: 1.4,
        rz: (b.rnd() - 0.5) * 0.12,
      });
    }
    b.box(wreck, "timber", 0, 0, 0.32, 8.6, 0.34, 0.5, { rz: 0.05 });
    b.p(wreck, "cyl", "timber", -1.4, 0, 2.6, { rz: 0.22, sx: 0.24, sy: 5.6, sz: 0.24 });
    b.banner(wreck, -2.35, 0.2, 4.6, pal, 1.2);
    b.colonnade(b.frame(3050, 6100, 0.25), 5, 3.6, 5.8, pal, [0, 2]);
    b.archGate(b.frame(3900, 5980, -0.6), 5.0, 6.6, pal, { banners: true, broken: true });
  }

  // ---- Terras do Crepúsculo: observatório, arco rúnico, cristais.
  {
    const pal = P["terras-crepusculo"];
    const obs = b.frame(8200, 4120);
    b.tower(obs, 2.1, 13, pal, { spire: true, banner: true });
    b.rose(obs, 0, 2.02, 10.6, 1.15, pal);
    b.crystals(b.frame(7950, 4320), 0, 0, "crystalViolet", 1.5);
    b.crystals(b.frame(8480, 3980), 0, 0, "crystalViolet", 1.1);
    b.archGate(b.frame(6720, 4520, 0.55), 5.6, 7.6, pal, { rose: true, banners: true });
    b.colonnade(b.frame(5450, 3950, -0.2), 6, 3.7, 6.4, pal, [2, 5]);
    b.standingStones(b.frame(9250, 5050), 4.6, 9, pal);
    b.tower(b.frame(5050, 6050), 1.7, 11.5, pal, { broken: true, banner: true });
  }

  // ---- Cripta do Arquiteto: dungeon de salas/corredores (tileset coeso,
  //      variações inteiro/quebrado, luz só de tochas e vitrais).
  {
    const pal = P["terras-crepusculo"];
    const cx = 5900, cy = 4550;
    // Paredes externas e internas alinhadas à colisão de world.ts.
    const wall = (x: number, y: number, lenM: number, rot: number, h = 5.6, broken = 0.18) =>
      b.wallRun(b.frame(x, y, rot), lenM, h, pal, { broken, niches: true });
    wall(cx, 4170, 24.5, 0, 6.2, 0.12);
    wall(5410, cy, 19, Math.PI / 2, 6.2, 0.15);
    wall(6390, cy, 19, Math.PI / 2, 6.2, 0.15);
    wall(5610, 4930, 10, 0, 6.2, 0.1);
    wall(6190, 4930, 10, 0, 6.2, 0.1);
    wall(5580, 4550, 8.5, 0, 5.2, 0.22);
    wall(6220, 4550, 8.5, 0, 5.2, 0.22);
    wall(5750, 4235, 3.4, Math.PI / 2, 5.2, 0.3);
    wall(5750, 4500, 2.6, Math.PI / 2, 5.2, 0.3);
    wall(6050, 4235, 3.4, Math.PI / 2, 5.2, 0.3);
    wall(6050, 4500, 2.6, Math.PI / 2, 5.2, 0.3);
    wall(5650, 4615, 3.4, Math.PI / 2, 5.2, 0.28);
    wall(5650, 4875, 2.8, Math.PI / 2, 5.2, 0.28);
    wall(6150, 4615, 3.4, Math.PI / 2, 5.2, 0.28);
    wall(6150, 4875, 2.8, Math.PI / 2, 5.2, 0.28);
    // Entrada marcante: portal ogival, torres gêmeas, estandartes.
    b.archGate(b.frame(cx, 4995), 5.2, 7.4, pal, { rose: true, banners: true });
    b.tower(b.frame(5720, 4930), 1.55, 10.5, pal, { spire: true, banner: true });
    b.tower(b.frame(6080, 4930), 1.55, 10.5, pal, { spire: true, banner: true });
    b.statue(b.frame(cx - 215, 5035, 0.3), 0, 0, 1.2, pal, true, 1.25);
    b.statue(b.frame(cx + 215, 5035, -0.3), 0, 0, 1.2, pal, true, 1.25);
    // Portas internas em arco (vãos largos, sem bloquear o corredor).
    for (const [x, y, rot] of [[5900, 4550, 0], [5750, 4375, Math.PI / 2], [6050, 4375, Math.PI / 2], [5650, 4750, Math.PI / 2], [6150, 4750, Math.PI / 2]] as const) {
      const f = b.frame(x, y, rot);
      b.p(f, "arch", pal.stone, 0, 0, 1.15, { sx: 2.15, sy: 1.75, sz: 1.35 });
      b.box(f, "goldTrim", 0, 0.42, 4.55, 0.3, 0.7, 0.1);
    }
    // Salas com identidade: criptas a oeste, capela a leste, santuário norte.
    for (const y of [4660, 4840]) b.crypt(b.frame(5505, y), 0, 0, pal, Math.PI / 2);
    for (const y of [4660, 4840]) b.crypt(b.frame(6295, y), 0, 0, pal, -Math.PI / 2);
    b.canopy(b.frame(cx, 4315), 2.7, 5.6, pal);
    b.statue(b.frame(5580, 4300, 0.4), 0, 0, 1.1, pal, true);
    b.statue(b.frame(6220, 4300, -0.4), 0, 0, 1.1, pal, true);
    b.colonnade(b.frame(cx, 4740), 4, 3.4, 5.2, pal, [1]);
    for (const [x, y] of [[5530, 4740], [6270, 4740], [5900, 4550], [5580, 4360], [6220, 4360]] as const) {
      b.brazier(b.frame(x, y), 0, 0, pal);
    }
    b.crystals(b.frame(cx - 150, 4245), 0, 0, "crystalViolet", 1.25);
    b.crystals(b.frame(cx + 150, 4245), 0, 0, "crystalViolet", 1.25);
  }

  // ---- Santuários das fronteiras: baldaquino + anjos.
  const shrines: { x: number; y: number; region: RegionId }[] = [
    { x: 8400, y: 1320, region: "coroa-boreal" },
    { x: 8450, y: 2780, region: "ermos-leste" },
    { x: 2500, y: 5600, region: "costa-cinzas" },
    { x: 6550, y: 4650, region: "terras-crepusculo" },
  ];
  for (const shrine of shrines) {
    const pal = P[shrine.region];
    b.canopy(b.frame(shrine.x, shrine.y), 3.1, 5.4, pal);
    b.statue(b.frame(shrine.x - 205, shrine.y + 90, 0.45), 0, 0, 1.05, pal, true);
    b.statue(b.frame(shrine.x + 205, shrine.y + 90, -0.45), 0, 0, 1.05, pal, true);
    if (shrine.region === "terras-crepusculo") b.crystals(b.frame(shrine.x, shrine.y - 190), 0, 0, "crystalViolet", 1.2);
    if (shrine.region === "coroa-boreal") b.crystals(b.frame(shrine.x, shrine.y - 190), 0, 0, "crystalIce", 1.2);
  }
}

// Iluminação de rua: postes ao longo das avenidas/anel/praça.
function placeStreetLamps(b: Builder) {
  for (const lamp of CITY_LAMPS) {
    const pal = PALETTES[regionAt(lamp.x, lamp.y).id];
    b.lampPost(b.frame(lamp.x, lamp.y), 0, 0, pal);
  }
}

// ------------------------------------------- reforço do cenário já existente
function enhanceExisting(b: Builder) {
  for (const o of OBSTACLES) {
    const pal = PALETTES[regionAt(o.x, o.y).id];
    if (o.kind === "house") {
      const w = (o.w ?? 200) / 40;
      const d = (o.h ?? 160) / 40;
      const f = b.frame(o.x, o.y, o.seed % 2 === 0 ? 0 : Math.PI);
      // Fundação de pedra, chaminé e pilha de lenha/caixas encostadas.
      b.box(f, pal.dark, 0, 0, 0.17, w + 0.55, 0.34, d + 0.55);
      b.box(f, pal.stone, w / 2 - 0.95, -d / 2 + 0.95, 4.4, 0.95, 4.8, 0.95);
      b.box(f, pal.dark, w / 2 - 0.95, -d / 2 + 0.95, 6.95, 1.25, 0.3, 1.25);
      if (o.seed % 3 !== 0) {
        for (let i = 0; i < 4; i++) {
          b.p(f, "cyl", "timber", -w / 2 - 0.42, -0.7 + i * 0.42, 0.24, {
            rx: Math.PI / 2, sx: 0.42, sy: 1.5, sz: 0.42,
          });
        }
      }
      if (o.seed % 2 === 0) {
        b.p(f, "crate", "timber", w / 2 + 0.55, d / 2 - 0.6, 0, { ry: b.rnd() });
        b.p(f, "barrel", "timber", w / 2 + 0.5, d / 2 - 1.5, 0);
      } else {
        b.lampPost(f, -w / 2 - 0.7, d / 2 + 0.5, pal);
      }
      b.ivy(f, -w / 2 + 0.4, d / 2 + 0.06, 1.5, 1.25);
      b.drift(f, pal, w / 2 - 0.4, d / 2 + 0.3, 1.25);
    } else if (o.kind === "statue") {
      // Plinto escalonado sob o obelisco existente + braseiros nas praças.
      const f = b.frame(o.x, o.y);
      b.box(f, pal.dark, 0, 0, 0.16, 4.3, 0.32, 4.3);
      b.box(f, pal.dark, 0, 0, 0.48, 3.25, 0.32, 3.25);
      b.box(f, "goldTrim", 0, 1.2, 0.38, 1.7, 0.09, 0.07);
      if (Math.abs(o.x - 650) < 5 && Math.abs(o.y - 2050) < 5) {
        b.brazier(f, -2.3, 1.9, pal);
        b.brazier(f, 2.3, 1.9, pal);
      }
    } else if (o.kind === "pillar") {
      // Fustes agrupados ao redor do pilar da nave/santuário.
      const f = b.frame(o.x, o.y);
      for (const [cx, cz] of [[-0.82, -0.82], [0.82, -0.82], [-0.82, 0.82], [0.82, 0.82]] as const) {
        b.p(f, "cyl", pal.stone, cx, cz, 4.75, { sx: 0.55, sy: 9.5, sz: 0.55 });
      }
      b.box(f, pal.dark, 0, 0, 0.22, 2.35, 0.44, 2.35);
      b.p(f, "torus", pal.dark, 0, 0, 6.9, { rx: Math.PI / 2, sx: 2.4, sy: 2.4, sz: 3.1 });
    } else if (o.kind === "wall") {
      // Contrafortes, merlões e nichos com vitral nos muros da catedral.
      const w = (o.w ?? 100) / 40;
      const d = (o.h ?? 44) / 40;
      const horizontal = w >= d;
      const length = Math.max(w, d);
      const height = o.y === 1280 ? 5.9 : 7.0;
      // Lado externo do muro (longe do pátio).
      const outward = horizontal
        ? (o.y > 700 ? 1 : -1)
        : (o.x > 2750 ? 1 : -1);
      const rot = horizontal ? (outward > 0 ? 0 : Math.PI) : (outward > 0 ? Math.PI / 2 : -Math.PI / 2);
      const f = b.frame(o.x, o.y, rot);
      const depth = Math.max(1.1, Math.min(w, d));
      const merlonStep = b.quality === 0 ? 2.2 : 1.1;
      for (let lx = -length / 2 + 0.6; lx < length / 2 - 0.3; lx += merlonStep) {
        if (b.rnd() < 0.16) continue;
        b.box(f, pal.dark, lx, 0, height + 0.62, 0.55, 0.58, 0.7);
      }
      for (let lx = -length / 2 + 1.8; lx < length / 2 - 1; lx += 3.6) {
        b.p(f, "buttress", pal.stone, lx, depth / 2 + 0.32, 0, {
          sx: 1.15, sy: Math.min(1.65, height / 3.1), sz: 1.15,
        });
        if (horizontal && outward > 0) {
          b.window(f, lx + 1.8, depth / 2 + 0.04, 1.5, 0.95, 2.4, pal, b.rnd() < 0.6);
        }
        if (b.rnd() < 0.4) b.ivy(f, lx + 0.9, depth / 2 + 0.08, 1.4 + b.rnd() * 1.6, 1.15);
      }
      b.box(f, "goldTrim", 0, depth / 2 + 0.05, height - 0.35, length * 0.98, 0.09, 0.07);
    }
  }
}

// ------------------------------------------------------- scatter por bioma
function scatterProps(b: Builder) {
  const segments: { ax: number; ay: number; bx: number; by: number }[] = [];
  for (const path of PATHS) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as { x: number; y: number };
      const c = path[i] as { x: number; y: number };
      segments.push({ ax: a.x, ay: a.y, bx: c.x, by: c.y });
    }
  }
  const distSeg = (px: number, py: number, s: (typeof segments)[number]) => {
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const t = Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / Math.max(1, dx * dx + dy * dy)));
    return Math.hypot(px - (s.ax + dx * t), py - (s.ay + dy * t));
  };
  const nearPath = (x: number, y: number) =>
    segments.some((s) =>
      x > Math.min(s.ax, s.bx) - 120 && x < Math.max(s.ax, s.bx) + 120 &&
      y > Math.min(s.ay, s.by) - 120 && y < Math.max(s.ay, s.by) + 120 &&
      distSeg(x, y, s) < 175);
  const plazas: [number, number, number][] = [
    [650, 2050, 460], [2240, 4920, 980], [7040, 760, 980], [7660, 5660, 980],
    [2850, 700, 620], [3050, 1620, 300], [1520, 540, 280], [840, 1880, 190],
  ];
  const attempts = b.quality === 2 ? 780 : b.quality === 1 ? 520 : 320;
  for (let i = 0; i < attempts; i++) {
    const x = 90 + b.rnd() * (WORLD_W - 180);
    const y = 90 + b.rnd() * (WORLD_H - 180);
    if (nearPath(x, y)) continue;
    if (plazas.some(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r)) continue;
    if (obstaclesNear(x, y, 220).some((o) => Math.hypot(x - o.x, y - o.y) < Math.max(95, o.r + 55))) continue;
    const region = regionAt(x, y).id;
    const pal = PALETTES[region];
    const f = b.frame(x, y, b.rnd() * Math.PI * 2);
    const roll = b.rnd();
    if (region === "cemiterio" && roll < 0.3) {
      b.crypt(f, 0, 0, pal);
    } else if (region === "cemiterio" && roll < 0.48) {
      b.fenceRun(f, 6.3, pal);
      b.statue(f, 2.6, 1.4, 0.8, pal, true, 0.7);
    } else if ((region === "coroa-boreal" || region === "terras-crepusculo") && roll < 0.34) {
      b.crystals(f, 0, 0, region === "coroa-boreal" ? "crystalIce" : "crystalViolet", 0.9 + b.rnd() * 0.7);
      if (roll < 0.16) b.p(f, "obelisk", pal.stone, 2.3, 0.6, 0, { sx: 1.1, sy: 1.45, sz: 1.1, rz: 0.04 });
    } else if (region === "costa-cinzas" && roll < 0.36) {
      b.basaltCluster(f, 0, 0, 0.8 + b.rnd() * 0.5);
    } else if (region === "charco" && roll < 0.4) {
      b.lampPost(f, 0, 0, pal);
      b.p(f, "rubble", pal.dark, 1.3, 0.7, 0, { sx: 1.1, sy: 0.8, sz: 1.1, ry: b.rnd() * 3 });
      b.statue(f, -1.8, -0.5, 0.78, pal, false, 0.65);
    } else if (roll < 0.2) {
      // Coluna quebrada solitária com tambores caídos.
      b.column(f, 0, 0, 2.2 + b.rnd() * 2.6, 0.46, pal, true);
      b.p(f, "rubble", pal.dark, 1.7, 1.1, 0, { sx: 1.15, sy: 0.85, sz: 1.15, ry: b.rnd() * 3 });
    } else if (roll < 0.36) {
      b.statue(f, 0, 0, 0.85 + b.rnd() * 0.35, pal, b.rnd() < 0.45, 0.8);
      b.brazier(f, 1.9, 1.5, pal);
    } else if (roll < 0.5) {
      b.p(f, "obelisk", pal.stone, 0, 0, 0, { sx: 1.15, sy: 1.5 + b.rnd() * 0.6, sz: 1.15, rz: (b.rnd() - 0.5) * 0.07 });
      b.fenceRun(b.sub(f, 0, 2.1), 6.3, pal);
    } else if (roll < 0.64) {
      b.wallRun(f, 6.5 + b.rnd() * 4, 3.4 + b.rnd() * 1.6, pal, { broken: 0.55, niches: b.rnd() < 0.5 });
    } else if (roll < 0.78) {
      // Acampamento abandonado: caixas, barris, sacos e braseiro.
      b.p(f, "crate", "timber", 0, 0, 0, { ry: b.rnd() });
      b.p(f, "crate", "timber", 0.25, 0.15, 0.74, { ry: b.rnd(), sx: 0.82, sy: 0.82, sz: 0.82 });
      b.p(f, "barrel", "timber", 1.15, 0.4, 0);
      b.p(f, "barrel", "timber", 1.75, -0.25, 0);
      b.p(f, "sack", pal.cloth, -0.95, 0.55, 0);
      b.brazier(f, -0.4, 1.7, pal);
      b.banner(f, 0.6, -1.3, 2.9, pal, 1.05);
      b.p(f, "cyl", "timber", 0.6, -1.3, 1.7, { sx: 0.15, sy: 3.4, sz: 0.15 });
    } else if (roll < 0.9) {
      b.archGate(f, 3.6 + b.rnd() * 1.2, 4.8 + b.rnd() * 1.4, pal, { broken: b.rnd() < 0.5, banners: b.rnd() < 0.5 });
    } else {
      b.p(f, "rubble", pal.dark, 0, 0, 0, { sx: 1.7, sy: 1.15, sz: 1.7, ry: b.rnd() * 3 });
      b.p(f, "cross", pal.stone, 1.5, 0.8, 0, { sx: 1.25, sy: 1.25, sz: 1.25, rz: 0.09 });
      b.lampPost(f, -1.7, 1.1, pal);
    }
  }
}

// ------------------------------------------------------------ emissão final
export interface StructureFadeEntry {
  x: number; y: number; r: number;
  slots: { attr: THREE.InstancedBufferAttribute; index: number; strength: number }[];
}

export async function buildGothicStructures(
  scene: THREE.Scene,
  opts: GothicStructuresOptions,
): Promise<{ instances: number; meshes: number; fades: StructureFadeEntry[] }> {
  const mats = buildMaterials(opts.applySurface, opts.textures);
  const geos = buildGeometries();
  const b = new Builder(opts.quality);
  placeLandmarks(b);
  placeStreetLamps(b);
  await opts.yieldControl?.();
  enhanceExisting(b);
  await opts.yieldControl?.();
  scatterProps(b);
  await opts.yieldControl?.();

  // Agrupa por (geometria, material, sombra, bloco de 24 m).
  const groups = new Map<string, { geo: GeoId; mat: MatId; cast: boolean; parts: Part[] }>();
  for (const part of b.parts) {
    const cx = Math.floor(wx(part.x) / 24);
    const cz = Math.floor(wz(part.y) / 24);
    const key = `${part.geo}|${part.mat}|${part.cast ? 1 : 0}|${cx},${cz}`;
    let group = groups.get(key);
    if (!group) {
      group = { geo: part.geo, mat: part.mat, cast: part.cast, parts: [] };
      groups.set(key, group);
    }
    group.parts.push(part);
  }

  const chunks = new Map<string, { objects: THREE.Object3D[]; cx: number; cz: number }>();
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const tintRnd = mulberry32(97531);
  let meshes = 0;

  // Registro de fade anti-oclusão: peças agrupadas em células de
  // ~170 unidades (uma banca/placa/torre por célula, muro por trecho).
  const fadeCells = new Map<string, StructureFadeEntry & { pts: { x: number; y: number; r: number }[] }>();
  const fadeEntryFor = (part: Part) => {
    const key = `${Math.floor(part.x / 170)},${Math.floor(part.y / 170)}`;
    let entry = fadeCells.get(key);
    if (!entry) {
      entry = { x: part.x, y: part.y, r: 90, slots: [], pts: [] };
      fadeCells.set(key, entry);
    }
    return entry;
  };

  let emitted = 0;
  for (const group of groups.values()) {
    if (++emitted % 350 === 0) await opts.yieldControl?.();
    const geo = geos[group.geo].clone();
    const fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(group.parts.length).fill(1), 1);
    geo.setAttribute("aFade", fadeAttr);
    const inst = new THREE.InstancedMesh(geo, mats[group.mat], group.parts.length);
    inst.castShadow = group.cast && opts.quality === 2;
    inst.receiveShadow = true;
    let cx = 0;
    let cz = 0;
    group.parts.forEach((part, i) => {
      euler.set(part.rx, part.ry, part.rz, "YXZ");
      quat.setFromEuler(euler);
      pos.set(wx(part.x), terrainHeight(part.x, part.y) + part.h - 0.05, wz(part.y));
      scale.set(part.sx, part.sy, part.sz);
      matrix.compose(pos, quat, scale);
      inst.setMatrixAt(i, matrix);
      // Desgaste: brilho e tom variam por instância (pedra gasta, sem textura).
      if (part.tinted) {
        const v = 0.72 + tintRnd() * 0.3;
        color.setRGB(v * 0.98, v * (0.99 + tintRnd() * 0.03), v * (1.0 + tintRnd() * 0.05));
      } else {
        color.setRGB(1, 1, 1);
      }
      inst.setColorAt(i, color);
      const entry = fadeEntryFor(part);
      entry.slots.push({
        attr: fadeAttr, index: i,
        strength: part.h + part.sy / 2 < 1.1 ? 0.5 : 1,
      });
      entry.pts.push({ x: part.x, y: part.y, r: Math.min(150, Math.max(part.sx, part.sz) * 22 + 26) });
      cx += pos.x;
      cz += pos.z;
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    cx /= group.parts.length;
    cz /= group.parts.length;
    let radius = 9;
    for (const part of group.parts) {
      radius = Math.max(radius, Math.hypot(wx(part.x) - cx, wz(part.y) - cz) + 9);
    }
    inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 5, cz), radius);
    scene.add(inst);
    meshes += 1;
    const chunkKey = `${Math.floor(cx / 24)},${Math.floor(cz / 24)}`;
    let chunk = chunks.get(chunkKey);
    if (!chunk) {
      chunk = { objects: [], cx, cz };
      chunks.set(chunkKey, chunk);
    }
    chunk.objects.push(inst);
  }
  for (const chunk of chunks.values()) opts.registerChunk(chunk.objects, chunk.cx, chunk.cz);
  const fades: StructureFadeEntry[] = [...fadeCells.values()].map((entry) => {
    const x = entry.pts.reduce((sum, pt) => sum + pt.x, 0) / entry.pts.length;
    const y = entry.pts.reduce((sum, pt) => sum + pt.y, 0) / entry.pts.length;
    const r = Math.max(80, ...entry.pts.map((pt) => Math.hypot(pt.x - x, pt.y - y) + pt.r));
    return { x, y, r: Math.min(240, r), slots: entry.slots };
  });
  return { instances: b.parts.length, meshes, fades };
}
