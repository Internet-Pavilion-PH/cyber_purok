import * as BABYLON from "@babylonjs/core";
import type { TanodState } from "../net/protocol";
import { getTerrainHeight } from "../world/terrainHeight";

class Creep {
    private readonly root: BABYLON.Mesh;
    private target: BABYLON.Vector3;
    private yaw: number;
    private disposed = false;
    private animationGroups: BABYLON.AnimationGroup[] = [];

    constructor(private readonly scene: BABYLON.Scene, state: TanodState) {
        this.root = new BABYLON.Mesh(`creep-${state.id}`, scene);
        this.root.isPickable = false;
        this.root.position.set(state.x, getTerrainHeight(state.x, state.z), state.z);
        this.root.rotation.y = state.yaw;
        this.target = this.root.position.clone();
        this.yaw = state.yaw;
        void this.load(state.leader);
    }

    private async load(leader: boolean): Promise<void> {
        const file = leader ? "Ate_Tanod.glb" : "Kuya_Tanod.glb";
        try {
            const result = await BABYLON.SceneLoader.ImportMeshAsync("", "/creeps/", file, this.scene);
            if (this.disposed || this.scene.isDisposed) {
                result.animationGroups.forEach((group) => group.dispose());
                result.meshes.forEach((mesh) => mesh.dispose());
                return;
            }
            if (!result.meshes[0]) throw new Error(`Creep model has no root mesh: ${file}`);
            result.meshes[0].parent = this.root;
            result.meshes[0].scaling.scaleInPlace(5);
            result.meshes.forEach((mesh) => { mesh.receiveShadows = true; });
            this.animationGroups = result.animationGroups;
            this.animationGroups.find((group) => group.name === "Walk")?.start(true);
        } catch (error) {
            console.error("Failed to load creep model", file, error);
        }
    }

    public sync(state: TanodState): void {
        this.target.set(state.x, getTerrainHeight(state.x, state.z), state.z);
        this.yaw = state.yaw;
    }

    public update(deltaSeconds: number): void {
        const amount = 1 - Math.exp(-12 * deltaSeconds);
        BABYLON.Vector3.LerpToRef(this.root.position, this.target, amount, this.root.position);
        const angle = Math.atan2(Math.sin(this.yaw - this.root.rotation.y), Math.cos(this.yaw - this.root.rotation.y));
        this.root.rotation.y += angle * amount;
    }

    public dispose(): void {
        this.disposed = true;
        this.animationGroups.forEach((group) => group.dispose());
        this.root.dispose();
    }
}

export class TanodDisplay {
    private readonly creeps = new Map<string, Creep>();
    private readonly observer: BABYLON.Observer<BABYLON.Scene>;

    constructor(private readonly scene: BABYLON.Scene) {
        this.observer = scene.onBeforeRenderObservable.add(() => {
            const deltaSeconds = scene.getEngine().getDeltaTime() / 1000;
            this.creeps.forEach((creep) => creep.update(deltaSeconds));
        });
    }

    public sync(states: readonly TanodState[]): void {
        const ids = new Set(states.map((state) => state.id));
        for (const [id, creep] of this.creeps) {
            if (!ids.has(id)) {
                creep.dispose();
                this.creeps.delete(id);
            }
        }
        for (const state of states) {
            const creep = this.creeps.get(state.id);
            if (creep) creep.sync(state);
            else this.creeps.set(state.id, new Creep(this.scene, state));
        }
    }

    public dispose(): void {
        this.sync([]);
        this.scene.onBeforeRenderObservable.remove(this.observer);
    }
}
