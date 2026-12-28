// Apresentação 3D de "Cinzas de Valdris" (Three.js; personagens angulares
// procedurais de characters.ts, cenário com GLBs do ambiente).
// A lógica continua 100% no motor (engine.ts): aqui só desenhamos o estado —
// mundo aberto com dez zonas, animação procedural por rotação dos nós
// nomeados, iluminação de eclipse com sombras, névoa, cinzas e tochas.
// Performance no celular: instancing em blocos (frustum culling por bloco),
// pool de luzes, qualidade adaptativa (pixel ratio/sombras) e culling por
// distância dos atores.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import type { Enemy, Game } from "./engine";
import { OBJECTIVES, RARITY_COLOR, type WeaponKind } from "./data";
import { buildCharacter, type CharacterKind, type CharacterRig } from "./characters";
import {
  applyOrbitDrag,
  applyOrbitZoom,
  newOrbitState,
  recenterOrbit,
  stepOrbitCamera,
  treeOcclusionFade,
  type OrbitState,
} from "./camera";
import { buildGothicStructures } from "./structures";
import {
  CHESTS,
  CITY_LAMPS,
  CITY_PLAZAS,
  CITY_STREETS,
  GATE,
  KEY_POS,
  NPCS,
  OBSTACLES,
  regionAt,
  PATHS,
  PUDDLES,
  REGIONS,
  SAFE_ZONES,
  DUNGEON,
  TORCHES,
  WORLD_H,
  WORLD_W,
  mulberry32,
  obstaclesNear,
  ENTERABLE_HOUSES,
  enterableHouseAt,
  terrainHeight,
  type EnterableHouse,
} from "./world";

import casaUrl from "../../../modelos3d/ambientes/casa_ruinas.glb";
import portaoUrl from "../../../modelos3d/ambientes/portao_catedral.glb";
import fachadaUrl from "../../../modelos3d/ambientes/fachada_gotica.glb";
import lapideRedondaUrl from "../../../modelos3d/ambientes/lapide_arredondada.glb";
import lapideCruzUrl from "../../../modelos3d/ambientes/lapide_cruz.glb";
import lapideObeliscoUrl from "../../../modelos3d/ambientes/lapide_obelisco.glb";
import mausoleuUrl from "../../../modelos3d/ambientes/mausoleu.glb";
import tochaUrl from "../../../modelos3d/ambientes/tocha.glb";
import bauUrl from "../../../modelos3d/ambientes/bau_loot.glb";
import altarUrl from "../../../modelos3d/ambientes/altar_coracao.glb";
import rochasUrl from "../../../modelos3d/ambientes/rochas.glb";
// Texturas PBR CC0 do Poly Haven (512px WebP, ver CREDITOS.md na raiz do
// Space): chão por bioma, paralelepípedo, pedra, madeira, telha e casca.
import forestDiff from "../assets/textures/forest-diff.webp";
import grassDiff from "../assets/textures/grass-diff.webp";
import cobbleDiff from "../assets/textures/cobble-diff.webp";
import cobbleNor from "../assets/textures/cobble-nor.webp";
import cobbleRough from "../assets/textures/cobble-rough.webp";
import medievalDiff from "../assets/textures/medieval-diff.webp";
import medievalNor from "../assets/textures/medieval-nor.webp";
import castleDiff from "../assets/textures/castle-diff.webp";
import castleNor from "../assets/textures/castle-nor.webp";
import woodDiff from "../assets/textures/wood-diff.webp";
import woodNor from "../assets/textures/wood-nor.webp";
import roofDiff from "../assets/textures/roof-diff.webp";
import roofNor from "../assets/textures/roof-nor.webp";
import plasterDiff from "../assets/textures/plaster-diff.webp";
import snowDiff from "../assets/textures/snow-diff.webp";
import sandDiff from "../assets/textures/sand-diff.webp";
import barkDiff from "../assets/textures/bark-diff.webp";
import barkNor from "../assets/textures/bark-nor.webp";

export const TEXTURE_URLS = {
  forest: forestDiff, grass: grassDiff, cobble: cobbleDiff,
  medieval: medievalDiff, castle: castleDiff, wood: woodDiff,
  roof: roofDiff, plaster: plasterDiff, snow: snowDiff, sand: sandDiff,
  bark: barkDiff,
} as const;
export type TextureName = keyof typeof TEXTURE_URLS;

// Só o cenário usa GLB; todos os personagens são procedurais (characters.ts).
const MODEL_URLS = [
  casaUrl, portaoUrl, fachadaUrl, lapideRedondaUrl, lapideCruzUrl,
  lapideObeliscoUrl, mausoleuUrl, tochaUrl,
  bauUrl, altarUrl, rochasUrl,
];

let preloadStarted = false;
let preloadStopped = false;
/** Baixa os GLBs para o cache do navegador enquanto o jogador está no menu,
 *  um por vez, para a entrada na partida não esperar a rede. */
export function stopModelPreload() {
  preloadStopped = true;
}

export function preloadModelFiles() {
  if (preloadStarted || preloadStopped) return;
  preloadStarted = true;
  void (async () => {
    for (const url of MODEL_URLS) {
      if (preloadStopped) return;
      try {
        const res = await fetch(url);
        await res.arrayBuffer();
      } catch {
        return; // sem rede/cache, o carregamento normal cuida disso
      }
    }
  })();
}

// 40 unidades do mapa = 1 metro (Kael tem ~1,82 m; o mundo, 246 × 179 m).
const S = 1 / 40;
const wx = (x: number) => (x - WORLD_W / 2) * S;
const wz = (y: number) => (y - WORLD_H / 2) * S;
// Altura do relevo (metros) num ponto do mapa: tudo que pousa no chão
// soma gy() para acompanhar encostas e depressões sem flutuar.
const gy = (x: number, y: number) => terrainHeight(x, y);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Fade anti-oclusão por instância: aFade multiplica o alfa no shader
 *  e o alphaHash descarta fragmentos na mesma proporção (passada opaca,
 *  sem ordenação de transparência) — o Kael aparece através do objeto
 *  sem custo de sorting em milhares de instâncias. */
export function fadeifyMaterial(mat: THREE.Material) {
  const m = mat as THREE.MeshStandardMaterial;
  m.alphaHash = true;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aFade; varying float vFade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = aFade;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFade;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vFade;");
  };
  m.customProgramCacheKey = () => "occlusion-fade";
  return m;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

// Textura radial suave compartilhada: partículas e cinzas redondas, sem
// quadradinhos duros (uma textura só, custo zero por quadro).
let softDotTex: THREE.Texture | null = null;
function softDot(): THREE.Texture {
  if (softDotTex) return softDotTex;
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.65)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  softDotTex = new THREE.CanvasTexture(c);
  return softDotTex;
}

// Fita de lâmina: crescente com gradiente (núcleo branco -> borda dourada/
// violeta), alpha que nasce e morre nas pontas do arco. Um draw call.
function slashRibbonMaterial(core: number, edge: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: 0 },
      uCore: { value: new THREE.Color(core) },
      uEdge: { value: new THREE.Color(edge) },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uOpacity; uniform vec3 uCore; uniform vec3 uEdge;
      void main(){
        float along = sin(vUv.x * 3.14159);          // pontas do arco somem
        float across = pow(1.0 - vUv.y, 1.6);        // fio externo mais forte
        float a = along * (0.25 + 0.75 * across) * uOpacity;
        vec3 col = mix(uEdge, uCore, across);
        gl_FragColor = vec4(col, a);
      }`,
  });
}

// Correção de cor limpa (técnica 12): sombras frias azul-violeta, altas
// luzes quentes de fim de tarde, contraste sem granulado nem véu. Roda em
// HDR linear antes do OutputPass no perfil alto; no celular o mesmo visual
// vem do overlay CSS (.game-root::after) + ACES, sem passe extra.
const FilmGradeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Split-tone: sombra fria do eclipse, luz quente do pôr do sol.
      c += vec3(-0.012, -0.004, 0.030) * (1.0 - smoothstep(0.0, 0.55, luma));
      c += vec3(0.045, 0.018, -0.020) * smoothstep(0.45, 1.15, luma);
      // Saturação contida e contraste limpo (sem granulado, sem véu).
      c = mix(vec3(luma), c, 1.1);
      c = mix(c, c * c * (3.0 - 2.0 * clamp(c, 0.0, 1.0)), 0.2);
      // Vinheta bem leve, só nas bordas extremas.
      float d = distance(vUv, vec2(0.5, 0.46));
      c *= 1.0 - 0.18 * smoothstep(0.55, 0.98, d);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

// Facho volumétrico (técnica 10): cone aditivo com alpha que nasce na chama,
// morre no chão e some nas bordas (fresnel invertido) — luz atravessando a
// névoa sem passe volumétrico de verdade (barato no celular).
function volumetricBeamMaterial(color: number, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
      void main(){
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
      uniform vec3 uColor; uniform float uStrength;
      void main(){
        float edge = abs(dot(normalize(vNormal), normalize(vView)));
        float shaft = pow(edge, 1.6);
        float fall = smoothstep(0.0, 0.55, vUv.y) * (0.35 + 0.65 * vUv.y);
        gl_FragColor = vec4(uColor, shaft * fall * uStrength);
      }`,
  });
}

interface Rig extends CharacterRig {
  barBg?: THREE.Sprite;
  barFg?: THREE.Sprite;
  levelSprite?: THREE.Sprite;
}

interface Placement {
  x: number;
  y: number;
  rotY: number;
  sx: number;
  sy: number;
  sz: number;
}

// Altura da barra/nível e escala do boneco angular (base ~1,86 m).
const ENEMY_HEIGHT: Record<Enemy["kind"], number> = {
  cultista: 2.05,
  arqueiro: 2.05,
  bruto: 2.65,
  chefao: 3.55,
  necromante: 2.2,
  cavaleiro: 2.25,
  espectro: 1.95,
  golem: 3.0,
  cacador: 2.0,
};
const ENEMY_SCALE: Record<Enemy["kind"], number> = {
  cultista: 1.16, arqueiro: 1.16, bruto: 1.52, chefao: 2.05,
  necromante: 1.25, cavaleiro: 1.28, espectro: 1.12, golem: 1.72, cacador: 1.13,
};
const ENEMY_TINT: Record<Enemy["kind"], number> = {
  cultista: 0x7c3aed, arqueiro: 0xd6c9a8, bruto: 0xdc2626, chefao: 0xa78bfa,
  necromante: 0x8b5cf6, cavaleiro: 0xb91c1c, espectro: 0x7dd3fc,
  golem: 0x9aa3b8, cacador: 0x65a30d,
};


// Paleta de luz/névoa por bioma (identidade visual sem custo por quadro).
const BIOME_AMBIENCE: Record<string, { fog: number; hemi: number; ground: number; sun: number; fill: number; exposure: number }> = {
  vila: { fog: 0x2a2233, hemi: 0xa8b6e8, ground: 0x4a3826, sun: 0xffb066, fill: 0x9b83ef, exposure: 1.18 },
  floresta: { fog: 0x1d2b26, hemi: 0x8fc7a8, ground: 0x24351f, sun: 0xffc27d, fill: 0x6ee7b7, exposure: 1.14 },
  cemiterio: { fog: 0x1e2e33, hemi: 0x9fd8d2, ground: 0x26332b, sun: 0xffb98a, fill: 0x67e8f9, exposure: 1.15 },
  catedral: { fog: 0x2b2145, hemi: 0xb7a6ff, ground: 0x2c2438, sun: 0xff9d6b, fill: 0xa78bfa, exposure: 1.17 },
  charco: { fog: 0x18332e, hemi: 0x8fe3c0, ground: 0x1e3328, sun: 0xffcf8f, fill: 0x34d399, exposure: 1.13 },
  planalto: { fog: 0x33261f, hemi: 0xc7b299, ground: 0x4a3421, sun: 0xffa95e, fill: 0xf59e0b, exposure: 1.2 },
  "coroa-boreal": { fog: 0x243447, hemi: 0xcfe8ff, ground: 0x3d4c5c, sun: 0xffd9a8, fill: 0x7dd3fc, exposure: 1.22 },
  "ermos-leste": { fog: 0x36271e, hemi: 0xd8bd93, ground: 0x503a24, sun: 0xff9e57, fill: 0xfb923c, exposure: 1.19 },
  "costa-cinzas": { fog: 0x22333d, hemi: 0xa9d6e5, ground: 0x33424a, sun: 0xffc38f, fill: 0x38bdf8, exposure: 1.16 },
  "terras-crepusculo": { fog: 0x2e2142, hemi: 0xc4b5fd, ground: 0x382a4a, sun: 0xff8f70, fill: 0xc084fc, exposure: 1.17 },
};

export class Renderer3D {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private models = new Map<string, THREE.Group>();
  private clock = 0;
  private camTarget = new THREE.Vector3();
  private camInit = false;
  private sun: THREE.DirectionalLight;
  private torchLights: THREE.PointLight[] = [];
  private flameMats: THREE.MeshStandardMaterial[] = [];
  private glowSprites: { sprite: THREE.Sprite; phase: number; base: number }[] = [];
  private kael: Rig | null = null;
  private kaelShadow: THREE.Mesh | null = null;
  private marta: Rig | null = null;
  private trader: Rig | null = null;
  private prisioneiro: Rig | null = null;
  private cage: THREE.Group | null = null;
  private enemyRigs = new Map<number, Rig>();
  private textureImages = new Map<TextureName, HTMLImageElement>();
  private cityFigures: Rig[] = [];
  private chests = new Map<string, { group: THREE.Group; glow: THREE.Sprite; openT: number }>();
  private gateBars: THREE.Mesh | null = null;
  private gateT = 0;
  private keyGroup: THREE.Group | null = null;
  private beacon: THREE.Group | null = null;
  private altarMats: THREE.MeshStandardMaterial[] = [];
  private ash: THREE.Points | null = null;
  private ashVel: Float32Array | null = null;
  private eclipse: THREE.Group | null = null;
  private projPool: THREE.Mesh[] = [];
  private dropPool: { grp: THREE.Group; coin: THREE.Object3D | null; flask: THREE.Object3D | null; item: THREE.Group | null; itemMats: THREE.MeshStandardMaterial[] }[] = [];
  private cullSprites: THREE.Sprite[] = [];
  private beaconDiamond: THREE.Object3D | null = null;
  private floaterTexCache = new Map<string, THREE.CanvasTexture>();
  private particleColorCache = new Map<string, THREE.Color>();
  private goodWindows = 0;
  private camDesired = new THREE.Vector3();
  // Câmera adaptativa anti-oclusão: deslocamento suavizado (lateral/altura/
  // aproximação) que entra com transição quando algo tampa o herói e volta
  // sozinho ao enquadramento normal quando a vista libera.
  private camAvoid = new THREE.Vector3();
  private camOccluders: { x: number; z: number; r: number; h: number }[] = [];
  private camOccluderTimer = 0;
  private camOccluderAt = { x: -1e9, y: -1e9 };
  // Fade anti-oclusão das árvores gigantes: cada copa tem slots no
  // atributo aFade das instâncias (copa/galhos/tronco com forças
  // diferentes); quando ela fica entre a câmera e o Kael, a opacidade
  // cai suave e o herói aparece através dela.
  private treeFades: {
    x: number; y: number; canopyR: number; fade: number;
    slots: { attr: THREE.InstancedBufferAttribute; index: number; strength: number }[];
  }[] = [];
  // Visão clara sempre: TODO objeto alto entre a câmera e o Kael clareia
  // — casa, muro, torre, banca, toldo, placa, poste, pedra. Slots são
  // instâncias (aFade); mats são objetos únicos (opacidade do material).
  private occludables: {
    x: number; y: number; r: number; fade: number;
    slots: { attr: THREE.InstancedBufferAttribute; index: number; strength: number }[];
    mats: { mat: THREE.MeshStandardMaterial; base: number; strength: number }[];
  }[] = [];
  private fadeMatCache = new Map<string, THREE.Material>();
  private particlePoints: THREE.Points | null = null;
  private slashArc: THREE.Mesh | null = null;
  private slashEcho: THREE.Mesh | null = null;
  private impactRings: { mesh: THREE.Mesh; life: number; max: number; crit: boolean }[] = [];
  private impactLight: THREE.PointLight | null = null;
  private playerFill: THREE.PointLight | null = null;
  private dashAura: THREE.Mesh | null = null;
  private seenImpacts = new WeakSet<object>();
  private dashGhosts: THREE.Mesh[] = [];
  private hemiLight: THREE.HemisphereLight | null = null;
  private eclipseFill: THREE.DirectionalLight | null = null;
  private telegraphs: { group: THREE.Group; fill: THREE.Mesh; edge: THREE.Mesh }[] = [];
  private ambienceColor = new THREE.Color(0x241d31);
  private cullTimer = 0;
  private torchTimer = 0;
  private sortedTorches: typeof TORCHES = [];
  private qualityCap = 2;
  private floaters: { sprite: THREE.Sprite; text: string }[] = [];
  private chunkCulling: { objects: THREE.Object3D[]; cx: number; cz: number; radius: number }[] = [];
  private fpsAcc = 0;
  private fpsN = 0;
  private quality = 2; // 2 alto, 1 médio, 0 baixo
  private width = 1;
  private height = 1;
  private disposed = false;
  private grassTimeUniform: { value: number } | null = null;
  private renderFrameMs = 0;
  private renderFps = 0;
  private smoothedFps = 60;
  private qualityChanges = 0;
  private enterable: {
    house: EnterableHouse;
    group: THREE.Group;
    fadeMats: { mat: THREE.MeshStandardMaterial; base: number }[];
    opacity: number;
    fireMat: THREE.MeshStandardMaterial;
    lanternMat: THREE.MeshStandardMaterial;
  }[] = [];
  private interiorLight: THREE.PointLight | null = null;
  private camInterior = 0;
  // Câmera orbital livre: quem manda no ângulo é o jogador (arrastar na
  // tela/mouse, pinça/roda para zoom, toque duplo recentraliza). Virar o
  // Kael não gira a câmera; só há tendência leve após andar sem mexer nela.
  private orbit: OrbitState = newOrbitState(-Math.PI / 2);
  private camYawInit = false;
  private lastPlayerAngle = -Math.PI / 2;
  private skyDome: THREE.Mesh | null = null;
  private gradePass: ShaderPass | null = null;
  // Dispersão (8): névoa baixa que acende perto de tocha/eclipse.
  private mistSprites: { sprite: THREE.Sprite; phase: number; speed: number }[] = [];
  // Volumétrica (10): fachos das tochas, ligados só perto da câmera.
  private torchBeams: THREE.Mesh[] = [];
  // Reflexo falso (7) + ondulação das poças nos perfis leves.
  private puddleRipples: { mesh: THREE.Mesh; phase: number; rx: number; ry: number }[] = [];
  // Partículas (9): poeira do passo, faísca do dash e brasas das tochas
  // num pool único de pontos (CPU leve, 1 draw call).
  private dustPoints: THREE.Points | null = null;
  private dustPos = new Float32Array(260 * 3);
  private dustCol = new Float32Array(260 * 3);
  private dustVel = new Float32Array(260 * 3);
  private dustLife = new Float32Array(260);
  private dustMax = new Float32Array(260);
  private dustCursor = 0;
  private dustTimer = 0;
  private emberTimer = 0;

  constructor(canvas: HTMLCanvasElement) {
    let software = false;
    try {
      const probe = document.createElement("canvas").getContext("webgl2");
      const ext = probe?.getExtension("WEBGL_debug_renderer_info");
      const name = ext && probe ? String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
      software = /swiftshader|llvmpipe|software/i.test(name);
      // Não deixe o contexto de sondagem vivo: em celulares ele conta no
      // limite de contextos WebGL e pode derrubar o renderizador real.
      probe?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      software = false;
    }
    // Celular começa no perfil leve (sem sombras/AA/PMREM, pixel ratio menor)
    // e só sobe se o FPS sustentado provar que o aparelho aguenta: começar
    // pesado travava a entrada da partida em aparelho modesto. O teto no
    // celular é o perfil médio; o alto (reflexos, sombras grandes) é do PC.
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 600);
    if (software) {
      this.quality = 0;
      this.qualityCap = 0;
    } else if (mobile) {
      // Todo celular entra leve, mesmo os fortes: a qualidade só sobe depois
      // de janelas de FPS sustentado. Começar médio era o caminho da tela
      // preta/travamento ao tocar em Continuar.
      this.quality = 0;
      this.qualityCap = 1;
    } else {
      // PC também entra um degrau abaixo do máximo e sobe com FPS sustentado:
      // o primeiro quadro não deve pagar HDR/bloom/sombras grandes de uma vez.
      this.quality = 1;
      this.qualityCap = 2;
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !software, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = this.quality > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
    // Bloom discreto nos realces emissivos: runas, eclipse, tochas e efeitos.
    // Só no perfil alto (PC): no celular (teto médio, correção do travamento)
    // o composer nem é criado, para não pesar; se a qualidade cair a 0, o
    // render volta ao caminho direto (gate no fim do render()).
    if (this.quality >= 1) {
      const supportsHdr = this.renderer.capabilities.isWebGL2;
      const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
        type: supportsHdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: supportsHdr ? 4 : 0,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.composer = new EffectComposer(this.renderer, composerTarget);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      // Bloom seletivo: apenas núcleos realmente emissivos ultrapassam o limiar HDR.
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(1, 1),
        this.quality === 2 ? 0.2 : 0.13,
        0.22,
        supportsHdr ? 1.18 : 0.95,
      );
      this.composer.addPass(this.bloom);
      this.gradePass = new ShaderPass(FilmGradeShader);
      this.composer.addPass(this.gradePass);
      this.composer.addPass(new OutputPass());
    }
    // Névoa leve do fim de tarde: profundidade no horizonte sem lavar a imagem.
    this.scene.fog = new THREE.FogExp2(0x30363a, 0.00125);
    this.scene.background = new THREE.Color(0x28333a);

    // Em aparelhos no perfil mínimo, evita o custo do mapa de ambiente.
    // Nos demais, gera o mapa PBR e libera o gerador temporário.
    if (this.quality > 0) {
      // Céu HDRI do eclipse (técnica 5): em vez do ambiente neutro de
      // estúdio, o mapa PBR é gerado de uma mini-cena com o mesmo céu do
      // jogo — zênite violeta, faixa âmbar do pôr do sol a noroeste e chão
      // escuro. Metal, gelo e água passam a refletir o fim de tarde.
      const envScene = new THREE.Scene();
      const envSky = new THREE.Mesh(
        new THREE.SphereGeometry(50, 24, 16),
        new THREE.ShaderMaterial({
          side: THREE.BackSide, depthWrite: false,
          vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `varying vec3 vP;
            void main(){
              vec3 d = normalize(vP);
              vec3 c = mix(vec3(0.16, 0.10, 0.16), vec3(0.05, 0.06, 0.16), smoothstep(-0.05, 0.7, d.y));
              float sun = pow(max(dot(d, normalize(vec3(-0.62, 0.28, -0.42))), 0.0), 6.0);
              c += vec3(1.15, 0.52, 0.18) * sun * smoothstep(0.55, 0.02, abs(d.y - 0.1));
              c += vec3(0.30, 0.16, 0.45) * pow(max(dot(d, normalize(vec3(-0.5, 0.55, -0.66))), 0.0), 18.0);
              if (d.y < -0.05) c = mix(c, vec3(0.05, 0.045, 0.05), smoothstep(-0.05, -0.6, d.y));
              gl_FragColor = vec4(c, 1.0);
            }`,
        }),
      );
      envScene.add(envSky);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.environmentTarget = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = this.environmentTarget.texture;
      pmrem.dispose();
    }

    const hemi = new THREE.HemisphereLight(0xb9d8df, 0x51402d, 1.05);
    this.hemiLight = hemi;
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xffca7a, 2.65);
    this.sunShadowQuality();
    const sc = this.sun.shadow.camera;
    sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34;
    sc.near = 1; sc.far = 170;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    // Recorte frio e discreto no protagonista: separa a silhueta do cenário sem luz chapada.
    this.playerFill = new THREE.PointLight(0xa8aef2, 2.0, 6.4, 2);
    this.scene.add(this.playerFill);
    // Preenchimento frio violeta do eclipse, sem sombra.
    const fill = new THREE.DirectionalLight(0x9fb7bd, 0.24);
    fill.position.set(30, 40, 20);
    this.eclipseFill = fill;
    this.scene.add(fill);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff9a4d, 0, 13, 1.8);
      this.scene.add(l);
      this.torchLights.push(l);
    }
    const initialWidth = canvas.parentElement?.clientWidth || canvas.clientWidth || window.innerWidth || 1;
    const initialHeight = canvas.parentElement?.clientHeight || canvas.clientHeight || window.innerHeight || 1;
    this.resize(Math.max(1, initialWidth), Math.max(1, initialHeight));
  }

  private async yieldToBrowser() {
    if (this.disposed) throw new Error("renderer descartado durante o carregamento");
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (this.disposed) throw new Error("renderer descartado durante o carregamento");
  }

  /**
   * Detalhe procedural em espaço de mundo para materiais GLB sem UVs/texturas.
   * O ruído triplanar evita esticar padrões em cilindros, pedras e peças orgânicas.
   */
  private applyProceduralSurface(material: THREE.MeshStandardMaterial) {
    if (material.userData.valdrisSurfaceApplied) return;
    const lightProfile = this.quality === 0;
    const name = material.name.toLowerCase();
    const emissive = material.emissiveIntensity > 0.25 || /vitral|cristal|chama|glow|emissive/.test(name);
    if (emissive) return;
    // Correção de cor dos props (playtest: obelisco rosa, telhado salmão,
    // pedras brancas no celular): pedra clara/reboco/telha dos GLBs são
    // claros e quentes demais sob o sol+tochas; escurece e dessatura na
    // origem, sem tocar em personagens (nomes de tecido/pele não casam).
    if (/pedra_clara|reboco/.test(name)) material.color.offsetHSL(0.015, -0.3, -0.2);
    else if (/telha/.test(name)) material.color.offsetHSL(0.01, -0.42, -0.14);
    else if (/^pedra(_v\d)?$/.test(name)) material.color.offsetHSL(0.015, -0.18, -0.11);
    else if (/capa|manto/.test(name)) { material.color.offsetHSL(0, -0.42, -0.09); material.color.multiplyScalar(0.82); }
    else if (/tecido|tunica|túnica|vestido|avental/.test(name)) material.color.offsetHSL(0, -0.16, -0.04);
    const style = /pedra|stone|rocha|rock|reboco|muro|osso|bone/.test(name) ? "stone"
      : /madeira|wood|casca|bark|musgo|moss|corda/.test(name) ? "organic"
      : /ferro|metal|aco|aço|prata|ouro|iron|steel/.test(name) ? "metal"
      : /couro|leather|tecido|tunica|túnica|capa|cloth|vestido|avental/.test(name) ? "fabric"
      : "surface";
    const strength = style === "stone" ? 0.028 : style === "organic" ? 0.032 : style === "metal" ? 0.01 : style === "fabric" ? 0.013 : 0.016;
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vValdrisWorldPosition;",
      );
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
         vec4 valdrisWorldPosition = vec4(transformed, 1.0);
         #ifdef USE_BATCHING
           valdrisWorldPosition = batchingMatrix * valdrisWorldPosition;
         #endif
         #ifdef USE_INSTANCING
           valdrisWorldPosition = instanceMatrix * valdrisWorldPosition;
         #endif
         valdrisWorldPosition = modelMatrix * valdrisWorldPosition;
         vValdrisWorldPosition = valdrisWorldPosition.xyz;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>
         varying vec3 vValdrisWorldPosition;
         float valdrisHash(vec3 p) {
           p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
           p *= 17.0;
           return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
         }
         float valdrisNoise(vec3 p) {
           vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
           return mix(mix(mix(valdrisHash(i), valdrisHash(i + vec3(1,0,0)), f.x),
                           mix(valdrisHash(i + vec3(0,1,0)), valdrisHash(i + vec3(1,1,0)), f.x), f.y),
                      mix(mix(valdrisHash(i + vec3(0,0,1)), valdrisHash(i + vec3(1,0,1)), f.x),
                           mix(valdrisHash(i + vec3(0,1,1)), valdrisHash(i + vec3(1,1,1)), f.x), f.y), f.z);
         }`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec3 valdrisP = vValdrisWorldPosition * ${style === "organic" ? "vec3(1.3, 3.2, 1.3)" : "vec3(1.5)"};
         // Ruído procedural limpo (técnica 1): só manchas largas de
         // desgaste, sem oitava fina — nada de granulado na imagem.
         float valdrisBroad = valdrisNoise(valdrisP) * 0.82
           + valdrisNoise(valdrisP * 1.9 + 17.0) * 0.18;
         float valdrisGrain = (valdrisBroad - 0.5) * ${strength.toFixed(3)} * 2.0;
         diffuseColor.rgb *= 1.0 + valdrisGrain;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         roughnessFactor = clamp(roughnessFactor + (valdrisBroad - 0.5) * ${style === "metal" ? "0.14" : "0.11"}, 0.04, 1.0);`,
      );
    };
    material.customProgramCacheKey = () => `valdris-surface-${style}-${strength}-${lightProfile ? "light" : "full"}`;
    material.userData.valdrisSurfaceApplied = true;
    material.needsUpdate = true;
  }

  /**
   * Detalhe fino do chão em espaço de mundo, direto no shader do material:
   * o atlas do mundo inteiro é borrado de perto, então camadas de ruído
   * (manchas, grão e cascalho) devolvem textura sem textura nova na memória
   * e sem passe extra — custo de poucos hashes por pixel, também no perfil
   * leve (com uma oitava a menos). O grão fino some com a distância para
   * não cintilar no horizonte.
   */
  private applyGroundDetail(material: THREE.MeshStandardMaterial) {
    // Anti-tiling barato: a segunda amostra entra rotacionada (~37°) e em
    // outra escala, quebrando a repetição sem hex/stochastic tiling (caro
    // no celular) e sem triplanar (o chão é plano; triplanar é 3x o custo
    // e só compensa em rocha inclinada).
    // Imagem limpa: nenhuma oitava fina — o detalhe vive em manchas
    // largas/médias suaves, sem grão, sem pontilhado, sem cintilar.
    const fineOctave = `vec2 valdrisRot = mat2(0.8, -0.6, 0.6, 0.8) * valdrisP;
         float valdrisFine = mix(valdrisGroundNoise(valdrisP * 2.6),
           valdrisGroundNoise(valdrisRot * 3.4 + 19.4), 0.5);
         float valdrisGrain = 0.5;`;
    const speckle = `float valdrisPebble = 0.0;
         float valdrisLeaf = 0.0;
         // Rachadura larga e rara, só no solo seco — sem fio fino granulado.
         float valdrisCrack = smoothstep(0.02, 0.0, abs(valdrisGroundNoise(valdrisP * 1.4 + 57.0) - 0.5))
           * smoothstep(0.55, 0.85, valdrisBroad);`;
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vValdrisGroundPos;",
      );
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
         vValdrisGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>
         varying vec3 vValdrisGroundPos;
         float valdrisGroundHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
         }
         float valdrisGroundNoise(vec2 p) {
           vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
           return mix(mix(valdrisGroundHash(i), valdrisGroundHash(i + vec2(1, 0)), f.x),
                      mix(valdrisGroundHash(i + vec2(0, 1)), valdrisGroundHash(i + vec2(1, 1)), f.x), f.y);
         }`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         vec2 valdrisP = vValdrisGroundPos.xz;
         float valdrisDist = length(vValdrisGroundPos - cameraPosition);
         float valdrisFade = clamp(exp(-valdrisDist * 0.028), 0.0, 1.0);
         // Macro variation (far scale): manchas enormes e frias que quebram
         // o marrom uniforme de longe; o detalhe fino (near scale) só vive
         // perto da câmera e some com a distância para não cintilar.
         // Domain warp: as manchas entortam como terra de verdade, sem
         // grade nem repetição óbvia do ruído.
         vec2 valdrisWarp = vec2(valdrisGroundNoise(valdrisP * 0.06 + 5.2),
           valdrisGroundNoise(valdrisP * 0.06 + 9.7)) - 0.5;
         float valdrisMacro = valdrisGroundNoise(valdrisP * 0.045 + valdrisWarp * 2.4 + 3.1);
         float valdrisBroad = valdrisGroundNoise(valdrisP * 0.32);
         float valdrisMid = mix(valdrisGroundNoise(valdrisP * 1.7 + 31.7),
           valdrisGroundNoise(mat2(0.8, -0.6, 0.6, 0.8) * valdrisP * 2.3 + 11.2), 0.45);
         ${fineOctave}
         ${speckle}
         // Height-blend simplificado: onde a "altura" procedural é alta, a
         // cinza/pedra clara vence a terra escura com transição firme (não
         // o borrão linear do splat comum); embaixo, AO de contato escurece
         // as depressões e assenta o chão.
         float valdrisHeightMix = smoothstep(0.42, 0.72,
           valdrisBroad * 0.55 + valdrisMid * 0.45);
         float valdrisDetail = (valdrisMacro - 0.5) * 0.13
           + (valdrisBroad - 0.5) * 0.09
           + (valdrisMid - 0.5) * (0.03 + 0.03 * valdrisFade)
           + (valdrisFine - 0.5) * 0.016 * valdrisFade
           - valdrisCrack * 0.045 * valdrisFade;
         diffuseColor.rgb *= 1.0 + valdrisDetail;
         // Paleta dessaturada e fria por cima do albedo do bioma: cinza-azul
         // nas depressões, pedra/cinza clara nos altos — sem o véu marrom.
         diffuseColor.rgb *= mix(vec3(0.86, 0.92, 1.04), vec3(1.07, 1.05, 1.0), valdrisHeightMix);
         diffuseColor.rgb *= mix(vec3(0.94, 0.97, 1.05), vec3(1.05, 1.01, 0.95), valdrisMacro);
         diffuseColor.rgb *= mix(vec3(1.0), vec3(1.06, 0.97, 0.86), valdrisLeaf * valdrisFade * 0.7);
         float valdrisContactAO = smoothstep(0.62, 0.18, valdrisFine) * 0.055 * valdrisFade;
         diffuseColor.rgb *= 1.0 - valdrisContactAO;
         // Altura procedural p/ relevo na normal (pedra, grão e rachadura).
         float valdrisHeight = valdrisFine * 0.5 - valdrisCrack * 0.5;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         // Rugosidade viva (técnica 3): depressão úmida vira espelho fosco
         // do céu, alto seco continua fosco — o chão brilha em placas.
         float valdrisWet = smoothstep(0.6, 0.28, valdrisBroad * 0.6 + valdrisMacro * 0.4);
         roughnessFactor = clamp(roughnessFactor - valdrisWet * 0.26
           + (valdrisMid - 0.5) * 0.08, 0.06, 1.0);`,
      );
      // Relevo PBR fino: perturba a normal com o gradiente da altura
      // procedural — pedras e grão pegam luz sem geometria nem textura nova.
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         {
           vec3 valdrisQ0 = dFdx(vValdrisGroundPos);
           vec3 valdrisQ1 = dFdy(vValdrisGroundPos);
           float valdrisH0 = dFdx(valdrisHeight) * 0.13 * valdrisFade;
           float valdrisH1 = dFdy(valdrisHeight) * 0.13 * valdrisFade;
           vec3 valdrisR1 = cross(valdrisQ1, normal);
           vec3 valdrisR2 = cross(normal, valdrisQ0);
           float valdrisDet = dot(valdrisQ0, valdrisR1);
           vec3 valdrisGrad = sign(valdrisDet) * (valdrisH0 * valdrisR1 + valdrisH1 * valdrisR2);
           normal = normalize(abs(valdrisDet) * normal - valdrisGrad);
         }`,
      );
    };
    material.customProgramCacheKey = () => "valdris-ground-v7-limpo";
  }

  private async loadTextureImages() {
    await Promise.all((Object.entries(TEXTURE_URLS) as [TextureName, string][]).map(async ([name, url]) => {
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch { /* textura procedural cobre a falha */ }
      if (img.naturalWidth > 0) this.textureImages.set(name, img);
    }));
  }

  private threeTexture(url: string, srgb = true): THREE.Texture {
    const tex = new THREE.TextureLoader().load(url);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(this.quality === 2 ? 8 : 4, this.renderer.capabilities.getMaxAnisotropy());
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  /** Aplica textura CC0 real nos materiais dos GLBs pelo nome da peça. */
  private applyModelTextures(material: THREE.MeshStandardMaterial) {
    if (material.map || material.userData.valdrisTexApplied) return;
    const name = material.name.toLowerCase();
    const pick = /telha|roof/.test(name) ? [roofDiff, roofNor]
      : /reboco|plaster|parede/.test(name) ? [plasterDiff, null]
      : /madeira|wood|timber|porta/.test(name) ? [woodDiff, woodNor]
      : /pedra|stone|rocha|muro/.test(name) ? [castleDiff, castleNor]
      : /casca|bark/.test(name) ? [barkDiff, barkNor]
      : null;
    if (!pick) return;
    material.map = this.threeTexture(pick[0] as string);
    material.map.repeat.set(2, 2);
    if (pick[1]) {
      material.normalMap = this.threeTexture(pick[1] as string, false);
      material.normalMap.repeat.set(2, 2);
      material.normalScale = new THREE.Vector2(0.42, 0.42);
    }
    // Textura fotográfica clara demais para o eclipse: tinge para a paleta.
    material.color.multiply(new THREE.Color(0x7d8492));
    material.userData.valdrisTexApplied = true;
    material.needsUpdate = true;
  }

  async init(onProgress?: (label: string) => void): Promise<void> {
    // Cede a thread entre as etapas pesadas: a tela de carregamento pinta o
    // progresso e o celular não congela num bloco síncrono só.
    const step = async (label: string) => {
      if (this.disposed) throw new Error("renderer descartado durante o carregamento");
      onProgress?.(label);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (this.disposed) throw new Error("renderer descartado durante o carregamento");
    };
    onProgress?.("Carregando texturas de Valdris…");
    await this.loadTextureImages();
    const loader = new GLTFLoader();
    const urls: Record<string, string> = {
      casa: casaUrl, portao: portaoUrl,
      fachada: fachadaUrl, lapideRedonda: lapideRedondaUrl,
      lapideCruz: lapideCruzUrl, lapideObelisco: lapideObeliscoUrl,
      mausoleu: mausoleuUrl, tocha: tochaUrl, bau: bauUrl, altar: altarUrl,
      rochas: rochasUrl,
    };
    const total = Object.keys(urls).length;
    let loaded = 0;
    onProgress?.(`Carregando o cenário 3D… 0/${total}`);
    const entries = Object.entries(urls);
    // Lotes pequenos: 21 GLBs de uma vez saturam rede/memória no celular e
    // competem com a pintura da tela de carregamento.
    for (let start = 0; start < entries.length; start += 4) {
      await Promise.all(entries.slice(start, start + 4).map(async ([name, url]) => {
        const gltf = await loader.loadAsync(url);
        loaded += 1;
        onProgress?.(`Carregando o cenário 3D… ${loaded}/${total}`);
        const scene = gltf.scene as THREE.Group;
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                this.applyModelTextures(m);
                this.applyProceduralSurface(m);
                m.envMapIntensity = 0.8;
                // Texturas com anisotropia moderada ficam mais nítidas em ângulos rasantes.
                const maps = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap];
                const qualityCap = this.quality === 2 ? 8 : this.quality === 1 ? 4 : 2;
                const maxAnisotropy = Math.min(qualityCap, this.renderer.capabilities.getMaxAnisotropy());
                for (const texture of maps) {
                  if (texture) texture.anisotropy = maxAnisotropy;
                }
              }
            }
          }
        });
        this.models.set(name, scene);
      }));
      await this.yieldToBrowser();
    }
    await step("Pintando o céu do eclipse…");
    this.buildSky();
    await step("Erguendo o chão de Valdris…");
    await this.buildGround();
    this.buildMapBorder();
    await step("Levantando vilas e ruínas…");
    await this.buildEnvironment();
    await step("Semeando a vegetação…");
    await this.buildGroundCover();
    await step("Chamando Kael e os moradores…");
    await this.buildActors();
    await step("Acendendo tochas e efeitos…");
    await this.buildEffects();
    // Compila os shaders ainda na tela de carregamento, não no primeiro
    // quadro jogável (era um congelamento logo ao entrar).
    await step("Acendendo o eclipse…");
    // Não compile a cena inteira: sem compilação paralela de shaders, isso
    // congelava a entrada numa tela preta. O primeiro quadro compila só o
    // que está visível/perto, com o carregamento já pintado.
  }

  private sunShadowQuality() {
    this.sun.shadow.mapSize.set(this.quality === 2 ? 2048 : 1024, this.quality === 2 ? 2048 : 1024);
    this.sun.shadow.radius = this.quality === 2 ? 6 : 3;
    this.sun.castShadow = this.quality > 0;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((object) => {
      if (object instanceof Reflector) object.getRenderTarget().dispose();
      const renderable = object as THREE.Object3D & {
        geometry?: THREE.BufferGeometry;
        material?: THREE.Material | THREE.Material[];
      };
      if (renderable.geometry) geometries.add(renderable.geometry);
      if (renderable.material) {
        const list = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
        for (const material of list) {
          materials.add(material);
          for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) textures.add(value);
          }
        }
      }
    });
    this.bloom?.dispose();
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.environmentTarget) this.environmentTarget.dispose();
    else if (this.scene.environment) textures.add(this.scene.environment);
    for (const texture of this.floaterTexCache.values()) texture.dispose();
    this.floaterTexCache.clear();
    for (const texture of textures) texture.dispose();
    this.environmentTarget = null;
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
    this.renderer.dispose();
    // Libera o contexto WebGL ao sair da partida, evitando acumular contextos
    // quando o jogador volta ao menu e inicia outra campanha.
    this.renderer.forceContextLoss();
  }

  /** Direção de visão da câmera no mapa (rad): o joystick é relativo a ela. */
  getCameraYaw(): number {
    return this.orbit.yaw;
  }

  /** Arrasto do jogador gira a câmera ao redor do Kael (orbital livre). */
  orbitBy(dx: number, dy: number) {
    this.orbit = applyOrbitDrag(this.orbit, dx, dy);
  }

  /** Pinça/roda do mouse aproxima ou afasta a câmera. */
  zoomBy(factor: number) {
    this.orbit = applyOrbitZoom(this.orbit, factor);
  }

  /** Toque duplo: recentraliza atrás do Kael, a pedido do jogador. */
  recenterCamera() {
    this.orbit = recenterOrbit(this.orbit);
  }

  getDiagnostics() {
    const info = this.renderer.info;
    return {
      quality: this.quality,
      qualityCap: this.qualityCap,
      pixelRatio: this.renderer.getPixelRatio(),
      performance: {
        // Tempo de CPU até a submissão do render; não representa conclusão da GPU.
        cpuRenderSubmitMs: Number(this.renderFrameMs.toFixed(2)),
        // FPS calculado pelo delta do requestAnimationFrame (ritmo de quadros).
        framePacingFps: Number(this.renderFps.toFixed(1)),
        smoothedFramePacingFps: Number(this.smoothedFps.toFixed(1)),
        qualityChanges: this.qualityChanges,
      },
      render: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        points: info.render.points,
        lines: info.render.lines,
      },
      memory: {
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      camera: {
        mode: "orbital-livre",
        yaw: Number(this.orbit.yaw.toFixed(3)),
        pitch: Number(this.orbit.pitch.toFixed(3)),
        dist: Number(this.orbit.dist.toFixed(2)),
        idleSec: Number(this.orbit.idle.toFixed(1)),
        playerAngle: Number(this.lastPlayerAngle.toFixed(3)),
        behindDiffDeg: Number((Math.abs(Math.atan2(
          Math.sin(this.lastPlayerAngle - this.orbit.yaw),
          Math.cos(this.lastPlayerAngle - this.orbit.yaw),
        )) * 180 / Math.PI).toFixed(1)),
      },
      shadowMapSize: this.sun.shadow.mapSize.x,
      postProcessing: this.composer ? ["RenderPass", "UnrealBloomPass", "FilmGradePass", "OutputPass"] : ["DirectRender+CSSGrade"],
      techniques12: ["ruido-procedural-limpo","normal-maps-suaves","roughness-contraste","ao-contato","ceu-hdri-eclipse","sombras-suaves-longas","reflexo-planar-pocas","dispersao-nevoa-leve","particulas-passo-dash-brasas","volumetrica-fachos-leves","motion-blur-sutil-rastro","color-grade-limpo-sem-granulado"],
      bloom: this.bloom ? {
        strength: this.bloom.strength,
        radius: this.bloom.radius,
        threshold: this.bloom.threshold,
      } : null,
    };
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    const dprCap = this.quality === 2 ? 1.75 : this.quality === 1 ? 1.35 : 1.0;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, dprCap);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(w, h);
    }
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ---- céu, eclipse, estrelas ---------------------------------------------
  private glowTexture(inner: string, outer: string): THREE.Texture {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, inner);
    grad.addColorStop(1, outer);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  private buildSky() {
    // Cúpula com gradiente de eclipse (violeta no horizonte, quase preto no topo).
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x0a0d24) },
        mid: { value: new THREE.Color(0x2c2347) },
        horizon: { value: new THREE.Color(0x6b3a4d) },
      },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 horizon;
        void main(){ vec3 dir = normalize(vP); float h = dir.y;
          vec3 c = h > 0.25 ? mix(mid, top, smoothstep(0.25, 0.85, h)) : mix(horizon, mid, smoothstep(-0.08, 0.25, h));
          // Fim de tarde: faixa âmbar larga em volta do eclipse (noroeste),
          // o mesmo lado de onde vem a luz do sol e o reflexo do HDRI.
          float sunAmount = pow(max(dot(dir, normalize(vec3(-0.62, 0.16, -0.42))), 0.0), 3.0);
          c += vec3(0.85, 0.36, 0.10) * sunAmount * smoothstep(0.5, 0.0, abs(h - 0.06));
          c += vec3(0.35, 0.12, 0.28) * pow(max(dot(dir, normalize(vec3(-0.62, 0.3, -0.42))), 0.0), 8.0);
          float ribbon = exp(-pow((h - (0.19 + 0.035 * sin(vP.x * 0.018 + vP.z * 0.012))), 2.0) / 0.0018);
          float veil = 0.5 + 0.5 * sin(vP.x * 0.031 + vP.z * 0.017 + sin(vP.z * 0.009) * 2.0);
          c += vec3(0.09, 0.05, 0.17) * ribbon * veil;
          gl_FragColor = vec4(c, 1.0); }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 24, 16), skyMat);
    sky.frustumCulled = false;
    this.skyDome = sky;
    this.scene.add(sky);

    // Eclipse: disco negro + coroa dourada/violeta, sempre a noroeste.
    const group = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(7, 48),
      new THREE.MeshBasicMaterial({ color: 0x020208, fog: false }),
    );
    const coronaTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d") as CanvasRenderingContext2D;
      const grad = g.createRadialGradient(128, 128, 58, 128, 128, 128);
      grad.addColorStop(0, "rgba(255,190,90,0)");
      grad.addColorStop(0.18, "rgba(255,190,90,0.95)");
      grad.addColorStop(0.3, "rgba(167,110,255,0.55)");
      grad.addColorStop(1, "rgba(90,50,180,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      return new THREE.CanvasTexture(c);
    })();
    const corona = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: coronaTex, transparent: true, depthWrite: false, fog: false }),
    );
    corona.scale.setScalar(42);
    group.add(corona, disc);
    this.eclipse = group;
    this.scene.add(group);

    // Estrelas fracas.
    const rnd = mulberry32(777);
    const pos = new Float32Array(500 * 3);
    for (let i = 0; i < 500; i++) {
      const a = rnd() * Math.PI * 2;
      const e = 0.15 + rnd() * 1.2;
      const r = 300;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xaab6e8, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false }),
    );
    stars.frustumCulled = false;
    this.scene.add(stars);
  }

  // Mapas PBR gerados localmente: sem downloads, licenças ou dependências.
  /**
   * Gera mapas PBR alinhados ao atlas real do terreno.
   * A altura deriva do albedo do próprio bioma + microgrão determinístico,
   * evitando um normal genérico repetido sobre neve, lama e pedra.
   */
  private async makeGroundDetailMaps(albedoCanvas: HTMLCanvasElement) {
    const width = this.quality === 2 ? 1536 : this.quality === 1 ? 1152 : 768;
    const height = Math.max(1, Math.round(width * albedoCanvas.height / albedoCanvas.width));
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    const sourceCtx = source.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    sourceCtx.drawImage(albedoCanvas, 0, 0, width, height);
    const sourcePixels = sourceCtx.getImageData(0, 0, width, height).data;
    const normalCanvas = document.createElement("canvas");
    const roughCanvas = document.createElement("canvas");
    const bumpCanvas = document.createElement("canvas");
    for (const canvas of [normalCanvas, roughCanvas, bumpCanvas]) {
      canvas.width = width;
      canvas.height = height;
    }
    const ng = normalCanvas.getContext("2d") as CanvasRenderingContext2D;
    const rg = roughCanvas.getContext("2d") as CanvasRenderingContext2D;
    const bg = bumpCanvas.getContext("2d") as CanvasRenderingContext2D;
    const normal = ng.createImageData(width, height);
    const rough = rg.createImageData(width, height);
    const bump = bg.createImageData(width, height);
    const heightField = new Float32Array(width * height);
    const hash = (x: number, y: number) => {
      let n = Math.imul(x + 9137, 374761393) ^ Math.imul(y + 4271, 668265263);
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    };
    for (let y = 0; y < height; y++) {
      if (y > 0 && y % 48 === 0) await this.yieldToBrowser();
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const p = i * 4;
        const r = sourcePixels[p] as number;
        const g = sourcePixels[p + 1] as number;
        const b = sourcePixels[p + 2] as number;
        const luminance = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;
        const grain = hash(Math.floor(x / 6), Math.floor(y / 6));
        // Relevo amplo do albedo + variação em blocos largos: sem grão por pixel.
        heightField[i] = luminance * 0.8 + grain * 0.025;
        // Neve e gelo: ligeiramente menos ásperos; húmus/vegetação: mais rugosos.
        const isCold = b > r * 1.06 && b > g * 0.98;
        const isOrganic = g > r * 1.08 && g > b * 0.82;
        const baseRoughness = isCold ? 112 : isOrganic ? 242 : 202;
        const roughValue = clamp(baseRoughness + (grain - 0.5) * 10, 64, 252);
        rough.data[p] = roughValue;
        rough.data[p + 1] = roughValue;
        rough.data[p + 2] = roughValue;
        rough.data[p + 3] = 255;
        const bumpValue = Math.round(clamp(heightField[i] * 255, 0, 255));
        bump.data[p] = bumpValue;
        bump.data[p + 1] = bumpValue;
        bump.data[p + 2] = bumpValue;
        bump.data[p + 3] = 255;
      }
    }
    for (let y = 0; y < height; y++) {
      if (y > 0 && y % 48 === 0) await this.yieldToBrowser();
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const p = i * 4;
        const left = heightField[y * width + Math.max(0, x - 1)] as number;
        const right = heightField[y * width + Math.min(width - 1, x + 1)] as number;
        const up = heightField[Math.max(0, y - 1) * width + x] as number;
        const down = heightField[Math.min(height - 1, y + 1) * width + x] as number;
        const nx = clamp((left - right) * 0.85, -0.34, 0.34);
        const ny = clamp((up - down) * 0.85, -0.34, 0.34);
        const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
        normal.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
        normal.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normal.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normal.data[p + 3] = 255;
      }
    }
    ng.putImageData(normal, 0, 0);
    rg.putImageData(rough, 0, 0);
    bg.putImageData(bump, 0, 0);
    const normalTexture = new THREE.CanvasTexture(normalCanvas);
    const roughnessTexture = new THREE.CanvasTexture(roughCanvas);
    const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
    for (const texture of [normalTexture, roughnessTexture, bumpTexture]) {
      texture.colorSpace = THREE.NoColorSpace;
      texture.anisotropy = Math.min(this.quality === 2 ? 8 : 4, this.renderer.capabilities.getMaxAnisotropy());
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
    }
    return { normal: normalTexture, roughness: roughnessTexture, bump: bumpTexture };
  }

  /** Limite do mundo tampado com montanhas e floresta densa na névoa —
   *  nada de faixa preta: o reino termina em cordilheira do eclipse. */
  private buildMapBorder() {
    const rnd = mulberry32(987654);
    const peaks: { x: number; z: number; h: number; r: number; rot: number }[] = [];
    const pines: { x: number; z: number; h: number }[] = [];
    const W = WORLD_W * S, H = WORLD_H * S;
    const step = 8.5;
    for (let d = -W / 2 - 30; d <= W / 2 + 30; d += step) {
      for (const side of [-1, 1]) {
        peaks.push({ x: d + (rnd() - 0.5) * 5, z: side * (H / 2 + 16 + rnd() * 22), h: 17 + rnd() * 20, r: 11 + rnd() * 9, rot: rnd() * 6.28 });
        peaks.push({ x: d + (rnd() - 0.5) * 6, z: side * (H / 2 + 38 + rnd() * 26), h: 26 + rnd() * 24, r: 16 + rnd() * 12, rot: rnd() * 6.28 });
        pines.push({ x: d + (rnd() - 0.5) * 7, z: side * (H / 2 + 5 + rnd() * 8), h: 5.5 + rnd() * 4 });
      }
    }
    for (let d = -H / 2 - 30; d <= H / 2 + 30; d += step) {
      for (const side of [-1, 1]) {
        peaks.push({ x: side * (W / 2 + 16 + rnd() * 22), z: d + (rnd() - 0.5) * 5, h: 17 + rnd() * 20, r: 11 + rnd() * 9, rot: rnd() * 6.28 });
        peaks.push({ x: side * (W / 2 + 38 + rnd() * 26), z: d + (rnd() - 0.5) * 6, h: 26 + rnd() * 24, r: 16 + rnd() * 12, rot: rnd() * 6.28 });
        pines.push({ x: side * (W / 2 + 5 + rnd() * 8), z: d + (rnd() - 0.5) * 7, h: 5.5 + rnd() * 4 });
      }
    }
    const peakGeo = new THREE.ConeGeometry(1, 1, 7, 3);
    {
      const pos = peakGeo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const n = Math.sin(v.x * 6.3 + v.y * 4.1) * Math.cos(v.z * 5.7 - v.y * 3.3);
        v.x *= 1 + n * 0.16; v.z *= 1 - n * 0.13;
        pos.setXYZ(i, v.x, v.y, v.z);
        const snow = THREE.MathUtils.smoothstep(v.y, 0.18, 0.48);
        colors[i * 3] = 0.16 + snow * 0.62;
        colors[i * 3 + 1] = 0.19 + snow * 0.66;
        colors[i * 3 + 2] = 0.27 + snow * 0.7;
      }
      peakGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      peakGeo.computeVertexNormals();
    }
    peakGeo.translate(0, 0.5, 0);
    const peakMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, flatShading: true });
    const peakMesh = new THREE.InstancedMesh(peakGeo, peakMat, peaks.length);
    const pineGeo = new THREE.ConeGeometry(1, 1, 9, 2);
    pineGeo.translate(0, 0.5, 0);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x1d3329, roughness: 0.97 });
    const pineMesh = new THREE.InstancedMesh(pineGeo, pineMat, pines.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const col = new THREE.Color();
    peaks.forEach((p, i) => {
      e.set(0, p.rot, 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(p.x, -1.2, p.z), q, new THREE.Vector3(p.r, p.h, p.r));
      peakMesh.setMatrixAt(i, m4);
      peakMesh.setColorAt(i, col.setHSL(0.68 + rnd() * 0.05, 0.24, 0.5 + rnd() * 0.22));
    });
    pines.forEach((p, i) => {
      e.set(0, rnd() * 6.28, 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(p.x, -0.4, p.z), q, new THREE.Vector3(p.h * 0.34, p.h, p.h * 0.34));
      pineMesh.setMatrixAt(i, m4);
      pineMesh.setColorAt(i, col.setHSL(0.38 + rnd() * 0.06, 0.34, 0.42 + rnd() * 0.2));
    });
    peakMesh.instanceMatrix.needsUpdate = true;
    pineMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(peakMesh, pineMesh);
  }

  // ---- chão com textura procedural (regiões, estradas, ruído) -------------
  private async buildGround() {
    // Resolução do atlas acompanha o orçamento de memória do perfil gráfico.
    const W = this.quality === 2 ? 3072 : this.quality === 1 ? 2304 : 1760;
    const H = this.quality === 2 ? 2230 : this.quality === 1 ? 1670 : 1280;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    const px = W / WORLD_W;
    const py = H / WORLD_H;
    for (const r of REGIONS) {
      await this.yieldToBrowser();
      g.fillStyle = r.ground;
      g.fillRect(r.x * px, r.y * py, r.w * px, r.h * py);
      // Textura real CC0 por bioma, tingida para a paleta do eclipse:
      // padrão repetido em escala grande + véu da cor do bioma por cima.
      {
        const texName: TextureName = r.id === "coroa-boreal" ? "snow"
          : r.id === "costa-cinzas" || r.id === "ermos-leste" || r.id === "planalto" ? "sand"
          : r.id === "catedral" ? "castle"
          : r.id === "vila" ? "grass"
          : "forest";
        const img = this.textureImages.get(texName);
        if (img) {
          const pattern = g.createPattern(img, "repeat");
          if (pattern) {
            const tile = (r.id === "catedral" ? 300 : 300) * px;
            pattern.setTransform(new DOMMatrix().scale(tile / img.naturalWidth, tile / img.naturalHeight));
            g.save();
            g.beginPath(); g.rect(r.x * px, r.y * py, r.w * px, r.h * py); g.clip();
            g.globalAlpha = r.id === "catedral" ? 0.55 : 0.34;
            g.fillStyle = pattern;
            g.fillRect(r.x * px, r.y * py, r.w * px, r.h * py);
            g.globalAlpha = 0.58;
            g.fillStyle = r.ground;
            g.fillRect(r.x * px, r.y * py, r.w * px, r.h * py);
            g.restore();
            g.globalAlpha = 1;
          }
        }
      }
      g.fillStyle = r.groundAlt;
      const rnd = mulberry32(r.x + r.y + 13);
      for (let i = 0; i < 90; i++) {
        const bx = (r.x + rnd() * r.w) * px;
        const by = (r.y + rnd() * r.h) * py;
        const br = (40 + rnd() * 150) * px;
        g.globalAlpha = 0.16 + rnd() * 0.2;
        g.beginPath();
        g.ellipse(bx, by, br, br * 0.6, rnd() * 3, 0, Math.PI * 2);
        g.fill();
      }
      // Assinatura visual própria de cada bioma: neve em placas, litoral
      // com manchas minerais e terras crepusculares com veios de cinza violeta.
      if (r.id === "coroa-boreal") {
        for (let i = 0; i < 260; i++) {
          const bx = (r.x + rnd() * r.w) * px;
          const by = (r.y + rnd() * r.h) * py;
          const rx = (18 + rnd() * 90) * px;
          const ry = rx * (0.3 + rnd() * 0.45);
          g.fillStyle = i % 4 === 0 ? "rgba(225,239,246,0.2)" : "rgba(145,174,190,0.12)";
          g.beginPath(); g.ellipse(bx, by, rx, ry, rnd() * 3, 0, Math.PI * 2); g.fill();
        }
      } else if (r.id === "costa-cinzas") {
        for (let i = 0; i < 190; i++) {
          const bx = (r.x + rnd() * r.w) * px;
          const by = (r.y + rnd() * r.h) * py;
          const rx = (24 + rnd() * 100) * px;
          g.fillStyle = i % 3 === 0 ? "rgba(164,184,190,0.12)" : "rgba(121,105,91,0.13)";
          g.beginPath(); g.ellipse(bx, by, rx, rx * 0.34, rnd() * 3, 0, Math.PI * 2); g.fill();
        }
      } else if (r.id === "terras-crepusculo") {
        for (let i = 0; i < 150; i++) {
          const bx = (r.x + rnd() * r.w) * px;
          const by = (r.y + rnd() * r.h) * py;
          g.strokeStyle = i % 2 ? "rgba(151,116,177,0.16)" : "rgba(190,139,94,0.12)";
          g.lineWidth = 1.2;
          g.beginPath(); g.moveTo(bx, by);
          g.quadraticCurveTo(bx + (rnd() - .5) * 50 * px, by + (rnd() - .5) * 50 * py, bx + (rnd() - .5) * 110 * px, by + (rnd() - .5) * 110 * py);
          g.stroke();
        }
      } else if (r.id === "ermos-leste") {
        for (let i = 0; i < 120; i++) {
          const bx = (r.x + rnd() * r.w) * px;
          const by = (r.y + rnd() * r.h) * py;
          g.fillStyle = "rgba(194,158,112,0.1)";
          g.beginPath(); g.ellipse(bx, by, 30 * px, 12 * py, rnd() * 3, 0, Math.PI * 2); g.fill();
        }
      }
      // Microdetalhes de superfície por bioma: cascalho, húmus, neve e cinza mineral.
      const palette = r.id === "coroa-boreal"
        ? ["rgba(225,238,245,0.23)", "rgba(119,148,164,0.2)", "rgba(53,68,80,0.18)"]
        : r.id === "floresta" || r.id === "charco"
          ? ["rgba(96,119,77,0.22)", "rgba(9,18,13,0.28)", "rgba(150,132,92,0.12)"]
          : r.id === "costa-cinzas"
            ? ["rgba(178,188,191,0.2)", "rgba(77,91,103,0.22)", "rgba(155,123,94,0.16)"]
            : r.id === "terras-crepusculo"
              ? ["rgba(165,124,190,0.2)", "rgba(79,60,105,0.22)", "rgba(188,143,99,0.14)"]
              : ["rgba(174,164,142,0.16)", "rgba(10,12,18,0.24)", "rgba(125,112,91,0.2)"];
      const microCount = this.quality === 2 ? 34 : this.quality === 1 ? 24 : 14;
      for (let i = 0; i < microCount; i++) {
        const bx = (r.x + rnd() * r.w) * px;
        const by = (r.y + rnd() * r.h) * py;
        const radius = 2.4 + rnd() * 5.2;
        g.fillStyle = palette[Math.floor(rnd() * palette.length)] as string;
        g.beginPath();
        g.ellipse(bx, by, radius * (0.7 + rnd()), radius * (0.35 + rnd() * 0.45), rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    // Lajes irregulares da Catedral: juntas quebradas, sem grade rígida.
    g.save();
    g.beginPath(); g.rect(2000 * px, 0, 1600 * px, 1400 * py); g.clip();
    g.strokeStyle = "rgba(8,11,19,0.48)";
    g.lineWidth = 1.35;
    for (let row = 0; row < 15; row++) {
      const y = row * 96 + 18;
      g.beginPath(); g.moveTo(2000 * px, y * py);
      let x = 2000;
      while (x < 3600) {
        x += 95 + ((row * 37 + Math.floor(x / 95) * 19) % 42);
        g.lineTo(Math.min(3600, x) * px, (y + ((row % 2) ? 8 : -6)) * py);
      }
      g.stroke();
      for (let col = 0; col < 16; col++) {
        const sx = 2020 + col * 102 + (row % 2) * 46;
        const sy = y + ((col * 13 + row * 7) % 38);
        g.beginPath(); g.moveTo(sx * px, sy * py); g.lineTo((sx + 18 + (col % 4) * 7) * px, (sy + 12) * py); g.stroke();
      }
    }
    g.restore();
    // Praça da vila.
    g.fillStyle = "#333947";
    g.beginPath();
    g.ellipse(650 * px, 2120 * py, 300 * px, 230 * py, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(12,12,18,0.5)";
    for (let r = 60; r < 300; r += 55) {
      g.beginPath();
      g.ellipse(650 * px, 2120 * py, r * px, r * 0.77 * py, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // Praças das novas cidades: piso de pedra com anéis e juntas radiais.
    const townPlazas = [
      { x: 2240, y: 4920, rx: 205, ry: 158, color: "#393a43" },
      { x: 7040, y: 760, rx: 190, ry: 146, color: "#39434a" },
      { x: 7660, y: 5660, rx: 210, ry: 162, color: "#3c3548" },
    ];
    for (const town of townPlazas) {
      const cx = town.x * px, cy = town.y * py;
      g.fillStyle = "rgba(7,9,14,0.45)";
      g.beginPath(); g.ellipse(cx, cy, (town.rx + 15) * px, (town.ry + 15) * py, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = town.color;
      g.beginPath(); g.ellipse(cx, cy, town.rx * px, town.ry * py, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(9,11,17,0.48)"; g.lineWidth = 1.4;
      for (let ring = 48; ring < town.rx; ring += 42) {
        g.beginPath(); g.ellipse(cx, cy, ring * px, ring * (town.ry / town.rx) * py, 0, 0, Math.PI * 2); g.stroke();
      }
      for (let spoke = 0; spoke < 16; spoke++) {
        const a = spoke * Math.PI / 8;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * 26 * px, cy + Math.sin(a) * 26 * py);
        g.lineTo(cx + Math.cos(a) * town.rx * px, cy + Math.sin(a) * town.ry * py);
        g.stroke();
      }
    }
    // Piso da Cripta do Arquiteto: pedra medieval CC0 + tapete do corredor.
    {
      const img = this.textureImages.get("castle");
      const dx = (DUNGEON.x - DUNGEON.w / 2) * px, dy = (DUNGEON.y - DUNGEON.h / 2) * py;
      const dw = DUNGEON.w * px, dh = DUNGEON.h * py;
      g.fillStyle = "#241f31";
      g.fillRect(dx, dy, dw, dh);
      if (img) {
        const pattern = g.createPattern(img, "repeat");
        if (pattern) {
          pattern.setTransform(new DOMMatrix().scale((300 * px) / img.naturalWidth, (300 * py) / img.naturalHeight));
          g.save();
          g.beginPath(); g.rect(dx, dy, dw, dh); g.clip();
          g.globalAlpha = 0.66; g.fillStyle = pattern; g.fillRect(dx, dy, dw, dh);
          g.globalAlpha = 0.42; g.fillStyle = "#2c2440"; g.fillRect(dx, dy, dw, dh);
          g.restore(); g.globalAlpha = 1;
        }
      }
      g.fillStyle = "rgba(72,29,41,0.82)";
      g.fillRect((DUNGEON.x - 52) * px, (DUNGEON.y - DUNGEON.h / 2 + 60) * py, 104 * px, (DUNGEON.h - 90) * py);
      g.strokeStyle = "rgba(216,190,120,0.5)"; g.lineWidth = 1.4;
      g.strokeRect((DUNGEON.x - 52) * px, (DUNGEON.y - DUNGEON.h / 2 + 60) * py, 104 * px, (DUNGEON.h - 90) * py);
    }
    // Estradas sólidas de paralelepípedo: leito de pedra com borda e juntas.
    for (const path of PATHS) {
      for (const [width, color] of [[148, "#14161c"], [132, "#2c3038"], [112, "#454b55"], [88, "#565d68"]] as const) {
        g.strokeStyle = color;
        g.lineWidth = width * px;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        path.forEach((p, i) => (i === 0 ? g.moveTo(p.x * px, p.y * py) : g.lineTo(p.x * px, p.y * py)));
        g.stroke();
      }
    }
    // Paralelepípedos desenhados no atlas: fileiras desencontradas ao longo
    // de cada estrada, com junta escura e topo pegando luz.
    for (const path of PATHS) {
      const cobbleRnd = mulberry32(path.length * 131 + Math.floor(path[0]?.x ?? 0));
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const step = this.quality === 0 ? 54 : 42;
        for (let d = step / 2; d < len; d += step) {
          const t = d / len;
          const cx = a.x + (b.x - a.x) * t;
          const cy = a.y + (b.y - a.y) * t;
          for (const off of [-40, -13, 13, 40]) {
            const stagger = ((Math.floor(d / step) + (off > 0 ? 1 : 0)) % 2) * 10 - 5;
            const x = (cx - Math.sin(ang) * off + Math.cos(ang) * stagger) * px;
            const y = (cy + Math.cos(ang) * off + Math.sin(ang) * stagger) * py;
            g.save();
            g.translate(x, y);
            g.rotate(ang);
            const wdt = 34 * px, hgt = 22 * py;
            g.fillStyle = "rgba(10,12,17,0.45)";
            g.fillRect(-wdt / 2, -hgt / 2, wdt, hgt);
            const tone = cobbleRnd();
            g.fillStyle = tone > 0.66 ? "#565d68" : tone > 0.33 ? "#4c525c" : "#424852";
            g.beginPath();
            g.ellipse(0, 0, wdt * 0.44, hgt * 0.42, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "rgba(232,236,244,0.09)";
            g.beginPath();
            g.ellipse(-wdt * 0.12, -hgt * 0.16, wdt * 0.26, hgt * 0.16, -0.2, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
        }
      }
      await this.yieldToBrowser();
    }
    // Microtextura por bioma: o ruído deixa de ser uma camada cinza uniforme
    // e passa a respeitar a matéria local (húmus, basalto, gelo, areia e cinza).
    const rnd = mulberry32(20261227);
    const groundPalettes: Record<string, readonly string[]> = {
      floresta: ["rgba(8,18,12,0.32)", "rgba(92,118,74,0.24)", "rgba(122,110,84,0.16)", "rgba(168,164,134,0.1)"],
      catedral: ["rgba(5,8,15,0.34)", "rgba(112,126,151,0.23)", "rgba(169,171,177,0.16)", "rgba(73,77,94,0.28)"],
      vila: ["rgba(8,9,14,0.34)", "rgba(138,136,128,0.2)", "rgba(99,104,116,0.25)", "rgba(164,158,140,0.14)"],
      cemiterio: ["rgba(4,12,15,0.32)", "rgba(107,132,133,0.22)", "rgba(145,153,143,0.17)", "rgba(77,91,82,0.25)"],
      charco: ["rgba(4,17,15,0.36)", "rgba(89,124,105,0.22)", "rgba(139,151,112,0.14)", "rgba(39,71,68,0.28)"],
      planalto: ["rgba(16,14,13,0.3)", "rgba(138,116,92,0.2)", "rgba(172,154,128,0.14)", "rgba(74,70,66,0.25)"],
      "coroa-boreal": ["rgba(15,27,36,0.28)", "rgba(225,239,246,0.3)", "rgba(133,164,184,0.23)", "rgba(75,97,112,0.2)"],
      "ermos-leste": ["rgba(17,15,13,0.3)", "rgba(166,142,112,0.2)", "rgba(196,178,148,0.15)", "rgba(98,88,76,0.23)"],
      "costa-cinzas": ["rgba(12,18,24,0.31)", "rgba(169,184,189,0.23)", "rgba(119,133,145,0.25)", "rgba(151,118,94,0.18)"],
      "terras-crepusculo": ["rgba(19,12,27,0.31)", "rgba(157,119,181,0.22)", "rgba(102,82,126,0.26)", "rgba(191,145,103,0.17)"],
    };
    const detailCount = this.quality === 2 ? 320 : this.quality === 1 ? 200 : 110;
    for (const region of REGIONS) {
      await this.yieldToBrowser();
      const palette = groundPalettes[region.id] ?? groundPalettes.floresta!;
      const regionRnd = mulberry32(region.x * 31 + region.y * 17 + 901);
      for (let i = 0; i < detailCount; i++) {
        if (i > 0 && i % 900 === 0) await this.yieldToBrowser();
        const x = (region.x + regionRnd() * region.w) * px;
        const y = (region.y + regionRnd() * region.h) * py;
        const v = regionRnd();
        g.fillStyle = palette[Math.floor(regionRnd() * palette.length)] as string;
        const radius = v < 0.12 ? 2.2 + regionRnd() * 2.8 : 0.45 + regionRnd() * 1.55;
        g.beginPath();
        g.ellipse(x, y, radius * (0.65 + regionRnd() * 0.8), radius * (0.3 + regionRnd() * 0.55), regionRnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Sulcos discretos e cascalho nas estradas: bordas legíveis sem virar faixa chapada.
    for (const path of PATHS) {
      g.save();
      g.lineCap = "round";
      g.lineJoin = "round";
      for (const offset of [-24, 24]) {
        g.strokeStyle = "rgba(8,7,7,0.22)";
        g.lineWidth = 2.2 * px;
        g.beginPath();
        path.forEach((point, index) => {
          const prev = path[Math.max(0, index - 1)]!;
          const next = path[Math.min(path.length - 1, index + 1)]!;
          const dx = next.x - prev.x, dy = next.y - prev.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          const x = (point.x - dy / len * offset) * px;
          const y = (point.y + dx / len * offset) * py;
          if (index === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
        g.stroke();
      }
      const pebbleCount = this.quality === 2 ? 42 : 24;
      for (let i = 0; i < pebbleCount; i++) {
        const segment = Math.floor(rnd() * (path.length - 1));
        const a = path[segment]!;
        const b = path[segment + 1]!;
        const t = rnd();
        const x = (a.x + (b.x - a.x) * t + (rnd() - 0.5) * 58) * px;
        const y = (a.y + (b.y - a.y) * t + (rnd() - 0.5) * 58) * py;
        g.fillStyle = rnd() > 0.5 ? "rgba(8,8,10,0.28)" : "rgba(177,157,126,0.2)";
        g.beginPath();
        g.ellipse(x, y, (1 + rnd() * 2.4) * px, (0.6 + rnd() * 1.4) * py, rnd() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    // Pedras, folhas secas e raízes desenhadas no atlas: cada elemento tem
    // sombra própria + realce, então o chão lê com volume mesmo de longe.
    for (const region of REGIONS) {
      await this.yieldToBrowser();
      const decorRnd = mulberry32(region.x * 7 + region.y * 13 + 2027);
      const stoneCount = this.quality === 2 ? 55 : this.quality === 1 ? 38 : 22;
      for (let i = 0; i < stoneCount; i++) {
        const x = (region.x + decorRnd() * region.w) * px;
        const y = (region.y + decorRnd() * region.h) * py;
        const rx = (2.2 + decorRnd() * 5.2) * px;
        const ry = rx * (0.45 + decorRnd() * 0.3);
        const rot = decorRnd() * Math.PI;
        g.fillStyle = "rgba(5,6,9,0.4)";
        g.beginPath(); g.ellipse(x + rx * 0.35, y + ry * 0.7, rx, ry, rot, 0, Math.PI * 2); g.fill();
        g.fillStyle = decorRnd() > 0.5 ? "rgba(168,164,152,0.5)" : "rgba(122,122,130,0.5)";
        g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(235,230,214,0.35)";
        g.beginPath(); g.ellipse(x - rx * 0.3, y - ry * 0.35, rx * 0.45, ry * 0.4, rot, 0, Math.PI * 2); g.fill();
      }
      if (["floresta", "charco", "cemiterio", "vila"].includes(region.id)) {
        const leafCount = this.quality === 2 ? 70 : this.quality === 1 ? 48 : 28;
        const leafColors = ["rgba(146,104,58,0.4)", "rgba(104,122,66,0.38)", "rgba(84,66,44,0.42)", "rgba(168,138,84,0.34)"];
        for (let i = 0; i < leafCount; i++) {
          const x = (region.x + decorRnd() * region.w) * px;
          const y = (region.y + decorRnd() * region.h) * py;
          const r = (1.1 + decorRnd() * 2.4) * px;
          g.fillStyle = leafColors[Math.floor(decorRnd() * leafColors.length)] as string;
          g.beginPath();
          g.ellipse(x, y, r, r * 0.42, decorRnd() * Math.PI, 0, Math.PI * 2);
          g.fill();
        }
        // Raízes retorcidas aflorando da terra.
        g.strokeStyle = "rgba(38,28,20,0.5)";
        g.lineCap = "round";
        for (let i = 0; i < 46; i++) {
          let x = (region.x + decorRnd() * region.w) * px;
          let y = (region.y + decorRnd() * region.h) * py;
          g.lineWidth = (1.6 + decorRnd() * 2.2) * px;
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 3; k++) {
            x += (decorRnd() - 0.5) * 46 * px;
            y += (decorRnd() - 0.5) * 30 * py;
            g.quadraticCurveTo(x + (decorRnd() - 0.5) * 18 * px, y, x, y);
          }
          g.stroke();
        }
      }
    }
    // Bordas de estrada: pedrinhas alinhadas marcando onde a terra vira caminho.
    for (const path of PATHS) {
      const edgeRnd = mulberry32(path.length * 977 + 31);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.floor(len / 46);
        for (let k = 0; k < steps; k++) {
          const t = (k + edgeRnd() * 0.7) / Math.max(1, steps);
          const dx = (b.x - a.x) / Math.max(1, len), dy = (b.y - a.y) / Math.max(1, len);
          for (const side of [-1, 1]) {
            if (edgeRnd() < 0.35) continue;
            const off = 66 + edgeRnd() * 16;
            const x = (a.x + (b.x - a.x) * t - dy * off * side) * px;
            const y = (a.y + (b.y - a.y) * t + dx * off * side) * py;
            const r = (1.8 + edgeRnd() * 3.2) * px;
            g.fillStyle = "rgba(6,7,10,0.38)";
            g.beginPath(); g.ellipse(x + r * 0.3, y + r * 0.55, r, r * 0.55, 0, 0, Math.PI * 2); g.fill();
            g.fillStyle = "rgba(158,150,134,0.55)";
            g.beginPath(); g.ellipse(x, y, r, r * 0.58, edgeRnd() * 3, 0, Math.PI * 2); g.fill();
          }
        }
      }
    }
    // Rachaduras concentradas em solo rochoso e ruínas, nunca como rabiscos globais.
    g.save();
    g.strokeStyle = "rgba(5,6,10,0.28)";
    g.lineWidth = 1.15;
    for (const region of REGIONS.filter((r) => ["catedral", "vila", "cemiterio", "planalto", "costa-cinzas", "terras-crepusculo"].includes(r.id))) {
      const crackRnd = mulberry32(region.x + region.y + 4401);
      for (let i = 0; i < 34; i++) {
        let x = (region.x + crackRnd() * region.w) * px;
        let y = (region.y + crackRnd() * region.h) * py;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (crackRnd() - 0.5) * 24 * px;
          y += (crackRnd() - 0.5) * 24 * py;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(this.quality === 2 ? 8 : this.quality === 1 ? 6 : 4, this.renderer.capabilities.getMaxAnisotropy());
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const detail = await this.makeGroundDetailMaps(c);
    const groundMaterial = new THREE.MeshStandardMaterial({
      map: tex, normalMap: detail.normal, normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: detail.roughness, bumpMap: detail.bump, bumpScale: 0.003,
      roughness: 0.92, metalness: 0, vertexColors: true,
    });
    this.applyGroundDetail(groundMaterial);
    // Relevo real: malha segmentada deslocada pela terrainHeight do mundo
    // (colinas, encostas e depressões; cidades/estradas planas). Cor por
    // vértice clareia o alto e escurece o fundo — leitura sem granulado.
    const segX = this.quality === 2 ? 246 : this.quality === 1 ? 196 : 148;
    const segY = this.quality === 2 ? 179 : this.quality === 1 ? 143 : 108;
    const groundGeo = new THREE.PlaneGeometry(WORLD_W * S, WORLD_H * S, segX, segY);
    {
      const pos = groundGeo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const localX = pos.getX(i);
        const localY = pos.getY(i);
        const mapX = localX / S + WORLD_W / 2;
        const mapY = -localY / S + WORLD_H / 2;
        const hgt = terrainHeight(mapX, mapY);
        pos.setZ(i, hgt);
        const shade = clamp(0.9 + hgt * 0.075, 0.78, 1.14);
        colors[i * 3] = shade * 0.99;
        colors[i * 3 + 1] = shade;
        colors[i * 3 + 2] = shade * 1.02;
      }
      groundGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      groundGeo.computeVertexNormals();
    }
    const ground = new THREE.Mesh(groundGeo, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.buildCobbleRoads();

    // Solo além das bordas (some na névoa).
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardMaterial({ color: 0x1e2735, roughness: 1 }),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.32;
    this.scene.add(outer);

    // Poças: rugosidade ~0, espelham o eclipse (brilho violeta + reflexo falso).
    // Clearcoat (material físico) só no perfil alto: no celular o shader é caro.
    const puddleMat = this.quality === 2
      ? new THREE.MeshPhysicalMaterial({
          color: 0x1a2036, roughness: 0.02, metalness: 0.42, envMapIntensity: 2.7,
          clearcoat: 1, clearcoatRoughness: 0.025,
          emissive: 0x2a1a4d, emissiveIntensity: 0.22,
        })
      : new THREE.MeshStandardMaterial({
          color: 0x1a2036, roughness: 0.045, metalness: 0.42, envMapIntensity: 2.1,
          emissive: 0x2a1a4d, emissiveIntensity: 0.22,
        });
    const ringTex = this.glowTexture("rgba(190,150,255,0.9)", "rgba(120,70,220,0)");
    for (let puddleIndex = 0; puddleIndex < PUDDLES.length; puddleIndex++) {
      const p = PUDDLES[puddleIndex]!;
      const geometry = new THREE.CircleGeometry(1, 28);
      const m = new THREE.Mesh(geometry, puddleMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(wx(p.x), gy(p.x, p.y) + 0.045, wz(p.y));
      m.scale.set(p.rx * S, p.ry * S, 1);
      m.receiveShadow = true;
      this.scene.add(m);
      // Reflexo planar real em duas poças principais, apenas no perfil alto.
      if (this.quality === 2 && [0, 1, 4, 13, 14, 17].includes(puddleIndex)) {
        const mirror = new Reflector(new THREE.CircleGeometry(1, 28), {
          clipBias: 0.003, textureWidth: 384, textureHeight: 384, color: 0x8a8a9c,
        });
        mirror.rotation.x = -Math.PI / 2;
        mirror.position.set(wx(p.x), gy(p.x, p.y) + 0.052, wz(p.y));
        mirror.scale.set(p.rx * S, p.ry * S, 1);
        mirror.renderOrder = 3;
        this.scene.add(mirror);
      }
      // Reflexo falso bonito (perfil leve/médio): faixa alongada do brilho
      // do eclipse sobre a água, apontando para noroeste como o sol.
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: ringTex, transparent: true, opacity: 0.55, depthWrite: false,
          blending: THREE.AdditiveBlending, color: 0xffb37a,
        }),
      );
      streak.rotation.x = -Math.PI / 2;
      streak.rotation.z = 0.72;
      streak.position.set(wx(p.x) - p.rx * S * 0.18, gy(p.x, p.y) + 0.06, wz(p.y) - p.ry * S * 0.18);
      streak.scale.set(p.rx * S * 1.5, p.ry * S * 0.85, 1);
      streak.renderOrder = 2;
      this.scene.add(streak);
      // Ondulação: anel que abre e some, vendendo água viva sem shader.
      const ripple = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 36),
        new THREE.MeshBasicMaterial({
          color: 0xcdbcf5, transparent: true, opacity: 0, depthWrite: false,
          blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        }),
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.set(wx(p.x), gy(p.x, p.y) + 0.065, wz(p.y));
      ripple.renderOrder = 2;
      this.scene.add(ripple);
      this.puddleRipples.push({ mesh: ripple, phase: puddleIndex * 0.37, rx: p.rx * S, ry: p.ry * S });
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: ringTex, transparent: true, opacity: 0.35, depthWrite: false }),
      );
      glow.position.set(wx(p.x), gy(p.x, p.y) + 0.12, wz(p.y));
      glow.scale.set(p.rx * S * 1.1, p.ry * S * 1.4, 1);
      this.scene.add(glow);
      this.cullSprites.push(glow);
    }
  }

  /** Estradas como piso sólido elevado: fita de paralelepípedo sobre o
   *  atlas, uma draw call, textura procedural repetida ao longo do caminho. */
  private buildCobbleRoads() {
    // Paralelepípedo real CC0 (Poly Haven) com normal/roughness.
    const material = new THREE.MeshStandardMaterial({
      map: this.threeTexture(cobbleDiff),
      normalMap: this.threeTexture(cobbleNor, false),
      roughnessMap: this.threeTexture(cobbleRough, false),
      normalScale: new THREE.Vector2(0.52, 0.52),
      color: 0x7c8492, roughness: 0.94, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertex = 0;
    const halfWidth = 56 * S; // ~2,8 m de largura
    for (const path of PATHS) {
      let travelled = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.ceil(len / 45));
        for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
          const t0 = stepIndex / steps, t1 = (stepIndex + 1) / steps;
          const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
          const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const nx = -Math.sin(ang) * halfWidth / S;
          const ny = Math.cos(ang) * halfWidth / S;
          const v0 = travelled / 215;
          const v1 = (travelled + len / steps) / 215;
          positions.push(
            wx(p0.x - nx), gy(p0.x - nx, p0.y - ny) + 0.035, wz(p0.y - ny),
            wx(p0.x + nx), gy(p0.x + nx, p0.y + ny) + 0.035, wz(p0.y + ny),
            wx(p1.x - nx), gy(p1.x - nx, p1.y - ny) + 0.035, wz(p1.y - ny),
            wx(p1.x + nx), gy(p1.x + nx, p1.y + ny) + 0.035, wz(p1.y + ny),
          );
          uvs.push(0, v0, 0.8, v0, 0, v1, 0.8, v1);
          indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
          vertex += 4;
          travelled += len / steps;
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const roads = new THREE.Mesh(geometry, material);
    roads.receiveShadow = true;
    roads.renderOrder = 1;
    this.scene.add(roads);
  }

  // ---- ambiente instanciado em blocos (culling por bloco) -----------------
  private fadeMaterial(mat: THREE.Material): THREE.Material {
    const cached = this.fadeMatCache.get(mat.uuid);
    if (cached) return cached;
    const clone = fadeifyMaterial(mat.clone());
    this.fadeMatCache.set(mat.uuid, clone);
    return clone;
  }

  private registerOccludable(x: number, y: number, r: number) {
    const entry = { x, y, r, fade: 1, slots: [] as { attr: THREE.InstancedBufferAttribute; index: number; strength: number }[], mats: [] as { mat: THREE.MeshStandardMaterial; base: number; strength: number }[] };
    this.occludables.push(entry);
    return entry;
  }

  /** Objeto único (muro, torre, forja...): materiais clonados e
   *  translúcidos quando o objeto fica entre a câmera e o Kael. */
  private registerObjectFade(object: THREE.Object3D, x: number, y: number, r: number, strength = 1) {
    const entry = this.registerOccludable(x, y, r);
    const seen = new Map<string, THREE.MeshStandardMaterial>();
    object.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = mats.map((mat) => {
        let clone = seen.get(mat.uuid);
        if (!clone) {
          clone = mat.clone() as THREE.MeshStandardMaterial;
          clone.transparent = true;
          seen.set(mat.uuid, clone);
          entry.mats.push({ mat: clone, base: clone.opacity, strength });
        }
        return clone;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0]!;
    });
    return entry;
  }

  private addInstanced(modelName: string, placements: Placement[], castShadow = false, fadeRadius = 0, fadeStrength = 1) {
    const model = this.models.get(modelName);
    if (!model || placements.length === 0) return;
    model.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    // Blocos de ~30 m: cada bloco vira um InstancedMesh por material do modelo.
    const chunks = new Map<string, Placement[]>();
    for (const p of placements) {
      const key = `${Math.floor(wx(p.x) / 30)},${Math.floor(wz(p.y) / 30)}`;
      const arr = chunks.get(key) ?? [];
      arr.push(p);
      chunks.set(key, arr);
    }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const fadeEntries = fadeRadius > 0
      ? new Map(placements.map((p) => [p, this.registerOccludable(p.x, p.y, fadeRadius * Math.max(p.sx, p.sz))]))
      : null;
    for (const chunk of chunks.values()) {
      const objects: THREE.Object3D[] = [];
      let cx = 0;
      let cz = 0;
      for (const p of chunk) {
        cx += wx(p.x);
        cz += wz(p.y);
      }
      cx /= chunk.length;
      cz /= chunk.length;
      let chunkRadius = 6;
      for (const p of chunk) {
        chunkRadius = Math.max(chunkRadius, Math.hypot(wx(p.x) - cx, wz(p.y) - cz) + 6);
      }
      for (const mesh of meshes) {
        const geo = fadeEntries ? mesh.geometry.clone() : mesh.geometry;
        const fadeAttr = fadeEntries
          ? new THREE.InstancedBufferAttribute(new Float32Array(chunk.length).fill(1), 1)
          : null;
        if (fadeAttr) geo.setAttribute("aFade", fadeAttr);
        const inst = new THREE.InstancedMesh(
          geo,
          fadeEntries ? this.fadeMaterial(mesh.material as THREE.Material) : mesh.material,
          chunk.length,
        );
        inst.castShadow = castShadow && this.quality > 0;
        inst.receiveShadow = true;
        chunk.forEach((p, i) => {
          e.set(0, p.rotY, 0);
          q.setFromEuler(e);
          m4.compose(
            new THREE.Vector3(wx(p.x), gy(p.x, p.y) - 0.03, wz(p.y)),
            q,
            new THREE.Vector3(p.sx, p.sy, p.sz),
          );
          m4.multiply(mesh.matrixWorld);
          inst.setMatrixAt(i, m4);
          if (fadeEntries && fadeAttr) {
            fadeEntries.get(p)?.slots.push({ attr: fadeAttr, index: i, strength: fadeStrength });
          }
        });
        inst.instanceMatrix.needsUpdate = true;
        // Bounding sphere manual do bloco: frustum culling barato sem o
        // computeBoundingSphere() varrendo instâncias na entrada.
        inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 2, cz), chunkRadius);
        this.scene.add(inst);
        objects.push(inst);
      }
      this.chunkCulling.push({ objects, cx, cz, radius: chunkRadius });
    }
  }

  private cloneAt(modelName: string, x: number, y: number, rotY: number, scale: number): THREE.Group {
    const model = this.models.get(modelName) as THREE.Group;
    const g = model.clone(true) as THREE.Group;
    g.position.set(wx(x), gy(x, y) - 0.02, wz(y));
    g.rotation.y = rotY;
    g.scale.setScalar(scale);
    this.scene.add(g);
    return g;
  }

  /** Cidade arquitetada: avenidas/anel de paralelepípedo com calçadas
   *  claras dos dois lados e praça central pavimentada. */
  private buildCityStreets() {
    const streetMat = new THREE.MeshStandardMaterial({
      map: this.threeTexture(cobbleDiff),
      normalMap: this.threeTexture(cobbleNor, false),
      roughnessMap: this.threeTexture(cobbleRough, false),
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0x8a93a3, roughness: 0.92,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.threeTexture(cobbleDiff),
      color: 0xb8b0a0, roughness: 0.96,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const ribbon = (extra: number, yOff: number, mat: THREE.Material, order: number) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vertex = 0;
      for (const street of CITY_STREETS) {
        const len = Math.hypot(street.x2 - street.x1, street.y2 - street.y1);
        const steps = Math.max(1, Math.ceil(len / 60));
        const ang = Math.atan2(street.y2 - street.y1, street.x2 - street.x1);
        const half = (street.width / 2 + extra);
        const nx = -Math.sin(ang) * half;
        const ny = Math.cos(ang) * half;
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps, t1 = (i + 1) / steps;
          const ax = street.x1 + (street.x2 - street.x1) * t0;
          const ay = street.y1 + (street.y2 - street.y1) * t0;
          const bx = street.x1 + (street.x2 - street.x1) * t1;
          const by = street.y1 + (street.y2 - street.y1) * t1;
          positions.push(
            wx(ax - nx), gy(ax - nx, ay - ny) + yOff, wz(ay - ny),
            wx(ax + nx), gy(ax + nx, ay + ny) + yOff, wz(ay + ny),
            wx(bx - nx), gy(bx - nx, by - ny) + yOff, wz(by - ny),
            wx(bx + nx), gy(bx + nx, by + ny) + yOff, wz(by + ny),
          );
          const v0 = (len * t0) / 190, v1 = (len * t1) / 190;
          uvs.push(0, v0, (street.width + extra * 2) / 190, v0, 0, v1, (street.width + extra * 2) / 190, v1);
          indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
          vertex += 4;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = order;
      this.scene.add(mesh);
    };
    ribbon(34, 0.032, sidewalkMat, 1); // calçada clara dos dois lados
    ribbon(0, 0.048, streetMat, 2); // leito da rua
    for (const plaza of CITY_PLAZAS) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(plaza.r * S, 44), streetMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(wx(plaza.x), gy(plaza.x, plaza.y) + 0.05, wz(plaza.y));
      disc.receiveShadow = true;
      disc.renderOrder = 2;
      this.scene.add(disc);
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(plaza.r * S - 0.32, plaza.r * S, 44),
        new THREE.MeshBasicMaterial({ color: 0xd8c99f, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.set(wx(plaza.x), gy(plaza.x, plaza.y) + 0.06, wz(plaza.y));
      rim.renderOrder = 3;
      this.scene.add(rim);
    }
    // Brilho quente dos postes de rua.
    const glowTex = this.glowTexture("rgba(255,185,100,0.85)", "rgba(255,120,40,0)");
    for (const lamp of CITY_LAMPS) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      sprite.position.set(wx(lamp.x), gy(lamp.x, lamp.y) + 2.85, wz(lamp.y));
      sprite.scale.setScalar(2.5);
      this.scene.add(sprite);
      this.glowSprites.push({ sprite, phase: (lamp.x + lamp.y) % 10, base: 2.5 });
    }
  }

  private async buildEnvironment() {
    const rnd = mulberry32(4242);
    this.buildCityStreets();
    const houses: Placement[] = [];
    const tombs: Placement[][] = [[], [], []];
    const trees: Placement[][] = [[], [], []];
    const rocks: Placement[] = [];
    const obelisks: Placement[] = [];
    const walls: { x: number; y: number; w: number; h: number }[] = [];
    const houseSpecs: { x: number; y: number; w: number; h: number; seed: number; rotY: number }[] = [];
    const pillars: { x: number; y: number }[] = [];

    for (const o of OBSTACLES) {
      const rot = rnd() * Math.PI * 2;
      switch (o.kind) {
        case "house": {
          const w = (o.w ?? 200) * S;
          const h = (o.h ?? 160) * S;
          const rotY = o.seed % 2 === 0 ? 0 : Math.PI;
          houses.push({
            x: o.x, y: o.y, rotY,
            sx: w / 6.6, sy: Math.max(w / 6.6, h / 6.2) * 1.32, sz: h / 6.2,
          });
          houseSpecs.push({ x: o.x, y: o.y, w: o.w ?? 200, h: o.h ?? 160, seed: o.seed, rotY });
          break;
        }
        case "tomb": {
          const s = 1.25 + rnd() * 0.5;
          tombs[Math.abs(o.seed) % 3]?.push({ x: o.x, y: o.y, rotY: (rnd() - 0.5) * 0.7, sx: s, sy: s, sz: s });
          break;
        }
        case "tree": {
          // Árvore gigante: tronco/copa bem maiores que o personagem
          // (antes ficava quase do tamanho dele e tampava a vista).
          const s = 1.45 + rnd() * 1.0;
          trees[Math.abs(o.seed) % 3]?.push({
            x: o.x, y: o.y, rotY: rot,
            sx: s * (0.9 + rnd() * 0.35), sy: s * (0.95 + rnd() * 0.45), sz: s * (0.9 + rnd() * 0.35),
          });
          break;
        }
        case "rock": {
          const s = (o.r * S * 2) / 2.9 + 0.55;
          rocks.push({ x: o.x, y: o.y, rotY: rot, sx: s, sy: s * 0.8, sz: s });
          break;
        }
        case "wall":
          walls.push({ x: o.x, y: o.y, w: o.w ?? 100, h: o.h ?? 44 });
          break;
        case "pillar":
          pillars.push({ x: o.x, y: o.y });
          break;
        case "statue":
          obelisks.push({ x: o.x, y: o.y, rotY: rot, sx: 2.7, sy: 3.3, sz: 2.7 });
          break;
        default:
          break;
      }
    }
    // Floresta negra além das bordas do mapa (silhuetas na névoa).
    for (let x = -320; x <= WORLD_W + 320; x += 280) {
      for (const y of [-320, WORLD_H + 320]) {
        const s = 2.1 + rnd() * 0.9;
        trees[Math.floor(rnd() * 3)]?.push({ x: x + (rnd() - 0.5) * 90, y: y + (rnd() - 0.5) * 90, rotY: rnd() * 6.3, sx: s, sy: s, sz: s });
      }
    }
    for (let y = 0; y <= WORLD_H; y += 280) {
      for (const x of [-320, WORLD_W + 320]) {
        const s = 2.1 + rnd() * 0.9;
        trees[Math.floor(rnd() * 3)]?.push({ x: x + (rnd() - 0.5) * 90, y: y + (rnd() - 0.5) * 90, rotY: rnd() * 6.3, sx: s, sy: s, sz: s });
      }
    }

    const instancedGroups: [string, Placement[]][] = [
      ["casa", houses], ["lapideRedonda", tombs[0] ?? []], ["lapideCruz", tombs[1] ?? []],
      ["lapideObelisco", [...(tombs[2] ?? []), ...obelisks]], ["rochas", rocks],
    ];
    const fadeSpecs: Record<string, [number, number]> = {
      casa: [175, 1], lapideRedonda: [52, 0.65], lapideCruz: [52, 0.65],
      lapideObelisco: [72, 0.85], rochas: [58, 0.6],
    };
    for (const [name, placements] of instancedGroups) {
      const [radius, strength] = fadeSpecs[name] ?? [0, 1];
      this.addInstanced(name, placements, true, radius, strength);
      await this.yieldToBrowser();
    }

    // Casas refinadas: fundação, sombra de contato longa, chaminé, porta e
    // janelas acesas — instanciado (1 draw call por peça), funciona também
    // no perfil leve sem sombra do sol.
    {
      const foundation = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 0.32, 1),
        new THREE.MeshStandardMaterial({ color: 0x454b57, roughness: 0.96 }),
        houseSpecs.length,
      );
      const chimney = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.72, 2.0, 0.72),
        new THREE.MeshStandardMaterial({ color: 0x3d424e, roughness: 0.95 }),
        houseSpecs.length,
      );
      const windowMat = new THREE.MeshStandardMaterial({
        color: 0xffc46b, emissive: 0xff9a3d, emissiveIntensity: 1.5, roughness: 0.22, envMapIntensity: 1.2,
      });
      const windows = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.88, 1.2), windowMat, houseSpecs.length * 2);
      const door = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1.18, 2.5),
        new THREE.MeshStandardMaterial({ color: 0x2b1d12, roughness: 0.9 }),
        houseSpecs.length,
      );
      const houseShadow = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: this.glowTexture("rgba(2,3,8,0.8)", "rgba(2,3,8,0)"),
          transparent: true, depthWrite: false, opacity: 0.95,
        }),
        houseSpecs.length,
      );
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      houseSpecs.forEach((house, i) => {
        const w = house.w * S, h = house.h * S;
        const facing = house.rotY === 0 ? 1 : -1;
        e.set(0, house.rotY, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(wx(house.x), gy(house.x, house.y) + 0.16, wz(house.y)), q, new THREE.Vector3(w + 0.5, 1, h + 0.5));
        foundation.setMatrixAt(i, m4);
        m4.compose(
          new THREE.Vector3(wx(house.x) + facing * w * 0.28, gy(house.x, house.y) + 6.6, wz(house.y) - h * 0.18),
          q, new THREE.Vector3(1, 1, 1),
        );
        chimney.setMatrixAt(i, m4);
        // Janelas/porta na face sul (ou norte, conforme a rotação da casa).
        const faceZ = wz(house.y) + facing * (h / 2 + 0.06);
        const faceRot = facing > 0 ? 0 : Math.PI;
        e.set(0, faceRot, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(wx(house.x) - w * 0.26, gy(house.x, house.y) + 2.4, faceZ), q, new THREE.Vector3(1, 1, 1));
        windows.setMatrixAt(i * 2, m4);
        m4.compose(new THREE.Vector3(wx(house.x) + w * 0.27, gy(house.x, house.y) + 2.4, faceZ), q, new THREE.Vector3(1, 1, 1));
        windows.setMatrixAt(i * 2 + 1, m4);
        m4.compose(new THREE.Vector3(wx(house.x) + w * 0.02, gy(house.x, house.y) + 1.25, faceZ), q, new THREE.Vector3(1, 1, 1));
        door.setMatrixAt(i, m4);
        // Sombra projetada para sudeste (mesma direção da luz do eclipse).
        e.set(-Math.PI / 2, 0, 0.5); q.setFromEuler(e);
        m4.compose(
          new THREE.Vector3(wx(house.x) + w * 0.34, gy(house.x, house.y) + 0.04, wz(house.y) + h * 0.3),
          q, new THREE.Vector3(w * 1.75, h * 1.55, 1),
        );
        houseShadow.setMatrixAt(i, m4);
      });
      // Quintal com grama, cerca-viva arredondada e toldo de telha:
      // cada casa respira no seu lote, sem colar na vizinha.
      const yard = new THREE.InstancedMesh(
        new THREE.CircleGeometry(1, 24),
        new THREE.MeshStandardMaterial({ color: 0x2c3a28, roughness: 1 }),
        houseSpecs.length,
      );
      const hedgeGeo = new THREE.SphereGeometry(1, 14, 10);
      {
        const pos = hedgeGeo.attributes.position as THREE.BufferAttribute;
        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          const n = Math.sin(v.x * 6.3 + v.y * 4.1) * Math.cos(v.z * 5.7 - v.y * 3.4);
          v.multiplyScalar(1 + n * 0.13);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        hedgeGeo.computeVertexNormals();
      }
      const hedge = new THREE.InstancedMesh(
        hedgeGeo,
        new THREE.MeshStandardMaterial({ color: 0x273d2a, roughness: 0.97 }),
        houseSpecs.length * 4,
      );
      const awning = new THREE.InstancedMesh(
        new THREE.BoxGeometry(2.5, 0.11, 1.35),
        new THREE.MeshStandardMaterial({
          map: this.threeTexture(roofDiff), normalMap: this.threeTexture(roofNor, false),
          color: 0x8b8f96, roughness: 0.9,
        }),
        houseSpecs.length,
      );
      houseSpecs.forEach((house, i) => {
        const w = house.w * S, h = house.h * S;
        const facing = house.rotY === 0 ? 1 : -1;
        e.set(-Math.PI / 2, 0, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(wx(house.x), gy(house.x, house.y) + 0.025, wz(house.y) + facing * h * 0.18), q,
          new THREE.Vector3(w * 0.95, h * 1.05, 1));
        yard.setMatrixAt(i, m4);
        const hedgeSpots: [number, number][] = [[-0.62, 0.72], [0.62, 0.72], [-0.72, 0.1], [0.72, 0.1]];
        hedgeSpots.forEach(([ox, oz], k) => {
          e.set(0, house.seed + k, 0); q.setFromEuler(e);
          m4.compose(new THREE.Vector3(wx(house.x) + ox * w, gy(house.x, house.y) + 0.62, wz(house.y) + facing * oz * h), q,
            new THREE.Vector3(1.3, 0.78, 1.3));
          hedge.setMatrixAt(i * 4 + k, m4);
        });
        e.set(facing * 0.42, house.rotY, 0); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(wx(house.x), gy(house.x, house.y) + 3.15, wz(house.y) + facing * (h / 2 + 0.62)), q,
          new THREE.Vector3(1, 1, 1));
        awning.setMatrixAt(i, m4);
      });
      // Fade anti-oclusão dos detalhes: toldo/chaminé/janela/porta/
      // cerca-viva somem junto com a casa quando tampam o Kael.
      const detailFade = (
        mesh: THREE.InstancedMesh,
        spots: { x: number; y: number }[],
        radius: number,
        strength: number,
      ) => {
        const attr = new THREE.InstancedBufferAttribute(new Float32Array(spots.length).fill(1), 1);
        mesh.geometry = mesh.geometry.clone();
        mesh.geometry.setAttribute("aFade", attr);
        fadeifyMaterial(mesh.material as THREE.Material);
        spots.forEach((spot, i) => {
          this.registerOccludable(spot.x, spot.y, radius).slots.push({ attr, index: i, strength });
        });
      };
      detailFade(foundation, houseSpecs, 175, 0.55);
      detailFade(chimney, houseSpecs, 175, 1);
      detailFade(door, houseSpecs, 175, 1);
      detailFade(awning, houseSpecs, 175, 1);
      detailFade(windows, houseSpecs.flatMap((h) => [h, h]), 175, 1);
      detailFade(hedge, houseSpecs.flatMap((h) => [h, h, h, h]), 175, 0.7);
      for (const mesh of [yard, hedge, awning]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.receiveShadow = true;
        mesh.castShadow = mesh === hedge;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
      }
      yard.renderOrder = 1;
      for (const mesh of [foundation, chimney, windows, door, houseShadow]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.castShadow = mesh === chimney;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
      }
      houseShadow.renderOrder = 1;
    }

    // Árvores novas, suaves e estilizadas (nada de GLB facetado bugado):
    // tronco com casca CC0, galhos e copas arredondadas por bioma —
    // pinheiro boreal, copa musgosa, salgueiro do charco, copa violeta
    // do crepúsculo e árvore morta elegante na floresta/cemitério.
    {
      const allTrees = trees.flat();
      interface TreePart { geo: string; x: number; y: number; h: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number; color: number; tree: number; strength: number }
      const parts: TreePart[] = [];
      // Registro do fade anti-oclusão (slots preenchidos na emissão).
      this.treeFades = allTrees.map((tree) => ({
        x: tree.x, y: tree.y, canopyR: 84 * tree.sy, fade: 1, slots: [],
      }));
      const canopyByRegion: Record<string, number[]> = {
        floresta: [0x2e5230, 0x3a6134, 0x46683a],
        cemiterio: [0x35544a, 0x406354, 0x2d4a40],
        charco: [0x2f6347, 0x3a7550, 0x47825c],
        vila: [0x38602f, 0x446e36, 0x51753c],
        planalto: [0x5f6636, 0x6e743f, 0x525c31],
        "ermos-leste": [0x6b5a34, 0x7a673c, 0x5c4e2e],
        "costa-cinzas": [0x3d5c5e, 0x48696a, 0x355254],
        "terras-crepusculo": [0x513f70, 0x5e4a7e, 0x463663],
        "coroa-boreal": [0x2d554c, 0x376357, 0x284c44],
        catedral: [0x37424f, 0x414e5c, 0x303b47],
      };
      for (const [treeIndex, tree] of allTrees.entries()) {
        const pushPart = (part: Omit<TreePart, "tree" | "strength">) => {
          parts.push({
            ...part, tree: treeIndex,
            strength: part.geo === "shadow" ? 0 : part.geo === "trunk" ? 0.45 : part.geo === "branch" ? 0.85 : 1,
          });
        };
        const region = regionAt(tree.x, tree.y).id;
        const hash = Math.abs(Math.floor(tree.x * 7 + tree.y * 13)) % 100;
        const scale = tree.sy;
        const trunkH = 3.9 * scale; // copa alta: o Kael passa por baixo sem sumir
        const dead = (region === "floresta" && hash < 52) || (region === "cemiterio" && hash < 62) || (region === "catedral" && hash < 70);
        const pine = !dead && (region === "coroa-boreal" ? hash < 78 : hash < 14);
        pushPart({ geo: "trunk", x: tree.x, y: tree.y, h: 0, rx: 0, ry: tree.rotY, rz: (hash % 7 - 3) * 0.012, sx: scale, sy: trunkH, sz: scale, color: dead ? 0x8a7a68 : 0xa08a72 });
        // AO de contato: assenta a arvore no chao mesmo sem sombra do sol.
        pushPart({ geo: "shadow", x: tree.x + 24, y: tree.y + 18, h: 0.04, rx: -Math.PI / 2, ry: 0, rz: tree.rotY, sx: 3.6 * scale, sy: 3.0 * scale, sz: 1, color: 0xffffff });
        // Raízes aparentes assentam a árvore no chão.
        for (let r = 0; r < 3; r++) {
          const a = tree.rotY + r * 2.1 + hash * 0.01;
          pushPart({ geo: "branch", x: tree.x + Math.cos(a) * 22, y: tree.y + Math.sin(a) * 22, h: 0.02, rx: Math.PI / 2.25, ry: -a, rz: 0, sx: scale * 0.95, sy: 1.05 * scale, sz: scale * 0.95, color: 0x7a6a58 });
        }
        if (pine) {
          const greens = canopyByRegion[region] ?? canopyByRegion.floresta!;
          for (let layer = 0; layer < 3; layer++) {
            const w = (1.95 - layer * 0.47) * scale;
            pushPart({ geo: "cone", x: tree.x, y: tree.y, h: trunkH * (0.6 + layer * 0.32), rx: 0, ry: tree.rotY + layer, rz: 0, sx: w, sy: 2.5 * scale, sz: w, color: greens[(hash + layer) % greens.length]! });
          }
          if (region === "coroa-boreal") {
            pushPart({ geo: "cone", x: tree.x, y: tree.y, h: trunkH * 1.72, rx: 0, ry: tree.rotY, rz: 0, sx: 0.58 * scale, sy: 1.0 * scale, sz: 0.58 * scale, color: 0xd7e6ee });
          }
        } else if (dead) {
          for (let b = 0; b < 4; b++) {
            const a = tree.rotY + b * 1.65 + hash * 0.02;
            pushPart({ geo: "branch", x: tree.x, y: tree.y, h: trunkH * (0.72 + (b % 2) * 0.18), rx: 0.85 + (b % 3) * 0.16, ry: -a, rz: 0, sx: scale, sy: (1.55 - b * 0.16) * scale, sz: scale, color: 0x8a7a68 });
          }
          if (hash % 3 === 0) {
            pushPart({ geo: "canopy", x: tree.x + 18, y: tree.y - 10, h: trunkH + 0.55 * scale, rx: 0, ry: tree.rotY, rz: 0, sx: 0.85 * scale, sy: 0.5 * scale, sz: 0.85 * scale, color: 0x3a4a3e });
          }
        } else {
          for (let b = 0; b < 3; b++) {
            const a = tree.rotY + b * 2.15;
            pushPart({ geo: "branch", x: tree.x, y: tree.y, h: trunkH * 0.78, rx: 0.72, ry: -a, rz: 0, sx: scale, sy: 1.35 * scale, sz: scale, color: 0x8a755e });
          }
          const greens = canopyByRegion[region] ?? canopyByRegion.floresta!;
          const droop = region === "charco" ? 1.35 : 0.78;
          if (hash % 4 === 1) {
            // Copa guarda-chuva em camadas: discos largos empilhados, silhueta
            // bem diferente da copa redonda e do pinheiro.
            for (let layer = 0; layer < 3; layer++) {
              const w = (2.05 - layer * 0.5) * scale;
              pushPart({ geo: "canopy", x: tree.x + (layer - 1) * 10 * scale, y: tree.y + (1 - layer) * 8 * scale, h: trunkH + (0.85 + layer * 0.58) * scale, rx: 0, ry: tree.rotY + layer * 1.3, rz: 0, sx: w, sy: 0.36 * scale, sz: w * 0.92, color: greens[(hash + layer) % greens.length]! });
            }
            continue;
          }
          const blobs: [number, number, number, number][] = [
            [0, 0, trunkH + 1.35 * scale, 1.55],
            [-30, 14, trunkH + 0.95 * scale, 1.05],
            [32, -11, trunkH + 1.05 * scale, 1.1],
            [5, 30, trunkH + 0.82 * scale, 0.92],
            [-14, -27, trunkH + 1.18 * scale, 0.84],
            [21, 23, trunkH + 1.62 * scale, 0.76],
          ];
          blobs.forEach(([dx, dy, h, w], i) => {
            pushPart({ geo: "canopy", x: tree.x + dx * scale, y: tree.y + dy * scale, h, rx: 0, ry: tree.rotY + i, rz: 0, sx: w * scale, sy: w * droop * scale, sz: w * scale, color: greens[(hash + i) % greens.length]! });
          });
        }
      }
      const trunkGeo = new THREE.CylinderGeometry(0.21, 0.44, 1, 12);
      trunkGeo.translate(0, 0.5, 0);
      const branchGeo = new THREE.CylinderGeometry(0.055, 0.14, 1, 9);
      branchGeo.translate(0, 0.5, 0);
      const canopyGeo = new THREE.SphereGeometry(1, 18, 13);
      {
        // Deslocamento organico + gradiente de AO (base escura, topo vivo):
        // a copa deixa de ser esfera lisa de desenho animado.
        const pos = canopyGeo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          const n = Math.sin(v.x * 5.1 + v.y * 3.3) * Math.cos(v.z * 4.7 - v.y * 2.9)
            + 0.55 * Math.sin(v.x * 9.3 - v.z * 7.1);
          v.multiplyScalar(1 + n * 0.085);
          if (v.y < -0.55) v.y = -0.55 - (v.y + 0.55) * 0.45;
          pos.setXYZ(i, v.x, v.y, v.z);
          const ao = 0.58 + 0.42 * THREE.MathUtils.smoothstep(v.y, -0.8, 0.95);
          colors[i * 3] = ao * 0.96; colors[i * 3 + 1] = ao; colors[i * 3 + 2] = ao * 0.9;
        }
        canopyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        canopyGeo.computeVertexNormals();
      }
      const coneGeo = new THREE.ConeGeometry(1, 1, 18, 4);
      {
        const pos = coneGeo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          const ang = Math.atan2(v.z, v.x);
          const droop = 1 + Math.sin(ang * 7 + v.y * 5.0) * 0.07 * (1 - v.y);
          pos.setXYZ(i, v.x * droop, v.y - Math.abs(Math.sin(ang * 7)) * 0.05 * (1 - v.y), v.z * droop);
          const ao = 0.5 + 0.5 * THREE.MathUtils.smoothstep(v.y, -0.5, 0.5);
          colors[i * 3] = ao * 0.96; colors[i * 3 + 1] = ao; colors[i * 3 + 2] = ao * 0.92;
        }
        coneGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        coneGeo.computeVertexNormals();
      }
      coneGeo.translate(0, 0.5, 0);
      const treeShadowGeo = new THREE.CircleGeometry(1, 22);
      const treeShadowMat = new THREE.MeshBasicMaterial({
        map: this.glowTexture("rgba(2,3,7,0.5)", "rgba(2,3,7,0)"),
        transparent: true, depthWrite: false,
      });
      const barkMat = new THREE.MeshStandardMaterial({
        alphaHash: true,
        map: this.threeTexture(barkDiff), normalMap: this.threeTexture(barkNor, false),
        normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.96,
      });
      const leafMat = new THREE.MeshStandardMaterial({ alphaHash: true, color: 0xffffff, roughness: 0.96, vertexColors: true });
      // Fade anti-oclusão por instância: aFade multiplica o alfa no
      // shader e o alphaHash abre a copa sem custo de transparência.
      for (const mat of [barkMat, leafMat]) {
        mat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nattribute float aFade; varying float vFade;")
            .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = aFade;");
          shader.fragmentShader = shader.fragmentShader
            .replace("#include <common>", "#include <common>\nvarying float vFade;")
            .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vFade;");
        };
        mat.customProgramCacheKey = () => "tree-occlusion-fade";
      }
      const geos: Record<string, { geo: THREE.BufferGeometry; mat: THREE.Material }> = {
        trunk: { geo: trunkGeo, mat: barkMat },
        branch: { geo: branchGeo, mat: barkMat },
        canopy: { geo: canopyGeo, mat: leafMat },
        cone: { geo: coneGeo, mat: leafMat },
        shadow: { geo: treeShadowGeo, mat: treeShadowMat },
      };
      const chunks = new Map<string, TreePart[]>();
      for (const part of parts) {
        const key = Math.floor(wx(part.x) / 30) + "," + Math.floor(wz(part.y) / 30);
        const list = chunks.get(key) ?? [];
        list.push(part);
        chunks.set(key, list);
      }
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      for (const chunk of chunks.values()) {
        const byGeo = new Map<string, TreePart[]>();
        for (const part of chunk) {
          const list = byGeo.get(part.geo) ?? [];
          list.push(part);
          byGeo.set(part.geo, list);
        }
        let cx = 0, cz = 0;
        for (const part of chunk) { cx += wx(part.x); cz += wz(part.y); }
        cx /= chunk.length; cz /= chunk.length;
        let radius = 16;
        for (const part of chunk) radius = Math.max(radius, Math.hypot(wx(part.x) - cx, wz(part.y) - cz) + 16);
        const objects: THREE.Object3D[] = [];
        for (const [geoId, list] of byGeo) {
          const def = geos[geoId]!;
          const geo = def.geo.clone();
          const fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(list.length).fill(1), 1);
          geo.setAttribute("aFade", fadeAttr);
          const mesh = new THREE.InstancedMesh(geo, def.mat, list.length);
          list.forEach((part, i) => {
            if (part.strength > 0) {
              this.treeFades[part.tree]?.slots.push({ attr: fadeAttr, index: i, strength: part.strength });
            }
            e.set(part.rx, part.ry, part.rz, "YXZ");
            q.setFromEuler(e);
            m4.compose(new THREE.Vector3(wx(part.x), gy(part.x, part.y) + part.h - 0.04, wz(part.y)), q, new THREE.Vector3(part.sx, part.sy, part.sz));
            mesh.setMatrixAt(i, m4);
            mesh.setColorAt(i, new THREE.Color(part.color));
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.castShadow = this.quality > 0 && geoId !== "shadow";
          mesh.receiveShadow = geoId !== "shadow";
          if (geoId === "shadow") mesh.renderOrder = 1;
          mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 7, cz), radius);
          this.scene.add(mesh);
          objects.push(mesh);
        }
        this.chunkCulling.push({ objects, cx, cz, radius });
      }
    }

    // Anéis dourados das zonas seguras das cidades.
    for (const zone of SAFE_ZONES) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(zone.r * S - 0.22, zone.r * S, 72),
        new THREE.MeshBasicMaterial({
          color: 0xf3d97b, transparent: true, opacity: 0.42,
          depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wx(zone.x), gy(zone.x, zone.y) + 0.06, wz(zone.y));
      ring.renderOrder = 2;
      this.scene.add(ring);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(zone.r * S, 48),
        new THREE.MeshBasicMaterial({
          color: 0xf3d97b, transparent: true, opacity: 0.045,
          depthWrite: false,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(wx(zone.x), gy(zone.x, zone.y) + 0.05, wz(zone.y));
      disc.renderOrder = 1;
      this.scene.add(disc);
    }

    // Praças habitadas: placas, bancos e luzes locais para dar escala humana.
    const timber = new THREE.MeshStandardMaterial({ color: 0x493323, roughness: 0.88 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x555565, roughness: 0.96 });
    const townSpecs = [
      { x: 2240, y: 4920, tint: 0xc58a4a },
      { x: 7040, y: 760, tint: 0x8db7cf },
      { x: 7660, y: 5660, tint: 0xa88bc9 },
    ];
    for (const [townIndex, town] of townSpecs.entries()) {
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.4, 0.18), timber);
      post.position.y = 1.2;
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.72, 0.14), timber);
      board.position.set(0, 1.95, 0);
      const inset = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.46, 0.025), new THREE.MeshStandardMaterial({ color: town.tint, roughness: 0.72, emissive: town.tint, emissiveIntensity: 0.12 }));
      inset.position.set(0, 1.95, 0.085);
      sign.add(post, board, inset);
      sign.position.set(wx(town.x), gy(town.x, town.y), wz(town.y + 760));
      sign.rotation.y = Math.PI;
      sign.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(sign);
      for (const side of [-1, 1]) {
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 0.5), timber);
        bench.position.set(wx(town.x + side * 7.5 * 40), gy(town.x, town.y) + 0.42, wz(town.y + 4.0 * 40));
        bench.castShadow = true;
        this.scene.add(bench);
        const supportA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.12), stone);
        const supportB = supportA.clone();
        supportA.position.set(wx(town.x + side * 7.9 * 40), gy(town.x, town.y) + 0.21, wz(town.y + 4.0 * 40));
        supportB.position.set(wx(town.x + side * 7.1 * 40), gy(town.x, town.y) + 0.21, wz(town.y + 4.0 * 40));
        this.scene.add(supportA, supportB);
      }
      // Luz pontual de praça só no perfil alto: cada luz extra entra no
      // shader de todos os materiais e pesa em cada pixel no celular.
      if (this.quality === 2) {
        const plazaLight = new THREE.PointLight(town.tint, 7, 15, 2);
        plazaLight.position.set(wx(town.x), gy(town.x, town.y) + 4.2, wz(town.y));
        this.scene.add(plazaLight);
      }

      // Silhueta própria de cada assentamento: cais mercantil, menires boreais e obeliscos rúnicos.
      if (townIndex === 0) {
        const awning = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 2.1), new THREE.MeshStandardMaterial({ color: 0x6b3a2b, roughness: 0.9 }));
        awning.position.set(wx(town.x - 4.4 * 40), gy(town.x, town.y) + 2.8, wz(town.y + 2.6 * 40));
        awning.castShadow = true; this.scene.add(awning);
        for (let crate = 0; crate < 3; crate++) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.8, 0.85), timber);
          box.position.set(wx(town.x + (crate - 1) * 1.45 * 40), gy(town.x, town.y) + 0.42, wz(town.y - 6.0 * 40));
          box.rotation.y = crate * 0.24; box.castShadow = true; this.scene.add(box);
        }
      } else if (townIndex === 1) {
        const iceMat = new THREE.MeshStandardMaterial({ color: 0x8fb8ca, roughness: 0.1, metalness: 0.12, emissive: 0x23465b, emissiveIntensity: 0.28, envMapIntensity: 1.8 });
        for (let shard = 0; shard < 5; shard++) {
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.9 + (shard % 3) * 0.26, 0), iceMat);
          const a = shard * Math.PI * 0.4;
          crystal.position.set(wx(town.x + Math.cos(a) * 6.2 * 40), gy(town.x, town.y) + 1.45 + (shard % 2) * 0.65, wz(town.y + Math.sin(a) * 6.2 * 40));
          crystal.scale.y = 1.8; crystal.rotation.y = a; crystal.castShadow = true; this.scene.add(crystal);
        }
      } else {
        const runeMat = new THREE.MeshStandardMaterial({ color: 0x71558f, roughness: 0.65, emissive: 0x46286c, emissiveIntensity: 0.32 });
        for (let rune = 0; rune < 4; rune++) {
          const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.38, 3.7, 6), stone);
          const a = rune * Math.PI / 2 + Math.PI / 4;
          pillar.position.set(wx(town.x + Math.cos(a) * 7.6 * 40), gy(town.x, town.y) + 1.85, wz(town.y + Math.sin(a) * 7.6 * 40));
          pillar.castShadow = true; this.scene.add(pillar);
          const runeLight = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), runeMat);
          runeLight.position.copy(pillar.position); runeLight.position.y += 1.8; this.scene.add(runeLight);
        }
      }

    }



    // Sombras de contato em InstancedMesh por chunk: uma chamada por bloco,
    // em vez de milhares de sprites individuais no mundo expandido.
    const contactTexture = this.glowTexture("rgba(3,4,9,0.82)", "rgba(3,4,9,0)");
    const contactMaterial = new THREE.MeshBasicMaterial({
      map: contactTexture, transparent: true, opacity: 0.92, depthWrite: false,
      color: 0x777b8d, side: THREE.DoubleSide,
    });
    const contactGeo = new THREE.PlaneGeometry(1, 1);
    const contactChunks = new Map<string, Placement[]>();
    for (const group of trees) for (const tree of group) {
      const key = Math.floor(wx(tree.x) / 30) + "," + Math.floor(wz(tree.y) / 30);
      const list = contactChunks.get(key) ?? [];
      list.push(tree);
      contactChunks.set(key, list);
    }
    const contactMatrix = new THREE.Matrix4();
    const contactQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    for (const entries of contactChunks.values()) {
      const shadows = new THREE.InstancedMesh(contactGeo, contactMaterial, entries.length);
      let cx = 0, cz = 0;
      entries.forEach((tree, index) => {
        const radius = 2.5 * Math.max(tree.sx, tree.sz);
        contactMatrix.compose(
          new THREE.Vector3(wx(tree.x), gy(tree.x, tree.y) + 0.035, wz(tree.y)),
          contactQuat,
          new THREE.Vector3(radius * 2.7, radius * 2.05, 1),
        );
        shadows.setMatrixAt(index, contactMatrix);
        cx += wx(tree.x);
        cz += wz(tree.y);
      });
      shadows.instanceMatrix.needsUpdate = true;
      shadows.renderOrder = 1;
      this.scene.add(shadows);
      const centerX = cx / entries.length;
      const centerZ = cz / entries.length;
      let chunkRadius = 6;
      for (const tree of entries) {
        const extent = 2.5 * Math.max(tree.sx, tree.sz) * 5.2;
        chunkRadius = Math.max(chunkRadius, Math.hypot(wx(tree.x) - centerX, wz(tree.y) - centerZ) + extent);
      }
      this.chunkCulling.push({ objects: [shadows], cx: centerX, cz: centerZ, radius: chunkRadius });
    }

    // Feixes atmosféricos do eclipse. Geometria transparente, sem pós-processamento caro.
    if (this.quality > 0) {
      const beamMaterial = new THREE.MeshBasicMaterial({
        color: 0xb9a2ff, transparent: true, opacity: this.quality === 2 ? 0.1 : 0.055,
        depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      });
      const beamSpecs = [
        { x: 2850, y: 300, h: 13, r: 3.8, rot: -0.12 },
        { x: 2850, y: 1280, h: 11, r: 3.0, rot: 0.08 },
        { x: 650, y: 2120, h: 10, r: 2.6, rot: -0.06 },
        { x: 2850, y: 1960, h: 12, r: 3.2, rot: 0.1 },
      ];
      for (const spec of beamSpecs) {
        const beam = new THREE.Mesh(new THREE.ConeGeometry(spec.r, spec.h, 24, 1, true), beamMaterial);
        beam.position.set(wx(spec.x) - 1.8, spec.h * 0.52, wz(spec.y) - 1.2);
        beam.rotation.z = spec.rot;
        beam.renderOrder = 2;
        this.scene.add(beam);
      }
    }
    this.addInstanced(
      "tocha",
      TORCHES.map((t) => ({ x: t.x, y: t.y, rotY: rnd() * 6.3, sx: 1.3, sy: 1.3, sz: 1.3 })),
      false, 36, 0.8,
    );
    // Chamas das tochas: material compartilhado, cintila junto.
    const tocha = this.models.get("tocha");
    tocha?.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.name === "chama" || o.name === "chama_nucleo")) {
        const m = o.material as THREE.MeshStandardMaterial;
        if (!this.flameMats.includes(m)) this.flameMats.push(m);
      }
    });
    const glowTex = this.glowTexture("rgba(255,170,80,0.85)", "rgba(255,110,30,0)");
    for (const t of TORCHES) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      sprite.position.set(wx(t.x), gy(t.x, t.y) + 4.35, wz(t.y));
      sprite.scale.setScalar(3.4);
      this.scene.add(sprite);
      this.glowSprites.push({ sprite, phase: rnd() * 10, base: 3.4 });
      // Facho da tocha na névoa (volumétrica barata): cone aditivo com
      // queda suave, aceso só perto da câmera (culling no render).
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(2.1, 4.8, 20, 1, true),
        volumetricBeamMaterial(0xff9a4d, this.quality === 2 ? 0.19 : 0.13),
      );
      beam.position.set(wx(t.x), gy(t.x, t.y) + 2.25, wz(t.y));
      beam.renderOrder = 3;
      this.scene.add(beam);
      this.torchBeams.push(beam);
    }

    // Muros da catedral (pedra escura com filete superior).
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3a3f4d, roughness: 0.95 });
    const stoneDark = new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.97 });
    for (const w of walls) {
      const isSouth = w.y === 1280;
      const height = isSouth ? 5.9 : 7.0;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w.w * S, height, Math.max(w.h * S, 1.1)), stoneMat);
      mesh.position.set(wx(w.x), gy(w.x, w.y) + height / 2 - 0.1, wz(w.y));
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.registerObjectFade(mesh, w.x, w.y, Math.max(w.w, w.h) / 2);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w.w * S, 0.35, Math.max(w.h * S, 1.1) + 0.35), stoneDark);
      trim.position.set(wx(w.x), gy(w.x, w.y) + height + 0.07, wz(w.y));
      trim.castShadow = true;
      this.scene.add(trim);
      this.registerObjectFade(trim, w.x, w.y, Math.max(w.w, w.h) / 2);
    }
    // Pilares da nave.
    const pillarGeo = new THREE.CylinderGeometry(0.85, 1.05, 10, 10);
    const capitalGeo = new THREE.BoxGeometry(2.3, 0.65, 2.3);
    for (const p of pillars) {
      const col = new THREE.Mesh(pillarGeo, stoneMat);
      col.position.set(wx(p.x), gy(p.x, p.y) + 4.9, wz(p.y));
      col.castShadow = col.receiveShadow = true;
      const cap = new THREE.Mesh(capitalGeo, stoneDark);
      cap.position.set(wx(p.x), gy(p.x, p.y) + 10.1, wz(p.y));
      cap.castShadow = true;
      const base = new THREE.Mesh(capitalGeo, stoneDark);
      base.position.set(wx(p.x), gy(p.x, p.y) + 0.15, wz(p.y));
      this.scene.add(col, cap, base);
      this.registerObjectFade(col, p.x, p.y, 55);
      this.registerObjectFade(cap, p.x, p.y, 55);
    }

    // Peças únicas: fachada, portão, mausoléu, altar.
    this.registerObjectFade(this.cloneAt("fachada", 2850, 165, 0, 2.05), 2850, 165, 260);
    const mausoleu = this.cloneAt("mausoleu", 3050, 1620, 0, 1);
    mausoleu.scale.set(340 * S / 4.0, 1.8, 225 * S / 3.5);
    this.registerObjectFade(mausoleu, 3050, 1620, 210);
    const altar = this.cloneAt("altar", 2850, 300, 0, 1.3);
    this.registerObjectFade(altar, 2850, 300, 95);
    altar.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.name === "cristal" || o.name === "chama_nucleo")) {
        this.altarMats.push(o.material as THREE.MeshStandardMaterial);
      }
    });
    if (this.quality === 2) {
      const altarLight = new THREE.PointLight(0x9a6bff, 30, 18, 1.7);
      altarLight.position.set(wx(2850), gy(2850, 300) + 3.2, wz(300));
      this.scene.add(altarLight);
    }

    // Portão: separa as grades de ferro do centro para afundarem ao abrir.
    const portao = this.cloneAt("portao", GATE.x, GATE.y, 0, 1.5);
    portao.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name === "ferro" && !this.gateBars) {
        const bars = this.splitMesh(o, (cx, cy) => Math.abs(cx) < 1.05 && cy < 4.2);
        if (bars) {
          o.parent?.add(bars);
          this.gateBars = bars;
        }
      }
    });
    this.registerObjectFade(portao, GATE.x, GATE.y, 150);

    // Forja da Marta: base de pedra, chaminé e brasas acesas.
    const forge = new THREE.Group();
    const fbase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.6), stoneDark);
    fbase.position.y = 0.55;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 2.6, 8), stoneMat);
    chimney.position.set(-0.7, 2.2, -0.3);
    const coals = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.22, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x2a1206, emissive: 0xff6a1a, emissiveIntensity: 2.4, roughness: 1 }),
    );
    coals.position.set(0.25, 1.15, 0.1);
    forge.add(fbase, chimney, coals);
    forge.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
    });
    forge.scale.setScalar(1.45);
    forge.position.set(wx(900), gy(900, 1830), wz(1830));
    forge.rotation.y = -0.5;
    this.scene.add(forge);
    this.registerObjectFade(forge, 900, 1830, 85);
    const forgeGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    forgeGlow.position.set(wx(900), gy(900, 1830) + 2.3, wz(1830));
    forgeGlow.scale.setScalar(4.6);
    this.scene.add(forgeGlow);
    this.glowSprites.push({ sprite: forgeGlow, phase: 3, base: 4.6 });

    this.buildEnterableHouses();
    await this.yieldToBrowser();

    // Arquitetura gótica densa (arcos, torres, estátuas, pontes, aqueduto,
    // criptas e props por bioma), instanciada por bloco com culling igual
    // ao resto do cenário; perfil leve mantém as silhuetas sem os detalhes.
    await this.yieldToBrowser();
    const gothic = await buildGothicStructures(this.scene, {
      quality: this.quality,
      registerChunk: (objects, cx, cz) => {
        let radius = 30;
        for (const object of objects) {
          const bounds = (object as THREE.InstancedMesh).boundingSphere;
          if (bounds) radius = Math.max(radius, Math.hypot(bounds.center.x - cx, bounds.center.z - cz) + bounds.radius);
        }
        this.chunkCulling.push({ objects, cx, cz, radius });
      },
      applySurface: (material) => this.applyProceduralSurface(material),
      textures: {
        stone: castleDiff, stoneNormal: castleNor,
        medieval: medievalDiff, medievalNormal: medievalNor,
        wood: woodDiff, woodNormal: woodNor,
        roof: roofDiff, roofNormal: roofNor,
        plaster: plasterDiff,
      },
      yieldControl: () => this.yieldToBrowser(),
    });
    for (const entry of gothic.fades) {
      this.occludables.push({ x: entry.x, y: entry.y, r: entry.r, fade: 1, slots: entry.slots, mats: [] });
    }
  }

  // Casas ENTRÁVEIS: interior de verdade (piso de madeira, mesa, cama,
  // lareira acesa, estante, barris, lampião). Ao entrar, teto + parede da
  // frente + porta/janelas da frente ficam translúcidos com fade suave,
  // para a câmera nunca perder o Kael lá dentro. Só as casas perto do
  // jogador atualizam o fade (perfil leve agradece).
  private buildEnterableHouses() {
    const themes: Record<EnterableHouse["theme"], { plaster: number; roof: number; accent: number; rug: number }> = {
      vila: { plaster: 0x9a8668, roof: 0x5a362c, accent: 0xc9a227, rug: 0x5d1220 },
      porto: { plaster: 0x8d8271, roof: 0x3d4a57, accent: 0xc58a4a, rug: 0x274156 },
      boreal: { plaster: 0xa7b0b4, roof: 0x33475a, accent: 0x8db7cf, rug: 0x2c4256 },
      crepusculo: { plaster: 0x8a7694, roof: 0x403257, accent: 0xa88bc9, rug: 0x3c2748 },
      charco: { plaster: 0x7e8a6b, roof: 0x46543a, accent: 0x9db380, rug: 0x35452e },
      fronteira: { plaster: 0x97836a, roof: 0x5d3d2d, accent: 0xd6b75c, rug: 0x59331f },
    };
    const glowTex = this.glowTexture("rgba(255,180,90,0.9)", "rgba(255,120,40,0)");
    for (const house of ENTERABLE_HOUSES) {
      const theme = themes[house.theme];
      const W = house.w * S;
      const D = house.h * S;
      const wallH = 3.65;
      const rise = 2.05;
      const t = 0.45;
      const group = new THREE.Group();
      group.position.set(wx(house.x), gy(house.x, house.y), wz(house.y));
      group.rotation.y = house.doorSide === 1 ? 0 : Math.PI;
      const plaster = new THREE.MeshStandardMaterial({
        map: this.threeTexture(plasterDiff), color: theme.plaster, roughness: 0.94,
      });
      const frontMat = plaster.clone();
      frontMat.transparent = true;
      const roofMat = new THREE.MeshStandardMaterial({
        map: this.threeTexture(roofDiff), normalMap: this.threeTexture(roofNor, false),
        color: theme.roof, roughness: 0.9, transparent: true,
      });
      const timber = new THREE.MeshStandardMaterial({
        map: this.threeTexture(woodDiff), normalMap: this.threeTexture(woodNor, false),
        color: 0x6b4a2f, roughness: 0.9,
      });
      const frontTimber = timber.clone();
      frontTimber.transparent = true;
      const stone = new THREE.MeshStandardMaterial({ color: 0x4c525e, roughness: 0.96 });
      const floorMat = new THREE.MeshStandardMaterial({
        map: this.threeTexture(woodDiff), normalMap: this.threeTexture(woodNor, false),
        color: 0x8a6844, roughness: 0.85,
      });
      const windowMat = new THREE.MeshStandardMaterial({
        color: 0xffc46b, emissive: 0xff9a3d, emissiveIntensity: 1.7, roughness: 0.4, transparent: true,
      });
      const fireMat = new THREE.MeshStandardMaterial({
        color: 0xff7a26, emissive: 0xff5a12, emissiveIntensity: 2.6, roughness: 1,
      });
      const lanternMat = new THREE.MeshStandardMaterial({
        color: 0xffd9a0, emissive: 0xffb45e, emissiveIntensity: 2.2, roughness: 0.5,
      });
      const fadeMats = [
        { mat: roofMat, base: 1 },
        { mat: frontMat, base: 1 },
        { mat: frontTimber, base: 1 },
        { mat: windowMat, base: 1 },
      ];
      const box = (
        mat: THREE.Material, sx: number, sy: number, sz: number,
        x: number, y: number, z: number, parent: THREE.Object3D = group,
      ) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = this.quality > 0;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };
      // Fundação, piso de madeira e tapete.
      box(stone, W + 0.55, 0.3, D + 0.55, 0, -0.13, 0);
      box(floorMat, W - 0.55, 0.07, D - 0.55, 0, 0.025, 0);
      box(new THREE.MeshStandardMaterial({ color: theme.rug, roughness: 1 }), 2.15, 0.035, 1.5, 0, 0.075, D * 0.02);
      // Paredes: fundo e laterais sólidas; frente em dois segmentos + verga,
      // com vão de porta de verdade (a colisão do mundo espelha isto).
      box(plaster, W, wallH, t, 0, wallH / 2, -D / 2 + t / 2);
      box(plaster, t, wallH, D - t * 2, -W / 2 + t / 2, wallH / 2, 0);
      box(plaster, t, wallH, D - t * 2, W / 2 - t / 2, wallH / 2, 0);
      const gap = 112 * S;
      const segW = (W - gap) / 2;
      const frontL = box(frontMat, segW, wallH, t, -(gap / 2 + segW / 2), wallH / 2, D / 2 - t / 2);
      const frontR = box(frontMat, segW, wallH, t, gap / 2 + segW / 2, wallH / 2, D / 2 - t / 2);
      const lintel = box(frontMat, gap, wallH - 2.95, t, 0, 2.95 + (wallH - 2.95) / 2, D / 2 - t / 2);
      frontL.renderOrder = frontR.renderOrder = lintel.renderOrder = 3;
      // Vigas de madeira (enxaimel): cantos, topo e diagonais da frente.
      for (const sx of [-1, 1]) {
        box(sx < 0 ? timber : timber, 0.18, wallH, 0.18, sx * (W / 2 - 0.09), wallH / 2, -D / 2 + 0.09);
        const corner = box(frontTimber, 0.18, wallH, 0.18, sx * (W / 2 - 0.09), wallH / 2, D / 2 - 0.09);
        corner.renderOrder = 3;
      }
      box(timber, W, 0.18, 0.2, 0, wallH - 0.09, -D / 2 + 0.1);
      const frontBeam = box(frontTimber, W, 0.18, 0.2, 0, wallH - 0.09, D / 2 - 0.1);
      frontBeam.renderOrder = 3;
      for (const sx of [-1, 1]) {
        const diag = box(frontTimber, 0.13, wallH * 0.92, 0.13, sx * (W / 2 - segW / 2), wallH / 2, D / 2 + 0.02);
        diag.rotation.z = sx * 0.42;
        diag.renderOrder = 3;
      }
      // Telhado de duas águas com beiral, cumeeira e empenas.
      const slopeRun = D / 2 + 0.48;
      const slopeLen = Math.hypot(slopeRun, rise);
      const slopeAng = Math.atan2(rise, slopeRun);
      const roofFront = box(roofMat, W + 0.75, 0.14, slopeLen, 0, wallH + rise / 2 - 0.03, slopeRun / 2);
      roofFront.rotation.x = slopeAng;
      roofFront.renderOrder = 3;
      const roofBack = box(roofMat, W + 0.75, 0.14, slopeLen, 0, wallH + rise / 2 - 0.03, -slopeRun / 2);
      roofBack.rotation.x = -slopeAng;
      roofBack.renderOrder = 3;
      const ridge = box(roofMat, W + 0.8, 0.17, 0.24, 0, wallH + rise + 0.03, 0);
      ridge.renderOrder = 3;
      for (const sx of [-1, 1]) {
        const shape = new THREE.Shape();
        shape.moveTo(-D / 2, wallH);
        shape.lineTo(D / 2, wallH);
        shape.lineTo(0, wallH + rise);
        shape.closePath();
        const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false }), plaster);
        gable.rotation.y = Math.PI / 2;
        gable.position.x = sx * (W / 2 - t / 2) - t / 2;
        gable.castShadow = this.quality > 0;
        gable.receiveShadow = true;
        group.add(gable);
      }
      // Chaminé com fumaça de brilho quente na boca.
      box(stone, 0.55, 1.6, 0.55, W * 0.28, wallH + rise * 0.62, -D * 0.18);
      box(stone, 0.72, 0.16, 0.72, W * 0.28, wallH + rise * 0.62 + 0.86, -D * 0.18);
      // Janelas acesas da frente (fade junto) e da lateral.
      for (const sx of [-1, 1]) {
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.25), windowMat);
        win.position.set(sx * (gap / 2 + segW / 2), 2.3, D / 2 + 0.02);
        win.renderOrder = 3;
        group.add(win);
        const frame = box(frontTimber, 1.05, 0.13, 0.08, sx * (gap / 2 + segW / 2), 2.98, D / 2 + 0.02);
        frame.renderOrder = 3;
        const sill = box(frontTimber, 1.05, 0.13, 0.12, sx * (gap / 2 + segW / 2), 1.62, D / 2 + 0.03);
        sill.renderOrder = 3;
      }
      const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.18), windowMat);
      sideWin.rotation.y = -Math.PI / 2;
      sideWin.position.set(-W / 2 - 0.02, 2.3, -D * 0.1);
      group.add(sideWin);
      // Porta aberta, degrau, toldo e lampião da entrada.
      const hinge = new THREE.Group();
      hinge.position.set(-gap / 2 + 0.04, 0, D / 2 - t / 2);
      hinge.rotation.y = -1.02;
      const doorMat = timber.clone();
      doorMat.transparent = true;
      fadeMats.push({ mat: doorMat, base: 1 });
      const doorPanel = box(doorMat, gap - 0.12, 2.9, 0.11, (gap - 0.12) / 2, 1.45, 0, hinge);
      doorPanel.renderOrder = 3;
      box(frontTimber, gap - 0.2, 0.17, 0.12, (gap - 0.12) / 2, 2.35, 0.03, hinge);
      box(frontTimber, gap - 0.2, 0.17, 0.12, (gap - 0.12) / 2, 0.6, 0.03, hinge);
      const knob = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.8, roughness: 0.35 }),
      );
      knob.position.set(gap - 0.3, 1.45, 0.09);
      hinge.add(knob);
      group.add(hinge);
      box(stone, gap + 0.5, 0.16, 0.75, 0, 0.05, D / 2 + 0.36);
      const awning = box(roofMat, gap + 1.0, 0.11, 1.45, 0, 3.3, D / 2 + 0.58);
      awning.rotation.x = 0.42;
      awning.renderOrder = 3;
      const entryLantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), lanternMat);
      entryLantern.position.set(gap / 2 + 0.45, 3.05, D / 2 + 0.3);
      group.add(entryLantern);
      // ---- Interior mobiliado (posições espelham a colisão do mundo) ----
      // Mesa com bancos, vela e pratos.
      const tableX = -W * 0.27, tableZ = D * 0.1;
      box(timber, 1.6, 0.09, 1.05, tableX, 0.78, tableZ);
      for (const lx of [-0.68, 0.68]) for (const lz of [-0.4, 0.4]) {
        box(timber, 0.11, 0.74, 0.11, tableX + lx, 0.39, tableZ + lz);
      }
      box(timber, 1.35, 0.08, 0.3, tableX, 0.46, tableZ + 0.78);
      box(timber, 1.35, 0.08, 0.3, tableX, 0.46, tableZ - 0.78);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.22, 8), lanternMat);
      candle.position.set(tableX + 0.3, 0.94, tableZ);
      group.add(candle);
      for (const px of [-0.42, 0.42]) {
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.17, 0.13, 0.035, 14),
          new THREE.MeshStandardMaterial({ color: 0xd8d0c1, roughness: 0.55 }),
        );
        plate.position.set(tableX + px, 0.845, tableZ + (px < 0 ? 0.18 : -0.18));
        group.add(plate);
      }
      // Cama com cobertor da cor do tema e travesseiro.
      const bedX = W * 0.28, bedZ = -D * 0.22;
      box(timber, 1.4, 0.32, 2.2, bedX, 0.28, bedZ);
      box(new THREE.MeshStandardMaterial({ color: 0xcfc4ae, roughness: 1 }), 1.28, 0.2, 2.05, bedX, 0.54, bedZ);
      box(new THREE.MeshStandardMaterial({ color: theme.rug, roughness: 1 }), 1.34, 0.13, 1.35, bedX, 0.62, bedZ + 0.32);
      box(new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 1 }), 0.82, 0.16, 0.44, bedX, 0.66, bedZ - 0.74);
      box(timber, 1.4, 1.05, 0.12, bedX, 0.72, bedZ - 1.12);
      // Lareira de pedra com fogo aceso e manto.
      const fireX = -W * 0.18, fireZ = -D / 2 + 0.75;
      box(stone, 1.8, 1.55, 0.85, fireX, 0.78, fireZ);
      box(new THREE.MeshStandardMaterial({ color: 0x120b08, roughness: 1 }), 1.05, 0.95, 0.2, fireX, 0.58, fireZ + 0.36);
      box(timber, 2.0, 0.12, 1.0, fireX, 1.62, fireZ);
      for (let i = 0; i < 3; i++) {
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17 - i * 0.035, 0.62 - i * 0.1, 9), fireMat);
        flame.position.set(fireX + (i - 1) * 0.24, 0.48 + i * 0.05, fireZ + 0.42);
        group.add(flame);
      }
      for (const lx of [-0.24, 0.2]) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 8), timber);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = lx;
        log.position.set(fireX + lx, 0.2, fireZ + 0.44);
        group.add(log);
      }
      const fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      fireGlow.position.set(fireX, 0.85, fireZ + 0.72);
      fireGlow.scale.setScalar(2.5);
      group.add(fireGlow);
      this.glowSprites.push({ sprite: fireGlow, phase: house.seed, base: 2.5 });
      // Estante com livros coloridos.
      const shelfX = -W / 2 + 0.7, shelfZ = -D * 0.16;
      box(timber, 0.72, 1.95, 0.14, shelfX, 0.98, shelfZ - 0.92);
      box(timber, 0.72, 1.95, 0.14, shelfX, 0.98, shelfZ + 0.92);
      const bookColors = [0x7a2e35, 0x2e4a6b, 0x3f5a3a, 0x8a6a2f, 0x54386b, 0x9a4a2f];
      for (let shelf = 0; shelf < 3; shelf++) {
        const y = 0.42 + shelf * 0.58;
        box(timber, 0.68, 0.07, 1.9, shelfX, y, shelfZ);
        for (let b = 0; b < 7; b++) {
          if ((b + shelf + house.seed) % 6 === 5) continue;
          box(
            new THREE.MeshStandardMaterial({ color: bookColors[(b + shelf * 2 + house.seed) % bookColors.length], roughness: 0.85 }),
            0.42, 0.4 + ((b * 7 + shelf) % 3) * 0.05, 0.16,
            shelfX + 0.05, y + 0.25, shelfZ - 0.72 + b * 0.24,
          );
        }
      }
      // Barris e caixa.
      for (const [bx, bz] of [[W * 0.35, D * 0.3], [W * 0.35 - 0.62, D * 0.3 + 0.34]] as const) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.88, 14), timber);
        barrel.position.set(bx, 0.46, bz);
        barrel.castShadow = this.quality > 0;
        barrel.receiveShadow = true;
        group.add(barrel);
        const hoop = new THREE.Mesh(
          new THREE.TorusGeometry(0.345, 0.025, 6, 20),
          new THREE.MeshStandardMaterial({ color: 0x2b2f3a, metalness: 0.7, roughness: 0.45 }),
        );
        hoop.rotation.x = Math.PI / 2;
        hoop.position.set(bx, 0.68, bz);
        group.add(hoop);
      }
      const crate = box(timber, 0.95, 0.85, 0.95, -W * 0.37, 0.45, D * 0.32);
      crate.rotation.y = 0.18;
      // Lampião pendurado, estandarte e quadro na parede do fundo.
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.75, 6), stone);
      chain.position.set(0, wallH - 0.36, 0);
      group.add(chain);
      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), lanternMat);
      lantern.position.set(0, wallH - 0.88, 0);
      group.add(lantern);
      const lanternGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      lanternGlow.position.set(0, wallH - 0.88, 0);
      lanternGlow.scale.setScalar(2.1);
      group.add(lanternGlow);
      this.glowSprites.push({ sprite: lanternGlow, phase: house.seed + 4, base: 2.1 });
      const banner = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 1.35),
        new THREE.MeshStandardMaterial({ color: theme.rug, roughness: 1, side: THREE.DoubleSide }),
      );
      banner.position.set(W * 0.3, 1.62, -D / 2 + t + 0.03);
      group.add(banner);
      const sigil = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.17, 0),
        new THREE.MeshStandardMaterial({ color: theme.accent, emissive: theme.accent, emissiveIntensity: 0.55, roughness: 0.4 }),
      );
      sigil.scale.y = 1.5;
      sigil.position.set(W * 0.3, 1.72, -D / 2 + t + 0.09);
      group.add(sigil);
      // Arbustos e vaso florido do lado de fora (casa habitada, não caixa).
      const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x2c442e, roughness: 0.97 });
      for (const sx of [-1, 1]) {
        const hedge = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), hedgeMat);
        hedge.scale.set(1.15, 0.62, 0.9);
        hedge.position.set(sx * (W / 2 - 0.35), 0.4, D / 2 + 0.55);
        hedge.castShadow = this.quality > 0;
        hedge.receiveShadow = true;
        group.add(hedge);
      }
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.42, 12), stone);
      pot.position.set(gap / 2 + 0.72, 0.21, D / 2 + 0.62);
      group.add(pot);
      const blooms = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 12, 9),
        new THREE.MeshStandardMaterial({ color: theme.accent, roughness: 0.9, emissive: theme.accent, emissiveIntensity: 0.14 }),
      );
      blooms.scale.y = 0.72;
      blooms.position.set(gap / 2 + 0.72, 0.62, D / 2 + 0.62);
      group.add(blooms);
      // Sombra de contato longa para sudeste.
      const contact = new THREE.Mesh(
        new THREE.PlaneGeometry(W * 1.8, D * 1.65),
        new THREE.MeshBasicMaterial({
          map: this.glowTexture("rgba(2,3,8,0.6)", "rgba(2,3,8,0)"),
          transparent: true, depthWrite: false, opacity: 0.8,
        }),
      );
      contact.rotation.x = -Math.PI / 2;
      contact.rotation.z = 0.5;
      contact.position.set(W * 0.3, 0.03, D * 0.28);
      contact.renderOrder = 1;
      group.add(contact);
      // Todos os materiais da casa entram no fade: parede/teto/móvel
      // nenhum tampa o Kael, dentro ou fora dela.
      {
        const seen = new Map<string, THREE.MeshStandardMaterial>();
        for (const fade of fadeMats) seen.set(fade.mat.uuid, fade.mat);
        group.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const cloned = mats.map((mat) => {
            let clone = seen.get(mat.uuid);
            if (!clone) {
              clone = mat.clone() as THREE.MeshStandardMaterial;
              clone.transparent = true;
              seen.set(mat.uuid, clone);
              fadeMats.push({ mat: clone, base: clone.opacity });
            }
            return clone;
          });
          o.material = Array.isArray(o.material) ? cloned : cloned[0]!;
        });
      }
      this.scene.add(group);
      this.enterable.push({ house, group, fadeMats, opacity: 1, fireMat, lanternMat });
    }
    // Uma luz quente reaproveitada para o interior onde o Kael estiver.
    this.interiorLight = new THREE.PointLight(0xffb45e, 0, 10, 1.8);
    this.scene.add(this.interiorLight);
  }

  // Vegetação baixa procedural: dá escala e profundidade ao terreno sem assets externos.
  // Instancing por blocos mantém o custo baixo e acompanha o culling do cenário.
  private async buildGroundCover() {
    const rnd = mulberry32(731904);
    const chunks = new Map<string, { x: number; y: number; rot: number; scale: number; tint: number }[]>();
    const distanceToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
      const dx = bx - ax, dy = by - ay;
      const t = clamp(((px - ax) * dx + (py - ay) * dy) / Math.max(1, dx * dx + dy * dy), 0, 1);
      return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    };
    // Segmentos pré-calculados com rejeição por caixa: antes eram 7.500
    // tentativas × (todos os segmentos + ~1.800 obstáculos com hypot),
    // milhões de contas síncronas congelando a entrada no celular.
    const segments: { ax: number; ay: number; bx: number; by: number }[] = [];
    for (const path of PATHS) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!, b = path[i]!;
        segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
      }
    }
    const nearPath = (x: number, y: number) => segments.some((s) =>
      x > Math.min(s.ax, s.bx) - 92 && x < Math.max(s.ax, s.bx) + 92 &&
      y > Math.min(s.ay, s.by) - 92 && y < Math.max(s.ay, s.by) + 92 &&
      distanceToSegment(x, y, s.ax, s.ay, s.bx, s.by) < 92,
    );
    const nearStructure = (x: number, y: number) => obstaclesNear(x, y, 220).some((o) =>
      (o.kind === "house" || o.kind === "wall" || o.kind === "mausoleum" || o.kind === "forge" || o.kind === "structure") &&
      Math.hypot(x - o.x, y - o.y) < (o.r + 65),
    );
    const nearPlaza = (x: number, y: number) =>
      [[650, 2120, 320], [2240, 4920, 235], [7040, 760, 220], [7660, 5660, 240]]
        .some(([cx, cy, radius]) => Math.hypot(x - cx!, y - cy!) < radius!);
    const nearWater = (x: number, y: number) =>
      PUDDLES.some((p) => ((x - p.x) / (p.rx + 24)) ** 2 + ((y - p.y) / (p.ry + 24)) ** 2 < 1);
    const tries = this.quality === 2 ? 9000 : this.quality === 1 ? 5600 : 3400;
    for (let i = 0; i < tries; i++) {
      if (i > 0 && i % 500 === 0) await this.yieldToBrowser();
      const x = 45 + rnd() * (WORLD_W - 90);
      const y = 45 + rnd() * (WORLD_H - 90);
      if (nearPath(x, y) || nearStructure(x, y) || nearPlaza(x, y) || nearWater(x, y)) continue;
      const key = String(Math.floor(wx(x) / 24)) + "," + String(Math.floor(wz(y) / 24));
      const list = chunks.get(key) ?? [];
      // Cor e escala das lâminas acompanham o bioma real do mapa.
      const biome = regionAt(x, y).id;
      const region = biome === "coroa-boreal" ? 0xa8b8bf
        : biome === "ermos-leste" || biome === "planalto" ? 0x9a8060
        : biome === "costa-cinzas" ? 0x71818b
        : biome === "terras-crepusculo" ? 0x81728f
        : biome === "charco" ? 0x526f5d
        : biome === "floresta" ? 0x667d62
        : biome === "catedral" ? 0x74798a
        : biome === "cemiterio" ? 0x778681
        : 0x7b7866;
      const scale = biome === "coroa-boreal" ? 0.6 + rnd() * 0.68 : biome === "ermos-leste" ? 0.5 + rnd() * 0.54 : 0.92 + rnd() * 1.2;
      list.push({ x, y, rot: rnd() * Math.PI * 2, scale, tint: region });
      chunks.set(key, list);
    }
    const geometry = new THREE.ConeGeometry(0.055, 0.42, 4, 1);
    geometry.translate(0, 0.21, 0);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uValdrisWindTime = { value: 0 };
      this.grassTimeUniform = shader.uniforms.uValdrisWindTime as { value: number };
      shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nuniform float uValdrisWindTime;",
      );
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec3 valdrisWindOrigin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
         #else
           vec3 valdrisWindOrigin = position;
         #endif
         float valdrisWind = sin(valdrisWindOrigin.x * 0.72 + valdrisWindOrigin.z * 0.54 + uValdrisWindTime * 1.65);
         transformed.x += valdrisWind * 0.075 * clamp(position.y * 2.2, 0.0, 1.0);
         transformed.z += cos(valdrisWindOrigin.z * 0.61 - uValdrisWindTime * 1.2) * 0.035 * clamp(position.y * 2.2, 0.0, 1.0);`,
      );
    };
    material.customProgramCacheKey = () => "valdris-grass-wind-v1";
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const bladesPerEntry = this.quality === 0 ? 2 : 3;
    let chunkIndex = 0;
    for (const entries of chunks.values()) {
      if (entries.length === 0) continue;
      if (++chunkIndex % 24 === 0) await this.yieldToBrowser();
      const blades = new THREE.InstancedMesh(geometry, material, entries.length * bladesPerEntry);
      blades.receiveShadow = this.quality > 0;
      blades.castShadow = false;
      let cx = 0, cz = 0;
      entries.forEach((entry, index) => {
        cx += wx(entry.x); cz += wz(entry.y);
        for (let blade = 0; blade < bladesPerEntry; blade++) {
          euler.set(0, entry.rot + blade * (Math.PI * 2 / 3), (rnd() - 0.5) * 0.28);
          quaternion.setFromEuler(euler);
          const scale = entry.scale * (0.78 + rnd() * 0.34);
          matrix.compose(
            new THREE.Vector3(wx(entry.x) + Math.cos(entry.rot + blade * 2.1) * 0.09, gy(entry.x, entry.y) - 0.02, wz(entry.y) + Math.sin(entry.rot + blade * 2.1) * 0.09),
            quaternion,
            new THREE.Vector3(scale, scale, scale),
          );
          blades.setMatrixAt(index * bladesPerEntry + blade, matrix);
          blades.setColorAt(index * bladesPerEntry + blade, new THREE.Color(entry.tint).offsetHSL((rnd() - 0.5) * 0.035, 0, (rnd() - 0.5) * 0.08));
        }
      });
      blades.instanceMatrix.needsUpdate = true;
      if (blades.instanceColor) blades.instanceColor.needsUpdate = true;
      blades.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx / entries.length, 0.4, cz / entries.length), 22);
      this.scene.add(blades);
      this.chunkCulling.push({ objects: [blades], cx: cx / entries.length, cz: cz / entries.length, radius: 22 });
    }
  }

  /** Separa os triângulos de uma malha que casam com o predicado numa malha nova. */
  private splitMesh(mesh: THREE.Mesh, keep: (cx: number, cy: number, cz: number) => boolean): THREE.Mesh | null {
    const geo = mesh.geometry;
    const pos = geo.getAttribute("position");
    const index = geo.getIndex();
    if (!pos || !index) return null;
    const kept: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      (keep(cx, cy, cz) ? kept : rest).push(a, b, c);
    }
    if (kept.length === 0) return null;
    const barsGeo = geo.clone();
    barsGeo.setIndex(kept);
    const restGeo = geo.clone();
    restGeo.setIndex(rest);
    mesh.geometry = restGeo;
    const bars = new THREE.Mesh(barsGeo, mesh.material);
    bars.castShadow = true;
    bars.name = "grades-do-portao";
    return bars;
  }

  // ---- atores: bonecos angulares procedurais (characters.ts) --------------
  private makeRig(kind: CharacterKind): Rig {
    const rig = buildCharacter(kind) as Rig;
    this.scene.add(rig.root);
    return rig;
  }

  private async buildActors() {
    this.kael = this.makeRig("kael");
    this.kael.root.scale.setScalar(1.24);
    // Sombra de contato própria: no perfil leve (celular) não há sombra do
    // sol, e sem ela o Kael flutua sobre o chão e some no fundo.
    this.kaelShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.2),
      new THREE.MeshBasicMaterial({
        map: this.glowTexture("rgba(2,3,7,0.8)", "rgba(2,3,7,0)"),
        transparent: true, depthWrite: false,
      }),
    );
    this.kaelShadow.rotation.x = -Math.PI / 2;
    this.kaelShadow.position.y = 0.03;
    this.kaelShadow.renderOrder = 1;
    this.scene.add(this.kaelShadow);
    await this.yieldToBrowser();
    this.marta = this.makeRig("marta");
    this.marta.root.scale.setScalar(1.16);
    this.marta.root.position.set(wx(NPCS.marta.x), gy(NPCS.marta.x, NPCS.marta.y), wz(NPCS.marta.y));
    this.marta.root.rotation.y = Math.PI * 0.85;
    // Lampião da Marta aceso.
    const lanternGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTexture("rgba(255,190,100,0.9)", "rgba(255,140,50,0)"),
        transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    lanternGlow.position.set(wx(NPCS.marta.x) - 0.5, gy(NPCS.marta.x, NPCS.marta.y) + 1.05, wz(NPCS.marta.y) + 0.35);
    lanternGlow.scale.setScalar(1.7);
    this.scene.add(lanternGlow);
    this.glowSprites.push({ sprite: lanternGlow, phase: 1.3, base: 1.7 });

    this.trader = this.makeRig("ivar");
    this.trader.root.scale.setScalar(1.16);
    this.trader.root.position.set(wx(NPCS.mercador.x), gy(NPCS.mercador.x, NPCS.mercador.y), wz(NPCS.mercador.y));
    this.trader.root.rotation.y = -Math.PI * 0.35;
    const traderGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTexture("rgba(255,185,105,0.8)", "rgba(255,125,50,0)"),
      transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    traderGlow.position.set(wx(NPCS.mercador.x), gy(NPCS.mercador.x, NPCS.mercador.y) + 1.1, wz(NPCS.mercador.y));
    traderGlow.scale.set(2.4, 2.4, 1);
    this.scene.add(traderGlow);
    this.glowSprites.push({ sprite: traderGlow, phase: 2.1, base: 2.4 });

    this.prisioneiro = this.makeRig("prisioneiro");
    this.prisioneiro.root.scale.setScalar(1.14);
    this.prisioneiro.root.position.set(wx(NPCS.prisioneiro.x), gy(NPCS.prisioneiro.x, NPCS.prisioneiro.y), wz(NPCS.prisioneiro.y));
    this.prisioneiro.root.rotation.y = Math.PI;
    // Jaula de ferro angular ao redor do prisioneiro.
    const cage = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.45, metalness: 0.85, flatShading: true });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.3, 0.09), iron);
      bar.position.set(Math.cos(a) * 1.4, 1.65, Math.sin(a) * 1.4);
      bar.rotation.y = -a;
      bar.castShadow = true;
      cage.add(bar);
    }
    for (const y of [0.3, 1.8, 3.25]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 0.1), iron);
        seg.position.set(Math.cos(a) * 1.3, y, Math.sin(a) * 1.3);
        seg.rotation.y = -a + Math.PI / 2;
        cage.add(seg);
      }
    }
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 1.75, 0.95, 8), iron);
    roof.position.y = 3.8;
    roof.rotation.y = Math.PI / 8;
    cage.add(roof);
    cage.position.set(wx(NPCS.prisioneiro.x), gy(NPCS.prisioneiro.x, NPCS.prisioneiro.y), wz(NPCS.prisioneiro.y));
    this.registerObjectFade(cage, NPCS.prisioneiro.x, NPCS.prisioneiro.y, 70, 0.75);
    this.cage = cage;
    this.scene.add(cage);

    // Baús de loot.
    const glowTex = this.glowTexture("rgba(255,215,120,0.9)", "rgba(255,180,60,0)");
    for (const chest of CHESTS) {
      const group = this.cloneAt("bau", chest.x, chest.y, (chest.x % 7) * 0.4, 1.45);
      this.registerObjectFade(group, chest.x, chest.y, 58, 0.7);
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      glow.position.set(wx(chest.x), gy(chest.x, chest.y) + 1.25, wz(chest.y));
      glow.scale.setScalar(3.0);
      this.scene.add(glow);
      this.chests.set(chest.id, { group, glow, openT: 0 });
    }

    // Chave de Osso flutuante no mausoléu.
    const key = new THREE.Group();
    const bone = new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.55, emissive: 0x554a2a, emissiveIntensity: 0.5 });
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 20), bone);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.85, 8), bone);
    shaft.position.y = -0.55;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.08), bone);
    tooth.position.set(0.13, -0.85, 0);
    key.add(bow, shaft, tooth);
    const keyGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    keyGlow.scale.setScalar(2.4);
    key.add(keyGlow);
    key.scale.setScalar(1.45);
    key.position.set(wx(KEY_POS.x), gy(KEY_POS.x, KEY_POS.y) + 1.7, wz(KEY_POS.y));
    this.keyGroup = key;
    this.scene.add(key);

    // Marcador do objetivo: facho dourado + losango girando.
    const beacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.9, 16, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf3d97b, transparent: true, opacity: 0.16, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      }),
    );
    beam.position.y = 8;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42),
      new THREE.MeshStandardMaterial({ color: 0xf3d97b, emissive: 0xc9a227, emissiveIntensity: 1.6, roughness: 0.3 }),
    );
    diamond.position.y = 3.1;
    diamond.name = "losango";
    this.beaconDiamond = diamond;
    beacon.add(beam, diamond);
    this.beacon = beacon;
    this.scene.add(beacon);
    this.buildCityFigures();
  }


  /** Moradores/guardas: bonecos angulares completos em pool perto da câmera. */
  private buildCityFigures() {
    const shadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.glowTexture("rgba(2,3,7,0.78)", "rgba(2,3,7,0)"),
      transparent: true, depthWrite: false,
    });
    for (let i = 0; i < 12; i++) {
      const rig = this.makeRig("resident");
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.035;
      shadow.renderOrder = 1;
      rig.root.add(shadow);
      rig.root.visible = false;
      this.cityFigures.push(rig);
    }
  }

  private async buildEffects() {
    // Cinzas caindo ao redor da câmera (dispersão de luz na névoa).
    await this.yieldToBrowser();
    const N = this.quality === 2 ? 220 : this.quality === 1 ? 150 : 80;
    const pos = new Float32Array(N * 3);
    this.ashVel = new Float32Array(N * 3);
    const rnd = mulberry32(99);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 70;
      pos[i * 3 + 1] = rnd() * 22;
      pos[i * 3 + 2] = (rnd() - 0.5) * 70;
      this.ashVel[i * 3] = 0.4 + rnd() * 0.8;
      this.ashVel[i * 3 + 1] = -(0.35 + rnd() * 0.7);
      this.ashVel[i * 3 + 2] = (rnd() - 0.5) * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.ash = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xd8c9ae, size: 0.11, map: softDot(), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.ash.frustumCulled = false;
    this.scene.add(this.ash);

    // Névoa baixa (dispersão, técnica 8): bancos de bruma rente ao chão
    // reciclando ao redor do jogador; perto de tocha acendem âmbar, longe
    // ficam violeta do eclipse — a luz "entra" na névoa.
    const mistTex = this.glowTexture("rgba(255,255,255,0.5)", "rgba(255,255,255,0)");
    const mistCount = this.quality === 2 ? 18 : this.quality === 1 ? 13 : 8;
    for (let i = 0; i < mistCount; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: mistTex, transparent: true, opacity: 0.1, depthWrite: false,
        blending: THREE.AdditiveBlending, color: 0x8b7bb8,
      }));
      sprite.scale.set(9 + rnd() * 9, 2.2 + rnd() * 1.8, 1);
      sprite.position.set((rnd() - 0.5) * 80, 0.7 + rnd() * 1.1, (rnd() - 0.5) * 80);
      this.scene.add(sprite);
      this.mistSprites.push({ sprite, phase: rnd() * 20, speed: 0.25 + rnd() * 0.5 });
    }

    // Pool de poeira/brasas/faíscas (técnica 9).
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(this.dustPos, 3));
    dustGeo.setAttribute("color", new THREE.BufferAttribute(this.dustCol, 3));
    this.dustPoints = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      size: 0.16, map: softDot(), vertexColors: true, transparent: true,
      opacity: 0.85, depthWrite: false,
    }));
    this.dustPoints.frustumCulled = false;
    this.scene.add(this.dustPoints);

    // Pool de projéteis (orbes do eclipse / virotes).
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0x2a1650, emissive: 0x8b5cf6, emissiveIntensity: 2.6, roughness: 0.3 }),
      );
      m.visible = false;
      this.scene.add(m);
      this.projPool.push(m);
    }
    // Pool de drops (moedas, poções e equipamento com cor da raridade).
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xf3d97b, emissive: 0x8a6a10, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.9 });
    const potionMat = new THREE.MeshStandardMaterial({ color: 0x14532d, emissive: 0x22c55e, emissiveIntensity: 0.9, roughness: 0.3 });
    for (let i = 0; i < 44; i++) {
      const grp = new THREE.Group();
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 14), goldMat);
      coin.rotation.x = Math.PI / 2;
      coin.name = "moeda";
      const flask = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), potionMat);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.22, 8), potionMat);
      neck.position.y = 0.24;
      flask.add(body, neck);
      flask.name = "pocao";
      // Equipamento: espada / capacete / armadura simplificados, tingidos
      // pela raridade no render.
      const item = new THREE.Group();
      const itemMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, emissive: 0x334155, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.65 });
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.85, 0.03), itemMat);
      blade.position.y = 0.28;
      blade.name = "item-weapon";
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.07), itemMat);
      guard.position.y = -0.16;
      guard.name = "item-weapon";
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), itemMat);
      helm.name = "item-helmet";
      const cuirass = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.66, 0.3), itemMat);
      cuirass.name = "item-armor";
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTexture("rgba(255,255,255,0.85)", "rgba(255,255,255,0)"),
        transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      glow.scale.setScalar(1.9);
      glow.name = "item-glow";
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.3, 4.6, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      beam.position.y = 2.1;
      beam.name = "item-beam";
      item.add(blade, guard, helm, cuirass, glow, beam);
      item.name = "item";
      grp.add(coin, flask, item);
      grp.visible = false;
      this.scene.add(grp);
      this.dropPool.push({ grp, coin, flask, item, itemMats: [itemMat] });
    }
    // Partículas do motor como pontos coloridos.
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(900 * 3), 3));
    pgeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(900 * 3), 3));
    this.particlePoints = new THREE.Points(
      pgeo,
      new THREE.PointsMaterial({ size: 0.2, map: softDot(), vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    // Rastro da lâmina: fita crescente com gradiente + eco atrasado, varrendo
    // o arco do golpe (sentido alterna por estágio do combo). 2 draw calls.
    const arcGeo = new THREE.RingGeometry(0.95, 2.05, 48, 1, 0, Math.PI * 1.15);
    arcGeo.rotateZ(-Math.PI * 0.575); // arco centrado no +X local
    this.slashArc = new THREE.Mesh(arcGeo, slashRibbonMaterial(0xffffff, 0xf3d97b));
    this.slashArc.rotation.order = "YXZ";
    this.slashArc.visible = false;
    this.slashArc.renderOrder = 6;
    this.slashEcho = new THREE.Mesh(arcGeo, slashRibbonMaterial(0xffe9a8, 0x8b5cf6));
    this.slashEcho.rotation.order = "YXZ";
    this.slashEcho.visible = false;
    this.slashEcho.renderOrder = 5;
    this.scene.add(this.slashArc, this.slashEcho);

    // Ondas de impacto no chão (pool): anel que expande e some no acerto,
    // crítico e morte; uma luz pontual reaproveitada pisca no impacto.
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xf3d97b, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      mesh.visible = false;
      mesh.renderOrder = 4;
      mesh.position.y = 0.06;
      this.scene.add(mesh);
      this.impactRings.push({ mesh, life: 0, max: 0.35, crit: false });
    }
    this.impactLight = new THREE.PointLight(0xffe9a8, 0, 9, 1.9);
    this.scene.add(this.impactLight);

    // Halo de energia rente ao chão: acompanha dash e ataque especial, sem cobrir o personagem.
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1.12, 48),
      new THREE.MeshBasicMaterial({
        color: 0x9b83ef, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.075;
    aura.visible = false;
    aura.renderOrder = 2;
    this.dashAura = aura;
    this.scene.add(aura);

    // Fantasmas do dash: silhuetas translúcidas nos pontos do rastro.
    const ghostGeo = new THREE.CylinderGeometry(0.24, 0.46, 1.78, 4);
    ghostGeo.rotateY(Math.PI / 4);
    for (let i = 0; i < 10; i++) {
      const ghost = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({
        color: 0x8b5cf6, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending,
      }));
      ghost.visible = false;
      ghost.renderOrder = 3;
      this.scene.add(ghost);
      this.dashGhosts.push(ghost);
    }
    // Telegraphs de ataque (game design): área vermelha/violeta no chão que
    // enche durante o windup. Pool fixo de 12 — zero alocação por golpe e
    // custo igual no celular. Setor para melee/ranged/carga, círculo p/ slam.
    const sectorGeo = new THREE.CircleGeometry(1, 28, -0.62, 1.24);
    sectorGeo.rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(1, 36);
    discGeo.rotateX(-Math.PI / 2);
    const edgeGeo = new THREE.RingGeometry(0.94, 1, 36);
    edgeGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const group = new THREE.Group();
      const fill = new THREE.Mesh(sectorGeo, new THREE.MeshBasicMaterial({
        color: 0xdc2626, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
      }));
      const edge = new THREE.Mesh(edgeGeo, new THREE.MeshBasicMaterial({
        color: 0xff6b5e, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide,
      }));
      fill.renderOrder = 3; edge.renderOrder = 4;
      fill.userData.sectorGeo = sectorGeo; fill.userData.discGeo = discGeo;
      group.add(fill, edge);
      group.visible = false;
      this.scene.add(group);
      this.telegraphs.push({ group, fill, edge });
    }
    // Textos flutuantes (dano, ouro) como sprites.
    for (let i = 0; i < 24; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      sprite.visible = false;
      this.scene.add(sprite);
      this.floaters.push({ sprite, text: "" });
    }
  }

  // ---- pose procedural ------------------------------------------------------
  private setFlash(rig: Rig, amt: number, color: number) {
    for (const m of rig.mats) {
      if (m.userData.baseEmissive === undefined) {
        m.userData.baseEmissive = m.emissive.getHex();
        m.userData.baseEmissiveI = m.emissiveIntensity;
      }
      if (amt > 0.01) {
        m.emissive.setHex(color);
        m.emissiveIntensity = amt * 0.85;
      } else {
        m.emissive.setHex(m.userData.baseEmissive as number);
        m.emissiveIntensity = m.userData.baseEmissiveI as number;
      }
    }
  }

  private pose(
    rig: Rig,
    o: {
      walk: number;
      moveAmt: number;
      attackP: number; // -1 = sem ataque
      attackStep: number;
      windup: number; // 0..1 preparando golpe
      hurt: number; // 0..1
      capeFlare: number;
      lean: number;
      phase: number;
      style?: WeaponKind | "mob" | "guard";
      special?: boolean;
    },
  ) {
    for (const [node, rot] of rig.base) node.rotation.copy(rot);
    const t = this.clock;
    const sw = Math.sin(o.walk);
    const cw = Math.cos(o.walk);
    const p = o.attackP >= 0 ? clamp(o.attackP, 0, 1) : -1;
    // Fases do golpe: antecipação (recua e agacha), golpe rápido que cruza
    // o alvo perto do impacto do motor (~42%) e follow-through com retorno.
    const anticipation = p < 0 ? 0 : p < 0.26 ? easeOut(p / 0.26) : 1 - easeOut(clamp((p - 0.26) / 0.26, 0, 1));
    const strike = p < 0 ? 0 : p < 0.26 ? 0 : easeOut(clamp((p - 0.26) / 0.26, 0, 1));
    const follow = p < 0 ? 0 : Math.sin(clamp((p - 0.52) / 0.48, 0, 1) * Math.PI) * (p > 0.52 ? 1 : 0);

    // Pernas: frente = +Z, então balanço para a frente é rotation.x negativo;
    // o joelho dobra para trás (positivo) quando a perna recolhe.
    const brace = p >= 0 ? Math.sin(p * Math.PI) : 0;
    rig.legR.rotation.x += -sw * 0.78 * o.moveAmt - brace * 0.34;
    rig.legL.rotation.x += sw * 0.78 * o.moveAmt + brace * 0.3;
    rig.shinR.rotation.x += Math.max(0, cw) * 0.95 * o.moveAmt + brace * 0.42;
    rig.shinL.rotation.x += Math.max(0, -cw) * 0.95 * o.moveAmt + brace * 0.16;
    if (o.windup > 0) {
      rig.legR.rotation.x -= o.windup * 0.3;
      rig.legL.rotation.x += o.windup * 0.26;
      rig.shinR.rotation.x += o.windup * 0.4;
    }

    const baseY = (rig.hips.userData.baseY as number | undefined) ?? rig.hips.position.y;
    rig.hips.userData.baseY = baseY;
    let crouch = anticipation * 0.085 - strike * 0.03 + o.windup * 0.075 + o.hurt * 0.05;
    let squash = 1 - anticipation * 0.09 + strike * 0.05 - o.hurt * 0.13 - o.windup * 0.07;
    rig.hips.position.y = baseY
      + Math.abs(cw) * 0.055 * o.moveAmt
      + Math.sin(t * 1.9 + o.phase) * 0.01 * (1 - o.moveAmt)
      - crouch;
    rig.hips.rotation.y += sw * 0.1 * o.moveAmt + anticipation * 0.22 - strike * 0.3 + o.hurt * 0.18;
    rig.hips.rotation.z += cw * 0.05 * o.moveAmt + follow * 0.06;
    const baseScaleY = (rig.hips.userData.baseScaleY as number | undefined) ?? rig.hips.scale.y;
    rig.hips.userData.baseScaleY = baseScaleY;
    rig.hips.scale.y = baseScaleY * squash;
    rig.hips.scale.x = rig.hips.scale.z = 1 + (1 - squash) * 0.5;

    // Torso e cabeça: contra-rotação ao andar, torção no golpe, recuo ao apanhar.
    rig.torso.rotation.x += 0.1 * o.moveAmt + o.lean
      + Math.sin(t * 1.9 + o.phase) * 0.018
      - anticipation * 0.16 + strike * 0.3 + follow * 0.1
      + o.windup * -0.18 - o.hurt * 0.38;
    rig.torso.rotation.y += -sw * 0.11 * o.moveAmt
      + anticipation * 0.5 - strike * 0.85
      + o.windup * 0.42 - o.hurt * 0.25;
    rig.torso.rotation.z += anticipation * 0.1 - strike * 0.14 + o.hurt * 0.16;
    rig.head.rotation.x += -o.lean * 0.55 - strike * 0.12 + anticipation * 0.1 - o.hurt * 0.34
      + Math.sin(t * 0.7 + o.phase) * 0.04 * (1 - o.moveAmt);
    rig.head.rotation.y += sw * 0.05 * o.moveAmt - anticipation * 0.2 + strike * 0.3;

    // Capa em segmentos com mola e atraso crescente: follow-through de verdade.
    if (rig.cape) {
      const target = 0.14 + o.capeFlare + o.moveAmt * 0.5
        + anticipation * 0.25 + strike * 0.55 + follow * 0.3 + o.windup * 0.2;
      rig.capeSegments.forEach((seg, i) => {
        const segTarget = target * (0.55 + i * 0.3);
        const cur = (seg.userData.flare as number | undefined) ?? segTarget;
        const vel = (seg.userData.flareVel as number | undefined) ?? 0;
        const nextVel = vel + ((segTarget - cur) * (0.34 - i * 0.06) - vel * 0.24);
        const next = cur + nextVel;
        seg.userData.flare = next;
        seg.userData.flareVel = nextVel;
        seg.rotation.x += next * 0.62 + Math.sin(t * 3.2 + o.phase + i * 0.9) * 0.055;
        seg.rotation.z += Math.sin(t * 2.2 + o.phase + i) * 0.05 + sw * 0.035 * o.moveAmt;
      });
    }
    rig.wings.forEach((wing, i) => {
      const side = i === 0 ? -1 : 1;
      wing.rotation.z += side * (Math.sin(t * 1.7 + o.phase) * 0.09 + strike * 0.3 + o.capeFlare * 0.2);
      wing.rotation.x += anticipation * 0.2 - strike * 0.25;
    });

    // Braços ao andar/parado; cotovelo sempre um pouco dobrado para a frente.
    rig.armR.rotation.x += sw * 0.62 * o.moveAmt + Math.sin(t * 1.9 + o.phase) * 0.035 * (1 - o.moveAmt);
    rig.armL.rotation.x += -sw * 0.62 * o.moveAmt - Math.sin(t * 1.9 + o.phase) * 0.035 * (1 - o.moveAmt);
    rig.foreR.rotation.x += -0.38 - Math.max(0, -sw) * 0.34 * o.moveAmt;
    rig.foreL.rotation.x += -0.38 - Math.max(0, sw) * 0.34 * o.moveAmt;
    if (o.hurt > 0) {
      rig.armR.rotation.x += o.hurt * 0.9;
      rig.armL.rotation.x += o.hurt * 0.7;
      rig.armR.rotation.z += o.hurt * 0.5;
      rig.armL.rotation.z -= o.hurt * 0.5;
    }

    // Preparo do mob: arma erguida atrás da cabeça, corpo enrolado.
    if (o.windup > 0) {
      const w = easeOut(clamp(o.windup, 0, 1));
      rig.armR.rotation.x = lerp(rig.armR.rotation.x, 2.45, w);
      rig.armR.rotation.z = lerp(rig.armR.rotation.z, 0.35, w);
      rig.foreR.rotation.x = lerp(rig.foreR.rotation.x, -0.85, w);
      rig.armL.rotation.x = lerp(rig.armL.rotation.x, -0.7, w);
      rig.weapon.rotation.x = lerp(rig.weapon.rotation.x, 0.25, w);
    }

    if (p >= 0) {
      const style = o.style ?? "espada";
      const heavy = style === "machado" || style === "martelo" || style === "maca";
      const thrust = style === "lanca";
      const sweep = style === "foice" || o.attackStep === 1 || o.special;
      if (thrust) {
        // Estocada: recua o braço junto ao corpo e fura para a frente.
        rig.armR.rotation.x = lerp(0.75, -1.5, strike) + anticipation * 0.2;
        rig.armR.rotation.z = 0.12;
        rig.foreR.rotation.x = lerp(-1.5, -0.05, strike);
        rig.armL.rotation.x = lerp(-1.1, 0.55, strike);
        rig.torso.rotation.y += anticipation * 0.25 - strike * 0.35;
        rig.weapon.rotation.x = lerp(0.5, -0.08, strike);
      } else if (sweep && !heavy) {
        // Corte horizontal amplo (reverso no 2º golpe, foice e especial).
        const dir = o.attackStep === 1 && !o.special ? -1 : 1;
        rig.armR.rotation.x = -1.32 + anticipation * 0.25;
        rig.armR.rotation.z = dir * lerp(1.35, -1.45, strike);
        rig.foreR.rotation.x = lerp(-0.7, -0.12, strike);
        rig.armL.rotation.x = lerp(0.6, -0.9, strike);
        rig.armL.rotation.z = dir * lerp(-0.8, 0.7, strike);
        rig.torso.rotation.y += dir * (anticipation * 0.45 - strike * 0.9);
        rig.weapon.rotation.z = dir * (anticipation * 0.5 - strike * 0.35 + follow * 0.3);
      } else if (style === "cajado") {
        // Cajado: ergue, aponta e o braço livre conjura.
        rig.armR.rotation.x = lerp(2.2, -1.35, strike);
        rig.foreR.rotation.x = lerp(-0.5, -0.1, strike);
        rig.armL.rotation.x = lerp(0.4, -1.7, strike);
        rig.armL.rotation.z = lerp(-0.2, -0.75, strike);
        rig.foreL.rotation.x = lerp(-0.4, -0.9, strike);
        rig.weapon.rotation.x = lerp(0.3, -0.2, strike);
      } else {
        // Corte diagonal / pancada por cima (espada, adaga, pesadas e mobs).
        const raise = heavy ? 2.75 : 2.45;
        const land = heavy ? -0.55 : -0.95;
        rig.armR.rotation.x = p < 0.26
          ? lerp(-0.45, raise, anticipation)
          : lerp(raise, land, strike) + follow * 0.35;
        rig.armR.rotation.z = lerp(0.55, heavy ? 0.05 : -0.5, strike) + anticipation * 0.3;
        rig.foreR.rotation.x = lerp(-1.05, -0.1, strike);
        rig.armL.rotation.x = lerp(-0.85, 0.65, strike);
        rig.armL.rotation.z = lerp(-0.35, -0.85, strike);
        rig.foreL.rotation.x = lerp(-0.25, -0.75, strike);
        if (heavy) {
          rig.torso.rotation.x += strike * 0.34 + follow * 0.12;
          rig.hips.position.y -= strike * 0.05;
        }
        // A arma atrasa em relação à mão e depois chicoteia (lag + snap).
        rig.weapon.rotation.x += anticipation * 0.55 - strike * 0.7 + follow * 0.45;
        rig.weapon.rotation.z += anticipation * 0.3 - strike * 0.4;
      }
      if (o.special && style !== "cajado" && style !== "lanca") {
        rig.armL.rotation.x = -1.25;
        rig.armL.rotation.z = -1.15;
      }
    } else {
      // Arma balança com atraso ao andar.
      rig.weapon.rotation.x += Math.sin(o.walk - 0.7) * 0.09 * o.moveAmt;
      rig.weapon.rotation.z += Math.cos(o.walk - 0.7) * 0.05 * o.moveAmt;
    }
  }

  private faceAngle(rig: Rig, target: number, dt: number, speed = 14): number {
    const cur = (rig.root.userData.angle as number | undefined) ?? target;
    let d = target - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const next = cur + d * Math.min(1, dt * speed);
    rig.root.userData.angle = next;
    return next;
  }

  private textTexture(text: string, color: string): THREE.CanvasTexture {
    const key = text + color;
    let tex = this.floaterTexCache.get(key);
    if (tex) return tex;
    const c = document.createElement("canvas");
    c.width = 192; c.height = 64;
    const g = c.getContext("2d") as CanvasRenderingContext2D;
    g.font = "700 34px Spectral, Georgia, serif";
    g.textAlign = "center";
    g.shadowColor = "rgba(0,0,0,0.92)";
    g.shadowBlur = 6;
    g.fillStyle = color;
    g.fillText(text, 96, 42);
    tex = new THREE.CanvasTexture(c);
    if (this.floaterTexCache.size >= 128) {
      const oldest = this.floaterTexCache.keys().next().value as string;
      this.floaterTexCache.get(oldest)?.dispose();
      this.floaterTexCache.delete(oldest);
    }
    this.floaterTexCache.set(key, tex);
    return tex;
  }

  // ---- renderização de um quadro -------------------------------------------
  render(game: Game, dt: number) {
    if (this.disposed || !this.kael) return;
    const renderStarted = performance.now();
    // Agrega as chamadas de todos os passes do composer para diagnóstico real.
    this.renderer.info.reset();
    const rawDt = dt;
    dt = Math.min(dt, 0.05);
    this.clock += dt;
    const t = this.clock;
    if (this.grassTimeUniform) this.grassTimeUniform.value = t;
    const view = game.viewState();
    const px = wx(game.px);
    const pz = wz(game.py);
    const playerGround = gy(game.px, game.py);
    // Casas entráveis: fade do teto/parede da frente só perto do jogador,
    // luz quente do interior e fator de câmera de interior (suave).
    {
      const inside = enterableHouseAt(game.px, game.py, 6);
      this.camInterior = lerp(this.camInterior, inside ? 1 : 0, Math.min(1, dt * 3.2));
      let lightHouse: EnterableHouse | null = null;
      for (const entry of this.enterable) {
        const house = entry.house;
        const distM = Math.hypot(house.x - game.px, house.y - game.py) * S;
        entry.group.visible = distM < 74;
        if (!entry.group.visible) continue;
        const isInside = inside?.id === house.id;
        const near = Math.abs(game.px - house.x) < house.w / 2 + 58
          && Math.abs(game.py - house.y) < house.h / 2 + 58;
        const camWorldX = this.camera.position.x / S + WORLD_W / 2;
        const camWorldY = this.camera.position.z / S + WORLD_H / 2;
        const occluding = treeOcclusionFade(
          camWorldX, camWorldY, game.px, game.py, house.x, house.y,
          Math.max(house.w, house.h) * 0.62,
        );
        const target = isInside ? 0.13 : near ? Math.min(0.42, occluding) : occluding;
        entry.opacity = lerp(entry.opacity, target, Math.min(1, dt * 5.5));
        if (Math.abs(entry.opacity - target) < 0.004) entry.opacity = target;
        for (const fade of entry.fadeMats) {
          fade.mat.opacity = fade.base * entry.opacity;
          fade.mat.depthWrite = entry.opacity > 0.85;
        }
        entry.fireMat.emissiveIntensity = 2.5 + Math.sin(t * 11 + house.seed) * 0.55;
        entry.lanternMat.emissiveIntensity = 2.1 + Math.sin(t * 7 + house.seed) * 0.3;
        if (isInside || near) lightHouse = house;
      }
      if (this.interiorLight) {
        if (lightHouse) {
          this.interiorLight.position.set(wx(lightHouse.x), gy(lightHouse.x, lightHouse.y) + 2.1, wz(lightHouse.y));
          this.interiorLight.intensity = lerp(this.interiorLight.intensity, inside ? 15 : 8, Math.min(1, dt * 5));
        } else {
          this.interiorLight.intensity = lerp(this.interiorLight.intensity, 0, Math.min(1, dt * 5));
        }
      }
    }

    // Qualidade adaptativa agressiva: janela curta, queda dupla se o FPS
    // desabar, e subida só com duas janelas boas seguidas (sem oscilar).
    // Tempo real (sem o teto de 50 ms): aparelho fraco derruba a qualidade
    // em poucos quadros, em vez de travar minutos no perfil alto.
    this.fpsAcc += rawDt;
    this.fpsN += 1;
    if (this.fpsAcc >= 1.4) {
      const fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
      const applyQuality = () => {
        this.qualityChanges += 1;
        if (this.bloom) this.bloom.strength = this.quality === 2 ? 0.2 : 0.13;
        this.sunShadowQuality();
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
        this.resize(this.width, this.height);
      };
      if (fps < 42 && this.quality > 0) {
        this.quality = Math.max(0, this.quality - (fps < 24 ? 2 : 1));
        this.goodWindows = 0;
        applyQuality();
      } else if (fps > 57 && this.quality < this.qualityCap) {
        this.goodWindows += 1;
        if (this.goodWindows >= 2) {
          this.goodWindows = 0;
          this.quality += 1;
          applyQuality();
        }
      } else {
        this.goodWindows = 0;
      }
    }

    const cullRadius = this.quality === 2 ? 68 : this.quality === 1 ? 54 : 42;
    this.cullTimer -= dt;
    if (this.cullTimer <= 0) {
      this.cullTimer = 0.25;
      for (const chunk of this.chunkCulling) {
        const dx = chunk.cx - px;
        const dz = chunk.cz - pz;
        const visibilityRadius = cullRadius + chunk.radius;
        const visible = dx * dx + dz * dz < visibilityRadius * visibilityRadius;
        for (const o of chunk.objects) o.visible = visible;
      }
      // Brilhos distantes não desenham (eram dezenas de sprites aditivos
      // sempre ligados, mesmo do outro lado do mapa).
      for (const glow of this.glowSprites) {
        const dx = glow.sprite.position.x - px;
        const dz = glow.sprite.position.z - pz;
        glow.sprite.visible = dx * dx + dz * dz < 58 * 58;
      }
      for (const sprite of this.cullSprites) {
        const dx = sprite.position.x - px;
        const dz = sprite.position.z - pz;
        sprite.visible = dx * dx + dz * dz < 58 * 58;
      }
      for (const beam of this.torchBeams) {
        const dx = beam.position.x - px;
        const dz = beam.position.z - pz;
        beam.visible = dx * dx + dz * dz < 42 * 42;
      }
    }
    const actorRadius = this.quality === 0 ? 48 : 62;
    if (this.marta) this.marta.root.visible = Math.hypot(wx(NPCS.marta.x) - px, wz(NPCS.marta.y) - pz) < actorRadius;
    if (this.trader) this.trader.root.visible = Math.hypot(wx(NPCS.mercador.x) - px, wz(NPCS.mercador.y) - pz) < actorRadius;
    if (this.cage) this.cage.visible = Math.hypot(wx(NPCS.prisioneiro.x) - px, wz(NPCS.prisioneiro.y) - pz) < actorRadius;

    // --- Kael
    const kael = this.kael;
    const moveAmtRaw = clamp(Math.hypot(game.moveX, game.moveY), 0, 1);
    const moveAmt = lerp((kael.root.userData.moveAmt as number | undefined) ?? 0, game.dead ? 0 : moveAmtRaw, Math.min(1, dt * 10));
    kael.root.userData.moveAmt = moveAmt;
    const facing = Math.atan2(Math.cos(game.angle), Math.sin(game.angle));
    let spin = 0;
    if (view.specialTimer > 0) spin = easeOut(1 - view.specialTimer / Math.max(0.1, view.specialDuration)) * Math.PI * (view.weaponKind === "adaga" || view.weaponKind === "cajado" || view.weaponKind === "lanca" ? 0.6 : 4);
    else if (view.swingTimer > 0 && view.swingStep === 2 && view.weaponKind === "espada") spin = easeOut(1 - view.swingTimer / Math.max(0.1, view.swingDuration)) * Math.PI * 2;
    kael.root.rotation.order = "YXZ";
    kael.root.rotation.y = this.faceAngle(kael, facing, dt, 16) + spin;
    if (game.dead) kael.deadT = Math.min(1, kael.deadT + dt * 1.6);
    else kael.deadT = 0;
    kael.root.rotation.x = -easeOut(kael.deadT) * Math.PI * 0.47;
    kael.root.position.set(px, playerGround - Math.max(0, kael.deadT - 0.75) * 0.6, pz);
    if (this.kaelShadow) this.kaelShadow.position.set(px, playerGround + 0.035, pz);
    if (this.playerFill) {
      this.playerFill.position.set(
        px - Math.cos(game.angle) * 1.3 + Math.sin(game.angle) * 0.8,
        playerGround + 1.7,
        pz - Math.sin(game.angle) * 1.3 - Math.cos(game.angle) * 0.8,
      );
      this.playerFill.intensity = game.dead ? 0.3 : 1.7 + (view.specialTimer > 0 ? 1.1 : 0) + (view.hurtFlash > 0 ? 0.7 : 0);
      if (view.hurtFlash > 0) this.playerFill.color.setHex(0xff7777);
      else this.playerFill.color.setHex(view.specialTimer > 0 ? 0xb79aff : 0x9b9fe8);
    }
    if (this.dashAura) {
      const activeAura = view.dashTimer > 0 || view.specialTimer > 0 || view.levelUpTimer > 0;
      this.dashAura.visible = activeAura;
      if (activeAura) {
        const pulse = 1 + Math.sin(t * 24) * 0.08;
        const scale = (view.levelUpTimer > 0 ? 2.8 : view.specialTimer > 0 ? 2.35 : 1.7) * pulse;
        this.dashAura.position.set(px, playerGround + 0.075, pz);
        this.dashAura.scale.setScalar(scale);
        this.dashAura.rotation.z = t * (view.specialTimer > 0 ? 2.2 : 1.35);
        const auraMat = this.dashAura.material as THREE.MeshBasicMaterial;
        auraMat.color.setHex(view.levelUpTimer > 0 ? 0xf3d97b : view.specialTimer > 0 ? 0xb69aff : 0x8b9cff);
        auraMat.opacity = view.levelUpTimer > 0 ? 0.5 : view.specialTimer > 0 ? 0.34 : 0.24;
      }
    }
    kael.root.visible = game.dead || view.iframes <= 0 || Math.floor(t * 16) % 2 === 0;
    for (const [wk, variant] of Object.entries(kael.weaponVariants)) {
      if (variant) variant.visible = wk === view.weaponKind;
    }
    this.pose(kael, {
      walk: view.walkPhase,
      moveAmt,
      attackP: view.swingTimer > 0 ? 1 - view.swingTimer / Math.max(0.1, view.swingDuration) : view.specialTimer > 0 ? 1 - view.specialTimer / Math.max(0.1, view.specialDuration) : -1,
      attackStep: view.specialTimer > 0 ? 1 : view.swingStep,
      windup: 0,
      hurt: clamp(view.hurtFlash / 0.35, 0, 1),
      capeFlare: view.dashTimer > 0 ? 0.95 : view.specialTimer > 0 ? 0.7 : 0,
      lean: view.dashTimer > 0 ? 0.55 : 0,
      phase: 0,
      style: view.weaponKind,
      special: view.specialTimer > 0,
    });
    this.setFlash(kael, clamp(view.hurtFlash / 0.35, 0, 1) * 0.8, 0xb91c1c);

    if (this.slashArc && this.slashEcho) {
      const specialActive = view.specialTimer > 0;
      const attackActive = view.swingTimer > 0;
      const show = specialActive || attackActive;
      this.slashArc.visible = show;
      this.slashEcho.visible = show;
      if (show) {
        const progress = specialActive ? 1 - view.specialTimer / Math.max(0.1, view.specialDuration) : 1 - view.swingTimer / Math.max(0.1, view.swingDuration);
        const dir = view.swingStep === 1 && !specialActive ? -1 : 1;
        const sweep = specialActive ? progress * Math.PI * (view.weaponKind === "adaga" || view.weaponKind === "cajado" || view.weaponKind === "lanca" ? 1.2 : 4) : dir * (progress - 0.5) * (view.weaponKind === "lanca" ? 1.1 : view.weaponKind === "foice" || view.weaponKind === "machado" ? 2.9 : 2.1);
        const size = (specialActive ? 1.9 : view.swingStep === 2 ? 1.5 : 1.12) * clamp(view.weaponReach / 108, 0.72, 1.5);
        const fade = Math.sin(clamp(progress, 0, 1) * Math.PI);
        for (const [mesh, lag, op] of [[this.slashArc, 0, 0.95], [this.slashEcho, 0.42, 0.62]] as const) {
          mesh.position.set(px, playerGround + 1.02, pz);
          mesh.rotation.y = -game.angle - (sweep - dir * lag * (specialActive ? 2.2 : 1));
          mesh.rotation.x = -Math.PI / 2 + 0.22; // leve inclinação, lâmina "corta" o ar
          mesh.scale.setScalar(size * (0.86 + fade * 0.2) * (lag ? 0.92 : 1));
          const mat = mesh.material as THREE.ShaderMaterial;
          (mat.uniforms.uOpacity as { value: number }).value = op * (0.25 + fade * 0.75);
          (mat.uniforms.uEdge as { value: THREE.Color }).value.set(view.weaponColor);
        }
      }
    }

    // Impactos novos do motor -> onda no chão + clarão de luz.
    for (const im of view.impacts) {
      if (this.seenImpacts.has(im)) continue;
      this.seenImpacts.add(im);
      const ring = this.impactRings.find((r) => r.life <= 0) ?? this.impactRings[0];
      if (ring) {
        ring.life = ring.max = im.kill ? 0.5 : 0.34;
        ring.crit = im.crit || im.kill;
        ring.mesh.position.set(wx(im.x), gy(im.x, im.y) + 0.06, wz(im.y));
        (ring.mesh.material as THREE.MeshBasicMaterial).color.setHex(im.kill ? 0xa78bfa : im.crit ? 0xfbbf24 : 0xf3d97b);
        ring.mesh.visible = true;
      }
      if (this.impactLight) {
        this.impactLight.position.set(wx(im.x), gy(im.x, im.y) + 1.3, wz(im.y));
        this.impactLight.color.setHex(im.kill ? 0xa78bfa : 0xffe9a8);
        this.impactLight.intensity = im.kill ? 26 : im.crit ? 18 : 9;
      }
    }
    for (const ring of this.impactRings) {
      if (ring.life <= 0) { ring.mesh.visible = false; continue; }
      ring.life -= dt;
      const p = 1 - clamp(ring.life / ring.max, 0, 1);
      const r = (ring.crit ? 3.1 : 1.9) * easeOut(p) + 0.3;
      ring.mesh.scale.set(r, 1, r);
      (ring.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.75;
    }
    if (this.impactLight) this.impactLight.intensity = Math.max(0, this.impactLight.intensity - dt * 130);

    // Fantasmas do dash a partir do rastro do motor.
    this.dashGhosts.forEach((ghost, i) => {
      const tr = view.trail[i];
      ghost.visible = !!tr;
      if (!tr) return;
      ghost.position.set(wx(tr.x), gy(tr.x, tr.y) + 0.95, wz(tr.y));
      ghost.rotation.y = -tr.angle;
      // Rastro alongado na direção do dash: sensação de velocidade sem
      // borrar a tela (o Luiz rejeitou blur feio — aqui é só o corpo).
      ghost.scale.set(0.85, 1, 2.1);
      (ghost.material as THREE.MeshBasicMaterial).opacity = clamp(tr.life / 0.28, 0, 1) * 0.42;
    });

    // --- NPCs
    if (this.marta) {
      this.pose(this.marta, { walk: 0, moveAmt: 0, attackP: -1, attackStep: 0, windup: 0, hurt: 0, capeFlare: 0, lean: 0.04, phase: 2 });
      this.marta.armR.rotation.x = -0.5 + Math.sin(t * 1.4) * 0.06; // martelo erguido
      this.marta.foreR.rotation.x = -0.7;
      this.marta.armL.rotation.x = -0.35;
    }
    if (this.trader) {
      this.pose(this.trader, { walk: 0, moveAmt: 0, attackP: -1, attackStep: 0, windup: 0, hurt: 0, capeFlare: 0, lean: 0.03, phase: 3.1 });
      this.trader.armR.rotation.x = -0.85 + Math.sin(t * 1.7) * 0.07; // lampião erguido
      this.trader.foreR.rotation.x = -0.25;
    }
    const prisChoice = game.save.choices.prisioneiro;
    if (this.prisioneiro && this.cage) {
      const freed = prisChoice === "libertar";
      this.prisioneiro.root.visible = !freed && Math.hypot(wx(NPCS.prisioneiro.x) - px, wz(NPCS.prisioneiro.y) - pz) < actorRadius;
      this.cage.rotation.z = lerp(this.cage.rotation.z, freed ? 0.55 : 0, Math.min(1, dt * 3));
      this.cage.position.y = lerp(this.cage.position.y, gy(NPCS.prisioneiro.x, NPCS.prisioneiro.y) + (freed ? -0.35 : 0), Math.min(1, dt * 3));
      if (!freed) {
        this.pose(this.prisioneiro, { walk: 0, moveAmt: 0, attackP: -1, attackStep: 0, windup: 0, hurt: 0, capeFlare: 0, lean: prisChoice === "deixar" ? 0.38 : 0.1, phase: 4 });
        if (!prisChoice) {
          // Agarrado às grades, pedindo socorro.
          this.prisioneiro.armR.rotation.x = -1.85 + Math.sin(t * 2.2) * 0.08;
          this.prisioneiro.armL.rotation.x = -1.85 + Math.cos(t * 2.2) * 0.08;
          this.prisioneiro.head.rotation.x = -0.2;
        }
      }
    }

    // --- Cidade viva: moradores andando + guardas (pool perto da câmera)
    {
      type FigureState = { x: number; y: number; angle: number; walkPhase: number; moving: boolean; guard: boolean; alert: boolean; hue: number };
      const states: FigureState[] = [];
      for (const npc of view.ambientNpcs) {
        if (Math.hypot(wx(npc.x) - px, wz(npc.y) - pz) < 52) {
          states.push({ x: npc.x, y: npc.y, angle: npc.angle, walkPhase: npc.walkPhase, moving: npc.moving, guard: false, alert: false, hue: npc.hue });
        }
      }
      for (const guard of view.cityGuards) {
        if (Math.hypot(wx(guard.x) - px, wz(guard.y) - pz) < 58) {
          states.push({
            x: guard.x, y: guard.y, angle: guard.angle, walkPhase: guard.walkPhase,
            moving: guard.moving, guard: true,
            alert: guard.state === "interceptando" || guard.state === "atacando" || guard.state === "socorrendo", hue: 222,
          });
        }
      }
      states.sort((a, b) => Math.hypot(a.x - game.px, a.y - game.py) - Math.hypot(b.x - game.px, b.y - game.py));
      this.cityFigures.forEach((figure, i) => {
        const state = states[i];
        figure.root.visible = !!state;
        if (!state) return;
        figure.root.position.set(wx(state.x), gy(state.x, state.y), wz(state.y));
        figure.root.rotation.y = Math.atan2(Math.cos(state.angle), Math.sin(state.angle));
        for (const gear of figure.guardGear) gear.visible = state.guard;
        for (const gear of figure.residentGear) gear.visible = !state.guard;
        // Tecido medieval gasto, variando por morador; guarda em azul-ardósia.
        const cloth = figure.clothMats[0];
        const cloth2 = figure.clothMats[1];
        if (cloth) cloth.color.setHSL(state.guard ? 0.62 : state.hue / 360, state.guard ? 0.26 : 0.22, state.guard ? 0.2 : 0.17);
        if (cloth2) cloth2.color.setHSL(state.guard ? 0.98 : ((state.hue + 140) % 360) / 360, 0.2, 0.14);
        const alertP = state.alert ? (t * 1.15 + i * 0.37) % 1 : -1;
        this.pose(figure, {
          walk: state.walkPhase,
          moveAmt: state.moving ? 1 : 0,
          attackP: alertP,
          attackStep: 0,
          windup: 0,
          hurt: 0,
          capeFlare: state.moving ? 0.12 : 0,
          lean: state.moving ? 0.05 : 0,
          phase: i * 1.7,
          style: "guard",
        });
        figure.root.scale.setScalar(state.guard ? 1.26 : 1.14 + (i % 3) * 0.035);
      });
    }

    // Identidade visual por bioma: névoa/luz deslizam para a paleta da
    // região (transição suave, imagem limpa, sem granulado nem véu).
    {
      const regionId = regionAt(game.px, game.py).id;
      const target = BIOME_AMBIENCE[regionId] ?? BIOME_AMBIENCE.vila!;
      const k = Math.min(1, dt * 1.6);
      this.ambienceColor.setHex(target.fog);
      if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.color.lerp(this.ambienceColor, k);
      if (this.scene.background instanceof THREE.Color) this.scene.background.lerp(this.ambienceColor, k);
      if (this.hemiLight) {
        this.hemiLight.color.lerp(this.ambienceColor.setHex(target.hemi), k);
        this.hemiLight.groundColor.lerp(this.ambienceColor.setHex(target.ground), k);
      }
      this.sun.color.lerp(this.ambienceColor.setHex(target.sun), k);
      if (this.eclipseFill) this.eclipseFill.color.lerp(this.ambienceColor.setHex(target.fill), k);
      this.renderer.toneMappingExposure = lerp(this.renderer.toneMappingExposure, target.exposure, k);
    }
    // Telegraphs: mostra exatamente onde o golpe vai cair e quanto falta.
    {
      let slot = 0;
      for (const e of game.enemies) {
        if (slot >= this.telegraphs.length) break;
        if (e.state !== "windup") continue;
        const d = Math.hypot(wx(e.x) - px, wz(e.y) - pz);
        if (d > 34) continue;
        const entry = this.telegraphs[slot++]!;
        const progress = clamp(1 - e.timer / Math.max(0.05, e.windupTotal), 0, 1);
        const ranged = e.attackKind === "ranged";
        const slam = e.attackKind === "slam" || e.attackKind === "radial";
        const radius = e.kind === "chefao" ? (e.attackKind === "radial" ? 7.5 : 4.8)
          : e.kind === "golem" ? 4.0 : e.kind === "bruto" ? 3.5
          : ranged ? 8.5 : e.kind === "cavaleiro" ? 2.9 : 2.45;
        entry.group.visible = true;
        entry.group.position.set(wx(e.x), gy(e.x, e.y) + 0.07, wz(e.y));
        entry.group.rotation.y = Math.atan2(Math.cos(e.angle), Math.sin(e.angle)) - Math.PI / 2;
        entry.fill.geometry = (slam ? entry.fill.userData.discGeo : entry.fill.userData.sectorGeo) as THREE.BufferGeometry;
        const fillScale = radius * (0.25 + 0.75 * progress);
        entry.fill.scale.set(fillScale, 1, fillScale);
        entry.edge.scale.set(radius, 1, radius);
        entry.edge.visible = slam;
        const fillMat = entry.fill.material as THREE.MeshBasicMaterial;
        const edgeMat = entry.edge.material as THREE.MeshBasicMaterial;
        const color = e.kind === "necromante" || e.kind === "chefao" ? 0x8b5cf6 : 0xdc2626;
        fillMat.color.setHex(color);
        edgeMat.color.setHex(progress > 0.78 ? 0xffffff : color);
        fillMat.opacity = 0.16 + progress * 0.3;
        edgeMat.opacity = 0.45 + progress * 0.5;
      }
      for (; slot < this.telegraphs.length; slot++) this.telegraphs[slot]!.group.visible = false;
    }

    // --- Inimigos
    const aliveIds = new Set<number>();
    for (const e of game.enemies) {
      aliveIds.add(e.id);
      let rig = this.enemyRigs.get(e.id);
      const rigRadius = this.quality === 0 ? 48 : 72;
      if (!rig && Math.hypot(wx(e.x) - px, wz(e.y) - pz) > rigRadius && e.kind !== "chefao") continue;
      if (!rig) {
        rig = this.makeRig(e.kind);
        rig.root.rotation.order = "YXZ";
        const h = ENEMY_HEIGHT[e.kind];
        const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x0a0a12, transparent: true, opacity: 0.75, depthTest: false }));
        bg.scale.set(1.15, 0.15, 1);
        bg.renderOrder = 20;
        const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: e.kind === "chefao" ? 0xa78bfa : 0xdc2626, depthTest: false }));
        fg.center.set(0, 0.5);
        fg.scale.set(1.15, 0.1, 1);
        fg.renderOrder = 21;
        bg.userData.h = h;
        fg.userData.h = h;
        this.scene.add(bg, fg);
        rig.barBg = bg;
        rig.barFg = fg;
        // Nível pequeno acima do mob.
        const levelTex = this.textTexture(`Nv. ${e.level}`, "#e8e0cc");
        const levelSprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: levelTex, transparent: true, depthTest: false,
        }));
        levelSprite.scale.set(0.72, 0.24, 1);
        levelSprite.renderOrder = 22;
        levelSprite.userData.h = h + 0.24;
        this.scene.add(levelSprite);
        rig.levelSprite = levelSprite;
        // Anel octogonal no chão na cor do tipo: ler a ameaça de longe.
        const tint = ENEMY_TINT[e.kind];
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.52, 0.68, 8),
          new THREE.MeshBasicMaterial({
            color: tint, transparent: true, opacity: 0.5,
            depthWrite: false, side: THREE.DoubleSide,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.rotation.z = Math.PI / 8;
        ring.position.y = 0.055;
        ring.scale.setScalar(e.kind === "bruto" || e.kind === "golem" || e.kind === "chefao" ? 1.55 : 1.1);
        ring.renderOrder = 2;
        ring.name = "anel-do-mob";
        rig.root.add(ring);
        // AO de contato do mob: assenta no chão mesmo sem sombra do sol.
        const mobShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(1.35, 1.35),
          new THREE.MeshBasicMaterial({
            map: this.glowTexture("rgba(2,3,7,0.78)", "rgba(2,3,7,0)"),
            transparent: true, depthWrite: false,
          }),
        );
        mobShadow.rotation.x = -Math.PI / 2;
        mobShadow.position.y = 0.03;
        mobShadow.renderOrder = 1;
        rig.root.add(mobShadow);
        this.enemyRigs.set(e.id, rig);
      }
      const ex = wx(e.x);
      const ez = wz(e.y);
      const distP = Math.hypot(ex - px, ez - pz);
      const visible = distP < (this.quality === 0 ? 46 : 64) || e.kind === "chefao";
      rig.root.visible = visible;
      // Elites ganham uma assinatura visual legível no chão, sem criar
      // meshes/luzes por quadro: o anel já existente recebe cor e pulso.
      const eliteRing = rig.root.getObjectByName("anel-do-mob") as THREE.Mesh | undefined;
      if (eliteRing) {
        const ringMat = eliteRing.material as THREE.MeshBasicMaterial;
        const eliteColor = e.affixes.includes("Vampírico") ? 0xa855f7
          : e.affixes.includes("Explosivo") ? 0xfb923c
          : e.affixes.includes("Espinhoso") ? 0x22c55e
          : e.affixes.includes("Blindado") ? 0x94a3b8 : 0xf3d97b;
        const pulse = 1 + Math.sin(t * 4.2 + e.id * 1.3) * 0.07;
        ringMat.color.setHex(e.elite ? eliteColor : ENEMY_TINT[e.kind]);
        ringMat.opacity = e.elite ? 0.78 + Math.sin(t * 3.2 + e.id) * 0.14 : 0.5;
        eliteRing.rotation.z = Math.PI / 8 + (e.elite ? t * 0.42 : 0);
        eliteRing.scale.setScalar((e.kind === "bruto" || e.kind === "golem" || e.kind === "chefao" ? 1.55 : 1.1) * (e.elite ? pulse : 1));
      }
      if (rig.barBg && rig.barFg) {
        const showBar = visible && e.state !== "dead" && e.hp < e.maxHp && distP < 30;
        rig.barBg.visible = showBar;
        rig.barFg.visible = showBar;
        if (showBar) {
          const h = rig.barBg.userData.h as number;
          rig.barBg.position.set(ex, gy(e.x, e.y) + h, ez);
          rig.barFg.position.set(ex - 0.575, gy(e.x, e.y) + h, ez);
          rig.barFg.scale.x = 1.15 * clamp(e.hp / e.maxHp, 0, 1);
        }
      }
      if (rig.levelSprite) {
        const showLevel = visible && e.state !== "dead" && distP < 34;
        rig.levelSprite.visible = showLevel;
        if (showLevel) {
          rig.levelSprite.position.set(ex, gy(e.x, e.y) + (rig.levelSprite.userData.h as number), ez);
        }
      }
      if (!visible) continue;
      if (e.state === "dead") rig.deadT = Math.min(1, rig.deadT + dt * 2.2);
      else rig.deadT = 0;
      rig.root.position.set(ex, gy(e.x, e.y) - Math.max(0, rig.deadT - 0.55) * 0.9, ez);
      // Amassamento no impacto (squash): o corpo "absorve" o golpe.
      const squash = e.flash > 0 ? clamp(e.flash / 0.18, 0, 1) : 0;
      const baseScale = ENEMY_SCALE[e.kind];
      rig.root.scale.set(
        baseScale * (1 + squash * 0.13),
        baseScale * (1 - squash * 0.16),
        baseScale * (1 + squash * 0.13),
      );
      const eFacing = Math.atan2(Math.cos(e.angle), Math.sin(e.angle));
      rig.root.rotation.y = this.faceAngle(rig, eFacing, dt, 10);
      rig.root.rotation.x = -easeOut(rig.deadT) * Math.PI * 0.47;
      const moving = e.state === "chase" || e.state === "return";
      const windupTotal = Math.max(0.05, e.windupTotal);
      this.pose(rig, {
        walk: e.walkPhase,
        moveAmt: moving && e.state !== "dead" ? 1 : 0,
        attackP: e.state === "recover" ? clamp(1 - e.timer / 0.6, 0, 1) : -1,
        attackStep: 0,
        windup: e.state === "windup" ? 1 - clamp(e.timer / windupTotal, 0, 1) : 0,
        hurt: e.flash > 0 ? clamp(e.flash / 0.14, 0, 1) : 0,
        capeFlare: e.state === "chase" ? 0.25 : 0,
        lean: e.kind === "bruto" || e.kind === "golem" ? 0.16 : e.state === "chase" ? 0.1 : 0,
        phase: e.id * 1.7,
        style: e.kind === "cavaleiro" || e.kind === "chefao" ? "espada"
          : e.kind === "arqueiro" || e.kind === "cacador" ? "lanca"
          : e.kind === "cultista" || e.kind === "espectro" ? "adaga"
          : e.kind === "necromante" ? "cajado"
          : "martelo",
      });
      // O cultista/espectro flutua em repouso, reforçando a silhueta sobrenatural.
      if (e.kind === "cultista" || e.kind === "espectro" || e.kind === "necromante") {
        rig.hips.position.y += Math.sin(t * 2.4 + e.id * 1.7) * 0.045;
      }
      this.setFlash(rig, e.flash > 0 ? clamp(e.flash / 0.14, 0, 1) : 0, 0xffffff);
    }
    for (const [id, rig] of this.enemyRigs) {
      if (!aliveIds.has(id)) {
        this.scene.remove(rig.root);
        if (rig.barBg) this.scene.remove(rig.barBg);
        if (rig.barFg) this.scene.remove(rig.barFg);
        if (rig.levelSprite) this.scene.remove(rig.levelSprite);
        for (const m of rig.mats) m.dispose();
        this.enemyRigs.delete(id);
      }
    }

    // --- Baús, portão, chave, marcador
    for (const chest of CHESTS) {
      const entry = this.chests.get(chest.id);
      if (!entry) continue;
      const chestNear = Math.hypot(wx(chest.x) - px, wz(chest.y) - pz) < 58;
      entry.group.visible = chestNear;
      entry.glow.visible = chestNear;
      if (!chestNear) continue;
      const opened = game.save.chests.includes(chest.id);
      entry.openT = lerp(entry.openT, opened ? 1 : 0, Math.min(1, dt * 4));
      entry.group.rotation.x = -entry.openT * 0.16;
      entry.group.position.y = gy(chest.x, chest.y) - 0.02 + entry.openT * 0.06;
      const glowMat = entry.glow.material as THREE.SpriteMaterial;
      glowMat.opacity = (1 - entry.openT) * (0.4 + Math.sin(t * 2.6 + chest.x) * 0.16);
    }
    this.gateT = lerp(this.gateT, game.save.gateOpen ? 1 : 0, Math.min(1, dt * 1.4));
    if (this.gateBars) this.gateBars.position.y = -easeOut(this.gateT) * 3.9;
    if (this.keyGroup) {
      this.keyGroup.visible = !game.save.hasKey;
      this.keyGroup.position.y = gy(KEY_POS.x, KEY_POS.y) + 1.25 + Math.sin(t * 2.1) * 0.14;
      this.keyGroup.rotation.y = t * 1.6;
    }
    if (this.beacon) {
      const marker = OBJECTIVES[game.save.stage].marker;
      const show = !!marker && Math.hypot(marker.x - game.px, marker.y - game.py) > 150;
      this.beacon.visible = show;
      if (marker && show) {
        this.beacon.position.set(wx(marker.x), gy(marker.x, marker.y), wz(marker.y));
        const diamond = this.beaconDiamond;
        if (diamond) {
          diamond.rotation.y = t * 2.2;
          diamond.position.y = 3.1 + Math.sin(t * 2.4) * 0.25;
        }
      }
    }

    // --- Projéteis, drops, partículas, textos
    this.projPool.forEach((mesh, i) => {
      const p = view.projectiles[i];
      mesh.visible = !!p;
      if (!p) return;
      mesh.position.set(wx(p.x), gy(p.x, p.y) + 1.3, wz(p.y));
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (p.kind === "arcano") {
        mat.emissive.setHex(0xa78bfa);
        mesh.scale.set(0.95, 0.95, 2.1);
        mesh.rotation.y = Math.atan2(p.vx, p.vy);
      } else if (p.kind === "eclipse") {
        mat.emissive.setHex(0x8b5cf6);
        mesh.scale.setScalar(1.35 + Math.sin(t * 18 + i) * 0.2);
      } else {
        mat.emissive.setHex(0xffa63a);
        mesh.scale.set(0.7, 0.7, 1.9);
        mesh.rotation.y = Math.atan2(p.vx, p.vy);
      }
    });
    this.dropPool.forEach((entry, i) => {
      const d = view.drops[i];
      entry.grp.visible = !!d;
      if (!d) return;
      entry.grp.position.set(wx(d.x), gy(d.x, d.y) + 0.45 + Math.sin(t * 3.4 + i * 1.3) * 0.12, wz(d.y));
      entry.grp.rotation.y = t * 2.6 + i;
      if (entry.coin) entry.coin.visible = d.kind === "gold";
      if (entry.flask) entry.flask.visible = d.kind === "potion";
      if (entry.item) {
        const isItem = d.kind === "item" && !!d.item;
        entry.item.visible = isItem;
        if (isItem && d.item) {
          const color = new THREE.Color(RARITY_COLOR[d.item.rarity]);
          for (const mat of entry.itemMats) {
            mat.color.copy(color);
            mat.emissive.copy(color);
          }
          entry.item.traverse((child) => {
            if (child.name.startsWith("item-")) {
              child.visible = child.name === `item-${d.item?.slot}` || child.name === "item-glow" || child.name === "item-beam";
              if (child instanceof THREE.Sprite) child.material.color.copy(color);
              if (child.name === "item-beam" && child instanceof THREE.Mesh) (child.material as THREE.MeshBasicMaterial).color.copy(color);
            }
          });
          entry.item.scale.setScalar(1.45);
        }
      }
    });
    if (this.particlePoints) {
      const posAttr = this.particlePoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const colAttr = this.particlePoints.geometry.getAttribute("color") as THREE.BufferAttribute;
      const n = Math.min(view.particles.length, 900);
      for (let i = 0; i < n; i++) {
        const p = view.particles[i] as (typeof view.particles)[number];
        const prog = 1 - clamp(p.life / Math.max(0.01, p.maxLife), 0, 1);
        posAttr.setXYZ(i, wx(p.x), gy(p.x, p.y) + 0.7 + Math.sin(prog * Math.PI) * 0.9, wz(p.y));
        // Cor parseada uma vez por valor (cache), não por partícula/quadro.
        let col = this.particleColorCache.get(p.color);
        if (!col) {
          col = new THREE.Color();
          try { col.set(p.color); } catch { col.setHex(0xffffff); }
          if (this.particleColorCache.size < 64) this.particleColorCache.set(p.color, col);
        }
        colAttr.setXYZ(i, col.r, col.g, col.b);
      }
      this.particlePoints.geometry.setDrawRange(0, n);
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }
    this.floaters.forEach((entry, i) => {
      const f = view.floaters[i];
      entry.sprite.visible = !!f;
      if (!f) return;
      if (entry.text !== f.text + f.color) {
        entry.text = f.text + f.color;
        // Texturas de números repetidos vêm do cache: criar canvas+upload
        // a cada golpe era um soluço no meio do combate.
        let tex = this.floaterTexCache.get(entry.text);
        if (!tex) {
          const c = document.createElement("canvas");
          c.width = 256;
          c.height = 80;
          const g = c.getContext("2d") as CanvasRenderingContext2D;
          g.font = "700 40px Spectral, Georgia, serif";
          g.textAlign = "center";
          g.shadowColor = "rgba(0,0,0,0.9)";
          g.shadowBlur = 7;
          g.fillStyle = f.color;
          g.fillText(f.text, 128, 52);
          tex = new THREE.CanvasTexture(c);
          if (this.floaterTexCache.size >= 96) {
            const oldest = this.floaterTexCache.keys().next().value as string;
            this.floaterTexCache.get(oldest)?.dispose();
            this.floaterTexCache.delete(oldest);
          }
          this.floaterTexCache.set(entry.text, tex);
        }
        const mat = entry.sprite.material as THREE.SpriteMaterial;
        mat.map = tex;
        mat.needsUpdate = true;
      }
      entry.sprite.position.set(wx(f.x), gy(f.x, f.y) + 2.5 + (1.1 - clamp(f.life, 0, 1.1)) * 0.7, wz(f.y));
      const pop = 1 + Math.max(0, f.life - 0.8) * 2.4; // nasce grande, assenta
      const s = clamp(f.size / 17, 0.75, 1.5) * pop;
      entry.sprite.scale.set(2.3 * s, 0.72 * s, 1);
    });

    // --- Luzes e clima
    this.torchTimer -= dt;
    if (this.torchTimer <= 0) {
      this.torchTimer = 0.3; // ordenar tochas 3x/s basta; poupa CPU no celular
      this.sortedTorches = [...TORCHES]
        .sort((a, b) => Math.hypot(a.x - game.px, a.y - game.py) - Math.hypot(b.x - game.px, b.y - game.py))
        .slice(0, this.torchLights.length);
    }
    const sortedTorches = this.sortedTorches;
    // No perfil leve só duas tochas acendem de verdade (a terceira fica com
    // intensidade 0, sem mudar a contagem de luzes do shader).
    const activeTorchLights = this.quality === 0 ? 2 : this.torchLights.length;
    this.torchLights.forEach((light, i) => {
      const torch = sortedTorches[i];
      if (!torch || i >= activeTorchLights) {
        light.intensity = 0;
        return;
      }
      light.position.set(wx(torch.x), gy(torch.x, torch.y) + 3.4, wz(torch.y));
      const d = Math.hypot(torch.x - game.px, torch.y - game.py) * S;
      // 30 lavava pedra/telha de rosa-salmão perto da praça; 17 mantém a
      // poça quente da chama sem apagar a cor própria dos props.
      light.intensity = d > 26 ? 0 : 17 + Math.sin(t * 11 + i * 2.4) * 3 + Math.sin(t * 23 + i) * 2;
    });
    for (const m of this.flameMats) m.emissiveIntensity = 2.1 + Math.sin(t * 12) * 0.45;
    for (const m of this.altarMats) m.emissiveIntensity = 1.5 + Math.sin(t * 2.3) * 0.65;
    for (const glow of this.glowSprites) {
      if (!glow.sprite.visible) continue;
      glow.sprite.scale.setScalar(glow.base * (1 + Math.sin(t * 9 + glow.phase) * 0.09));
    }
    if (this.ash && this.ashVel) {
      const posAttr = this.ash.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = (arr[i] as number) + (this.ashVel[i] as number) * dt;
        arr[i + 1] = (arr[i + 1] as number) + (this.ashVel[i + 1] as number) * dt;
        arr[i + 2] = (arr[i + 2] as number) + (this.ashVel[i + 2] as number) * dt + Math.sin(t * 1.3 + i) * dt * 0.25;
        // Recicla ao redor do jogador.
        if ((arr[i] as number) - px > 38) arr[i] = px - 38;
        if ((arr[i] as number) - px < -38) arr[i] = px + 38;
        if ((arr[i + 2] as number) - pz > 38) arr[i + 2] = pz - 38;
        if ((arr[i + 2] as number) - pz < -38) arr[i + 2] = pz + 38;
        if ((arr[i + 1] as number) < playerGround - 1) arr[i + 1] = playerGround + 20;
      }
      posAttr.needsUpdate = true;
      const snowBiome = game.px >= 4400 && game.py < 1800;
      const ashMaterial = this.ash.material as THREE.PointsMaterial;
      ashMaterial.color.setHex(snowBiome ? 0xe6f2ff : 0xcac2b2);
      ashMaterial.size = snowBiome ? 0.14 : 0.11;
      ashMaterial.opacity = snowBiome ? 0.75 : 0.55;
    }
    // Sol baixo de fim de tarde: sombras longas e suaves deitando no chão.
    // Névoa baixa derivando e acendendo perto das tochas (dispersão).
    for (const mist of this.mistSprites) {
      const sp = mist.sprite;
      sp.position.x += Math.sin(t * 0.11 + mist.phase) * dt * mist.speed + dt * 0.35;
      sp.position.z += Math.cos(t * 0.09 + mist.phase) * dt * mist.speed;
      if (sp.position.x - px > 46) sp.position.x = px - 46;
      if (sp.position.x - px < -46) sp.position.x = px + 46;
      if (sp.position.z - pz > 46) sp.position.z = pz - 46;
      if (sp.position.z - pz < -46) sp.position.z = pz + 46;
      sp.position.y = playerGround + 0.75 + Math.sin(t * 0.4 + mist.phase) * 0.25;
      let warm = 0;
      for (const torch of sortedTorches) {
        const d = Math.hypot(wx(torch.x) - sp.position.x, wz(torch.y) - sp.position.z);
        warm = Math.max(warm, clamp(1 - d / 9, 0, 1));
      }
      const mat = sp.material as THREE.SpriteMaterial;
      mat.color.setRGB(0.42 + warm * 0.55, 0.36 + warm * 0.22, 0.62 - warm * 0.34);
      mat.opacity = 0.03 + warm * 0.055 + Math.sin(t * 0.5 + mist.phase) * 0.01;
    }
    // Ondulação das poças perto da câmera.
    for (const ripple of this.puddleRipples) {
      const dx = ripple.mesh.position.x - px;
      const dz = ripple.mesh.position.z - pz;
      const near = dx * dx + dz * dz < 48 * 48;
      ripple.mesh.visible = near;
      if (!near) continue;
      const cyc = (t * 0.32 + ripple.phase) % 1;
      const grow = 0.25 + cyc * 0.85;
      ripple.mesh.scale.set(ripple.rx * grow, ripple.ry * grow, 1);
      (ripple.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - cyc) * 0.4;
    }
    // Partículas do passo/dash/brasas (pool único).
    {
      const spawnDust = (x: number, y: number, z: number, vx: number, vy: number, vz: number,
        r: number, g: number, b: number, life: number) => {
        const i = this.dustCursor;
        this.dustCursor = (this.dustCursor + 1) % 260;
        this.dustPos[i * 3] = x; this.dustPos[i * 3 + 1] = y; this.dustPos[i * 3 + 2] = z;
        this.dustVel[i * 3] = vx; this.dustVel[i * 3 + 1] = vy; this.dustVel[i * 3 + 2] = vz;
        this.dustCol[i * 3] = r; this.dustCol[i * 3 + 1] = g; this.dustCol[i * 3 + 2] = b;
        this.dustLife[i] = life; this.dustMax[i] = life;
      };
      this.dustTimer -= dt;
      if (moveAmt > 0.35 && !game.dead && this.dustTimer <= 0) {
        this.dustTimer = view.dashTimer > 0 ? 0.016 : 0.1;
        const back = view.dashTimer > 0 ? 1.6 : 0.55;
        const n = view.dashTimer > 0 ? 4 : 2;
        for (let k = 0; k < n; k++) {
          spawnDust(
            px - Math.cos(game.angle) * 0.3 + (Math.random() - 0.5) * 0.4,
            playerGround + 0.12 + Math.random() * 0.15,
            pz - Math.sin(game.angle) * 0.3 + (Math.random() - 0.5) * 0.4,
            -Math.cos(game.angle) * back * (0.5 + Math.random() * 0.7),
            0.5 + Math.random() * 0.8,
            -Math.sin(game.angle) * back * (0.5 + Math.random() * 0.7),
            view.dashTimer > 0 ? 0.62 : 0.55, view.dashTimer > 0 ? 0.5 : 0.48, view.dashTimer > 0 ? 0.95 : 0.4,
            0.45 + Math.random() * 0.4,
          );
        }
      }
      this.emberTimer -= dt;
      if (this.emberTimer <= 0) {
        this.emberTimer = 0.12;
        for (const torch of sortedTorches) {
          if (Math.hypot(torch.x - game.px, torch.y - game.py) * S > 24) continue;
          spawnDust(
            wx(torch.x) + (Math.random() - 0.5) * 0.3,
            gy(torch.x, torch.y) + 3.35,
            wz(torch.y) + (Math.random() - 0.5) * 0.3,
            (Math.random() - 0.5) * 0.35, 0.9 + Math.random() * 0.9, (Math.random() - 0.5) * 0.35,
            1.0, 0.55, 0.18, 0.8 + Math.random() * 0.7,
          );
        }
      }
      for (let i = 0; i < 260; i++) {
        if ((this.dustLife[i] as number) <= 0) { this.dustPos[i * 3 + 1] = -50; continue; }
        this.dustLife[i] = (this.dustLife[i] as number) - dt;
        this.dustVel[i * 3 + 1] = (this.dustVel[i * 3 + 1] as number) - dt * 0.55;
        this.dustPos[i * 3] = (this.dustPos[i * 3] as number) + (this.dustVel[i * 3] as number) * dt;
        this.dustPos[i * 3 + 1] = (this.dustPos[i * 3 + 1] as number) + (this.dustVel[i * 3 + 1] as number) * dt;
        this.dustPos[i * 3 + 2] = (this.dustPos[i * 3 + 2] as number) + (this.dustVel[i * 3 + 2] as number) * dt;
      }
      if (this.dustPoints) {
        (this.dustPoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
        (this.dustPoints.geometry.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
      }
    }
    this.sun.position.set(px - 58, playerGround + 34, pz - 38);
    this.sun.target.position.set(px, playerGround, pz);

    // --- Câmera orbital livre ---------------------------------------------
    // O ângulo é do jogador (arrasto/pinça no App.tsx): virar o Kael não
    // gira a vista nem trava nada. Só a tendência leve após andar sem
    // mexer nela, ou o recentralizar do toque duplo, movem o yaw sozinhos.
    const portrait = this.height > this.width;
    this.lastPlayerAngle = game.angle;
    if (!this.camYawInit) {
      this.orbit = newOrbitState(game.angle);
      this.camYawInit = true;
    } else {
      this.orbit = stepOrbitCamera(this.orbit, game.angle, moveAmt > 0.15 && !game.dead, dt);
    }
    const camYaw = this.orbit.yaw;
    const fwdX = Math.cos(camYaw);
    const fwdZ = Math.sin(camYaw);
    const rightX = -Math.sin(camYaw);
    const rightZ = Math.cos(camYaw);
    if (this.skyDome) this.skyDome.position.set(px, 0, pz);
    if (this.eclipse) {
      // Eclipse fixo a noroeste no céu: entra e sai da vista ao girar.
      this.eclipse.position.set(px - 190, playerGround + 150, pz - 260);
      this.eclipse.lookAt(this.camera.position);
    }

    const bossNear = game.bossActive();
    // Distância/elevação vêm do orbital do jogador; interior aproxima e o
    // chefão afasta um pouco, sem tomar o ângulo dele.
    const orbitDist = this.orbit.dist * (portrait ? 1.08 : 1) * lerp(1, 0.62, this.camInterior)
      + (bossNear ? 0.7 : 0);
    const camDist = Math.cos(this.orbit.pitch) * orbitDist;
    const camH = 1.55 + Math.sin(this.orbit.pitch) * orbitDist;
    const desired = this.camDesired.set(px, playerGround + 1.55, pz);
    if (!this.camInit || this.camTarget.distanceTo(desired) > 12) {
      // Teleporte (adaga/respawn): só o alvo salta; o ângulo continua do jogador.
      this.camTarget.copy(desired);
      this.camInit = true;
    } else {
      this.camTarget.lerp(desired, Math.min(1, dt * 7.5));
    }
    const shoulder = portrait ? 0.22 : 0.3;
    const baseCamX = this.camTarget.x - fwdX * camDist + rightX * shoulder;
    const baseCamZ = this.camTarget.z - fwdZ * camDist + rightZ * shoulder;
    const baseCamY = playerGround + camH;
    const shakeAmt = view.shake * S * 0.55;
    const shakeX = Math.sin(t * 71.3) * shakeAmt * 0.5;
    const shakeY = Math.cos(t * 83.7) * shakeAmt * 0.5;

    // Anti-oclusão relativo à visão: testa o raio câmera->herói contra os
    // obstáculos altos próximos (casas, muros, árvores, tochas). Se algo
    // tampa o Kael, desvia de lado/sobe/aproxima com transição suave e
    // volta sozinho quando libera. Casa entrável resolve pelo fade.
    this.camOccluderTimer -= dt;
    if (this.camOccluderTimer <= 0
      || Math.hypot(game.px - this.camOccluderAt.x, game.py - this.camOccluderAt.y) > 90) {
      this.camOccluderTimer = 0.25;
      this.camOccluderAt = { x: game.px, y: game.py };
      const heights: Record<string, number> = {
        house: 8.6, wall: 7.0, mausoleum: 10, forge: 7.4, structure: 13,
        statue: 6.2, pillar: 9.5, cage: 4.8, altar: 3.6,
        tomb: 2.3, rock: 2.7,
      };
      // Árvore NÃO desvia a câmera (era isso que bagunçava a vista na
      // floresta): copa gigante resolve com fade anti-oclusão abaixo.
      this.camOccluders = obstaclesNear(game.px, game.py, 700)
        .filter((o) => o.kind !== "tree" && (heights[o.kind] ?? 0) > 1.9 && o.label !== "casa-entravel")
        .map((o) => ({
          x: wx(o.x), z: wz(o.y),
          r: Math.hypot(o.w ?? o.r * 2, o.h ?? o.r * 2) * S * 0.5 * 0.94,
          h: gy(o.x, o.y) + (heights[o.kind] as number),
        }));
      // Bancas/poço da praça são só visuais (sem colisão), mas tampam a
      // câmera igual: entram como oclusores.
      for (const [ox, oy, orad, oh] of [[360, 1980, 2.6, 3.8], [1025, 2020, 2.6, 3.8], [465, 1925, 1.8, 3.1]] as const) {
        if (Math.hypot(ox - game.px, oy - game.py) < 560) {
          this.camOccluders.push({ x: wx(ox), z: wz(oy), r: orad, h: gy(ox, oy) + oh });
        }
      }
      for (const torch of TORCHES) {
        if (Math.hypot(torch.x - game.px, torch.y - game.py) < 700) {
          this.camOccluders.push({ x: wx(torch.x), z: wz(torch.y), r: 0.55, h: gy(torch.x, torch.y) + 4.8 });
        }
      }
    }
    // Três raios (cabeça, torso e pés): um bloco no primeiro plano não
    // pode esconder o corpo do Kael mesmo sem tampar a cabeça.
    const blockedFrom = (cx: number, cy: number, cz: number) => {
      let blocked = 0;
      const dx = px - cx, dz = pz - cz;
      const len2 = dx * dx + dz * dz || 1;
      for (const o of this.camOccluders) {
        const tt = ((o.x - cx) * dx + (o.z - cz) * dz) / len2;
        if (tt < 0.03 || tt > 0.96) continue;
        const qx = cx + dx * tt - o.x, qz = cz + dz * tt - o.z;
        if (qx * qx + qz * qz >= o.r * o.r) continue;
        for (const heroY of [playerGround + 2.0, playerGround + 1.15, playerGround + 0.3]) {
          const rayY = cy + (heroY - cy) * tt;
          if (rayY < o.h) blocked++;
        }
      }
      return blocked;
    };
    let avoidX = 0, avoidY = 0, avoidZ = 0;
    if (blockedFrom(baseCamX, baseCamY, baseCamZ) > 0) {
      // [lateral, altura, avanço em direção ao herói]
      const candidates: [number, number, number][] = [
        [2.4, 0.7, 0.6], [-2.4, 0.7, 0.6], [4.2, 1.5, 1.2], [-4.2, 1.5, 1.2],
        [0, 1.4, 2.6], [0, 2.6, 3.8], [2.8, 2.8, 3.0], [-2.8, 2.8, 3.0], [0, 4.4, 4.6],
        [5.6, 3.4, 3.4], [-5.6, 3.4, 3.4], [0, 5.8, 5.6],
      ];
      let bestScore = Infinity;
      for (const [lat, up, adv] of candidates) {
        const ox = rightX * lat + fwdX * adv;
        const oz = rightZ * lat + fwdZ * adv;
        const score = blockedFrom(baseCamX + ox, baseCamY + up, baseCamZ + oz) * 10
          + Math.hypot(lat, up, adv) * 0.4;
        if (score < bestScore) {
          bestScore = score;
          avoidX = ox; avoidY = up; avoidZ = oz;
        }
      }
    }
    const avoidK = Math.min(1, dt * 5.2);
    this.camAvoid.x = lerp(this.camAvoid.x, avoidX, avoidK);
    this.camAvoid.y = lerp(this.camAvoid.y, avoidY, avoidK);
    this.camAvoid.z = lerp(this.camAvoid.z, avoidZ, avoidK);
    const camX = baseCamX + this.camAvoid.x + shakeX;
    const camZ = baseCamZ + this.camAvoid.z;
    // Nunca enterrar a câmera numa encosta.
    const camGround = gy(camX / S + WORLD_W / 2, camZ / S + WORLD_H / 2);
    const camY = Math.max(baseCamY + this.camAvoid.y + shakeY, camGround + 1.15);
    this.camera.position.set(camX, camY, camZ);
    const lookAhead = view.dashTimer > 0 ? 2.6 : portrait ? 1.4 : 1.7;
    this.camera.lookAt(
      this.camTarget.x + fwdX * lookAhead + rightX * 0.16,
      playerGround + 1.6,
      this.camTarget.z + fwdZ * lookAhead + rightZ * 0.16,
    );
    const baseFov = portrait ? 60 : 55;
    const targetFov = (view.dashTimer > 0 ? baseFov + 7 : view.specialTimer > 0 ? baseFov + 2 : moveAmt > 0.75 ? baseFov + 1 : baseFov) + this.camInterior * 4;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 9));
      this.camera.updateProjectionMatrix();
    }

    // Fade anti-oclusão total: árvore, casa, muro, torre, banca, toldo,
    // placa ou poste entre a câmera e o Kael fica translúcido até a
    // vista liberar — o personagem está sempre visível.
    {
      const camWorldX = this.camera.position.x / S + WORLD_W / 2;
      const camWorldY = this.camera.position.z / S + WORLD_H / 2;
      const fadeK = Math.min(1, dt * 7);
      const dirtyAttrs = new Set<THREE.InstancedBufferAttribute>();
      for (const entry of this.occludables) {
        if (Math.abs(entry.x - game.px) > 900 || Math.abs(entry.y - game.py) > 900) {
          if (entry.fade !== 1) {
            entry.fade = 1;
            for (const slot of entry.slots) { slot.attr.setX(slot.index, 1); dirtyAttrs.add(slot.attr); }
            for (const m of entry.mats) m.mat.opacity = m.base;
          }
          continue;
        }
        const target = treeOcclusionFade(camWorldX, camWorldY, game.px, game.py, entry.x, entry.y, entry.r);
        const next = entry.fade + (target - entry.fade) * fadeK;
        if (Math.abs(next - entry.fade) < 0.001) continue;
        entry.fade = Math.abs(target - next) < 0.01 ? target : next;
        for (const slot of entry.slots) {
          slot.attr.setX(slot.index, 1 - (1 - entry.fade) * slot.strength);
          dirtyAttrs.add(slot.attr);
        }
        for (const m of entry.mats) {
          m.mat.opacity = m.base * (1 - (1 - entry.fade) * m.strength);
        }
      }
      for (const tree of this.treeFades) {
        if (Math.abs(tree.x - game.px) > 850 || Math.abs(tree.y - game.py) > 850) {
          if (tree.fade !== 1) {
            tree.fade = 1;
            for (const slot of tree.slots) {
              slot.attr.setX(slot.index, 1);
              dirtyAttrs.add(slot.attr);
            }
          }
          continue;
        }
        const target = treeOcclusionFade(camWorldX, camWorldY, game.px, game.py, tree.x, tree.y, tree.canopyR);
        const next = tree.fade + (target - tree.fade) * fadeK;
        if (Math.abs(next - tree.fade) < 0.004 && Math.abs(target - tree.fade) >= 0.004) continue;
        if (Math.abs(next - tree.fade) < 0.001) continue;
        tree.fade = Math.abs(target - next) < 0.01 ? target : next;
        for (const slot of tree.slots) {
          slot.attr.setX(slot.index, 1 - (1 - tree.fade) * slot.strength);
          dirtyAttrs.add(slot.attr);
        }
      }
      for (const attr of dirtyAttrs) attr.needsUpdate = true;
    }

    if (this.composer && this.quality === 2) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.renderFrameMs = performance.now() - renderStarted;
    this.renderFps = dt > 0 ? 1 / dt : 0;
    this.smoothedFps = lerp(this.smoothedFps, this.renderFps, 0.08);
  }
}
