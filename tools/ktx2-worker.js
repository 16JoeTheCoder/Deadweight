// Unpacks the surface textures in a worker. Bundled once into client/public/ktx2/decoder.js, so nothing is fetched from Babylon's own servers:
// in a folder with `npm install --ignore-scripts @babylonjs/ktx2decoder@<version of the core>`, run rolldown on a copy of this file with `--format iife`,
// and put msc_basis_transcoder.js and .wasm, uastc_bc7, uastc_astc, uastc_rgba8_unorm_v2 and zstddec from its wasm folder next to the result.
import { KTX2Decoder, LiteTranscoder_UASTC_ASTC, LiteTranscoder_UASTC_BC7, LiteTranscoder_UASTC_RGBA_UNORM, MSCTranscoder, ZSTDDecoder } from '@babylonjs/ktx2decoder';

const here = (f) => new URL(f, self.location.href).href;
MSCTranscoder.UseFromWorkerThread = true;
MSCTranscoder.JSModuleURL = here('msc_basis_transcoder.js'); MSCTranscoder.WasmModuleURL = here('msc_basis_transcoder.wasm');
LiteTranscoder_UASTC_ASTC.WasmModuleURL = here('uastc_astc.wasm'); LiteTranscoder_UASTC_BC7.WasmModuleURL = here('uastc_bc7.wasm');
LiteTranscoder_UASTC_RGBA_UNORM.WasmModuleURL = here('uastc_rgba8_unorm_v2.wasm'); ZSTDDecoder.WasmModuleURL = here('zstddec.wasm');
const decoder = new KTX2Decoder();
/** In: file addresses, what the graphics card can read, how many of the largest sizes to leave out. Out: one message per file, `i` its place in the list. */
self.onmessage = async ({ data: { files, caps, skip } }) => {
  const got = files.map((f) => fetch(f).then((r) => { if (!r.ok) throw new Error(`${r.status} ${f}`); return r.arrayBuffer(); }));
  got.forEach((g) => g.catch(() => {}));
  for (let i = 0; i < files.length; i++) {
    try {
      const d = await decoder.decode(new Uint8Array(await got[i]), caps, {});
      if (d.errors) throw new Error(d.errors);
      const mips = d.mipmaps.slice(skip).map((m) => ({ data: m.data.slice(), w: m.width, h: m.height }));
      self.postMessage({ i, format: d.transcodedFormat, mips }, mips.map((m) => m.data.buffer));
    } catch (e) { self.postMessage({ i, error: String(e) }); }
  }
};
