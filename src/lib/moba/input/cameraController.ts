import * as BABYLON from "@babylonjs/core";

export const defaultGameCameraConfig = {
  // -Math.PI / 2 (-90°) looks straight North (+Z), placing an X=Z lane at a clean diagonal
  alpha: -Math.PI / 2, 
  beta: Math.PI / 3.2, // ~34° pitch above ground level
  radius: 150,
};

/**
 * Locks camera angles and completely disables manual camera movement.
 */
export function configureFixedGameCamera(
  camera: BABYLON.ArcRotateCamera,
  canvas: HTMLCanvasElement,
  settings = defaultGameCameraConfig,
) {
  // 1. Set default angle and distance values
  camera.alpha = settings.alpha;
  camera.beta = settings.beta;
  camera.radius = settings.radius;

  // 2. Lock strict rotation/zoom bounds
  camera.lowerAlphaLimit = settings.alpha;
  camera.upperAlphaLimit = settings.alpha;
  camera.lowerBetaLimit = settings.beta;
  camera.upperBetaLimit = settings.beta;
  camera.lowerRadiusLimit = settings.radius;
  camera.upperRadiusLimit = settings.radius;

  // 3. Disable panning & inertia
  camera.inertia = 0;
  camera.panningSensibility = 0;

  // 4. Strip all default user inputs cleanly
  camera.inputs.clear();
}

/**
 * Mobile variant: keeps the fixed orbit framing but follows the hero position
 * continuously instead of allowing free camera panning.
 */
export function configureMobileFollowCamera(
  camera: BABYLON.ArcRotateCamera,
  target: BABYLON.Vector3,
  settings = defaultGameCameraConfig,
) {
  camera.alpha = settings.alpha;
  camera.beta = settings.beta;
  camera.radius = settings.radius;

  camera.lowerAlphaLimit = settings.alpha;
  camera.upperAlphaLimit = settings.alpha;
  camera.lowerBetaLimit = settings.beta;
  camera.upperBetaLimit = settings.beta;
  camera.lowerRadiusLimit = settings.radius;
  camera.upperRadiusLimit = settings.radius;

  camera.inertia = 0;
  camera.panningSensibility = 0;
  camera.inputs.clear();
  camera.setTarget(target.clone());
  camera.upVector = BABYLON.Vector3.Up();
}

/**
 * Resets camera target position while keeping fixed orientation locked.
 */
export function resetGameCameraToTarget(
  camera: BABYLON.ArcRotateCamera,
  target: BABYLON.Vector3,
  settings = defaultGameCameraConfig,
) {
  camera.inertia = 0;
  camera.alpha = settings.alpha;
  camera.beta = settings.beta;
  camera.radius = settings.radius;
  camera.setTarget(target.clone());
  camera.upVector = BABYLON.Vector3.Up();
}

export function configureThirdPersonCamera(
  camera: BABYLON.ArcRotateCamera,
  target: BABYLON.Vector3,
) {
  camera.lowerAlphaLimit = null;
  camera.upperAlphaLimit = null;
  camera.lowerBetaLimit = 0.25;
  camera.upperBetaLimit = Math.PI / 2.05;
  camera.lowerRadiusLimit = 30;
  camera.upperRadiusLimit = 220;
  camera.radius = 55;
  camera.beta = Math.PI / 3;
  camera.inertia = 0.15;
  camera.panningSensibility = 0;
  camera.inputs.clear();
  camera.setTarget(target.clone());
  camera.upVector = BABYLON.Vector3.Up();
}
/**
 * Recenters camera target smoothly or instantly.
 */
export function centerCameraOnTarget(
  camera: BABYLON.ArcRotateCamera,
  targetPosition: BABYLON.Vector3,
  smooth = false,
  scene?: BABYLON.Scene,
) {
  if (!smooth || !scene) {
    camera.setTarget(targetPosition.clone());
    return;
  }

  BABYLON.Animation.CreateAndStartAnimation(
    "cameraPanToHero",
    camera,
    "target",
    60,
    12, // ~0.2s transition
    camera.target.clone(),
    targetPosition.clone(),
    BABYLON.Animation.ANIMATIONLOOPMODE_CONSTANT,
    new BABYLON.CubicEase(),
  );
}
/** Re-centers the camera on a world point, keeping its current orbit angles. */
export function focusCameraOn(camera: BABYLON.ArcRotateCamera, point: { x: number; z: number }) {
  const target = new BABYLON.Vector3(point.x, 0, point.z);
  camera.setTarget(target);
  camera.target.copyFrom(target);
}

export type GameCameraMode = "fixed" | "gamepad-follow" | "third-person";

export type GameCameraControllerDeps = {
  scene: BABYLON.Scene;
  camera: BABYLON.ArcRotateCamera;
  canvas: HTMLCanvasElement;
  getHeroMesh: () => BABYLON.AbstractMesh | null;
  onModeChange?: (mode: GameCameraMode) => void;
};

export function createGameCameraController(deps: GameCameraControllerDeps) {
  let mode: GameCameraMode = "fixed";
  let observer: BABYLON.Observer<BABYLON.Scene> | null = null;

  const removeObserver = () => {
    if (!observer) return;
    deps.scene.onBeforeRenderObservable.remove(observer);
    observer = null;
  };

  const resetToHero = () => {
    const heroMesh = deps.getHeroMesh();
    if (!heroMesh) return;
    resetGameCameraToTarget(deps.camera, heroMesh.position.clone(), defaultGameCameraConfig);
  };

  const setFixed = () => {
    removeObserver();
    configureFixedGameCamera(deps.camera, deps.canvas);
    resetToHero();
  };

  const setGamepadFollow = () => {
    removeObserver();
    const heroMesh = deps.getHeroMesh();
    configureMobileFollowCamera(deps.camera, heroMesh?.position.clone() ?? deps.camera.target.clone());
    observer = deps.scene.onBeforeRenderObservable.add(() => {
      const nextHeroMesh = deps.getHeroMesh();
      if (!nextHeroMesh) return;
      deps.camera.setTarget(nextHeroMesh.position.clone());
    });
  };

  const setThirdPerson = () => {
    removeObserver();
    const heroMesh = deps.getHeroMesh();
    configureThirdPersonCamera(deps.camera, heroMesh?.position.clone() ?? deps.camera.target.clone());

    observer = deps.scene.onBeforeRenderObservable.add(() => {
      const nextHeroMesh = deps.getHeroMesh();
      if (!nextHeroMesh) return;

      const target = nextHeroMesh.absolutePosition.clone();
      target.y += 12;

      const beta = Math.PI / 3;
      const radius = 55;
      const horizontalDistance = radius * Math.cos(beta);
      const forward = nextHeroMesh
        .getDirection(BABYLON.Vector3.Forward())
        .normalize();
      forward.y = 0;
      forward.normalize();
      const backOffset = forward.scale(-horizontalDistance);
      backOffset.y = radius * Math.sin(beta);

      deps.camera.setTarget(target);
      deps.camera.alpha = BABYLON.Scalar.NormalizeRadians(
        Math.atan2(backOffset.z, backOffset.x),
      );
      deps.camera.beta = beta;
      deps.camera.radius = radius;
      deps.camera.position.copyFrom(target.add(backOffset));
    });
  };

  const setMode = (nextMode: GameCameraMode) => {
    if (mode === nextMode) {
      if (nextMode === "fixed") resetToHero();
      return;
    }

    mode = nextMode;
    if (nextMode === "fixed") setFixed();
    if (nextMode === "gamepad-follow") setGamepadFollow();
    if (nextMode === "third-person") setThirdPerson();
    deps.onModeChange?.(mode);
  };

  return {
    getMode: () => mode,
    setMode,
    toggleThirdPerson: () => {
      setMode(mode === "third-person" ? "fixed" : "third-person");
    },
    resetToHero,
    dispose: removeObserver,
  };
}
