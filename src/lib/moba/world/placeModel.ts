import * as BABYLON from "@babylonjs/core";
import {
  createAssetLoader,
  resolveAssetPath,
  resolveAssetUrl,
  type AssetLoader,
} from "../assets/assetLoader";

export interface PlaceModelOptions {
  scaleFactor?: number;
  targetSize?: number;
  onGround?: boolean;
  mergeMeshes?: boolean;
  fadeIn?: boolean;
  collidable?: boolean;
  rotation?: BABYLON.Vector3 | number[];
  soundTitle?: string;
  soundOptions?: Partial<BABYLON.ISoundOptions>;
}

export class PlaceModel {
  public scene: BABYLON.Scene;
  public modelName: string;
  public position: BABYLON.Vector3;
  public rotation: BABYLON.Vector3;
  public options: Required<Pick<PlaceModelOptions, "scaleFactor" | "targetSize" | "onGround" | "mergeMeshes" | "fadeIn" | "collidable" | "rotation" | "soundTitle" | "soundOptions">>;

  public modelRoot: BABYLON.TransformNode | null = null;
  public addedMeshes: BABYLON.AbstractMesh[] = [];
  public animationGroups: BABYLON.AnimationGroup[] = [];
  public isLoaded = false;
  private sound?: BABYLON.Sound;
  private soundAnchor?: BABYLON.Mesh;
  private instance: { entries: BABYLON.InstantiatedEntries; release: () => void } | null = null;
  private fadeObserver: BABYLON.Observer<BABYLON.Scene> | null = null;
  private interactionCleanup: (() => void) | null = null;
  private loadVersion = 0;
  private loadPromise: Promise<{ added: number; min?: BABYLON.Vector3; max?: BABYLON.Vector3; center?: BABYLON.Vector3; modelRoot?: BABYLON.TransformNode | null } | null> | null = null;

  constructor(
    scene: BABYLON.Scene,
    modelName: string,
    position: BABYLON.Vector3 | number[],
    options: PlaceModelOptions = {},
    private readonly assetLoader: AssetLoader = createAssetLoader(scene),
  ) {
    this.scene = scene;
    this.modelName = modelName;
    this.position = this.normalizePosition(position);
    this.rotation = this.normalizeRotation(options.rotation ?? [0, 0, 0]);
    this.options = {
      scaleFactor: options.scaleFactor ?? 0.3,
      targetSize: options.targetSize ?? 2,
      onGround: options.onGround ?? true,
      mergeMeshes: options.mergeMeshes ?? false,
      fadeIn: options.fadeIn ?? false,
      collidable: options.collidable ?? false,
      rotation: this.rotation,
      soundTitle: options.soundTitle ?? "",
      soundOptions: options.soundOptions ?? {},
    };
  }

  private normalizePosition(position: BABYLON.Vector3 | number[]): BABYLON.Vector3 {
    if (position instanceof BABYLON.Vector3) {
      return position.clone();
    }

    const x = position[0] ?? 0;
    const y = position[1] ?? 0;
    const z = position[2] ?? 0;
    return new BABYLON.Vector3(x, y, z);
  }

  private normalizeRotation(rotation: BABYLON.Vector3 | number[]): BABYLON.Vector3 {
    if (rotation instanceof BABYLON.Vector3) {
      return rotation.clone();
    }

    const x = rotation[0] ?? 0;
    const y = rotation[1] ?? 0;
    const z = rotation[2] ?? 0;
    return new BABYLON.Vector3(x, y, z);
  }

  public async load() {
    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = this.doLoad();
    try {
      return await this.loadPromise;
    } catch (error) {
      this.loadPromise = null;
      throw error;
    }
  }

  public async ensureLoaded() {
    if (this.isLoaded) {
      return { modelRoot: this.modelRoot, added: this.addedMeshes.length };
    }

    return this.load();
  }

  public setEnabled(enabled: boolean) {
    if (!this.isLoaded) {
      if (enabled) {
        void this.ensureLoaded();
      }
      return;
    }

    if (this.modelRoot) {
      this.modelRoot.setEnabled(enabled);
    }

    this.addedMeshes.forEach((mesh) => mesh.setEnabled(enabled));
    if (this.sound && this.sound.isReady()) {
      this.sound.setVolume(enabled ? (this.sound.getVolume() || 0.04) : 0);
    }
  }

  public unload() {
    if (!this.isLoaded && !this.loadPromise && !this.instance && !this.sound && !this.interactionCleanup && !this.fadeObserver) return;
    this.loadVersion += 1;
    this.interactionCleanup?.();
    this.interactionCleanup = null;
    if (this.fadeObserver) {
      this.scene.onBeforeRenderObservable.remove(this.fadeObserver);
      this.fadeObserver = null;
    }
    this.sound?.dispose();
    this.sound = undefined;
    this.instance?.entries.dispose();
    this.modelRoot?.dispose();
    this.instance?.release();
    this.instance = null;
    this.modelRoot = null;
    this.soundAnchor = undefined;
    this.addedMeshes = [];
    this.animationGroups = [];
    this.isLoaded = false;
  }

  private async doLoad() {
    const { rootUrl, fileName } = resolveAssetPath(this.modelName);
    const worldPos = this.position.clone();
    const loadVersion = this.loadVersion;

    if (this.options.onGround) {
      const ray = new BABYLON.Ray(
        new BABYLON.Vector3(worldPos.x, 100, worldPos.z),
        new BABYLON.Vector3(0, -1, 0),
        200,
      );
      const hit = this.scene.pickWithRay(ray, (mesh) => mesh.name === "ground");
      if (hit?.hit && hit.pickedPoint) {
        worldPos.y = hit.pickedPoint.y;
      } else {
        worldPos.y = 0;
      }
    }

    try {
      const instance = await this.assetLoader.instantiateAssetContainer(
        rootUrl,
        fileName,
        this.modelName,
      );
      if (loadVersion !== this.loadVersion || this.scene.isDisposed) {
        instance.entries.dispose();
        instance.release();
        return null;
      }
      this.instance = instance;
      this.animationGroups = instance.entries.animationGroups;
      const addedMeshes = Array.from(
        new Set(
          instance.entries.rootNodes.flatMap((node) => [
            ...(node instanceof BABYLON.AbstractMesh ? [node] : []),
            ...node.getChildMeshes(),
          ]),
        ),
      );

      if (!addedMeshes.length) {
        console.warn(`No meshes loaded from '${this.modelName}'`);
        this.unload();
        return { added: 0 };
      }

      this.addedMeshes = addedMeshes;

      addedMeshes.forEach((mesh) => {
        mesh.receiveShadows = false;
        mesh.isPickable = this.options.collidable;
        mesh.checkCollisions = this.options.collidable;
      });

      this.modelRoot = new BABYLON.TransformNode(`${this.modelName}_root`, this.scene);
      this.soundAnchor = new BABYLON.Mesh(`${this.modelName}_sound_anchor`, this.scene);
      this.soundAnchor.isPickable = false;
      this.soundAnchor.parent = this.modelRoot;

      instance.entries.rootNodes.forEach((node) => {
        node.parent = this.modelRoot;
      });

      const min = new BABYLON.Vector3(
        Number.POSITIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        Number.POSITIVE_INFINITY,
      );
      const max = new BABYLON.Vector3(
        Number.NEGATIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      );

      addedMeshes.forEach((mesh) => {
        if (!mesh.getBoundingInfo) return;
        const bounds = mesh.getBoundingInfo();
        min.copyFrom(BABYLON.Vector3.Minimize(min, bounds.boundingBox.minimumWorld));
        max.copyFrom(BABYLON.Vector3.Maximize(max, bounds.boundingBox.maximumWorld));
      });

      const center = min.add(max).scale(0.5);
      const size = max.subtract(min);
      const maxDim = Math.max(size.x, size.y, size.z) || 1;

      let targetScaling = new BABYLON.Vector3(1, 1, 1);
      if (this.options.scaleFactor) {
        targetScaling = new BABYLON.Vector3(
          this.options.scaleFactor,
          this.options.scaleFactor,
          this.options.scaleFactor,
        );
        this.modelRoot.scaling = this.options.fadeIn ? BABYLON.Vector3.Zero() : targetScaling;
      } else {
        const autoScale = this.options.targetSize / maxDim;
        targetScaling = new BABYLON.Vector3(autoScale, autoScale, autoScale);
        this.modelRoot.scaling = this.options.fadeIn ? BABYLON.Vector3.Zero() : targetScaling;
      }

      const lowestY = min.y;
      const raise = worldPos.y - lowestY;
      this.modelRoot.position = new BABYLON.Vector3(worldPos.x - center.x, raise, worldPos.z - center.z);
      this.modelRoot.rotation = this.rotation.clone();

      if (this.options.soundTitle) {
        const soundUrl = resolveAssetUrl(this.options.soundTitle) ?? this.options.soundTitle;
        this.attachSound(soundUrl, this.options.soundOptions);
      }

      if (this.options.fadeIn) {
        const fadeDuration = 600;
        let elapsed = 0;
        this.fadeObserver = this.scene.onBeforeRenderObservable.add(() => {
          elapsed += this.scene.getEngine().getDeltaTime();
          const progress = Math.min(elapsed / fadeDuration, 1);
          this.modelRoot!.scaling = BABYLON.Vector3.Lerp(BABYLON.Vector3.Zero(), targetScaling, progress);
          if (progress >= 1) {
            if (this.fadeObserver) this.scene.onBeforeRenderObservable.remove(this.fadeObserver);
            this.fadeObserver = null;
          }
        });
      }

      this.animationGroups.forEach((group) => group.start(true));
      this.isLoaded = true;

      console.log(`✓ Model '${this.modelName}' placed at`, worldPos);
      return { added: addedMeshes.length, min, max, center, modelRoot: this.modelRoot };
    } catch (error) {
      this.unload();
      console.error(`✗ Failed to place model '${this.modelName}'`, error);
      throw error;
    } finally {
      this.loadPromise = null;
    }
  }

  public attachSound(url: string, options: Partial<BABYLON.ISoundOptions> = {}) {
    if (!url || this.sound) return;

    const soundAnchor = this.soundAnchor ?? new BABYLON.Mesh(`${this.modelName}_sound_anchor`, this.scene);
    soundAnchor.parent = this.modelRoot ?? soundAnchor.parent ?? null;
    soundAnchor.isPickable = false;

    this.sound = new BABYLON.Sound(
      `${this.modelName}_sound`,
      url,
      this.scene,
      undefined,
      {
        loop: true,
        autoplay: false,
        spatialSound: true,
        maxDistance: 200,
        volume: 0.04,
        ...options,
      },
    );

    this.sound.attachToMesh(soundAnchor);

    if (typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive) {
      this.startSound();
    } else {
      this.bindToFirstInteraction();
    }
  }

  /** play() is a no-op until the buffer is decoded, so fall back to autoplay-on-load. */
  private startSound() {
    if (!this.sound) return;
    BABYLON.Engine.audioEngine?.unlock();
    if (this.sound.isReady()) {
      this.sound.play();
    } else {
      this.sound.autoplay = true;
    }
  }

  public bindToFirstInteraction(target: Window | HTMLElement = window) {
    this.interactionCleanup?.();
    const cleanup = () => {
      target.removeEventListener("pointerdown", handler, true);
      target.removeEventListener("keydown", handler, true);
      this.interactionCleanup = null;
    };
    const handler = () => {
      this.startSound();
      cleanup();
    };

    this.interactionCleanup = cleanup;
    target.addEventListener("pointerdown", handler, true);
    target.addEventListener("keydown", handler, true);
  }
}
