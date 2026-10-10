// The five kinds of pollution, their names and which tag their number always
// carries. Shared by the detect screen (the picker) and the scene (the card).
export const TYPE_INFO = {
  litter: { name: 'Land litter', line: 'Trash on the ground', tag: 'Estimate' },
  water: { name: 'Water', line: 'Trash and spills in the water', tag: 'Estimate' },
  air: { name: 'Air', line: 'Smog and fine dust', tag: 'Modelled' },
  light: { name: 'Light', line: 'How bright the night sky is', tag: 'Modelled' },
  sound: { name: 'Sound', line: 'Traffic, rail and air noise', tag: 'Estimate' },
};

// Whether the painted plate is the place's own kind of ground (grassland on
// the meadow, snow on the snowfield, water on the water) or a stand-in.
export function plateIsExact(code, plate) {
  return (plate === 'land' && code === 30) || plate === 'snow' || (plate === 'water' && code === 80);
}
