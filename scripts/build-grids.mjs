// Turns a big source GeoTIFF into one of the small bundled grids in data/
// (see server/lib/grid.js), at 0.1 degree (~11 km) - coarse, but these feed
// estimates, and a 3600x1800 grid gzips to a few MB a Vercel function can
// hold. Reads the source band by band through the same TIFF reader as the
// terrain route, so nothing here needs an image library.
//
//   node scripts/build-grids.mjs pop   data-src/GHS_POP_E2020_GLOBE_R2023A_4326_30ss_V1_0.tif
//   node scripts/build-grids.mjs atlas data-src/<Falchi World Atlas 2015>.tif
//
// pop: GHSL people per cell -> people per km² (sum over the 0.1° cell /
//      its area on the sphere). CC BY 4.0, European Commission JRC.
// atlas: artificial zenith sky brightness in mcd/m² (mean over the cell).
//      CC BY-NC 4.0, Falchi et al. 2016 (GFZ Data Services).
import fs from 'node:fs';
import { parseTiff, readWindow, NeedMoreBytes } from '../server/lib/tiff.js';
import { encodeGrid } from '../server/lib/grid.js';

const STEP = 0.1;
const W = 3600;
const H = 1800;

const KINDS = {
  pop: {
    mode: 'density',
    meta: {
      name: 'pop', unit: 'people/km²', source: 'GHS-POP R2023A, epoch 2020, 30 arcsec (European Commission JRC)',
      url: 'https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php', license: 'CC BY 4.0',
    },
  },
  atlas: {
    mode: 'mean',
    meta: {
      name: 'atlas', unit: 'mcd/m²', source: 'The New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)',
      url: 'https://doi.org/10.5880/GFZ.1.4.2016.001', license: 'CC BY-NC 4.0',
    },
  },
};

function fileSource(path) {
  const fd = fs.openSync(path, 'r');
  return {
    async read(offset, length) {
      const b = Buffer.alloc(length);
      fs.readSync(fd, b, 0, length, offset);
      return new Uint8Array(b.buffer, b.byteOffset, length);
    },
    close: () => fs.closeSync(fd),
  };
}

async function header(src) {
  let size = 1 << 20;
  for (;;) {
    try { return parseTiff(await src.read(0, size)); } catch (e) {
      if (e instanceof NeedMoreBytes) { size = Math.max(size * 2, e.needed); continue; }
      throw e;
    }
  }
}

const R = 6371.0088;
const rad = (d) => (d * Math.PI) / 180;
const cellArea = (northLat) => R * R * rad(STEP) * (Math.sin(rad(northLat)) - Math.sin(rad(northLat - STEP)));

export async function build(kind, file) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`unknown grid ${kind}`);
  const src = fileSource(file);
  const info = await header(src);
  const [, , , west, north] = info.tiepoint;
  const [sx, sy] = info.pixelScale;
  const per = Math.round(STEP / sx);
  if (Math.abs(per * sx - STEP) > 1e-9 || Math.abs(sx - sy) > 1e-12) throw new Error(`source pixel ${sx} does not divide ${STEP}°`);
  // Cells the source does not cover are no-data (NaN) for the atlas - a
  // sky outside it must not read as pristine - and zero people for pop.
  const out = new Float32Array(W * H).fill(spec.mode === 'density' ? 0 : NaN);
  const nodata = info.nodata;
  const cache = new Map();
  let band = -1;
  for (let row = 0; row < H; row++) {
    const lat = 90 - row * STEP;
    const y0 = Math.round((north - lat) / sy);
    if (y0 + per <= 0 || y0 >= info.height) continue;
    const tileRow = Math.floor(Math.max(0, y0) / info.tileHeight);
    if (tileRow !== band) { cache.clear(); band = tileRow; }
    const x0 = Math.round((-180 - west) / sx);
    const win = await readWindow(src, info, x0, y0, W * per, per, cache);
    const offX = win.x0 - x0;
    const offY = win.y0 - y0;
    for (let col = 0; col < W; col++) {
      let sum = 0;
      let n = 0;
      for (let dy = 0; dy < per; dy++) {
        const wy = dy - offY;
        if (wy < 0 || wy >= win.h) continue;
        for (let dx = 0; dx < per; dx++) {
          const wx = col * per + dx - offX;
          if (wx < 0 || wx >= win.w) continue;
          const v = win.data[wy * win.w + wx];
          if (!Number.isFinite(v) || v === nodata || v < 0) continue;
          sum += v;
          n++;
        }
      }
      out[row * W + col] = spec.mode === 'density' ? sum / cellArea(lat) : n ? sum / n : NaN;
    }
    if (row % 100 === 0) process.stdout.write(`\r${kind} row ${row}/${H}`);
  }
  src.close();
  const { header: h, body } = encodeGrid(out, { ...spec.meta, w: W, h: H, west: -180, north: 90, step: STEP, built: new Date().toISOString().slice(0, 10) });
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync(`data/${kind}.json`, JSON.stringify(h, null, 1));
  fs.writeFileSync(`data/${kind}.bin.gz`, body);
  console.log(`\n${kind}: data/${kind}.bin.gz ${(body.length / 1e6).toFixed(1)} MB`);
}

if (process.argv[1]?.endsWith('build-grids.mjs')) {
  const [kind, file] = process.argv.slice(2);
  if (!kind || !file) {
    console.error('usage: node scripts/build-grids.mjs pop|atlas <source.tif>');
    process.exit(1);
  }
  await build(kind, file);
}
