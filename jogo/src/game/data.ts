// Dados do Capítulo 1 de "Cinzas de Valdris": história, missões, melhorias
// e o cálculo de atributos a partir do progresso salvo.
import type { SaveState } from "../save";

export type Stage = SaveState["stage"];

export const STAGE_ORDER: Stage[] = [
  "intro",
  "falar-marta",
  "chave",
  "floresta",
  "portao",
  "chefao",
  "vitoria",
];

export interface Objective {
  stage: Stage;
  title: string;
  hint: string;
  // Ponto do marcador no mapa (null = sem marcador).
  marker: { x: number; y: number } | null;
}

export const OBJECTIVES: Record<Stage, Objective> = {
  intro: { stage: "intro", title: "Capítulo 1 — O Eclipse", hint: "", marker: null },
  "falar-marta": {
    stage: "falar-marta",
    title: "Fale com Marta, a ferreira",
    hint: "Ela sobreviveu na vila, a noroeste da praça. Ivar vende poções na praça.",
    marker: { x: 840, y: 1880 },
  },
  chave: {
    stage: "chave",
    title: "Pegue a Chave de Osso no cemitério",
    hint: "A leste, além do caminho de pedra. Um bruto guarda o mausoléu.",
    marker: { x: 3050, y: 1720 },
  },
  floresta: {
    stage: "floresta",
    title: "Atravesse a floresta morta",
    hint: "Ao norte. Alguém pede socorro entre as árvores…",
    marker: { x: 1520, y: 540 },
  },
  portao: {
    stage: "portao",
    title: "Abra o portão da Catedral do Eclipse",
    hint: "Use a Chave de Osso no portão sul da catedral.",
    marker: { x: 2850, y: 1280 },
  },
  chefao: {
    stage: "chefao",
    title: "Derrote Malachar, o Arauto do Eclipse",
    hint: "Ele guarda o altar. O Coração de Cinzas está com ele.",
    marker: { x: 2850, y: 430 },
  },
  vitoria: { stage: "vitoria", title: "Capítulo 1 concluído", hint: "", marker: null },
};

export function newSave(): SaveState {
  return {
    version: 1,
    stage: "intro",
    x: 650,
    y: 2280,
    level: 1,
    xp: 0,
    gold: 0,
    potions: 2,
    materials: { madeira: 0, pedra: 0, essencia: 0 },
    upgrades: {},
    choices: {},
    chests: [],
    hasKey: false,
    gateOpen: false,
    kills: 0,
    deaths: 0,
  };
}

export interface Stats {
  maxHp: number;
  damage: number;
  speed: number;
  dashCooldown: number;
  specialDamage: number;
  critChance: number;
  energyRegen: number;
  potionHeal: number;
  armor: number; // fração de dano reduzida (0..0.6)
  comboWindow: number;
}

export function computeStats(save: SaveState): Stats {
  const u = save.upgrades;
  const get = (id: string) => u[id] ?? 0;
  let maxHp = 130 + (save.level - 1) * 12 + get("vida") * 30;
  let damage = 17 * Math.pow(1.18, get("dano")) + (save.level - 1) * 1.6;
  let armor = Math.min(0.5, get("armadura") * 0.12);
  if (save.choices.altar === "sangue") {
    damage *= 1.18;
    maxHp -= 15;
  }
  if (save.choices.altar === "misericordia") maxHp += 25;
  if (save.choices.marta === "lamina") damage *= 1.15;
  if (save.choices.marta === "armadura") armor = Math.min(0.6, armor + 0.15);
  return {
    maxHp: Math.round(maxHp),
    damage,
    speed: 248 * Math.pow(1.1, get("velocidade")),
    dashCooldown: 1.15 * Math.pow(0.72, get("dash")),
    specialDamage: 46 * Math.pow(1.35, get("especial")) * (damage / 17),
    critChance: 0.05 + get("critico") * 0.13 + (save.choices.prisioneiro === "deixar" ? 0.1 : 0),
    energyRegen: 9 + get("energia") * 6,
    potionHeal: 55 + get("pocao") * 30,
    armor,
    comboWindow: 2.6 + get("combo") * 1.2,
  };
}

export function xpForNext(level: number): number {
  return Math.round(55 * Math.pow(1.45, level - 1));
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

export const UPGRADES: Upgrade[] = [
  { id: "dano", name: "Lâmina Afiada", desc: "+18% de dano da espada", icon: "sword" },
  { id: "vida", name: "Coração de Ferro", desc: "+30 de vida máxima e cura 40%", icon: "heart" },
  { id: "velocidade", name: "Passos do Exílio", desc: "+10% de velocidade de movimento", icon: "fog" },
  { id: "dash", name: "Sombra Veloz", desc: "Dash recarrega 28% mais rápido", icon: "dash" },
  { id: "especial", name: "Fúria do Eclipse", desc: "+35% de dano do ataque especial", icon: "eclipse" },
  { id: "critico", name: "Olho do Carrasco", desc: "+13% de chance de crítico (dano dobrado)", icon: "target" },
  { id: "energia", name: "Alma Faminta", desc: "Energia regenera bem mais rápido", icon: "flame" },
  { id: "pocao", name: "Elixir Forte", desc: "Poções curam +30 e ganhe 1 poção", icon: "potion" },
  { id: "armadura", name: "Placas Negras", desc: "Recebe 12% menos dano", icon: "shield" },
  { id: "combo", name: "Dança da Guerra", desc: "O combo demora mais para cair", icon: "sword" },
];

export function rollUpgrades(): Upgrade[] {
  const pool = [...UPGRADES];
  const out: Upgrade[] = [];
  while (out.length < 3 && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    const [picked] = pool.splice(i, 1);
    if (picked) out.push(picked);
  }
  return out;
}

// ---- História ---------------------------------------------------------------

export interface StoryPage {
  speaker?: string;
  text: string;
}

export const INTRO_PAGES: StoryPage[] = [
  {
    text: "Há sete anos o sol de Valdris morreu. O Eclipse não passou — ele ficou, pendurado sobre a catedral, e a noite tomou o reino de uma vez.",
  },
  {
    text: "Kael era cavaleiro da Ordem da Aurora. Quando a Ordem caiu, ele foi exilado por recusar a nova fé: a do Arauto Malachar, que promete luz eterna a quem entregar a própria sombra.",
  },
  {
    speaker: "Kael",
    text: "Minha irmã Liora entregou a dela. Agora ela dorme sem acordar, e a sombra dela serve ao Arauto. Dizem que o Coração de Cinzas, guardado no altar da catedral, pode devolver o que o Eclipse roubou.",
  },
  {
    text: "Antes da estrada, um altar esquecido da Aurora. A chama ainda respira — fraca, teimosa. Kael se ajoelha. O que ele oferece?",
  },
];

export const ALTAR_CHOICES = [
  {
    id: "sangue" as const,
    title: "Oferecer sangue",
    desc: "Cortar a palma e alimentar a chama. +18% de dano, −15 de vida máxima. A Aurora cobra caro.",
  },
  {
    id: "misericordia" as const,
    title: "Rezar por Liora",
    desc: "Nenhum pacto, só uma promessa. +25 de vida máxima e +1 poção. A chama aquece, sem cobrar.",
  },
];

export const MARTA_PAGES: StoryPage[] = [
  {
    speaker: "Marta, a ferreira",
    text: "Kael? O exilado em carne e osso… Achei que o Eclipse tinha te comido. Se veio pelo Coração de Cinzas, ouve: o portão da catedral só abre com a Chave de Osso, e ela dorme no mausoléu do cemitério, guardada por um bruto.",
  },
  {
    speaker: "Marta, a ferreira",
    text: "Não vou te deixar ir de mãos vazias. Escolhe, e escolhe bem — não tenho material para os dois.",
  },
];

export const MARTA_CHOICES = [
  {
    id: "lamina" as const,
    title: "Afiar a lâmina",
    desc: "Marta reforja o fio com aço de sino de igreja. +15% de dano.",
  },
  {
    id: "armadura" as const,
    title: "Reforçar a armadura",
    desc: "Placas novas sobre as velhas. Recebe 15% menos dano.",
  },
];

export const PRISIONEIRO_PAGES: StoryPage[] = [
  {
    speaker: "Prisioneiro",
    text: "Por favor… os cultistas me prenderam aqui como oferenda para as árvores. Tenho uma filha na vila. Se me soltar, te dou tudo o que tenho — e a Aurora sabe que não é pouco para quem não tem nada.",
  },
  {
    text: "A jaula é de ferro frio, trancada com um selo do Eclipse. Quebrar o selo vai fazer barulho — e a floresta ouve tudo.",
  },
];

export const PRISIONEIRO_CHOICES = [
  {
    id: "libertar" as const,
    title: "Quebrar o selo e libertar",
    desc: "Ele foge para a vila e te entrega 2 poções e 60 de ouro. A floresta acorda: cultistas vêm.",
  },
  {
    id: "deixar" as const,
    title: "Deixar e seguir viagem",
    desc: "Você pega a bolsa dele pela grade: +120 de ouro e +10% de crítico. Os gritos ficam para trás.",
  },
];

export const BOSS_INTRO_PAGES: StoryPage[] = [
  {
    speaker: "Malachar, o Arauto do Eclipse",
    text: "O cavaleiro sem ordem. A irmã dele já canta no meu coro, Kael. Entregue sua sombra e cantará ao lado dela — para sempre, sem dor, sem noite.",
  },
  {
    speaker: "Kael",
    text: "Eu vim buscar o Coração de Cinzas, Arauto. E vou levar Liora de volta, nem que seja arrancando ela da sua garganta.",
  },
];

export const VICTORY_PAGES: StoryPage[] = [
  {
    text: "Malachar cai de joelhos diante do altar, e o Eclipse, pela primeira vez em sete anos, treme. No peito do Arauto, o Coração de Cinzas pulsa — quente como um coração de verdade.",
  },
  {
    speaker: "Kael",
    text: "Segura firme, Liora. Estou voltando para casa.",
  },
  {
    text: "Mas ao tocar o Coração, Kael ouve uma voz que não é a da irmã — é a dele mesmo, sussurrando de dentro da pedra. O Capítulo 2 começa na estrada de volta… (em breve)",
  },
];

// Gancho narrativo ao entrar em cada região: liga o lugar à busca pela
// Liora e aponta a próxima perna da jornada (banner de região no App).
export const REGION_HOOKS: Record<string, string> = {
  "Vila em Ruínas": "Marta ainda respira aqui. Ela sabe onde dorme a Chave de Osso.",
  "Cemitério dos Sem-Nome": "Os mortos sem nome guardam a chave do portão. Um bruto vigia o mausoléu.",
  "Floresta Morta": "Alguém pede socorro entre as árvores — e a floresta ouve tudo.",
  "Catedral do Eclipse": "Malachar guarda o Coração de Cinzas. Liora canta no coro dele.",
  "Charco das Lamentações": "As águas repetem vozes de quem entregou a sombra. Não responda.",
  "Planalto dos Exilados": "Exilados como Kael deixaram marcas nas pedras: a estrada continua.",
  "Coroa Boreal": "O frio daqui congela até a cinza. O Eclipse também alcança o norte.",
  "Ermos do Leste": "Estradas velhas ligam vilas que o Eclipse apagou do mapa.",
  "Costa das Cinzas": "O mar devolve cinza em vez de espuma. A volta para casa passa por aqui.",
  "Terras do Crepúsculo": "Nem dia, nem noite: é aqui que as sombras roubadas esperam.",
};

export const DEFEAT_LINES = [
  "A noite de Valdris não perdoa. Mas Kael já caiu antes — e sempre se levantou.",
  "As cinzas guardam quem luta por alguém. Levante-se, cavaleiro.",
  "Liora ainda dorme. E você ainda respira. De novo.",
];
