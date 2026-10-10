// Pointer parallax for stacked painted layers: each layer moves by its own
// depth (px at the screen edge) opposite the pointer, eased per frame, so the
// flat plates read as depth - the reference's mouse-steered camera, in 2D.
// Callers skip it under reduced motion.
export function parallax(host, layers) {
  let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
  const onMove = (e) => {
    tx = (e.clientX / innerWidth) * 2 - 1;
    ty = (e.clientY / innerHeight) * 2 - 1;
  };
  addEventListener('pointermove', onMove, { passive: true });
  const tick = () => {
    x += (tx - x) * 0.06;
    y += (ty - y) * 0.06;
    for (const [el, depth] of layers) el.style.translate = `${(-x * depth).toFixed(2)}px ${(-y * depth * 0.5).toFixed(2)}px`;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return {
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
    },
  };
}
