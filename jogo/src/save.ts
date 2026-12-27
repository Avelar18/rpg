// Persistência local resiliente. O formato versionado é compatível com os saves existentes.
import { WORLD_W, WORLD_H } from "./game/world";
export interface SaveState {
  version: 1;
  stage: "intro" | "falar-marta" | "chave" | "floresta" | "portao" | "chefao" | "vitoria";
  x: number;
  y: number;
  level: number;
  xp: number;
  gold: number;
  potions: number;
  materials: { madeira: number; pedra: number; essencia: number };
  upgrades: Record<string, number>;
  choices: {
    altar?: "sangue" | "misericordia";
    marta?: "lamina" | "armadura";
    prisioneiro?: "libertar" | "deixar";
  };
  chests: string[];
  hasKey: boolean;
  gateOpen: boolean;
  kills: number;
  deaths: number;
}

const KEY = "cinzas-de-valdris-save-v1";
const MAX_STORAGE_LENGTH = 256_000;
const STAGES = new Set<SaveState["stage"]>([
  "intro", "falar-marta", "chave", "floresta", "portao", "chefao", "vitoria",
]);

interface StoredSave {
  save: SaveState;
  updatedAt: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function finite(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function normalizeSave(value: unknown): SaveState | null {
  if (!isRecord(value) || value.version !== 1 || !STAGES.has(value.stage as SaveState["stage"])) return null;
  if (!isRecord(value.choices) || !isRecord(value.upgrades)) return null;
  if (!Array.isArray(value.chests)) return null;

  const choices: SaveState["choices"] = {};
  if (value.choices.altar === "sangue" || value.choices.altar === "misericordia") choices.altar = value.choices.altar;
  if (value.choices.marta === "lamina" || value.choices.marta === "armadura") choices.marta = value.choices.marta;
  if (value.choices.prisioneiro === "libertar" || value.choices.prisioneiro === "deixar") choices.prisioneiro = value.choices.prisioneiro;

  const upgrades: Record<string, number> = {};
  for (const [key, amount] of Object.entries(value.upgrades).slice(0, 32)) {
    if (/^[a-zA-Z0-9_-]{1,48}$/.test(key) && typeof amount === "number" && Number.isFinite(amount)) {
      upgrades[key] = Math.max(0, Math.min(99, Math.floor(amount)));
    }
  }

  const chests = [...new Set(value.chests.filter((id): id is string =>
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id),
  ))].slice(0, 100);

  return {
    version: 1,
    stage: value.stage as SaveState["stage"],
    x: finite(value.x, 1800, 60, WORLD_W - 60),
    y: finite(value.y, 1300, 60, WORLD_H - 60),
    level: Math.floor(finite(value.level, 1, 1, 99)),
    xp: Math.floor(finite(value.xp, 0, 0, 10_000_000)),
    gold: Math.floor(finite(value.gold, 0, 0, 10_000_000)),
    potions: Math.floor(finite(value.potions, 0, 0, 20)),
    materials: {
      madeira: isRecord(value.materials) ? Math.floor(finite(value.materials.madeira, 0, 0, 9999)) : 0,
      pedra: isRecord(value.materials) ? Math.floor(finite(value.materials.pedra, 0, 0, 9999)) : 0,
      essencia: isRecord(value.materials) ? Math.floor(finite(value.materials.essencia, 0, 0, 9999)) : 0,
    },
    upgrades,
    choices,
    chests,
    hasKey: value.hasKey === true,
    gateOpen: value.gateOpen === true,
    kills: Math.floor(finite(value.kills, 0, 0, 1_000_000)),
    deaths: Math.floor(finite(value.deaths, 0, 0, 1_000_000)),
  };
}

function read(): StoredSave | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw || raw.length > MAX_STORAGE_LENGTH) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const save = normalizeSave(parsed.save);
    if (!save) return null;
    const updatedAt = typeof parsed.updatedAt === "string" && !Number.isNaN(Date.parse(parsed.updatedAt))
      ? parsed.updatedAt
      : new Date(0).toISOString();
    return { save, updatedAt };
  } catch {
    // Storage indisponível, JSON inválido ou acesso bloqueado pelo navegador.
    return null;
  }
}

export const api = {
  async getSave(_args: Record<string, never>): Promise<{ save: SaveState | null; updatedAt: string | null }> {
    const stored = read();
    return stored ? { save: stored.save, updatedAt: stored.updatedAt } : { save: null, updatedAt: null };
  },

  async saveProgress(args: { state: SaveState }): Promise<{ ok: boolean; updatedAt: string }> {
    const updatedAt = new Date().toISOString();
    const save = normalizeSave(args.state);
    if (!save) return { ok: false, updatedAt };
    try {
      const serialized = JSON.stringify({ save, updatedAt } satisfies StoredSave);
      if (serialized.length > MAX_STORAGE_LENGTH) return { ok: false, updatedAt };
      localStorage.setItem(KEY, serialized);
      return { ok: true, updatedAt };
    } catch {
      // Não interrompe a partida se o navegador bloquear ou lotar o armazenamento.
      return { ok: false, updatedAt };
    }
  },

  async resetSave(_args: Record<string, never>): Promise<{ ok: boolean }> {
    try {
      localStorage.removeItem(KEY);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },
};
