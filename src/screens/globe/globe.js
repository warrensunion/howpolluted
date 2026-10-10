// The spinning globe: one sphere wearing the inked map (scripts/build-globe.mjs),
// lit with one soft terminator so it reads as a drawing, not a planet
// render, and outlined by its own back faces pushed out in ink - the
// reference's every-shape-has-a-line rule. Rotation is two angles (yaw, then
// pitch) so north always stays up and "fly to a point" is just two targets.
import * as THREE from 'three';

const R = 1;
// FOV 30°: the whole globe fits from 1/sin(15°) ≈ 3.9; start a little back.
const MIN_DIST = 2.1;
const MAX_DIST = 7;

const toRad = (d) => (d * Math.PI) / 180;
const backOut = (t, s = 1.7) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);

// Local direction of a lat/lon on three's SphereGeometry (u = 0 at lon -180).
export function latLonToVec(lat, lon, r = R) {
  const phi = ((lon + 180) / 360) * Math.PI * 2;
  const theta = toRad(90 - lat);
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)).multiplyScalar(r);
}

const VERT = `
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// One soft terminator from a key light at the upper left, multiplied into
// the map; a thin paper rim on the lit edge.
const FRAG = `
uniform sampler2D map;
uniform vec3 lightDir;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vec3 base = texture2D(map, vUv).rgb;
  float l = dot(normalize(vNormal), normalize(lightDir));
  float shade = mix(0.8, 1.0, smoothstep(-0.35, 0.45, l));
  vec3 col = base * shade;
  float rim = pow(1.0 - max(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)), 0.0), 3.0);
  col = mix(col, vec3(0.945, 0.929, 0.898), rim * 0.25 * step(0.0, l));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function createGlobe(canvas, { texture, onPick, onHover, reducedMotion }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  let dist = 4.3;
  let distTarget = dist;

  const globe = new THREE.Group();
  scene.add(globe);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const geo = new THREE.SphereGeometry(R, 128, 96);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: texture }, lightDir: { value: new THREE.Vector3(-0.6, 0.7, 0.6) } },
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
  const earth = new THREE.Mesh(geo, mat);
  globe.add(earth);
  // Ink outline: the back faces of a slightly bigger sphere.
  const outline = new THREE.Mesh(new THREE.SphereGeometry(R * 1.012, 96, 64),
    new THREE.MeshBasicMaterial({ color: 0x2b2d3a, side: THREE.BackSide }));
  scene.add(outline);

  // The pin: an ink needle with a rose head, standing on the surface normal.
  const pin = new THREE.Group();
  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8), new THREE.MeshBasicMaterial({ color: 0x2b2d3a }));
  needle.position.y = 0.07;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 20, 14), new THREE.MeshBasicMaterial({ color: 0xa86a6a }));
  head.position.y = 0.145;
  const headLine = new THREE.Mesh(new THREE.SphereGeometry(0.031, 20, 14), new THREE.MeshBasicMaterial({ color: 0x2b2d3a, side: THREE.BackSide }));
  headLine.position.y = 0.145;
  pin.add(needle, headLine, head);
  pin.visible = false;
  globe.add(pin);

  // Rotation state: yaw about Y, then pitch about X (Euler 'XYZ' = Rx·Ry).
  let yaw = toRad(-20);
  let pitch = toRad(18);
  let vYaw = reducedMotion ? 0 : 0.0016;
  let vPitch = 0;
  let fly = null;
  let idle = !reducedMotion;
  let pinScale = 0;

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  // --- input: drag to spin (with inertia), wheel / pinch to zoom, click to pick
  const pointers = new Map();
  let downAt = null;
  let moved = 0;
  let pinch0 = 0;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function pickAt(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(earth)[0];
    if (!hit) return null;
    return { lat: hit.uv.y * 180 - 90, lon: hit.uv.x * 360 - 180 };
  }

  function onDown(e) {
    if (fly) return; // the camera is flying to a chosen point; let it land
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY }; moved = 0; }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch0 = Math.hypot(a.x - b.x, a.y - b.y) * dist;
    }
    idle = false;
    fly = null;
  }
  function onMove(e) {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      onHover?.(pickAt(e.clientX, e.clientY) ? 'earth' : null);
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) distTarget = Math.min(MAX_DIST, Math.max(MIN_DIST, pinch0 / d));
      moved += 99;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    const k = (0.0045 * (dist - R)) / 3.3;
    vYaw = dx * k;
    vPitch = dy * k;
    yaw += vYaw;
    pitch = Math.max(-1.3, Math.min(1.3, pitch + vPitch));
    onHover?.('drag');
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size === 0 && downAt && moved < 6) {
      const p = pickAt(e.clientX, e.clientY);
      if (p) onPick?.(p);
    }
    if (pointers.size === 0) downAt = null;
  }
  function onWheel(e) {
    e.preventDefault();
    distTarget = Math.min(MAX_DIST, Math.max(MIN_DIST, distTarget * Math.exp(e.deltaY * 0.0012)));
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('pointerleave', () => onHover?.(null));

  // --- loop
  let raf = 0;
  let last = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (fly) {
      const t = Math.min(1, (now - fly.t0) / fly.ms);
      const k = ease(t);
      yaw = fly.yaw0 + (fly.yaw1 - fly.yaw0) * k;
      pitch = fly.pitch0 + (fly.pitch1 - fly.pitch0) * k;
      dist = fly.d0 + (fly.d1 - fly.d0) * k;
      distTarget = dist;
      if (t >= 1) { const done = fly.done; fly = null; done?.(); }
    } else if (pointers.size === 0) {
      if (idle) vYaw += (0.0016 - vYaw) * 0.02;
      else { vYaw *= Math.pow(0.04, dt); vPitch *= Math.pow(0.04, dt); }
      yaw += vYaw;
      pitch = Math.max(-1.3, Math.min(1.3, pitch + vPitch));
      dist += (distTarget - dist) * Math.min(1, dt * 8);
    } else {
      dist += (distTarget - dist) * Math.min(1, dt * 8);
    }
    // The pin drops in on the same back-out curve as the loader's disc.
    if (pin.visible && pinScale < 1) pinScale = Math.min(1, pinScale + dt * (reducedMotion ? 99 : 2.2));
    pin.scale.setScalar(Math.max(0.001, backOut(pinScale)));
    globe.rotation.set(pitch, yaw, 0, 'XYZ');
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function setPin({ lat, lon }) {
    const v = latLonToVec(lat, lon);
    pin.position.copy(v);
    pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize());
    pin.visible = true;
    pinScale = 0;
  }

  // Turn the globe so the point faces the camera (north up), and dolly in.
  function flyTo({ lat, lon }, { ms = 1200, zoom = 2.6 } = {}) {
    const v = latLonToVec(lat, lon);
    let yaw1 = -Math.atan2(v.x, v.z);
    while (yaw1 - yaw > Math.PI) yaw1 -= Math.PI * 2;
    while (yaw1 - yaw < -Math.PI) yaw1 += Math.PI * 2;
    idle = false;
    vYaw = 0;
    vPitch = 0;
    return new Promise((resolve) => {
      fly = { t0: performance.now(), ms: reducedMotion ? 1 : ms, yaw0: yaw, yaw1, pitch0: pitch, pitch1: toRad(lat), d0: dist, d1: zoom, done: resolve };
    });
  }

  return {
    setPin,
    flyTo,
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      geo.dispose();
      mat.dispose();
      outline.geometry.dispose();
      outline.material.dispose();
      pin.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
