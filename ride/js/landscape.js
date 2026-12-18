// The races are played sideways (landscape). If the phone is held upright,
// the whole screen is turned 90° so it fills the phone lying on its side.
export function landscape(ui, renderer, cam, onSize) {
  const fit = () => {
    const W = innerWidth, H = innerHeight, rot = H > W;
    const w = rot ? H : W, h = rot ? W : H;
    ui.classList.toggle('rot', rot);
    ui.style.width = w + 'px'; ui.style.height = h + 'px';
    renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (onSize) onSize(w, h);
  };
  fit();
  addEventListener('resize', fit); addEventListener('orientationchange', fit);
  return () => { removeEventListener('resize', fit); removeEventListener('orientationchange', fit); };
}
