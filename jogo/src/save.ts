// Save da versão web standalone: mesmo formato do Space, guardado no
// localStorage do navegador (sem servidor). Trocar este arquivo por chamadas
// a uma API é o único passo para sincronizar o progresso entre aparelhos.

export interface SaveState {
  version: 1;
  stage: "intro" | "falar-marta" | "chave" | "floresta" | "portao" | "chefao" | "vitoria";
  x: number;
  y: number;
  level: number;
  xp: number;
  gold: number;
  potions: number;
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

interface StoredSave {
  save: SaveState;
  updatedAt: string;
}

function read(): StoredSave | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSave;
    if (!parsed || typeof parsed !== "object" || !parsed.save || parsed.save.version !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export const api = {
  async getSave(_args: Record<string, never>): Promise<{ save: SaveState | null; updatedAt: string | null }> {
    const stored = read();
    return stored ? { save: stored.save, updatedAt: stored.updatedAt } : { save: null, updatedAt: null };
  },
  async saveProgress(args: { state: SaveState }): Promise<{ ok: true; updatedAt: string }> {
    const updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(KEY, JSON.stringify({ save: args.state, updatedAt } satisfies StoredSave));
    } catch {
      // localStorage cheio/bloqueado: o jogo continua, só não persiste.
    }
    return { ok: true, updatedAt };
  },
  async resetSave(_args: Record<string, never>): Promise<{ ok: true }> {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // idem
    }
    return { ok: true };
  },
};
