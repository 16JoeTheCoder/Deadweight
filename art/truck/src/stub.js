// Stands in for Babylon and the game's stage, so the game's own pickup.ts can be run for a reference model of the truck.
export const captured = [];
class Node { constructor(name) { this.name = name; this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.parent = null; } setEnabled() {} dispose() {} }
export class TransformNode extends Node {}
export class Mesh extends Node { createInstance(n) { const m = new Mesh(n); m.data = this.data; captured.push(m); return m; } }
export class VertexData { applyToMesh(m) { m.data = this; captured.push(m); } }
export class InstancedMesh {}
export class Quaternion { constructor(x = 0, y = 0, z = 0, w = 1) { Object.assign(this, { x, y, z, w }); } static Identity() { return new Quaternion(); }
  static RotationYawPitchRoll(a, b, c) { const s = Math.sin, k = Math.cos, hy = a / 2, hp = b / 2, hr = c / 2; return new Quaternion(k(hy) * s(hp) * k(hr) + s(hy) * k(hp) * s(hr), s(hy) * k(hp) * k(hr) - k(hy) * s(hp) * s(hr), k(hy) * k(hp) * s(hr) - s(hy) * s(hp) * k(hr), k(hy) * k(hp) * k(hr) + s(hy) * s(hp) * s(hr)); } }
export class StandardMaterial { dispose() {} }
export class Color3 { static Black() {} static White() {} }
export const toMesh = (name, scene, P, N, C, I) => { const m = new Mesh(name); m.data = { positions: P, normals: N, colors: C, indices: I }; captured.push(m); return m; };
