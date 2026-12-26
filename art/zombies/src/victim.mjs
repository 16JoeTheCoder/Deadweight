// The game's robot mesh in its rest pose, for scale under the pin and bite.
import fs from 'node:fs';
import { REPO } from './rig.mjs';
const f = fs.readFileSync(`${REPO}/client/public/assets/body/soldiers.glb`), n = f.readUInt32LE(12), j = JSON.parse(f.subarray(20, 20 + n));
j.nodes = [{ name: 'operator', mesh: 0 }]; j.meshes = [j.meshes[0]]; delete j.skins; j.scenes = [{ nodes: [0] }]; j.scene = 0;
const p = j.meshes[0].primitives[0]; delete p.attributes.JOINTS_0; delete p.attributes.WEIGHTS_0;
let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]);
const bin = f.subarray(20 + n), h = Buffer.from(f.subarray(0, 20)); h.writeUInt32LE(20 + t.length + bin.length, 8); h.writeUInt32LE(t.length, 12);
fs.writeFileSync(new URL('../assets/victim.glb', import.meta.url).pathname, Buffer.concat([h, t, bin]));
