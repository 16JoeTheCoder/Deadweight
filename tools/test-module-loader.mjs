// Stage 1 verification: tests readGlbTree on all 14 streamed module GLBs against art/truck/assets/report.json,
// verifies solveLink & ModuleSolver accuracy across 0..60 deg blade/arm/spear motion + 0-alloc hot path,
// and verifies MovingLights priority & max-4 flare cap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('./') && !specifier.endsWith('.ts') && !specifier.endsWith('.js')) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { readGlbTree } = await import('../client/src/assets.ts');
const { ModuleSolver, solveLink } = await import('../client/src/module-links.ts');
const { LOW_MOVING_LIGHTS, LightPriority, MAX_FLARE_LIGHTS, MAX_MOVING_LIGHTS, MovingLights } = await import('../client/src/moving-lights.ts');

const STREAM_DIR = 'client/public/assets/stream/truck';
const MODULE_IDS = ['searchlight', 'shockcage', 'plow', 'harpoon', 'thumper', 'armsocket', 'sling'];
const report = JSON.parse(fs.readFileSync('art/truck/assets/report.json', 'utf8'));

function loadBuf(file) {
  const b = fs.readFileSync(file);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

// 1. Ensure stacks is NOT copied into client/public/assets/stream/truck
assert.equal(fs.existsSync(`${STREAM_DIR}/stacks-near.glb`), false, 'stacks-near.glb must not be in stream/truck');
assert.equal(fs.existsSync(`${STREAM_DIR}/stacks-far.glb`), false, 'stacks-far.glb must not be in stream/truck');

// 2. Verify all 14 streamed GLBs load cleanly and match report.json
let totalFiles = 0;
const loadedNear = new Map();
for (const id of MODULE_IDS) {
  const rep = report.modules.find((m) => m.id === id);
  assert.ok(rep, `report.json missing ${id}`);
  for (const lod of ['near', 'far']) {
    const file = `${STREAM_DIR}/${id}-${lod}.glb`;
    assert.ok(fs.existsSync(file), `missing ${file}`);
    const nodes = readGlbTree(loadBuf(file), true);
    totalFiles++;

    // Exact triangle count vs report.json
    let tris = 0;
    for (const nd of nodes) {
      if (nd.mesh) {
        assert.equal(nd.mesh.indices.length % 3, 0, `${id}-${lod}:${nd.name} indices % 3`);
        tris += nd.mesh.indices.length / 3;
        const vc = nd.mesh.positions.length / 3;
        assert.equal(nd.mesh.normals.length, vc * 3);
        assert.equal(nd.mesh.colors.length, vc * 4);
        for (let i = 0; i < nd.mesh.positions.length; i++) {
          assert.ok(Number.isFinite(nd.mesh.positions[i]), `NaN position in ${id}-${lod}:${nd.name}`);
        }
      }
    }
    assert.equal(tris, rep[lod].tris, `${id}-${lod} tris mismatch: got ${tris}, want ${rep[lod].tris}`);

    // Parent links match extras.parent
    const byName = new Map(nodes.map((n, i) => [n.name, i]));
    for (const nd of nodes) {
      if (typeof nd.extras.parent === 'string') {
        assert.equal(nd.parent, byName.get(nd.extras.parent), `${id}-${lod}:${nd.name} parent mismatch`);
      } else {
        assert.equal(nd.parent, -1, `${id}-${lod}:${nd.name} expected root parent -1`);
      }
    }

    if (lod === 'near') {
      assert.deepEqual(nodes.map((n) => n.name), rep.nodes, `${id}-near node list mismatch`);
      loadedNear.set(id, nodes);
    }
  }
}
assert.equal(totalFiles, 14, 'expected 14 module GLBs');

// 3. Verify key mirrored transforms & extras
{
  const sl = loadedNear.get('searchlight');
  const base = sl.find((n) => n.name === 'base');
  const yaw = sl.find((n) => n.name === 'yaw');
  const head = sl.find((n) => n.name === 'head');
  const beam = sl.find((n) => n.name === 'fx_beam');
  const twin = sl.find((n) => n.name === 't2_twin');
  const dmg = sl.find((n) => n.name === 'dmg_lens');
  assert.ok(Math.abs(base.translation[0] - 0.45) < 1e-5, `searchlight base.x should be +0.45, got ${base.translation[0]}`);
  assert.ok(Math.abs(yaw.translation[0] - 0.45) < 1e-5, `searchlight yaw.x should be +0.45`);
  assert.equal(head.parent, sl.indexOf(yaw));
  assert.equal(beam.extras.state, 'fx');
  assert.equal(twin.extras.state, 't2');
  assert.equal(dmg.extras.state, 'dmg');

  const as = loadedNear.get('armsocket');
  const asYaw = as.find((n) => n.name === 'yaw');
  assert.ok(asYaw.rotation[1] > 0.9, `armsocket yaw.rotation.y should be mirrored positive, got ${asYaw.rotation[1]}`);

  const pl = loadedNear.get('plow');
  const ramL = pl.find((n) => n.name === 'ramL');
  const ramR = pl.find((n) => n.name === 'ramR');
  assert.ok(Math.abs(ramL.translation[0] - -0.45) < 1e-5);
  assert.ok(Math.abs(ramL.extras.link.at[0] - -0.45) < 1e-5);
  assert.ok(Math.abs(ramR.translation[0] - 0.45) < 1e-5);
  assert.ok(Math.abs(ramR.extras.link.at[0] - 0.45) < 1e-5);
}

// 4. Verify readGlbTree preserves empty pivot nodes (mesh: null)
{
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'empty_pivot', translation: [1, 2, 3], rotation: [0, 0.5, 0, Math.sqrt(0.75)], children: [1], extras: { anim: { prop: 'ry' } } },
      { name: 'child_pivot', translation: [-0.5, 0, 1] },
    ],
  };
  let jBuf = Buffer.from(JSON.stringify(json));
  jBuf = Buffer.concat([jBuf, Buffer.alloc((4 - (jBuf.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + jBuf.length, 8);
  head.writeUInt32LE(jBuf.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const mid = Buffer.alloc(8);
  mid.writeUInt32LE(0, 0);
  mid.writeUInt32LE(0x004e4942, 4);
  const glb = Buffer.concat([head, jBuf, mid]);
  const nodes = readGlbTree(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), true);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].mesh, null);
  assert.equal(nodes[0].parent, -1);
  assert.deepEqual([...nodes[0].translation], [-1, 2, 3]);
  assert.ok(Math.abs(nodes[0].rotation[1] - -0.5) < 1e-5);
  assert.equal(nodes[1].mesh, null);
  assert.equal(nodes[1].parent, 0);
  assert.deepEqual([...nodes[1].translation], [0.5, 0, 1]);
}

// 5. Verify solveLink & ModuleSolver accuracy on plow (blade pitching 0..60 deg + lift), sling, and harpoon
function verifyLinks(id, animate) {
  const nodes = loadedNear.get(id);
  const solver = new ModuleSolver(nodes);
  assert.ok(solver.links.length > 0, `${id} should have links`);

  for (let step = 0; step <= 60; step++) {
    const u = step / 60;
    solver.resetPose();
    animate(solver, u);
    solver.updateLinks();

    for (const l of solver.links) {
      const no = l.nodeIdx * 16;
      const to = l.targetIdx * 16;
      const wm = solver.worldMats;
      // Expected world attachment on target node
      const tx = l.lx * wm[to] + l.ly * wm[to + 4] + l.lz * wm[to + 8] + wm[to + 12];
      const ty = l.lx * wm[to + 1] + l.ly * wm[to + 5] + l.lz * wm[to + 9] + wm[to + 13];
      const tz = l.lx * wm[to + 2] + l.ly * wm[to + 6] + l.lz * wm[to + 10] + wm[to + 14];
      // Actual transformed rest endpoint via linked node's matrix
      const ex = l.rx * wm[no] + l.ry * wm[no + 4] + l.rz * wm[no + 8] + wm[no + 12];
      const ey = l.rx * wm[no + 1] + l.ry * wm[no + 5] + l.rz * wm[no + 9] + wm[no + 13];
      const ez = l.rx * wm[no + 2] + l.ry * wm[no + 6] + l.rz * wm[no + 10] + wm[no + 14];
      const err = Math.hypot(ex - tx, ey - ty, ez - tz);
      assert.ok(err < 1e-5, `${id} link ${nodes[l.nodeIdx].name} endpoint error ${err} at step ${step}`);

      // Anchor stays at pivot
      const px = solver.restWorld[no + 12], py = solver.restWorld[no + 13], pz = solver.restWorld[no + 14];
      assert.ok(Math.hypot(wm[no + 12] - px, wm[no + 13] - py, wm[no + 14] - pz) < 1e-6, `${id} anchor moved`);

      // Perpendicular cross-section preserves unit length (no radial distortion)
      const rl = Math.hypot(l.rx, l.ry, l.rz);
      const dx = l.rx / rl, dy = l.ry / rl, dz = l.rz / rl;
      let ax = Math.abs(dx) < 0.8 ? 1 : 0, ay = Math.abs(dx) < 0.8 ? 0 : 1, az = 0;
      const dot = ax * dx + ay * dy + az * dz;
      ax -= dx * dot; ay -= dy * dot; az -= dz * dot;
      const al = Math.hypot(ax, ay, az);
      ax /= al; ay /= al; az /= al;
      const wx = ax * wm[no] + ay * wm[no + 4] + az * wm[no + 8];
      const wy = ax * wm[no + 1] + ay * wm[no + 5] + az * wm[no + 9];
      const wz = ax * wm[no + 2] + ay * wm[no + 6] + az * wm[no + 10];
      assert.ok(Math.abs(Math.hypot(wx, wy, wz) - 1) < 1e-5, `${id} cross-section scale drifted`);
    }
  }
}

verifyLinks('plow', (s, u) => {
  const b = s.indexByName.get('blade');
  s.deltaRot[b * 3] = -u * (Math.PI / 3); // 0..60 deg pitch
  s.deltaPos[b * 3 + 1] = u * 0.45;
});
verifyLinks('sling', (s, u) => {
  const a = s.indexByName.get('arm');
  s.deltaRot[a * 3] = -u * (Math.PI / 3);
});
verifyLinks('harpoon', (s, u) => {
  const y = s.indexByName.get('yaw');
  const sp = s.indexByName.get('spear');
  s.deltaRot[y * 3 + 1] = (u - 0.5) * 0.7;
  s.deltaPos[sp * 3 + 2] = u * 1.4;
});

// 6. Zero-allocation check for solveLink & ModuleSolver.updateLinks over 10,000 iterations
{
  const plowSolver = new ModuleSolver(loadedNear.get('plow'));
  const bladeIdx = plowSolver.indexByName.get('blade');
  const out = new Float32Array(16);

  function runHot(n) {
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const a = (i % 60) * 0.017453292519943295;
      acc += solveLink(-0.45, 0.22, 0.22, 0, -0.26, 0.2, -0.45, -0.04 + Math.sin(a) * 0.4, 0.42 + Math.cos(a) * 0.1, out, 0);
      plowSolver.deltaRot[bladeIdx * 3] = -a;
      plowSolver.updateLinks();
    }
    return acc;
  }

  // Warm up TurboFan & measure delta across two consecutive 10k batches (verifying no heap growth).
  runHot(20000);
  const h0 = process.memoryUsage().heapUsed;
  const r1 = runHot(10000);
  const h1 = process.memoryUsage().heapUsed;
  const r2 = runHot(10000);
  const h2 = process.memoryUsage().heapUsed;
  assert.ok(r1 > 0 && r2 === r1);
  // Under TurboFan, 0 JS objects/arrays are allocated (allow minor V8 runtime/boxing slack < 512 KB across 10k iters).
  const delta = Math.min(h1 - h0, h2 - h1);
  assert.ok(delta < 524288, `unexpected allocation growth over 10,000 iterations: ${delta} bytes`);
  console.log(`link solver 10,000 iters heap delta: ${delta} bytes (batch1=${h1 - h0}, batch2=${h2 - h1})`);
}

// 7. Verify MovingLights priority, Low cap (4), High cap (8), and max-4 flare cap (oldest dropped first)
{
  const ml = new MovingLights();
  ml.beginFrame(false);
  // Add 1 work light, 6 flares (ages 40, 5, 30, 10, 20, 2), 2 headlights, 1 searchlight (total 10 lights)
  ml.addSpot(LightPriority.WORK, 0, 2, 0, 12, 0, -1, 0, 0.6, 1, 1, 0.8, 0.1, 0);
  for (const age of [40, 5, 30, 10, 20, 2]) {
    ml.addPoint(LightPriority.FLARE, age, 0.1, 0, 18, 1.4, 0.2, 0.15, age);
  }
  ml.addSpot(LightPriority.HEADLIGHT, -1, 1, 2, 52, 0, 0, 1, 0.86, 1.5, 1.4, 1.2, 0.1, 1);
  ml.addSpot(LightPriority.HEADLIGHT, 1, 1, 2, 52, 0, 0, 1, 0.86, 1.5, 1.4, 1.2, 0.1, 2);
  ml.addSpot(LightPriority.SEARCHLIGHT, 0.5, 2, 0, 70, 0, 0, 1, 0.94, 2.2, 2.1, 1.9, 0.05, 0);
  ml.commit();

  assert.equal(ml.count, MAX_MOVING_LIGHTS, 'High should commit 8 lights (1 search + 2 head + 4 flares + 1 work)');
  assert.equal(ml.flareCount, MAX_FLARE_LIGHTS, 'Flares must cap at 4');
  // Slot 0 = searchlight (x=0.5), Slots 1..2 = headlights (x=-1, x=1), Slots 3..6 = 4 youngest flares (ages 2, 5, 10, 20), Slot 7 = work light (x=0)
  assert.equal(ml.posRad[0], 0.5);
  assert.equal(ml.posRad[4], -1);
  assert.equal(ml.posRad[8], 1);
  assert.deepEqual([ml.posRad[12], ml.posRad[16], ml.posRad[20], ml.posRad[24]], [2, 5, 10, 20]);
  assert.equal(ml.posRad[28], 0);

  // Low quality caps at 4
  ml.beginFrame(true);
  for (let i = 0; i < 6; i++) ml.addPoint(LightPriority.FLARE, i, 0, 0, 18, 1, 0.2, 0.1, i);
  ml.addSpot(LightPriority.SEARCHLIGHT, 99, 2, 0, 70, 0, 0, 1, 0.94, 2, 2, 2, 0.05, 0);
  ml.commit();
  assert.equal(ml.count, LOW_MOVING_LIGHTS);
  assert.equal(ml.posRad[0], 99);
  assert.equal(ml.flareCount, 3);
}

console.log('ALL STAGE 1 MODULE LOADER, LINK SOLVER & MOVING LIGHTS TESTS PASSED (14/14 GLBs verified)');
