// The night sky, by the numbers the Light scene draws. Sky brightness in
// mag/arcsec²: the natural zenith sky is 22.0 (Falchi et al. 2016), and the
// atlas ratio adds artificial light on top: B = 22.0 - 2.5 log10(1 + ratio).
// The faintest star the naked eye sees under a sky B is Schaefer's (1990)
// relation in Clark's form: NELM = 7.93 - 5 log10(10^(4.316 - B / 5) + 1).
export function skyBrightness(ratio) {
  return 22.0 - 2.5 * Math.log10(1 + Math.max(0, ratio));
}

export function limitingMagnitude(ratio) {
  const b = skyBrightness(ratio);
  return 7.93 - 5 * Math.log10(10 ** (4.316 - b / 5) + 1);
}
