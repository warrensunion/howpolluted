# Bundled grids

Read only by the server (`server/lib/grid.js`); never sent to browsers.
Format: `<name>.json` header + `<name>.bin.gz` (log1p-scaled uint16, 0.1°,
3600x1800, north to south). Rebuild with `scripts/build-grids.mjs`.

## pop - population density (people/km²)

- Source: GHS-POP R2023A, epoch 2020, 30 arcsec, WGS84
  (European Commission, Joint Research Centre).
  https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php
- File: `GHS_POP_E2020_GLOBE_R2023A_4326_30ss_V1_0.zip` from
  https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/GHS_POP_E2020_GLOBE_R2023A_4326_30ss/V1-0/
  (482 MB, downloaded 2026-10-10; a float64 LZW BigTIFF).
- Licence: CC BY 4.0. Attribution shown on every estimate card.
- Built: `node scripts/build-grids.mjs pop data-src/GHS_POP_E2020_GLOBE_R2023A_4326_30ss_V1_0.tif`
  (sum per 0.1° cell / the cell's area on the sphere; ~14 min).

## atlas - artificial night sky brightness (mcd/m²) - NOT BUILT YET

- Source: Falchi et al. 2016, The New World Atlas of Artificial Night Sky
  Brightness, GFZ Data Services, https://doi.org/10.5880/GFZ.1.4.2016.001
- Access: by request form on the GFZ landing page (Warren requests it).
- Licence: CC BY-NC 4.0.
- Build, once the GeoTIFF is in data-src/: `node scripts/build-grids.mjs atlas data-src/<file>.tif`
  Until then /api/light answers 503 not-available and the card says so.
