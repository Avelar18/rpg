#!/usr/bin/env python3
"""
Cinzas de Valdris — Agente 1: modelos 3D dos personagens bons.
Gera kael.glb, marta.glb, prisioneiro.glb (glTF 2.0 binário, materiais PBR,
nós nomeados p/ animação) + preview-personagens.png (render próprio).
Escala: metros, personagem ~1,75 m, pivô nos pés (y=0), frente = +Z.
Só numpy + PIL. Rode: python3 gerar_personagens.py
"""
import json, math, struct, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

AQUI = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- materiais
# nome: (cor RGB linear-aprox, metalicidade, rugosidade, emissivo RGB, dupla-face)
MAT = {
 "aco_grafite":  ((0.16,0.17,0.20), .9, .38, (0,0,0), False),
 "prata":        ((0.75,0.78,0.84), 1., .22, (0,0,0), False),
 "lamina":       ((0.85,0.88,0.94), 1., .12, (0,0,0), False),
 "capa_vermelha":((0.32,0.05,0.07), 0., .92, (0,0,0), True),
 "couro":        ((0.23,0.14,0.08), 0., .85, (0,0,0), False),
 "couro_claro":  ((0.42,0.28,0.16), 0., .8,  (0,0,0), False),
 "pele":         ((0.83,0.62,0.48), 0., .65, (0,0,0), False),
 "pele_palida":  ((0.78,0.66,0.55), 0., .7,  (0,0,0), False),
 "cabelo_kael":  ((0.10,0.07,0.05), 0., .8,  (0,0,0), False),
 "cabelo_marta": ((0.35,0.26,0.20), 0., .85, (0,0,0), False),
 "cabelo_grisalho":((0.45,0.44,0.42),0., .9, (0,0,0), False),
 "vestido":      ((0.16,0.22,0.30), 0., .95, (0,0,0), False),
 "avental":      ((0.72,0.66,0.55), 0., .95, (0,0,0), True),
 "xale":         ((0.40,0.16,0.18), 0., .95, (0,0,0), True),
 "tunica":       ((0.38,0.33,0.24), 0., .98, (0,0,0), False),
 "corda":        ((0.55,0.45,0.30), 0., .95, (0,0,0), False),
 "ferro_ferrugem":((0.30,0.20,0.14),.6, .7,  (0,0,0), False),
 "gema":         ((0.55,0.04,0.08), .2, .25, (0.35,0.02,0.03), False),
 "olho":         ((0.05,0.04,0.04), 0., .35, (0,0,0), False),
 "chama":        ((1.0,0.62,0.20),  0., .5,  (1.0,0.55,0.15), False),
 "latinha":      ((0.45,0.36,0.18), .85,.45, (0,0,0), False),
 # --- v2: variação de cor/rugosidade por peça ---
 "aco_gasto":    ((0.24,0.26,0.31), .85, .52, (0,0,0), False),   # metal gasto, mais fosco
 "aco_escuro":   ((0.09,0.10,0.13), .9,  .34, (0,0,0), False),
 "prata_gasta":  ((0.58,0.61,0.68), 1.,  .38, (0,0,0), False),
 "bronze":       ((0.52,0.36,0.18), .95, .34, (0,0,0), False),
 "pele_sombra":  ((0.68,0.48,0.36), 0.,  .72, (0,0,0), False),
 "pele_palida_sombra":((0.63,0.52,0.42),0.,.76,(0,0,0), False),
 "labios":       ((0.48,0.24,0.22), 0.,  .55, (0,0,0), False),
 "branco_olho":  ((0.92,0.90,0.86), 0.,  .28, (0,0,0), False),
 "iris":         ((0.16,0.10,0.06), 0.,  .22, (0,0,0), False),
 "cabelo_mecha": ((0.20,0.14,0.09), 0.,  .72, (0,0,0), False),
 "cabelo_marta_claro":((0.48,0.37,0.27),0.,.8,(0,0,0), False),
 "barba_escura": ((0.30,0.29,0.27), 0.,  .92, (0,0,0), False),
 "barba_clara":  ((0.62,0.61,0.58), 0.,  .9,  (0,0,0), False),
 "capa_sombra":  ((0.20,0.03,0.05), 0.,  .95, (0,0,0), True),
 "capa_forro":   ((0.45,0.10,0.12), 0.,  .9,  (0,0,0), True),
 "vestido_sombra":((0.10,0.15,0.22),0.,  .97, (0,0,0), False),
 "avental_sujo": ((0.58,0.52,0.42), 0.,  .97, (0,0,0), True),
 "xale_sombra":  ((0.28,0.10,0.12), 0.,  .97, (0,0,0), True),
 "tunica_sombra":((0.27,0.23,0.16), 0.,  .99, (0,0,0), False),
 "remendo":      ((0.30,0.34,0.28), 0.,  .97, (0,0,0), False),
 "vidro_lampiao":((0.95,0.72,0.38), 0.,  .18, (0.55,0.32,0.10), False),
 "couro_escuro": ((0.14,0.09,0.05), 0.,  .88, (0,0,0), False),
}

# ---------------------------------------------------------------- geometria
def _normais(v, f):
    n = np.zeros_like(v)
    tri = v[f]
    fn = np.cross(tri[:,1]-tri[:,0], tri[:,2]-tri[:,0])
    for i in range(3):
        np.add.at(n, f[:,i], fn)
    ln = np.linalg.norm(n, axis=1, keepdims=True); ln[ln==0]=1
    return n/ln

def _fechar(v, f):
    v = np.asarray(v, float); f = np.asarray(f, int)
    return v, _normais(v, f), f

def elipsoide(c, r, seg=22, aneis=16, corte=None):
    """Esfera escalada. corte=(y_min_frac,y_max_frac) p/ calotas (cabelo/elmo)."""
    vs, fs = [], []
    y0, y1 = corte or (-1.0, 1.0)
    for i in range(aneis+1):
        t = i/aneis; phi = math.acos(max(-1,min(1, y1+(y0-y1)*t)))
        for j in range(seg):
            th = 2*math.pi*j/seg
            vs.append([c[0]+r[0]*math.sin(phi)*math.cos(th),
                       c[1]+r[1]*math.cos(phi),
                       c[2]+r[2]*math.sin(phi)*math.sin(th)])
    for i in range(aneis):
        for j in range(seg):
            a=i*seg+j; b=i*seg+(j+1)%seg; cc=a+seg; d=b+seg
            fs += [[a,cc,b],[b,cc,d]]
    return _fechar(vs, fs)

def lathe(perfil, seg=28, centro=(0,0,0), escala_z=1.0, ruido_hem=0.0,
          dobras=0, dobra_amp=0.0, hem_irregular=0.0):
    """Revolução de perfil [(raio,y),...] em torno de Y. escala_z achata (torso).
    dobras/dobra_amp: ondulação angular (tecido); hem_irregular: barra rasgada."""
    vs, fs = [], []
    for k,(r,y) in enumerate(perfil):
        for j in range(seg):
            th = 2*math.pi*j/seg
            rr = r*(1+ruido_hem*math.sin(5*th+1.3)) if k==len(perfil)-1 else r
            if dobras:
                peso = 1.0 - k/max(1,len(perfil)-1)   # dobra maior embaixo
                rr *= 1 + dobra_amp*(0.35+0.65*peso)*math.sin(dobras*th+0.7)
            yy = y
            if hem_irregular and k==0:
                yy += hem_irregular*(0.5+0.5*math.sin(7*th+2.0)) \
                    + hem_irregular*0.6*(0.5+0.5*math.sin(13*th))
            vs.append([centro[0]+rr*math.cos(th), centro[1]+yy,
                       centro[2]+rr*escala_z*math.sin(th)])
    for i in range(len(perfil)-1):
        for j in range(seg):
            a=i*seg+j; b=i*seg+(j+1)%seg; cc=a+seg; d=b+seg
            fs += [[a,b,cc],[b,d,cc]]
    return _fechar(vs, fs)

def _rot_y_para(d):
    d = np.asarray(d,float); d/=np.linalg.norm(d)
    y = np.array([0,1,0.]); eixo = np.cross(y,d); s=np.linalg.norm(eixo)
    if s < 1e-6: return np.eye(3) if d[1]>0 else np.diag([1,-1,1.])
    eixo/=s; ang=math.acos(max(-1,min(1,d[1])))
    K=np.array([[0,-eixo[2],eixo[1]],[eixo[2],0,-eixo[0]],[-eixo[1],eixo[0],0]])
    return np.eye(3)+math.sin(ang)*K+(1-math.cos(ang))*(K@K)

def membro(a, b, r1, r2, seg=20):
    """Cápsula afunilada de a até b (braços/pernas suaves, pontas redondas)."""
    a=np.asarray(a,float); b=np.asarray(b,float); L=np.linalg.norm(b-a)
    prof=[(0.001,-r1*0.9),(r1*0.72,-r1*0.62),(r1,-r1*0.15),(r1,0),
          ((r1+r2)/2,L*0.55),(r2,L),(r2*0.78,L+r2*0.55),(0.001,L+r2*0.9)]
    v,n,f = lathe(prof, seg=seg)
    R=_rot_y_para(b-a)
    return v@R.T+a, n@R.T, f

def toro(c, R, r, seg=28, tubo=12, eixo='y', arco=2*math.pi):
    vs,fs=[],[]
    for i in range(seg+1):
        u=arco*i/seg
        for j in range(tubo):
            w=2*math.pi*j/tubo
            x=(R+r*math.cos(w))*math.cos(u); y=r*math.sin(w); z=(R+r*math.cos(w))*math.sin(u)
            vs.append([x,y,z])
    for i in range(seg):
        for j in range(tubo):
            a=i*tubo+j; b=i*tubo+(j+1)%tubo; cc=a+tubo; d=b+tubo
            fs+=[[a,cc,b],[b,cc,d]]
    v,n,f=_fechar(vs,fs)
    if eixo=='z':   Rr=np.array([[1,0,0],[0,0,-1],[0,1,0.]])
    elif eixo=='x': Rr=np.array([[0,0,1],[0,1,0],[-1,0,0.]])
    else: Rr=np.eye(3)
    return v@Rr.T+np.asarray(c,float), n@Rr.T, f

def folha(pontos_grade):
    """Grade de pontos (linhas x colunas) -> tecido com dobras (capa/avental/xale)."""
    linhas=len(pontos_grade); cols=len(pontos_grade[0]); vs=[]; fs=[]
    for linha in pontos_grade: vs+= [list(p) for p in linha]
    for i in range(linhas-1):
        for j in range(cols-1):
            a=i*cols+j; b=a+1; cc=a+cols; d=cc+1
            fs+=[[a,b,cc],[b,d,cc]]
    return _fechar(vs,fs)

def capa(larg_topo, larg_base, y_topo, y_base, z_topo, z_base, dobras=7):
    grade=[]
    for i in range(17):
        t=i/16; y=y_topo+(y_base-y_topo)*t
        larg=larg_topo+(larg_base-larg_topo)*t
        zc=z_topo+(z_base-z_topo)*(t**1.35)
        linha=[]
        for j in range(25):
            u=j/24; x=(u-0.5)*2*larg
            # dobras profundas que abrem para baixo + ondulação secundária
            z=zc - 0.13*(1-(2*u-1)**2) \
                 - 0.075*math.sin(u*math.pi*dobras+0.4)*(0.25+0.95*t) \
                 - 0.028*math.sin(u*math.pi*dobras*2.7)*(0.2+t)
            # barra irregular (rasgada pelo uso) só na última fileira
            hem = (0.055*math.sin(u*math.pi*5+1.0)+0.04*math.sin(u*math.pi*11)) if i==16 else 0.0
            linha.append([x, y+0.03*math.sin(u*math.pi*dobras)*t+hem, z])
        grade.append(linha)
    return folha(grade)

def lamina(comp=0.95, larg=0.055, esp=0.012):
    """Lâmina ao longo de +Y: fio vivo nas bordas, chanfro e fuller (sulco
    central afundado) nas duas faces, ponta afilada."""
    # meia-seção (x,z) do fio ao centro: fio -> chanfro -> ombro do fuller -> fundo
    meia=[(1.0,0.0),(0.72,0.62),(0.40,0.92),(0.20,0.55),(0.0,0.42)]
    secao=[]
    for x,z in meia: secao.append((x,z))
    for x,z in reversed(meia[:-1]): secao.append((-x,z))
    for x,z in meia[1:]: secao.append((-x,-z))
    for x,z in reversed(meia[1:-1]): secao.append((x,-z))
    secoes=[(0.0,1.0,1.0),(0.07,0.98,0.98),(comp*0.72,0.93,0.9),
            (comp*0.90,0.72,0.68),(comp*0.97,0.34,0.4),(comp,0.012,0.05)]
    vs=[];fs=[]; n=len(secao)
    for y,sw,st in secoes:
        for x,z in secao:
            vs.append([x*larg*sw, y, z*esp*st])
    for i in range(len(secoes)-1):
        for j in range(n):
            a=i*n+j; b=i*n+(j+1)%n; cc=a+n; d=b+n
            fs+=[[a,b,cc],[b,d,cc]]
    return _fechar(vs,fs)

def caixa_suave(c, s, raio=0.35, seg=10):
    """Caixa arredondada (superelipsoide) — botas, fivelas, guarda da espada."""
    vs=[];fs=[]
    for i in range(seg+1):
        phi=math.pi*i/seg
        for j in range(seg*2):
            th=2*math.pi*j/(seg*2)
            def sp(a,e): return math.copysign(abs(a)**e,a)
            x=sp(math.sin(phi)*math.cos(th),raio); y=sp(math.cos(phi),raio); z=sp(math.sin(phi)*math.sin(th),raio)
            vs.append([c[0]+s[0]*x/2, c[1]+s[1]*y/2, c[2]+s[2]*z/2])
    cols=seg*2
    for i in range(seg):
        for j in range(cols):
            a=i*cols+j; b=i*cols+(j+1)%cols; cc=a+cols; d=b+cols
            fs+=[[a,cc,b],[b,cc,d]]
    return _fechar(vs,fs)

def mover(geo, d):
    v,n,f=geo; return v+np.asarray(d,float), n, f
def girar_x(geo, ang, piv=(0,0,0)):
    v,n,f=geo; c,s=math.cos(ang),math.sin(ang)
    R=np.array([[1,0,0],[0,c,-s],[0,s,c]])
    return (v-piv)@R.T+piv, n@R.T, f
def girar_z(geo, ang, piv=(0,0,0)):
    v,n,f=geo; c,s=math.cos(ang),math.sin(ang)
    R=np.array([[c,-s,0],[s,c,0],[0,0,1.0]])
    return (v-piv)@R.T+piv, n@R.T, f
def girar_y(geo, ang, piv=(0,0,0)):
    v,n,f=geo; c,s=math.cos(ang),math.sin(ang)
    R=np.array([[c,0,s],[0,1,0],[-s,0,c]])
    return (v-piv)@R.T+piv, n@R.T, f

def tubo_curva(pontos, r0, r1, seg=10):
    """Tubo suave por uma polilinha (mechas de cabelo/barba, correntes, cordas)."""
    geos=[]
    for i in range(len(pontos)-1):
        t0=i/(len(pontos)-1); t1=(i+1)/(len(pontos)-1)
        geos.append(membro(pontos[i], pontos[i+1],
                           r0+(r1-r0)*t0, r0+(r1-r0)*t1, seg=seg))
    vs=[];ns=[];fs=[];off=0
    for v,n,f in geos:
        vs.append(v); ns.append(n); fs.append(f+off); off+=len(v)
    return np.vstack(vs), np.vstack(ns), np.vstack(fs)

def placa(c, s, mat_esp=0.5):
    """Placa de armadura chanfrada: caixa suave bem achatada com borda viva."""
    return caixa_suave(c, s, raio=mat_esp, seg=12)

def rebites(centros, r=0.0085, mat="prata_gasta"):
    return [(elipsoide(c,(r,r*0.7,r),10,8), mat) for c in centros]

def mao(centro, pele, fechada=0.0, lado=1):
    """Mão com palma, 4 dedos (3 falanges) e polegar. fechada 0=aberta 1=punho.
    Dedos apontam para -Y a partir do centro (pulso), palma voltada p/ +Z."""
    cx,cy,cz=centro; g=[]
    g.append((caixa_suave((cx,cy-0.035,cz),(0.075,0.09,0.038),raio=0.45,seg=10), pele))
    # nós dos dedos
    for k,dx in enumerate([-0.027,-0.009,0.009,0.027]):
        g.append((elipsoide((cx+dx,cy-0.082,cz+0.008),(0.010,0.010,0.010),10,8), pele))
    comp_dedos=[0.052,0.062,0.058,0.044]
    for k,dx in enumerate([-0.027,-0.009,0.009,0.027]):
        L=comp_dedos[k]; x=cx+dx; y=cy-0.085; z=cz+0.006
        dobra=fechada*1.9
        p=[(x,y,z)]
        ang=0.0; passo=L/3
        for f_ in range(3):
            ang+=dobra*(0.55 if f_==0 else 0.8)
            p.append((x, p[-1][1]-passo*math.cos(ang),
                      p[-1][2]+passo*math.sin(ang)*0.85))
        g.append((tubo_curva(p,0.0095,0.0068,seg=9), pele))
    # polegar do lado interno
    tx=cx-lado*0.038
    p=[(tx,cy-0.03,cz+0.012),
       (tx-lado*0.012,cy-0.062,cz+0.024),
       (tx-lado*(0.004+0.02*fechada),cy-0.088+0.02*fechada,cz+0.030)]
    g.append((tubo_curva(p,0.011,0.008,seg=9), pele))
    return g

def mechas_cabelo(centro_cabeca, mat_base, mat_mecha, comprimento=0.16,
                  n=14, abertura_frente=0.9):
    """Mechas tubulares caindo do topo/laterais da cabeça (volume real)."""
    cx,cy,cz=centro_cabeca; g=[]
    for k in range(n):
        th=2*math.pi*k/n
        # pula a frente do rosto
        if abs(math.sin(th))<abertura_frente and math.cos(th)>0.55:
            continue
        x0=cx+0.085*math.sin(th); z0=cz+0.088*math.cos(th)
        onda=0.018*math.sin(k*2.7)
        p=[(cx+0.045*math.sin(th),cy+0.115,cz+0.045*math.cos(th)),
           (x0,cy+0.055,z0),
           (cx+0.112*math.sin(th)+onda,cy-0.02,cz+0.112*math.cos(th)),
           (cx+0.105*math.sin(th)-onda,cy-comprimento*(0.75+0.25*math.sin(k*1.9)),
            cz+0.10*math.cos(th))]
        g.append((tubo_curva(p,0.020,0.009,seg=8),
                  mat_mecha if k%3==0 else mat_base))
    return g

# ---------------------------------------------------------------- personagens
# parte: (nome, pai, pivô local, [(geo, material), ...])
def cabeca(pele, cabelo, barba=False, coque=False, grisalho=False,
           feminino=False, serio=0.5):
    """Cabeça adulta modelada: crânio, maçãs, mandíbula, queixo, nariz com
    dorso/ponta/narinas, olhos (branco+íris+pálpebra), sobrancelhas, lábios,
    orelhas e cabelo com volume + mechas."""
    sombra = "pele_palida_sombra" if pele=="pele_palida" else "pele_sombra"
    larg = 0.098 if feminino else 0.104
    g=[(elipsoide((0,0.145,0),(larg,0.128,0.112),28,22), pele),              # crânio
       (elipsoide((0,0.075,0.028),(0.082,0.085,0.09),24,18), pele),          # face média
       (elipsoide((-0.062,0.095,0.062),(0.038,0.034,0.038),16,12), pele),    # maçãs
       (elipsoide(( 0.062,0.095,0.062),(0.038,0.034,0.038),16,12), pele),
       (elipsoide((0,0.028,0.035),(0.062,0.052,0.062),20,14), pele),         # mandíbula
       (elipsoide((0,0.005,0.072),(0.030,0.024,0.030),14,10), pele),         # queixo
       (elipsoide((0,0.185,0.085),(0.082,0.030,0.045),20,12), pele),         # testa/sobrancelha óssea
       # nariz: dorso, ponta e narinas
       (tubo_curva([(0,0.165,0.098),(0,0.125,0.118),(0,0.098,0.126)],0.013,0.016,seg=10), pele),
       (elipsoide((0,0.088,0.122),(0.020,0.016,0.018),14,10), pele),
       (elipsoide((-0.014,0.078,0.112),(0.009,0.007,0.009),10,8), sombra),
       (elipsoide(( 0.014,0.078,0.112),(0.009,0.007,0.009),10,8), sombra),
       # orelhas com concha interna
       (elipsoide((-larg-0.004,0.125,0),(0.016,0.034,0.026),14,12), pele),
       (elipsoide(( larg+0.004,0.125,0),(0.016,0.034,0.026),14,12), pele),
       (elipsoide((-larg-0.014,0.125,0.004),(0.007,0.018,0.013),10,8), sombra),
       (elipsoide(( larg+0.014,0.125,0.004),(0.007,0.018,0.013),10,8), sombra)]
    for s in (-1,1):
        ex=s*0.040
        g += [(elipsoide((ex,0.148,0.098),(0.020,0.013,0.012),16,12),"branco_olho"),
              (elipsoide((ex,0.148,0.108),(0.0095,0.0095,0.006),12,10),"iris"),
              (elipsoide((ex,0.148,0.113),(0.0045,0.0045,0.003),10,8),"olho"),
              # pálpebra superior
              (elipsoide((ex,0.160,0.100),(0.021,0.008,0.011),14,8), sombra),
              # sobrancelha inclinada (serio = ângulo)
              (tubo_curva([(ex-s*0.024,0.178+0.006*serio,0.104),
                           (ex,0.184,0.108),
                           (ex+s*0.026,0.176,0.098)],0.0062,0.0042,seg=8), cabelo)]
    # lábios superior/inferior + linha da boca
    g += [(elipsoide((0,0.048,0.098),(0.026,0.0075,0.012),16,10),"labios"),
          (elipsoide((0,0.036,0.096),(0.022,0.0085,0.012),16,10),"labios"),
          (caixa_suave((0,0.0425,0.104),(0.044,0.0035,0.006),raio=0.5,seg=8),"couro_escuro")]
    # cabelo: calota com volume + laterais + mechas
    mat_mecha = {"cabelo_kael":"cabelo_mecha","cabelo_marta":"cabelo_marta_claro",
                 "cabelo_grisalho":"barba_clara"}.get(cabelo,cabelo)
    g += [(elipsoide((0,0.165,-0.020),(larg+0.014,0.132,0.122),28,20,corte=(0.02,1.0)), cabelo),
          (elipsoide((0,0.205,-0.030),(larg+0.006,0.085,0.110),24,16,corte=(0.25,1.0)), mat_mecha)]
    if coque:
        g += [(elipsoide((0,0.235,-0.105),(0.062,0.058,0.062),22,18), cabelo),
              (toro((0,0.235,-0.105),0.058,0.014,eixo='x'), mat_mecha),
              (elipsoide((0,0.03,-0.088),(0.098,0.125,0.048),22,16,corte=(-1,0.55)), cabelo)]
        g += mechas_cabelo((0,0.13,0), cabelo, mat_mecha, comprimento=0.10, n=12)
        # mechas soltas na frente das orelhas
        for s in (-1,1):
            g.append((tubo_curva([(s*0.085,0.20,0.045),(s*0.102,0.12,0.055),
                                  (s*0.098,0.03,0.05)],0.013,0.006,seg=8), mat_mecha))
    else:
        g += mechas_cabelo((0,0.13,0), cabelo, mat_mecha,
                           comprimento=0.15 if not barba else 0.13, n=16)
        # franja em mechas sobre a testa
        for k,dx in enumerate([-0.06,-0.03,0.0,0.03,0.06]):
            g.append((tubo_curva([(dx*0.7,0.245,0.055),(dx,0.215,0.095),
                                  (dx*1.15,0.185+0.012*math.sin(k*2.1),0.102)],
                                 0.016,0.007,seg=8),
                      mat_mecha if k%2 else cabelo))
    if barba:
        # volume principal + mechas pendentes + bigode
        g.append((lathe([(0.004,-0.20),(0.045,-0.15),(0.078,-0.06),(0.092,0.02),(0.088,0.07)],
                        28, centro=(0,0.035,0.040), escala_z=0.82,
                        dobras=9, dobra_amp=0.05), "barba_escura"))
        for k in range(11):
            th=math.radians(-70+14*k)
            x=0.078*math.sin(th); z=0.045+0.068*math.cos(th)
            comp=0.13+0.05*math.cos(th)**2+0.02*math.sin(k*2.3)
            g.append((tubo_curva([(x,0.055,z),(x*1.05,0.0,z+0.008),
                                  (x*0.9,-comp,z-0.01)],0.013,0.005,seg=8),
                      "barba_clara" if k%3==0 else "barba_escura"))
        for s in (-1,1):
            g.append((tubo_curva([(s*0.006,0.062,0.108),(s*0.030,0.056,0.106),
                                  (s*0.048,0.038,0.096)],0.010,0.006,seg=8),
                      "barba_escura"))
    return g

def braco(lado, manga, pele, ombreira=None, luva=None, antebraco=None,
          mao_fechada=0.25):
    """Retorna partes braço+antebraço+mão com dedos; lado=+1 dir, -1 esq."""
    s=lado
    cotovelo=(s*0.05,-0.31,0.015); pulso=(s*0.025,-0.28,0.045)
    g1=[(membro((0,0,0),cotovelo,0.058,0.044), manga),
        (elipsoide((s*0.008,-0.02,0),(0.066,0.075,0.066),20,16), manga)]  # deltóide
    if ombreira:
        # ombreira em 3 placas sobrepostas com friso e rebites
        for k,(dy,rr,mat) in enumerate([(0.045,0.118,"aco_grafite"),
                                        (-0.035,0.108,"aco_gasto"),
                                        (-0.105,0.094,"aco_grafite")]):
            g1.append((elipsoide((s*0.012,dy,0),(rr,rr*0.66,rr),26,16,corte=(-0.30,1.0)), mat))
            g1.append((toro((s*0.012,dy-0.038,0),rr*0.96,0.007,eixo='y'), "prata_gasta"))
        g1 += rebites([(s*0.012+0.10*math.sin(a),0.02,0.10*math.cos(a))
                       for a in (-0.9,-0.45,0.0,0.45,0.9)])
        g1.append((elipsoide((s*0.012,0.10,0),(0.045,0.03,0.045),16,12),"bronze"))
    mat_ante = antebraco or luva or manga
    g2=[(membro((0,0,0),pulso,0.046,0.034), mat_ante),
        (elipsoide((s*0.012,-0.09,0.012),(0.048,0.085,0.048),18,14), mat_ante)]  # massa do antebraço
    if ombreira:
        # vambrace: placa frontal chanfrada + friso central + rebites
        g2.append((placa((s*0.014,-0.13,0.042),(0.085,0.24,0.035)), "aco_gasto"))
        g2.append((caixa_suave((s*0.014,-0.13,0.062),(0.014,0.22,0.012),raio=0.5,seg=8),"prata_gasta"))
        g2 += rebites([(s*0.014+dx,-0.045,0.058) for dx in (-0.03,0.03)]+
                      [(s*0.014+dx,-0.215,0.058) for dx in (-0.03,0.03)])
        g2.append((toro((pulso[0],pulso[1]+0.015,pulso[2]),0.042,0.010,eixo='y'),"couro_escuro"))
    g2 += mao((pulso[0],pulso[1]-0.01,pulso[2]+0.005), luva or pele,
              fechada=mao_fechada, lado=s)
    return cotovelo, g1, g2

def perna(lado, calca, bota, armadura=False, descalco=False):
    s=lado; joelho=(s*0.008,-0.43,0.01); tornozelo=(0,-0.41,-0.01)
    g1=[(membro((0,0,0),joelho,0.082,0.056), calca),
        (elipsoide((s*0.004,-0.16,0.012),(0.078,0.14,0.078),20,16), calca)]  # coxa
    if armadura:
        # cuisse (placa da coxa) + joelheira com friso
        g1.append((placa((s*0.006,-0.17,0.058),(0.13,0.30,0.04)), "aco_gasto"))
        g1.append((elipsoide((joelho[0],joelho[1],0.04),(0.062,0.068,0.048),22,16), "aco_grafite"))
        g1.append((toro((joelho[0],joelho[1],0.062),0.045,0.007,eixo='z'), "prata_gasta"))
        g1 += rebites([(s*0.006+dx,-0.05,0.082) for dx in (-0.045,0.045)])
    g2=[(membro((0,0,0),tornozelo,0.054,0.036), calca if not armadura else "aco_escuro"),
        (elipsoide((0,-0.11,-0.018),(0.056,0.105,0.056),18,14),
         calca if not armadura else "aco_escuro")]                            # panturrilha
    if armadura:
        # greva frontal com nervura central + sabatão de bico em placas
        g2.append((placa((0,-0.19,0.040),(0.095,0.34,0.038)), "aco_grafite"))
        g2.append((caixa_suave((0,-0.19,0.062),(0.013,0.32,0.012),raio=0.5,seg=8),"prata_gasta"))
        g2 += rebites([(dx,-0.05,0.058) for dx in (-0.032,0.032)]+
                      [(dx,-0.33,0.058) for dx in (-0.032,0.032)])
        for k,(dz,dy,larg) in enumerate([(0.02,-0.435,0.10),(0.10,-0.455,0.088),(0.175,-0.47,0.068)]):
            g2.append((placa((0,dy,dz),(larg,0.055,0.11)), "aco_gasto" if k%2 else "aco_grafite"))
        g2.append((elipsoide((0,-0.478,0.245),(0.026,0.020,0.045),14,10),"aco_grafite"))
        g2.append((toro((0,-0.385,0),0.052,0.013,eixo='y'), "couro_escuro"))
    elif descalco:
        g2.append((caixa_suave((0,-0.462,0.05),(0.088,0.062,0.225),raio=0.42,seg=10), bota))
        g2.append((elipsoide((0,-0.44,-0.045),(0.040,0.045,0.045),14,10), bota))  # calcanhar
        for k,(dx,comp) in enumerate([(-0.034,0.030),(-0.017,0.034),(0.0,0.032),
                                      (0.017,0.027),(0.032,0.021)]):
            g2.append((tubo_curva([(dx,-0.478,0.145),(dx,-0.484,0.145+comp)],
                                  0.0105,0.008,seg=8), bota))
    else:
        g2.append((caixa_suave((0,-0.455,0.05),(0.10,0.085,0.26),raio=0.4,seg=10), bota))
        g2.append((toro((0,-0.375,0),0.054,0.017,eixo='y'), bota))
        g2.append((caixa_suave((0,-0.42,0.055),(0.11,0.03,0.05),raio=0.45,seg=8),"couro_escuro"))
    return joelho, g1, g2

def espada():
    g=[(lamina(0.98), "lamina"),
       # ricasso gravado logo acima da guarda
       (caixa_suave((0,0.035,0.010),(0.075,0.07,0.008),raio=0.5,seg=8),"prata_gasta"),
       (toro((0,0.035,0.016),0.020,0.0035,eixo='z'),"bronze"),
       # guarda curva com pontas voltadas p/ a lâmina
       (tubo_curva([(-0.165,0.035,0),(-0.10,-0.008,0),(0,-0.02,0),
                    (0.10,-0.008,0),(0.165,0.035,0)],0.016,0.016,seg=12),"prata"),
       (elipsoide((-0.17,0.04,0),(0.024,0.028,0.024),14,10), "bronze"),
       (elipsoide(( 0.17,0.04,0),(0.024,0.028,0.024),14,10), "bronze"),
       (caixa_suave((0,-0.025,0),(0.075,0.045,0.055),raio=0.42,seg=10),"prata_gasta"),
       (membro((0,-0.04,0),(0,-0.175,0),0.020,0.018,16), "couro_escuro")]
    # enrolamento diagonal da empunhadura
    for k in range(7):
        y=-0.055-0.016*k
        g.append((girar_z(toro((0,y,0),0.0215,0.0045,eixo='y'),0.38,(0,y,0)),"couro_claro"))
    g += [(toro((0,-0.045,0),0.023,0.006,eixo='y'), "bronze"),
          (toro((0,-0.175,0),0.022,0.006,eixo='y'), "bronze"),
          # pomo facetado com gema dos dois lados
          (caixa_suave((0,-0.215,0),(0.062,0.07,0.062),raio=0.30,seg=10),"prata"),
          (elipsoide((0,-0.215,0.030),(0.017,0.022,0.012),14,10), "gema"),
          (elipsoide((0,-0.215,-0.030),(0.017,0.022,0.012),14,10), "gema")]
    return g

def kael():
    P=[]
    P.append(("raiz",None,(0,0,0),[]))
    P.append(("quadril","raiz",(0,0.98,0),[
        (lathe([(0.02,-0.16),(0.17,-0.13),(0.185,-0.02),(0.17,0.08)],32,escala_z=0.78),"couro"),
        (toro((0,0.06,0),0.175,0.028,eixo='y'),"couro"),                            # cinto
        (caixa_suave((0,0.06,0.145),(0.09,0.07,0.03)),"prata"),                     # fivela
    ]))
    # saiote de placas (tassets)
    tas=[]
    for k in range(7):
        ang=math.radians(-75+25*k)
        x,z=0.19*math.sin(ang),0.15*math.cos(ang)
        tas.append((girar_x(placa((x,-0.16,z),(0.115,0.24,0.035)),0.22,(x,0,z)),
                    "aco_gasto" if k%2 else "aco_grafite"))
        tas.append((girar_x(caixa_suave((x,-0.265,z+0.012),(0.10,0.016,0.02),raio=0.5,seg=8),
                            0.22,(x,0,z)),"prata_gasta"))
    tas += rebites([(0.19*math.sin(math.radians(-75+25*k)),-0.07,
                     0.15*math.cos(math.radians(-75+25*k))+0.02) for k in range(7)])
    P.append(("saiote_placas","quadril",(0,0,0),tas))
    torso=[
        (lathe([(0.158,0),(0.172,0.12),(0.205,0.30),(0.20,0.44),(0.145,0.54),(0.075,0.60)],40,escala_z=0.70),"aco_escuro"),
        # peitorais chanfrados sobrepostos + nervura central
        (placa((-0.088,0.375,0.108),(0.165,0.26,0.045)),"aco_grafite"),
        (placa(( 0.088,0.375,0.108),(0.165,0.26,0.045)),"aco_gasto"),
        (caixa_suave((0,0.34,0.138),(0.018,0.40,0.020),raio=0.5,seg=8),"prata_gasta"),
        (placa((0,0.175,0.112),(0.27,0.15,0.04)),"aco_gasto"),                      # placa abdominal
        (placa((0,0.075,0.105),(0.25,0.09,0.038)),"aco_grafite"),
        # faulds: lâminas horizontais na cintura
        (lathe([(0.185,0.035),(0.19,0.005)],40,escala_z=0.72),"prata_gasta"),
        (lathe([(0.192,-0.005),(0.198,-0.04)],40,escala_z=0.72),"aco_grafite"),
        (toro((0,0.565,0),0.088,0.022,eixo='y'),"prata_gasta"),                     # gola
        (toro((0,0.535,0),0.105,0.010,eixo='y'),"bronze"),
        # gravura do eclipse: anel + raios + gema central
        (toro((0,0.415,0.140),0.052,0.007,eixo='z'),"bronze"),
        (elipsoide((0,0.415,0.140),(0.034,0.042,0.016),18,14),"gema"),
    ]
    for k in range(8):
        a=k*math.pi/4
        torso.append((girar_z(caixa_suave((0.068*math.sin(a),0.415+0.068*math.cos(a),0.138),
                                          (0.010,0.034,0.010),raio=0.5,seg=6),-a,
                              (0.068*math.sin(a),0.415+0.068*math.cos(a),0.138)),"bronze"))
    torso += rebites([(dx,0.49,0.128) for dx in (-0.15,-0.075,0.075,0.15)]+
                     [(dx,0.245,0.132) for dx in (-0.12,0.12)]+
                     [(dx,0.115,0.128) for dx in (-0.10,0.10)])
    P.append(("torso","quadril",(0,0.05,0),torso))
    P.append(("cabeca","torso",(0,0.60,0),
              [(membro((0,-0.03,0),(0,0.05,0),0.05,0.045,16),"pele")] +
              cabeca("pele","cabelo_kael",barba=False,serio=0.85)))
    capa_g=[(capa(0.25,0.36,0.02,-1.30,-0.02,-0.32),"capa_vermelha"),
            (mover(capa(0.235,0.345,0.0,-1.28,0.0,-0.30),(0,0,0.012)),"capa_forro"),
            # manto sobre os ombros
            (elipsoide((0,0.045,-0.02),(0.27,0.09,0.20),28,16,corte=(-0.35,1.0)),"capa_sombra"),
            (elipsoide((-0.205,0.03,0.115),(0.038,0.038,0.028),16,12),"bronze"),     # fechos
            (elipsoide(( 0.205,0.03,0.115),(0.038,0.038,0.028),16,12),"bronze"),
            (elipsoide((-0.205,0.03,0.14),(0.016,0.016,0.010),12,10),"gema"),
            (elipsoide(( 0.205,0.03,0.14),(0.016,0.016,0.010),12,10),"gema")]
    # corrente do fecho, elo a elo, pendendo no peito
    for k in range(9):
        t=k/8; x=-0.205+0.41*t; y=0.025-0.075*math.sin(math.pi*t)
        capa_g.append((toro((x,y,0.145),0.016,0.0045,
                            eixo='x' if k%2 else 'z'),"prata_gasta"))
    P.append(("capa","torso",(0,0.52,-0.10),capa_g))
    for nome,s in [("dir",1),("esq",-1)]:
        cot,g1,g2 = braco(s,"aco_escuro","pele",ombreira="aco_grafite",luva="couro",
                          mao_fechada=0.95 if s>0 else 0.45)
        P.append((f"braco_{nome}","torso",(s*0.235,0.50,0),g1))
        P.append((f"antebraco_{nome}",f"braco_{nome}",cot,g2))
    # espada na mão direita, apontando p/ baixo-frente em repouso
    esp=[(girar_x(geo,math.radians(155)) ,m) for geo,m in espada()]
    P.append(("espada","antebraco_dir",(0.03,-0.33,0.06),esp))
    for nome,s in [("dir",1),("esq",-1)]:
        joe,g1,g2 = perna(s,"couro","couro",armadura=True)
        P.append((f"perna_{nome}","quadril",(s*0.105,-0.06,0),g1))
        P.append((f"canela_{nome}",f"perna_{nome}",joe,g2))
    return P

def marta():
    P=[("raiz",None,(0,0,0),[])]
    P.append(("quadril","raiz",(0,0.92,0),[
        (lathe([(0.345,-0.905),(0.335,-0.78),(0.265,-0.45),(0.195,-0.15),(0.165,0.02)],
               48,escala_z=0.88,dobras=11,dobra_amp=0.045,hem_irregular=0.012),"vestido"),
        (lathe([(0.35,-0.885),(0.34,-0.845)],48,escala_z=0.88,dobras=11,dobra_amp=0.045),"xale"),
    ]))
    # avental frontal com dobras verticais, bolso, alças e barra bordada
    grade=[]
    for i in range(13):
        t=i/12; y=0.36-0.80*t; larg=0.125+0.075*t
        linha=[]
        for j in range(13):
            u=j/12
            z=0.150+0.105*t-0.055*(2*u-1)**2+0.016*math.sin(u*math.pi*6)*(0.3+t)
            linha.append([(u-0.5)*2*larg, y, z])
        grade.append(linha)
    avental_g=[(folha(grade),"avental"),
               (placa((0.055,-0.16,0.235),(0.11,0.13,0.018)),"avental_sujo"),       # bolso
               (caixa_suave((0.055,-0.105,0.248),(0.11,0.014,0.008),raio=0.5,seg=8),"xale"),
               (caixa_suave((0,-0.425,0.262),(0.36,0.02,0.01),raio=0.5,seg=8),"xale")]
    for s in (-1,1):  # alças do avental até a cintura
        avental_g.append((tubo_curva([(s*0.10,0.36,0.145),(s*0.16,0.22,0.10),
                                      (s*0.175,0.06,0.02)],0.013,0.013,seg=8),"avental_sujo"))
    P.append(("avental","quadril",(0,0,0),avental_g))
    torso_m=[(lathe([(0.158,0),(0.168,0.14),(0.188,0.32),(0.168,0.46),(0.095,0.56)],
                    40,escala_z=0.72,dobras=9,dobra_amp=0.018),"vestido"),
             (toro((0,0.10,0),0.168,0.024,eixo='y'),"couro_claro"),
             (caixa_suave((0,0.10,0.128),(0.055,0.045,0.02),raio=0.45,seg=8),"bronze"),
             (elipsoide((0,0.475,-0.02),(0.215,0.155,0.175),30,18,corte=(-0.18,1.0)),"xale"),
             (elipsoide((0,0.50,-0.03),(0.19,0.12,0.155),26,14,corte=(0.1,1.0)),"xale_sombra")]
    for k in range(15):  # franjas do xale
        a=math.radians(-105+15*k)
        x,z=0.205*math.sin(a),0.165*math.cos(a)-0.02
        torso_m.append((tubo_curva([(x,0.385,z),(x*1.03,0.315,z)],
                                   0.006,0.0035,seg=6),"xale_sombra"))
    P.append(("torso","quadril",(0,0.02,0),torso_m))
    P.append(("cabeca","torso",(0,0.56,0),
              [(membro((0,-0.03,0),(0,0.05,0),0.042,0.038,16),"pele")] +
              cabeca("pele","cabelo_marta",coque=True,feminino=True,serio=0.15)))
    for nome,s in [("dir",1),("esq",-1)]:
        cot,g1,g2 = braco(s,"vestido","pele",
                          mao_fechada=0.9 if s<0 else 0.3)
        P.append((f"braco_{nome}","torso",(s*0.205,0.46,0),g1))
        P.append((f"antebraco_{nome}",f"braco_{nome}",cot,g2))
    # lampião detalhado na mão esquerda: alça, chaminé, vidro, chama, grade
    lamp=[(toro((0,-0.045,0),0.048,0.0075,eixo='x',arco=math.pi),"ferro_ferrugem"),
          (toro((0,-0.095,0),0.016,0.005,eixo='z'),"latinha"),
          (lathe([(0.001,-0.105),(0.032,-0.115),(0.038,-0.145),(0.072,-0.165),(0.078,-0.185)],20),"latinha"),
          (lathe([(0.078,-0.315),(0.068,-0.345),(0.045,-0.36),(0.001,-0.36)],20),"latinha"),
          (toro((0,-0.185,0),0.076,0.008,eixo='y'),"bronze"),
          (toro((0,-0.315,0),0.076,0.008,eixo='y'),"bronze"),
          (lathe([(0.058,-0.31),(0.062,-0.25),(0.058,-0.19)],20),"vidro_lampiao"),
          (elipsoide((0,-0.255,0),(0.024,0.045,0.024),16,14),"chama"),
          (elipsoide((0,-0.285,0),(0.013,0.02,0.013),12,10),"chama")]
    for k in range(6):
        ang=k*math.pi/3
        lamp.append((membro((0.072*math.cos(ang),-0.185,0.072*math.sin(ang)),
                            (0.072*math.cos(ang),-0.315,0.072*math.sin(ang)),
                            0.0055,0.0055,8),"ferro_ferrugem"))
    lamp += rebites([(0.07*math.cos(k*math.pi/3),-0.185,0.07*math.sin(k*math.pi/3))
                     for k in range(6)],r=0.006,mat="bronze")
    P.append(("lampiao","antebraco_esq",(-0.03,-0.34,0.06),lamp))
    for nome,s in [("dir",1),("esq",-1)]:
        P.append((f"pe_{nome}","raiz",(s*0.11,0,0.16),
                  [(caixa_suave((0,0.035,0.03),(0.09,0.07,0.22)),"couro")]))
    return P

def prisioneiro():
    P=[("raiz",None,(0,0,0),[])]
    quad_p=[(lathe([(0.205,-0.44),(0.19,-0.20),(0.168,-0.02),(0.16,0.06)],
                   44,escala_z=0.8,dobras=9,dobra_amp=0.05,hem_irregular=0.07),"tunica"),
            (toro((0,0.035,0),0.17,0.019,eixo='y'),"corda"),
            (toro((0,0.005,0),0.172,0.016,eixo='y'),"corda"),
            (elipsoide((0.045,0.02,0.135),(0.032,0.028,0.028),14,10),"corda"),       # nó
            (tubo_curva([(0.06,0.0,0.14),(0.085,-0.12,0.15),(0.07,-0.24,0.14)],
                        0.013,0.009,seg=9),"corda"),
            (tubo_curva([(0.03,0.0,0.145),(0.015,-0.10,0.16),(0.03,-0.19,0.15)],
                        0.012,0.008,seg=9),"corda")]
    for k in range(9):  # tiras rasgadas pendendo da barra
        a=math.radians(-80+20*k)
        x,z=0.20*math.sin(a),0.16*math.cos(a)
        comp=0.07+0.05*abs(math.sin(k*2.4))
        quad_p.append((folha([[[x-0.028,-0.40,z],[x+0.028,-0.40,z]],
                              [[x-0.02,-0.40-comp,z+0.012],[x+0.02,-0.40-comp*0.8,z+0.012]]]),
                       "tunica_sombra" if k%2 else "tunica"))
    P.append(("quadril","raiz",(0,0.94,0),quad_p))
    torso_p=[(lathe([(0.158,0),(0.168,0.18),(0.182,0.36),(0.158,0.50),(0.085,0.57)],
                    40,escala_z=0.7,dobras=8,dobra_amp=0.028),"tunica"),
             (placa((0.075,0.30,0.115),(0.085,0.11,0.016)),"remendo"),
             (placa((-0.09,0.14,0.105),(0.07,0.09,0.016)),"couro_claro"),
             (toro((0,0.545,0),0.085,0.018,eixo='y'),"tunica_sombra")]              # gola rasgada
    for dx,dy in [(-0.035,-0.045),(0.035,-0.045),(-0.035,0.045),(0.035,0.045),
                  (0,-0.05),(0,0.05)]:  # pontos de costura do remendo
        torso_p.append((caixa_suave((0.075+dx,0.30+dy,0.126),(0.016,0.004,0.005),
                                    raio=0.5,seg=6),"corda"))
    P.append(("torso","quadril",(0,0.04,0),torso_p))
    P.append(("cabeca","torso",(0,0.57,0.01),
              [(membro((0,-0.03,0),(0,0.05,0),0.045,0.04,16),"pele_palida")] +
              cabeca("pele_palida","cabelo_grisalho",barba=True,serio=0.6)))
    for nome,s in [("dir",1),("esq",-1)]:
        cot,g1,g2 = braco(s,"tunica","pele_palida",antebraco="pele_palida",
                          mao_fechada=0.55)
        # algema com dobradiça e rebite + corrente elo a elo alternando o plano
        px=s*0.025
        g2.append((toro((px,-0.27,0.045),0.048,0.015,eixo='y'),"ferro_ferrugem"))
        g2.append((caixa_suave((px+s*0.05,-0.27,0.045),(0.03,0.035,0.04),raio=0.4,seg=8),
                   "ferro_ferrugem"))
        g2 += rebites([(px,-0.27,0.095)],r=0.009,mat="prata_gasta")
        for k in range(7):
            g2.append((toro((px+0.012*math.sin(k*1.7),-0.335-0.042*k,0.055),
                            0.027,0.0085,seg=18,tubo=9,
                            eixo='x' if k%2 else 'z'),"ferro_ferrugem"))
        P.append((f"braco_{nome}","torso",(s*0.21,0.48,0),g1))
        P.append((f"antebraco_{nome}",f"braco_{nome}",cot,g2))
    for nome,s in [("dir",1),("esq",-1)]:
        joe,g1,g2 = perna(s,"tunica","pele_palida",descalco=True)   # pés descalços
        P.append((f"perna_{nome}","quadril",(s*0.10,-0.05,0),g1))
        P.append((f"canela_{nome}",f"perna_{nome}",joe,g2))
    return P

PERSONAGENS = {"kael": ("Kael — cavaleiro exilado", kael),
               "marta": ("Marta — NPC da vila", marta),
               "prisioneiro": ("Prisioneiro da floresta", prisioneiro)}

# ---------------------------------------------------------------- GLB
def exportar_glb(partes, caminho):
    buf = bytearray(); views=[]; accessors=[]; meshes=[]; nodes=[]
    mat_idx={}; materiais=[]
    def material(nome):
        if nome not in mat_idx:
            cor,met,rug,emi,dupla = MAT[nome]
            m={"name":nome,"pbrMetallicRoughness":{
                   "baseColorFactor":[cor[0],cor[1],cor[2],1.0],
                   "metallicFactor":met,"roughnessFactor":rug}}
            if any(emi): m["emissiveFactor"]=list(emi)
            if dupla: m["doubleSided"]=True
            mat_idx[nome]=len(materiais); materiais.append(m)
        return mat_idx[nome]
    def acc(dados, tipo, comp, alvo):
        dados=np.asarray(dados)
        off=len(buf); buf.extend(dados.tobytes())
        while len(buf)%4: buf.append(0)
        views.append({"buffer":0,"byteOffset":off,"byteLength":dados.nbytes,"target":alvo})
        a={"bufferView":len(views)-1,"componentType":comp,"count":len(dados),"type":tipo}
        if tipo=="VEC3":
            a["min"]=dados.min(axis=0).tolist(); a["max"]=dados.max(axis=0).tolist()
        accessors.append(a); return len(accessors)-1
    indice={p[0]:i for i,p in enumerate(partes)}
    filhos={p[0]:[] for p in partes}
    for nome,pai,_,_ in partes:
        if pai: filhos[pai].append(indice[nome])
    for nome,pai,pivo,geos in partes:
        node={"name":nome,"translation":list(pivo)}
        if filhos[nome]: node["children"]=filhos[nome]
        if geos:
            prims=[]
            for (v,n,f),mat in geos:
                prims.append({"attributes":{
                    "POSITION":acc(v.astype(np.float32),"VEC3",5126,34962),
                    "NORMAL":acc(n.astype(np.float32),"VEC3",5126,34962)},
                    "indices":acc(f.astype(np.uint16).ravel(),"SCALAR",5123,34963),
                    "material":material(mat)})
            meshes.append({"name":nome,"primitives":prims})
            node["mesh"]=len(meshes)-1
        nodes.append(node)
    gltf={"asset":{"version":"2.0","generator":"Cinzas de Valdris - gerar_personagens.py"},
          "scene":0,"scenes":[{"nodes":[0]}],
          "nodes":nodes,"meshes":meshes,"materials":materiais,
          "accessors":accessors,"bufferViews":views,
          "buffers":[{"byteLength":len(buf)}]}
    js=json.dumps(gltf).encode()
    while len(js)%4: js+=b" "
    with open(caminho,"wb") as fh:
        fh.write(struct.pack("<III",0x46546C67,2,12+8+len(js)+8+len(buf)))
        fh.write(struct.pack("<II",len(js),0x4E4F534A)); fh.write(js)
        fh.write(struct.pack("<II",len(buf),0x004E4942)); fh.write(buf)
    tris=sum(len(f) for _,_,_,geos in partes for (_,_,f),_ in geos)
    return tris, os.path.getsize(caminho)

# ---------------------------------------------------------------- preview
def render(partes, larg, alt, angulo, ss=2):
    """Render com luz principal quente, preenchimento frio, contorno (rim),
    sombra projetada no chão com blur, fundo atmosférico e supersampling."""
    from PIL import ImageFilter
    W,H=larg*ss,alt*ss
    tris=[]; pos={}
    for nome,pai,pivo,geos in partes:
        base = pos[pai]+np.asarray(pivo,float) if pai else np.asarray(pivo,float)
        pos[nome]=base
        for (v,n,f),mat in geos:
            tris.append((v+base,n,f,mat))
    ca,sa=math.cos(angulo),math.sin(angulo)
    R=np.array([[ca,0,sa],[0,1,0],[-sa,0,ca]])
    # fundo: gradiente vertical + brilho quente atrás do personagem
    yy=np.linspace(0,1,H)[:,None]; xx=np.linspace(0,1,W)[None,:]
    img=np.zeros((H,W,3))
    img[:]= (np.array([0.10,0.09,0.13])*(1-yy)[...,None]
             + np.array([0.035,0.04,0.065])*yy[...,None])
    glow=np.exp(-(((xx-0.5)*1.7)**2+((yy-0.42)*1.5)**2)*2.6)
    img += glow[...,None]*np.array([0.16,0.10,0.05])
    escala=H/2.34; cx,cy=W/2,H*0.945
    # --- sombra no chão: projeta os triângulos ao longo da luz principal ---
    luz=np.array([-0.55,0.85,0.60]); luz/=np.linalg.norm(luz)
    sombra=Image.new("L",(W,H),0); ds=ImageDraw.Draw(sombra)
    for v,n,f,mat in tris:
        vr=v@R.T
        t=np.maximum(vr[:,1],0)/luz[1]
        sx=cx+(vr[:,0]-luz[0]*t)*escala
        sy=cy-(0.0)*escala + (vr[:,2]-luz[2]*t)*escala*0.16
        for tri in f:
            ds.polygon([(sx[i],sy[i]) for i in tri],fill=150)
    sombra=sombra.filter(ImageFilter.GaussianBlur(7*ss))
    masc=np.asarray(sombra,float)/255.0
    # chão levemente mais claro onde a luz bate
    chao=np.clip((yy-0.86)*6,0,1)
    img += chao[...,None]*np.array([0.05,0.045,0.04])
    img *= (1-0.62*masc[...,None])
    # --- personagem ---
    zbuf=np.full((H,W),-1e9)
    preench=np.array([0.65,0.35,0.55]); preench/=np.linalg.norm(preench)
    cor_quente=np.array([1.05,0.84,0.60]); cor_fria=np.array([0.42,0.56,0.88])
    vista=np.array([0,0.18,1.0]); vista/=np.linalg.norm(vista)
    meio=luz+vista; meio/=np.linalg.norm(meio)
    itens=[]
    for v,n,f,mat in tris:
        vr=v@R.T; nr=n@R.T
        cor=np.array(MAT[mat][0]); met,rug=MAT[mat][1],MAT[mat][2]
        emi=np.array(MAT[mat][3])
        dif=np.clip(nr@luz,0,1)
        dif_f=np.clip(nr@preench,0,1)
        espec=np.clip(nr@meio,0,1)**(10+90*(1-rug))*(0.10+0.9*met)
        rim=np.clip(1-np.abs(nr@vista),0,1)**3*np.clip(nr[:,1]*0.5+0.5,0,1)
        amb=0.30+0.14*np.clip(nr[:,1],-1,1)
        sombreado=(cor*(amb[:,None]*np.array([0.75,0.8,0.95])
                        +0.95*dif[:,None]*cor_quente
                        +0.34*dif_f[:,None]*cor_fria)
                   + espec[:,None]*cor_quente*0.8
                   + rim[:,None]*np.array([0.30,0.36,0.55])*0.55 + emi)
        for t in f:
            itens.append((vr[t],sombreado[t]))
    itens.sort(key=lambda it: it[0][:,2].mean())
    for pts,cols in itens:
        px=cx+pts[:,0]*escala; py=cy-pts[:,1]*escala
        x0,x1=int(max(0,px.min())),int(min(W-1,px.max()))+1
        y0,y1=int(max(0,py.min())),int(min(H-1,py.max()))+1
        if x1<=x0 or y1<=y0: continue
        xs,ys=np.meshgrid(np.arange(x0,x1),np.arange(y0,y1))
        d=(py[1]-py[2])*(px[0]-px[2])+(px[2]-px[1])*(py[0]-py[2])
        if abs(d)<1e-9: continue
        w0=((py[1]-py[2])*(xs-px[2])+(px[2]-px[1])*(ys-py[2]))/d
        w1=((py[2]-py[0])*(xs-px[2])+(px[0]-px[2])*(ys-py[2]))/d
        w2=1-w0-w1
        dentro=(w0>=0)&(w1>=0)&(w2>=0)
        if not dentro.any(): continue
        z=w0*pts[0,2]+w1*pts[1,2]+w2*pts[2,2]
        sub=zbuf[y0:y1,x0:x1]
        ganha=dentro&(z>sub)
        if not ganha.any(): continue
        col=(w0[...,None]*cols[0]+w1[...,None]*cols[1]+w2[...,None]*cols[2])
        img[y0:y1,x0:x1][ganha]=col[ganha]
        sub[ganha]=z[ganha]
    # vinheta
    vin=1-0.42*np.clip(((xx-0.5)*1.25)**2+((yy-0.5)*1.15)**2-0.18,0,1)
    img*=vin[...,None]
    saida=Image.fromarray((np.clip(img,0,1)**0.82*255).astype(np.uint8))
    return saida.resize((larg,alt),Image.LANCZOS)

def preview(todos):
    # Kael: frente + 3/4 + costas (capa); Marta e prisioneiro: frente + 3/4
    vistas={"kael":[("frente",0.0),("3/4",math.radians(-38)),("costas — capa",math.pi)],
            "marta":[("frente",0.0),("3/4",math.radians(-38))],
            "prisioneiro":[("frente",0.0),("3/4",math.radians(-38))]}
    cel_w,cel_h=300,560
    n_cel=sum(len(v) for v in vistas.values())
    folha_img=Image.new("RGB",(cel_w*n_cel,cel_h+96),(12,13,20))
    d=ImageDraw.Draw(folha_img)
    f_tit=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",30)
    f_sub=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",19)
    f_vista=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",16)
    d.text((cel_w*n_cel/2,18),"Cinzas de Valdris — personagens bons (3D) · v2",
           font=f_tit,fill=(238,226,198),anchor="ma")
    col=0
    for slug,(rotulo,fn) in todos.items():
        partes=fn(); ini=col
        for nome_vista,ang in vistas[slug]:
            img=render(partes,cel_w,cel_h-30,ang)
            folha_img.paste(img,(col*cel_w,72))
            d.text((col*cel_w+cel_w/2,cel_h+52),nome_vista,font=f_vista,
                   fill=(196,188,168),anchor="ma")
            col+=1
        d.text(((ini+col)/2*cel_w,cel_h+74),rotulo,font=f_sub,
               fill=(232,220,195),anchor="ma")
    caminho=os.path.join(AQUI,"preview-personagens-v2.png")
    folha_img.save(caminho)
    return caminho

if __name__=="__main__":
    for slug,(rotulo,fn) in PERSONAGENS.items():
        tris,tam=exportar_glb(fn(),os.path.join(AQUI,f"{slug}.glb"))
        print(f"{slug}.glb  {tris} triangulos  {tam/1024:.0f} KB")
    print("preview:",preview(PERSONAGENS))
