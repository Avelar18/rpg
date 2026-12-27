# Cinzas de Valdris — Personagens bons em 3D (Agente 1)

Modelos 3D reais e reutilizáveis, gerados por código (`gerar_personagens.py`,
só numpy + PIL — rode de novo para regenerar/ajustar). Estilo estilizado de
formas suaves e proporcionais, sem texturas: cor e brilho vêm dos materiais
PBR embutidos no GLB (metal brilhante × couro/tecido foscos).

| Arquivo | Quem é | Triângulos | Tamanho |
|---|---|---|---|
| `kael.glb` | Herói: armadura grafite/prata, capa vermelha escura com dobras, ombreiras em camadas, saiote de placas, espada longa (guarda, empunhadura de couro, pomo com gema) | 27.492 | 562 KB |
| `marta.glb` | NPC da vila: vestido azul-petróleo, avental, xale vinho, coque, lampião aceso na mão esquerda (chama emissiva) | 13.888 | 291 KB |
| `prisioneiro.glb` | Prisioneiro da floresta: túnica remendada com barra rasgada, corda na cintura, barba grisalha, algemas com elos de corrente nos pulsos, pés descalços | 18.532 | 382 KB |
| `preview-personagens.png` | Folha de preview: frente + 3/4 dos três, fundo escuro | — | — |

## Escala e pivô

- Unidade: **metro**. Kael ≈ 1,82 m (topo da cabeça), Marta ≈ 1,68 m,
  prisioneiro ≈ 1,78 m.
- Pivô da `raiz`: **no chão, entre os pés** (y = 0). Frente do personagem: **+Z**.
- Sem texturas nem imagens embutidas: leve para celular. Se quiser reduzir
  ainda mais, baixe os segmentos no gerador (`seg=`/`aneis=`) e rode de novo.

## Peças nomeadas para animação

Hierarquia de nós (cada nó gira no seu pivô — ombro, cotovelo, quadril, joelho):

```
raiz
└─ quadril
   ├─ saiote_placas (só Kael)   ├─ avental (só Marta)
   ├─ torso
   │  ├─ cabeca
   │  ├─ capa (só Kael — gire levemente p/ balanço)
   │  ├─ braco_dir ─ antebraco_dir ─ espada (Kael) / algema+corrente (prisioneiro)
   │  └─ braco_esq ─ antebraco_esq ─ lampiao (Marta)
   ├─ perna_dir ─ canela_dir
   └─ perna_esq ─ canela_esq        (Marta: pe_dir/pe_esq sob a saia)
```

Animação procedural sugerida: andar = `perna_*`/`canela_*` senoidais em
contrafase + `braco_*` opostos; ataque = girar `braco_dir`+`antebraco_dir`
com arco rápido; idle = respiração no `torso` e balanço leve da `capa`.

## Como integrar (Three.js)

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader();
const kael = (await loader.loadAsync('personagens/kael.glb')).scene;
kael.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
scene.add(kael);
const bracoDir = kael.getObjectByName('braco_dir'); // animar por nome
```

Funciona igual em Babylon.js, Godot e Blender (importar glTF). Para o jogo
atual (2D canvas), dá para pré-renderizar sprites a partir destes GLB ou
migrar a cena para Three.js mantendo a lógica.

## Limites honestos

- **Sem esqueleto/skinning nem animações embutidas**: a animação é por rotação
  dos nós nomeados (acima). Cotovelo/joelho dobram limpo porque os membros são
  cápsulas sobrepostas no pivô, mas não há deformação de malha.
- Rostos estilizados (olhos, sobrancelhas, nariz, boca) — sem animação facial.
- Capa, avental e xale são malhas com dobras modeladas, **não** simulação de tecido.
- Preview renderizado por rasterizador próprio (luz simples); no Three.js com
  sombras/ambiente os materiais PBR rendem melhor que na folha de preview.
