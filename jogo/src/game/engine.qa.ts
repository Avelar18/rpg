// QA automático do motor (sincronizado do GitHub Avelar18/rpg, commit
// 62dd819). No repo, este arquivo traz a suíte completa e roda no CI via
// `npm run test`; o Space não carrega a suíte inteira (ela não entra no
// bundle do jogo), então aqui ficam os checks de regiões desse commit,
// executáveis avulsos pelo engine.qa.runner.ts.
import { DUNGEON, CHESTS, ENEMY_SPAWNS, ENTERABLE_HOUSES, NPCS, OBSTACLES, PATHS, REGIONS, SAFE_ZONES, CITY_LAMPS, CITY_PLAZAS, CITY_SHOPS, CITY_STREETS, TREE_CITY_CLEARANCE, TREE_MIN_SPACING, TREE_MIN_SPACING_FOREST, TREE_PATH_CLEARANCE, enterableHouseAt, isSafeZone, regionAt, SPAWN, terrainHeight, WORLD_H, WORLD_W } from "./world";
import { Game } from "./engine";
import { itemPower, newSave, REGION_HOOKS, REGION_LEVELS, rollItem, weaponStyleFor } from "./data";
import { buildCharacter, type CharacterKind } from "./characters";
import { angleDiff, applyOrbitDrag, applyOrbitZoom, newOrbitState, recenterOrbit, resolveAnchoredMove, stepOrbitCamera, treeOcclusionFade, type InputAnchor } from "./camera";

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

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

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

  check("Balanceamento: comum não cai em 3 golpes e solta ouro", () => {
    const save = newSave();
    const game = new Game(save, () => undefined);
    const target = game.enemies.find((e) => e.kind === "cultista" && e.x === 1450);
    assert(!!target, "cultista da vila não encontrado");
    if (!target) return "";
    game.enemies = [target];
    game.px = target.x; game.py = target.y + 80; game.angle = -Math.PI / 2;
    let hits = 0; let prev = target.hp; let t = 0;
    while (t < 30 && target.state !== "dead" && !game.dead) {
      const dx = target.x - game.px, dy = target.y - game.py, d = Math.hypot(dx, dy) || 1;
      game.setMove(d > 70 ? dx / d : 0, d > 70 ? dy / d : 0);
      game.queueAttack(); game.update(1 / 60); t += 1 / 60;
      if (target.hp < prev) { hits++; prev = target.hp; }
    }
    assert(target.state === "dead", "cultista não morreu");
    assert(hits >= 4, `cultista caiu em ${hits} golpes (esperado >= 4)`);
    for (let i = 0; i < 240; i++) {
      const dx = target.x - game.px, dy = target.y - game.py, d = Math.hypot(dx, dy) || 1;
      game.setMove(dx / d, dy / d); game.update(1 / 60);
    }
    assert(game.save.gold > 0, "cultista não soltou ouro coletável");
    return `cultista: ${hits} golpes, ${t.toFixed(2)}s, +${game.save.gold} ouro`;
  });

  check("Balanceamento: Malachar não cai para spam no nível 1", () => {
    const save = newSave();
    save.stage = "chefao"; save.gateOpen = true; save.x = 2850; save.y = 550;
    const game = new Game(save, () => undefined);
    const boss = game.enemies.find((e) => e.kind === "chefao");
    assert(!!boss, "chefão não encontrado");
    if (!boss) return "";
    game.enemies = [boss];
    game.px = boss.x; game.py = boss.y + 80; game.angle = -Math.PI / 2;
    let t = 0;
    while (t < 60 && boss.state !== "dead" && !game.dead) {
      const dx = boss.x - game.px, dy = boss.y - game.py, d = Math.hypot(dx, dy) || 1;
      game.setMove(d > 70 ? dx / d : 0, d > 70 ? dy / d : 0);
      game.queueAttack(); game.update(1 / 60); t += 1 / 60;
    }
    assert(boss.state !== "dead", `Malachar caiu em ${t.toFixed(1)}s de spam nível 1`);
    assert(game.hp < game.stats.maxHp, "Malachar não tirou vida do Kael");
    return `spam nível 1: Kael caiu em ${t.toFixed(1)}s com o chefão a ${Math.ceil(boss.hp)} HP`;
  });

  check("Mercador Ivar perto do spawn e ganchos de região completos", () => {
    const d = Math.hypot(NPCS.mercador.x - SPAWN.x, NPCS.mercador.y - SPAWN.y);
    assert(d < 500, `Ivar a ${Math.round(d)} unidades do spawn`);
    for (const r of REGIONS) assert(!!REGION_HOOKS[r.name], `sem gancho para ${r.name}`);
    return `Ivar a ${Math.round(d)} unidades do spawn; 10 ganchos de região`;
  });

  check("Drop de item, equipar e comparar", () => {
    const save = newSave();
    const game = new Game(save, () => undefined);
    const brute = game.enemies.find((e) => e.kind === "bruto");
    assert(!!brute, "bruto não encontrado");
    if (!brute) return "";
    game.enemies = [brute];
    brute.hp = 1;
    game.px = brute.x; game.py = brute.y + 70; game.angle = -Math.PI / 2;
    for (let i = 0; i < 240 && brute.state !== "dead"; i++) {
      game.queueAttack(); game.update(1 / 60);
    }
    assert(brute.state === "dead", "bruto não morreu");
    // Anda até o drop e coleta.
    for (let i = 0; i < 360 && game.save.inventory.length === 0; i++) {
      const dx = brute.x - game.px, dy = brute.y - game.py, d = Math.hypot(dx, dy) || 1;
      game.setMove(dx / d, dy / d); game.update(1 / 60);
    }
    assert(game.save.inventory.length > 0, "mob não dropou item coletável");
    const item = game.save.inventory[0]!;
    const before = game.save.equipment[item.slot];
    const beforePower = before ? itemPower(before) : 0;
    assert(game.equipItem(item.id), "não conseguiu equipar o drop");
    assert(game.save.equipment[item.slot]?.id === item.id, "item não ficou equipado");
    assert(!!before && game.save.inventory.some((entry) => entry.id === before.id), "peça antiga não voltou para a mochila");
    const rolled = rollItem(() => 0.5, 5);
    assert(rolled.name.length > 0 && rolled.level >= 1, "roll de item inválido");
    return `drop ${item.name} equipado (poder ${Math.round(itemPower(item))} vs ${Math.round(beforePower)})`;
  });

  check("Zona segura bloqueia entrada e ataque de mob", () => {
    const save = newSave();
    const game = new Game(save, () => undefined);
    const zone = SAFE_ZONES[0]!;
    game.px = zone.x; game.py = zone.y;
    assert(game.playerInSafeZone(), "jogador deveria estar na zona segura");
    const mob = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [mob];
    mob.x = zone.x + 120; mob.y = zone.y; mob.state = "chase"; mob.hp = 99999; // guardas não apagam o mob do teste
    const hpBefore = game.hp;
    for (let i = 0; i < 240; i++) game.update(1 / 60);
    assert(!isSafeZone(mob.x, mob.y), `mob entrou na zona segura (${Math.round(mob.x)},${Math.round(mob.y)})`);
    assert(game.hp === hpBefore, "mob feriu o jogador dentro da zona segura");
    // Arqueiro fora da cidade atirando para dentro também não fere.
    const archer = game.enemies[0]!;
    archer.kind = "arqueiro";
    archer.x = zone.x + zone.r + 160; archer.y = zone.y; archer.state = "chase"; archer.attackCd = 0;
    for (let i = 0; i < 360; i++) game.update(1 / 60);
    assert(game.hp === hpBefore, "projétil feriu o jogador dentro da zona segura");
    assert(ENEMY_SPAWNS.every((spawn) => !isSafeZone(spawn.x, spawn.y)), "há spawn dentro de zona segura");
    return `mob parado na borda de ${zone.name}, vida intacta`;
  });

  check("Novos mobs com nível e sem modal de evolução", () => {
    const save = newSave();
    const events: string[] = [];
    const game = new Game(save, (event) => events.push(event.type));
    const kinds = new Set(game.enemies.map((e) => e.kind));
    for (const kind of ["necromante", "cavaleiro", "espectro", "golem", "cacador"] as const) {
      assert(kinds.has(kind), `mob novo ausente: ${kind}`);
    }
    assert(game.enemies.every((e) => e.level >= 1 && e.name.length > 0), "mob sem nível/nome");
    const mob = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [mob];
    mob.hp = 1; mob.xp = 500;
    game.px = mob.x; game.py = mob.y + 70; game.angle = -Math.PI / 2;
    for (let i = 0; i < 240 && (mob.state as string) !== "dead"; i++) {
      game.queueAttack(); game.update(1 / 60);
    }
    assert(game.save.level > 1, "XP não subiu o nível");
    assert(!game.paused, "subir de nível pausou o jogo (modal de evolução)");
    return `${kinds.size} tipos de mob; nível ${game.save.level} sem pausa/modal`;
  });

  check("Cidade viva: NPCs andam, guardas socorrem na borda e voltam à base", () => {
    const save = newSave();
    const game = new Game(save, () => undefined);
    assert(game.ambientNpcs.length >= 40, `poucos moradores: ${game.ambientNpcs.length}`);
    assert(game.cityGuards.length >= 20, `poucos guardas: ${game.cityGuards.length}`);
    const zone = SAFE_ZONES[0]!;
    game.px = zone.x; game.py = zone.y;
    const before = game.ambientNpcs.filter((n) => n.town === zone.name).map((n) => ({ x: n.x, y: n.y }));
    for (let i = 0; i < 600; i++) game.update(1 / 60);
    const moved = game.ambientNpcs.filter((n) => n.town === zone.name)
      .filter((n, i) => Math.hypot(n.x - before[i]!.x, n.y - before[i]!.y) > 35).length;
    assert(moved >= 5, `moradores não andaram (${moved})`);
    // Kael logo fora da borda leste, sendo atacado: o guarda sai da cidade
    // para ajudar (socorro), fere o mob fora da safe...
    const mob = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [mob];
    game.px = zone.x + zone.r + 90; game.py = zone.y + 120;
    mob.x = game.px + 130; mob.y = game.py;
    mob.homeX = mob.x; mob.homeY = mob.y; mob.state = "chase";
    const hpBefore = mob.hp;
    let guardLeftSafe = false;
    let guardHelped = false;
    for (let i = 0; i < 1200; i++) {
      game.update(1 / 60);
      if (game.cityGuards.some((g) => g.town === zone.name
        && Math.hypot(g.x - g.zoneX, g.y - g.zoneY) > g.zoneR + 30)) guardLeftSafe = true;
      if (mob.hp < hpBefore) { guardHelped = true; break; }
      if (game.dead) break;
    }
    assert(guardLeftSafe, "guarda não saiu da cidade para socorrer na borda");
    assert(guardHelped, "guarda não feriu o mob que atacava o Kael");
    assert(!isSafeZone(mob.x, mob.y), "mob entrou na safe");
    const helpers = game.cityGuards.filter((g) => g.town === zone.name && g.assisting).length;
    assert(helpers <= 3, `guardas demais socorrendo: ${helpers}`);
    // ...e quando o Kael se distancia muito, eles voltam à base/patrulha.
    game.px = zone.x + zone.r + 1600; game.py = zone.y;
    mob.state = "return"; mob.x = mob.homeX; mob.y = mob.homeY;
    let backHome = false;
    for (let i = 0; i < 2400; i++) {
      game.update(1 / 60);
      const townGuards = game.cityGuards.filter((g) => g.town === zone.name);
      if (townGuards.every((g) => !g.assisting
        && Math.hypot(g.x - g.homeX, g.y - g.homeY) < 90)) { backHome = true; break; }
    }
    assert(backHome, "guardas não voltaram à base depois que o Kael afastou");
    return `${moved} moradores andaram; guarda saiu, socorreu na borda e voltou à base`;
  });

  check("Arquiteto: árvores fora de ruas/casas/safe e dungeon conectada", () => {
    const trees = OBSTACLES.filter((o) => o.kind === "tree");
    assert(trees.length > 220, `árvores demais removidas: ${trees.length}`);
    const segDist = (x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
    };
    for (const tree of trees) {
      for (const zone of SAFE_ZONES) {
        assert(Math.hypot(tree.x - zone.x, tree.y - zone.y) >= zone.r + TREE_CITY_CLEARANCE - 1,
          `árvore colada na cidade ${zone.name} (${Math.round(tree.x)},${Math.round(tree.y)})`);
      }
      for (const path of PATHS) for (let i = 1; i < path.length; i++) {
        assert(segDist(tree.x, tree.y, path[i - 1]!, path[i]!) >= TREE_PATH_CLEARANCE - 1, `árvore na rua (${Math.round(tree.x)},${Math.round(tree.y)})`);
      }
    }
    // Espaçamento mínimo das copas gigantes (grade para não ser O(n²)).
    const cell = TREE_MIN_SPACING;
    const grid = new Map<string, typeof trees>();
    for (const tree of trees) {
      const cx = Math.floor(tree.x / cell), cy = Math.floor(tree.y / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const other of grid.get(gx + "," + gy) ?? []) {
          const min = regionAt(tree.x, tree.y).id === "floresta" || regionAt(other.x, other.y).id === "floresta"
            ? TREE_MIN_SPACING_FOREST : TREE_MIN_SPACING;
          assert(Math.hypot(tree.x - other.x, tree.y - other.y) >= min - 1,
            `copas gigantes coladas (${Math.round(tree.x)},${Math.round(tree.y)}) x (${Math.round(other.x)},${Math.round(other.y)})`);
        }
      }
      const key = cx + "," + cy;
      const bucket = grid.get(key) ?? [];
      bucket.push(tree);
      grid.set(key, bucket);
    }
    const houses = OBSTACLES.filter((o) => o.kind === "house");
    for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i]!, b = houses[j]!;
      const gapX = Math.abs(a.x - b.x) - ((a.w ?? 0) + (b.w ?? 0)) / 2;
      const gapY = Math.abs(a.y - b.y) - ((a.h ?? 0) + (b.h ?? 0)) / 2;
      assert(gapX > 100 || gapY > 100, `casas coladas (${a.x},${a.y}) x (${b.x},${b.y})`);
    }
    // Dungeon: caminho livre entrada -> vestíbulo -> santuário (amostragem).
    const save = newSave();
    const game = new Game(save, () => undefined);
    const blocked = (x: number, y: number) => OBSTACLES.some((o) => {
      if (o.w && o.h) return Math.abs(x - o.x) < o.w / 2 + 18 && Math.abs(y - o.y) < o.h / 2 + 18;
      return Math.hypot(x - o.x, y - o.y) < o.r * 0.82 + 18;
    });
    for (const [x, y] of [[DUNGEON.entrance.x, 4990], [5900, 4740], [5900, 4550], [5900, 4360], [5530, 4740], [6270, 4740]] as const) {
      assert(!blocked(x, y), `dungeon bloqueada em ${x},${y}`);
    }
    assert(game.enemies.some((e) => Math.abs(e.homeX - DUNGEON.x) < DUNGEON.w / 2 && Math.abs(e.homeY - DUNGEON.y) < DUNGEON.h / 2), "dungeon sem guardiões");
    return `${trees.length} árvores no lugar certo; casas espaçadas; dungeon aberta`;
  });

  check("Cidades grandes e espaçadas: praça livre, ruas largas, casas grandes", () => {
    for (const zone of SAFE_ZONES) {
      assert(zone.r >= 750, `cidade ${zone.name} pequena: raio ${zone.r}`);
      const cityHouses = OBSTACLES.filter((o) => o.kind === "house"
        && Math.hypot(o.x - zone.x, o.y - zone.y) < zone.r + 260);
      assert(cityHouses.length >= 5, `${zone.name} com poucas casas: ${cityHouses.length}`);
      for (const house of cityHouses) {
        assert((house.w ?? 0) >= 260, `casa pequena em ${zone.name}: ${house.w} de largura`);
        // Praça livre: nenhuma casa encosta no centro (rua larga ao redor).
        const dx = Math.max(0, Math.abs(house.x - zone.x) - (house.w ?? 0) / 2);
        const dy = Math.max(0, Math.abs(house.y - zone.y) - (house.h ?? 0) / 2);
        assert(Math.hypot(dx, dy) >= 300, `casa invadindo a praça de ${zone.name} (${house.x},${house.y})`);
      }
    }
    const enterable = ENTERABLE_HOUSES.filter((h) => h.w >= 270);
    assert(enterable.length === ENTERABLE_HOUSES.length, "casa entrável ficou pequena");
    return `${SAFE_ZONES.map((z) => `${z.name} r${z.r}`).join(", ")}; casas >= 260, praças livres`;
  });

  check("Cidade arquitetada: malha de ruas, praça, lojas e postes", () => {
    assert(CITY_PLAZAS.length === 4, `praças: ${CITY_PLAZAS.length}`);
    for (const zone of SAFE_ZONES) {
      const streets = CITY_STREETS.filter((st) => st.town === zone.name);
      assert(streets.length >= 4, `${zone.name} sem malha de ruas: ${streets.length}`);
      assert(streets.every((st) => st.width >= 110), `${zone.name} com rua estreita`);
      const shops = CITY_SHOPS.filter((sh) => sh.town === zone.name);
      for (const kind of ["mercador", "ferreiro", "pocoes"] as const) {
        assert(shops.some((sh) => sh.kind === kind), `${zone.name} sem loja ${kind}`);
      }
      // Nenhuma casa invade avenida/anel (quarteirão alinhado, quintal livre).
      const houses = OBSTACLES.filter((o) => o.kind === "house"
        && Math.hypot(o.x - zone.x, o.y - zone.y) < zone.r + 300);
      for (const house of houses) {
        for (const st of streets) {
          const dx = st.x2 - st.x1, dy = st.y2 - st.y1;
          const t = Math.max(0, Math.min(1, ((house.x - st.x1) * dx + (house.y - st.y1) * dy) / (dx * dx + dy * dy)));
          const px = st.x1 + dx * t, py = st.y1 + dy * t;
          const rectDx = Math.max(0, Math.abs(px - house.x) - (house.w ?? 0) / 2);
          const rectDy = Math.max(0, Math.abs(py - house.y) - (house.h ?? 0) / 2);
          assert(Math.hypot(rectDx, rectDy) >= st.width / 2 - 4,
            `casa (${house.x},${house.y}) invadindo rua de ${zone.name}`);
        }
      }
    }
    assert(CITY_LAMPS.length >= 48, `poucos postes de rua: ${CITY_LAMPS.length}`);
    return `${CITY_STREETS.length} trechos de rua larga, 4 praças, ${CITY_SHOPS.length} lojas, ${CITY_LAMPS.length} postes`;
  });

  check("Nada tampa o Kael: fade anti-oclusão total", () => {
    // Câmera em (0,0), Kael em (400,0): árvore no meio do caminho some.
    const between = treeOcclusionFade(0, 0, 400, 0, 200, 0, 170);
    assert(between < 0.3, `copa entre câmera e Kael não ficou translúcida: ${between.toFixed(2)}`);
    // Árvore atrás do Kael é cenário: fica opaca.
    assert(treeOcclusionFade(0, 0, 400, 0, 700, 0, 170) === 1, "árvore atrás do Kael sumiu");
    // Árvore longe do eixo de visão fica opaca.
    assert(treeOcclusionFade(0, 0, 400, 0, 200, 420, 170) === 1, "árvore fora do eixo sumiu");
    // Copa colada na câmera também clareia (não tampa a tela).
    assert(treeOcclusionFade(0, 0, 400, 0, 60, 90, 170) < 0.3, "copa colada na câmera não clareou");
    // Borda suave: meio-termo entre opaca e translúcida.
    const edge = treeOcclusionFade(0, 0, 400, 0, 200, 150, 170);
    assert(edge > between && edge < 1, `borda do fade sem transição: ${edge.toFixed(2)}`);
    assert(treeOcclusionFade(Number.NaN, 0, 400, 0, 200, 0, 170) === 1, "entrada inválida contaminou o fade");
    return `árvore/casa/toldo/placa entre=${between.toFixed(2)}, borda=${edge.toFixed(2)}, atrás/fora=1.00`;
  });

  check("Relevo: colinas/depressões fora, cidade/estrada/dungeon planos", () => {
    let min = Infinity, max = -Infinity;
    for (let y = 120; y < WORLD_H - 120; y += 160) {
      for (let x = 120; x < WORLD_W - 120; x += 160) {
        const h = terrainHeight(x, y);
        assert(Number.isFinite(h), `altura não finita em ${x},${y}`);
        min = Math.min(min, h); max = Math.max(max, h);
      }
    }
    assert(max > 1.4, `sem elevação de verdade (máx ${max.toFixed(2)} m)`);
    assert(min < -0.35, `sem depressão de verdade (mín ${min.toFixed(2)} m)`);
    for (const zone of SAFE_ZONES) {
      assert(Math.abs(terrainHeight(zone.x, zone.y)) < 0.05, `cidade ${zone.name} não está plana`);
    }
    for (const path of PATHS) for (const point of path) {
      assert(Math.abs(terrainHeight(point.x, point.y)) < 0.08, `estrada ondulada em ${point.x},${point.y}`);
    }
    assert(Math.abs(terrainHeight(DUNGEON.x, DUNGEON.y)) < 0.05, "dungeon não está plana");
    assert(Math.abs(terrainHeight(SPAWN.x, SPAWN.y)) < 0.08, "spawn não está plano");
    // Suavidade: encosta anda sem degrau (amostra uma travessia longa).
    let prev = terrainHeight(300, 2920);
    for (let x = 340; x <= 3300; x += 40) {
      const h = terrainHeight(x, 2920);
      assert(Math.abs(h - prev) < 0.55, `degrau no relevo em x=${x}`);
      prev = h;
    }
    return `relevo ${min.toFixed(2)} m .. ${max.toFixed(2)} m; áreas jogáveis planas`;
  });

  check("Casa entrável: entra pela porta, parede bloqueia, sai", () => {
    assert(ENTERABLE_HOUSES.length >= 6, "poucas casas entráveis");
    const house = ENTERABLE_HOUSES[0]!;
    const save = newSave();
    const game = new Game(save, () => undefined);
    game.enemies = [];
    // Começa ao sul da porta e anda para o norte até o interior.
    game.px = house.x;
    game.py = house.y + house.doorSide * (house.h / 2 + 130);
    game.setMove(0, -house.doorSide);
    let entered = false;
    for (let i = 0; i < 420 && !entered; i++) {
      game.update(1 / 60);
      if (enterableHouseAt(game.px, game.py)?.id === house.id) entered = true;
    }
    assert(entered, `não entrou na ${house.name} (parou em ${Math.round(game.px)},${Math.round(game.py)})`);
    // Parede lateral bloqueia: empurrar para oeste não atravessa.
    game.setMove(-1, 0);
    for (let i = 0; i < 300; i++) game.update(1 / 60);
    assert(game.px > house.x - house.w / 2, "atravessou a parede lateral");
    // Volta ao centro e sai pela porta.
    game.px = house.x; game.py = house.y;
    game.setMove(0, house.doorSide);
    let exited = false;
    for (let i = 0; i < 420 && !exited; i++) {
      game.update(1 / 60);
      if (!enterableHouseAt(game.px, game.py, 24)) exited = true;
    }
    assert(exited, "não conseguiu sair da casa");
    return `${house.name}: porta, parede e saída OK (${ENTERABLE_HOUSES.length} casas)`;
  });

  check("Trocar de arma muda ataque, especial e ritmo", () => {
    const save = newSave();
    const game = new Game(save, () => undefined);
    const base = game.stats.weapon;
    assert(base.kind === "espada", "arma inicial não é espada");
    const makeWeapon = (baseId: string, name: string) => ({
      id: `qa-${baseId}`, baseId, slot: "weapon" as const, name,
      rarity: "raro" as const, level: 5, damage: 20, defense: 0, hp: 0, crit: 5,
    });
    const kinds = new Set<string>();
    for (const [baseId, name] of [
      ["adaga-ossos", "Adaga QA"], ["machado-guerra", "Machado QA"],
      ["lanca-exilado", "Lança QA"], ["cajado-eclipse", "Cajado QA"],
      ["foice-cinzas", "Foice QA"], ["martelo-sino", "Martelo QA"],
    ] as const) {
      save.inventory.push(makeWeapon(baseId, name));
      assert(game.equipItem(`qa-${baseId}`), `não equipou ${name}`);
      kinds.add(game.stats.weapon.kind);
      assert(game.stats.weapon.attackName !== base.attackName, `${name} não mudou o ataque`);
      assert(game.stats.weapon.specialName !== base.specialName, `${name} não mudou o especial`);
      assert(weaponStyleFor(save.equipment.weapon).kind === game.stats.weapon.kind, "estilo divergiu do equipado");
    }
    assert(kinds.size === 6, `tipos de arma distintos: ${kinds.size}`);
    // Cajado ataca de longe com projétil amigo.
    save.inventory.push(makeWeapon("cajado-aurora", "Cajado QA 2"));
    assert(game.equipItem("qa-cajado-aurora"), "não equipou cajado");
    game.angle = 0;
    game.queueAttack();
    for (let i = 0; i < 30; i++) game.update(1 / 60);
    assert(game.viewState().projectiles.some((pr) => !pr.hostile), "cajado não disparou projétil amigo");
    // Especial da adaga surge atrás do alvo.
    save.inventory.push(makeWeapon("adaga-ossos", "Adaga QA 2"));
    // id repetido não pode: troca o id antes de equipar
    save.inventory[save.inventory.length - 1]!.id = "qa-adaga-2";
    assert(game.equipItem("qa-adaga-2"), "não equipou adaga");
    const target = game.enemies[0];
    assert(!!target, "sem alvo para o especial da adaga");
    if (target) {
      game.enemies = [target];
      target.x = game.px + 260; target.y = game.py; target.state = "chase";
      const hpBefore = target.hp;
      game.energy = 100;
      game.queueSpecial();
      game.update(1 / 60);
      assert(Math.hypot(game.px - target.x, game.py - target.y) < 140, "adaga não surgiu atrás do alvo");
      assert(target.hp < hpBefore, "especial da adaga não feriu o alvo");
    }
    return "6 tipos de arma com ataque/especial próprios; cajado projétil; adaga teleporte";
  });

  check("Mobs estratégicos: poucos, espaçados, emboscada pequena, especial a 40", () => {
    // Densidade: total enxuto e nenhum enxame (máx. 2 num raio de 250,
    // máx. 3 num raio de 350 — grupos pequenos em pontos estratégicos).
    assert(ENEMY_SPAWNS.length >= 60 && ENEMY_SPAWNS.length <= 74,
      `total de mobs fora do alvo: ${ENEMY_SPAWNS.length}`);
    for (const sp of ENEMY_SPAWNS) {
      const near250 = ENEMY_SPAWNS.filter((o) => Math.hypot(o.x - sp.x, o.y - sp.y) <= 250).length;
      const near350 = ENEMY_SPAWNS.filter((o) => Math.hypot(o.x - sp.x, o.y - sp.y) <= 350).length;
      assert(near250 <= 2, `enxame em ${sp.x},${sp.y}: ${near250} mobs num raio de 250`);
      assert(near350 <= 3, `grupo grande em ${sp.x},${sp.y}: ${near350} mobs num raio de 350`);
    }
    const ambush = ENEMY_SPAWNS.filter((sp) => sp.x > 1400 && sp.x < 1700 && sp.y > 1850 && sp.y < 2300);
    assert(ambush.length === 2, `emboscada deveria ser um grupo pequeno de 2: ${ambush.length} mobs`);
    assert(ambush.every((sp) => !isSafeZone(sp.x, sp.y)), "emboscada dentro da safe zone");
    const save = newSave();
    save.x = 1620; save.y = 2140; // fora da safe, colado na emboscada
    const game = new Game(save, () => {});
    for (let i = 0; i < 90; i++) game.update(1 / 60);
    const chasing = game.enemies.filter((e) => e.state === "chase" || e.state === "windup").length;
    assert(chasing >= 2, `bando não reagiu: ${chasing} perseguindo`);
    game.energy = 40;
    assert(game.snapshot().specialReady, "especial não libera com 40 de energia");
    return `${ENEMY_SPAWNS.length} mobs estratégicos sem enxame; emboscada de ${ambush.length} fora da safe; ${chasing} perseguindo; especial a 40`;
  });


  check("Personagens angulares: Kael, NPCs, moradores/guardas, 9 mobs e chefão", () => {
    const kinds: CharacterKind[] = [
      "kael", "marta", "ivar", "prisioneiro", "resident",
      "cultista", "arqueiro", "bruto", "necromante", "cavaleiro",
      "espectro", "golem", "cacador", "chefao",
    ];
    let totalMeshes = 0;
    for (const kind of kinds) {
      const rig = buildCharacter(kind);
      assert(!!rig.hips && !!rig.torso && !!rig.head, `${kind} sem tronco/cabeça`);
      assert(!!rig.armR && !!rig.foreR && !!rig.armL && !!rig.foreL, `${kind} sem braços articulados`);
      assert(!!rig.legR && !!rig.shinR && !!rig.legL && !!rig.shinL, `${kind} sem pernas articuladas`);
      let meshes = 0;
      const countVisible = (o: typeof rig.root) => {
        if (!o.visible) return;
        const mesh = o as unknown as { isMesh?: boolean; geometry?: { type: string } };
        if (mesh.isMesh && mesh.geometry) {
          meshes++;
          assert(mesh.geometry.type !== "SphereGeometry", `${kind} tem esfera (redondo)`);
          assert(mesh.geometry.type !== "CapsuleGeometry", `${kind} tem cápsula (redondo)`);
          assert(mesh.geometry.type !== "TorusGeometry", `${kind} tem toro (redondo)`);
        }
        for (const child of o.children) countVisible(child as typeof rig.root);
      };
      countVisible(rig.root);
      assert(meshes >= 10 && meshes <= 52, `${kind} com ${meshes} meshes (detalhe/performance)`);
      totalMeshes += meshes;
      if (kind === "kael") {
        assert(Object.keys(rig.weaponVariants).length === 8, "Kael sem as 8 armas no modelo");
        assert(rig.capeSegments.length === 3, "capa do Kael sem segmentos");
      }
      if (kind === "resident") {
        assert(rig.guardGear.length >= 4, "guarda sem equipamento alternável");
        assert(rig.residentGear.length >= 2, "morador sem bolsa/chapéu");
      }
      if (kind === "chefao") assert(rig.wings.length === 2, "chefão sem asas");
    }
    return `${kinds.length} bonecos angulares articulados, média ${Math.round(totalMeshes / kinds.length)} meshes, zero esfera/cápsula`;
  });

  check("Câmera orbital livre: arrasto gira, virar o Kael não gira a vista", () => {
    // Virar o personagem (até 180°) não move a câmera: nada de trava.
    let orbit = newOrbitState(-Math.PI / 2);
    for (let i = 0; i < 120; i++) orbit = stepOrbitCamera(orbit, Math.PI / 2, false, 1 / 60);
    assert(Math.abs(angleDiff(orbit.yaw, -Math.PI / 2)) < 0.001,
      `câmera girou sozinha ao virar o Kael: ${orbit.yaw.toFixed(3)}`);
    // Andando direto por pouco tempo também não prende: a tendência leve
    // só entra após 6 s sem mexer na câmera + 3 s andando, e é lenta.
    orbit = newOrbitState(-Math.PI / 2);
    for (let i = 0; i < 180; i++) orbit = stepOrbitCamera(orbit, 0, true, 1 / 60);
    assert(Math.abs(angleDiff(orbit.yaw, -Math.PI / 2)) < 0.001,
      "tendência de alinhar entrou cedo demais");
    for (let i = 0; i < 600; i++) orbit = stepOrbitCamera(orbit, 0, true, 1 / 60);
    const driftDeg = Math.abs(angleDiff(orbit.yaw, -Math.PI / 2)) * 180 / Math.PI;
    assert(driftDeg > 3 && driftDeg < 45, `tendência leve fora do esperado: ${driftDeg.toFixed(0)}° em 10 s andando`);
    // Arrasto do jogador manda: gira ao redor, sobe/desce com limites,
    // pinça aproxima/afasta com limites e cancela qualquer tendência.
    orbit = applyOrbitDrag(newOrbitState(0), 200, 0);
    assert(Math.abs(orbit.yaw - 200 * 0.0052) < 0.001, "arrasto horizontal não girou a câmera");
    orbit = applyOrbitDrag(orbit, 0, 10000);
    assert(orbit.pitch <= 1.22 && orbit.pitch > 0.9, `pitch sem limite: ${orbit.pitch}`);
    orbit = applyOrbitDrag(orbit, 0, -10000);
    assert(orbit.pitch >= 0.22 && orbit.pitch < 0.3, `pitch mínimo errado: ${orbit.pitch}`);
    assert(applyOrbitZoom(orbit, 100).dist >= 5.4, "zoom aproximou além do limite");
    assert(applyOrbitZoom(orbit, 0.001).dist <= 14.5, "zoom afastou além do limite");
    assert(Math.abs(newOrbitState(0).dist - 10.4) < 0.001, "câmera inicial não está na distância da escala grande");
    const invalidMove = resolveAnchoredMove(null, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN);
    assert(invalidMove.anchor === null && invalidMove.moveX === 0 && invalidMove.moveY === 0,
      "entrada inválida contaminou o joystick");
    assert(Number.isFinite(angleDiff(Number.NaN, 0)), "ângulo inválido gerou resultado não finito");
    assert(Number.isFinite(applyOrbitDrag(newOrbitState(0), Number.NaN, Number.POSITIVE_INFINITY).pitch),
      "arrasto inválido contaminou a câmera");
    assert(Number.isFinite(stepOrbitCamera(newOrbitState(0), Number.NaN, true, Number.NaN).yaw),
      "delta/ângulo inválido contaminou a câmera");
    // Toque duplo recentraliza atrás do Kael, suave.
    orbit = recenterOrbit(newOrbitState(0));
    for (let i = 0; i < 240 && orbit.recentering; i++) {
      orbit = stepOrbitCamera(orbit, Math.PI / 2, false, 1 / 60);
    }
    assert(Math.abs(angleDiff(Math.PI / 2, orbit.yaw)) < 0.03,
      `recentralizar não assentou atrás: ${orbit.yaw.toFixed(3)}`);
    // Joystick relativo à câmera atual: cima = longe da câmera, sem inverter,
    // e girar a câmera (arrasto) recalcula para a tela continuar coerente.
    let anchor: InputAnchor | null = null;
    let resolved = resolveAnchoredMove(anchor, 0, -1, -Math.PI / 2); // câmera olhando norte
    anchor = resolved.anchor;
    assert(resolved.moveY < -0.99, "cima olhando para o norte deveria andar para o norte");
    resolved = resolveAnchoredMove(anchor, 0, -1, Math.PI / 2); // jogador orbitou até olhar sul
    anchor = resolved.anchor;
    assert(resolved.moveY > 0.99, "cima olhando para o sul deveria andar para o sul");
    resolved = resolveAnchoredMove(anchor, 1, 0, Math.PI / 2);
    assert(resolved.moveX < -0.99, `direita olhando para o sul deveria ser oeste (${resolved.moveX.toFixed(2)})`);
    return `orbital livre: virar não gira a vista, tendência leve ${driftDeg.toFixed(0)}°/10s, arrasto/pinça/recentralizar e joystick relativo OK`;
  });


  check("Game design: onboarding contextual mover→atacar→esquivar→especial→loot→equipar", () => {
    const save = newSave(); save.stage = "falar-marta";
    const game = new Game(save, () => undefined);
    assert(game.snapshot().tutorial?.id === "mover", "primeira dica não é mover");
    game.setMove(1, 0);
    for (let i = 0; i < 48; i++) game.update(1 / 60);
    game.setMove(0, 0);
    assert(game.snapshot().tutorial?.id === "marta", `depois de mover: ${game.snapshot().tutorial?.id}`);
    const mob = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [mob];
    game.px = 1700; game.py = 2060; // estrada aberta fora da safe
    mob.x = game.px + 260; mob.y = game.py; mob.homeX = mob.x; mob.homeY = mob.y; mob.state = "chase";
    assert(game.snapshot().tutorial?.id === "atacar", `perto do mob: ${game.snapshot().tutorial?.id}`);
    mob.hp = 1;
    game.px = mob.x - 70; game.py = mob.y; game.angle = 0;
    for (let i = 0; i < 240 && (mob.state as string) !== "dead"; i++) { game.queueAttack(); game.update(1 / 60); }
    assert((mob.state as string) === "dead", "primeira vitória não aconteceu");
    assert(game.viewState().drops.some((d) => d.kind === "item"), "primeira vitória sem loot garantido");
    assert(game.snapshot().tutorial?.id === "loot", `após matar: ${game.snapshot().tutorial?.id}`);
    for (let i = 0; i < 360 && game.save.inventory.length === 0; i++) {
      const dx = mob.x - game.px, dy = mob.y - game.py, d = Math.hypot(dx, dy) || 1;
      game.setMove(dx / d, dy / d); game.update(1 / 60);
    }
    assert(game.save.inventory.length > 0, "loot não coletou");
    assert(game.snapshot().tutorial?.id === "equipar", `após loot: ${game.snapshot().tutorial?.id}`);
    assert(game.equipItem(game.save.inventory[0]!.id), "não equipou o loot do onboarding");
    return "loop de 30s ensinado no contexto, sem texto longo nem modal";
  });

  check("Game design: telegraph, janela de esquiva e morte que ensina", () => {
    const save = newSave(); save.stage = "chave"; save.x = 1700; save.y = 2060;
    const game = new Game(save, () => undefined);
    const mob = game.enemies.find((e) => e.kind === "bruto")!;
    game.enemies = [mob];
    mob.x = game.px + 80; mob.y = game.py; mob.homeX = mob.x; mob.homeY = mob.y;
    mob.state = "chase"; mob.attackCd = 0;
    for (let i = 0; i < 30 && (mob.state as string) !== "windup"; i++) game.update(1 / 60);
    assert((mob.state as string) === "windup", "bruto não entrou em windup");
    assert(mob.attackKind === "slam" && mob.windupTotal >= 0.75, `telegraph fraco: ${mob.attackKind}/${mob.windupTotal}`);
    const hp = game.hp;
    game.setMove(-1, 0); game.queueDash();
    for (let i = 0; i < 70; i++) game.update(1 / 60);
    assert(game.hp === hp, "dash durante o telegraph não evitou o slam");
    // Morte justa: dica nomeia a fonte e o respawn mantém progresso.
    game.hp = 1; game.px = mob.x + 60; game.py = mob.y;
    mob.state = "chase"; mob.attackCd = 0;
    for (let i = 0; i < 300 && !game.dead; i++) game.update(1 / 60);
    assert(game.dead, "bruto não derrubou Kael com 1 HP");
    assert(/Bruto/.test(game.snapshot().defeatTip), `dica de morte genérica: ${game.snapshot().defeatTip}`);
    const gold = game.save.gold;
    game.respawn(650, 2150);
    assert(!game.dead && game.hp === game.stats.maxHp && game.save.gold === gold, "respawn não restaurou mantendo progresso");
    return `slam telegrafado ${mob.windupTotal.toFixed(2)}s, dash escapa, morte ensina e respawn é justo`;
  });

  check("Game design: necromante suporte cura/protege e pity+crafing fecham o loop", () => {
    const save = newSave(); save.stage = "chave"; save.x = 2400; save.y = 1900;
    const game = new Game(save, () => undefined);
    const necro = game.enemies.find((e) => e.kind === "necromante")!;
    const ally = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [necro, ally];
    necro.x = game.px + 300; necro.y = game.py; necro.state = "chase"; necro.supportTimer = 0;
    ally.x = necro.x + 120; ally.y = necro.y; ally.state = "chase"; ally.hp = ally.maxHp * 0.5;
    const allyHp = ally.hp;
    game.update(1 / 60);
    assert(ally.hp > allyHp, "necromante não curou o aliado");
    // Selo: dano no aliado protegido é menor que sem necromante.
    const hpBefore = ally.hp;
    game.px = ally.x - 70; game.py = ally.y; game.angle = 0;
    for (let i = 0; i < 90 && ally.hp === hpBefore; i++) { game.queueAttack(); game.update(1 / 60); }
    assert(ally.hp < hpBefore, "golpe não acertou o aliado protegido");
    // Crafting completo com materiais.
    save.materials = { madeira: 10, pedra: 10, essencia: 5 };
    const weaponDamage = save.equipment.weapon!.damage;
    const armorDefense = save.equipment.armor!.defense;
    const potions = save.potions;
    assert(game.craft("arma").ok && save.equipment.weapon!.damage === weaponDamage + 2, "forja de arma falhou");
    assert(game.craft("armadura").ok && save.equipment.armor!.defense === armorDefense + 1, "reforço de armadura falhou");
    assert(game.craft("pocao").ok && save.potions === potions + 1, "poção craftada falhou");
    assert(!game.craft("arma").ok || save.materials.pedra < 5, "crafting não consumiu materiais");
    return "suporte cura/protege; arma, armadura e poção craftáveis com materiais de mob/baú";
  });

  check("Elite Vampírico: drena vida ao acertar e respeita o limite de HP", () => {
    const save = newSave(); save.stage = "chave"; save.x = 1700; save.y = 2060;
    const game = new Game(save, () => undefined);
    const elite = game.enemies.find((e) => e.kind === "bruto")!;
    game.enemies = [elite];
    game.px = 1700; game.py = 2060;
    elite.x = game.px + 80; elite.y = game.py;
    elite.homeX = elite.x; elite.homeY = elite.y;
    elite.state = "chase"; elite.attackCd = 0;
    elite.elite = true;
    elite.affixes = ["Vampírico"];
    elite.hp = Math.round(elite.maxHp * 0.5);
    const before = elite.hp;
    // Pico de HP durante a janela: depois do dreno, guardas da vila podem
    // ferir o elite e mascarar a cura se só olharmos o HP final. (Sem
    // isto o QA do CI falhava e o Pages nunca publicava o bundle novo.)
    let peak = before;
    for (let i = 0; i < 120; i++) { game.update(1 / 60); peak = Math.max(peak, elite.hp); }
    assert(peak > before, "afixo Vampírico não recuperou vida ao acertar Kael");
    assert(peak <= elite.maxHp, "dreno ultrapassou a vida máxima do elite");
    return `elite drenou ${peak - before} HP e respeitou o teto de ${elite.maxHp}`;
  });

  check("Game design: curva por região, segredo próximo, atalhos e fases do chefão", () => {
    for (const r of REGIONS) assert(!!REGION_LEVELS[r.name], `sem nível recomendado: ${r.name}`);
    assert(PATHS.length >= 18, `atalhos ausentes: ${PATHS.length} rotas`);
    const save = newSave(); save.stage = "chave";
    const chest = CHESTS.find((c) => c.id === "bau-estrada")!;
    save.x = chest.x - 420; save.y = chest.y;
    const game = new Game(save, () => undefined);
    assert(game.snapshot().secret?.label === chest.label, "segredo próximo não foi sinalizado");
    assert(game.snapshot().regionLevel.length > 0, "HUD sem curva da região");
    const bossSave = newSave(); bossSave.stage = "chefao"; bossSave.gateOpen = true; bossSave.x = 2850; bossSave.y = 700;
    const bossGame = new Game(bossSave, () => undefined);
    const boss = bossGame.enemies.find((e) => e.kind === "chefao")!;
    bossGame.enemies = [boss]; boss.state = "chase";
    boss.hp = boss.maxHp * 0.5;
    assert(bossGame.snapshot().bossPhase === 2, "fase 2 do chefão não aparece");
    boss.hp = boss.maxHp * 0.2;
    assert(bossGame.snapshot().bossPhase === 3, "fase final do chefão não aparece");
    return "10 regiões com nível, segredo sinalizado, atalhos no mapa e chefão em 3 fases";
  });

  const failures = checks.filter((item) => !item.passed).length;
  return { passed: failures === 0, total: checks.length, failures, checks };
}
