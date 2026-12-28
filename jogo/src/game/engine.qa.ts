import { newSave } from "./data";
import { Game } from "./engine";
import { REGIONS, regionAt, WORLD_H, WORLD_W } from "./world";

export interface QaCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface QaReport {
  passed: boolean;
  total: number;
  failures: number;
  checks: QaCheck[];
}

/** Smoke tests determinísticos do motor, executáveis no console do navegador. */
export function runEngineQaSuite(): QaReport {
  const checks: QaCheck[] = [];
  const check = (name: string, run: () => string) => {
    try {
      checks.push({ name, passed: true, detail: run() });
    } catch (error) {
      checks.push({
        name,
        passed: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const assert: (condition: unknown, message: string) => void = (condition, message) => {
    if (!condition) throw new Error(message);
  };

  check("Movimentação altera a posição", () => {
    const game = new Game(newSave(), () => undefined);
    const before = game.snapshot();
    game.setMove(0, 1);
    for (let i = 0; i < 30; i++) game.update(1 / 60);
    const after = game.snapshot();
    assert(Number.isFinite(after.x) && Number.isFinite(after.y), "posição não finita");
    assert(Math.hypot(after.x - before.x, after.y - before.y) > 1, "jogador não se moveu");
    return `deslocamento ${Math.round(Math.hypot(after.x - before.x, after.y - before.y))} unidades`;
  });

  check("Pausa congela a simulação", () => {
    const game = new Game(newSave(), () => undefined);
    const before = game.snapshot();
    game.paused = true;
    game.setMove(1, 0);
    for (let i = 0; i < 10; i++) game.update(1 / 60);
    const after = game.snapshot();
    assert(after.x === before.x && after.y === before.y, "posição mudou durante a pausa");
    return "posição preservada durante 10 passos";
  });

  check("Poção consome carga e restaura vida", () => {
    const game = new Game(newSave(), () => undefined);
    game.hp = 20;
    game.queuePotion();
    game.update(1 / 60);
    assert(game.hp > 20, "poção não restaurou vida");
    assert(game.save.potions === 1, "carga da poção não foi consumida corretamente");
    return `vida ${Math.round(game.hp)}, poções restantes ${game.save.potions}`;
  });

  check("Especial consome energia e causa dano", () => {
    const game = new Game(newSave(), () => undefined);
    const target = game.enemies[0];
    if (!target) throw new Error("nenhum inimigo disponível para o teste");
    target.x = game.px + 70;
    target.y = game.py;
    target.homeX = target.x;
    target.homeY = target.y;
    target.speed = 0;
    target.state = "idle";
    target.timer = 100;
    const hpBefore = target.hp;
    game.energy = 100;
    game.queueSpecial();
    game.update(1 / 60);
    assert(game.energy < 100, "energia não foi consumida");
    assert(target.hp < hpBefore, "especial não atingiu o alvo de teste");
    return `dano aplicado: ${Math.round(hpBefore - target.hp)}`;
  });

  check("Limites do mundo permanecem válidos", () => {
    const game = new Game(newSave(), () => undefined);
    game.setMove(1, 1);
    for (let i = 0; i < 600; i++) game.update(1 / 60);
    const state = game.snapshot();
    assert(state.x >= 60 && state.x <= WORLD_W - 60, `X fora do mundo: ${state.x}`);
    assert(state.y >= 60 && state.y <= WORLD_H - 60, `Y fora do mundo: ${state.y}`);
    return `posição final ${Math.round(state.x)}, ${Math.round(state.y)}`;
  });

  check("Simulação é determinística para o mesmo save", () => {
    const a = new Game(newSave(), () => undefined);
    const b = new Game(newSave(), () => undefined);
    a.setMove(0.7, 0.3);
    b.setMove(0.7, 0.3);
    for (let i = 0; i < 90; i++) {
      a.update(1 / 60);
      b.update(1 / 60);
    }
    const sa = a.snapshot();
    const sb = b.snapshot();
    assert(sa.x === sb.x && sa.y === sb.y, "posições divergiram");
    assert(a.enemies.length === b.enemies.length, "quantidade de inimigos divergiu");
    for (let i = 0; i < a.enemies.length; i++) {
      const enemyA = a.enemies[i];
      const enemyB = b.enemies[i];
      if (!enemyA || !enemyB) throw new Error(`inimigo ${i} ausente`);
      assert(enemyA.x === enemyB.x && enemyA.y === enemyB.y, `inimigo ${i} divergiu`);
    }
    return "jogador e inimigos reproduziram o mesmo estado";
  });


  check("Ataque básico causa dano e inicia combo", () => {
    const game = new Game(newSave(), () => undefined);
    const target = game.enemies.find((enemy) => enemy.kind !== "chefao");
    if (!target) throw new Error("nenhum inimigo comum disponível");
    target.x = game.px + 68;
    target.y = game.py;
    target.homeX = target.x;
    target.homeY = target.y;
    target.speed = 0;
    target.state = "idle";
    target.timer = 100;
    const before = target.hp;
    game.queueAttack();
    for (let i = 0; i < 12; i++) game.update(1 / 60);
    assert(target.hp < before, "ataque não atingiu o inimigo próximo");
    assert(game.combo > 0, "combo não foi contabilizado");
    return `dano ${Math.round(before - target.hp)}, combo x${game.combo}`;
  });

  check("Dash desloca e concede invulnerabilidade", () => {
    const game = new Game(newSave(), () => undefined);
    const before = game.snapshot();
    game.setMove(1, 0);
    game.queueDash();
    game.update(1 / 60);
    const after = game.snapshot();
    assert(after.x > before.x + 5, "dash não deslocou o jogador");
    assert(game.viewState().iframes > 0, "dash não concedeu frames de invulnerabilidade");
    assert(!after.dashReady, "recarga do dash não foi iniciada");
    return `deslocamento inicial ${Math.round(after.x - before.x)} unidades`;
  });

  check("Poção não é desperdiçada com vida cheia", () => {
    const game = new Game(newSave(), () => undefined);
    const before = game.save.potions;
    game.hp = game.stats.maxHp;
    game.queuePotion();
    game.update(1 / 60);
    assert(game.save.potions === before, "poção foi consumida sem necessidade");
    assert(game.hp === game.stats.maxHp, "vida excedeu o máximo");
    return `${before} poção(ões) preservada(s)`;
  });

  check("Ressurgimento restaura estado essencial", () => {
    const game = new Game(newSave(), () => undefined);
    game.hp = 0;
    game.dead = true;
    game.setMove(1, 1);
    game.respawn(650, 2200);
    assert(!game.dead, "jogador continuou morto");
    assert(game.hp === game.stats.maxHp, "vida não foi restaurada");
    assert(game.energy === 60, "energia não foi restaurada");
    assert(game.moveX === 0 && game.moveY === 0, "movimento antigo permaneceu ativo");
    return "vida, energia e controles restaurados";
  });

  check("Regiões cobrem todo o mapa", () => {
    for (let y = 0; y < WORLD_H; y += 173) {
      for (let x = 0; x < WORLD_W; x += 197) {
        assert(REGIONS.includes(regionAt(x, y)), `região inválida em ${x}, ${y}`);
      }
    }
    assert(REGIONS.length === 10, `esperadas 10 regiões, encontradas ${REGIONS.length}`);
    return "grade de amostragem coberta pelas 10 regiões";
  });

  check("Consultas de região fora do mapa são limitadas à borda", () => {
    assert(regionAt(-100, 500).id === regionAt(0, 500).id, "limite oeste inconsistente");
    assert(regionAt(WORLD_W + 100, 500).id === regionAt(WORLD_W - 1, 500).id, "limite leste inconsistente");
    assert(regionAt(500, -100).id === regionAt(500, 0).id, "limite norte inconsistente");
    assert(regionAt(500, WORLD_H + 100).id === regionAt(500, WORLD_H - 1).id, "limite sul inconsistente");
    assert(regionAt(Number.NaN, 500).id === regionAt(0, 500).id, "NaN não foi normalizado");
    return "bordas e entradas não finitas tratadas";
  });

  const failures = checks.filter((item) => !item.passed).length;
  return { passed: failures === 0, total: checks.length, failures, checks };
}
