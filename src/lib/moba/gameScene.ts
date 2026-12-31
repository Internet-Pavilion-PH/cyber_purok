import * as BABYLON from "@babylonjs/core";
import * as ADDONS from "@babylonjs/addons";
import type { CustomLoadingScreen } from "$lib/v1/CustomLoadingScreen";
import { Hero } from "./entities/hero";
import { createHeroConfig, type HeroPresetName } from "./entities/heroConfig";
import { ArenaBuilder } from "./world/arenaBuilder";
// import { FieldworkDecal } from "./world/fieldworkDecal";
import { setTerrain } from "./world/terrainHeight";
// import { InfoText } from "./world/infoText";
import type { RemoteHeroes } from "./entities/remoteHeroes";
import infoTextSpecs from "./infoTextData.json";
import { buildWorldDecor, createSky } from "./world/worldDecor";
import {
  activateNearbyWorldModels,
  createWorldModelStreamUpdater,
} from "./world/worldModelStreamer";
import { AmbientSound } from "./world/sound";
import { spawnDirectionPulse } from "./input/movePulse";
import { attachEdgePan } from "./input/edgePan";
import {
  configureFixedGameCamera,
  configureMobileFollowCamera,
  defaultGameCameraConfig,
} from "./input/cameraController";
import { CAMERA_EDGE_INSET, GROUND_SIZE, HERO_START } from "./constants";

import { GuavaHunt } from "./gameplay/guavaHunt";
import { createAssetLoader } from "./assets/assetLoader";
import { TanodDisplay } from "./entities/creeps";

export type GameSceneOptions = {
  engine: BABYLON.Engine;
  canvas: HTMLCanvasElement;
  loadingScreen: CustomLoadingScreen;
  isMobile: boolean;
  playerName: string;
  heroPreset?: HeroPresetName;
  remoteHeroes: RemoteHeroes;
  /** The local hero's mesh once loaded; the mobile camera follows it. */
  getHeroMesh: () => BABYLON.AbstractMesh | null;
  /** The current right-click move target; the mobile camera keeps following the hero while it moves. */
  getMoveTarget: () => BABYLON.Vector3 | null;
  onMoveTarget: (target: BABYLON.Vector3) => void;
  /** Called with the rounded ground point of every click, for the debug readout. */
  onGroundClick: (point: { x: number; z: number }) => void;
  /** Called every frame once the hero mesh exists, before and after `hero.update`. */
  onBeforeHeroUpdate: (hero: Hero) => void;
  onAfterHeroUpdate: (hero: Hero) => void;
  onHeroLoaded: (hero: Hero) => void;
  onGuavaCollected?: () => void;
  isGameLive?: () => boolean;
};

const setupGameCamera = (scene: BABYLON.Scene, options: GameSceneOptions) => {
  const { canvas, isMobile, getHeroMesh } = options;
  const camera = new BABYLON.ArcRotateCamera(
    "gameCamera",
    defaultGameCameraConfig.alpha,
    defaultGameCameraConfig.beta,
    defaultGameCameraConfig.radius,
    HERO_START,
    scene,
  );
  scene.activeCamera = camera;

  if (isMobile) {
    configureMobileFollowCamera(camera, HERO_START);
    scene.onBeforeRenderObservable.add(() => {
      const heroMesh = getHeroMesh();
      if (heroMesh) camera.setTarget(heroMesh.position.clone());
    });
  } else {
    configureFixedGameCamera(camera, canvas);
    attachEdgePan({
      scene,
      camera,
      canvas,
      clampExtent: GROUND_SIZE / 2 - CAMERA_EDGE_INSET,
    });
  }

  return camera;
};

const setupRightClickMove = (
  scene: BABYLON.Scene,
  ground: BABYLON.Mesh,
  options: GameSceneOptions,
) => {
  scene.onPointerObservable.add((event) => {
    if (event.type !== BABYLON.PointerEventTypes.POINTERDOWN) return;

    const pick = scene.pick(scene.pointerX, scene.pointerY);
    if (!pick?.hit || !pick.pickedPoint || pick.pickedMesh !== ground) return;

    const point = pick.pickedPoint;
    options.onGroundClick({ x: Math.round(point.x), z: Math.round(point.z) });

    const pointerType = (event.event as PointerEvent & { pointerType?: string }).pointerType;
    const isTouchTap = pointerType === "touch";
    const isContextMenu = event.event.button === 2;
    if (!isTouchTap && !isContextMenu) return;

    const target = new BABYLON.Vector3(point.x, 0, point.z);
    options.onMoveTarget(target);
    spawnDirectionPulse(scene, new BABYLON.Vector3(target.x, point.y, target.z));
  });
};

const yieldToBrowser = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const MOBILE_WORLD_MODEL_LOAD_RADIUS = 120;
const MOBILE_WORLD_MODEL_UNLOAD_RADIUS = 260;
const MOBILE_WORLD_MODEL_STREAM_INTERVAL_MS = 250;

/** Builds the arena, camera, world decor and local hero, and wires the per-frame hero update. */
export const createGameScene = (options: GameSceneOptions) => {
  const { engine, loadingScreen, playerName, remoteHeroes, heroPreset = "jfk2" } = options;
  const worldModelLoadRadius = options.isMobile ? MOBILE_WORLD_MODEL_LOAD_RADIUS : undefined;
  const worldModelUnloadRadius = options.isMobile ? MOBILE_WORLD_MODEL_UNLOAD_RADIUS : undefined;
  const scene = new BABYLON.Scene(engine);
  new ADDONS.HtmlMeshRenderer(scene, { enableOverlayRender: true });

  // World lighting is owned by ArenaBuilder; hero-local shadows remain in Hero.
  const arena = new ArenaBuilder(scene);
  const camera = setupGameCamera(scene, options);
  setupRightClickMove(scene, arena.ground, options);
  createSky(scene);
  void arena.groundReady.then(() => {
    setTerrain(arena.ground);
    // FieldworkDecal.createGroundDecals(scene, arena.ground);
  });
  const assetLoader = createAssetLoader(scene);
  const { models } = buildWorldDecor(scene, arena, assetLoader);
  const updateWorldModels = createWorldModelStreamUpdater(
    models,
    worldModelLoadRadius,
    worldModelUnloadRadius,
    options.isMobile ? MOBILE_WORLD_MODEL_STREAM_INTERVAL_MS : 0,
    options.isMobile,
  );

  scene.onBeforeRenderObservable.add(() => arena.tickTime(engine.getDeltaTime()));

  const hero = new Hero(
    scene,
    createHeroConfig("player-hero", playerName, HERO_START.clone(), heroPreset),
  );
  hero.updateDisplayName(playerName);
  remoteHeroes.setLocalHero(hero);
  const tanodDisplay = new TanodDisplay(scene);
  scene.onDisposeObservable.add(() => tanodDisplay.dispose());

  const guavaHunt = new GuavaHunt(scene, { onCollected: options.onGuavaCollected ?? undefined });

  // The camera is far above the ground, so measure spatial sound distance from the hero instead.
  scene.audioListenerPositionProvider = () => hero.mesh?.absolutePosition ?? camera.position;

  
  void (async () => {
    await hero.load();
    if (hero.mesh) {
      const heroMeshes = [hero.mesh, ...hero.mesh.getChildMeshes()];
      heroMeshes.forEach((mesh) => {
        if (mesh instanceof BABYLON.Mesh) {
          mesh.showBoundingBox = false;
        }
      });
    }
    if (arena.lights && hero.mesh) arena.lights.addShadowCaster(hero.mesh);
    hero.playAnimation("Idle");
    await yieldToBrowser();
    const heroPosition = hero.mesh?.absolutePosition ?? HERO_START.clone();
    activateNearbyWorldModels(models, heroPosition, worldModelLoadRadius);
    options.onHeroLoaded(hero);
    await yieldToBrowser();
  })()
    .then(() => {
      // InfoText.createMany(
      //   scene,
      //   infoTextSpecs as Parameters<typeof InfoText.createMany>[1],
      //   () => hero.mesh?.absolutePosition ?? null,
      // );
    })
    .catch((error) => console.error("Game assets failed to preload:", error))
    .finally(() => {
      BABYLON.SceneLoader.ShowLoadingScreen = false;
      loadingScreen.hideLoadingUI();
    });

  scene.onBeforeRenderObservable.add(() => {
    if (!hero.mesh) return;
    updateWorldModels(hero.mesh.absolutePosition, engine.getDeltaTime());

    options.onBeforeHeroUpdate(hero);
    hero.update(engine.getDeltaTime() / 1000);

    const isGameLive = options.isGameLive?.() ?? true;
    guavaHunt.setServerMode(isGameLive);
    if (!isGameLive) {
      guavaHunt.update(hero);
    }

    options.onAfterHeroUpdate(hero);
  });

  return { scene, camera, arena, hero, guavaHunt, tanodDisplay };
};
