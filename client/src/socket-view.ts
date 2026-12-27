// The arm in the socket: baked off its owner as they stand, in their own paint, and laid against the gun with the hand on its grip.
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { LimbBit } from '@shared/contracts';
import type { TruckView } from '@shared/net';
import type { Soldier } from './soldier';
import type { Stage } from './stage';
import type { Trucks } from './trucks';

/** Where the hand holds the gun, in the gun's own metres. */
const GRIP = new Vector3(0, -0.01, -0.17);
const M = new Matrix(), G = new Matrix(), size = new Vector3(), at = new Vector3(), v = { x: 0, y: 0, z: 0 };

export class SocketView {
  private readonly arms = new Map<number, { owner: number; mesh: Mesh }>();
  private readonly stage: Stage;
  constructor(stage: Stage) { this.stage = stage; }
  update(trucks: readonly TruckView[], shown: Trucks, body: (id: number) => Soldier | undefined): void {
    for (const t of trucks) {
      const had = this.arms.get(t.id), owner = t.present && !t.dead ? t.socketOwner : -1;
      if (had && had.owner !== owner) { had.mesh.dispose(); this.arms.delete(t.id); }
      if (owner < 0) continue;
      const gun = shown.node(t.id, 'armsocket', 'gun'), of = this.arms.get(t.id) ? undefined : body(owner);
      if (of) this.arms.set(t.id, { owner, mesh: this.make(of) });
      const mesh = this.arms.get(t.id)?.mesh;
      shown.ownArm(t.id, !!mesh);
      if (!mesh) continue;
      mesh.setEnabled(!!gun);
      if (!gun) continue;
      Matrix.FromArrayToRef(gun.mats, gun.at, G);
      G.multiplyToRef(gun.root.computeWorldMatrix(true), M);
      M.decompose(size, mesh.rotationQuaternion!, at);
      Vector3.TransformCoordinatesToRef(GRIP, M, mesh.position);
    }
  }
  /** The hand comes to lie in the middle, the arm goes back from it, the elbow hangs down. */
  private make(b: Soldier): Mesh {
    const mesh = b.bake(LimbBit.ARM_R, this.stage), o = mesh.position, j = (n: string): Vector3 => { b.joint(n, v); return new Vector3(v.x - o.x, v.y - o.y, v.z - o.z); };
    this.stage.shadows.removeShadowCaster(mesh);
    const hand = j('hand_r'), along = hand.subtract(j('upperarm_r')).normalize(), bend = j('lowerarm_r').subtract(hand);
    const down = bend.subtract(along.scale(Vector3.Dot(bend, along)));
    if (down.length() < 0.01) down.set(-along.z, 0.2, along.x);
    const up = down.normalize().scale(-1), side = Vector3.Cross(up, along);
    // From the way it hangs on the body to the way it lies on the gun: the rows are the body's axes, so it is turned back by them.
    const turn = Matrix.FromValues(side.x, up.x, along.x, 0, side.y, up.y, along.y, 0, side.z, up.z, along.z, 0, 0, 0, 0, 1);
    mesh.position.setAll(0); mesh.rotationQuaternion = null;
    mesh.bakeTransformIntoVertices(Matrix.Translation(-hand.x, -hand.y, -hand.z).multiply(turn));
    mesh.rotationQuaternion = Quaternion.Identity();
    return mesh;
  }
  clear(): void { for (const a of this.arms.values()) a.mesh.dispose(); this.arms.clear(); }
}
