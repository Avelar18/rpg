# Cinzas de Valdris — Modelos 3D dos inimigos e do chefão (Agente 2 de 3)

Modelos 3D reais, reutilizáveis e importáveis dos 3 inimigos e do chefão
Malachar. O artefato do jogo **não** foi editado; estes arquivos são para
aprovação do Luiz e integração posterior.

## Arquivos

| Arquivo | Personagem | Altura do corpo | Triângulos | Tamanho |
|---|---|---|---|---|
| `esqueleto-guerreiro.glb` | Esqueleto Guerreiro (corpo a corpo, espada + escudo) | ~1,85 m | ~38 mil | 137 KB |
| `cultista-do-eclipse.glb` | Cultista do Eclipse (à distância, cajado com orbe) | ~1,85 m | ~14 mil | 234 KB |
| `bruto-corrompido.glb` | Bruto Corrompido (grande, curvado, lento) | ~2,35 m curvado (2,50 m com espinhos) | ~30 mil | 102 KB |
| `malachar-arauto-do-eclipse.glb` | Malachar, Arauto do Eclipse (chefão) | ~2,90 m (3,35 m com halo/chifres) | ~31 mil | 340 KB |
| `preview-inimigos-chefao.png` | Folha de preview (frente + 3/4, mesma escala) | — | — | — |
| `gerar_modelos.py` | Gerador reproduzível (Python + numpy; Pillow só p/ preview) | — | — | — |

Formato: **GLB (glTF 2.0 binário)**, materiais PBR embutidos
(metallic/roughness/emissive), sem texturas externas — abre direto no
Three.js (`GLTFLoader`), Blender, Babylon etc.

## Escala e pivô

- Unidade: **metros**. **Y para cima**, **+Z é a frente** do personagem.
- Origem da raiz no **chão, entre os pés** (y=0). É só posicionar a raiz no
  chão do mundo e girar em Y para a direção do movimento.
- Pose entregue: pose de combate pronta para exibição (não é T-pose).

## Peças nomeadas para animação

Hierarquia de nós em pt-BR, com pivô em cada articulação:

```
raiz (esqueleto_guerreiro / cultista_do_eclipse / bruto_corrompido / malachar_arauto_do_eclipse)
└─ quadril
   ├─ tronco
   │  ├─ cabeca (→ mandibula, halo_eclipse no Malachar)
   │  ├─ ombro_esq → cotovelo_esq → pulso_esq → mao_esq
   │  ├─ ombro_dir → cotovelo_dir → pulso_dir → mao_dir
   │  │     (arma_espada_enferrujada / cajado / arma_montante pendurados no pulso_dir)
   │  └─ capa / tabardo
   ├─ coxa_esq → joelho_esq → tornozelo_esq
   └─ coxa_dir → joelho_dir → tornozelo_dir
```

Animação procedural sugerida: girar `ombro_*`/`cotovelo_*` para golpes,
`coxa_*`/`joelho_*` em contrafase para andar, `tronco`/`quadril` para peso e
respiração, `capa`/`tabardo` com balanço defasado. Peças de detalhe têm nomes
descritivos (`costela0..4`, `ombreira_camada0..2`, `coroa_ponta0..6`,
`orbe_eclipse`, `gema_peito` etc.) — dá para esconder/trocar por nome.

Exceção: o cultista não tem pernas (manto até o chão, como no preview);
anime o balanço do `quadril`/`tronco` e a barra do manto acompanha.

## Materiais

20 materiais PBR compartilhados: `osso`/`osso_escuro` foscos, `aco` brilhante,
`aco_escuro`, `ferro_enferrujado`, `ouro_velho`, tecidos
(`tecido_roxo/preto/vermelho`, dupla face), `couro`, `madeira`,
`pele_palida`, `pele_bruto`/`pele_bruto_escura`, `cicatriz`, `garra` e os
emissivos do Eclipse (`violeta_eclipse`, `olho_violeta`, `olho_vermelho`).

## Como integrar (Three.js)

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader();
const gltf = await loader.loadAsync('malachar-arauto-do-eclipse.glb');
const malachar = gltf.scene;               // raiz já no chão (y=0), frente = +Z
malachar.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
scene.add(malachar);
const ombroDir = malachar.getObjectByName('ombro_dir'); // animar por nome
```

Para vários inimigos iguais, use `SkeletonUtils.clone` ou simplesmente
carregue uma vez e `scene.clone(true)` (geometrias/materiais são
compartilhados entre as peças do mesmo modelo).

## Regenerar / ajustar

```bash
python3 gerar_modelos.py   # recria os 4 GLB + preview nesta pasta
```

Proporções, poses e cores estão nas funções `esqueleto()`, `cultista()`,
`bruto()` e `malachar()`; materiais no dicionário `MATERIAIS`.

## Limites honestos

- Modelos **procedurais por código** (formas suaves compostas: elipsoides,
  tubos curvos, lathe com dobras, folhas de tecido), sem escultura manual nem
  texturas pintadas — o detalhe vem da geometria e dos materiais PBR.
- Sem rig de ossos (skinning) nem animações embutidas: a animação é por
  rotação dos nós nomeados (hierarquia rígida), suficiente para hack and
  slash estilizado, mas cotovelo/joelho não deformam a malha.
- Preview renderizado por software próprio (luz quente + preenchimento frio,
  sombra de contato, névoa, halo emissivo) — no Three.js com luzes/sombras
  reais o resultado tende a ficar melhor que na folha.
- Contagem de triângulos pensada para celular; se muitos inimigos aparecerem
  juntos, vale instanciar/clonar em vez de recarregar o GLB.
