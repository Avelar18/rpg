# Cinzas de Valdris ⚔️🌑

**Versão do projeto: v1.0.0**


RPG **hack and slash de fantasia sombria** em **mundo aberto**, jogável no
celular e no computador. Capítulo 1 completo: história com escolhas, combate
com combo/dash/especial, XP e melhorias, loot, baús escondidos, minimapa,
objetivos com marcador e chefão.

> Repositório público para colaboração — inclusive com o GPT. Se você é o GPT
> (ou qualquer IA/parceiro chegando agora), leia primeiro o
> **[PARA-O-GPT.md](PARA-O-GPT.md)**: ele tem o contexto completo, as decisões
> do autor e os próximos passos.

## A história

Há sete anos o sol de Valdris morreu. O Eclipse não passou — ele ficou,
pendurado sobre a catedral, e a noite tomou o reino. **Kael**, cavaleiro
exilado da Ordem da Aurora, atravessa as ruínas do reino atrás do **Coração de
Cinzas** para salvar a irmã **Liora**, que entregou a própria sombra ao Arauto
**Malachar** e agora dorme sem acordar.

No caminho: a ferreira **Marta** na vila em ruínas, a **Chave de Osso** no
mausoléu do cemitério, um **prisioneiro** acorrentado na floresta morta e o
portão da Catedral do Eclipse. Três escolhas reais mudam atributos e destino —
e o Capítulo 1 termina diante do altar, contra Malachar.

## O mundo

Um mapa contínuo, sem telas de loading, com 4 regiões ligadas por estradas:

- **Vila em Ruínas** (sudoeste) — praça, casas quebradas, a forja da Marta
- **Cemitério dos Sem-Nome** (sudeste) — lápides, mausoléu e a Chave de Osso
- **Floresta Morta** (noroeste) — árvores retorcidas e o prisioneiro
- **Catedral do Eclipse** (nordeste) — portão trancado, nave, altar e o chefão

Inimigos: cultistas do Eclipse, arqueiros/esqueletos, brutos corrompidos e o
chefão **Malachar, o Arauto do Eclipse** (invoca cultistas, dispara orbes e
avança em investida).

## Controles

| Ação | Celular | PC |
|---|---|---|
| Mover | Joystick virtual (esquerda) | WASD ou setas |
| Atacar (combo de 3 golpes) | Botão de espada | `J` ou `Z` |
| Dash (esquiva com invencibilidade breve) | Botão de dash | `Espaço` ou `Shift` |
| Especial (Fúria do Eclipse, gasta energia) | Botão do eclipse | `K` ou `X` |
| Poção | Botão de poção | `Q` ou `H` |
| Interagir (NPC, baú, chave, portão) | Botão que aparece perto do alvo | `E` ou `F` |
| Pausar | Botão de pausa | `Esc` ou `P` |

O progresso salva automaticamente (posição, missão, nível, ouro, escolhas e
baús) e o menu tem **Continuar**.

## Como rodar

Pré-requisito: Node.js 20+ (ou Bun).

```bash
# 1) Restaurar os binários (GLB/PNG/WEBP) — ver "Sobre os .b64" abaixo
python3 scripts/restaurar-binarios.py

# 2) Rodar o jogo
cd jogo
npm install
npm run dev        # abre em http://localhost:5173
```

Build de produção: `npm run build` (gera `jogo/dist/`, site estático).
O workflow em `.github/workflows/pages.yml` publica esse build no
**GitHub Pages** a cada push na `main`
(Settings → Pages → Source: *GitHub Actions*, se ainda não estiver ativo).

O jogo importa os GLBs de `modelos3d/` direto (sem duplicar binários),
por isso rode a partir da raiz do repositório clonado.

Na versão web o save fica no `localStorage` do navegador
(`jogo/src/save.ts`) — mesmo formato da versão original.

## Estrutura do repositório

```
rpg/
├── README.md               ← você está aqui
├── PARA-O-GPT.md           ← contexto completo para colaborar (leia!)
├── jogo/                   ← o jogo (Vite + React + TypeScript + Tailwind)
│   ├── index.html
│   └── src/
│       ├── App.tsx         ← telas: menu, história, HUD, minimapa, controles
│       ├── save.ts         ← save em localStorage (formato do progresso)
│       ├── theme.css       ← tema gótico (Cinzel/Spectral, dourado sobre pedra)
│       ├── assets/keyart.webp
│       └── game/
│           ├── engine.ts   ← motor: combate, IA, chefão, partículas
│           ├── renderer3d.ts ← apresentação 3D (Three.js + GLBs)
│           ├── world.ts    ← mapa: regiões, caminhos, obstáculos, spawns
│           ├── data.ts     ← história, objetivos, melhorias, atributos
│           └── sfx.ts      ← efeitos sonoros sintetizados (WebAudio)
├── modelos3d/              ← modelos 3D em GLB (aprovados e integrados ao jogo)
│   ├── personagens/        ← Kael, Marta, prisioneiro (+ gerador Python)
│   ├── inimigos/           ← esqueleto, cultista, bruto, Malachar (+ gerador)
│   └── ambientes/          ← kit modular: casa, portão, fachada, lápides,
│                             mausoléu, árvores, tochas, baú, altar, rochas
├── screenshots/            ← capturas reais do jogo
└── scripts/
    └── restaurar-binarios.py
```

Cada pasta de `modelos3d/` tem seu próprio README com escala, pivô, peças
nomeadas para animação e limites honestos. Os modelos são **gerados por
código** (Python + numpy) — os geradores estão junto e regeneram tudo.

## Estado do projeto

- ✅ **Capítulo 1 jogável do início à vitória** (e à derrota, com renascimento):
  mundo aberto, 3 escolhas, level-up com escolha de melhoria, 6 baús, chefão.
- ✅ **12 técnicas gráficas** aplicadas na apresentação atual: ruído
  procedural, relevo, rugosidade contrastante, oclusão de ambiente, céu de
  eclipse, sombras suaves longas, reflexo planar nas poças, dispersão de luz
  na névoa/cinzas, partículas, luz volumétrica das tochas, rastro de
  movimento no dash e correção de cor de filme.
- ✅ **Modelos 3D prontos e aprovados pelo autor** (personagens, inimigos,
  chefão e kit de ambientes) em `modelos3d/`.
- ✅ **Integração 3D (Three.js)**: apresentação 3D de verdade com os GLBs
  (`jogo/src/game/renderer3d.ts`), mantendo história, mundo, combate, HUD,
  minimapa, controles e save. Animação procedural por rotação dos nós
  nomeados (andar, atacar, apanhar, morrer, capa balançando), iluminação de
  eclipse com sombras, névoa, cinzas, instancing e qualidade adaptativa.
  Se o WebGL não estiver disponível, o jogo volta ao desenho 2D.
- 🔜 **Capítulo 2**: a estrada de volta — o Coração de Cinzas sussurra com a
  voz do próprio Kael.

## Sobre os arquivos `.b64`

O envio inicial a este repositório foi feito por um conector que só aceita
arquivos de **texto (UTF-8)**. Por isso cada binário (`.glb`, `.png`,
`.webp`) foi guardado como base64 em `<nome>.b64`. Rode
`python3 scripts/restaurar-binarios.py` uma vez após clonar para recriar os
arquivos originais. Num push normal via `git`, o ideal é substituir os `.b64`
pelos binários reais.

## Autoria

Jogo criado por **Luiz (Avelar18)** com a Muse (Natacha), dezembro de 2026.
História, mapa e balanceamento originais. Sem licença definida por enquanto —
todos os direitos reservados ao autor; o repositório é público para leitura e
colaboração combinada.
