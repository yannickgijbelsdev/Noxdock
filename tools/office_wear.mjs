// Makes people/<id>_wear.webp, the small pictures of the clothes in the window "Your character" of the office: run `render` in the page
// of the office (it needs its people, light and shaders), with the room hidden. Returns data addresses by person.
export const render = async (w, THREE, Person, ids) => {
  const S = w.sim, { renderer } = w, out = {}, was = [];
  S.scene.children.forEach((o) => { was.push([o, o.visible]); o.visible = !!o.isLight; });
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 50), rt = [renderer.getSize(new THREE.Vector2()), renderer.getPixelRatio()], bg = S.scene.background;
  S.scene.background = new THREE.Color(0xdfe3e8);
  renderer.setPixelRatio(1); renderer.setSize(320, 320, false);
  for (const id of ids) {
    await S.lib.load(id);
    const p = new Person(S.lib, id, S.scene, S.R.probes);
    p.pos.set(12.3, 0, -5.3); p.setYaw(0.3); p.play('idle', { fade: 0 }); p.update(0.4);
    for (const v of p.ac) v.set(1.05, 1.03, 1);
    p.root.updateMatrixWorld(true);
    const y = p.B.Head.getWorldPosition(new THREE.Vector3()).y;
    cam.position.set(12.3, y * 0.66 + 0.15, -5.3 + 3.35); cam.lookAt(12.3, y * 0.66, -5.3);
    S.scene.children.forEach((o) => { if (!o.isLight && o !== p.root) o.visible = false; });
    renderer.setRenderTarget(null); renderer.render(S.scene, cam);
    const c = document.createElement('canvas'); c.width = c.height = 160;
    c.getContext('2d').drawImage(renderer.domElement, 0, 0, 160, 160);
    out[id] = c.toDataURL('image/webp', 0.85);
    p.root.removeFromParent();
  }
  for (const [o, v] of was) o.visible = v;
  S.scene.background = bg; renderer.setPixelRatio(rt[1]); renderer.setSize(rt[0].x, rt[0].y, false);
  return out;
};
