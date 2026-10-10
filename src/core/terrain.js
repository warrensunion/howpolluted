// WorldCover's eleven classes, and which of our three painted plates each one
// is shown on. Shared by the server (the read) and the browser (the words on
// screen), so the label a person sees is the class the server measured.
export const WORLDCOVER = {
  10: 'Tree cover',
  20: 'Shrubland',
  30: 'Grassland',
  40: 'Cropland',
  50: 'Built-up',
  60: 'Bare / sparse vegetation',
  70: 'Snow and ice',
  80: 'Permanent water',
  90: 'Herbaceous wetland',
  95: 'Mangroves',
  100: 'Moss and lichen',
};

// Only snow and the wet classes get their own plate; every other class is
// land. The screen always names the real class next to the plate it used.
export function plateFor(code) {
  if (code === 70) return 'snow';
  if (code === 80 || code === 90 || code === 95) return 'water';
  return 'land';
}

export const PLATE_NAMES = { land: 'land', snow: 'snow', water: 'water' };
