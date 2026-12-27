# Cinzas de Valdris — kit 3D de ambientes (Agente 3)

Modelos 3D reais e reutilizáveis dos ambientes, em **GLB** (glTF binário), gerados por
`gerar_modelos.py` (trimesh; rode de novo para regenerar tudo, inclusive os previews).

## Convenções

- **Escala:** metros, pensando num herói de ~1,8 m.
- **Eixo:** Y para cima (padrão glTF/Three.js). Frente da peça voltada para **+Z**.
- **Pivô:** centro da base, no chão (`y = 0`). É só posicionar em `(x, 0, z)` e girar em Y.
  Exceções mínimas: raízes das árvores e base das rochas afundam 0,1–0,4 m de propósito
  (assentam no terreno sem flutuar).
- **Materiais:** PBR por cor (sem textura/UV), com **variantes de cor/rugosidade** por bloco/
  telha/galho (pedra, reboco, madeira, telha e casca têm 5 tons cada, viajando no GLB):
  pedra fosca (rugosidade ~0,95), madeira,
  ferro brilhante (metalicidade 0,9 / rugosidade 0,35), ouro, vitral violeta e cristal
  com emissivo, chama com emissivo. Partes fundidas **por material**: 3–25 meshes por peça,
  poucos draw calls.
- **Celular:** peças repetidas (lápides, árvores, tochas, rochas) devem ser clonadas/
  instanciadas (`InstancedMesh` por mesh do GLB, ou `clone()` para poucas cópias).
  Triângulos por peça na tabela; o kit inteiro soma ~62 mil tris — uma cena com dezenas
  de cópias instanciadas fica leve.

## Peças

| Arquivo | Peça | Tamanho (L×A×P, m) | Tris | Colisão sugerida |
|---|---|---|---|---|
| `casa_ruinas.glb` | Casa da vila: paredes de blocos, telhado quebrado com vigas, porta caída, janelas em arco, chaminé, escombros, musgo, rachaduras | 6,6×5,6×6,2 | 16.644 | Caixa 5,6×4,6 (ou 4 paredes) |
| `portao_catedral.glb` | Muro + portão ogival com grade de ferro, 2 torres com ameias e telhado cônico, tochas, olho do Eclipse | 9,9×9,9×2,7 | 8.712 | Caixa 9,6×1,2; vão do portão livre se abrir |
| `fachada_gotica.glb` | Fachada da catedral: vitral ogival violeta, rosácea, contrafortes, pináculos, gárgulas, portal e escadaria | 8,6×12,0×2,6 | 6.984 | Caixa 7,6×1,0 na base |
| `lapide_arredondada.glb` | Lápide de topo redondo com anel e inscrição | 1,1×1,4×0,8 | 1.228 | Caixa 0,8×0,4 |
| `lapide_cruz.glb` | Lápide em cruz com gema violeta | 1,1×1,9×0,8 | 748 | Caixa 0,8×0,5 |
| `lapide_obelisco.glb` | Obelisco quebrado e inclinado | 1,3×1,7×1,0 | 1.692 | Caixa 0,9×0,9 |
| `mausoleu.glb` | Mausoléu com colunas caneladas, grade, urnas e orbe | 4,0×5,2×3,5 | 2.424 | Caixa 3,6×3,2 |
| `arvore_morta_a.glb` | Árvore morta retorcida, galhos finos recursivos, raízes | 3,8×7,6×4,2 | 2.828 | Cilindro r=0,45 no tronco |
| `arvore_morta_b.glb` | Idem, inclinada | 5,0×7,2×4,4 | 2.828 | Cilindro r=0,45 |
| `arvore_morta_c.glb` | Idem, outra silhueta | 3,7×6,6×4,2 | 2.828 | Cilindro r=0,45 |
| `tocha.glb` | Poste de ferro com cesta, garras e chama (mesh estática) | 0,7×3,8×0,7 | 2.288 | Cilindro r=0,25 |
| `bau_loot.glb` | Baú de madeira com tampa curva, cintas de ferro, fechadura de ouro e brilho na fresta | 1,3×1,0×0,9 | 4.168 | Caixa 1,15×0,75 |
| `altar_coracao.glb` | Altar em degraus com runas, garras de ferro e o Coração de Cinzas flutuante com anel e fragmentos | 4,6×3,0×4,6 | 3.292 | Cilindro r=2,3 (degraus) |
| `rochas.glb` | Agrupamento de rochas com ruído e musgo | 2,9×1,7×2,2 | 5.440 | Caixa 2,4×1,8 |

## Previews

- `preview-kit-ambientes.png` — folha com todas as peças nomeadas.
- `preview-diorama-ambientes.png` — as peças juntas como um canto do mundo (catedral,
  portão, casa, mausoléu, altar, árvores, tochas, baú, lápides e rochas sob o eclipse).

Os previews são render **software** (pintor de triângulos em Python) dos próprios GLBs,
com iluminação de verdade simulada: luz quente baixa do eclipse + preenchimento frio,
sombras longas projetadas no chão, névoa por profundidade, especular em ferro/ouro/vitral,
glow dos emissivos e vinheta. No Three.js, replique essa luz (direcional quente baixa +
hemisférica fria + pontos nas tochas) para o mesmo clima com sombras dinâmicas.

## Como integrar (Three.js)

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader();
const gltf = await loader.loadAsync('ambientes/casa_ruinas.glb');
gltf.scene.position.set(x, 0, z);
gltf.scene.rotation.y = rot;
scene.add(gltf.scene);
```

- Repetições: carregue cada GLB **uma vez** e clone/instancie (árvores e lápides variando
  rotação e escala 0,85–1,15 já quebram a repetição).
- Chama da tocha e cristal do altar são meshes emissivas estáticas: anime escala/pulso do
  material emissivo e some partículas/luz pontual na integração. Como as partes são
  fundidas por material, o coração não é um nó separado — se precisar animá-lo sozinho,
  regenere sem `merge_by_material` (as partes nomeadas existem em `gerar_modelos.py`).
- Sem texturas: para subir o nível, aplique as técnicas gráficas do jogo (ruído procedural,
  rugosidade, AO de contato, sombras suaves, volumetria das tochas, color grade) na cena.

## Limites honestos

- Modelos procedurais por código: formas suaves e detalhadas para o tamanho, mas sem
  escultura orgânica nem textura pintada — o acabamento final depende de luz/material da cena.
- Fachada e portão são peças de cenário (frente detalhada, costas simples), não prédios
  exploráveis por dentro. A casa tem interior oco simples atrás da porta.
- Não foi integrado ao jogo (ordem do Luiz: modelos primeiro, aprovação depois).
