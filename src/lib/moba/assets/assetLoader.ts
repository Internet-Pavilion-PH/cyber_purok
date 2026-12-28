import * as BABYLON from "@babylonjs/core";
import worldAssetManifest from "./assetList.json";



export type AssetLoaderTask =
  | {
      kind: "mesh";
      name: string;
      rootUrl: string;
      fileName: string;
      extension?: string;
      onSuccess?: (task: BABYLON.MeshAssetTask) => void;
    }
  | {
      kind: "binary";
      name: string;
      url: string;
      onSuccess?: (task: BABYLON.BinaryFileAssetTask) => void;
    }
  | {
      kind: "texture";
      name: string;
      url: string;
      onSuccess?: (task: BABYLON.TextureAssetTask) => void;
    }
  | {
      kind: "cubeTexture";
      name: string;
      url: string;
      onSuccess?: (task: BABYLON.CubeTextureAssetTask) => void;
    };

export type AssetLoaderManifest = AssetLoaderTask[];

type ContainerLoad = {
  promise: Promise<BABYLON.AssetContainer>;
  references: number;
};

export class AssetLoader {
  private readonly scene: BABYLON.Scene;
  private readonly manager: BABYLON.AssetsManager;
  private readonly tasks: AssetLoaderTask[] = [];
  private readonly loadedAssets = new Map<string, unknown>();
  private readonly containerLoads = new Map<string, ContainerLoad>();
  private readonly containerLoadQueue: Array<() => void> = [];
  private activeContainerLoads = 0;
  private nextInstanceId = 0;

  constructor(scene: BABYLON.Scene, private readonly maxConcurrentContainerLoads = 1) {
    this.scene = scene;
    this.manager = new BABYLON.AssetsManager(scene);
  }

  public addMeshTask(task: Omit<Extract<AssetLoaderTask, { kind: "mesh" }>, "kind">) {
    this.tasks.push({ kind: "mesh", ...task });
    return this;
  }

  public addBinaryTask(task: Omit<Extract<AssetLoaderTask, { kind: "binary" }>, "kind">) {
    this.tasks.push({ kind: "binary", ...task });
    return this;
  }

  public addTextureTask(task: Omit<Extract<AssetLoaderTask, { kind: "texture" }>, "kind">) {
    this.tasks.push({ kind: "texture", ...task });
    return this;
  }

  public addCubeTextureTask(task: Omit<Extract<AssetLoaderTask, { kind: "cubeTexture" }>, "kind">) {
    this.tasks.push({ kind: "cubeTexture", ...task });
    return this;
  }

  public addManifest(manifest: AssetLoaderManifest) {
    this.tasks.push(...manifest);
    return this;
  }

  public async load(): Promise<Map<string, unknown>> {
    if (!this.tasks.length) {
      return this.loadedAssets;
    }

    for (const task of this.tasks) {
      switch (task.kind) {
        case "mesh": {
          const assetTask = this.manager.addMeshTask(task.name, [], task.rootUrl, task.fileName, task.extension);
          assetTask.onSuccess = (completedTask) => {
            this.loadedAssets.set(task.name, completedTask.loadedMeshes);
            task.onSuccess?.(completedTask);
          };
          assetTask.onError = (taskError, message, exception) => {
            console.error(`AssetLoader failed for mesh task '${task.name}'`, { message, exception, taskError });
          };
          break;
        }
        case "binary": {
          const assetTask = this.manager.addBinaryFileTask(task.name, task.url);
          assetTask.onSuccess = (completedTask) => {
            this.loadedAssets.set(task.name, completedTask.data);
            task.onSuccess?.(completedTask);
          };
          assetTask.onError = (taskError, message, exception) => {
            console.error(`AssetLoader failed for binary task '${task.name}'`, { message, exception, taskError });
          };
          break;
        }
        case "texture": {
          const assetTask = this.manager.addTextureTask(task.name, task.url);
          assetTask.onSuccess = (completedTask) => {
            this.loadedAssets.set(task.name, completedTask.texture);
            task.onSuccess?.(completedTask);
          };
          assetTask.onError = (taskError, message, exception) => {
            console.error(`AssetLoader failed for texture task '${task.name}'`, { message, exception, taskError });
          };
          break;
        }
        case "cubeTexture": {
          const assetTask = this.manager.addCubeTextureTask(task.name, task.url);
          assetTask.onSuccess = (completedTask) => {
            this.loadedAssets.set(task.name, completedTask.texture);
            task.onSuccess?.(completedTask);
          };
          assetTask.onError = (taskError, message, exception) => {
            console.error(`AssetLoader failed for cube texture task '${task.name}'`, { message, exception, taskError });
          };
          break;
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      this.manager.onFinish = () => {
        resolve();
      };
      this.manager.onTaskError = (task) => {
        reject(new Error(`AssetLoader task failed: ${task.name}`));
      };

      this.manager.load();
    });

    return this.loadedAssets;
  }

  public getLoadedAsset<T>(name: string): T | undefined {
    return this.loadedAssets.get(name) as T | undefined;
  }

  private loadAssetContainer(rootUrl: string, fileName: string): ContainerLoad {
    const key = `${rootUrl}|${fileName}`;
    const existingLoad = this.containerLoads.get(key);
    if (existingLoad) return existingLoad;

    const load: ContainerLoad = {
      references: 0,
      promise: this.runWithContainerSlot(() =>
        BABYLON.SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, this.scene),
      ).catch((error) => {
        if (this.containerLoads.get(key) === load) this.containerLoads.delete(key);
        throw error;
      }),
    };

    this.containerLoads.set(key, load);
    return load;
  }

  public async instantiateAssetContainer(
    rootUrl: string,
    fileName: string,
    name: string,
  ): Promise<{ entries: BABYLON.InstantiatedEntries; release: () => void }> {
    const key = `${rootUrl}|${fileName}`;
    const load = this.loadAssetContainer(rootUrl, fileName);
    load.references += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      load.references -= 1;
      if (load.references !== 0 || this.containerLoads.get(key) !== load) return;
      this.containerLoads.delete(key);
      void load.promise.then((container) => container.dispose(), () => {});
    };

    try {
      const container = await load.promise;
      const instanceId = this.nextInstanceId++;
      const entries = container.instantiateModelsToScene(
        (sourceName) => `${name}_${instanceId}_${sourceName}`,
        false,
      );
      return { entries, release };
    } catch (error) {
      release();
      throw error;
    }
  }

  public reset() {
    this.tasks.length = 0;
    this.loadedAssets.clear();
    this.containerLoads.forEach((load) => {
      void load.promise.then((container) => container.dispose()).catch(() => undefined);
    });
    this.containerLoads.clear();
    this.manager.reset();
  }

  private async runWithContainerSlot<T>(operation: () => Promise<T>): Promise<T> {
    await this.acquireContainerSlot();
    try {
      return await operation();
    } finally {
      this.releaseContainerSlot();
    }
  }

  private acquireContainerSlot(): Promise<void> {
    if (this.activeContainerLoads < this.maxConcurrentContainerLoads) {
      this.activeContainerLoads += 1;
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.containerLoadQueue.push(() => {
        resolve();
      });
    });
  }

  private releaseContainerSlot(): void {
    const next = this.containerLoadQueue.shift();
    if (next) {
      next();
      return;
    }

    this.activeContainerLoads = Math.max(0, this.activeContainerLoads - 1);
  }
}

const sceneAssetLoaders = new WeakMap<BABYLON.Scene, AssetLoader>();

export const createAssetLoader = (scene: BABYLON.Scene) => {
  const existingLoader = sceneAssetLoaders.get(scene);
  if (existingLoader) return existingLoader;

  const loader = new AssetLoader(scene);
  sceneAssetLoaders.set(scene, loader);
  return loader;
};
export const WORLD_MODEL_MANIFEST = worldAssetManifest as AssetLoaderManifest;

export function resolveAssetKey(assetName: string): AssetLoaderTask | undefined {
  const normalized = assetName.trim();
  if (!normalized) return undefined;

  const exactMatch = WORLD_MODEL_MANIFEST.find(
    (asset) => asset.name === normalized || (asset.kind === "mesh" && asset.fileName === normalized),
  );

  return exactMatch;
}

export function resolveAssetUrl(assetName: string): string | undefined {
  if (!assetName) return undefined;

  if (assetName.startsWith("http://") || assetName.startsWith("https://")) {
    return assetName;
  }

  const match = resolveAssetKey(assetName);
  if (!match) return undefined;

  if (match.kind === "binary" || match.kind === "texture" || match.kind === "cubeTexture") {
    return match.url;
  }

  return undefined;
}

export function resolveAssetPath(modelName: string): { rootUrl: string; fileName: string } {
  const normalized = modelName.trim().replace(/^\/+/, "");
  if (!normalized) {
    return { rootUrl: "/", fileName: "" };
  }

  if (modelName.startsWith("http://") || modelName.startsWith("https://")) {
    const lastSlash = modelName.lastIndexOf("/");
    return {
      rootUrl: modelName.substring(0, lastSlash + 1),
      fileName: modelName.substring(lastSlash + 1),
    };
  }

  const manifestMatch = WORLD_MODEL_MANIFEST.find(
    (asset) => asset.kind === "mesh" && (asset.name === normalized || asset.fileName === normalized),
  );
  if (manifestMatch && manifestMatch.kind === "mesh") {
    return {
      rootUrl: manifestMatch.rootUrl,
      fileName: manifestMatch.fileName,
    };
  }

  return {
    rootUrl: "/",
    fileName: normalized,
  };
}
