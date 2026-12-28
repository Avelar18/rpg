// Dados do Capítulo 1 de "Cinzas de Valdris": história, missões, melhorias
// e o cálculo de atributos a partir do progresso salvo.
import type { Item, ItemRarity, ItemSlot, SaveState } from "../save";

export type { Item, ItemRarity, ItemSlot };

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
    inventory: [],
    equipment: starterEquipment(),
    hasKey: false,
    gateOpen: false,
    kills: 0,
    deaths: 0,
  };
}


// ---- Equipamento: progressão por drops (sem escolha ao subir de nível) ----
export const RARITY_LABEL: Record<ItemRarity, string> = {
  comum: "Comum", incomum: "Incomum", raro: "Raro", epico: "Épico", lendario: "Lendário",
};
export const RARITY_COLOR: Record<ItemRarity, string> = {
  comum: "#cbd5e1", incomum: "#4ade80", raro: "#60a5fa", epico: "#c084fc", lendario: "#fbbf24",
};
export const SLOT_LABEL: Record<ItemSlot, string> = {
  weapon: "Arma", helmet: "Capacete", armor: "Armadura",
};

export function starterEquipment(): SaveState["equipment"] {
  return {
    weapon: { id: "inicial-espada-exilio", baseId: "espada-exilio", slot: "weapon", name: "Espada do Exílio", rarity: "comum", level: 1, damage: 0, defense: 0, hp: 0, crit: 0 },
    helmet: { id: "inicial-capuz-exilio", baseId: "capuz-exilio", slot: "helmet", name: "Capuz do Exílio", rarity: "comum", level: 1, damage: 0, defense: 0, hp: 0, crit: 0 },
    armor: { id: "inicial-armadura-viagem", baseId: "armadura-viagem", slot: "armor", name: "Armadura de Viagem", rarity: "comum", level: 1, damage: 0, defense: 0, hp: 0, crit: 0 },
  };
}

interface ItemBase {
  baseId: string;
  slot: ItemSlot;
  name: string;
  damage: number;
  defense: number;
  hp: number;
  crit: number;
  weight: number;
}

// Bases variadas: cada drop combina base + raridade + nível do mob +
// prefixo/sufixo, então duas peças do mesmo tipo raramente são iguais.
export const ITEM_BASES: ItemBase[] = [
  { baseId: "espada-curta", slot: "weapon", name: "Espada Curta", damage: 3, defense: 0, hp: 0, crit: 1, weight: 10 },
  { baseId: "espada-longa", slot: "weapon", name: "Espada Longa", damage: 5, defense: 0, hp: 0, crit: 1, weight: 9 },
  { baseId: "adaga-ossos", slot: "weapon", name: "Adaga de Ossos", damage: 3, defense: 0, hp: 0, crit: 5, weight: 8 },
  { baseId: "machado-guerra", slot: "weapon", name: "Machado de Guerra", damage: 7, defense: 0, hp: 4, crit: 0, weight: 7 },
  { baseId: "maca-ferro", slot: "weapon", name: "Maça de Ferro Negro", damage: 6, defense: 1, hp: 6, crit: 0, weight: 7 },
  { baseId: "lanca-exilado", slot: "weapon", name: "Lança do Exilado", damage: 6, defense: 0, hp: 0, crit: 3, weight: 7 },
  { baseId: "foice-cinzas", slot: "weapon", name: "Foice das Cinzas", damage: 8, defense: 0, hp: 0, crit: 4, weight: 5 },
  { baseId: "martelo-sino", slot: "weapon", name: "Martelo de Sino", damage: 9, defense: 1, hp: 10, crit: 0, weight: 5 },
  { baseId: "lamina-eclipse", slot: "weapon", name: "Lâmina do Eclipse", damage: 11, defense: 0, hp: 0, crit: 5, weight: 3 },
  { baseId: "espada-aurora", slot: "weapon", name: "Espada da Aurora", damage: 12, defense: 1, hp: 12, crit: 3, weight: 2 },
  { baseId: "cajado-ossos", slot: "weapon", name: "Cajado de Ossos", damage: 6, defense: 0, hp: 4, crit: 4, weight: 6 },
  { baseId: "cajado-eclipse", slot: "weapon", name: "Cajado do Eclipse", damage: 10, defense: 0, hp: 8, crit: 6, weight: 3 },
  { baseId: "cajado-aurora", slot: "weapon", name: "Cajado da Aurora", damage: 12, defense: 1, hp: 14, crit: 5, weight: 2 },
  { baseId: "capuz-couro", slot: "helmet", name: "Capuz de Couro", damage: 0, defense: 1, hp: 6, crit: 1, weight: 10 },
  { baseId: "elmo-ferro", slot: "helmet", name: "Elmo de Ferro", damage: 0, defense: 2, hp: 10, crit: 0, weight: 9 },
  { baseId: "mascara-cultista", slot: "helmet", name: "Máscara do Cultista", damage: 1, defense: 1, hp: 4, crit: 3, weight: 7 },
  { baseId: "capacete-placas", slot: "helmet", name: "Capacete de Placas", damage: 0, defense: 3, hp: 14, crit: 0, weight: 7 },
  { baseId: "coroa-cinzas", slot: "helmet", name: "Coroa de Cinzas", damage: 2, defense: 2, hp: 12, crit: 3, weight: 4 },
  { baseId: "elmo-cavaleiro", slot: "helmet", name: "Elmo do Cavaleiro Caído", damage: 1, defense: 4, hp: 18, crit: 1, weight: 4 },
  { baseId: "diadema-aurora", slot: "helmet", name: "Diadema da Aurora", damage: 3, defense: 3, hp: 16, crit: 4, weight: 2 },
  { baseId: "armadura-couro", slot: "armor", name: "Armadura de Couro", damage: 0, defense: 2, hp: 12, crit: 1, weight: 10 },
  { baseId: "cota-malha", slot: "armor", name: "Cota de Malha", damage: 0, defense: 4, hp: 18, crit: 0, weight: 9 },
  { baseId: "manto-sombras", slot: "armor", name: "Manto das Sombras", damage: 2, defense: 3, hp: 14, crit: 4, weight: 7 },
  { baseId: "placas-negras", slot: "armor", name: "Placas Negras", damage: 0, defense: 6, hp: 26, crit: 0, weight: 7 },
  { baseId: "armadura-osso", slot: "armor", name: "Armadura de Ossos", damage: 2, defense: 5, hp: 22, crit: 2, weight: 5 },
  { baseId: "couraca-eclipse", slot: "armor", name: "Couraça do Eclipse", damage: 3, defense: 7, hp: 30, crit: 3, weight: 4 },
  { baseId: "armadura-aurora", slot: "armor", name: "Armadura da Aurora", damage: 3, defense: 8, hp: 38, crit: 2, weight: 2 },
];

const ITEM_PREFIX = ["", "", "Reforjada", "Sombria", "Antiga", "Do Eclipse", "Da Aurora", "Enferrujada", "Sagrada", "Amaldiçoada"];
const ITEM_SUFFIX = ["", "", "do Exílio", "das Cinzas", "do Carrasco", "da Vigília", "do Eclipse", "de Valdris", "do Sem-Nome"];

export function rollItem(random: () => number, mobLevel: number, guaranteedRarity?: ItemRarity): Item {
  const totalWeight = ITEM_BASES.reduce((sum, base) => sum + base.weight, 0);
  let pick = random() * totalWeight;
  let base = ITEM_BASES[0] as ItemBase;
  for (const candidate of ITEM_BASES) {
    pick -= candidate.weight;
    if (pick <= 0) { base = candidate; break; }
  }
  const roll = random();
  const rarity: ItemRarity = guaranteedRarity
    ?? (roll < 0.015 ? "lendario" : roll < 0.07 ? "epico" : roll < 0.22 ? "raro" : roll < 0.52 ? "incomum" : "comum");
  const rarityMult = { comum: 1, incomum: 1.35, raro: 1.8, epico: 2.5, lendario: 3.6 }[rarity];
  const level = Math.max(1, Math.round(mobLevel + (random() * 2 - 0.5)));
  const scale = rarityMult * (0.75 + level * 0.16) * (0.85 + random() * 0.35);
  const prefix = rarity === "comum" ? "" : (ITEM_PREFIX[Math.floor(random() * ITEM_PREFIX.length)] ?? "");
  const suffix = rarity === "epico" || rarity === "lendario"
    ? (ITEM_SUFFIX[Math.floor(random() * ITEM_SUFFIX.length)] ?? "")
    : "";
  const name = [prefix, base.name, suffix].filter(Boolean).join(" ").slice(0, 80);
  const id = `item-${Math.floor(random() * 0xffffffff).toString(36)}-${Math.floor(random() * 0xffff).toString(36)}`;
  return {
    id,
    baseId: base.baseId,
    slot: base.slot,
    name,
    rarity,
    level,
    damage: Math.max(0, Math.round(base.damage * scale)),
    defense: Math.max(0, Math.round(base.defense * scale)),
    hp: Math.max(0, Math.round(base.hp * scale)),
    crit: Math.max(0, Math.round(base.crit * Math.sqrt(scale))),
  };
}

/** Poder resumido p/ comparar peças do mesmo slot (dano pesa na arma,
 *  defesa/vida pesam na armadura/capacete). */
export function itemPower(item: Item): number {
  return item.damage * 3 + item.defense * 5 + item.hp * 0.45 + item.crit * 1.6;
}

export function itemMainStat(item: Item): string {
  if (item.slot === "weapon") return `Dano +${item.damage}`;
  return `Defesa +${item.defense}%`;
}

export function itemStatLine(item: Item): string {
  const parts: string[] = [];
  if (item.damage > 0) parts.push(`Dano +${item.damage}`);
  if (item.defense > 0) parts.push(`Def +${item.defense}%`);
  if (item.hp > 0) parts.push(`Vida +${item.hp}`);
  if (item.crit > 0) parts.push(`Crít +${item.crit}%`);
  return parts.join(" · ") || "Sem bônus";
}

export function itemSellValue(item: Item): number {
  const rarityValue = { comum: 8, incomum: 18, raro: 42, epico: 95, lendario: 220 }[item.rarity];
  return Math.round(rarityValue + itemPower(item) * 1.2 + item.level * 3);
}


// ---- Tipos de arma: cada um muda ataque, especial e ritmo -------------
// Referência de leitura (PoE/Diablo): silhueta, cor e nome do golpe dizem
// o que a arma faz antes do primeiro clique. Tudo original, sem assets.
export type WeaponKind = "espada" | "adaga" | "machado" | "maca" | "lanca" | "foice" | "martelo" | "cajado";
export interface WeaponStyle {
  kind: WeaponKind;
  label: string;
  attackName: string;
  specialName: string;
  description: string;
  color: string;
  reach: number; // alcance do golpe (unidades do mapa)
  arc: number; // abertura do arco (rad)
  swingTime: number; // duração da animação do golpe (s)
  cooldown: number; // tempo entre golpes (s)
  damageMult: number;
  knock: number;
  lunge: number;
  critBonus: number; // fração extra de crítico
  moveSlow: number; // velocidade enquanto ataca (fração)
  projectile: boolean;
  specialRadius: number;
  specialMult: number;
}
export const WEAPON_STYLES: Record<WeaponKind, WeaponStyle> = {
  espada: { kind: "espada", label: "Espada", attackName: "Cortes do Exílio", specialName: "Giro do Eclipse", description: "Arco equilibrado de três cortes. O especial gira e acerta tudo ao redor.", color: "#f3d97b", reach: 108, arc: 1.9, swingTime: 0.26, cooldown: 0.34, damageMult: 1, knock: 185, lunge: 225, critBonus: 0, moveSlow: 0.86, projectile: false, specialRadius: 185, specialMult: 1 },
  adaga: { kind: "adaga", label: "Adaga", attackName: "Farpas Rápidas", specialName: "Dança das Sombras", description: "Golpes curtíssimos e velozes com muito crítico. O especial some e surge atrás do alvo.", color: "#7dd3fc", reach: 82, arc: 1.25, swingTime: 0.16, cooldown: 0.2, damageMult: 0.82, knock: 90, lunge: 285, critBonus: 0.14, moveSlow: 0.96, projectile: false, specialRadius: 120, specialMult: 1.55 },
  machado: { kind: "machado", label: "Machado", attackName: "Talhos Pesados", specialName: "Terremoto de Cinzas", description: "Arco enorme e lento que empurra a multidão. O especial racha o chão em área.", color: "#fb923c", reach: 122, arc: 2.5, swingTime: 0.38, cooldown: 0.52, damageMult: 1.28, knock: 330, lunge: 150, critBonus: 0, moveSlow: 0.68, projectile: false, specialRadius: 238, specialMult: 1.35 },
  maca: { kind: "maca", label: "Maça", attackName: "Pancadas do Sino", specialName: "Julgamento", description: "Impacto que joga o mob longe e atrasa o próximo ataque dele. Especial atordoa em área.", color: "#d6c9a8", reach: 102, arc: 1.7, swingTime: 0.32, cooldown: 0.44, damageMult: 1.14, knock: 430, lunge: 165, critBonus: 0.02, moveSlow: 0.76, projectile: false, specialRadius: 205, specialMult: 1.15 },
  lanca: { kind: "lanca", label: "Lança", attackName: "Estocadas Longas", specialName: "Chuva de Lanças", description: "Alcance longo e arco estreito: fura a fileira. O especial perfura em linha reta.", color: "#a7f3d0", reach: 158, arc: 0.95, swingTime: 0.27, cooldown: 0.36, damageMult: 1.08, knock: 210, lunge: 320, critBonus: 0.05, moveSlow: 0.84, projectile: false, specialRadius: 430, specialMult: 1.3 },
  foice: { kind: "foice", label: "Foice", attackName: "Colheita Ampla", specialName: "Colheita do Eclipse", description: "Arco larguíssimo que colhe energia e vida. O especial ceifa ao redor e cura Kael.", color: "#c084fc", reach: 132, arc: 2.9, swingTime: 0.34, cooldown: 0.46, damageMult: 1.12, knock: 190, lunge: 175, critBonus: 0.07, moveSlow: 0.78, projectile: false, specialRadius: 228, specialMult: 1.2 },
  martelo: { kind: "martelo", label: "Martelo", attackName: "Badaladas", specialName: "Sino do Juízo", description: "O golpe mais lento e pesado: treme a tela. O especial é uma onda que atordoa.", color: "#fbbf24", reach: 114, arc: 2.1, swingTime: 0.44, cooldown: 0.6, damageMult: 1.42, knock: 480, lunge: 130, critBonus: 0, moveSlow: 0.62, projectile: false, specialRadius: 222, specialMult: 1.45 },
  cajado: { kind: "cajado", label: "Cajado", attackName: "Setas do Eclipse", specialName: "Nova do Eclipse", description: "Dispara projéteis arcanos de longe. O especial explode em nova de projéteis.", color: "#a78bfa", reach: 460, arc: 0.5, swingTime: 0.3, cooldown: 0.42, damageMult: 1.05, knock: 120, lunge: 40, critBonus: 0.06, moveSlow: 0.82, projectile: true, specialRadius: 210, specialMult: 1.25 },
};
export function weaponKindFor(item: Item | null | undefined): WeaponKind {
  const base = item?.baseId ?? "";
  if (base.startsWith("adaga")) return "adaga";
  if (base.startsWith("machado")) return "machado";
  if (base.startsWith("maca")) return "maca";
  if (base.startsWith("lanca")) return "lanca";
  if (base.startsWith("foice")) return "foice";
  if (base.startsWith("martelo")) return "martelo";
  if (base.startsWith("cajado")) return "cajado";
  return "espada";
}
export function weaponStyleFor(item: Item | null | undefined): WeaponStyle {
  return WEAPON_STYLES[weaponKindFor(item)];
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
  weapon: WeaponStyle;
}

export function computeStats(save: SaveState): Stats {
  const u = save.upgrades;
  const get = (id: string) => u[id] ?? 0;
  const eq = save.equipment;
  const gearDamage = (eq.weapon?.damage ?? 0) + (eq.helmet?.damage ?? 0) + (eq.armor?.damage ?? 0);
  const gearHp = (eq.weapon?.hp ?? 0) + (eq.helmet?.hp ?? 0) + (eq.armor?.hp ?? 0);
  const gearDefense = (eq.weapon?.defense ?? 0) + (eq.helmet?.defense ?? 0) + (eq.armor?.defense ?? 0);
  const gearCrit = (eq.weapon?.crit ?? 0) + (eq.helmet?.crit ?? 0) + (eq.armor?.crit ?? 0);
  let maxHp = 130 + (save.level - 1) * 12 + get("vida") * 30 + gearHp;
  const weapon = weaponStyleFor(eq.weapon);
  let damage = ((17 + gearDamage) * Math.pow(1.18, get("dano")) + (save.level - 1) * 1.6) * weapon.damageMult;
  let armor = Math.min(0.62, get("armadura") * 0.12 + gearDefense / 100);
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
    speed: 292 * Math.pow(1.1, get("velocidade")),
    dashCooldown: 0.85 * Math.pow(0.72, get("dash")),
    specialDamage: 46 * Math.pow(1.35, get("especial")) * (damage / 17) * weapon.specialMult,
    critChance: 0.05 + gearCrit / 100 + weapon.critBonus + get("critico") * 0.13 + (save.choices.prisioneiro === "deixar" ? 0.1 : 0),
    energyRegen: 13 + get("energia") * 6,
    potionHeal: 55 + get("pocao") * 30,
    armor,
    comboWindow: 2.6 + get("combo") * 1.2,
    weapon,
  };
}

export function xpForNext(level: number): number {
  return Math.round(55 * Math.pow(1.45, level - 1));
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
    text: "Kael desperta na praça da vila em ruínas com o sino rachado tocando sozinho. Moradores atravessam a névoa, guardas vigiam o portão — e, lá fora, cultistas do Eclipse já rondam a saída leste.",
  },
  {
    speaker: "Kael",
    text: "Marta ainda vive. Se alguém sabe o caminho da Chave de Osso, é a ferreira. Primeiro ela. Depois, o cemitério. Depois, Malachar.",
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

// Curva de dificuldade legível: nível recomendado por região (banner/HUD).
// A força real dos spawns em world.ts segue a mesma escada, sem parede:
// dá para entrar antes, mas o jogo avisa o tamanho do risco.
export const REGION_LEVELS: Record<string, string> = {
  "Vila em Ruínas": "Nv. 1–2",
  "Cemitério dos Sem-Nome": "Nv. 2–4",
  "Floresta Morta": "Nv. 3–5",
  "Catedral do Eclipse": "Nv. 5–7",
  "Charco das Lamentações": "Nv. 5–7",
  "Planalto dos Exilados": "Nv. 5–7",
  "Coroa Boreal": "Nv. 6–8",
  "Ermos do Leste": "Nv. 7–9",
  "Costa das Cinzas": "Nv. 7–9",
  "Terras do Crepúsculo": "Nv. 8–10",
};

export const DEFEAT_LINES = [
  "A noite de Valdris não perdoa. Mas Kael já caiu antes — e sempre se levantou.",
  "As cinzas guardam quem luta por alguém. Levante-se, cavaleiro.",
  "Liora ainda dorme. E você ainda respira. De novo.",
];
