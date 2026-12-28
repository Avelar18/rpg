// QA automático do motor (sincronizado do GitHub Avelar18/rpg, commit
// 62dd819). No repo, este arquivo traz a suíte completa e roda no CI via
// `npm run test`; o Space não carrega a suíte inteira (ela não entra no
// bundle do jogo), então aqui ficam os checks de regiões desse commit,
// executáveis avulsos pelo engine.qa.runner.ts.
import { DUNGEON, ENEMY_SPAWNS, ENTERABLE_HOUSES, NPCS, OBSTACLES, PATHS, REGIONS, SAFE_ZONES, enterableHouseAt, isSafeZone, regionAt, SPAWN, terrainHeight, WORLD_H, WORLD_W } from "./world";
import { Game } from "./engine";
import { itemPower, newSave, REGION_HOOKS, rollItem, weaponStyleFor } from "./data";
import { buildCharacter, type CharacterKind } from "./characters";
import { angleDiff, resolveAnchoredMove, stepCameraYaw, type InputAnchor } from "./camera";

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
    const target = game.enemies.find((e) => e.kind === "cultista" && e.x === 1420);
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
    mob.x = zone.x + 120; mob.y = zone.y; mob.state = "chase";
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
    for (let i = 0; i < 240 && mob.state !== "dead"; i++) {
      game.queueAttack(); game.update(1 / 60);
    }
    assert(game.save.level > 1, "XP não subiu o nível");
    assert(!game.paused, "subir de nível pausou o jogo (modal de evolução)");
    return `${kinds.size} tipos de mob; nível ${game.save.level} sem pausa/modal`;
  });

  check("Cidade viva: NPCs andam e guardas interceptam mob na safe", () => {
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
    const mob = game.enemies.find((e) => e.kind === "cultista")!;
    game.enemies = [mob];
    mob.x = zone.x + 40; mob.y = zone.y + zone.r + 70;
    mob.homeX = mob.x; mob.homeY = mob.y; mob.state = "chase";
    const hpBefore = mob.hp;
    let guardReacted = false;
    for (let i = 0; i < 900; i++) {
      game.update(1 / 60);
      if (game.cityGuards.some((g) => g.town === zone.name && g.state !== "patrulha")) guardReacted = true;
      if (mob.hp < hpBefore) break;
    }
    assert(guardReacted, "guarda não reagiu ao mob na borda da safe");
    assert(mob.hp < hpBefore, "guarda não atacou o mob");
    assert(!isSafeZone(mob.x, mob.y), "mob entrou na safe");
    assert(game.cityGuards.every((g) => Math.hypot(g.x - g.zoneX, g.y - g.zoneY) <= g.zoneR), "guarda saiu da safe");
    return `${moved} moradores andaram; guarda interceptou e feriu o mob na borda`;
  });

  check("Arquiteto: árvores fora de ruas/casas/safe e dungeon conectada", () => {
    const trees = OBSTACLES.filter((o) => o.kind === "tree");
    assert(trees.length > 250, `árvores demais removidas: ${trees.length}`);
    const segDist = (x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1, dx * dx + dy * dy)));
      return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
    };
    for (const tree of trees) {
      assert(!isSafeZone(tree.x, tree.y), `árvore dentro de safe (${tree.x},${tree.y})`);
      for (const path of PATHS) for (let i = 1; i < path.length; i++) {
        assert(segDist(tree.x, tree.y, path[i - 1]!, path[i]!) >= 110, `árvore na rua (${tree.x},${tree.y})`);
      }
    }
    const houses = OBSTACLES.filter((o) => o.kind === "house");
    for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
      const a = houses[i]!, b = houses[j]!;
      const gapX = Math.abs(a.x - b.x) - ((a.w ?? 0) + (b.w ?? 0)) / 2;
      const gapY = Math.abs(a.y - b.y) - ((a.h ?? 0) + (b.h ?? 0)) / 2;
      assert(gapX > 55 || gapY > 55, `casas coladas (${a.x},${a.y}) x (${b.x},${b.y})`);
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

  check("Diversão: emboscada na saída da vila, aggro em bando, especial a 40", () => {
    const ambush = ENEMY_SPAWNS.filter((sp) => sp.x > 1400 && sp.x < 1700 && sp.y > 1850 && sp.y < 2300);
    assert(ambush.length >= 3, `emboscada fraca: ${ambush.length} mobs`);
    assert(ambush.every((sp) => !isSafeZone(sp.x, sp.y)), "emboscada dentro da safe zone");
    const save = newSave();
    save.x = 1450; save.y = 2060; // fora da safe, colado na emboscada
    const game = new Game(save, () => {});
    for (let i = 0; i < 90; i++) game.update(1 / 60);
    const chasing = game.enemies.filter((e) => e.state === "chase" || e.state === "windup").length;
    assert(chasing >= 2, `bando não reagiu: ${chasing} perseguindo`);
    game.energy = 40;
    assert(game.snapshot().specialReady, "especial não libera com 40 de energia");
    return `emboscada com ${ambush.length} mobs fora da safe; ${chasing} perseguindo em bando; especial a 40`;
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

  check("Câmera atrás: virada de 360° e joystick ancorado sem inverter", () => {
    // Kael gira 360° em 4 s; a câmera persegue e assenta atrás dele.
    let state = { yaw: -Math.PI / 2, vel: 0 };
    let maxLag = 0;
    for (let i = 0; i <= 240; i++) {
      const target = -Math.PI / 2 + (i / 240) * Math.PI * 2;
      state = stepCameraYaw(state, target, 1 / 60, 5.2);
      maxLag = Math.max(maxLag, Math.abs(angleDiff(target, state.yaw)));
    }
    for (let i = 0; i < 180; i++) state = stepCameraYaw(state, Math.PI * 1.5, 1 / 60, 5.2);
    const settled = Math.abs(angleDiff(Math.PI * 1.5, state.yaw));
    assert(settled < 0.01, `câmera não assentou atrás: ${(settled * 180 / Math.PI).toFixed(1)}°`);
    assert(maxLag < 1.35, `câmera atrasou demais na virada: ${(maxLag * 180 / Math.PI).toFixed(0)}°`);
    // Virada brusca de 180° (apontar para a câmera): assenta em < 1,6 s.
    state = { yaw: -Math.PI / 2, vel: 0 };
    let frames = 0;
    while (Math.abs(angleDiff(Math.PI / 2, state.yaw)) > 0.05 && frames < 240) {
      state = stepCameraYaw(state, Math.PI / 2, 1 / 60, 5.2);
      frames++;
    }
    assert(frames < 84, `virada de 180° demorou ${(frames / 60).toFixed(2)}s`);
    // Segurar "para baixo" com a câmera girando junto: o mundo não inverte.
    let anchor: InputAnchor | null = null;
    let yaw = -Math.PI / 2; // olhando para o norte
    let firstMove = { x: 0, y: 0 };
    for (let i = 0; i <= 120; i++) {
      const resolved = resolveAnchoredMove(anchor, 0, 1, yaw);
      anchor = resolved.anchor;
      if (i === 0) firstMove = { x: resolved.moveX, y: resolved.moveY };
      assert(Math.abs(resolved.moveX - firstMove.x) < 0.001 && Math.abs(resolved.moveY - firstMove.y) < 0.001,
        "segurar para baixo inverteu o movimento enquanto a câmera girava");
      yaw = -Math.PI / 2 + (i / 120) * Math.PI; // câmera gira até olhar para o sul
    }
    assert(firstMove.y > 0.99, "para baixo deveria andar para o sul (em direção à câmera)");
    // Mudar de lado recalcula relativo à câmera atual (olhando sul, direita = oeste).
    const turned = resolveAnchoredMove(anchor, 1, 0, Math.PI / 2);
    assert(turned.moveX < -0.99, `direita olhando para o sul deveria ser oeste (${turned.moveX.toFixed(2)})`);
    return `360° com atraso máx ${(maxLag * 180 / Math.PI).toFixed(0)}°, 180° em ${(frames / 60).toFixed(2)}s, joystick ancorado estável`;
  });

  const failures = checks.filter((item) => !item.passed).length;
  return { passed: failures === 0, total: checks.length, failures, checks };
}
