import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./save";
import type { SaveState } from "./save";
import { Game, type GameEvent, type InteractTarget } from "./game/engine";
import { Renderer3D, preloadModelFiles, stopModelPreload } from "./game/renderer3d";
import { resolveAnchoredMove, type InputAnchor } from "./game/camera";
import {
  OBJECTIVES,
  INTRO_PAGES,
  ALTAR_CHOICES,
  MARTA_PAGES,
  MARTA_CHOICES,
  PRISIONEIRO_PAGES,
  PRISIONEIRO_CHOICES,
  BOSS_INTRO_PAGES,
  VICTORY_PAGES,
  DEFEAT_LINES,
  REGION_HOOKS,
  newSave,
  RARITY_COLOR,
  RARITY_LABEL,
  SLOT_LABEL,
  itemPower,
  itemStatLine,
  itemSellValue,
  weaponKindFor,
  weaponStyleFor,
  type Item,
  type ItemSlot,
  type StoryPage,
} from "./game/data";
import { REGIONS, PATHS, CHESTS, SAFE_ZONES, WORLD_W, WORLD_H, RESPAWN_VILA, RESPAWN_PORTAO, NPCS } from "./game/world";
import { playSound, setMuted } from "./game/sfx";
import keyart from "./assets/keyart.webp";

type Screen = "menu" | "story" | "game";

/** Marca visível da versão: menu e pausa mostram, para o Luiz confirmar
 *  no celular que o bundle novo (avisos fora do centro) já chegou. */
const BUILD_TAG = "Versão 56 · avisos fora do centro";
type Snapshot = ReturnType<Game["snapshot"]>;

declare global {
  interface Window {
    __THREE_GAME_DIAGNOSTICS__?: {
      renderer: () => ReturnType<Renderer3D["getDiagnostics"]>;
      state: () => Snapshot | null;
    };
  }
}

/** Aviso lateral único (toast, dica, região, nível): fila de 1 por vez,
 *  encostado na borda esquerda, some sozinho em 3–4 s com fade.
 *  Nada informativo mora no centro da tela (pedido do Luiz). */
interface Notice {
  id: number;
  kind: "info" | "tip" | "region" | "level";
  kicker?: string;
  text: string;
  sub?: string;
  leaving?: boolean;
}

interface Dialogue {
  title: string;
  pages: StoryPage[];
  choices?: { id: string; title: string; desc: string }[];
  onChoice?: (id: string) => void;
  onDone?: () => void;
}

const STAGE_LABEL: Record<SaveState["stage"], string> = {
  intro: "Capítulo 1 — início",
  "falar-marta": "Capítulo 1 — Vila em Ruínas",
  chave: "Capítulo 1 — Cemitério",
  floresta: "Capítulo 1 — Floresta Morta",
  portao: "Capítulo 1 — Portão da Catedral",
  chefao: "Capítulo 1 — Malachar",
  vitoria: "Capítulo 1 concluído",
};

export function App() {
  const queryClient = useQueryClient();
  const saveQuery = useQuery({ queryKey: ["save"], queryFn: () => api.getSave({}) });
  const [screen, setScreen] = useState<Screen>("menu");
  const [dialogue, setDialogue] = useState<Dialogue | null>(null);
  const [defeated, setDefeated] = useState(false);
  const [victory, setVictory] = useState(false);
  const [paused, setPaused] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showInventory, setShowInventory] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [mutedUi, setMutedUi] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [rendererUi, setRendererUi] = useState<"loading" | "ready" | "failed">("loading");
  const [loadingLabel, setLoadingLabel] = useState("Erguendo Valdris em 3D…");
  const [portraitDismissed, setPortraitDismissed] = useState(false);
  const [interact, setInteract] = useState<InteractTarget | null>(null);
  const [isPortrait, setIsPortrait] = useState(() => window.matchMedia("(orientation: portrait)").matches);

  const requestLandscape = useCallback(() => {
    // Só em aparelho de toque: no PC não toma a tela do jogador.
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const orientation = window.screen.orientation as ScreenOrientation & { lock?: (value: "landscape") => Promise<void> };
    const lock = () => {
      if (orientation.lock) void orientation.lock("landscape").catch(() => undefined);
    };
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().then(lock).catch(lock);
    } else {
      lock();
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(orientation: portrait)");
    const update = () => setIsPortrait(media.matches);
    update();
    media.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Enquanto o jogador está no menu, os modelos 3D vão para o cache do
  // navegador em segundo plano: entrar na partida fica bem mais rápido.
  useEffect(() => {
    if (screen !== "menu") return;
    const idle = window.requestIdleCallback?.(() => preloadModelFiles(), { timeout: 2500 });
    const timer = idle === undefined ? window.setTimeout(preloadModelFiles, 1200) : undefined;
    return () => {
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [screen]);

  const gameRef = useRef<Game | null>(null);
  const rendererRef = useRef<Renderer3D | null>(null);
  const rendererStateRef = useRef<"idle" | "loading" | "ready" | "failed">("idle");
  const rendererPausedRef = useRef(false);
  const rendererStartAtRef = useRef(0);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const overlayRef = useRef({ dialogue: false, defeated: false, victory: false, paused: false });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const joyRef = useRef<{ id: number; ox: number; oy: number; dx: number; dy: number } | null>(null);
  // Câmera orbital: ponteiros arrastando na tela (1 = gira, 2 = pinça/zoom).
  const orbitPointersRef = useRef(new Map<number, { x: number; y: number }>());
  const orbitPinchRef = useRef(0);
  // Joystick relativo à câmera orbital livre: cima é sempre para longe da
  // câmera na tela; girar o Kael não gira a vista nem inverte o movimento.
  const inputAnchorRef = useRef<InputAnchor | null>(null);
  const [camYawUi, setCamYawUi] = useState(-Math.PI / 2);
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number } | null>(null);
  const noticeTimerRef = useRef<number>(0);
  const noticeQueueRef = useRef<Notice[]>([]);
  const noticeActiveRef = useRef<Notice | null>(null);
  const noticeSeqRef = useRef(0);
  const lastTutorialRef = useRef<{ id: string; at: number } | null>(null);
  const persistTimerRef = useRef<number>(0);
  const pendingSaveRef = useRef<SaveState | null>(null);

  const saveMutation = useMutation({
    mutationFn: (state: SaveState) => api.saveProgress({ state }),
    onSuccess: (result) => {
      if (!result.ok) showToast("Não foi possível salvar o progresso.");
      queryClient.invalidateQueries({ queryKey: ["save"] });
    },
    onError: () => showToast("Falha ao salvar o progresso."),
  });
  const resetMutation = useMutation({
    mutationFn: () => api.resetSave({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["save"] }),
    onError: () => {},
  });
  overlayRef.current = {
    dialogue: !!dialogue,
    defeated,
    victory,
    paused,
  };
  const saveMutateRef = useRef(saveMutation.mutate);
  saveMutateRef.current = saveMutation.mutate;

  const persist = useCallback((state: SaveState) => {
    const snapshot = structuredClone(state);
    const activeGame = gameRef.current;
    // A posição em SaveState era atualizada apenas a cada 6 s. Sincronize no
    // momento de qualquer salvamento para não fazer o jogador voltar no mapa.
    if (activeGame && activeGame.save === state) {
      snapshot.x = Math.round(activeGame.px);
      snapshot.y = Math.round(activeGame.py);
      state.x = snapshot.x;
      state.y = snapshot.y;
    }
    pendingSaveRef.current = snapshot;
    window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        saveMutateRef.current(pending);
      }
    }, 350);
  }, []);

  const flushPersist = useCallback(() => {
    window.clearTimeout(persistTimerRef.current);
    const pending = pendingSaveRef.current;
    if (pending) {
      pendingSaveRef.current = null;
      saveMutateRef.current(pending);
    }
  }, []);

  // Fila lateral de avisos: 1 por vez, 3–4 s cada, fade na saída.
  // Toast, dica tutorial, região e nível passam todos por aqui — nunca
  // dois textos empilhados e nunca nada no centro tampando o Kael.
  const advanceNoticeRef = useRef<() => void>(() => undefined);
  const advanceNotice = useCallback(() => {
    const next = noticeQueueRef.current.shift();
    if (!next) {
      noticeActiveRef.current = null;
      setNotice(null);
      return;
    }
    noticeActiveRef.current = next;
    setNotice(next);
    const ms = next.kind === "tip" ? 3400
      : next.kind === "region" ? 3600
      : next.kind === "level" ? 3000
      : Math.min(4000, Math.max(3000, 2400 + next.text.length * 22));
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice((cur) => (cur && cur.id === next.id ? { ...cur, leaving: true } : cur));
      noticeTimerRef.current = window.setTimeout(() => {
        noticeActiveRef.current = null;
        advanceNoticeRef.current();
      }, 380);
    }, ms);
  }, []);
  advanceNoticeRef.current = advanceNotice;

  const enqueueNotice = useCallback((n: Omit<Notice, "id" | "leaving">) => {
    const key = `${n.kicker ?? ""}|${n.text}`;
    const dup = [noticeActiveRef.current, ...noticeQueueRef.current]
      .some((x) => x && `${x.kicker ?? ""}|${x.text}` === key);
    if (dup) return;
    noticeQueueRef.current.push({ ...n, id: ++noticeSeqRef.current });
    // Fila curta: no máximo 3 esperando; aviso velho não vale a espera.
    if (noticeQueueRef.current.length > 3) {
      noticeQueueRef.current.splice(0, noticeQueueRef.current.length - 3);
    }
    if (!noticeActiveRef.current) advanceNotice();
  }, [advanceNotice]);

  const showToast = useCallback((text: string) => {
    enqueueNotice({ kind: "info", text });
  }, [enqueueNotice]);

  const clearNotices = useCallback(() => {
    window.clearTimeout(noticeTimerRef.current);
    noticeQueueRef.current = [];
    noticeActiveRef.current = null;
    lastTutorialRef.current = null;
    setNotice(null);
  }, []);

  const handleEvent = useCallback(
    (e: GameEvent) => {
      const game = gameRef.current;
      switch (e.type) {
        case "sound":
          playSound(e.name);
          break;
        case "toast":
          showToast(e.text);
          break;
        case "region":
          enqueueNotice({ kind: "region", kicker: "REGIÃO", text: e.name, sub: REGION_HOOKS[e.name] || undefined });
          break;
        case "save":
          if (game) persist(game.save);
          break;
        case "levelup":
          enqueueNotice({ kind: "level", kicker: "NÍVEL", text: `Nível ${e.level}!`, sub: "Parte da vida recuperada" });
          break;
        case "death":
          window.setTimeout(() => setDefeated(true), 900);
          break;
        case "boss-intro":
          if (game) game.paused = true;
          setDialogue({
            title: "Malachar, o Arauto do Eclipse",
            pages: BOSS_INTRO_PAGES,
            onDone: () => {
              if (gameRef.current) gameRef.current.paused = false;
            },
          });
          break;
        case "boss-defeated":
          if (game) persist(game.save);
          window.setTimeout(() => {
            if (gameRef.current) gameRef.current.paused = true;
            setDialogue({
              title: "O Coração de Cinzas",
              pages: VICTORY_PAGES,
              onDone: () => setVictory(true),
            });
          }, 1800);
          break;
      }
    },
    [persist, showToast, enqueueNotice],
  );
  const handleEventRef = useRef(handleEvent);
  handleEventRef.current = handleEvent;

  const startGame = useCallback((save: SaveState) => {
    clearNotices();
    requestLandscape();
    const game = new Game(structuredClone(save), (e) => handleEventRef.current(e));
    gameRef.current = game;
    setDefeated(false);
    setVictory(false);
    setPaused(false);
    setDialogue(null);
    setSnap(game.snapshot());
    setScreen("game");
  }, [requestLandscape, clearNotices]);

  const beginIntro = useCallback(() => {
    const save = newSave();
    setScreen("story");
    setDialogue({
      title: "Capítulo 1 — O Eclipse",
      pages: INTRO_PAGES,
      choices: ALTAR_CHOICES.map((c) => ({ id: c.id, title: c.title, desc: c.desc })),
      onChoice: (id) => {
        save.choices.altar = id as "sangue" | "misericordia";
        if (id === "misericordia") save.potions += 1;
        save.stage = "falar-marta";
        persist(save);
        startGame(save);
        showToast("Zona segura. Siga a seta até Marta.");
      },
    });
  }, [persist, startGame, showToast]);

  const newGame = useCallback(() => {
    setConfirmNew(false);
    // Não permita que um autosave atrasado restaure o arquivo da campanha anterior.
    window.clearTimeout(persistTimerRef.current);
    pendingSaveRef.current = null;
    resetMutation.mutate();
    beginIntro();
  }, [beginIntro, resetMutation]);

  const continueGame = useCallback(() => {
    const save = saveQuery.data?.save;
    if (!save) return;
    if (save.stage === "intro") {
      beginIntro();
      return;
    }
    if (save.stage === "vitoria") {
      startGame(save);
      setVictory(true);
      if (gameRef.current) gameRef.current.paused = true;
      return;
    }
    startGame(save);
    showToast(`Objetivo: ${OBJECTIVES[save.stage].title}`);
  }, [saveQuery.data, beginIntro, startGame, showToast]);

  // Dica tutorial: entra na fila lateral uma única vez por dica e some
  // sozinha — antes ela ficava fixa no centro até a condição mudar.
  const tutorialSnap = snap?.tutorial ?? null;
  useEffect(() => {
    if (screen !== "game" || !tutorialSnap || dialogue || defeated || victory || showInventory || rendererUi === "loading") return;
    const now = Date.now();
    const last = lastTutorialRef.current;
    const repeatMs = tutorialSnap.id === "pocao" ? 15000 : 90000;
    if (last && last.id === tutorialSnap.id && now - last.at < repeatMs) return;
    lastTutorialRef.current = { id: tutorialSnap.id, at: now };
    enqueueNotice({ kind: "tip", kicker: tutorialSnap.action, text: tutorialSnap.text });
    // snap.hp nas deps: reavalia o lembrete de poção enquanto a vida cai.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, tutorialSnap?.id, tutorialSnap?.action, tutorialSnap?.text, snap?.hp, dialogue, defeated, victory, showInventory, rendererUi, enqueueNotice]);

  // ---- loop do jogo --------------------------------------------------------
  useEffect(() => {
    if (screen !== "game") return;
    let raf = 0;
    let cancelled = false;
    let initTimeout = 0;
    let contextLostHandler: EventListener | null = null;
    let last = performance.now();
    let accumulator = 0;
    const FIXED_STEP = 1 / 60;
    const MAX_STEPS = 5;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const frameDt = Math.min(0.1, (now - last) / 1000);
      last = now;
      accumulator = Math.min(accumulator + frameDt, FIXED_STEP * MAX_STEPS);
      const game = gameRef.current;
      const canvas = canvasRef.current;
      if (!game || !canvas) return;
      // movimento pelo teclado
      const keys = keysRef.current;
      let kx = 0;
      let ky = 0;
      if (keys.has("a") || keys.has("arrowleft")) kx -= 1;
      if (keys.has("d") || keys.has("arrowright")) kx += 1;
      if (keys.has("w") || keys.has("arrowup")) ky -= 1;
      if (keys.has("s") || keys.has("arrowdown")) ky += 1;
      const rawX = kx !== 0 || ky !== 0 ? kx : joyRef.current?.dx ?? 0;
      const rawY = kx !== 0 || ky !== 0 ? ky : joyRef.current?.dy ?? 0;
      const yaw = rendererStateRef.current === "ready" && rendererRef.current
        ? rendererRef.current.getCameraYaw()
        : -Math.PI / 2;
      const resolved = resolveAnchoredMove(inputAnchorRef.current, rawX, rawY, yaw);
      inputAnchorRef.current = resolved.anchor;
      game.setMove(resolved.moveX, resolved.moveY);
      // Renderizador 3D (Three.js + GLBs). Se o WebGL falhar, volta ao 2D.
      if (rendererStateRef.current === "idle") {
        rendererStateRef.current = "loading";
        rendererStartAtRef.current = performance.now();
        setLoadingLabel("Erguendo Valdris em 3D…");
        setRendererUi("loading");
        if (!game.paused) {
          game.paused = true;
          rendererPausedRef.current = true;
        }
      }
      // Deixe a tela de carregamento pintar antes de criar o contexto WebGL.
      // Sem esta pausa, tocar em Continuar podia congelar numa tela preta
      // enquanto o celular construía o mundo.
      if (rendererStateRef.current === "loading" && !rendererRef.current && performance.now() - rendererStartAtRef.current >= 90) {
        stopModelPreload();
        try {
          const renderer = new Renderer3D(canvas);
          rendererRef.current = renderer;
          window.__THREE_GAME_DIAGNOSTICS__ = {
            renderer: () => renderer.getDiagnostics(),
            state: () => gameRef.current?.snapshot() ?? null,
          };
          let settled = false;
          let rendererDisposed = false;
          const disposeRenderer = () => {
            if (rendererDisposed) return;
            rendererDisposed = true;
            renderer.dispose();
            if (rendererRef.current === renderer) {
              rendererRef.current = null;
              delete window.__THREE_GAME_DIAGNOSTICS__;
            }
          };
          const failTo2d = () => {
            if (settled) return;
            settled = true;
            disposeRenderer();
            if (cancelled) return;
            rendererStateRef.current = "failed";
            setRendererUi("failed");
            showToast("Modo gráfico leve ativado neste aparelho.");
            const g = gameRef.current;
            if (g && rendererPausedRef.current) g.paused = false;
            rendererPausedRef.current = false;
          };
          // Se o 3D demorar demais ou o contexto WebGL cair (memória do
          // celular), o jogo continua no modo leve 2D em vez de travar.
          initTimeout = window.setTimeout(failTo2d, 30000);
          contextLostHandler = (event) => {
            event.preventDefault();
            window.clearTimeout(initTimeout);
            initTimeout = 0;
            if (!settled) {
              failTo2d();
              return;
            }
            // Contexto caiu no meio da partida: segue no modo leve 2D.
            disposeRenderer();
            if (cancelled) return;
            rendererStateRef.current = "failed";
            setRendererUi("failed");
            showToast("Modo gráfico leve ativado neste aparelho.");
          };
          canvas.addEventListener("webglcontextlost", contextLostHandler, { once: true });
          renderer
            .init((label) => setLoadingLabel(label))
            .then(() => {
              window.clearTimeout(initTimeout);
              initTimeout = 0;
              if (settled) return;
              settled = true;
              if (cancelled) {
                disposeRenderer();
                return;
              }
              rendererStateRef.current = "ready";
              setRendererUi("ready");
              const g = gameRef.current;
              const ov = overlayRef.current;
              if (g && rendererPausedRef.current && !ov.dialogue && !ov.defeated && !ov.victory && !ov.paused) {
                g.paused = false;
              }
              rendererPausedRef.current = false;
            })
            .catch(() => {
              window.clearTimeout(initTimeout);
              initTimeout = 0;
              failTo2d();
            });
        } catch {
          rendererStateRef.current = "failed";
          setRendererUi("failed");
          if (rendererPausedRef.current) game.paused = false;
          rendererPausedRef.current = false;
        }
      }
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < MAX_STEPS) {
        game.update(FIXED_STEP);
        accumulator -= FIXED_STEP;
        steps++;
      }
      // Se a aba ficou suspensa, descarta o excedente em vez de gerar uma espiral de atraso.
      if (steps === MAX_STEPS && accumulator >= FIXED_STEP) accumulator = 0;
      const parent = canvas.parentElement;
      if (parent) {
        const w = parent.clientWidth;
        const h = parent.clientHeight;
        if (rendererStateRef.current === "ready" && rendererRef.current) {
          if (lastSizeRef.current.w !== w || lastSizeRef.current.h !== h) {
            lastSizeRef.current = { w, h };
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
            rendererRef.current.resize(w, h);
          }
          try {
            rendererRef.current.render(game, frameDt);
          } catch {
            // Nunca deixe o jogador numa tela preta: se um quadro 3D falhar,
            // o mesmo mundo continua imediatamente no modo leve 2D.
            rendererRef.current.dispose();
            rendererRef.current = null;
            delete window.__THREE_GAME_DIAGNOSTICS__;
            rendererStateRef.current = "failed";
            setRendererUi("failed");
            showToast("Modo gráfico leve ativado neste aparelho.");
          }
        } else if (rendererStateRef.current === "failed") {
          const fallbackCanvas = fallbackCanvasRef.current;
          if (fallbackCanvas) {
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            if (fallbackCanvas.width !== Math.round(w * dpr) || fallbackCanvas.height !== Math.round(h * dpr)) {
              fallbackCanvas.width = Math.round(w * dpr);
              fallbackCanvas.height = Math.round(h * dpr);
              fallbackCanvas.style.width = `${w}px`;
              fallbackCanvas.style.height = `${h}px`;
            }
            const ctx = fallbackCanvas.getContext("2d");
            if (ctx) {
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              game.draw(ctx, w, h);
            }
          }
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      // Se os GLBs ainda estão carregando, o próprio then/catch descarta o
      // renderer ao terminar. Descartar no meio do init deixa recursos órfãos.
      // Remova o listener sempre. Durante o init, mantenha o watchdog de 30 s:
      // se a promessa de init nunca resolver, ele descarta o renderer cancelado.
      const activeCanvas = canvasRef.current;
      if (contextLostHandler && activeCanvas) {
        activeCanvas.removeEventListener("webglcontextlost", contextLostHandler);
      }
      if (rendererStateRef.current !== "loading") {
        if (initTimeout) window.clearTimeout(initTimeout);
        rendererRef.current?.dispose();
        rendererRef.current = null;
      }
      delete window.__THREE_GAME_DIAGNOSTICS__;
      rendererStateRef.current = "idle";
      lastSizeRef.current = { w: 0, h: 0 };
    };
  }, [screen]);

  // HUD + minimapa (atualização periódica, sem travar o jogo)
  useEffect(() => {
    if (screen !== "game") return;
    const id = window.setInterval(() => {
      const game = gameRef.current;
      if (!game) return;
      const s = game.snapshot();
      setSnap(s);
      if (rendererRef.current) setCamYawUi(rendererRef.current.getCameraYaw());
      setInteract(game.interactTarget());
      drawMinimap(minimapRef.current, s);
    }, 200);
    return () => window.clearInterval(id);
  }, [screen]);

  // Evita movimento preso e pausa a simulação quando o jogador troca de app/aba.
  useEffect(() => {
    const stopInput = () => {
      keysRef.current.clear();
      joyRef.current = null;
      setJoyKnob(null);
      gameRef.current?.setMove(0, 0);
    };
    const pauseAndSave = () => {
      stopInput();
      const game = gameRef.current;
      if (game && !game.paused) {
        game.paused = true;
        setPaused(true);
        persist(game.save);
      }
      // Flush também quando a partida já estava pausada ou no menu.
      window.clearTimeout(persistTimerRef.current);
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        saveMutateRef.current(pending);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pauseAndSave();
    };
    window.addEventListener("blur", stopInput);
    window.addEventListener("pagehide", pauseAndSave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", stopInput);
      window.removeEventListener("pagehide", pauseAndSave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persist]);

  // teclado
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      const key = ev.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) ev.preventDefault();
      if (ev.repeat) return;
      keysRef.current.add(key === " " ? "space" : key);
      const game = gameRef.current;
      if (screen !== "game" || !game) return;
      if (key === "j" || key === "z") game.queueAttack();
      if (key === " " || key === "shift") game.queueDash();
      if (key === "k" || key === "x") game.queueSpecial();
      if (key === "q" || key === "h") game.queuePotion();
      if (key === "e" || key === "f") doInteractRef.current();
      if (key === "i" || key === "tab") { ev.preventDefault(); setShowInventory((open) => !open); game.paused = !showInventory; }
      if (key === "escape" || key === "p") { if (showInventory) { setShowInventory(false); game.paused = false; } else togglePauseRef.current(); }
    };
    const up = (ev: KeyboardEvent) => {
      const key = ev.key.toLowerCase();
      keysRef.current.delete(key === " " ? "space" : key);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [screen, showInventory]);;

  const togglePause = useCallback(() => {
    const game = gameRef.current;
    if (!game || dialogue || defeated || victory) return;
    setPaused((p) => {
      game.paused = !p;
      if (!p) persist(game.save);
      return !p;
    });
  }, [dialogue, defeated, victory, persist]);
  const togglePauseRef = useRef(togglePause);
  togglePauseRef.current = togglePause;

  const doInteract = useCallback(() => {
    const game = gameRef.current;
    if (!game || game.paused) return;
    const target = game.interactTarget();
    if (!target) return;
    if (target.kind === "mercador") {
      game.paused = true;
      setDialogue({
        title: "Ivar, o andarilho",
        pages: [{ speaker: "Ivar", text: `Acampei aqui na praça porque é onde os vivos ainda passam. Poção por 35 de ouro — ou traga materiais dos mobs e baús: você tem ${game.save.materials.madeira} madeiras, ${game.save.materials.pedra} pedras e ${game.save.materials.essencia} essências.` }],
        choices: [
          { id: "comprar-pocao", title: "Comprar poção · 35 de ouro", desc: "Cura na hora do aperto. Mochila até 20." },
          { id: "pocao", title: "Preparar poção · 2 madeiras + 1 essência", desc: "Crafting simples, sem gastar ouro." },
          { id: "arma", title: "Forjar arma equipada · 5 pedras + 2 essências", desc: "Dano da arma equipada +2, para sempre." },
          { id: "armadura", title: "Reforçar armadura · 4 madeiras + 3 pedras", desc: "Defesa +1% e vida +6 na armadura equipada." },
          { id: "sair", title: "Deixar para depois", desc: "Guardar ouro e materiais." },
        ],
        onChoice: (id) => {
          if (id !== "sair") {
            const result = game.craft(id as "arma" | "armadura" | "pocao" | "comprar-pocao");
            if (result.ok) persist(game.save);
            showToast(result.message);
          }
          game.paused = false;
        },
      });
      return;
    }
    if (target.kind === "marta") {
      game.paused = true;
      if (!game.save.choices.marta) {
        setDialogue({
          title: "Marta, a ferreira",
          pages: MARTA_PAGES,
          choices: MARTA_CHOICES.map((c) => ({ id: c.id, title: c.title, desc: c.desc })),
          onChoice: (id) => {
            game.save.choices.marta = id as "lamina" | "armadura";
            game.refreshStats(0);
            game.afterMarta();
            game.paused = false;
            persist(game.save);
            showToast(
              game.save.hasKey
                ? "Objetivo: atravesse a floresta morta, ao norte."
                : "Objetivo: pegue a Chave de Osso no cemitério, a leste.",
            );
          },
        });
      } else {
        setDialogue({
          title: "Marta, a ferreira",
          pages: [
            {
              speaker: "Marta",
              text: "Senta, come alguma coisa e deixa eu olhar essa lâmina. Pronto — vida restaurada. E Kael… volta inteiro, ouviu?",
            },
          ],
          onDone: () => {
            game.hp = game.stats.maxHp;
            game.paused = false;
            playSound("potion");
            showToast("Vida restaurada na forja da Marta.");
          },
        });
      }
      return;
    }
    if (target.kind === "prisioneiro") {
      game.paused = true;
      setDialogue({
        title: "O prisioneiro da floresta",
        pages: PRISIONEIRO_PAGES,
        choices: PRISIONEIRO_CHOICES.map((c) => ({ id: c.id, title: c.title, desc: c.desc })),
        onChoice: (id) => {
          const libertou = id === "libertar";
          game.save.choices.prisioneiro = libertou ? "libertar" : "deixar";
          if (libertou) {
            game.save.potions = Math.min(20, game.save.potions + 2);
            game.save.gold += 60;
          } else {
            game.save.gold += 120;
          }
          game.refreshStats(0);
          game.afterPrisioneiro(libertou);
          game.paused = false;
          persist(game.save);
          if (!libertou) showToast("+120 de ouro. Os gritos ficam para trás…");
        },
      });
      return;
    }
    game.doInteract(target);
    setInteract(game.interactTarget());
  }, [persist, showToast]);
  const doInteractRef = useRef(doInteract);
  doInteractRef.current = doInteract;

  const retry = () => {
    const game = gameRef.current;
    if (!game) return;
    setDefeated(false);
    const spot = game.save.gateOpen ? RESPAWN_PORTAO : RESPAWN_VILA;
    game.respawn(spot.x, spot.y);
    game.paused = false;
    showToast(game.save.gateOpen ? "Você desperta diante do portão da catedral." : "Você desperta na praça da vila.");
  };

  const backToMenu = () => {
    const game = gameRef.current;
    if (game) persist(game.save);
    flushPersist();
    setPaused(false);
    setDefeated(false);
    setVictory(false);
    setDialogue(null);
    setScreen("menu");
    queryClient.invalidateQueries({ queryKey: ["save"] });
  };

  const toggleMute = () => {
    setMutedUi((m) => {
      setMuted(!m);
      return !m;
    });
  };

  // joystick virtual
  const joyStart = (ev: React.PointerEvent<HTMLDivElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    joyRef.current = { id: ev.pointerId, ox: ev.clientX, oy: ev.clientY, dx: 0, dy: 0 };
    setJoyKnob({ x: ev.clientX - rect.left, y: ev.clientY - rect.top });
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const joyMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const joy = joyRef.current;
    if (!joy || joy.id !== ev.pointerId) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    let dx = (ev.clientX - joy.ox) / 46;
    let dy = (ev.clientY - joy.oy) / 46;
    const m = Math.hypot(dx, dy);
    if (m > 1) {
      dx /= m;
      dy /= m;
    }
    joy.dx = dx;
    joy.dy = dy;
    setJoyKnob({ x: joy.ox - rect.left + dx * 42, y: joy.oy - rect.top + dy * 42 });
  };
  const joyEnd = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (joyRef.current?.id !== ev.pointerId) return;
    joyRef.current = null;
    setJoyKnob(null);
    gameRef.current?.setMove(0, 0);
  };

  // Câmera orbital livre: arrastar na tela gira ao redor do Kael, pinça
  // (ou roda do mouse) aproxima/afasta, toque duplo recentraliza atrás dele.
  const orbitStart = (ev: React.PointerEvent<HTMLDivElement>) => {
    orbitPointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (orbitPointersRef.current.size === 2) {
      const [a, b] = [...orbitPointersRef.current.values()];
      if (a && b) orbitPinchRef.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const orbitMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const pointers = orbitPointersRef.current;
    const prev = pointers.get(ev.pointerId);
    if (!prev) return;
    const dx = ev.clientX - prev.x;
    const dy = ev.clientY - prev.y;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (orbitPinchRef.current > 0 && dist > 0) renderer.zoomBy(dist / orbitPinchRef.current);
        orbitPinchRef.current = dist;
      }
      return;
    }
    renderer.orbitBy(dx, dy);
  };
  const orbitEnd = (ev: React.PointerEvent<HTMLDivElement>) => {
    orbitPointersRef.current.delete(ev.pointerId);
    if (orbitPointersRef.current.size < 2) orbitPinchRef.current = 0;
  };

  const saved = saveQuery.data?.save ?? null;
  const objective = snap ? OBJECTIVES[snap.stage] : null;

  return (
    <div className="font-body fixed inset-0 overflow-hidden bg-[var(--bg)] text-[var(--text)] select-none">
      

      {screen === "menu" && (
        <div className="valdris-menu absolute inset-0 overflow-hidden">
          <img src={keyart} alt="Kael diante da Catedral do Eclipse" className="menu-art absolute inset-0 h-full w-full object-cover object-[58%_42%]" />
          <div className="menu-vignette absolute inset-0" />
          <div className="relative z-10 grid h-full grid-cols-1 items-center gap-5 px-5 py-5 sm:px-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,440px)] lg:gap-12 lg:px-[8vw]">
            <section className="menu-brand fade-up flex min-h-0 flex-col justify-center">
              <div className="mb-4 flex items-center gap-3 text-[#d6b75c]">
                <span className="menu-sigil" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M32 4 43 23 32 60 21 23 32 4Z"/><path d="M10 28 32 16 54 28M14 43 32 34 50 43M32 4v56"/></svg></span>
                <span className="font-title text-[10px] tracking-[.42em] sm:text-xs">CRÔNICAS DO ECLIPSE</span>
              </div>
              <p className="font-title text-[10px] tracking-[.38em] text-[#d2b35b] sm:text-xs">FANTASIA SOMBRIA · RPG DE AÇÃO</p>
              <h1 className="font-display menu-title mt-3 text-4xl leading-[1.08] text-[#f1e7d2] sm:text-6xl xl:text-7xl">Cinzas de<br/>Valdris</h1>
              <div className="menu-rule mt-5"/>
              <p className="mt-4 max-w-xl font-body text-sm leading-relaxed text-[#e1d9ca] sm:text-lg">
                O sol morreu há sete anos. Atravesse reinos esquecidos, enfrente os guardiões do eclipse e encontre o caminho até o Coração de Cinzas.
              </p>
              <div className="mt-6 hidden flex-wrap gap-2 sm:flex">
                <span className="menu-chip">MUNDO ABERTO</span><span className="menu-chip">COMBATE EM TEMPO REAL</span><span className="menu-chip">FANTASIA SOMBRIA</span>
              </div>
            </section>
            <section className="menu-panel fade-up flex flex-col gap-3 p-4 sm:p-6">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-title text-xs tracking-[.25em] text-[#d6b75c]">JORNADA</span>
                <span className="menu-status"><i/> CAPÍTULO I</span>
              </div>
              {saved && saved.stage !== "intro" ? (
                <button type="button" onClick={continueGame} className="menu-action menu-action-primary text-left">
                  <span className="menu-action-kicker">RETOMAR A CAMPANHA</span>
                  <span className="menu-action-title">Continuar</span>
                  <span className="menu-action-detail">{STAGE_LABEL[saved.stage]} · Nível {saved.level} · {saved.gold} de ouro</span>
                  <span className="menu-action-arrow" aria-hidden="true">↗</span>
                </button>
              ) : null}
              <button type="button" onClick={() => (saved && saved.stage !== "intro" ? setConfirmNew(true) : newGame())} className="menu-action menu-action-primary text-left">
                <span className="menu-action-kicker">COMECE SUA LENDA</span>
                <span className="menu-action-title">Novo jogo</span>
                <span className="menu-action-detail">Explore Valdris e descubra o que resta do mundo.</span>
                <span className="menu-action-arrow" aria-hidden="true">↗</span>
              </button>
              <button type="button" onClick={() => setShowHelp(true)} className="menu-action menu-action-quiet text-left">
                <span className="menu-action-kicker">GUIA DO VIAJANTE</span>
                <span className="menu-action-title text-lg">Como jogar</span>
                <span className="menu-action-detail">Controles, combate e habilidades.</span>
              </button>
              <div className="mt-1 flex items-center justify-between border-t border-[#c7a957]/20 pt-3 text-[10px] tracking-wider text-[#9da2ae]">
                <span>{BUILD_TAG}</span><span>TOQUE · JOYSTICK + ARRASTAR A TELA</span>
              </div>
            </section>
          </div>
        </div>
      )}

      {screen === "story" && (
        <div className="absolute inset-0">
          <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_30%] opacity-60" />
          <div className="absolute inset-0 bg-black/55" />
        </div>
      )}

      {screen === "game" && (
        <div className="game-root absolute inset-0" onContextMenu={(e) => e.preventDefault()}>
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Mundo do jogo Cinzas de Valdris" />
          {rendererUi === "failed" && (
            <canvas ref={fallbackCanvasRef} className="absolute inset-0 h-full w-full" aria-label="Modo gráfico alternativo 2D" />
          )}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(ellipse at 50% 42%, transparent 62%, rgba(4,6,13,0.28) 100%)" }}
          />
          {/* camada da câmera orbital: fica sob HUD/controles, então o
              joystick e os botões continuam recebendo o toque primeiro */}
          {rendererUi === "ready" && (
            <div
              role="application"
              aria-label="Câmera orbital: arraste para girar ao redor do Kael, pinça para aproximar, toque duplo para voltar atrás dele"
              className="absolute inset-0 z-[6] touch-none"
              onPointerDown={orbitStart}
              onPointerMove={orbitMove}
              onPointerUp={orbitEnd}
              onPointerCancel={orbitEnd}
              onWheel={(ev) => rendererRef.current?.zoomBy(ev.deltaY < 0 ? 1.09 : 0.92)}
              onDoubleClick={() => rendererRef.current?.recenterCamera()}
            />
          )}
          {rendererUi === "loading" && (
            <div className="absolute inset-0 z-40 overflow-hidden px-6 text-center">
              <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover object-[58%_42%] opacity-70" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/25" />
              <div className="relative z-10 flex h-full flex-col items-center justify-end gap-3 pb-16">
                <p className="font-display text-2xl text-[#f3d97b] drop-shadow-[0_3px_14px_rgba(0,0,0,0.95)]">Cinzas de Valdris</p>
                <div className="h-1 w-56 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-[#d6b75c]" />
                </div>
                <p className="font-body text-sm text-[#e8e0cc] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]" role="status">{loadingLabel}</p>
              </div>
            </div>
          )}

          {isPortrait && !portraitDismissed && (
            <div className="orientation-gate absolute inset-0 z-[60] flex flex-col items-center justify-center gap-4 overflow-hidden px-8 text-center">
              <img src={keyart} alt="" className="absolute inset-0 h-full w-full object-cover object-[58%_42%] opacity-55" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/62 to-black/35" />
              <Glyph name="rotate" className="rotate-glyph relative z-10" />
              <p className="font-display relative z-10 text-2xl text-[#f3d97b]">Gire o dispositivo</p>
              <p className="relative z-10 max-w-sm text-sm text-[#e8e0cc]">Cinzas de Valdris foi projetado para jogar na horizontal. Vire o celular para continuar.</p>
              {rendererUi === "loading" && <p className="relative z-10 text-xs tracking-wide text-[#d6b75c]" role="status">{loadingLabel}</p>}
              <button type="button" className="btn-gothic btn-gothic-primary relative z-10 rounded-md px-5 py-3" onClick={requestLandscape}>Ativar tela cheia e horizontal</button>
              <button type="button" className="btn-gothic relative z-10 rounded-md px-5 py-3" onClick={() => setPortraitDismissed(true)}>Jogar na vertical mesmo assim</button>
            </div>
          )}

          {/* Sem HUD de cima: vida/energia vivem só nos orbes. No topo
              ficam só minimapa e missão, mínimos e discretos. */}
          {rendererUi !== "loading" && (
          <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
            <div className="hud-layout flex items-start justify-end gap-3 px-3 pt-3 sm:px-5">
              <section className="hud-side pointer-events-auto flex shrink-0 flex-col items-end gap-2">
                <button type="button" aria-label="Abrir inventário" className="inventory-trigger"
                  onClick={() => { setShowInventory(true); if (gameRef.current) gameRef.current.paused = true; }}>
                  <Glyph name="bag" /> <span>INVENTÁRIO</span> <span className="inventory-gold"><Glyph name="coin" /> {snap?.gold ?? 0}</span> <kbd>I</kbd>
                </button>
                <div className="flex items-start gap-2">
                  {/* Cartão resumido ao lado do minimapa: mob alvo e loot
                      próximo. Nada de info de mob/item no centro da tela;
                      some sozinho quando não há alvo nem loot perto. */}
                  {(snap?.target || snap?.nearLoot) && (
                    <div className="hud-target-card" role="status" aria-label="Alvo e loot próximo">
                      {snap?.target && (
                        <div className={snap.target.boss ? "hud-target-boss" : snap.target.elite ? "hud-target-elite" : ""}>
                          <p className="hud-target-name">
                            {snap.target.elite || snap.target.boss ? "◆ " : ""}{snap.target.name}
                            <span> Nv. {snap.target.level}{snap.target.phase ? ` · F${snap.target.phase}` : ""}</span>
                          </p>
                          {snap.target.affixes.length > 0 && (
                            <p className="hud-target-affix">{snap.target.affixes.join(" · ")}</p>
                          )}
                          <div className="hud-target-meter" aria-hidden="true">
                            <span style={{ width: `${Math.max(0, Math.min(100, snap.target.hpFrac * 100))}%` }} />
                          </div>
                          <p className="hud-target-hp">{snap.target.hp}/{snap.target.maxHp}</p>
                        </div>
                      )}
                      {snap?.nearLoot && (
                        <p className="hud-loot-line" style={{ color: RARITY_COLOR[snap.nearLoot.rarity] }}>
                          <span aria-hidden="true">{snap.nearLoot.delta > 0 ? "▲" : snap.nearLoot.delta < 0 ? "▼" : "="}</span>{" "}
                          {snap.nearLoot.name}
                          <span className="hud-loot-meta"> {RARITY_LABEL[snap.nearLoot.rarity]} · {SLOT_LABEL[snap.nearLoot.slot]} Nv. {snap.nearLoot.level}{snap.nearLoot.delta !== 0 ? ` (${snap.nearLoot.delta > 0 ? "+" : ""}${snap.nearLoot.delta})` : ""}</span>
                        </p>
                      )}
                    </div>
                  )}
                  <div className="hud-map-panel">
                    <canvas ref={minimapRef} width={220} height={160} className="minimap" aria-label="Minimapa completo de Valdris" />
                    <p className="hud-region">{snap?.region ?? "Valdris"}{snap?.regionLevel ? ` · ${snap.regionLevel}` : ""}{snap?.safeZone ? " · zona segura" : ""}</p>
                  </div>
                </div>
                {/* missão resumida, logo abaixo do minimapa */}
                {objective && objective.stage !== "vitoria" && (
                  <div className="hud-objective hud-objective-compact">
                    <span className="hud-objective-kicker">MISSÃO</span>
                    <p className="hud-objective-title">{objective.title}{snap?.hasKey ? " · Chave de Osso" : ""}</p>
                    {objective.marker && snap && Math.hypot(objective.marker.x - snap.x, objective.marker.y - snap.y) > 160 && (
                      <p className="hud-objective-nav">
                        <span aria-hidden="true" style={{ display: "inline-block", transform: `rotate(${Math.atan2(objective.marker.y - snap.y, objective.marker.x - snap.x) - camYawUi - Math.PI / 2}rad)` }}>➤</span>
                        {" "}{Math.round(Math.hypot(objective.marker.x - snap.x, objective.marker.y - snap.y) / 40)} m
                      </p>
                    )}
                    {objective.hint && <p className="hud-objective-hint">{objective.hint}</p>}
                    {snap?.secret && (
                      <p className="hud-secret">
                        <span aria-hidden="true" style={{ display: "inline-block", transform: `rotate(${Math.atan2(snap.secret.y - snap.y, snap.secret.x - snap.x) - camYawUi - Math.PI / 2}rad)` }}>➤</span>
                        {" "}Segredo próximo · {Math.max(1, Math.round(snap.secret.distance / 40))} m
                      </p>
                    )}
                  </div>
                )}
              </section>
            </div>

          </div>
          )}

          {snap && snap.combo >= 5 && rendererUi !== "loading" && (
            <div className="pointer-events-none absolute right-3 top-[34%] text-right" aria-hidden="true">
              <p className="font-display text-2xl text-[#f3d97b] drop-shadow-[0_3px_12px_rgba(0,0,0,0.95)]">{snap.combo}×</p>
              <p className="font-title text-[10px] tracking-[.3em] text-[#e8dcc0] drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">COMBO</p>
            </div>
          )}

          {snap?.lowHp && rendererUi !== "loading" && <div className="low-hp-vignette" aria-hidden="true" />}
          {/* Aviso lateral único: toast/dica/região/nível em fila, 1 por
              vez, encostado na esquerda e com tempo limitado (3–4 s).
              O centro da tela fica livre para o Kael e o combate. */}
          {notice && rendererUi !== "loading" && (
            <div className="hud-notice-wrap pointer-events-none absolute left-2 top-2 z-20 sm:left-3 sm:top-3">
              <p
                key={notice.id}
                role="status"
                aria-live="polite"
                className={`hud-notice hud-notice-${notice.kind}${notice.leaving ? " hud-notice-leaving" : ""}`}
              >
                {notice.kicker && <b>{notice.kicker}</b>}
                <span>{notice.text}</span>
                {notice.sub && <small>{notice.sub}</small>}
              </p>
            </div>
          )}

          {/* botão de interação */}
          {interact && rendererUi !== "loading" && !dialogue && !defeated && !victory && !showInventory && (
            <div className="pointer-events-none absolute left-3 top-[44%] z-30 sm:left-5">
              <button
                type="button"
                aria-label={interact.label}
                onClick={doInteract}
                className="btn-gothic btn-gothic-primary fade-up pointer-events-auto flex min-h-12 max-w-[46vw] touch-manipulation items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold"
              >
                <Glyph name="talk" /> <span>{interact.label}</span>
              </button>
            </div>
          )}

          {/* controles */}
          {rendererUi !== "loading" && snap && (
            <>
              <div className="orb orb-hp" aria-hidden="true"><span style={{ height: `${Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100))}%` }} /><b>{snap.hp}</b><i className="orb-level">Nv. {snap.level}</i></div>
              <div className="orb orb-energy" aria-hidden="true"><span style={{ height: `${Math.max(0, Math.min(100, snap.energy))}%` }} /><b>{snap.energy}</b></div>
              <div className="xp-edge" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, (snap.xp / Math.max(1, snap.xpNext)) * 100))}%` }} /></div>
            </>
          )}
          {rendererUi !== "loading" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 pb-safe">
            <div className="game-controls pointer-events-none flex items-end justify-between px-3 pb-3 sm:px-5 sm:pb-5">
              {/* joystick */}
              <div
                role="application"
                aria-label="Joystick de movimento"
                className="pointer-events-auto relative h-28 w-28 shrink-0 touch-none sm:h-32 sm:w-32"
                onPointerDown={joyStart}
                onPointerMove={joyMove}
                onPointerUp={joyEnd}
                onPointerCancel={joyEnd}
              >
                <div className="joystick-base absolute inset-3 rounded-full" />
                <div className="joystick-ring absolute inset-0 rounded-full" aria-hidden="true" />
                <div
                  className="joystick-knob absolute flex h-13 w-13 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xl"
                  style={
                    joyKnob
                      ? { left: joyKnob.x, top: joyKnob.y }
                      : { left: "50%", top: "50%" }
                  }
                >
                  <Glyph name="move" />
                </div>
              </div>

              <div className="pointer-events-auto flex shrink-0 items-end gap-2.5 sm:gap-3">
                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    aria-label="Usar poção de cura"
                    className={`btn-combat btn-potion h-14 w-14 text-base ${snap?.lowHp && (snap?.potions ?? 0) > 0 ? "potion-alert" : ""}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      gameRef.current?.queuePotion();
                    }}
                  >
                    <Glyph name="potion" />
                    <span className="combat-label">POÇÃO</span><span className="combat-badge" aria-hidden="true">{snap?.potions ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Pausar o jogo"
                    className="btn-combat btn-pause h-12 w-12 text-base"
                    onClick={togglePause}
                  >
                    <Glyph name="pause" />
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Dash (esquiva rápida)"
                  className={`btn-combat btn-dash h-16 w-16 text-xl ${snap && !snap.dashReady ? "is-cooling" : ""}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    gameRef.current?.queueDash();
                  }}
                >
                  <Glyph name="dash" />
                  <span className="combat-label">ESQUIVA</span>{snap && snap.dashCdSec > 0.05 && <span className="cd-num" aria-hidden="true">{snap.dashCdSec.toFixed(1)}</span>}{snap && snap.dashCdFrac > 0.02 && <span className="cd-sweep" style={{ background: `conic-gradient(rgba(0,0,0,.72) ${snap.dashCdFrac * 360}deg, transparent 0deg)` }} aria-hidden="true" />}
                </button>
                <div className="flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    aria-label={`Ataque especial ${snap?.specialName ?? "Giro do Eclipse"}`}
                    className={`btn-combat btn-special h-16 w-16 text-xl ${snap?.specialReady ? "special-ready" : "is-cooling"}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      gameRef.current?.queueSpecial();
                    }}
                  >
                    <Glyph name="eclipse" className="special-glyph" />
                    <span className="combat-label">ESPECIAL</span><span className="combat-badge combat-badge-energy" aria-hidden="true">{snap ? Math.min(40, snap.energy) : 0}</span>{snap && snap.specialFrac < 1 && <span className="cd-sweep" style={{ background: `conic-gradient(rgba(0,0,0,.72) ${(1 - snap.specialFrac) * 360}deg, transparent 0deg)` }} aria-hidden="true" />}
                    <span className="combat-sub">{snap?.specialName ?? "Giro do Eclipse"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Atacar — ${snap?.attackName ?? "Cortes do Exílio"}`}
                    className="btn-combat btn-attack h-[88px] w-[88px] text-3xl"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      gameRef.current?.queueAttack();
                    }}
                  >
                    <Glyph name={snap?.weaponKind ?? "espada"} />
                    <span className="combat-label combat-label-main">ATACAR</span>
                    <span className="combat-sub">{snap?.attackName ?? "Cortes do Exílio"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* diálogo / história */}
      {dialogue && (
        <DialogueOverlay
          dialogue={dialogue}
          onClose={() => {
            const d = dialogue;
            setDialogue(null);
            d.onDone?.();
          }}
          onChoice={(id) => {
            const d = dialogue;
            setDialogue(null);
            d.onChoice?.(id);
          }}
        />
      )}

      {/* derrota */}
      {defeated && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#1a0505]/85 px-4">
          <div className="fade-up w-full max-w-md text-center">
            <p className="font-display text-5xl text-[#dc2626] drop-shadow-[0_4px_20px_rgba(0,0,0,0.95)]">Você caiu</p>
            <p className="mt-3 text-[#e8e0cc] italic">
              {DEFEAT_LINES[(snap?.kills ?? 0) % DEFEAT_LINES.length]}
            </p>
            <p className="mt-2 text-sm text-[#9aa3b8]">
              Nível {snap?.level} · {snap?.kills} inimigos derrotados · {snap?.gold} de ouro (você mantém tudo)
            </p>
            <p className="mx-auto mt-3 max-w-sm rounded-md border border-[#c9a227]/40 bg-black/45 px-4 py-3 text-sm text-[#f5f0e1]">
              {snap?.defeatTip}
            </p>
            <p className="mt-2 text-xs tracking-wide text-[#9aa3b8]">
              Você desperta {snap && gameRef.current?.save.gateOpen ? "diante do portão da catedral" : "na praça da vila, em zona segura"}.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button type="button" onClick={retry} className="btn-gothic btn-gothic-primary rounded-md px-5 py-4 text-lg font-bold">
                Levantar e tentar de novo
              </button>
              <button type="button" onClick={backToMenu} className="btn-gothic rounded-md px-5 py-3.5 font-bold">
                Voltar ao menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* vitória do capítulo */}
      {victory && !dialogue && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 px-4">
          <div className="fade-up w-full max-w-md text-center">
            <p className="text-5xl" aria-hidden>
              <Glyph name="sunrise" className="mx-auto" />
            </p>
            <p className="font-display mt-2 text-4xl text-[#f3d97b]">Capítulo 1 concluído</p>
            <p className="mt-3 text-[#e8e0cc] italic">
              Malachar caiu e o Coração de Cinzas pulsa na mão de Kael. A estrada de volta para Liora é o Capítulo 2 —
              em breve.
            </p>
            <div className="mx-auto mt-5 grid max-w-xs grid-cols-3 gap-2 text-center">
              <div className="rounded-md border border-[#c9a227]/40 bg-black/60 px-2 py-3">
                <p className="font-title text-xl font-bold text-[#f3d97b]">{snap?.level ?? 1}</p>
                <p className="text-xs text-[#9aa3b8]">Nível</p>
              </div>
              <div className="rounded-md border border-[#c9a227]/40 bg-black/60 px-2 py-3">
                <p className="font-title text-xl font-bold text-[#f3d97b]">{snap?.kills ?? 0}</p>
                <p className="text-xs text-[#9aa3b8]">Inimigos</p>
              </div>
              <div className="rounded-md border border-[#c9a227]/40 bg-black/60 px-2 py-3">
                <p className="font-title text-xl font-bold text-[#f3d97b]">{snap?.gold ?? 0}</p>
                <p className="text-xs text-[#9aa3b8]">Ouro</p>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  setVictory(false);
                  if (gameRef.current) gameRef.current.paused = false;
                  showToast("Mundo livre: explore e fique mais forte.");
                }}
                className="btn-gothic btn-gothic-primary rounded-md px-5 py-4 text-lg font-bold"
              >
                Continuar explorando o mundo
              </button>
              <button type="button" onClick={backToMenu} className="btn-gothic rounded-md px-5 py-3.5 font-bold">
                Voltar ao menu
              </button>
            </div>
          </div>
        </div>
      )}

      {showInventory && screen === "game" && snap && gameRef.current && (
        <InventoryPanel
          game={gameRef.current}
          snap={snap}
          onClose={() => { setShowInventory(false); if (gameRef.current) gameRef.current.paused = false; }}
          onChanged={() => {
            const game = gameRef.current;
            if (game) { setSnap(game.snapshot()); persist(game.save); }
          }}
        />
      )}

      {/* pausa */}
      {paused && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 px-4">
          <div className="fade-up w-full max-w-sm">
            <p className="font-display text-center text-3xl text-[#e8e0cc]">Pausado</p>
            <p className="mt-1 text-center text-sm text-[#9aa3b8]">
              {snap?.region} · Nível {snap?.level} · Progresso salvo automaticamente
            </p>
            <p className="mt-1 text-center text-[11px] tracking-wide text-[#8a7a4a]">{BUILD_TAG}</p>
            <div className="mt-5 flex flex-col gap-3">
              <button type="button" onClick={togglePause} className="btn-gothic btn-gothic-primary rounded-md px-5 py-3.5 font-bold">
                Continuar jogando
              </button>
              <button type="button" onClick={() => setShowHelp(true)} className="btn-gothic rounded-md px-5 py-3.5 font-bold">
                Como jogar
              </button>
              <button type="button" onClick={toggleMute} className="btn-gothic rounded-md px-5 py-3.5 font-bold">
                Som: {mutedUi ? "desligado" : "ligado"}
              </button>
              <button type="button" onClick={backToMenu} className="btn-gothic rounded-md px-5 py-3.5 font-bold">
                Salvar e voltar ao menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* confirmar novo jogo */}
      {confirmNew && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 px-4">
          <div className="fade-up w-full max-w-sm rounded-lg border border-[#c9a227]/50 bg-[#10131d] p-5 text-center">
            <p className="font-title text-lg font-bold text-[#f3d97b]">Começar do zero?</p>
            <p className="mt-2 text-sm text-[#cdd3e4]">
              Seu progresso atual ({saved ? STAGE_LABEL[saved.stage] : ""}, nível {saved?.level}) será apagado.
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button type="button" onClick={newGame} className="btn-gothic rounded-md px-5 py-3 font-bold text-[#f87171]">
                Sim, apagar e recomeçar
              </button>
              <button type="button" onClick={() => setConfirmNew(false)} className="btn-gothic btn-gothic-primary rounded-md px-5 py-3 font-bold">
                Manter meu progresso
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ajuda */}
      {showHelp && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 px-4 py-6">
          <div className="fade-up max-h-full w-full max-w-lg overflow-y-auto rounded-lg border border-[#c9a227]/50 bg-[#10131d] p-5">
            <p className="font-display text-center text-2xl text-[#f3d97b]">Como Jogar</p>
            <div className="mt-4 space-y-3 text-[15px] leading-relaxed text-[#e8e0cc]">
              <p>
                <strong className="text-[#f3d97b]">O mundo é aberto:</strong> vila em ruínas, cemitério, floresta morta
                e catedral do Eclipse num mapa só, sem telas de carregamento. Vá e volte quando quiser — só o portão da
                catedral exige a Chave de Osso. O marcador dourado e o minimapa mostram o objetivo.
              </p>
              <p>
                <strong className="text-[#f3d97b]">Celular:</strong> joystick à esquerda move em relação à câmera; <b>arraste na tela</b> para girar a câmera ao redor do Kael (ela é livre — virar ele não gira a vista), pinça aproxima/afasta e toque duplo volta atrás dele; botões à direita atacam,
                dão dash (esquiva com invencibilidade), soltam o especial quando a barra violeta enche e usam poção.
              </p>
              <p>
                <strong className="text-[#f3d97b]">PC:</strong> WASD ou setas movem em relação à câmera · arraste com o mouse para girar ao redor do Kael, roda aproxima/afasta, clique duplo volta atrás dele · <b>J</b> ataca · <b>Espaço/Shift</b>{" "}
                dash · <b>K</b> especial · <b>Q</b> poção · <b>E</b> interagir · <b>Esc</b> pausa.
              </p>
              <p>
                <strong className="text-[#f3d97b]">Combate:</strong> aperte atacar 3 vezes para o combo completo — o
                terceiro golpe é o mais forte. Acerte sem ser atingido para manter o combo e encher a energia do
                especial. Áreas vermelhas/violetas no chão enchem antes do golpe inimigo: saia com dash!
                Necromantes são suporte — o selo protege e cura aliados, então derrube eles primeiro.
              </p>
              <p>
                <strong className="text-[#f3d97b]">Progressão:</strong> inimigos dropam armas, capacetes e armaduras.
                Abra o inventário para comparar cada item com o equipado (▲ melhor, ▼ pior) e trocar de peça.
                Nas cidades você está em zona segura: mobs não entram nem atacam lá dentro.
                Materiais caem dos mobs e baús: no Ivar, prepare poções e reforce arma/armadura.
                Baús fora da estrada são segredos — o cartão de missão avisa quando um está perto.
              </p>
              <p>
                <strong className="text-[#f3d97b]">Save:</strong> o progresso (posição, nível, escolhas) salva sozinho.
                Se cair, você mantém tudo e desperta na vila — ou no portão, se já o abriu.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHelp(false)}
              className="btn-gothic btn-gothic-primary mt-5 w-full rounded-md px-5 py-3.5 font-bold"
            >
              Entendi, à luta!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Glyph({ name, className = "" }: { name: string; className?: string }) {
  // Ícones SVG próprios, coesos (traço dourado de Valdris), zero emoji:
  // cada botão e cada tipo de arma tem desenho reconhecível de longe.
  const paths: Record<string, string> = {
    heart: "M12 20.5S3.5 15.4 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 5.8-8.5 10.9-8.5 10.9Zm-4-9.5h2.6l1.2-2.4 1.8 4 1.2-1.6h2.2",
    shield: "M12 21.5 5 18.8V11c0-3.4 2.9-6.3 7-7.5 4.1 1.2 7 4.1 7 7.5v7.8l-7 2.7Zm0-14.2v10.6M7.6 9.6c1.4 1 2.9 1.5 4.4 1.5s3-.5 4.4-1.5",
    target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0-4.5h.01M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3",
    flame: "M12 21.5c4.2 0 6.8-2.9 6.8-6.6 0-2.8-1.6-5-3.7-6.8-.2 1.9-1 2.9-1.9 3.9C12.2 8.4 10.4 6 8.2 3.8c.1 3.9-2.9 5.9-2.9 11.1 0 3.7 2.6 6.6 6.7 6.6Zm0-3.2c-1.6 0-2.7-1.2-2.7-2.8 0-1.4 1-2.3 2.7-4 1.7 1.7 2.7 2.6 2.7 4 0 1.6-1.1 2.8-2.7 2.8Z",
    fog: "M3.5 8.5h13.5a3 3 0 1 0-3-3M5.5 12.5h15a2.6 2.6 0 1 1-2.6 2.6M3.5 16.5h11M7 20h8",
    coin: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13.2a4.2 4.2 0 1 0 0 8.4 4.2 4.2 0 0 0 0-8.4Zm0 1.6v5.2M9.8 10.2c.5-.7 1.2-1 2.2-1 1.1 0 1.9.5 2.2 1.2M9.8 13.8c.5.7 1.2 1 2.2 1 1.1 0 1.9-.5 2.2-1.2",
    potion: "M9.5 2.8h5M10.2 2.8v4.4L5.9 14a4.8 4.8 0 0 0 4.2 7.2h3.8A4.8 4.8 0 0 0 18.1 14l-4.3-6.8V2.8M7.2 14.2h9.6M10 17.4h.01M13.8 18.6h.01M12.2 15.9h.01",
    key: "M14.8 7.2a4.7 4.7 0 1 1-9.3 1.2 4.7 4.7 0 0 1 9.3-1.2Zm-.8 2.8 6.8 6.8m-2.6-2.6 2.1-2.1m-4.9-.6 2-2",
    talk: "M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.6 4v-4H6.5A2.5 2.5 0 0 1 4 13.5v-8Zm4.2 4.2h7.6M8.2 12.6h4.8",
    interact: "M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.6 4v-4H6.5A2.5 2.5 0 0 1 4 13.5v-8Zm4.2 4.2h7.6M8.2 12.6h4.8",
    bag: "M5.2 8.2h13.6l1 12.3H4.2l1-12.3Zm3.3 0V6.4a3.5 3.5 0 0 1 7 0v1.8M8.5 12.4h7M9.6 12.4v3.2M14.4 12.4v3.2M10.6 18h2.8",
    wood: "M3.5 16.5c5.8 1.2 11.6-.8 16-6.2l-3.2-3.2c-4 4.8-8.6 6.9-12.8 6v3.4Zm0 0v3.6h13.2m-9-6.2 3.2 3.2m-6.4 0 3.2 3.2",
    stone: "M5 19.5 3.2 12.4 8 5.8h8l4.8 6.6L19 19.5H5Zm3.2-7.2h7.6M11 5.8l1.8 6.5L11 19.5",
    essence: "M12 2.8 16.2 9 12 21.2 7.8 9 12 2.8ZM7.8 9h8.4M12 9v12.2M9.6 5.9 12 9l2.4-3.1",
    pause: "M8.2 4.5v15M15.8 4.5v15M6.4 4.5h3.6M14 4.5h3.6M6.4 19.5h3.6M14 19.5h3.6",
    move: "M12 2.8 14.3 8l5.2-2.3-2.3 5.2 5.2 2.3-5.2 2.3 2.3 5.2-5.2-2.3-2.3 5.2-2.3-5.2-5.2 2.3 2.3-5.2-5.2-2.3 5.2-2.3-2.3-5.2L9.7 8 12 2.8Zm0 6.7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
    dash: "M3 7.5h7.5M2.2 12h8.6M3.8 16.5h6.4M14.2 4.8 20 12l-5.8 7.2M11.4 7.6 15.6 12l-4.2 4.4",
    eclipse: "M19.8 13.2A8.3 8.3 0 1 1 10.8 4.2a6.7 6.7 0 0 0 9 9Zm-8.2-6.4.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z",
    sword: "m15.5 3.2 5.3-1.5-1.5 5.3-9.7 9.7-3.8-3.8 9.7-9.7Zm-9.2 9.2 5 5M3.4 20.6l3.9-3.9M4.8 16.2l3 3",
    espada: "m15.5 3.2 5.3-1.5-1.5 5.3-9.7 9.7-3.8-3.8 9.7-9.7Zm-9.2 9.2 5 5M3.4 20.6l3.9-3.9M4.8 16.2l3 3",
    adaga: "m16.8 2.8 4.4-.6-.6 4.4-8.2 8.2-3.8-3.8 8.2-8.2Zm-7.7 8.7 3.4 3.4M4.2 19.8l4.2-4.2M6 15.8l2.4 2.4m8.9-12.4 1.5 1.5",
    machado: "M13.5 3.2c3.8.4 6.7 3 7.6 7-2.8 1.7-6.1 1.6-9-.2l-1.6 1.6-2.8-2.8 1.6-1.6c-1.8-2.9-1.9-6.2-.2-9 1.4 2.9 3 4.5 4.4 5Zm-4.8 5.6L3.4 21.2M6.6 15l2.4 2.4",
    maca: "M15.2 3.4a5.2 5.2 0 0 1 5.4 5.4c0 2-1.1 3.7-2.8 4.6l-3.4-3.4c.9-1.7 1.2-3.9.8-6.6Zm-1.4 6.2-9 9M3.6 20.4l2.8-2.8M7.8 14l2.2 2.2m5.4-9.8 1.6 1.6m1.8-3.2.4 2.2",
    lanca: "m17.8 2.4 3.8-.8-.8 3.8-4.6 4.6-3.8-3.8 5.4-3.8ZM12.8 11.2 3.4 20.6M7.6 13.6l2.8 2.8M15.4 6.2l2.4 2.4",
    foice: "M20.5 3.5c-6.8.6-11.8 5-13.4 11.6l2.6 2.6C11 12.4 15.2 8.6 20.5 7.4V3.5ZM8.8 14.2 3.6 20.8M11.4 16.8l1.8 1.8",
    martelo: "M9.8 3.4h8.6v6.2H9.8zM9.8 6.5H6.4v3.1h3.4m4.3 0-8 8M4 20.6l2.8-2.8M8.6 13.6l2.2 2.2",
    cajado: "M15.8 8.6 5.4 20.8M15.8 8.6a3.6 3.6 0 1 1 3.4-4.8 3.6 3.6 0 0 1-3.4 4.8Zm.4-3.4h.01M12.4 3.2l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6.6-1.7Z",
    sunrise: "M3 18.5h18M5.5 14.5a6.5 6.5 0 0 1 13 0M12 2.5v3.8M4.8 5.8l2.4 2.4M19.2 5.8l-2.4 2.4M2.5 11.5h3M18.5 11.5h3M7 21h10",
    rotate: "M20.2 7.2v5.2h-5.2M3.8 16.8v-5.2h5.2M5.9 9.2A7.2 7.2 0 0 1 18.3 6.4l1.9 6M3.8 11.6l1.9 6a7.2 7.2 0 0 0 12.4-2.8",
    helmet: "M4.2 15.2a7.8 7.8 0 0 1 15.6 0v3H4.2v-3Zm7.8-11v7.4M4.2 18.2h15.6M7 18.2v2.8M17 18.2v2.8M8.2 12.8h7.6",
    armor: "M8.2 3.2 4 6.2l2.1 4.8v10h11.8V11L20 6.2l-4.2-3a4.2 4.2 0 0 1-7.6 0ZM12 8.2v12.8M6.4 14h11.2M9.2 17.4h5.6",
  };
  return (
    <svg className={className} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? paths.espada} />
    </svg>
  );
}


function EquipmentSlotCard({ slot, item }: { slot: ItemSlot; item: Item | null }) {
  const icon = slot === "weapon" ? weaponKindFor(item) : slot === "helmet" ? "helmet" : "armor";
  const style = slot === "weapon" && item ? weaponStyleFor(item) : null;
  return (
    <div className="equipment-slot" style={{ borderColor: item ? RARITY_COLOR[item.rarity] : undefined }}>
      <span className="equipment-slot-label">{SLOT_LABEL[slot].toUpperCase()}</span>
      <Glyph name={icon} className="equipment-slot-icon" />
      <strong style={{ color: item ? RARITY_COLOR[item.rarity] : undefined }}>{item?.name ?? "Vazio"}</strong>
      <small>{item ? `Nv. ${item.level} · ${RARITY_LABEL[item.rarity]}` : "Nenhuma peça"}</small>
      <small className="equipment-slot-stats">{item ? itemStatLine(item) : ""}</small>
      {style && <small className="equipment-slot-style" style={{ color: style.color }}>{style.attackName} · {style.specialName}</small>}
    </div>
  );
}

function KaelFigure({ equipment }: { equipment: SaveState["equipment"] }) {
  const weaponColor = equipment.weapon ? RARITY_COLOR[equipment.weapon.rarity] : "#9aa3b8";
  const helmetColor = equipment.helmet ? RARITY_COLOR[equipment.helmet.rarity] : "#9aa3b8";
  const armorColor = equipment.armor ? RARITY_COLOR[equipment.armor.rarity] : "#9aa3b8";
  return (
    <svg viewBox="0 0 180 260" className="kael-figure" role="img" aria-label="Kael com o equipamento atual">
      <ellipse cx="90" cy="242" rx="52" ry="10" fill="rgba(0,0,0,.55)" />
      <path d="M62 78 Q34 130 42 224 L66 196 L74 232 L86 120 Z" fill="#5d1220" />
      <path d="M118 78 Q146 130 138 224 L114 196 L106 232 L94 120 Z" fill="#47101b" />
      <path d="M74 168 L66 236 L84 236 L88 184 L94 236 L112 236 L104 168 Z" fill="#232836" />
      <path d="M64 236 h24 l4 8 H60 Z M92 236 h24 l4 8 H88 Z" fill="#171a24" />
      <path d="M58 76 Q90 60 122 76 L114 172 Q90 184 66 172 Z" fill="#2b3247" stroke={armorColor} strokeWidth="3" />
      <path d="M66 92 H114 M68 116 H112 M70 140 H110 M90 72 V176" stroke="rgba(232,224,204,.28)" strokeWidth="2" fill="none" />
      <circle cx="90" cy="104" r="11" fill="#11131c" stroke={armorColor} strokeWidth="2.5" />
      <path d="M58 80 L34 150 L50 158 L66 104 Z M122 80 L146 138 L132 150 L114 104 Z" fill="#252b3b" stroke="rgba(232,224,204,.25)" />
      <circle cx="90" cy="48" r="24" fill="#c9a184" />
      <path d="M62 48 a28 28 0 0 1 56 0 l4 18 H58 Z" fill="#39415a" stroke={helmetColor} strokeWidth="3" />
      <path d="M90 20 V58 M64 58 H116" stroke={helmetColor} strokeWidth="2.5" />
      <circle cx="81" cy="52" r="2.6" fill="#171204" />
      <circle cx="99" cy="52" r="2.6" fill="#171204" />
      {(() => {
        const kind = weaponKindFor(equipment.weapon);
        if (kind === "machado") return (
          <g transform="rotate(24 142 142)">
            <rect x="146" y="66" width="8" height="112" rx="3" fill="#4a3520" />
            <path d="M150 58 Q188 66 190 104 Q168 122 150 112 Z" fill="#dbe4f2" stroke={weaponColor} strokeWidth="2.5" />
            <circle cx="150" cy="184" r="6" fill={weaponColor} />
          </g>
        );
        if (kind === "martelo" || kind === "maca") return (
          <g transform="rotate(24 142 142)">
            <rect x="146" y="84" width="8" height="94" rx="3" fill="#4a3520" />
            {kind === "martelo"
              ? <rect x="122" y="48" width="56" height="38" rx="5" fill="#9aa3b8" stroke={weaponColor} strokeWidth="2.5" />
              : <circle cx="150" cy="66" r="24" fill="#9aa3b8" stroke={weaponColor} strokeWidth="2.5" />}
            <circle cx="150" cy="184" r="6" fill={weaponColor} />
          </g>
        );
        if (kind === "lanca") return (
          <g transform="rotate(18 142 142)">
            <rect x="147" y="62" width="6" height="122" rx="3" fill="#4a3520" />
            <path d="M150 18 L160 62 L140 62 Z" fill="#dbe4f2" stroke={weaponColor} strokeWidth="2.5" />
            <path d="M150 74 L172 88 L150 98 Z" fill={weaponColor} opacity="0.85" />
          </g>
        );
        if (kind === "cajado") return (
          <g transform="rotate(16 142 142)">
            <rect x="147" y="70" width="6" height="114" rx="3" fill="#4a3520" />
            <circle cx="150" cy="52" r="17" fill="#2a1a4d" stroke={weaponColor} strokeWidth="3" />
            <circle cx="150" cy="52" r="6" fill={weaponColor} />
          </g>
        );
        if (kind === "foice") return (
          <g transform="rotate(20 142 142)">
            <rect x="147" y="66" width="6" height="118" rx="3" fill="#4a3520" />
            <path d="M150 62 Q196 54 202 96 Q176 76 150 82 Z" fill="#dbe4f2" stroke={weaponColor} strokeWidth="2.5" />
          </g>
        );
        if (kind === "adaga") return (
          <g transform="rotate(42 142 142)">
            <path d="M142 96 L150 78 L158 96 L154 142 H146 Z" fill="#dbe4f2" stroke={weaponColor} strokeWidth="2.5" />
            <rect x="134" y="140" width="32" height="7" rx="3" fill={weaponColor} />
            <rect x="146" y="147" width="8" height="26" rx="3" fill="#4a3520" />
          </g>
        );
        return (
          <g transform="rotate(38 142 142)">
            <path d="M142 58 L150 42 L158 58 L154 142 H146 Z" fill="#dbe4f2" stroke={weaponColor} strokeWidth="2.5" />
            <rect x="132" y="140" width="36" height="7" rx="3" fill={weaponColor} />
            <rect x="146" y="147" width="8" height="30" rx="3" fill="#4a3520" />
            <circle cx="150" cy="182" r="6" fill={weaponColor} />
          </g>
        );
      })()}
    </svg>
  );
}

function InventoryPanel({
  game,
  snap,
  onClose,
  onChanged,
}: {
  game: Game;
  snap: Snapshot;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<"all" | ItemSlot>("all");
  const equipment = game.save.equipment;
  const items = [...game.save.inventory]
    .filter((item) => filter === "all" || item.slot === filter)
    .sort((a, b) => itemPower(b) - itemPower(a));
  return (
    <div className="absolute inset-0 z-[70] flex items-center justify-center bg-[#05070b]/85 p-2 backdrop-blur-sm sm:p-4">
      <section className="inventory-panel w-full max-w-5xl p-4 sm:p-6" role="dialog" aria-modal="true" aria-label="Inventário de Kael">
        <div className="flex items-start justify-between border-b border-[#c7a957]/30 pb-3">
          <div>
            <p className="font-title text-[10px] tracking-[.3em] text-[#c9a957]">PERTENCES DO EXILADO</p>
            <h2 className="mt-1 font-display text-2xl text-[#f1e7d2] sm:text-3xl">Inventário</h2>
            <p className="mt-1 text-xs text-[#aeb4c1]">Toque num item para equipar e substituir a peça atual. ▲ melhor · ▼ pior que o equipado.</p>
          </div>
          <button type="button" className="btn-combat h-11 w-11 shrink-0" onClick={onClose} aria-label="Fechar inventário">×</button>
        </div>

        <div className="inventory-layout mt-4">
          <div className="inventory-character">
            <h3 className="inventory-heading">KAEL · NÍVEL {snap.level}</h3>
            <div className="inventory-figure-wrap">
              <EquipmentSlotCard slot="helmet" item={equipment.helmet} />
              <KaelFigure equipment={equipment} />
              <div className="inventory-side-slots">
                <EquipmentSlotCard slot="weapon" item={equipment.weapon} />
                <EquipmentSlotCard slot="armor" item={equipment.armor} />
              </div>
            </div>
            <div className="mt-3 space-y-1">
              <div className="inventory-stat"><span>Vida</span><b>{snap.hp} / {snap.maxHp}</b></div>
              <div className="inventory-stat"><span>Dano da arma</span><b>{Math.round(game.stats.damage)}</b></div>
              <div className="inventory-stat"><span>Defesa</span><b>{Math.round(game.stats.armor * 100)}%</b></div>
              <div className="inventory-stat"><span>Crítico</span><b>{Math.round(game.stats.critChance * 100)}%</b></div>
              <div className="inventory-stat"><span>Arma · {game.stats.weapon.label}</span><b style={{ color: game.stats.weapon.color }}>{game.stats.weapon.attackName}</b></div>
              <div className="inventory-stat"><span>Especial</span><b style={{ color: game.stats.weapon.color }}>{game.stats.weapon.specialName}</b></div>
              <div className="inventory-stat"><span>Ouro · Poções</span><b>{snap.gold} · {snap.potions}</b></div>
              <div className="inventory-stat"><span>Madeira · Pedra · Essência</span><b>{game.save.materials.madeira} · {game.save.materials.pedra} · {game.save.materials.essencia}</b></div>
            </div>
          </div>

          <div className="inventory-items">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="inventory-heading">MOCHILA ({game.save.inventory.length}/60)</h3>
              <div className="inventory-filters" role="group" aria-label="Filtrar itens">
                {([["all", "Todos"], ["weapon", "Armas"], ["helmet", "Capacetes"], ["armor", "Armaduras"]] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={filter === id}
                    className={`inventory-filter ${filter === id ? "inventory-filter-active" : ""}`}
                    onClick={() => setFilter(id)}>{label}</button>
                ))}
              </div>
            </div>
            {items.length === 0 ? (
              <div className="inventory-empty">
                <Glyph name="bag" className="mx-auto" />
                <p>Nenhum item aqui ainda.</p>
                <small>Derrote mobs fora das cidades: eles dropam armas, capacetes e armaduras.</small>
              </div>
            ) : (
              <div className="inventory-grid">
                {items.map((item) => {
                  const equipped = equipment[item.slot];
                  const diff = Math.round(itemPower(item) - (equipped ? itemPower(equipped) : 0));
                  const mainDiff = item.slot === "weapon"
                    ? item.damage - (equipped?.damage ?? 0)
                    : item.defense - (equipped?.defense ?? 0);
                  const mainLabel = item.slot === "weapon" ? "dano" : "defesa";
                  return (
                    <article key={item.id} className="inventory-item" style={{ borderColor: RARITY_COLOR[item.rarity], boxShadow: `inset 0 0 0 1px rgba(0,0,0,.65), 0 0 18px ${RARITY_COLOR[item.rarity]}33` }}>
                      <button type="button" className="inventory-item-main touch-manipulation"
                        aria-label={`Equipar ${item.name}`}
                        onClick={() => { if (game.equipItem(item.id)) onChanged(); }}>
                        <span className="inventory-item-top">
                          <span className="inventory-item-icon" style={{ borderColor: RARITY_COLOR[item.rarity], color: item.slot === "weapon" ? weaponStyleFor(item).color : RARITY_COLOR[item.rarity] }}>
                            <Glyph name={item.slot === "weapon" ? weaponKindFor(item) : item.slot === "helmet" ? "helmet" : "armor"} />
                          </span>
                          <span style={{ color: RARITY_COLOR[item.rarity] }}>{RARITY_LABEL[item.rarity]} · Nv. {item.level}<br /><small className="inventory-power">Poder {Math.round(itemPower(item))}</small></span>
                          <span className={diff > 0 ? "compare-up" : diff < 0 ? "compare-down" : "compare-same"}>
                            {diff > 0 ? `▲ +${diff}` : diff < 0 ? `▼ ${diff}` : "= igual"}
                          </span>
                        </span>
                        <strong>{item.name}</strong>
                        <small>{item.slot === "weapon" ? `${weaponStyleFor(item).label} · ` : `${SLOT_LABEL[item.slot]} · `}{itemStatLine(item)}</small>
                        {item.slot === "weapon" && (
                          <small className="inventory-weapon-style" style={{ color: weaponStyleFor(item).color }}>
                            {weaponStyleFor(item).attackName} · Especial: {weaponStyleFor(item).specialName}
                          </small>
                        )}
                        <small className={mainDiff > 0 ? "compare-up" : mainDiff < 0 ? "compare-down" : "compare-same"}>
                          {mainDiff > 0 ? `▲ +${mainDiff} de ${mainLabel} vs equipado`
                            : mainDiff < 0 ? `▼ ${mainDiff} de ${mainLabel} vs equipado`
                            : `Mesmo ${mainLabel} do equipado`}
                        </small>
                        <span className="inventory-equip-label">Equipar / substituir</span>
                      </button>
                      <button type="button" className="inventory-sell touch-manipulation"
                        aria-label={`Vender ${item.name} por ${itemSellValue(item)} de ouro`}
                        onClick={() => { if (game.sellItem(item.id)) onChanged(); }}>
                        Vender · {itemSellValue(item)} ouro
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function DialogueOverlay({
  dialogue,
  onClose,
  onChoice,
}: {
  dialogue: Dialogue;
  onClose: () => void;
  onChoice: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const total = dialogue.pages.length;
  const isLast = page >= total - 1;
  const current = dialogue.pages[Math.min(page, total - 1)];

  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-black/45 px-3 pb-safe sm:px-4">
      <div className="fade-up mb-4 w-full max-w-xl rounded-lg border border-[#c9a227]/55 bg-[#0d1019]/95 p-5 shadow-[0_18px_50px_rgba(0,0,0,0.8)] sm:mb-0">
        <p className="font-title text-center text-sm tracking-[0.2em] text-[#c9a227]">{dialogue.title.toUpperCase()}</p>
        <div className="mx-auto mt-2 h-px w-32 bg-gradient-to-r from-transparent via-[#c9a227] to-transparent" />
        {current?.speaker && <p className="font-title mt-4 text-base font-bold text-[#f3d97b]">{current.speaker}</p>}
        <p className="mt-1.5 min-h-20 text-[17px] leading-relaxed text-[#f5f0e1]">{current?.text}</p>

        {isLast && dialogue.choices ? (
          <div className="mt-4 flex flex-col gap-2.5">
            {dialogue.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onChoice(c.id)}
                className="btn-gothic min-h-14 touch-manipulation rounded-md px-4 py-3.5 text-left"
              >
                <span className="font-title block text-base font-bold text-[#f3d97b]">{c.title}</span>
                <span className="block text-sm tracking-normal text-[#cdd3e4] normal-case">{c.desc}</span>
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => (isLast ? onClose() : setPage(page + 1))}
            className="btn-gothic btn-gothic-primary mt-4 min-h-14 w-full touch-manipulation rounded-md px-5 py-4 font-bold"
          >
            {isLast ? "Continuar" : `Continuar (${page + 1}/${total})`}
          </button>
        )}
      </div>
    </div>
  );
}

function drawMinimap(canvas: HTMLCanvasElement | null, s: Snapshot) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const sx = (x: number) => (x / WORLD_W) * w;
  const sy = (y: number) => (y / WORLD_H) * h;
  const colors: Record<string, string> = {
    floresta: "#26382b",
    catedral: "#343047",
    vila: "#3a3438",
    cemiterio: "#303b43",
    charco: "#263c39",
    planalto: "#493c32",
    "coroa-boreal": "#40505a",
    "ermos-leste": "#4b4137",
    "costa-cinzas": "#37414a",
    "terras-crepusculo": "#443b50",
    estrada: "#51483d",
  };

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#111722";
  ctx.fillRect(0, 0, w, h);

  // Biomas em escala real, com contorno para tornar as fronteiras legíveis.
  for (const r of REGIONS) {
    const x = sx(r.x), y = sy(r.y), rw = sx(r.w), rh = sy(r.h);
    ctx.fillStyle = colors[r.id] ?? "#30343b";
    ctx.fillRect(x, y, rw, rh);
    ctx.strokeStyle = "rgba(213,205,183,.16)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x + .4, y + .4, rw - .8, rh - .8);
  }

  // Estradas: halo escuro + leito de terra claro, acompanhando todas as rotas.
  for (const path of PATHS) {
    if (path.length < 2) continue;
    ctx.beginPath();
    path.forEach((p, i) => i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y)));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(8,10,14,.72)";
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(194,171,124,.72)";
    ctx.lineWidth = 1.35;
    ctx.stroke();
    ctx.setLineDash([2.2, 2.2]);
    ctx.strokeStyle = "rgba(247,224,171,.28)";
    ctx.lineWidth = .55;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Zonas seguras das cidades.
  for (const zone of SAFE_ZONES) {
    ctx.beginPath();
    ctx.arc(sx(zone.x), sy(zone.y), sx(zone.r), 0, Math.PI * 2);
    ctx.fillStyle = "rgba(243,217,123,.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(243,217,123,.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Ruínas, povoados e santuários que ajudam a ler a geografia do mundo.
  const settlements = [
    { x: 650, y: 2050, color: "#f0c66d" },
    { x: 2240, y: 4920, color: "#e6b85c" },
    { x: 7040, y: 760, color: "#8ed8ef" },
    { x: 7660, y: 5660, color: "#c7a0ed" },
  ];
  for (const p of settlements) {
    ctx.beginPath();
    ctx.arc(sx(p.x), sy(p.y), 3.4, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(7,10,15,.85)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx(p.x), sy(p.y), 2.25, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
  }

  // Baús são segredos: só aparecem no minimapa quando o Kael está perto
  // (abertos ficam como memória fraca). Explorar fora da estrada recompensa.
  for (const chest of CHESTS) {
    const opened = s.openedChests.includes(chest.id);
    const near = Math.hypot(chest.x - s.x, chest.y - s.y) < 950;
    if (!opened && !near) continue;
    ctx.fillStyle = opened ? "rgba(244,202,104,.22)" : "rgba(255,214,110,.95)";
    const r = opened ? .8 : 1.35;
    ctx.fillRect(sx(chest.x) - r, sy(chest.y) - r, r * 2, r * 2);
  }

  // NPCs importantes.
  for (const npc of [NPCS.marta, NPCS.prisioneiro, NPCS.mercador]) {
    ctx.beginPath();
    ctx.arc(sx(npc.x), sy(npc.y), 2.1, 0, Math.PI * 2);
    ctx.fillStyle = "#8de0d0";
    ctx.fill();
    ctx.strokeStyle = "rgba(5,10,14,.9)";
    ctx.lineWidth = .8;
    ctx.stroke();
  }

  // Objetivo ativo com pulso e halo para ser encontrado sem confundir com o jogador.
  const obj = OBJECTIVES[s.stage];
  if (obj.marker) {
    const pulse = 3.1 + Math.sin(Date.now() / 220) * 1.1;
    ctx.beginPath();
    ctx.arc(sx(obj.marker.x), sy(obj.marker.y), pulse + 2.1, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(243,217,123,.17)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx(obj.marker.x), sy(obj.marker.y), pulse, 0, Math.PI * 2);
    ctx.fillStyle = "#ffe28a";
    ctx.fill();
    ctx.strokeStyle = "#fff6d5";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Jogador: aro branco/dourado e centro escuro para manter contraste em qualquer bioma.
  const px = sx(s.x), py = sy(s.y);
  ctx.beginPath();
  ctx.arc(px, py, 5.2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(5,8,13,.82)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(px, py, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.strokeStyle = "#e6c66e";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  // Direção do Kael (a câmera fica atrás dele): cunha dourada no minimapa.
  const heading = (s as Snapshot & { angle?: number }).angle ?? -Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(px + Math.cos(heading) * 10, py + Math.sin(heading) * 10);
  ctx.lineTo(px + Math.cos(heading + 2.5) * 5.5, py + Math.sin(heading + 2.5) * 5.5);
  ctx.lineTo(px + Math.cos(heading - 2.5) * 5.5, py + Math.sin(heading - 2.5) * 5.5);
  ctx.closePath();
  ctx.fillStyle = "#f3d97b";
  ctx.fill();

  // Bússola discreta e moldura interna.
  ctx.fillStyle = "rgba(245,235,211,.82)";
  ctx.font = "bold 8px Georgia, serif";
  ctx.textAlign = "right";
  ctx.fillText("N", w - 7, 10);
  ctx.beginPath();
  ctx.moveTo(w - 10, 13);
  ctx.lineTo(w - 7, 17);
  ctx.lineTo(w - 4, 13);
  ctx.closePath();
  ctx.fillStyle = "rgba(229,194,112,.85)";
  ctx.fill();
  ctx.strokeStyle = "rgba(235,220,180,.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(.5, .5, w - 1, h - 1);
}
