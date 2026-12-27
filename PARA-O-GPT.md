# Para o GPT — contexto completo de "Cinzas de Valdris"

Olá, GPT. O autor, **Luiz (Avelar18)**, pediu para colocar este jogo no
GitHub e compartilhar com você para colaborarmos. Este arquivo é o briefing:
o que é o jogo, o que já existe, as decisões dele que **não** devem ser
desfeitas sem ele pedir, e os próximos passos sugeridos. Leia o
[README.md](README.md) também.

## O que é o jogo

**Cinzas de Valdris** — RPG hack and slash de **fantasia sombria** em
**mundo aberto**, feito para jogar **primeiro no celular** (joystick +
botões) e também no PC (WASD + teclas). Nasceu em dezembro de 2026 numa
conversa do Luiz com a Muse (assistente dele, "Natacha") e o Capítulo 1 está
**jogável do início ao fim**.

História: há sete anos o Eclipse parou sobre a catedral e a noite tomou o
reino de Valdris. **Kael**, cavaleiro exilado da Ordem da Aurora, busca o
**Coração de Cinzas** no altar da catedral para salvar a irmã **Liora**, que
entregou a sombra ao Arauto **Malachar** e dorme sem acordar. NPCs: **Marta**,
a ferreira da vila em ruínas, e um **prisioneiro** acorrentado na floresta
morta. Três escolhas com consequência mecânica: o altar da Aurora
(sangue × misericórdia), a forja da Marta (lâmina × armadura) e o
prisioneiro (libertar × deixar).

## O que já existe (não recomece do zero)

- `jogo/` — o jogo completo em Vite + React + TypeScript + Tailwind.
  - `src/game/engine.ts` — motor: movimento, combo de 3 golpes, dash com
    i-frames, especial que gasta energia, IA (persegue, ataca com windup,
    volta pra casa), projéteis, partículas, drops, chefão com fases
    (invoca cultistas, orbes do eclipse, investida), desenho em canvas 2D
    com culling do visível.
  - `src/game/world.ts` — mapa 3600×2600, 4 regiões (Vila em Ruínas,
    Cemitério dos Sem-Nome, Floresta Morta, Catedral do Eclipse), caminhos,
    obstáculos com colisão, tochas, poças, 6 baús, spawns, NPCs, portão.
  - `src/game/data.ts` — história (páginas e escolhas), objetivos com
    marcador, melhorias de level-up, cálculo de atributos.
  - `src/App.tsx` — menu com arte-chave, diálogos, HUD, minimapa, joystick,
    botões de combate, pausa, vitória/derrota.
  - `src/save.ts` — progresso em `localStorage` (posição, etapa da missão,
    nível, XP, ouro, poções, melhorias, escolhas, baús, chave, portão,
    abates, mortes). O formato é o contrato: **não quebre o save do Luiz**.
  - `src/game/sfx.ts` — sons sintetizados via WebAudio (sem arquivos).
- `modelos3d/` — modelos 3D em **GLB** gerados por código (Python + numpy),
  aprovados pelo Luiz "por enquanto" (ele pode pedir refinamento depois):
  - `personagens/`: Kael, Marta, prisioneiro — nós nomeados em pt-BR
    (`raiz → quadril → torso → braco_dir → antebraco_dir → espada`, pernas,
    capa do Kael, lampião da Marta), pivô no chão, frente +Z, escala em
    metros (Kael ≈ 1,82 m).
  - `inimigos/`: esqueleto-guerreiro, cultista-do-eclipse,
    bruto-corrompido, malachar-arauto-do-eclipse — mesma convenção
    (`ombro_dir → cotovelo_dir → pulso_dir`, `coxa_* → joelho_*`, capa/
    tabardo; cultista sem pernas, manto até o chão).
  - `ambientes/`: kit modular — casa_ruinas, portao_catedral,
    fachada_gotica, 3 lápides, mausoleu, 3 árvores mortas, tocha, bau_loot,
    altar_coracao, rochas. Peças fundidas por material (poucos draw calls),
    pivô no centro da base.
  - Cada pasta tem README próprio (escala, peças, limites) e o **gerador**
    Python que recria os GLBs — ajuste o gerador, não o binário.
- `screenshots/` — capturas reais da versão jogável.
- Binários estão como `.b64` (limite do conector de envio): rode
  `python3 scripts/restaurar-binarios.py` após clonar.

## Decisões do Luiz (respeite)

1. **Fantasia sombria** — eclipse, cinzas, catedral gótica, dourado sobre
   pedra escura. Nada de visual fofo/colorido.
2. **Mundo aberto** — um mapa contínuo, ir e voltar livremente, sem arenas
   fechadas nem loading entre regiões. Só o portão da catedral é trancado
   (Chave de Osso).
3. **Hack and slash direto** — controle direto do herói, combo, dash,
   especial, chefão. Nada de combate por turnos ou por cliques em menu.
4. **Celular primeiro** — joystick + botões grandes; PC é bônus. Performance
   importa: desenhar só o visível, instanciar repetidos, qualidade
   adaptativa. Sem blur de movimento feio.
5. **Modelos 3D suaves e detalhados, sem low-poly feio** — formas
   arredondadas, materiais PBR (aço brilhante × tecido fosco), animação
   procedural por rotação dos nós nomeados.
6. **As 12 técnicas gráficas** que ele pediu, visíveis (não discretas):
   ruído procedural, mapa de normais/relevo, rugosidade, oclusão de
   ambiente, céu HDRI de eclipse, sombras suaves, reflexo planar, dispersão
   de luz, partículas, luz volumétrica, desfoque de movimento (só rastro
   sutil no dash) e correção de cor de filme.
7. **História com escolhas** que mudam o jogo de verdade (atributos e
   destino), em **pt-BR**.
8. Ele aprova por **preview real** (screenshot do jogo rodando), não por
   ilustração fingindo ser gameplay. Mostre antes de dar como pronto.

## Próximos passos sugeridos

1. **Refinar a integração 3D (Three.js)** — já feita
   (`jogo/src/game/renderer3d.ts`): cena 3D com os GLBs mantendo 100% da
   lógica (motor, mundo, missões, HUD/minimapa/marcador, controles, save),
   câmera inclinada atrás/acima do Kael, animação procedural (andar, combo,
   apanhar, morrer, capa), eclipse com sombras, névoa, cinzas, tochas,
   instancing e qualidade adaptativa. Próximos refinamentos: polir poses,
   luz e performance no celular do Luiz a partir do feedback dele.
2. **Capítulo 2** — a estrada de volta: o Coração de Cinzas sussurra com a
   voz do Kael; Liora acorda… ou algo acorda nela. Novas regiões ao sul,
   novo chefão, consequências das 3 escolhas do Capítulo 1.
3. Refinos que o Luiz já sinalizou interesse: personagens ainda mais
   detalhados (rosto, cabelo, mãos, dobras de tecido) numa próxima rodada.
4. Qualidade de vida: som ambiente, vibração no celular ao apanhar,
   configurações de qualidade gráfica, conquistas.

## Como colaborar bem aqui

- Mudanças pequenas e verificáveis; rode o jogo e mostre screenshot real.
- Não quebre o formato do save (`jogo/src/save.ts`) nem apague progresso.
- Textos do jogo e comentários em **pt-BR**.
- Sem segredos, tokens ou dados pessoais no repositório — nunca.
- Se discordar de uma decisão acima, proponha ao Luiz com preview; quem
  decide é ele.

Bom jogo, parceiro. ⚔️🌑
