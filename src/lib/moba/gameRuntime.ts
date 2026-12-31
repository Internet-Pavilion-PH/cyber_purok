import * as BABYLON from "@babylonjs/core";
import { CustomLoadingScreen } from "$lib/v1/CustomLoadingScreen";
import type { Hero } from "$lib/moba/entities/hero";
import type { HeroPresetName } from "$lib/moba/entities/heroConfig";
import type { RemoteHeroes } from "$lib/moba/entities/remoteHeroes";
import { createGameScene } from "$lib/moba/gameScene";
import type { TanodDisplay } from "$lib/moba/entities/creeps";

export type GameRuntimeDeps = {
  canvas: HTMLCanvasElement;
  isMobile: boolean;
  playerName: string;
  heroPreset?: HeroPresetName;
  remoteHeroes: RemoteHeroes;
  getHeroMesh: () => BABYLON.AbstractMesh | null;
  getMoveTarget: () => BABYLON.Vector3 | null;
  onMoveTarget: (target: BABYLON.Vector3) => void;
  onGroundClick: (point: { x: number; z: number }) => void;
  onBeforeHeroUpdate: (hero: Hero) => void;
  onAfterHeroUpdate: (hero: Hero) => void;
  onHeroLoaded: (hero: Hero) => void;
  onGuavaCollected?: () => void;
  isGameLive?: () => boolean;
  onSceneReady: (runtime: {
    scene: BABYLON.Scene;
    camera: BABYLON.ArcRotateCamera;
    arena: any;
    hero: Hero;
    guavaHunt: any;
    tanodDisplay: TanodDisplay;
  }) => void;
  onFpsUpdate?: (fps: number) => void;
  onResize?: () => void;
  onWheelCapture?: (event: Event) => void;
};

export const bootGameRuntime = (deps: GameRuntimeDeps) => {
  const {
    canvas,
    isMobile,
    playerName,
    heroPreset = "jfk2",
    remoteHeroes,
    getHeroMesh,
    getMoveTarget,
    onMoveTarget,
    onGroundClick,
    onBeforeHeroUpdate,
    onAfterHeroUpdate,
    onHeroLoaded,
    onGuavaCollected,
    isGameLive,
    onSceneReady,
    onFpsUpdate,
    onResize,
    onWheelCapture,
  } = deps;

  const engine = new BABYLON.Engine(canvas, true, { audioEngine: true });
  BABYLON.SceneLoader.ShowLoadingScreen = true;
  const loadingScreen = new CustomLoadingScreen("/images/cyber_purok2.png");
  engine.loadingScreen = loadingScreen;
  loadingScreen.displayLoadingUI();

  const scene = createGameScene({
    engine,
    canvas,
    loadingScreen,
    isMobile,
    playerName,
    heroPreset,
    remoteHeroes,
    getHeroMesh,
    getMoveTarget,
    onMoveTarget,
    onGroundClick,
    onBeforeHeroUpdate,
    onAfterHeroUpdate,
    onHeroLoaded,
    onGuavaCollected,
    isGameLive,
  });

  let hardwareScalingLevel = 1;
  let qualityTimer: ReturnType<typeof setInterval> | null = null;

  if (isMobile) {
    qualityTimer = setInterval(() => {
      const fps = engine.getFps();

      if (fps < 45 && hardwareScalingLevel < 4) {
        hardwareScalingLevel = Math.min(4, hardwareScalingLevel + 0.25);
        engine.setHardwareScalingLevel(hardwareScalingLevel);

        if (hardwareScalingLevel >= 1.5) {
          scene.scene.shadowsEnabled = false;
          scene.scene.lights.forEach((light) => {
            (light as BABYLON.Light & { shadowEnabled?: boolean }).shadowEnabled = false;
          });
        }
      } else if (fps >= 60 && hardwareScalingLevel > 1) {
        hardwareScalingLevel = Math.max(1, hardwareScalingLevel - 0.25);
        engine.setHardwareScalingLevel(hardwareScalingLevel);

        if (hardwareScalingLevel < 1.5) {
          scene.scene.shadowsEnabled = true;
          scene.scene.lights.forEach((light) => {
            (light as BABYLON.Light & { shadowEnabled?: boolean }).shadowEnabled = true;
          });
        }
      }
    }, 1000);
  }

  onSceneReady(scene);
  scene.scene.activeCamera = scene.camera;
  scene.camera.attachControl(canvas, true);

  engine.runRenderLoop(() => {
    scene.scene.render();
    const fps = Math.round(engine.getFps?.() ?? 0);
    onFpsUpdate?.(fps);
  });

  const handleResize = () => {
    engine.resize();
    onResize?.();
  };

  const handleWheel = (event: Event) => {
    event.stopPropagation();
    onWheelCapture?.(event);
  };

  window.addEventListener("resize", handleResize);
  canvas.addEventListener("wheel", handleWheel, { passive: true });

  return () => {
    window.removeEventListener("resize", handleResize);
    canvas.removeEventListener("wheel", handleWheel);
    if (qualityTimer) clearInterval(qualityTimer);
    remoteHeroes.setLocalHero(null);
    remoteHeroes.disposeAll();
    scene.scene.dispose();
    engine.dispose();
  };
};
