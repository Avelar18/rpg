#!/usr/bin/env python3
"""Kit modular 3D de ambientes — Cinzas de Valdris.
Gera GLBs (Y-up, metros, pivô no chão/centro) + previews PNG renderizados por software.
Uso: python3 gerar_modelos.py   (requer trimesh, numpy, pillow)
"""
import math, os, random
import numpy as np
import trimesh
from trimesh import transformations as tf
from trimesh.visual.material import PBRMaterial
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.dirname(os.path.abspath(__file__))
random.seed(27); np.random.seed(27)

# ---------- materiais (cor, rugosidade, metalicidade, emissivo) ----------
MAT = {
 "pedra":      ((0.42,0.44,0.50,1), .95, 0.0, None),
 "pedra_esc":  ((0.28,0.29,0.35,1), .97, 0.0, None),
 "pedra_clara":((0.58,0.57,0.55,1), .92, 0.0, None),
 "reboco":     ((0.55,0.50,0.44,1), .95, 0.0, None),
 "madeira":    ((0.32,0.20,0.12,1), .85, 0.0, None),
 "madeira_esc":((0.20,0.13,0.08,1), .90, 0.0, None),
 "telha":      ((0.36,0.16,0.13,1), .80, 0.0, None),
 "ferro":      ((0.16,0.17,0.20,1), .35, 0.9, None),
 "ouro":       ((0.85,0.62,0.20,1), .30, 1.0, None),
 "vitral":     ((0.45,0.20,0.85,1), .15, 0.1, (0.35,0.10,0.80,1)),
 "vitral_azul":((0.15,0.30,0.80,1), .15, 0.1, (0.05,0.15,0.70,1)),
 "escuro":     ((0.05,0.05,0.08,1), 1.0, 0.0, None),
 "casca":      ((0.23,0.18,0.15,1), .95, 0.0, None),
 "casca_clara":((0.38,0.32,0.27,1), .95, 0.0, None),
 "chama":      ((1.00,0.45,0.08,1), .50, 0.0, (1.00,0.40,0.05,1)),
 "chama_nucleo":((1.00,0.85,0.35,1), .50, 0.0, (1.00,0.80,0.30,1)),
 "cristal":    ((0.62,0.25,1.00,1), .10, 0.2, (0.55,0.15,1.00,1)),
 "musgo":      ((0.20,0.32,0.18,1), 1.0, 0.0, None),
 "osso":       ((0.78,0.74,0.64,1), .80, 0.0, None),
}
# variantes com jitter de cor/rugosidade p/ pedra, reboco, madeira, telha e casca
for _base in ["pedra","pedra_esc","pedra_clara","reboco","madeira","madeira_esc","telha","casca","casca_clara"]:
    _c,_r,_m,_e=MAT[_base]
    for _i,_f in enumerate([0.82,0.93,1.10,1.22]):
        MAT[f"{_base}_v{_i}"]=(tuple(min(1.0,x*_f) for x in _c[:3])+(1,),min(1.0,_r+(_i-1.5)*0.04),_m,_e)
def variants(base): return [base]+[f"{base}_v{i}" for i in range(4)]

def material(name):
    c, r, m, e = MAT[name]
    return PBRMaterial(name=name, baseColorFactor=np.array(c), roughnessFactor=r,
                       metallicFactor=m, emissiveFactor=(np.array(e[:3]) if e else None))

# ---------- primitivas (Y-up) ----------
def T(pos=(0,0,0), rot=(0,0,0), scale=(1,1,1)):
    m = tf.translation_matrix(pos)
    if rot != (0,0,0):
        m = m @ tf.euler_matrix(*rot)
    if scale != (1,1,1):
        m = m @ tf.scale_matrix(1, [0,0,0]) @ np.diag([*scale,1])
    return m

def put(scene, geom, mat, name, matrix=None):
    g = geom.copy()
    if matrix is not None: g.apply_transform(matrix)
    g.visual = trimesh.visual.TextureVisuals(material=material(mat))
    scene.add_geometry(g, node_name=name, geom_name=name)
    return g

def box(s,w,h,d,pos,mat,name,rot=(0,0,0)):
    return put(s, trimesh.creation.box(extents=[w,h,d]), mat, name, T(pos,rot))
def cyl(s,r,h,pos,mat,name,rot=(0,0,0),sec=20):
    # cilindro trimesh nasce no eixo Z -> girar p/ Y
    return put(s, trimesh.creation.cylinder(radius=r,height=h,sections=sec), mat, name,
               T(pos,rot) @ tf.euler_matrix(math.pi/2,0,0))
def cone(s,r,h,pos,mat,name,rot=(0,0,0),sec=20):
    g = trimesh.creation.cone(radius=r,height=h,sections=sec)  # ápice +Z
    return put(s,g,mat,name,T(pos,rot) @ tf.euler_matrix(-math.pi/2,0,0))
def sphere(s,r,pos,mat,name,scale=(1,1,1),sub=3):
    return put(s, trimesh.creation.icosphere(subdivisions=sub,radius=r), mat, name, T(pos,scale=scale))
def torus(s,R,r,pos,mat,name,rot=(0,0,0),sec=(36,10)):
    return put(s, trimesh.creation.torus(major_radius=R,minor_radius=r,major_sections=sec[0],minor_sections=sec[1]),
               mat,name,T(pos,rot))

def lathe(profile, sec=24):
    """profile: [(raio,y),...] revoluciona em torno de Y."""
    pts=[]; faces=[]
    for r,y in profile:
        for i in range(sec):
            a=2*math.pi*i/sec; pts.append([r*math.cos(a),y,r*math.sin(a)])
    for j in range(len(profile)-1):
        for i in range(sec):
            a=j*sec+i; b=j*sec+(i+1)%sec; c=(j+1)*sec+i; d=(j+1)*sec+(i+1)%sec
            faces += [[a,c,b],[b,c,d]]
    return trimesh.Trimesh(vertices=np.array(pts),faces=np.array(faces),process=False)

def frustum(s,r1,r2,h,pos,mat,name,rot=(0,0,0),sec=20):
    g=lathe([(r1,-h/2),(r2,h/2)],sec)
    return put(s,g,mat,name,T(pos,rot))

def tube(s,p1,p2,r1,r2,mat,name,sec=10):
    p1=np.array(p1,float); p2=np.array(p2,float); d=p2-p1; L=np.linalg.norm(d)
    g=lathe([(r1,0),(r2,L)],sec)
    q=tf.quaternion_from_matrix(tf.rotation_matrix(0,[0,1,0])) # placeholder
    # orienta +Y para d
    axis=np.cross([0,1,0],d/L); ang=math.acos(np.clip(np.dot([0,1,0],d/L),-1,1))
    R=tf.rotation_matrix(ang,axis) if np.linalg.norm(axis)>1e-6 else np.eye(4)
    return put(s,g,mat,name,tf.translation_matrix(p1)@R)

def extrude_poly(poly, depth):
    """Polígono 2D (x,y) extrudado em z, centrado. Triangulação em leque (polígonos convexos/estrelados ok)."""
    n=len(poly); pts=[[x,y,-depth/2] for x,y in poly]+[[x,y,depth/2] for x,y in poly]
    # ear clipping (polígono simples, pode ser côncavo como arco ogival)
    idx=list(range(n))
    def area2(a,b,c):
        return (poly[b][0]-poly[a][0])*(poly[c][1]-poly[a][1])-(poly[b][1]-poly[a][1])*(poly[c][0]-poly[a][0])
    if sum((poly[(i+1)%n][0]-poly[i][0])*(poly[(i+1)%n][1]+poly[i][1]) for i in range(n))>0:
        idx.reverse()
    tris=[]; guard=0
    while len(idx)>3 and guard<10000:
        guard+=1; clipped=False
        for k in range(len(idx)):
            a,b,c=idx[k-1],idx[k],idx[(k+1)%len(idx)]
            if area2(a,b,c)<=1e-9: continue
            inside=False
            for j in idx:
                if j in (a,b,c): continue
                if area2(a,b,j)>1e-9 and area2(b,c,j)>1e-9 and area2(c,a,j)>1e-9:
                    inside=True; break
            if inside: continue
            tris.append((a,b,c)); idx.pop(k); clipped=True; break
        if not clipped: break
    if len(idx)==3: tris.append(tuple(idx))
    faces=[]
    for a,b,c in tris:
        faces.append([a,c,b]); faces.append([n+a,n+b,n+c])
    for i in range(n):
        j=(i+1)%n; faces += [[i,j,n+j],[i,n+j,n+i]]
    return trimesh.Trimesh(vertices=np.array(pts,float),faces=np.array(faces),process=False)

def arch_poly(w,h,pointed=False,seg=10):
    """Contorno de arco (porta/janela): retângulo + topo curvo ou ogival."""
    hw=w/2; spring=h-hw if not pointed else h-w*0.9
    pts=[(-hw,0),(hw,0),(hw,spring)]
    if pointed:
        for i in range(1,seg):
            t=i/seg; x=hw*(1-t); y=spring+(h-spring)*math.sin(t*math.pi/2)**0.8
            pts.append((x,y))
        pts.append((0,h))
        for i in range(seg-1,0,-1):
            t=i/seg; x=-hw*(1-t); y=spring+(h-spring)*math.sin(t*math.pi/2)**0.8
            pts.append((x,y))
    else:
        for i in range(1,seg):
            a=math.pi*i/seg; pts.append((hw*math.cos(a),spring+hw*math.sin(a)))
    pts.append((-hw,spring))
    return pts

def arch(s,w,h,d,pos,mat,name,pointed=False,rot=(0,0,0)):
    return put(s,extrude_poly(arch_poly(w,h,pointed),d),mat,name,T(pos,rot))

def rock(s,r,pos,mat,name,seed=1,flat=0.75):
    rng=np.random.RandomState(seed)
    g=trimesh.creation.icosphere(subdivisions=3,radius=r)
    v=g.vertices.copy(); n=v/np.linalg.norm(v,axis=1,keepdims=True)
    noise=1+0.28*np.sin(3.1*v[:,0]/r+seed)+0.22*np.sin(4.3*v[:,1]/r+seed*2)+rng.uniform(-.08,.08,len(v))
    v=v*noise[:,None]; v[:,1]*=flat
    g.vertices=v
    return put(s,g,mat,name,T(pos,rot=(0,seed*1.7,0)))

def stone_wall(s,w,h,d,pos,mat,name,rows=6,rot=(0,0,0),broken=0.0):
    """Parede de blocos de pedra com juntas e variação — nada de caixa lisa."""
    base=T(pos,rot); rh=h/rows
    for r in range(rows):
        cols=max(2,int(w/0.9)); off=(r%2)*0.45
        for c in range(cols):
            x=-w/2+ (c+0.5)*(w/cols)+off*0.4
            if broken and r>=rows-2 and random.random()<broken: continue
            m=random.choice(variants(mat)+variants(mat)+["pedra_esc","pedra_clara","musgo"] if random.random()<0.06 else variants(mat)+variants(mat)+["pedra_esc","pedra_clara"])
            g=trimesh.creation.box(extents=[w/cols-0.05,rh-0.045,d+random.uniform(-.03,.03)])
            put(s,g,m,f"{name}_b{r}_{c}",base@T((x,-h/2+rh*(r+.5),random.uniform(-.015,.015))))

def crack(s,pos,length,mat="escuro",name="rachadura",rot_z=0.4,face_z=0.0):
    x,y,z=pos
    for i in range(5):
        seg=length/5
        box(s,0.035,seg,0.02,(x+math.sin(rot_z+i)*0.06*i,y-seg*i,z+face_z),mat,f"{name}_{i}",
            rot=(0,0,rot_z+random.uniform(-.3,.3)))

# ---------- peças ----------
def casa_ruinas():
    s=trimesh.Scene(); W,D,H=5.6,4.6,3.0
    stone_wall(s,W,H,0.35,(0,H/2,-D/2),"reboco","parede_fundo",rows=7)
    stone_wall(s,D,H,0.35,(-W/2,H/2,0),"reboco","parede_esq",rows=7,rot=(0,math.pi/2,0))
    stone_wall(s,D,H*0.82,0.35,(W/2,H*0.41,0),"reboco","parede_dir",rows=6,rot=(0,math.pi/2,0),broken=0.35)
    # frente com vão de porta: dois trechos + verga
    stone_wall(s,1.9,H,0.35,(-1.85,H/2,D/2),"reboco","frente_esq",rows=7)
    stone_wall(s,1.9,H,0.35,(1.85,H/2,D/2),"reboco","frente_dir",rows=7,broken=0.15)
    stone_wall(s,1.8,0.8,0.35,(0,H-0.4,D/2),"reboco","verga",rows=2)
    arch(s,1.15,2.25,0.12,(0,0,D/2-0.05),"escuro","porta_vao")
    arch(s,1.35,2.45,0.18,(0,0,D/2+0.02),"pedra_esc","porta_moldura")  # moldura atrás do vão escuro fica aparente nas bordas
    # porta de madeira caída, torta
    box(s,1.0,2.1,0.08,(0.85,1.0,D/2+0.35),"madeira","porta_caida",rot=(0.12,0.5,0.18))
    for i in range(3): box(s,1.02,0.12,0.1,(0.85,0.45+i*0.7,D/2+0.36),"ferro",f"porta_cinta_{i}",rot=(0.12,0.5,0.18))
    # janelas em arco com caixilho
    for sx in (-1.85,1.85):
        arch(s,0.85,1.35,0.1,(sx,1.15,D/2+0.1),"escuro",f"janela_{sx}")
        box(s,0.07,1.25,0.06,(sx,1.75,D/2+0.17),"madeira_esc",f"janela_cruz_v_{sx}")
        box(s,0.8,0.07,0.06,(sx,1.8,D/2+0.17),"madeira_esc",f"janela_cruz_h_{sx}")
        box(s,1.05,0.14,0.3,(sx,1.08,D/2+0.16),"pedra_clara",f"janela_peitoril_{sx}")
    # telhado quebrado: duas águas, uma parcial
    roof_y=H+1.3
    for side,cover in ((-1,1.0),(1,0.6)):
        ang=-side*0.40; plen=3.45*cover
        cx=side*(0.15+plen/2*math.cos(0.40)); cy=roof_y-plen/2*math.sin(0.40)
        box(s,plen,0.13,D+0.7,(cx,cy,0),"telha",f"telhado_{side}",rot=(0,0,ang))
        for i in range(7):
            t=i/6; x=side*(0.2+t*3.0*cover); y=roof_y+0.06-t*3.0*cover*math.tan(0.40)
            cyl(s,0.085,D+0.72,(x,y,0),random.choice(variants("telha")),f"telha_fileira_{side}_{i}",rot=(math.pi/2,0,0),sec=10)
    cyl(s,0.14,D+0.7,(0,roof_y+0.08,0),"madeira_esc","cumeeira",rot=(math.pi/2,0,0),sec=10)
    # vigas expostas do lado quebrado + empena triangular
    for i in range(4):
        tube(s,(0.2,roof_y-0.05,-1.8+i*1.2),(2.9,roof_y-1.2,-1.8+i*1.2),0.07,0.05,"madeira_esc",f"viga_{i}",sec=8)
    put(s,extrude_poly([(-W/2,0),(W/2,0),(0,1.55)],0.3),"reboco","empena_fundo",T((0,H,-D/2)))
    # chaminé + escombros + musgo + rachaduras
    stone_wall(s,0.7,1.6,0.7,(-1.9,roof_y+0.2,-1.2),"pedra","chamine",rows=5)
    box(s,0.9,0.16,0.9,(-1.9,roof_y+1.05,-1.2),"pedra_clara","chamine_tampa")
    for i in range(7):
        rock(s,random.uniform(.18,.42),(random.uniform(-3,3.2),0.12,D/2+random.uniform(.4,1.1)),
             random.choice(["pedra","pedra_esc"]),f"escombro_{i}",seed=10+i)
    crack(s,(-2.4,2.7,D/2+0.2),1.5,name="rachadura_frente")
    crack(s,(2.5,2.4,D/2+0.2),1.1,name="rachadura_frente2",rot_z=-0.5)
    for i in range(5):
        sphere(s,random.uniform(.15,.3),(random.uniform(-2.6,2.6),random.uniform(.2,.7),D/2+0.16),
               "musgo",f"musgo_{i}",scale=(1.4,0.7,0.35),sub=2)
    box(s,W+0.8,0.22,D+0.8,(0,0.11,0),"pedra_esc","fundacao")
    # venezianas quebradas + caminho de pedras + barril
    for sx in (-1.85,1.85):
        box(s,0.42,1.15,0.05,(sx-0.68,1.72,D/2+0.22),"madeira",f"veneziana_{sx}",rot=(0,0.35,0.06))
        box(s,0.42,0.8,0.05,(sx+0.68,1.5,D/2+0.2),"madeira_esc",f"veneziana_quebrada_{sx}",rot=(0,-0.5,0.28))
    for i in range(5):
        sphere(s,0.34,(random.uniform(-.25,.25),0.02,D/2+0.7+i*0.62),random.choice(variants("pedra_clara")),f"caminho_pedra_{i}",scale=(1.15,0.22,0.9),sub=2)
    put(s,lathe([(0.30,0),(0.38,0.3),(0.40,0.55),(0.33,0.85),(0.30,0.9)],16),"madeira","barril",T((2.9,0,D/2+0.55)))
    for y in (0.18,0.72): torus(s,0.385,0.03,(2.9,y,D/2+0.55),"ferro",f"barril_cinta_{y}",rot=(math.pi/2,0,0))
    return s

def portao_catedral():
    s=trimesh.Scene()
    for sx in (-3.6,3.6):
        frustum(s,1.25,1.0,6.4,(sx,3.2,0),"pedra",f"torre_{sx}",sec=18)
        cyl(s,1.28,0.35,(sx,6.55,0),"pedra_clara",f"torre_cornija_{sx}",sec=18)
        cone(s,1.35,2.0,(sx,7.7,0),"pedra_esc",f"torre_telhado_{sx}",sec=18)
        sphere(s,0.16,(sx,8.85,0),"ouro",f"torre_esfera_{sx}",sub=2)
        cone(s,0.05,0.7,(sx,9.25,0),"ferro",f"torre_espigao_{sx}",sec=8)
        for wy in (2.2,4.2):
            arch(s,0.5,1.1,0.1,(sx,wy,1.08),"vitral",f"torre_janela_{sx}_{wy}",pointed=True)
        for i in range(8):  # ameias
            a=i/8*2*math.pi
            box(s,0.34,0.5,0.24,(sx+1.18*math.cos(a),6.15,1.18*math.sin(a)),"pedra",f"ameia_{sx}_{i}",rot=(0,-a,0))
        crack(s,(sx-0.5,5.4,1.12),1.6,name=f"rachadura_torre_{sx}")
    # muro central com arco ogival
    stone_wall(s,5.4,5.2,0.7,(0,2.6,-0.15),"pedra","muro",rows=9)
    arch(s,2.7,4.3,0.75,(0,0,0.05),"escuro","vao_portao",pointed=True)
    arch(s,3.15,4.65,0.35,(0,0,0.28),"pedra_clara","moldura_portao",pointed=True)
    arch(s,2.7,4.3,0.4,(0,0,0.32),"escuro","vao_portao2",pointed=True)
    # grade de ferro: barras + pontas + travessas
    for i in range(9):
        x=-1.16+i*0.29
        cyl(s,0.035,3.9,(x,1.95,0.30),"ferro",f"grade_barra_{i}",sec=8)
        cone(s,0.07,0.3,(x,4.05,0.30),"ferro",f"grade_ponta_{i}",sec=8)
    for y in (0.7,2.0,3.3):
        box(s,2.6,0.09,0.07,(0,y,0.34),"ferro",f"grade_travessa_{y}")
    sphere(s,0.17,(0,4.95,0.35),"cristal","olho_eclipse",scale=(1,1,0.45),sub=3)
    torus(s,0.30,0.045,(0,4.95,0.35),"ouro","anel_eclipse")
    for sx in (-2.15,2.15):  # tochas do portão
        cyl(s,0.05,0.8,(sx,2.5,0.55),"ferro",f"tocha_suporte_{sx}",rot=(0.5,0,0),sec=8)
        put(s,lathe([(0.02,0),(0.16,0.12),(0.20,0.30),(0.10,0.42)],14),"ferro",f"tocha_cesta_{sx}",T((sx,2.85,0.72)))
        put(s,lathe([(0.001,0),(0.15,0.10),(0.11,0.34),(0.04,0.55),(0.001,0.72)],14),"chama",f"chama_{sx}",T((sx,3.05,0.72)))
        put(s,lathe([(0.001,0),(0.08,0.08),(0.05,0.26),(0.001,0.42)],12),"chama_nucleo",f"chama_nucleo_{sx}",T((sx,3.08,0.72)))
    box(s,9.6,0.3,2.4,(0,0.15,0),"pedra_esc","base_portao")
    # estandartes violeta rasgados + correntes penduradas
    for sx in (-2.15,2.15):
        cyl(s,0.035,1.3,(sx,4.85,0.55),"ferro",f"estandarte_barra_{sx}",rot=(0,0,math.pi/2),sec=8)
        put(s,extrude_poly([(-0.42,0),(0.42,0),(0.42,-1.5),(0.1,-1.15),(-0.05,-1.7),(-0.42,-1.3)],0.04),
            "vitral",f"estandarte_{sx}",T((sx,4.82,0.55)))
        sphere(s,0.13,(sx,4.05,0.58),"ouro",f"estandarte_sol_{sx}",scale=(1,1,0.35),sub=2)
    for sx in (-1.55,1.55):
        for i in range(7):
            torus(s,0.075,0.022,(sx,4.5-i*0.15,0.5),"ferro",f"corrente_{sx}_{i}",rot=(0,i*math.pi/2,0),sec=(14,6))
    return s

def fachada_gotica():
    s=trimesh.Scene()
    stone_wall(s,7.6,8.6,0.8,(0,4.3,0),"pedra","fachada",rows=13)
    put(s,extrude_poly([(-3.8,0),(3.8,0),(0,3.4)],0.8),"pedra","frontao",T((0,8.6,0)))
    # contrafortes escalonados
    for sx in (-3.35,3.35,-1.95,1.95):
        for lvl,(w,h) in enumerate([(0.85,3.2),(0.68,2.6),(0.5,2.2)]):
            y=sum([3.2,2.6,2.2][:lvl])+h/2
            box(s,w,h,0.95-lvl*0.18,(sx,y,0.55-lvl*0.1),"pedra_esc",f"contraforte_{sx}_{lvl}")
        cone(s,0.34,1.5,(sx,9.4,0.35),"pedra_esc",f"pinaculo_{sx}",sec=10)
        sphere(s,0.11,(sx,10.25,0.35),"ouro",f"pinaculo_esfera_{sx}",sub=2)
    # vitral ogival central com caixilhos
    arch(s,2.5,5.6,0.18,(0,2.4,0.42),"pedra_clara","vitral_moldura",pointed=True)
    arch(s,2.15,5.3,0.2,(0,2.45,0.46),"vitral","vitral",pointed=True)
    for x in (-0.55,0,0.55): box(s,0.09,4.6,0.08,(x,4.9,0.58),"pedra_esc",f"vitral_coluna_{x}")
    for y in (3.6,5.0,6.4): box(s,1.9,0.09,0.08,(0,y,0.58),"pedra_esc",f"vitral_travessa_{y}")
    # rosácea
    torus(s,0.85,0.13,(0,9.55,0.45),"pedra_clara","rosacea_anel")
    cyl(s,0.8,0.12,(0,9.55,0.42),"vitral_azul","rosacea_vidro",rot=(math.pi/2,0,0),sec=28)
    for i in range(8):
        a=i/8*2*math.pi
        box(s,0.09,1.55,0.08,(0,9.55,0.5),"pedra_esc",f"rosacea_raio_{i}",rot=(0,0,a))
    sphere(s,0.2,(0,9.55,0.52),"vitral","rosacea_centro",scale=(1,1,0.4),sub=2)
    # portal ogival + escadaria
    arch(s,1.9,3.1,0.2,(0,0.55,0.42),"pedra_clara","portal_moldura",pointed=True)
    arch(s,1.55,2.85,0.22,(0,0.55,0.46),"madeira_esc","portal_porta",pointed=True)
    box(s,0.06,2.6,0.06,(0,1.85,0.6),"ferro","portal_divisao")
    for sx in (-0.32,0.32): torus(s,0.14,0.03,(sx,1.7,0.62),"ferro",f"portal_argola_{sx}")
    for i in range(3):
        box(s,3.4-i*0.5,0.18,0.55,(0,0.09+i*0.18,0.95-i*0.28),"pedra_clara",f"degrau_{i}")
    # gárgulas simplificadas nos cantos
    for sx in (-3.35,3.35):
        sphere(s,0.3,(sx,8.15,0.75),"pedra_esc",f"gargula_corpo_{sx}",scale=(1,1.15,1.3),sub=2)
        cone(s,0.12,0.5,(sx,8.62,0.85),"pedra_esc",f"gargula_cabeca_{sx}",rot=(0.9,0,0),sec=8)
        for wx in (-0.4,0.4):
            box(s,0.55,0.5,0.06,(sx+wx,8.45,0.45),"pedra_esc",f"gargula_asa_{sx}_{wx}",rot=(0,wx,wx*1.2))
    # treliça diagonal de chumbo no vitral + arcobotantes laterais
    for i in range(-3,4):
        box(s,0.05,4.4,0.05,(i*0.32,4.85,0.60),"ferro",f"vitral_diag_a_{i}",rot=(0,0,0.5))
        box(s,0.05,4.4,0.05,(i*0.32,4.85,0.60),"ferro",f"vitral_diag_b_{i}",rot=(0,0,-0.5))
    for sx in (-3.9,3.9):
        tube(s,(sx,0.2,1.5),(sx*0.88,5.6,0.45),0.20,0.14,"pedra_esc",f"arcobotante_{sx}",sec=10)
        box(s,0.6,1.1,0.6,(sx,0.55,1.55),"pedra",f"arcobotante_base_{sx}")
        cone(s,0.3,1.1,(sx,1.65,1.55),"pedra_esc",f"arcobotante_ponta_{sx}",sec=10)
    crack(s,(-2.9,7.6,0.42),2.2,name="rachadura_fachada")
    box(s,8.6,0.3,2.6,(0,0.15,0.3),"pedra_esc","base_fachada")
    return s

def lapide(variant=0):
    s=trimesh.Scene()
    if variant==0:  # topo arredondado
        box(s,0.72,1.05,0.16,(0,0.52,0),"pedra",f"lapide_corpo")
        cyl(s,0.36,0.16,(0,1.05,0),"pedra","lapide_topo",rot=(math.pi/2,0,0),sec=20)
        torus(s,0.17,0.035,(0,0.92,0.1),"pedra_clara","lapide_anel")
        box(s,0.44,0.05,0.03,(0,0.62,0.09),"pedra_esc","lapide_inscricao1")
        box(s,0.34,0.05,0.03,(0,0.48,0.09),"pedra_esc","lapide_inscricao2")
    elif variant==1:  # cruz
        box(s,0.8,0.55,0.5,(0,0.27,0),"pedra_esc","lapide_base")
        box(s,0.22,1.35,0.16,(0,1.2,0),"pedra_clara","cruz_vertical")
        box(s,0.85,0.22,0.16,(0,1.45,0),"pedra_clara","cruz_horizontal")
        sphere(s,0.13,(0,1.45,0.1),"cristal","cruz_gema",scale=(1,1,0.5),sub=2)
    else:  # obelisco quebrado, inclinado
        frustum(s,0.34,0.2,1.5,(0,0.95,0),"pedra","obelisco",rot=(0,0,0.1),sec=4)
        box(s,0.85,0.4,0.85,(0,0.2,0),"pedra_esc","obelisco_base")
        rock(s,0.22,(0.55,0.14,0.3),"pedra","obelisco_pedaco",seed=5)
    box(s,1.0,0.16,0.7,(0,0.08,0.05),"pedra_esc","lapide_fundacao")
    sphere(s,0.2,(0.3,0.16,0.3),"musgo","lapide_musgo",scale=(1.3,0.5,1),sub=2)
    crack(s,(0.18,1.25,0.1),0.7,name="rachadura_lapide")
    return s

def mausoleu():
    s=trimesh.Scene()
    box(s,3.6,0.35,3.2,(0,0.17,0),"pedra_esc","mausoleu_base")
    stone_wall(s,3.0,2.5,0.3,(0,1.6,-1.35),"pedra","mausoleu_fundo",rows=6)
    stone_wall(s,2.7,2.5,0.3,(-1.5,1.6,0),"pedra","mausoleu_esq",rows=6,rot=(0,math.pi/2,0))
    stone_wall(s,2.7,2.5,0.3,(1.5,1.6,0),"pedra","mausoleu_dir",rows=6,rot=(0,math.pi/2,0))
    stone_wall(s,3.0,0.7,0.3,(0,2.5,1.35),"pedra","mausoleu_verga",rows=2)
    for sx in (-1.35,1.35):  # colunas frontais com capitel
        cyl(s,0.17,2.5,(sx,1.6,1.45),"pedra_clara",f"coluna_{sx}",sec=16)
        box(s,0.5,0.22,0.5,(sx,2.95,1.45),"pedra_clara",f"capitel_{sx}")
        box(s,0.5,0.22,0.5,(sx,0.45,1.45),"pedra_clara",f"coluna_base_{sx}")
        for i in range(6):
            a=i/6*2*math.pi
            cyl(s,0.028,2.3,(sx+0.17*math.cos(a),1.6,1.45+0.17*math.sin(a)),"pedra",f"coluna_canelura_{sx}_{i}",sec=6)
    arch(s,1.15,2.1,0.14,(0,0.35,1.38),"ferro","mausoleu_porta",pointed=True)
    for i in range(5):
        cyl(s,0.03,1.8,(-0.4+i*0.2,1.25,1.48),"ferro",f"mausoleu_grade_{i}",sec=8)
    put(s,extrude_poly([(-1.95,0),(1.95,0),(0,1.05)],3.3),"pedra_esc","mausoleu_telhado",T((0,3.05,0)))
    sphere(s,0.16,(0,4.25,0),"cristal","mausoleu_orbe",sub=2)
    cone(s,0.05,0.55,(0,4.6,0),"ferro","mausoleu_espigao",sec=8)
    for sx in (-1.7,1.7):  # urnas
        put(s,lathe([(0.16,0),(0.26,0.15),(0.30,0.45),(0.18,0.62),(0.24,0.72)],16),"pedra_clara",f"urna_{sx}",T((sx,0.35,1.5)))
    crack(s,(-1.15,2.5,1.52),1.2,name="rachadura_mausoleu")
    for i in range(5):  # fileiras de telha do mausoléu
        for side in (-1,1):
            t=i/4; cyl(s,0.07,3.35,(side*(1.75-t*1.6),3.18+t*0.92,0),random.choice(variants("pedra_esc")),
                       f"mausoleu_telha_{side}_{i}",rot=(math.pi/2,0,0),sec=8)
    return s

def arvore_morta(variant=0):
    s=trimesh.Scene(); rng=random.Random(100+variant)
    lean=[0.0,0.35,-0.3][variant]
    # tronco retorcido em segmentos afunilando
    pts=[(0,0,0)]; p=np.array([0.,0,0]); direction=np.array([lean,1,0.1*variant],float)
    direction/=np.linalg.norm(direction)
    for i in range(5):
        p=p+direction*0.95; pts.append(tuple(p))
        direction=direction+np.array([rng.uniform(-.22,.22),0,rng.uniform(-.22,.22)])
        direction/=np.linalg.norm(direction)
    for i in range(len(pts)-1):
        tube(s,pts[i],pts[i+1],0.34-i*0.05,0.29-i*0.05,"casca",f"tronco_{i}",sec=12)
    # raízes
    for i in range(5):
        a=i/5*2*math.pi+variant
        tube(s,(0,0.35,0),(1.05*math.cos(a),-0.05,1.05*math.sin(a)),0.16,0.04,"casca",f"raiz_{i}",sec=8)
    # galhos recursivos finos
    counter=[0]
    def branch(p,d,length,r,depth):
        if depth==0 or r<0.012: return
        end=p+d*length
        tube(s,tuple(p),tuple(end),r,r*0.62,random.choice(variants("casca")) if depth>2 else random.choice(variants("casca_clara")),
             f"galho_{counter[0]}",sec=7); counter[0]+=1
        for _ in range(2 if depth>1 else rng.choice([1,2])):
            nd=d+np.array([rng.uniform(-.75,.75),rng.uniform(-.05,.55),rng.uniform(-.75,.75)])
            nd/=np.linalg.norm(nd)
            branch(end,nd,length*rng.uniform(.62,.8),r*0.62,depth-1)
    for i in range(3,6):
        base=np.array(pts[min(i,len(pts)-1)],float)
        for k in range(2):
            d=np.array([rng.uniform(-1,1),rng.uniform(.35,.9),rng.uniform(-1,1)],float); d/=np.linalg.norm(d)
            branch(base,d,1.25,0.11,4)
    # galho quebrado + cogumelos pálidos
    tube(s,pts[2],(pts[2][0]+0.8,pts[2][1]+0.25,pts[2][2]+0.3),0.09,0.07,"casca_clara","galho_quebrado",sec=8)
    for i in range(4):
        sphere(s,0.09,(rng.uniform(-.3,.3),rng.uniform(.3,1.1),0.3),"osso",f"cogumelo_{i}",scale=(1,0.55,1),sub=2)
    for i in range(6):  # musgo pendurado dos galhos
        bx,by,bz=pts[3+rng.randrange(3)]
        x,z=bx+rng.uniform(-1.4,1.4),bz+rng.uniform(-1.2,1.2)
        tube(s,(x,by+rng.uniform(.4,1.4),z),(x+rng.uniform(-.1,.1),by+rng.uniform(-.6,.2),z),
             0.035,0.012,"musgo",f"musgo_pendente_{i}",sec=6)
    return s

def tocha():
    s=trimesh.Scene()
    put(s,lathe([(0.34,0),(0.30,0.12),(0.12,0.3),(0.09,0.5)],16),"ferro","tocha_base")
    cyl(s,0.055,1.9,(0,1.35,0),"ferro","tocha_poste",sec=12)
    torus(s,0.11,0.03,(0,0.75,0),"ouro","tocha_anel1",rot=(math.pi/2,0,0))
    torus(s,0.11,0.03,(0,1.95,0),"ouro","tocha_anel2",rot=(math.pi/2,0,0))
    for i in range(3):  # garras segurando a cesta
        a=i/3*2*math.pi
        tube(s,(0,2.05,0),(0.26*math.cos(a),2.5,0.26*math.sin(a)),0.035,0.025,"ferro",f"tocha_garra_{i}",sec=8)
    put(s,lathe([(0.05,0),(0.24,0.1),(0.30,0.34),(0.34,0.48)],18),"ferro","tocha_cesta",T((0,2.3,0)))
    sphere(s,0.2,(0,2.78,0),"madeira_esc","tocha_carvao",scale=(1.15,0.55,1.15),sub=2)
    put(s,lathe([(0.001,0),(0.24,0.14),(0.18,0.48),(0.07,0.82),(0.001,1.05)],18),"chama","chama",T((0,2.8,0)))
    put(s,lathe([(0.001,0),(0.13,0.1),(0.09,0.36),(0.001,0.62)],14),"chama_nucleo","chama_nucleo",T((0,2.83,0)))
    return s

def bau():
    s=trimesh.Scene()
    box(s,1.15,0.55,0.75,(0,0.3,0),"madeira","bau_corpo")
    for i in range(4):  # tábuas
        box(s,1.17,0.03,0.77,(0,0.14+i*0.14,0),"madeira_esc",f"bau_tabua_{i}")
    cyl(s,0.38,1.15,(0,0.58,0),"madeira","bau_tampa",rot=(0,0,math.pi/2),sec=20)
    for x in (-0.42,0,0.42):  # cintas de ferro acompanhando a tampa
        torus(s,0.40,0.045,(x,0.58,0),"ferro",f"bau_cinta_tampa_{x}",rot=(0,math.pi/2,0))
        box(s,0.09,0.58,0.79,(x,0.3,0),"ferro",f"bau_cinta_{x}")
    box(s,0.24,0.3,0.08,(0,0.52,0.4),"ouro","bau_fechadura")
    sphere(s,0.07,(0,0.5,0.46),"escuro","bau_buraco",scale=(1,1.3,0.5),sub=2)
    box(s,1.05,0.035,0.03,(0,0.585,0.385),"chama_nucleo","bau_brilho_fresta")
    for sx in (-0.62,0.62):
        torus(s,0.13,0.03,(sx,0.35,0),"ferro",f"bau_alca_{sx}",rot=(0,math.pi/2,0))
    for sx in (-0.48,0.48):
        for sz in (-0.28,0.28):
            box(s,0.14,0.12,0.14,(sx,0.06,sz),"ferro",f"bau_pe_{sx}_{sz}")
    return s

def altar():
    s=trimesh.Scene()
    cyl(s,2.3,0.28,(0,0.14,0),"pedra_esc","altar_degrau1",sec=28)
    cyl(s,1.8,0.28,(0,0.42,0),"pedra","altar_degrau2",sec=28)
    cyl(s,1.3,0.3,(0,0.7,0),"pedra_clara","altar_degrau3",sec=28)
    torus(s,1.05,0.05,(0,0.87,0),"cristal","altar_anel_runas",rot=(math.pi/2,0,0))
    for i in range(12):  # runas ao redor
        a=i/12*2*math.pi
        box(s,0.07,0.2,0.05,(1.55*math.cos(a),0.58,1.55*math.sin(a)),"cristal",f"runa_{i}",rot=(0,-a,0.3))
    # mesa de pedra com garra segurando o cristal
    frustum(s,0.55,0.38,0.85,(0,1.27,0),"pedra_esc","altar_mesa",sec=10)
    for i in range(4):
        a=i/4*2*math.pi+0.4
        tube(s,(0.3*math.cos(a),1.6,0.3*math.sin(a)),(0.42*math.cos(a),2.25,0.42*math.sin(a)),
             0.07,0.03,"ferro",f"altar_garra_{i}",sec=8)
    # Coração de Cinzas: cristal facetado flutuante
    heart=trimesh.creation.icosphere(subdivisions=1,radius=0.42)
    v=heart.vertices.copy(); v[:,1]*=1.45; v[v[:,1]<0,1]*=1.35; heart.vertices=v
    put(s,heart,"cristal","coracao_de_cinzas",T((0,2.35,0),rot=(0.2,0.6,0.1)))
    torus(s,0.62,0.03,(0,2.35,0),"ouro","altar_anel_flutuante",rot=(1.2,0.3,0))
    for i in range(6):  # fragmentos orbitando (estáticos no modelo; animar na integração)
        a=i/6*2*math.pi
        sphere(s,0.07,(0.75*math.cos(a),2.35+0.18*math.sin(a*2),0.75*math.sin(a)),"cristal",f"fragmento_{i}",scale=(1,1.6,1),sub=1)
    for i in range(8):  # velas votivas nos degraus
        a=i/8*2*math.pi+0.25; x,z=1.95*math.cos(a),1.95*math.sin(a)
        cyl(s,0.05,0.22,(x,0.39,z),"osso",f"vela_{i}",sec=8)
        put(s,lathe([(0.001,0),(0.045,0.04),(0.001,0.16)],8),"chama_nucleo",f"vela_chama_{i}",T((x,0.5,z)))
    for sx in (-1.65,1.65):  # pilares quebrados com chama violeta
        frustum(s,0.24,0.19,1.5 if sx<0 else 1.05,(sx,0.75 if sx<0 else 0.52,0.9),"pedra",f"pilar_{sx}",sec=12)
        y=1.62 if sx<0 else 1.17
        put(s,lathe([(0.001,0),(0.16,0.1),(0.11,0.36),(0.001,0.58)],14),"cristal",f"chama_violeta_{sx}",T((sx,y,0.9)))
    return s

def rochas():
    s=trimesh.Scene()
    rock(s,0.85,(0,0.55,0),"pedra","rocha_grande",seed=3,flat=0.8)
    rock(s,0.5,(0.95,0.32,0.35),"pedra_esc","rocha_media",seed=7)
    rock(s,0.34,(-0.8,0.22,0.45),"pedra_clara","rocha_pequena",seed=11)
    rock(s,0.22,(0.45,0.15,-0.6),"pedra","rocha_mini",seed=13)
    sphere(s,0.3,(-0.35,0.95,0.25),"musgo","rocha_musgo",scale=(1.3,0.4,1),sub=2)
    return s

PIECES = {
 "casa_ruinas": ("Casa em ruínas (vila)", casa_ruinas),
 "portao_catedral": ("Muro e portão da catedral", portao_catedral),
 "fachada_gotica": ("Fachada gótica com vitral", fachada_gotica),
 "lapide_arredondada": ("Lápide arredondada", lambda: lapide(0)),
 "lapide_cruz": ("Lápide em cruz", lambda: lapide(1)),
 "lapide_obelisco": ("Obelisco quebrado", lambda: lapide(2)),
 "mausoleu": ("Mausoléu", mausoleu),
 "arvore_morta_a": ("Árvore morta A", lambda: arvore_morta(0)),
 "arvore_morta_b": ("Árvore morta B (inclinada)", lambda: arvore_morta(1)),
 "arvore_morta_c": ("Árvore morta C", lambda: arvore_morta(2)),
 "tocha": ("Tocha / poste com chama", tocha),
 "bau_loot": ("Baú de loot", bau),
 "altar_coracao": ("Altar do Coração de Cinzas", altar),
 "rochas": ("Rochas", rochas),
}


def merge_by_material(scene):
    """Funde as partes por material: poucos draw calls por peça (celular)."""
    groups={}
    for node in scene.graph.nodes_geometry:
        Tmat, gname = scene.graph[node]
        g=scene.geometry[gname].copy(); g.apply_transform(Tmat)
        key=g.visual.material.name
        groups.setdefault(key,[]).append(g)
    out=trimesh.Scene()
    for key,parts in groups.items():
        merged=trimesh.util.concatenate(parts)
        merged.visual=trimesh.visual.TextureVisuals(material=material(key))
        out.add_geometry(merged,node_name=key,geom_name=key)
    return out

# ---------- renderizador software (preview honesto dos próprios modelos) ----------
def scene_tris(scene, offset=(0,0,0), rot_y=0.0, scale=1.0):
    tris=[]; cols=[]; emis=[]; rough=[]; metal=[]
    R=tf.rotation_matrix(rot_y,[0,1,0])[:3,:3]
    for node in scene.graph.nodes_geometry:
        Tmat, geom_name = scene.graph[node]
        g=scene.geometry[geom_name]
        mat=g.visual.material
        base=np.array(mat.baseColorFactor[:3],float)
        base=base/255.0 if base.max()>1.5 else base
        em=np.array(mat.emissiveFactor[:3],float) if getattr(mat,"emissiveFactor",None) is not None else np.zeros(3)
        v=(R@(g.vertices*scale).T).T + np.array(offset)
        f=g.faces
        tris.append(v[f]); cols.append(np.tile(base,(len(f),1))); emis.append(np.tile(em,(len(f),1)))
        rough.append(np.full(len(f),getattr(mat,"roughnessFactor",0.9) or 0.9))
        metal.append(np.full(len(f),getattr(mat,"metallicFactor",0.0) or 0.0))
    return (np.vstack(tris),np.vstack(cols),np.vstack(emis),
            np.concatenate(rough),np.concatenate(metal))

def render(items, size, bg_top=(38,30,54), bg_bot=(10,9,18), eclipse=False, ground_y=0.0):
    """Câmera ortográfica 3/4 com luz quente do eclipse + preenchimento frio,
    sombras longas projetadas no chão, névoa por profundidade, brilho especular
    em ferro/ouro/vitral, glow dos emissivos e vinheta."""
    from PIL import ImageFilter
    W,H=size
    img=Image.new("RGB",(W,H),bg_bot)
    dr=ImageDraw.Draw(img,"RGBA")
    for y in range(H):
        t=y/H; c=tuple(int(bg_top[i]*(1-t)+bg_bot[i]*t) for i in range(3))
        dr.line([(0,y),(W,y)],fill=c)
    if eclipse:
        cx,cy,r=W*0.79,H*0.15,min(W,H)*0.105
        for rr,alpha in [(2.4,26),(1.7,44),(1.3,70)]:
            dr.ellipse([cx-r*rr,cy-r*rr,cx+r*rr,cy+r*rr],fill=(150,80,190,alpha))
        dr.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(16,12,26,255),outline=(255,176,92,255),width=4)
    all_t=[];all_c=[];all_e=[];all_r=[];all_m=[]
    for sc,off,ry,sc_ in items:
        t,c,e,r,m=scene_tris(sc,off,ry,sc_); all_t.append(t);all_c.append(c);all_e.append(e);all_r.append(r);all_m.append(m)
    tris=np.vstack(all_t); cols=np.vstack(all_c); emis=np.vstack(all_e)
    rough=np.concatenate(all_r); metal=np.concatenate(all_m)
    az,el=math.radians(32),math.radians(24)
    Rz=np.array([[math.cos(az),0,math.sin(az)],[0,1,0],[-math.sin(az),0,math.cos(az)]])
    Rx=np.array([[1,0,0],[0,math.cos(el),-math.sin(el)],[0,math.sin(el),math.cos(el)]])
    cam=Rx@Rz
    p=tris@cam.T
    lo,hi=p.reshape(-1,3).min(0),p.reshape(-1,3).max(0)
    span=np.maximum(hi-lo,1e-6); k=min(W*0.94/span[0],H*0.94/span[1])
    def proj(q):
        return np.column_stack([W/2+(q[:,0]-(lo[0]+hi[0])/2)*k, H/2-(q[:,1]-(lo[1]+hi[1])/2)*k])
    # luz principal quente, baixa (fim de tarde/eclipse) -> sombras longas
    sun=np.array([-0.62,0.52,0.42]); sun/=np.linalg.norm(sun)
    fill=np.array([0.65,0.35,-0.4]); fill/=np.linalg.norm(fill)
    if ground_y is not None:
        corners=np.array([[-16,ground_y,-11],[16,ground_y,-11],[16,ground_y,11],[-16,ground_y,11]],float)
        dr.polygon([tuple(q) for q in proj(corners@cam.T)],fill=(34,33,44,255))
        path=np.array([[-1.7,ground_y+0.01,11],[1.7,ground_y+0.01,11],[1.15,ground_y+0.01,-11],[-1.15,ground_y+0.01,-11]],float)
        dr.polygon([tuple(q) for q in proj(path@cam.T)],fill=(58,55,64,255))
        # sombras projetadas no chão, desfocadas
        shadow=Image.new("RGBA",(W,H),(0,0,0,0)); sdr=ImageDraw.Draw(shadow)
        flat=tris.copy()
        t=(flat[:,:,1]-ground_y)/max(sun[1],0.05)
        flat[:,:,0]-=sun[0]*t; flat[:,:,2]-=sun[2]*t; flat[:,:,1]=ground_y+0.02
        sp=proj((flat@cam.T).reshape(-1,3)).reshape(-1,3,2)
        for tri in sp:
            sdr.polygon([tuple(q) for q in tri],fill=(4,4,10,110))
        shadow=shadow.filter(ImageFilter.GaussianBlur(6))
        img.paste(Image.alpha_composite(img.convert("RGBA"),shadow).convert("RGB"),(0,0))
        dr=ImageDraw.Draw(img,"RGBA")
    normals=np.cross(tris[:,1]-tris[:,0],tris[:,2]-tris[:,0])
    ln=np.linalg.norm(normals,axis=1,keepdims=True); normals=normals/np.maximum(ln,1e-9)
    # faces de costas (extrusões) recebem luz invertida p/ não ficarem pretas
    view=np.array([0.35,0.45,0.82]); view/=np.linalg.norm(view)
    flip=np.where(normals@view<0,-1.0,1.0); normals=normals*flip[:,None]
    diff=np.clip(normals@sun,0,1)**1.15
    diff_fill=np.clip(normals@fill,0,1)
    hemi=0.5+0.5*normals[:,1]
    amb=np.array([0.30,0.33,0.46])*hemi[:,None]+np.array([0.10,0.08,0.12])
    warm=np.array([1.05,0.72,0.44]); cool=np.array([0.36,0.44,0.66])
    shade=amb+diff[:,None]*warm*0.95+diff_fill[:,None]*cool*0.38
    # especular Blinn p/ materiais lisos/metálicos (ferro, ouro, vitral)
    half=sun+view; half/=np.linalg.norm(half)
    spec=np.clip(normals@half,0,1)**(8+60*(1-rough))*(1-rough)*(0.35+0.65*metal)
    rgb=cols*shade+spec[:,None]*np.array([1.0,0.85,0.65])+emis*0.9
    # névoa por profundidade
    depth=p[:,:,2].mean(1)
    fog=np.clip((depth-depth.min())/max(depth.max()-depth.min(),1e-6),0,1)*0.30
    rgb=rgb*(1-fog[:,None])+np.array([0.16,0.15,0.24])[None,:]*fog[:,None]
    rgb=np.clip(rgb,0,1)**0.92
    order=np.argsort(depth)
    scr=proj(p.reshape(-1,3)).reshape(-1,3,2)
    glow=Image.new("RGBA",(W,H),(0,0,0,0)); gdr=ImageDraw.Draw(glow)
    for i in order:
        c=tuple((rgb[i]*255).astype(int))
        dr.polygon([tuple(q) for q in scr[i]],fill=c)
        if emis[i].max()>0.25:
            gc=tuple((np.clip(emis[i],0,1)*255).astype(int))+(120,)
            gdr.polygon([tuple(q) for q in scr[i]],fill=gc)
    glow=glow.filter(ImageFilter.GaussianBlur(14))
    img=Image.alpha_composite(img.convert("RGBA"),glow).convert("RGB")
    # vinheta
    vig=Image.new("L",(W,H),0); vdr=ImageDraw.Draw(vig)
    vdr.ellipse([-W*0.25,-H*0.25,W*1.25,H*1.25],fill=255)
    vig=vig.filter(ImageFilter.GaussianBlur(min(W,H)//6))
    dark=Image.new("RGB",(W,H),(5,5,10))
    img=Image.composite(img,dark,vig)
    return img

def font(sz,bold=False):
    path="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    return ImageFont.truetype(path,sz)

def main():
    scenes={}
    for key,(label,fn) in PIECES.items():
        sc=merge_by_material(fn()); scenes[key]=sc
        sc.export(os.path.join(OUT,f"{key}.glb"))
        b=sc.bounds; ext=b[1]-b[0]
        tris=sum(len(g.faces) for g in sc.geometry.values())
        print(f"{key}: {ext[0]:.1f}x{ext[1]:.1f}x{ext[2]:.1f} m, {tris} tris, {len(sc.geometry)} partes")
    # folha de preview: grade de peças nomeadas
    keys=list(PIECES); cols=4; rows=math.ceil(len(keys)/cols)
    cell_w,cell_h=520,470
    sheet=Image.new("RGB",(cols*cell_w,rows*cell_h+90),(16,15,24))
    dr=ImageDraw.Draw(sheet)
    dr.text((30,22),"Cinzas de Valdris — kit 3D de ambientes (modelos reais, render software)",
            font=font(34,True),fill=(235,225,205))
    for idx,key in enumerate(keys):
        cx,cy=(idx%cols)*cell_w,(idx//cols)*cell_h+90
        img=render([(scenes[key],(0,0,0),0.0,1.0)],(cell_w-16,cell_h-64),ground_y=None)
        sheet.paste(img,(cx+8,cy+8))
        dr.rectangle([cx+8,cy+8,cx+cell_w-8,cy+cell_h-56],outline=(90,80,110),width=2)
        dr.text((cx+18,cy+cell_h-52),PIECES[key][0],font=font(24,True),fill=(240,230,210))
        dr.text((cx+18,cy+cell_h-24),f"{key}.glb",font=font(18),fill=(170,160,190))
    sheet.save(os.path.join(OUT,"preview-kit-ambientes.png"))
    # diorama: canto do mundo juntando as peças
    items=[
        (scenes["fachada_gotica"],(0,0,-9),0,1.0),
        (scenes["portao_catedral"],(-8.5,0,-4),0.5,0.85),
        (scenes["casa_ruinas"],(8.2,0,-3.5),-0.55,1.0),
        (scenes["mausoleu"],(-7.6,0,3.6),0.7,1.0),
        (scenes["altar_coracao"],(0,0,1.5),0,1.0),
        (scenes["arvore_morta_a"],(-4.6,0,-1),0.4,1.0),
        (scenes["arvore_morta_b"],(5.2,0,2.6),-0.8,1.0),
        (scenes["arvore_morta_c"],(9.6,0,3.4),1.9,0.9),
        (scenes["lapide_arredondada"],(-4.9,0,5.2),0.3,1.0),
        (scenes["lapide_cruz"],(-3.7,0,6.1),-0.2,1.0),
        (scenes["lapide_obelisco"],(-6.1,0,6.3),0.9,1.0),
        (scenes["tocha"],(-2.6,0,4.6),0,1.0),
        (scenes["tocha"],(2.6,0,4.6),0,1.0),
        (scenes["tocha"],(-2.6,0,-3.4),0,1.0),
        (scenes["tocha"],(2.6,0,-3.4),0,1.0),
        (scenes["bau_loot"],(3.9,0,0.4),-0.6,1.0),
        (scenes["rochas"],(6.8,0,6.0),0.5,1.0),
        (scenes["rochas"],(-9.8,0,-0.5),2.2,0.8),
    ]
    dio=render(items,(2000,1400),eclipse=True,ground_y=0.0)
    dio.save(os.path.join(OUT,"preview-diorama-ambientes.png"))
    print("previews salvos")

if __name__=="__main__":
    main()
