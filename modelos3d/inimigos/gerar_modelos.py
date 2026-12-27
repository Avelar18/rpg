#!/usr/bin/env python3
"""
Cinzas de Valdris — modelos 3D dos inimigos e do chefão (Agente 2 de 3).

Gera GLB (glTF 2.0 binário) importável em Three.js (GLTFLoader), Blender etc.,
sem dependências além de numpy + Pillow (Pillow só para a folha de preview).

Convenções: metros, Y para cima, +Z é a frente do personagem, origem no chão
entre os pés. Nós nomeados em pt-BR nos pivôs de animação (ombro, cotovelo...).
Materiais PBR (metallic/roughness/emissive) embutidos no GLB.
"""
import json, math, struct, os
import numpy as np

OUT = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- materiais
# nome: (cor linear RGB, metallic, roughness, emissive RGB, dupla_face)
def srgb(c):
    c = np.array(c, dtype=float) / 255.0
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4))

MATERIAIS = {
    "osso":            (srgb((216, 205, 178)), 0.0, 0.85, (0, 0, 0), False),
    "osso_escuro":     (srgb((150, 138, 112)), 0.0, 0.95, (0, 0, 0), False),
    "cavidade":        (srgb((18, 14, 20)),    0.0, 1.00, (0, 0, 0), False),
    "aco":             (srgb((168, 176, 190)), 0.95, 0.28, (0, 0, 0), False),
    "aco_escuro":      (srgb((52, 54, 66)),    0.90, 0.42, (0, 0, 0), False),
    "ferro_enferrujado":(srgb((112, 78, 58)),  0.55, 0.80, (0, 0, 0), False),
    "ouro_velho":      (srgb((176, 138, 72)),  1.00, 0.38, (0, 0, 0), False),
    "tecido_roxo":     (srgb((62, 40, 92)),    0.0, 0.96, (0, 0, 0), True),
    "tecido_preto":    (srgb((30, 27, 38)),    0.0, 0.98, (0, 0, 0), True),
    "tecido_vermelho": (srgb((96, 32, 40)),    0.0, 0.95, (0, 0, 0), True),
    "couro":           (srgb((92, 62, 42)),    0.0, 0.82, (0, 0, 0), False),
    "madeira":         (srgb((84, 60, 40)),    0.0, 0.90, (0, 0, 0), False),
    "pele_palida":     (srgb((196, 182, 168)), 0.0, 0.75, (0, 0, 0), False),
    "pele_bruto":      (srgb((104, 116, 92)),  0.0, 0.72, (0, 0, 0), False),
    "pele_bruto_escura":(srgb((74, 86, 66)),   0.0, 0.80, (0, 0, 0), False),
    "cicatriz":        (srgb((178, 150, 138)), 0.0, 0.65, (0, 0, 0), False),
    "garra":           (srgb((222, 214, 196)), 0.1, 0.45, (0, 0, 0), False),
    "violeta_eclipse": (srgb((88, 40, 160)),   0.2, 0.30, srgb((150, 70, 255)), False),
    "olho_violeta":    (srgb((40, 10, 70)),    0.0, 0.40, srgb((190, 110, 255)), False),
    "olho_vermelho":   (srgb((60, 8, 8)),      0.0, 0.40, srgb((255, 60, 40)), False),
}

# ---------------------------------------------------------------- geometrias
_cache = {}

def _normais(pos, idx):
    n = np.zeros_like(pos)
    tri = pos[idx]
    fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for k in range(3):
        np.add.at(n, idx[:, k], fn)
    ln = np.linalg.norm(n, axis=1, keepdims=True); ln[ln == 0] = 1
    return (n / ln).astype(np.float32)

def _mesh(pos, idx, suave=True):
    pos = np.asarray(pos, dtype=np.float32); idx = np.asarray(idx, dtype=np.uint32)
    if suave:
        return pos, _normais(pos, idx), idx
    tri = pos[idx].reshape(-1, 3)
    fn = np.cross(tri[1::3] - tri[0::3], tri[2::3] - tri[0::3])
    ln = np.linalg.norm(fn, axis=1, keepdims=True); ln[ln == 0] = 1
    nor = np.repeat(fn / ln, 3, axis=0).astype(np.float32)
    return tri.astype(np.float32), nor, np.arange(len(tri), dtype=np.uint32)

def geom(chave, fabrica):
    if chave not in _cache:
        _cache[chave] = fabrica()
    return chave

def g_esfera(seg=18, aneis=12, teta0=0.0, teta1=math.pi, phi0=0.0, phi1=2 * math.pi, caixa=0.0):
    def f():
        pos, idx = [], []
        for i in range(aneis + 1):
            t = teta0 + (teta1 - teta0) * i / aneis
            for j in range(seg + 1):
                p = phi0 + (phi1 - phi0) * j / seg
                v = np.array([math.sin(t) * math.sin(p), math.cos(t), math.sin(t) * math.cos(p)])
                if caixa:
                    v = np.sign(v) * np.abs(v) ** (1 - caixa)
                pos.append(v)
        for i in range(aneis):
            for j in range(seg):
                a = i * (seg + 1) + j; b = a + seg + 1
                idx += [[a, b, a + 1], [a + 1, b, b + 1]]
        return _mesh(pos, idx)
    return geom(f"esf{seg}_{aneis}_{teta0:.2f}_{teta1:.2f}_{phi0:.2f}_{phi1:.2f}_{caixa}", f)

def g_lathe(perfil, seg=24, ondulacao=0.0, ondas=8, phi0=0.0, phi1=2 * math.pi):
    """perfil: lista de (raio, y). Ondulação radial p/ dobras de tecido."""
    def f():
        pos, idx = [], []
        for (r, y) in perfil:
            for j in range(seg + 1):
                p = phi0 + (phi1 - phi0) * j / seg
                rr = r * (1 + ondulacao * math.cos(ondas * p) * (1 - min(1, abs(y))))
                pos.append([rr * math.sin(p), y, rr * math.cos(p)])
        for i in range(len(perfil) - 1):
            for j in range(seg):
                a = i * (seg + 1) + j; b = a + seg + 1
                idx += [[a, a + 1, b], [a + 1, b + 1, b]]
        return _mesh(pos, idx)
    return geom(f"lat{perfil}_{seg}_{ondulacao}_{ondas}_{phi0:.2f}_{phi1:.2f}", f)

def g_capsula(seg=16):
    perfil = []
    for i in range(7):
        t = -math.pi / 2 + (math.pi / 2) * i / 6
        perfil.append((max(0.001, math.cos(t)), -0.5 + 0.5 * math.sin(t) + 0.5))
    perfil = [(r, y - 0.5) for (r, y) in perfil]  # metade inferior: y -0.5..0
    topo = [(r, -y) for (r, y) in reversed(perfil)]
    return g_lathe(perfil + topo[1:], seg=seg)

def g_cilindro(r2=1.0, seg=14, tampa=True):
    perfil = [(0.001, -0.5), (1.0, -0.5), (r2, 0.5), (0.001, 0.5)] if tampa else [(1.0, -0.5), (r2, 0.5)]
    return g_lathe(perfil, seg=seg)

def g_cone(seg=16):
    return g_lathe([(0.001, -0.5), (1.0, -0.5), (0.001, 0.5)], seg=seg)

def g_toro(r_tubo=0.18, seg=24, seg_tubo=10, arco=2 * math.pi):
    def f():
        pos, idx = [], []
        for i in range(seg + 1):
            u = arco * i / seg
            for j in range(seg_tubo + 1):
                v = 2 * math.pi * j / seg_tubo
                r = 1 + r_tubo * math.cos(v)
                pos.append([r * math.sin(u), r_tubo * math.sin(v), r * math.cos(u)])
        for i in range(seg):
            for j in range(seg_tubo):
                a = i * (seg_tubo + 1) + j; b = a + seg_tubo + 1
                idx += [[a, b, a + 1], [a + 1, b, b + 1]]
        return _mesh(pos, idx)
    return geom(f"toro{r_tubo}_{seg}_{seg_tubo}_{arco:.2f}", f)

def g_tubo_curvo(pontos, r0, r1, seg=10):
    """Tubo ao longo de curva de Bézier quadrática (3 pontos) ou reta (2)."""
    P = [np.array(p, dtype=float) for p in pontos]
    def curva(t):
        if len(P) == 2:
            return P[0] * (1 - t) + P[1] * t, (P[1] - P[0])
        return ((1 - t) ** 2 * P[0] + 2 * (1 - t) * t * P[1] + t ** 2 * P[2],
                2 * (1 - t) * (P[1] - P[0]) + 2 * t * (P[2] - P[1]))
    pos, idx, passos = [], [], 14
    for i in range(passos + 1):
        t = i / passos
        c, tang = curva(t); tang = tang / (np.linalg.norm(tang) + 1e-9)
        ref = np.array([0, 0, 1.0]) if abs(tang[2]) < 0.9 else np.array([1.0, 0, 0])
        n1 = np.cross(tang, ref); n1 /= np.linalg.norm(n1)
        n2 = np.cross(tang, n1)
        r = r0 * (1 - t) + r1 * t
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            pos.append(c + r * (math.cos(a) * n1 + math.sin(a) * n2))
    for i in range(passos):
        for j in range(seg):
            a = i * (seg + 1) + j; b = a + seg + 1
            idx += [[a, b, a + 1], [a + 1, b, b + 1]]
    # ponta fechada
    c, _ = curva(1.0); pos.append(c + np.array([0, 0, 0])); ponta = len(pos) - 1
    base = passos * (seg + 1)
    for j in range(seg):
        idx.append([base + j, ponta, base + j + 1])
    return _mesh(pos, idx)

def g_lamina(comprimento=1.0, largura=0.09, espessura=0.014):
    """Lâmina de espada ao longo de +Y, ponta no topo, seção losangular."""
    L, W, T = comprimento, largura / 2, espessura / 2
    secoes = [(0.0, W, T), (L * 0.82, W * 0.92, T * 0.9), (L, 0.001, 0.001)]
    pos, idx = [], []
    for (y, w, t) in secoes:
        pos += [[-w, y, 0], [0, y, t], [w, y, 0], [0, y, -t]]
    for i in range(len(secoes) - 1):
        for j in range(4):
            a = i * 4 + j; b = i * 4 + (j + 1) % 4
            idx += [[a, b, a + 4], [b, b + 4, a + 4]]
    return geom(f"lamina{comprimento}_{largura}_{espessura}", lambda: _mesh(pos, idx, suave=False))

def g_folha(largura, comprimento, curva=0.35, rasgo=0.0, seg_x=10, seg_y=12):
    """Folha de tecido (capa/tabardo) pendurada de y=0 até y=-comprimento, curvando p/ -Z."""
    pos, idx = [], []
    for i in range(seg_y + 1):
        v = i / seg_y
        for j in range(seg_x + 1):
            u = j / seg_x
            x = (u - 0.5) * largura * (0.75 + 0.45 * v)
            comp = comprimento * (1 - rasgo * (0.5 + 0.5 * math.sin(u * 19.0)) * v ** 3)
            y = -comp * v
            z = -curva * comprimento * v ** 1.6 - 0.06 * math.cos((u - 0.5) * math.pi) * v
            pos.append([x, y, z])
    for i in range(seg_y):
        for j in range(seg_x):
            a = i * (seg_x + 1) + j; b = a + seg_x + 1
            idx += [[a, a + 1, b], [a + 1, b + 1, b]]
    return geom(f"folha{largura}_{comprimento}_{curva}_{rasgo}_{seg_x}_{seg_y}",
                lambda: _mesh(pos, idx))

# ---------------------------------------------------------------- cena / nós
def rot_euler(rx=0, ry=0, rz=0):
    rx, ry, rz = map(math.radians, (rx, ry, rz))
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    return Rz @ Ry @ Rx

def rot_entre(direcao):
    """Matriz que leva +Y para a direção dada."""
    d = np.array(direcao, dtype=float); d /= np.linalg.norm(d)
    y = np.array([0, 1.0, 0])
    v = np.cross(y, d); c = float(np.dot(y, d))
    if np.linalg.norm(v) < 1e-8:
        return np.eye(3) if c > 0 else np.diag([1, -1, -1.0])
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx * (1 / (1 + c))

class No:
    def __init__(self, nome, pos=(0, 0, 0), rot=None, escala=(1, 1, 1), malha=None):
        self.nome = nome; self.pos = np.array(pos, dtype=float)
        self.rot = rot if rot is not None else np.eye(3)
        self.escala = np.array(escala, dtype=float)
        self.malha = malha  # (chave_geometria_ou_arrays, material)
        self.filhos = []
    def add(self, filho):
        self.filhos.append(filho); return filho
    def matriz(self):
        M = np.eye(4); M[:3, :3] = self.rot @ np.diag(self.escala); M[:3, 3] = self.pos
        return M

def peca(pai, nome, geo, mat, pos=(0, 0, 0), escala=(1, 1, 1), rot=None):
    return pai.add(No(nome, pos, rot, escala, (geo, mat)))

def elipsoide(pai, nome, pos, raios, mat, rot=None, caixa=0.0):
    return peca(pai, nome, g_esfera(caixa=caixa), mat, pos, raios, rot)

def osso_entre(pai, nome, p1, p2, r, mat, r2=None, botoes=0.0):
    """Cápsula/cilindro afunilado entre dois pontos (ossos, membros, hastes)."""
    p1, p2 = np.array(p1, float), np.array(p2, float)
    d = p2 - p1; comp = np.linalg.norm(d)
    geo = g_cilindro(1.0) if r2 is None else g_cilindro(r2 / r)
    no = peca(pai, nome, geo, mat, (p1 + p2) / 2, (r, comp, r), rot_entre(d))
    if botoes:
        elipsoide(pai, nome + "_cabeca_a", p1, (r * botoes,) * 3, mat)
        elipsoide(pai, nome + "_cabeca_b", p2, (r * botoes * 0.9,) * 3, mat)
    return no

def cone_entre(pai, nome, p1, p2, r, mat):
    p1, p2 = np.array(p1, float), np.array(p2, float)
    d = p2 - p1
    return peca(pai, nome, g_cone(), mat, (p1 + p2) / 2, (r, np.linalg.norm(d), r), rot_entre(d))

def tubo(pai, nome, pontos, r0, r1, mat):
    arrays = g_tubo_curvo(pontos, r0, r1)
    chave = f"tubo_{nome}_{id(arrays)}"
    _cache[chave] = arrays
    return peca(pai, nome, chave, mat)

def grupo(pai, nome, pos=(0, 0, 0), rot=None):
    return pai.add(No(nome, pos, rot))

# ---------------------------------------------------------------- ESQUELETO
def mao_esqueleto(pai, lado):
    mao = grupo(pai, "mao_" + lado)
    elipsoide(mao, "palma", (0, -0.03, 0), (0.035, 0.05, 0.016), "osso")
    for i, dx in enumerate((-0.027, -0.009, 0.009, 0.027)):
        base = np.array([dx, -0.075, 0.0])
        meio = base + [0, -0.045, 0.018]; ponta = meio + [0, -0.028, 0.038]
        osso_entre(mao, f"dedo{i}_a", base, meio, 0.0075, "osso")
        osso_entre(mao, f"dedo{i}_b", meio, ponta, 0.006, "osso")
    osso_entre(mao, "polegar", (0.035 if lado == "dir" else -0.035, -0.04, 0.01),
               (0.055 if lado == "dir" else -0.055, -0.085, 0.035), 0.0075, "osso")
    return mao

def esqueleto():
    raiz = No("esqueleto_guerreiro")
    quadril = grupo(raiz, "quadril", (0, 0.98, 0))
    # pelve
    elipsoide(quadril, "sacro", (0, 0.02, -0.02), (0.075, 0.09, 0.05), "osso")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(quadril, "ilio_" + s, (sx * 0.105, 0.045, 0), (0.075, 0.085, 0.045), "osso",
                  rot_euler(0, sx * -18, sx * 22))
        elipsoide(quadril, "cabeca_femur_" + s, (sx * 0.10, -0.03, 0), (0.042,) * 3, "osso")
    # farrapos de tecido na cintura
    peca(quadril, "farrapos", g_lathe([(0.13, 0.06), (0.17, -0.10), (0.20, -0.26)],
         seg=22, ondulacao=0.16, ondas=7), "tecido_vermelho", (0, 0, 0), (1, 1, 0.82))
    peca(quadril, "cinto", g_toro(0.16), "couro", (0, 0.07, 0), (0.155, 0.155, 0.125))

    tronco = grupo(quadril, "tronco", (0, 0.06, 0), rot_euler(6, -8, 0))
    for i in range(5):  # vértebras
        elipsoide(tronco, f"vertebra{i}", (0, 0.05 + i * 0.085, -0.055 - i * 0.004),
                  (0.038, 0.030, 0.034), "osso_escuro")
    for i in range(5):  # costelas: arcos elípticos
        y = 0.16 + i * 0.075
        r = 0.155 - abs(i - 2) * 0.016
        peca(tronco, f"costela{i}", g_toro(0.055, seg=30, seg_tubo=8), "osso",
             (0, y, 0.005), (r, r * 0.78, r * 1.12), rot_euler(-i * 3, 0, 0))
    osso_entre(tronco, "esterno", (0, 0.14, 0.145), (0, 0.46, 0.125), 0.020, "osso")
    elipsoide(tronco, "nucleo_eclipse", (0, 0.30, 0.02), (0.038,) * 3, "violeta_eclipse")
    for s, sx in (("esq", 1), ("dir", -1)):
        osso_entre(tronco, "clavicula_" + s, (sx * 0.03, 0.50, 0.10), (sx * 0.20, 0.50, 0.03),
                   0.016, "osso", botoes=1.5)
        elipsoide(tronco, "omoplata_" + s, (sx * 0.11, 0.42, -0.115), (0.075, 0.10, 0.022),
                  "osso_escuro", rot_euler(0, sx * 20, sx * -14))
    # ombreira enferrujada só no ombro esquerdo
    peca(tronco, "ombreira_esq", g_esfera(teta1=1.85), "ferro_enferrujado",
         (0.225, 0.53, 0), (0.105, 0.09, 0.105), rot_euler(0, 0, -18))
    peca(tronco, "ombreira_esq_borda", g_toro(0.07, seg=24, seg_tubo=8), "ferro_enferrujado",
         (0.235, 0.475, 0), (0.10, 0.10, 0.10), rot_euler(0, 0, -18))

    cabeca = grupo(tronco, "cabeca", (0, 0.56, 0.01), rot_euler(4, 14, 6))
    osso_entre(cabeca, "pescoco", (0, -0.05, -0.02), (0, 0.03, 0), 0.030, "osso_escuro")
    elipsoide(cabeca, "cranio", (0, 0.16, -0.01), (0.088, 0.105, 0.098), "osso")
    elipsoide(cabeca, "rosto", (0, 0.075, 0.045), (0.072, 0.070, 0.070), "osso")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(cabeca, "orbita_" + s, (sx * 0.034, 0.115, 0.098), (0.026, 0.030, 0.020), "cavidade")
        elipsoide(cabeca, "olho_" + s, (sx * 0.034, 0.115, 0.108), (0.011,) * 3, "olho_violeta")
        elipsoide(cabeca, "macas_" + s, (sx * 0.066, 0.075, 0.070), (0.028, 0.022, 0.030), "osso")
    cone_entre(cabeca, "nariz", (0, 0.085, 0.105), (0, 0.045, 0.085), 0.016, "cavidade")
    for i in range(7):  # dentes superiores
        x = -0.036 + i * 0.012
        elipsoide(cabeca, f"dente_sup{i}", (x, 0.018, 0.088 - abs(x) * 0.35),
                  (0.0055, 0.016, 0.007), "osso", caixa=0.5)
    mandibula = grupo(cabeca, "mandibula", (0, 0.045, -0.01), rot_euler(16, 0, 0))
    peca(mandibula, "queixo", g_toro(0.16, seg=22, seg_tubo=8, arco=math.pi * 1.05), "osso",
         (0, -0.035, 0.035), (0.062, 0.045, 0.075))
    for i in range(6):
        x = -0.030 + i * 0.012
        elipsoide(mandibula, f"dente_inf{i}", (x, -0.012, 0.095 - abs(x) * 0.3),
                  (0.005, 0.013, 0.006), "osso", caixa=0.5)

    # braços (pose de combate: espada erguida à direita)
    poses = {"dir": ((-0.215, 0.50, 0.02), (-0.13, -0.24, 0.10), (0.05, -0.16, 0.16)),
             "esq": ((0.215, 0.50, 0.02), (0.17, -0.23, -0.04), (0.10, -0.20, 0.12))}
    for s, (ombro_p, cotovelo_rel, pulso_rel) in poses.items():
        ombro = grupo(tronco, "ombro_" + s, ombro_p)
        elipsoide(ombro, "cabeca_umero", (0, 0, 0), (0.040,) * 3, "osso")
        osso_entre(ombro, "umero", (0, 0, 0), cotovelo_rel, 0.021, "osso", botoes=1.7)
        cotovelo = grupo(ombro, "cotovelo_" + s, cotovelo_rel)
        perp = np.array([0.018, 0, 0.012]) if s == "dir" else np.array([-0.018, 0, 0.012])
        osso_entre(cotovelo, "radio", perp, np.array(pulso_rel) + perp * 0.5, 0.013, "osso", botoes=1.6)
        osso_entre(cotovelo, "ulna", -perp, np.array(pulso_rel) - perp * 0.5, 0.013, "osso", botoes=1.6)
        pulso = grupo(cotovelo, "pulso_" + s, pulso_rel)
        mao_esqueleto(pulso, s)
        if s == "esq":
            escudo = grupo(cotovelo, "escudo_redondo", np.array(pulso_rel) * 0.55 + [0.10, 0, 0.05],
                           rot_euler(0, 62, 8))
            peca(escudo, "escudo_disco", g_lathe([(0.001, 0.045), (0.16, 0.035), (0.27, 0.0), (0.285, -0.03)],
                 seg=26), "ferro_enferrujado", (0, 0, 0), (1, 1, 1), rot_euler(90, 0, 0))
            peca(escudo, "escudo_borda", g_toro(0.06, seg=26, seg_tubo=8), "aco_escuro",
                 (0, 0, -0.01), (0.285, 0.285, 0.285), rot_euler(90, 0, 0))
            elipsoide(escudo, "escudo_boss", (0, 0, 0.05), (0.07, 0.07, 0.045), "aco_escuro")
            elipsoide(escudo, "escudo_gema", (0, 0, 0.095), (0.028,) * 3, "violeta_eclipse")
        if s == "dir":
            arma = grupo(pulso, "arma_espada_enferrujada", (0, -0.05, 0.02), rot_euler(-12, 0, 34))
            peca(arma, "lamina", g_lamina(0.78, 0.075, 0.012), "ferro_enferrujado", (0, 0.06, 0))
            osso_entre(arma, "guarda", (-0.085, 0.055, 0), (0.085, 0.055, 0), 0.013, "aco_escuro", botoes=1.3)
            osso_entre(arma, "cabo", (0, -0.09, 0), (0, 0.055, 0), 0.017, "couro")
            elipsoide(arma, "pomo", (0, -0.115, 0), (0.026,) * 3, "aco_escuro")

    # pernas em passo
    pernas = {"dir": ((-0.10, -0.03, 0), (-0.03, -0.44, 0.13), (0.01, -0.45, -0.05)),
              "esq": ((0.10, -0.03, 0), (0.05, -0.44, -0.10), (0.03, -0.44, 0.06))}
    for s, (quadril_p, joelho_rel, tornozelo_rel) in pernas.items():
        coxa = grupo(quadril, "coxa_" + s, quadril_p)
        osso_entre(coxa, "femur", (0, 0, 0), joelho_rel, 0.027, "osso", botoes=1.9)
        joelho = grupo(coxa, "joelho_" + s, joelho_rel)
        elipsoide(joelho, "patela", (0, 0, 0.035), (0.032, 0.038, 0.018), "osso")
        osso_entre(joelho, "tibia", (0.016, 0, 0), np.array(tornozelo_rel) + [0.012, 0, 0], 0.020, "osso", botoes=1.8)
        osso_entre(joelho, "fibula", (-0.022, -0.02, -0.01), np.array(tornozelo_rel) + [-0.018, 0.01, 0], 0.011, "osso")
        tornozelo = grupo(joelho, "tornozelo_" + s, tornozelo_rel)
        osso_entre(tornozelo, "calcanhar", (0, -0.01, -0.03), (0, -0.055, 0.03), 0.020, "osso")
        for i, dx in enumerate((-0.030, -0.010, 0.010, 0.030)):
            osso_entre(tornozelo, f"dedo_pe{i}", (dx, -0.055, 0.04), (dx * 1.25, -0.065, 0.13), 0.009, "osso")
    return raiz

# ---------------------------------------------------------------- CULTISTA
def cultista():
    raiz = No("cultista_do_eclipse")
    quadril = grupo(raiz, "quadril", (0, 0.95, 0))
    # manto longo com dobras (lathe ondulado), da cintura ao chão
    peca(quadril, "manto_saia", g_lathe(
        [(0.155, 0.10), (0.185, -0.18), (0.235, -0.52), (0.30, -0.82), (0.335, -0.945)],
        seg=36, ondulacao=0.055, ondas=9), "tecido_roxo", (0, 0, 0), (1, 1, 0.86))
    peca(quadril, "manto_barra", g_toro(0.05, seg=36, seg_tubo=8), "ouro_velho",
         (0, -0.92, 0), (0.325, 0.325, 0.28))
    peca(quadril, "cinto", g_toro(0.14, seg=28, seg_tubo=10), "couro",
         (0, 0.10, 0), (0.165, 0.165, 0.14))
    elipsoide(quadril, "fivela", (0, 0.10, 0.15), (0.035, 0.028, 0.012), "ouro_velho", caixa=0.4)
    for s, sx in (("esq", 1), ("dir", -1)):  # bolsas e frasco no cinto
        elipsoide(quadril, "bolsa_" + s, (sx * 0.16, -0.02, 0.06), (0.045, 0.06, 0.035), "couro", caixa=0.35)
    elipsoide(quadril, "frasco", (-0.13, -0.05, 0.11), (0.024, 0.038, 0.024), "violeta_eclipse")

    tronco = grupo(quadril, "tronco", (0, 0.08, 0), rot_euler(3, 6, 0))
    peca(tronco, "manto_torso", g_lathe(
        [(0.165, 0.0), (0.175, 0.20), (0.19, 0.38), (0.165, 0.52), (0.09, 0.60)],
        seg=32, ondulacao=0.03, ondas=9), "tecido_roxo", (0, 0, 0), (1, 1, 0.80))
    # faixa diagonal e amuleto do Eclipse
    elipsoide(tronco, "faixa", (0, 0.30, 0.125), (0.20, 0.045, 0.045), "tecido_vermelho",
              rot_euler(0, 0, 38), caixa=0.45)
    peca(tronco, "amuleto_anel", g_toro(0.16, seg=24, seg_tubo=8), "ouro_velho",
         (0, 0.36, 0.155), (0.045, 0.045, 0.045), rot_euler(90, 0, 0))
    elipsoide(tronco, "amuleto_gema", (0, 0.36, 0.155), (0.026, 0.032, 0.016), "violeta_eclipse")
    # manto curto sobre os ombros + capa
    peca(tronco, "mantilha", g_lathe([(0.10, 0.62), (0.24, 0.50), (0.30, 0.34)],
         seg=32, ondulacao=0.05, ondas=9), "tecido_roxo", (0, 0, -0.01), (1, 1, 0.84))
    capa = grupo(tronco, "capa", (0, 0.58, -0.13), rot_euler(6, 0, 0))
    peca(capa, "capa_tecido", g_folha(0.52, 1.30, curva=0.16, rasgo=0.22), "tecido_preto")

    cabeca = grupo(tronco, "cabeca", (0, 0.60, 0.01), rot_euler(8, -10, 0))
    elipsoide(cabeca, "rosto_sombra", (0, 0.10, 0.015), (0.072, 0.095, 0.078), "cavidade")
    elipsoide(cabeca, "queixo_palido", (0, 0.005, 0.055), (0.042, 0.045, 0.045), "pele_palida")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(cabeca, "olho_" + s, (sx * 0.030, 0.115, 0.088), (0.015, 0.011, 0.010), "olho_violeta")
    # capuz: casca parcial + ponta caída atrás
    peca(cabeca, "capuz", g_esfera(seg=26, aneis=16, teta1=2.35, phi0=0.55, phi1=2 * math.pi - 0.55),
         "tecido_roxo", (0, 0.115, -0.015), (0.115, 0.135, 0.12), rot_euler(-8, 0, 0))
    cone_entre(cabeca, "capuz_ponta", (0, 0.20, -0.09), (0, 0.02, -0.24), 0.055, "tecido_roxo")
    peca(cabeca, "capuz_borda", g_toro(0.10, seg=26, seg_tubo=8, arco=math.pi * 1.5), "ouro_velho",
         (0, 0.115, 0.045), (0.105, 0.125, 0.105), rot_euler(90, 0, 135))

    # braços com mangas largas; direito segura o cajado, esquerdo conjura
    poses = {"dir": ((-0.20, 0.50, 0.01), (-0.10, -0.26, 0.10), (0.02, -0.20, 0.13)),
             "esq": ((0.20, 0.50, 0.01), (0.16, -0.22, 0.06), (0.06, -0.10, 0.24))}
    for s, (ombro_p, cotovelo_rel, pulso_rel) in poses.items():
        ombro = grupo(tronco, "ombro_" + s, ombro_p)
        osso_entre(ombro, "manga_braco", (0, 0.02, 0), cotovelo_rel, 0.062, "tecido_roxo", r2=0.048)
        cotovelo = grupo(ombro, "cotovelo_" + s, cotovelo_rel)
        osso_entre(cotovelo, "manga_antebraco", (0, 0, 0), pulso_rel, 0.048, "tecido_roxo", r2=0.075)
        pulso = grupo(cotovelo, "pulso_" + s, pulso_rel)
        mao = grupo(pulso, "mao_" + s)
        elipsoide(mao, "palma", (0, -0.035, 0.01), (0.034, 0.048, 0.020), "pele_palida")
        for i, dx in enumerate((-0.024, -0.008, 0.008, 0.024)):
            base = np.array([dx, -0.075, 0.015])
            osso_entre(mao, f"dedo{i}", base, base + [dx * 0.4, -0.055, 0.030], 0.008, "pele_palida")
        if s == "dir":
            cajado = grupo(pulso, "cajado", (0, -0.04, 0.03), rot_euler(4, 0, 5))
            tubo(cajado, "haste", [(0, -1.02, 0), (0.035, -0.2, 0), (0, 0.62, 0)], 0.021, 0.016, "madeira")
            for i, ang in enumerate((0, 120, 240)):  # garras que seguram o orbe
                a = math.radians(ang)
                tubo(cajado, f"garra_cajado{i}",
                     [(0.045 * math.sin(a), 0.60, 0.045 * math.cos(a)),
                      (0.085 * math.sin(a), 0.74, 0.085 * math.cos(a)),
                      (0.030 * math.sin(a), 0.86, 0.030 * math.cos(a))], 0.013, 0.004, "aco_escuro")
            peca(cajado, "anel_orbe", g_toro(0.07, seg=26, seg_tubo=8), "ouro_velho",
                 (0, 0.745, 0), (0.082, 0.082, 0.082), rot_euler(72, 0, 18))
            elipsoide(cajado, "orbe_eclipse", (0, 0.745, 0), (0.062,) * 3, "violeta_eclipse")
    tubo(tronco, "filete_frontal", [(0, 0.52, 0.145), (0, 0.1, 0.165), (0, -0.75, 0.27)],
         0.012, 0.012, "ouro_velho")
    livro = grupo(quadril, "livro_do_eclipse", (0.20, -0.10, 0.10), rot_euler(8, -24, 10))
    elipsoide(livro, "livro_capa", (0, 0, 0), (0.085, 0.115, 0.035), "tecido_vermelho", caixa=0.55)
    elipsoide(livro, "livro_paginas", (0.012, 0, 0.012), (0.075, 0.105, 0.030), "osso", caixa=0.55)
    elipsoide(livro, "livro_emblema", (0, 0, 0.042), (0.032, 0.032, 0.010), "violeta_eclipse")
    # pés sob o manto
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(raiz, "sapato_" + s, (sx * 0.11, 0.035, 0.20), (0.05, 0.035, 0.11), "couro")
    return raiz

# ---------------------------------------------------------------- BRUTO
def bruto():
    raiz = No("bruto_corrompido")
    quadril = grupo(raiz, "quadril", (0, 1.19, -0.05))
    elipsoide(quadril, "pelve", (0, 0, 0), (0.30, 0.22, 0.23), "pele_bruto")
    peca(quadril, "tanga_couro", g_lathe([(0.30, 0.10), (0.34, -0.12), (0.37, -0.34)],
         seg=26, ondulacao=0.10, ondas=7), "couro", (0, 0, 0), (1, 1, 0.85))
    peca(quadril, "cinto", g_toro(0.13, seg=30, seg_tubo=10), "couro",
         (0, 0.12, 0), (0.315, 0.315, 0.27))
    elipsoide(quadril, "fivela_cranio", (0, 0.12, 0.285), (0.07, 0.08, 0.045), "osso")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(quadril, "fivela_orbita_" + s, (sx * 0.028, 0.135, 0.325), (0.016, 0.019, 0.010), "cavidade")

    tronco = grupo(quadril, "tronco", (0, 0.10, 0.02), rot_euler(24, -6, 0))  # curvado
    elipsoide(tronco, "abdomen", (0, 0.22, 0.03), (0.30, 0.30, 0.26), "pele_bruto")
    elipsoide(tronco, "peito", (0, 0.55, 0.05), (0.40, 0.30, 0.28), "pele_bruto")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(tronco, "peitoral_" + s, (sx * 0.19, 0.58, 0.26), (0.20, 0.16, 0.13), "pele_bruto")
        elipsoide(tronco, "trapezio_" + s, (sx * 0.24, 0.82, -0.08), (0.24, 0.18, 0.20), "pele_bruto_escura")
    elipsoide(tronco, "corcunda", (0, 0.78, -0.20), (0.34, 0.30, 0.24), "pele_bruto_escura")
    # espinhos de osso na espinha e ombros
    for i in range(5):
        cone_entre(tronco, f"espinho_costas{i}", (0, 0.42 + i * 0.13, -0.34 + i * 0.015),
                   (0, 0.58 + i * 0.13, -0.52), 0.045 - i * 0.004, "osso_escuro")
    # cicatrizes e veias do Eclipse
    for i, (p1, p2) in enumerate(((( -0.28, 0.72, 0.30), (-0.05, 0.48, 0.36)),
                                  ((0.10, 0.80, 0.30), (0.30, 0.58, 0.28)),
                                  ((-0.15, 0.38, 0.30), (0.08, 0.30, 0.32)))):
        osso_entre(tronco, f"cicatriz{i}", p1, p2, 0.010, "cicatriz")
    for i in range(3):
        for s, sx in (("esq", 1), ("dir", -1)):
            elipsoide(tronco, f"abdominal_{s}{i}", (sx * 0.11, 0.08 + i * 0.14, 0.265 - i * 0.015),
                      (0.105, 0.075, 0.07), "pele_bruto")
    tubo(tronco, "veia_eclipse_peito", [(-0.05, 0.85, 0.28), (0.06, 0.62, 0.36), (-0.02, 0.38, 0.33)],
         0.010, 0.007, "violeta_eclipse")
    elipsoide(tronco, "cristal_peito", (0.02, 0.66, 0.335), (0.035, 0.055, 0.025), "violeta_eclipse",
              rot_euler(0, 0, 20))

    cabeca = grupo(tronco, "cabeca", (0, 0.88, 0.16), rot_euler(-14, 8, 0))
    elipsoide(cabeca, "cranio", (0, 0.10, 0), (0.155, 0.165, 0.165), "pele_bruto")
    elipsoide(cabeca, "sobrancelha", (0, 0.155, 0.135), (0.145, 0.055, 0.070), "pele_bruto_escura")
    elipsoide(cabeca, "focinho", (0, 0.045, 0.125), (0.115, 0.085, 0.095), "pele_bruto")
    elipsoide(cabeca, "nariz", (0, 0.095, 0.20), (0.045, 0.035, 0.035), "pele_bruto_escura")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(cabeca, "olho_" + s, (sx * 0.062, 0.135, 0.165), (0.020, 0.016, 0.014), "olho_vermelho")
        cone_entre(cabeca, "orelha_" + s, (sx * 0.14, 0.14, -0.02), (sx * 0.24, 0.24, -0.05), 0.040, "pele_bruto")
        cone_entre(cabeca, "presa_" + s, (sx * 0.075, -0.045, 0.17), (sx * 0.085, 0.075, 0.19), 0.024, "garra")
        cone_entre(cabeca, "chifre_testa_" + s, (sx * 0.10, 0.24, 0.02), (sx * 0.16, 0.38, -0.06), 0.032, "osso_escuro")
    peca(cabeca, "anel_nariz", g_toro(0.14, seg=18, seg_tubo=8), "ouro_velho",
         (0, 0.045, 0.215), (0.045, 0.045, 0.045), rot_euler(90, 0, 0))
    mandibula = grupo(cabeca, "mandibula", (0, -0.02, 0.02), rot_euler(10, 0, 0))
    elipsoide(mandibula, "queixo", (0, -0.055, 0.10), (0.115, 0.065, 0.115), "pele_bruto_escura")
    for i in range(5):
        x = -0.06 + i * 0.03
        cone_entre(mandibula, f"dente{i}", (x, -0.02, 0.185), (x, 0.035, 0.195), 0.013, "garra")

    # braços enormes, punhos perto do chão
    poses = {"dir": ((-0.44, 0.72, 0.02), (-0.22, -0.52, 0.10), (-0.06, -0.52, 0.16)),
             "esq": ((0.44, 0.72, 0.02), (0.24, -0.50, -0.06), (0.10, -0.50, 0.10))}
    for s, (ombro_p, cotovelo_rel, pulso_rel) in poses.items():
        ombro = grupo(tronco, "ombro_" + s, ombro_p)
        elipsoide(ombro, "deltoide", (0, 0, 0), (0.21, 0.23, 0.21), "pele_bruto")
        for i in range(3):
            cone_entre(ombro, f"espinho_ombro{i}", (0, 0.16, -0.08 + i * 0.08),
                       ((0.10 if s == "esq" else -0.10), 0.34, -0.12 + i * 0.08), 0.032, "osso_escuro")
        meio = np.array(cotovelo_rel) * 0.5
        elipsoide(ombro, "biceps", meio + [0, 0.02, 0.05], (0.175, 0.26, 0.175), "pele_bruto",
                  rot=rot_entre(cotovelo_rel))
        cotovelo = grupo(ombro, "cotovelo_" + s, cotovelo_rel)
        elipsoide(cotovelo, "antebraco", np.array(pulso_rel) * 0.5, (0.20, 0.30, 0.20), "pele_bruto_escura",
                  rot=rot_entre(pulso_rel))
        tubo(cotovelo, "veia_eclipse_braco",
             [(0.10, -0.05, 0.14), (np.array(pulso_rel) * 0.55 + [0.12, 0, 0.13]).tolist(),
              (np.array(pulso_rel) + [0.06, 0.02, 0.10]).tolist()], 0.009, 0.006, "violeta_eclipse")
        if s == "esq":  # corrente e grilhão quebrado
            for i in range(4):
                t = 0.25 + i * 0.18
                p = np.array(pulso_rel) * t
                peca(cotovelo, f"elo_corrente{i}", g_toro(0.10, seg=18, seg_tubo=8), "aco_escuro",
                     p, (0.205, 0.205, 0.205), rot=rot_entre(pulso_rel) @ rot_euler(90, 0, i * 40))
        pulso = grupo(cotovelo, "pulso_" + s, pulso_rel)
        mao = grupo(pulso, "mao_" + s)
        elipsoide(mao, "punho", (0, -0.10, 0.03), (0.155, 0.14, 0.16), "pele_bruto")
        for i, dx in enumerate((-0.105, -0.035, 0.035, 0.105)):
            elipsoide(mao, f"articulacao{i}", (dx, -0.20, 0.10), (0.048, 0.055, 0.06), "pele_bruto_escura")
            cone_entre(mao, f"garra{i}", (dx, -0.23, 0.13), (dx * 1.1, -0.34, 0.20), 0.026, "garra")
        sx = 1 if s == "esq" else -1
        elipsoide(mao, "polegar", (sx * 0.15, -0.12, 0.10), (0.05, 0.09, 0.055), "pele_bruto",
                  rot_euler(0, 0, sx * -30))

    pernas = {"dir": ((-0.20, -0.08, 0), (-0.10, -0.48, 0.16), (0.02, -0.50, -0.10)),
              "esq": ((0.20, -0.08, 0), (0.12, -0.48, -0.08), (0.04, -0.50, 0.08))}
    for s, (quadril_p, joelho_rel, tornozelo_rel) in pernas.items():
        coxa = grupo(quadril, "coxa_" + s, quadril_p)
        elipsoide(coxa, "coxa_musculo", np.array(joelho_rel) * 0.5, (0.20, 0.30, 0.21), "pele_bruto",
                  rot=rot_entre(joelho_rel))
        joelho = grupo(coxa, "joelho_" + s, joelho_rel)
        elipsoide(joelho, "canela", np.array(tornozelo_rel) * 0.5 + [0, 0, -0.03],
                  (0.145, 0.27, 0.15), "pele_bruto_escura", rot=rot_entre(tornozelo_rel))
        tornozelo = grupo(joelho, "tornozelo_" + s, tornozelo_rel)
        elipsoide(tornozelo, "pe", (0, -0.055, 0.09), (0.13, 0.07, 0.20), "pele_bruto")
        for i, dx in enumerate((-0.085, -0.028, 0.028, 0.085)):
            elipsoide(tornozelo, f"dedo_pe{i}", (dx, -0.075, 0.26), (0.038, 0.035, 0.06), "pele_bruto_escura")
            cone_entre(tornozelo, f"garra_pe{i}", (dx, -0.08, 0.30), (dx, -0.105, 0.40), 0.020, "garra")
    return raiz

# ---------------------------------------------------------------- MALACHAR
def malachar():
    raiz = No("malachar_arauto_do_eclipse")
    quadril = grupo(raiz, "quadril", (0, 1.48, 0))
    elipsoide(quadril, "pelve_armadura", (0, 0, 0), (0.30, 0.22, 0.24), "aco_escuro")
    for i in range(3):  # saiote de placas (faulds)
        peca(quadril, f"placa_cintura{i}", g_lathe(
            [(0.30 + i * 0.035, 0.06 - i * 0.11), (0.335 + i * 0.035, -0.05 - i * 0.11)],
            seg=30), "aco_escuro" if i % 2 == 0 else "aco", (0, 0, 0), (1, 1, 0.85))
        peca(quadril, f"placa_cintura{i}_filete", g_toro(0.035, seg=30, seg_tubo=8), "ouro_velho",
             (0, -0.05 - i * 0.11, 0), (0.335 + i * 0.035, 0.335 + i * 0.035, (0.335 + i * 0.035) * 0.85))
    tabardo = grupo(quadril, "tabardo", (0, 0.02, 0.345), rot_euler(4, 0, 0))
    peca(tabardo, "tabardo_tecido", g_folha(0.34, 0.78, curva=-0.05, rasgo=0.18), "tecido_roxo")
    peca(tabardo, "tabardo_emblema", g_toro(0.14, seg=26, seg_tubo=8), "violeta_eclipse",
         (0, -0.30, 0.035), (0.085, 0.085, 0.085), rot_euler(90, 0, 0))
    elipsoide(tabardo, "tabardo_emblema_centro", (0, -0.30, 0.03), (0.045, 0.045, 0.018), "cavidade")

    tronco = grupo(quadril, "tronco", (0, 0.10, 0), rot_euler(2, -5, 0))
    peca(tronco, "couraca", g_lathe(
        [(0.27, 0.0), (0.32, 0.28), (0.375, 0.55), (0.35, 0.78), (0.24, 0.94), (0.13, 1.0)],
        seg=34), "aco_escuro", (0, 0, 0), (1, 1, 0.82))
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(tronco, "peitoral_" + s, (sx * 0.17, 0.66, 0.25), (0.20, 0.17, 0.085), "aco_escuro",
                  rot_euler(0, sx * 16, sx * -8))
    elipsoide(tronco, "gema_peito", (0, 0.62, 0.315), (0.055, 0.085, 0.035), "violeta_eclipse")
    peca(tronco, "gema_moldura", g_toro(0.09, seg=26, seg_tubo=8), "ouro_velho",
         (0, 0.62, 0.315), (0.085, 0.115, 0.085), rot_euler(90, 0, 0))
    for i in range(3):  # nervuras ornamentais do abdômen
        peca(tronco, f"nervura{i}", g_toro(0.045, seg=30, seg_tubo=8, arco=math.pi * 1.15), "aco",
             (0, 0.16 + i * 0.13, 0.02), (0.30 + i * 0.02, 0.30, 0.26), rot_euler(0, 155, 0))
    for i in range(7):
        t = i / 6
        peca(tronco, f"corrente_peito{i}", g_toro(0.16, seg=14, seg_tubo=6), "ouro_velho",
             (-0.26 + 0.52 * t, 0.86 - 0.16 * math.sin(t * math.pi), 0.30),
             (0.038, 0.038, 0.038), rot_euler(90, 0, i * 55))
    peca(tronco, "gola_pele", g_toro(0.42, seg=26, seg_tubo=10), "tecido_preto",
         (0, 0.96, -0.02), (0.24, 0.24, 0.21))
    # gola alta e capa longa rasgada
    peca(tronco, "gola_alta", g_lathe([(0.17, 0.92), (0.30, 1.10), (0.36, 1.30)],
         seg=30, phi0=0.7, phi1=2 * math.pi - 0.7), "tecido_preto", (0, 0, -0.03), (1, 1, 0.9))
    capa = grupo(tronco, "capa", (0, 0.92, -0.24), rot_euler(7, 0, 0))
    peca(capa, "capa_tecido", g_folha(0.95, 2.05, curva=0.13, rasgo=0.30, seg_x=14, seg_y=16),
         "tecido_roxo")
    peca(capa, "capa_forro", g_folha(0.88, 1.95, curva=0.12, rasgo=0.30, seg_x=14, seg_y=16),
         "tecido_vermelho", (0, -0.01, 0.012))

    cabeca = grupo(tronco, "cabeca", (0, 1.02, 0.01), rot_euler(3, 7, 0))
    elipsoide(cabeca, "rosto_sombra", (0, 0.13, 0.02), (0.105, 0.14, 0.11), "cavidade")
    for s, sx in (("esq", 1), ("dir", -1)):
        elipsoide(cabeca, "olho_" + s, (sx * 0.045, 0.165, 0.115), (0.019, 0.013, 0.012), "olho_violeta")
        elipsoide(cabeca, "bochecheira_" + s, (sx * 0.105, 0.07, 0.055), (0.045, 0.11, 0.085), "aco_escuro",
                  rot_euler(0, sx * 24, sx * 6))
        # chifres grandes curvados
        tubo(cabeca, "chifre_" + s,
             [(sx * 0.13, 0.26, -0.02), (sx * 0.34, 0.34, -0.10), (sx * 0.42, 0.62, -0.16)],
             0.045, 0.006, "osso_escuro")
        tubo(cabeca, "chifre_menor_" + s,
             [(sx * 0.15, 0.16, -0.05), (sx * 0.30, 0.16, -0.13), (sx * 0.38, 0.30, -0.18)],
             0.028, 0.005, "osso_escuro")
    peca(cabeca, "elmo_copa", g_esfera(seg=28, aneis=16, teta1=1.95), "aco_escuro",
         (0, 0.16, -0.01), (0.145, 0.165, 0.15))
    peca(cabeca, "coroa_faixa", g_toro(0.10, seg=30, seg_tubo=10), "ouro_velho",
         (0, 0.255, 0), (0.15, 0.15, 0.155))
    for i in range(7):  # pontas da coroa
        ang = math.radians(-75 + i * 25)
        x, z = 0.15 * math.sin(ang), 0.155 * math.cos(ang)
        alt = 0.30 - abs(i - 3) * 0.035
        cone_entre(cabeca, f"coroa_ponta{i}", (x, 0.26, z), (x * 1.12, 0.26 + alt, z * 1.12),
                   0.026, "ouro_velho")
    elipsoide(cabeca, "coroa_gema", (0, 0.27, 0.155), (0.030, 0.042, 0.020), "violeta_eclipse")
    cone_entre(cabeca, "barbela", (0, 0.02, 0.10), (0, -0.16, 0.05), 0.055, "aco_escuro")
    # halo do Eclipse quebrado atrás da cabeça
    halo = grupo(cabeca, "halo_eclipse", (0, 0.22, -0.30))
    for i, (inicio, arco) in enumerate(((0.3, 2.1), (2.9, 1.7), (5.1, 0.8))):
        peca(halo, f"halo_arco{i}", g_toro(0.035, seg=36, seg_tubo=8, arco=arco), "violeta_eclipse",
             (0, 0, 0), (0.46, 0.46, 0.46), rot_euler(90, 0, math.degrees(inicio)))

    # braços: direito com montante apontada ao chão, esquerdo aberto em garra
    poses = {"dir": ((-0.42, 0.82, 0.01), (-0.20, -0.44, 0.10), (-0.04, -0.40, 0.18)),
             "esq": ((0.42, 0.82, 0.01), (0.26, -0.38, 0.02), (0.14, -0.26, 0.24))}
    for s, (ombro_p, cotovelo_rel, pulso_rel) in poses.items():
        ombro = grupo(tronco, "ombro_" + s, ombro_p)
        for i in range(3):  # ombreira em camadas
            peca(ombro, f"ombreira_camada{i}", g_esfera(seg=26, aneis=14, teta1=1.95),
                 "aco_escuro" if i % 2 == 0 else "aco",
                 ((0.03 if s == "esq" else -0.03) * i, 0.05 - i * 0.085, 0),
                 (0.21 + i * 0.025, 0.19, 0.21 + i * 0.025),
                 rot_euler(0, 0, (14 if s == "esq" else -14)))
            peca(ombro, f"ombreira_filete{i}", g_toro(0.045, seg=26, seg_tubo=8), "ouro_velho",
                 ((0.03 if s == "esq" else -0.03) * i, -0.045 - i * 0.085, 0),
                 (0.205 + i * 0.025, 0.205 + i * 0.025, 0.205 + i * 0.025),
                 rot_euler(0, 0, (14 if s == "esq" else -14)))
        cone_entre(ombro, "ombreira_espinho", (0, 0.18, -0.05),
                   ((0.16 if s == "esq" else -0.16), 0.42, -0.12), 0.038, "aco")
        osso_entre(ombro, "braco_armadura", (0, -0.05, 0), cotovelo_rel, 0.125, "aco_escuro", r2=0.10)
        cotovelo = grupo(ombro, "cotovelo_" + s, cotovelo_rel)
        elipsoide(cotovelo, "cotoveleira", (0, 0, -0.03), (0.095,) * 3, "aco")
        osso_entre(cotovelo, "antebraco_armadura", (0, 0, 0), pulso_rel, 0.105, "aco_escuro", r2=0.135)
        pulso = grupo(cotovelo, "pulso_" + s, pulso_rel)
        mao = grupo(pulso, "mao_" + s)
        elipsoide(mao, "manopla", (0, -0.07, 0.02), (0.085, 0.11, 0.09), "aco_escuro")
        for i, dx in enumerate((-0.055, -0.018, 0.018, 0.055)):
            osso_entre(mao, f"dedo{i}_a", (dx, -0.16, 0.04), (dx * 1.2, -0.24, 0.09), 0.020, "aco_escuro")
            cone_entre(mao, f"dedo{i}_garra", (dx * 1.2, -0.24, 0.09), (dx * 1.35, -0.33, 0.15), 0.017, "aco")
        if s == "dir":
            arma = grupo(pulso, "arma_montante", (0, -0.10, 0.05), rot_euler(168, 0, -10))
            peca(arma, "lamina", g_lamina(1.28, 0.16, 0.030), "aco", (0, 0.16, 0))
            osso_entre(arma, "lamina_sulco", (0, 0.20, 0.016), (0, 1.12, 0.010), 0.010, "violeta_eclipse")
            tubo(arma, "guarda_curva_esq", [(0, 0.14, 0), (-0.20, 0.10, 0), (-0.30, 0.20, 0)], 0.028, 0.010, "ouro_velho")
            tubo(arma, "guarda_curva_dir", [(0, 0.14, 0), (0.20, 0.10, 0), (0.30, 0.20, 0)], 0.028, 0.010, "ouro_velho")
            osso_entre(arma, "cabo", (0, -0.20, 0), (0, 0.14, 0), 0.032, "couro")
            elipsoide(arma, "pomo_gema", (0, -0.26, 0), (0.05, 0.065, 0.05), "violeta_eclipse")

    pernas = {"dir": ((-0.19, -0.10, 0), (-0.06, -0.64, 0.10), (0.0, -0.66, -0.04)),
              "esq": ((0.19, -0.10, 0), (0.10, -0.64, -0.06), (0.03, -0.66, 0.05))}
    for s, (quadril_p, joelho_rel, tornozelo_rel) in pernas.items():
        coxa = grupo(quadril, "coxa_" + s, quadril_p)
        osso_entre(coxa, "coxa_armadura", (0, 0, 0), joelho_rel, 0.175, "aco_escuro", r2=0.13)
        joelho = grupo(coxa, "joelho_" + s, joelho_rel)
        elipsoide(joelho, "joelheira", (0, 0, 0.07), (0.105, 0.12, 0.09), "aco")
        cone_entre(joelho, "joelheira_ponta", (0, 0, 0.12), (0, 0.02, 0.26), 0.035, "ouro_velho")
        osso_entre(joelho, "canela_armadura", (0, 0, 0), tornozelo_rel, 0.125, "aco_escuro", r2=0.09)
        tornozelo = grupo(joelho, "tornozelo_" + s, tornozelo_rel)
        elipsoide(tornozelo, "sabaton", (0, -0.045, 0.08), (0.095, 0.065, 0.17), "aco_escuro")
        cone_entre(tornozelo, "sabaton_ponta", (0, -0.055, 0.20), (0, -0.075, 0.40), 0.055, "aco")
    return raiz

# ---------------------------------------------------------------- GLB
def quat_de_matriz(R):
    t = np.trace(R)
    if t > 0:
        s = math.sqrt(t + 1) * 2
        return [ (R[2,1]-R[1,2])/s, (R[0,2]-R[2,0])/s, (R[1,0]-R[0,1])/s, 0.25*s ]
    i = int(np.argmax(np.diag(R)))
    if i == 0:
        s = math.sqrt(1 + R[0,0] - R[1,1] - R[2,2]) * 2
        return [0.25*s, (R[0,1]+R[1,0])/s, (R[0,2]+R[2,0])/s, (R[2,1]-R[1,2])/s]
    if i == 1:
        s = math.sqrt(1 + R[1,1] - R[0,0] - R[2,2]) * 2
        return [(R[0,1]+R[1,0])/s, 0.25*s, (R[1,2]+R[2,1])/s, (R[0,2]-R[2,0])/s]
    s = math.sqrt(1 + R[2,2] - R[0,0] - R[1,1]) * 2
    return [(R[0,2]+R[2,0])/s, (R[1,2]+R[2,1])/s, 0.25*s, (R[1,0]-R[0,1])/s]

def escrever_glb(raiz, caminho):
    nos, malhas = [], {}
    binario = bytearray(); buffers_views, acessores = [], []
    def add_buffer(dados, alvo):
        while len(binario) % 4: binario.append(0)
        off = len(binario); binario.extend(dados)
        buffers_views.append({"buffer": 0, "byteOffset": off, "byteLength": len(dados), "target": alvo})
        return len(buffers_views) - 1
    def acessor(dados, tipo, comp, alvo, com_minmax=False):
        bv = add_buffer(dados.tobytes(), alvo)
        ncomp = {"SCALAR": 1, "VEC3": 3}[tipo]
        acc = {"bufferView": bv, "componentType": comp, "count": len(dados) // ncomp if dados.ndim == 1 else len(dados),
               "type": tipo}
        if com_minmax:
            acc["min"] = [float(x) for x in dados.min(axis=0)]
            acc["max"] = [float(x) for x in dados.max(axis=0)]
        acessores.append(acc); return len(acessores) - 1
    geo_acc = {}
    def malha_idx(chave_geo, mat):
        if (chave_geo, mat) in malhas: return malhas[(chave_geo, mat)]
        if chave_geo not in geo_acc:
            pos, nor, idx = _cache[chave_geo]
            geo_acc[chave_geo] = (
                acessor(pos.astype(np.float32), "VEC3", 5126, 34962, True),
                acessor(nor.astype(np.float32), "VEC3", 5126, 34962),
                acessor(idx.astype(np.uint32).ravel(), "SCALAR", 5125, 34963))
        pa, na, ia = geo_acc[chave_geo]
        malhas[(chave_geo, mat)] = len(malhas)
        return malhas[(chave_geo, mat)], (pa, na, ia, mat)
    lista_malhas = []
    def visita(no):
        meu = len(nos); nos.append(None)
        entrada = {"name": no.nome, "translation": [float(x) for x in no.pos],
                   "rotation": [float(x) for x in quat_de_matriz(no.rot)],
                   "scale": [float(x) for x in no.escala]}
        if no.malha:
            res = malha_idx(*no.malha)
            if isinstance(res, tuple):
                idx_m, dados = res
                while len(lista_malhas) <= idx_m: lista_malhas.append(None)
                lista_malhas[idx_m] = dados
            else:
                idx_m = res
            entrada["mesh"] = idx_m
        filhos = [visita(f) for f in no.filhos]
        if filhos: entrada["children"] = filhos
        nos[meu] = entrada
        return meu
    raiz_idx = visita(raiz)
    mats = []
    mat_idx = {}
    for nome, (cor, metal, rug, emis, dupla) in MATERIAIS.items():
        mat_idx[nome] = len(mats)
        m = {"name": nome, "pbrMetallicRoughness": {
                "baseColorFactor": [cor[0], cor[1], cor[2], 1.0],
                "metallicFactor": metal, "roughnessFactor": rug},
             "emissiveFactor": [float(emis[0]), float(emis[1]), float(emis[2])]}
        if dupla: m["doubleSided"] = True
        mats.append(m)
    gltf = {"asset": {"version": "2.0", "generator": "Cinzas de Valdris - gerar_modelos.py"},
            "scene": 0, "scenes": [{"nodes": [raiz_idx], "name": raiz.nome}],
            "nodes": nos, "materials": mats,
            "meshes": [{"primitives": [{"attributes": {"POSITION": pa, "NORMAL": na},
                                        "indices": ia, "material": mat_idx[mat]}]}
                       for (pa, na, ia, mat) in lista_malhas],
            "accessors": acessores, "bufferViews": buffers_views,
            "buffers": [{"byteLength": len(binario)}]}
    js = json.dumps(gltf).encode()
    while len(js) % 4: js += b" "
    while len(binario) % 4: binario.append(0)
    total = 12 + 8 + len(js) + 8 + len(binario)
    with open(caminho, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(binario), 0x004E4942)); f.write(binario)
    tris = sum(len(_cache[g][2]) for g in geo_acc)
    return len(nos), tris, os.path.getsize(caminho)

# ---------------------------------------------------------------- preview
def achatar(raiz):
    """Lista de (triângulos mundo Nx3x3, normais Nx3, material)."""
    saida = []
    def visita(no, M):
        M = M @ no.matriz()
        if no.malha:
            chave, mat = no.malha
            pos, nor, idx = _cache[chave]
            pw = (M[:3, :3] @ pos.T).T + M[:3, 3]
            nm = np.linalg.inv(M[:3, :3]).T
            nw = (nm @ nor.T).T
            nw /= np.linalg.norm(nw, axis=1, keepdims=True) + 1e-9
            idx3 = idx.reshape(-1, 3)
            saida.append((pw[idx3], nw[idx3], mat))
        for f in no.filhos: visita(f, M)
    visita(raiz, np.eye(4))
    return saida

def renderizar(raiz, largura, altura, azimute_graus, altura_alvo=None):
    from PIL import Image, ImageDraw
    partes = achatar(raiz)
    az = math.radians(azimute_graus); el = math.radians(7)
    # câmera: olha de (sin az, ., cos az) para a origem; eixos da tela:
    frente = np.array([-math.sin(az) * math.cos(el), -math.sin(el), -math.cos(az) * math.cos(el)])
    direita = np.cross(np.array([0, 1.0, 0]), -frente); direita /= np.linalg.norm(direita)
    cima = np.cross(-frente, direita)
    todos = np.concatenate([p[0].reshape(-1, 3) for p in partes])
    xs, ys = todos @ direita, todos @ cima
    if altura_alvo:  # escala comum: mesma altura de mundo p/ todos
        escala = altura / altura_alvo
        cx, cy = largura / 2, altura * 0.97
        # projeta com origem no chão (y=0 -> base)
        def proj(P):
            return np.stack([cx + (P @ direita) * escala,
                             cy - (P @ cima - 0) * escala], axis=-1), P @ (-frente)
    else:
        escala = min(largura / (xs.max() - xs.min()), altura / (ys.max() - ys.min())) * 0.94
        cx = largura / 2 - (xs.min() + xs.max()) / 2 * escala
        cy = altura / 2 + (ys.min() + ys.max()) / 2 * escala
        def proj(P):
            return np.stack([cx + (P @ direita) * escala, cy - (P @ cima) * escala], axis=-1), P @ (-frente)
    luz = np.array([0.45, 0.75, 0.65]); luz /= np.linalg.norm(luz)          # chave quente
    luz_fria = np.array([-0.65, 0.25, 0.55]); luz_fria /= np.linalg.norm(luz_fria)
    vista = -frente
    brilhos = []  # centros emissivos p/ halo no preview
    img = Image.new("RGBA", (largura, altura), (0, 0, 0, 0))
    sombra = Image.new("RGBA", (largura, altura), (0, 0, 0, 0))
    dr = ImageDraw.Draw(sombra)
    # sombra de contato
    base, _ = proj(np.array([[0, 0.01, 0.0]]))
    rw = escala * 0.62
    for k in range(6, 0, -1):
        r = rw * k / 6
        dr.ellipse([base[0, 0] - r * 1.5, base[0, 1] - r * 0.30, base[0, 0] + r * 1.5, base[0, 1] + r * 0.30],
                   fill=(70, 40, 130, 10))
    for k in range(8, 0, -1):
        r = rw * k / 8
        dr.ellipse([base[0, 0] - r, base[0, 1] - r * 0.17, base[0, 0] + r, base[0, 1] + r * 0.17],
                   fill=(0, 0, 0, 34))
    img.alpha_composite(sombra)
    dr = ImageDraw.Draw(img)
    tris = []
    for (tri, nor, mat) in partes:
        cor, metal, rug, emis, dupla = MATERIAIS[mat]
        cor = np.array(cor); emis = np.array(emis)
        n = nor.mean(axis=1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        dif = np.clip(n @ luz, 0, 1)
        dif_fria = np.clip(n @ luz_fria, 0, 1)
        hemisferio = 0.5 + 0.5 * n[:, 1]
        centro_y = tri[:, :, 1].mean(axis=1)
        ao = np.clip(0.55 + centro_y * 0.35, 0.55, 1.0) * (0.75 + 0.25 * hemisferio)
        # luz de contorno violeta por trás
        rim = np.clip(1 - np.abs(n @ vista), 0, 1) ** 3 * np.clip(-(n @ np.array([0, 0.2, 1.0])), 0, 1)
        meio = (luz + vista); meio /= np.linalg.norm(meio)
        espec = np.clip(n @ meio, 0, 1) ** (8 + 90 * (1 - rug)) * (0.15 + 0.85 * metal)
        rgb = cor * (0.16 + 0.30 * hemisferio)[:, None]
        rgb += cor * dif[:, None] * np.array([1.15, 0.92, 0.72])       # luz quente
        rgb += cor * dif_fria[:, None] * np.array([0.30, 0.42, 0.75])  # preenchimento frio
        rgb *= ao[:, None]
        rgb += emis * 1.7
        rgb += espec[:, None] * (0.6 + 0.6 * cor)
        rgb += rim[:, None] * np.array([0.40, 0.18, 0.75]) * 0.9
        prof_tri = (tri.reshape(-1, 3) @ (-frente)).reshape(-1, 3).mean(axis=1)
        nevoa = np.clip((1.2 - prof_tri) * 0.16, 0, 0.30)
        rgb = rgb * (1 - nevoa)[:, None] + np.array([0.05, 0.04, 0.10]) * nevoa[:, None]
        rgb = np.clip(rgb, 0, 1) ** (1 / 2.2) * 255
        if emis.max() > 0.05:
            c2, _ = proj(tri.reshape(-1, 3).mean(axis=0, keepdims=True))
            brilhos.append((c2[0], float(emis.max())))
        pts, prof = proj(tri.reshape(-1, 3))
        pts = pts.reshape(-1, 3, 2); prof = prof.reshape(-1, 3).mean(axis=1)
        for i in range(len(tri)):
            tris.append((prof[i], pts[i], tuple(rgb[i].astype(int))))
    tris.sort(key=lambda t: t[0])  # longe (prof menor) -> perto
    for _, pts, cor in tris:
        dr.polygon([tuple(p) for p in pts], fill=cor)
    halo = Image.new("RGBA", (largura, altura), (0, 0, 0, 0))
    dh = ImageDraw.Draw(halo)
    for (cxb, cyb), forca in brilhos:  # halo do Eclipse
        for k in range(5, 0, -1):
            r = 6 * k * (0.5 + forca)
            dh.ellipse([cxb - r, cyb - r, cxb + r, cyb + r], fill=(150, 80, 255, 12))
    img.alpha_composite(halo)
    return img

def folha_preview(modelos):
    from PIL import Image, ImageDraw, ImageFont
    W, H = 2200, 1500
    img = Image.new("RGB", (W, H), (16, 14, 24))
    dr = ImageDraw.Draw(img)
    for y in range(H):  # fundo escuro com gradiente e brilho violeta no topo
        t = y / H
        dr.line([(0, y), (W, y)], fill=(int(26 - 12 * t), int(20 - 8 * t), int(40 - 16 * t)))
    fundo = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    df = ImageDraw.Draw(fundo)
    for (gx, gy, gr) in [(235, 470, 300), (705, 470, 300), (1220, 470, 340), (1850, 470, 430),
                         (235, 1080, 300), (705, 1080, 300), (1220, 1080, 340), (1850, 1080, 430)]:
        for k in range(12, 0, -1):
            r = gr * k / 12
            df.ellipse([gx - r, gy - r, gx + r, gy + r], fill=(86, 54, 150, 9))
    img = Image.alpha_composite(img.convert("RGBA"), fundo).convert("RGB")
    dr = ImageDraw.Draw(img)
    fonte_t = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 52)
    fonte_n = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 40)
    fonte_s = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 30)
    titulo = "CINZAS DE VALDRIS — INIMIGOS E CHEFÃO (modelos 3D)"
    dr.text(((W - dr.textlength(titulo, fonte_t)) / 2, 34), titulo, font=fonte_t, fill=(232, 222, 200))
    dr.text(((W - dr.textlength("frente  •  3/4  •  mesma escala (metros)", fonte_s)) / 2, 104),
            "frente  •  3/4  •  mesma escala (metros)", font=fonte_s, fill=(170, 160, 190))
    larguras = [470, 470, 560, 700]  # chefão em destaque
    x = 0
    for (nome, altura_txt, raiz), lw in zip(modelos, larguras):
        for linha, az in enumerate((0, 38)):
            y0 = 160 + linha * 610
            celula = renderizar(raiz, lw, 590, az, altura_alvo=3.35)
            img.paste(celula, (x, y0), celula if celula.mode == "RGBA" else None)
            # renderizar devolve fundo preto; compõe por luminância mínima não serve:
        x += lw
    # nomes
    x = 0
    for (nome, altura_txt, raiz), lw in zip(modelos, larguras):
        t = nome.upper()
        tam = 40
        while dr.textlength(t, ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", tam)) > lw - 16 and tam > 20:
            tam -= 2
        fonte_uso = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", tam)
        dr.text((x + (lw - dr.textlength(t, fonte_uso)) / 2, 1372), t, font=fonte_uso,
                fill=(255, 214, 120) if "MALACHAR" in t else (232, 222, 200))
        dr.text((x + (lw - dr.textlength(altura_txt, fonte_s)) / 2, 1424), altura_txt,
                font=fonte_s, fill=(170, 160, 190))
        x += lw
    caminho = os.path.join(OUT, "preview-inimigos-chefao.png")
    img.save(caminho)
    return caminho

MODELOS = [
    ("esqueleto-guerreiro", "Esqueleto Guerreiro", "1,85 m", esqueleto),
    ("cultista-do-eclipse", "Cultista do Eclipse", "1,85 m", cultista),
    ("bruto-corrompido", "Bruto Corrompido", "2,35 m", bruto),
    ("malachar-arauto-do-eclipse", "Malachar, o Arauto", "2,90 m — CHEFÃO", malachar),
]

if __name__ == "__main__":
    feitos = []
    for arquivo, nome, altura_txt, fabrica in MODELOS:
        raiz = fabrica()
        caminho = os.path.join(OUT, arquivo + ".glb")
        nos, tris, tamanho = escrever_glb(raiz, caminho)
        print(f"{arquivo}.glb: {nos} nós, ~{tris} triângulos únicos de geometria, {tamanho/1024:.0f} KB")
        feitos.append((nome, altura_txt, raiz))
    print("preview:", folha_preview(feitos))
