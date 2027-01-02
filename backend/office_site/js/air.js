// What floats in the air: steam over hot coffee, smoke from the soldering iron, running water, dust in the sunlight.
import * as THREE from 'three';
const N = 260,
  DUST = 620,
  R = Math.random,
  V = new THREE.Vector3();
const VIEW = 'uniform float uH; float px(float m, float z){ return m*uH*projectionMatrix[1][1]*.5/max(.05,z); }';

export class Air {
  /** probes: the stored light, so that steam in a dark corner is dark. sun: the light whose shadows hide the dust. */
  constructor(scene, probes, sun) {
    this.probes = probes;
    this.sun = sun;
    this.p = Array.from({ length: N }, () => ({ life: 0 }));
    this.next = 0;
    this.owed = new Map();
    this.six = Array.from({ length: 6 }, () => new THREE.Vector3());
    const g = (this.g = new THREE.BufferGeometry());
    for (const [n, k] of [['position', 3], ['aS', 4], ['aC', 3]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(N * k), k).setUsage(THREE.DynamicDrawUsage));
    this.h = { value: 800 };
    this.puffs = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uH: this.h },
        vertexShader: `${VIEW} attribute vec4 aS; attribute vec3 aC; varying vec4 vS; varying vec3 vC;
          void main(){ vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; vS=aS; vC=aC; gl_PointSize=aS.y>0.?min(px(aS.x,-p.z),420.):0.; vS.y*=smoothstep(.12,.5,-p.z); }`,
        // torn edges, different for every puff and changing slowly
        fragmentShader: `varying vec4 vS; varying vec3 vC; float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
          float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
          void main(){ vec2 u=gl_PointCoord*2.-1.; float r=length(u); if(r>1.||vS.y<=0.) discard;
            if(vS.w>.5){ gl_FragColor=vec4(vC,vS.y*smoothstep(1.,.5,r)); return; }
            vec2 q=u*1.5+vec2(vS.z*17.,vS.z*31.); float f=n(q)*.6+n(q*2.3+4.)*.4; float a=vS.y*pow(1.-r,1.4)*smoothstep(.22,.72,f+.22*(1.-r)); if(a<.002) discard; gl_FragColor=vec4(vC,a); }`,
      }),
    );
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 4;
    // dust: moved and lit on the graphics card
    const d = new THREE.BufferGeometry(),
      a = new Float32Array(DUST * 3),
      s = new Float32Array(DUST);
    for (let i = 0; i < DUST; i++) {
      a.set([0.3 + R() * 22.3, 0.15 + R() * 2.6, -(0.25 + R() * R() * 8)], i * 3);
      s[i] = R();
    }
    d.setAttribute('position', new THREE.BufferAttribute(a, 3));
    d.setAttribute('aR', new THREE.BufferAttribute(s, 1));
    this.dust = new THREE.Points(
      d,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uH: this.h, uT: { value: 0 }, tSun: { value: null }, uSunM: { value: new THREE.Matrix4() }, uC: { value: new THREE.Color() } },
        vertexShader: `${VIEW} attribute float aR; uniform float uT; uniform sampler2D tSun; uniform mat4 uSunM; varying float vA;
          void main(){ float a=aR*61.; vec3 q=position+vec3(sin(uT*.11+a)*.3+sin(uT*.31+a*3.)*.05, sin(uT*.09+a*1.7)*.16+sin(uT*.4+a*5.)*.03, cos(uT*.1+a*2.3)*.25);
            vec4 p=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*p; vec3 c=(uSunM*vec4(q,1.)).xyz;
            float lit=step(c.z-.0012,texture2D(tSun,c.xy).r)*step(q.z,-.05), s=px(.0032+.0035*fract(aR*7.),-p.z); gl_PointSize=max(s,1.4);
            vA=lit*min(1.,s*s/2.)*(.45+.55*sin(uT*(.5+aR)+a*9.))*smoothstep(.3,.8,-p.z)*smoothstep(9.,4.,-p.z); }`,
        fragmentShader: 'uniform vec3 uC; varying float vA; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(uC*max(0.,vA)*smoothstep(1.,.2,r),1.); }',
      }),
    );
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 4;
    this.water = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0078, 0.0056, 1, 12, 1, true).translate(0, -0.5, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uT: { value: 0 }, uL: { value: new THREE.Color() } },
        vertexShader: 'varying vec3 n,w; varying float y; void main(){ y=position.y; n=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*p; }',
        fragmentShader: `varying vec3 n,w; varying float y; uniform float uT; uniform vec3 uL; void main(){ float c=abs(dot(normalize(n),normalize(w))); float s=.5+.5*sin(y*16.+uT*30.+n.x*2.);
          gl_FragColor=vec4(uL*mix(2.6,.35,smoothstep(.1,.75,1.-c))+uL*pow(s,5.)*1.2,.3+.6*smoothstep(.2,.8,1.-c)+.3*pow(s,5.)); }`,
      }),
    );
    this.water.visible = false;
    this.water.renderOrder = 4;
    this.all = [this.puffs, this.dust, this.water];
    scene.add(...this.all);
  }
  /** How bright the stored light is at a point. */
  light(p) {
    this.probes.sample(p.x, p.y, p.z, this.six);
    const c = new THREE.Vector3();
    for (const q of this.six) c.addScaledVector(q, 1 / 6);
    return c;
  }
  add(o) {
    Object.assign(this.p[(this.next = (this.next + 1) % N)], { w: 0, seed: R(), age: 0, drag: 0.6, lift: 0, pull: null, grow: 0, ...o });
  }
  /** Calls make() so often a second, whatever the frame rate. */
  rate(key, n, dt, make) {
    let k = (this.owed.get(key) ?? R()) + n * Math.min(dt, 0.1);
    for (; k >= 1; k--) make();
    this.owed.set(key, k);
  }
  /** cups: [{ p, hot }], pour: hot coffee running, iron: tip of the iron, pull: mouth of the extraction arm, tap: { p, len } */
  update(dt, eye, { cups = [], pour, iron, pull, tap } = {}) {
    this.t = (this.t || 0) + dt;
    const near = (p, r = 6) => p.distanceTo(eye) < r;
    const steam = (key, p, n, k) =>
      near(p) &&
      this.rate(key, n, dt, () =>
        this.add({
          pos: new THREE.Vector3(p.x + (R() - 0.5) * 0.045, p.y, p.z + (R() - 0.5) * 0.045),
          v: new THREE.Vector3((R() - 0.5) * 0.014, 0.055 + R() * 0.045, (R() - 0.5) * 0.014),
          life: 1.5 + R() * 1.1,
          size: 0.045,
          grow: 0.055,
          a: 0.36 * k,
          c: this.light(p).multiplyScalar(0.85),
        }),
      );
    cups.forEach((c, i) => c.hot > 0.02 && steam('cup' + i, c.p, 9, c.hot));
    if (pour) steam('pour', pour, 14, 1);
    if (iron && near(iron))
      this.rate('iron', 26, dt, () =>
        this.add({
          pos: iron.clone().add(V.set((R() - 0.5) * 0.004, 0.003, (R() - 0.5) * 0.004)),
          v: new THREE.Vector3((R() - 0.5) * 0.02, 0.09 + R() * 0.04, (R() - 0.5) * 0.02),
          life: 1.7 + R() * 0.7,
          size: 0.014,
          grow: 0.05,
          a: 0.6,
          pull,
          c: this.light(iron).multiply(V.set(0.62, 0.7, 0.82)),
        }),
      );
    this.water.visible = !!tap;
    if (tap) {
      const l = this.light(tap.p);
      this.water.position.copy(tap.p);
      this.water.scale.set(1, tap.len, 1);
      this.water.material.uniforms.uT.value = this.t;
      this.water.material.uniforms.uL.value.setRGB(l.x, l.y, l.z);
      if (near(tap.p))
        this.rate('drop', 70, dt, () => {
          const w = R() * 6.28,
            s = 0.12 + R() * 0.3;
          this.add({ pos: tap.p.clone().setY(tap.p.y - tap.len), v: new THREE.Vector3(Math.cos(w) * s, 0.25 + R() * 0.45, Math.sin(w) * s), life: 0.22 + R() * 0.12, size: 0.0035, lift: -6, drag: 0, a: 0.75, w: 1, c: l.clone().multiplyScalar(1.6) });
        });
    }
    const [P, S, C] = ['position', 'aS', 'aC'].map((k) => this.g.attributes[k]);
    let live = 0;
    this.p.forEach((q, i) => {
      if (!(q.life > 0) || (q.age += dt) > q.life) {
        q.life = 0;
        S.setXYZW(i, 0, 0, 0, 0);
        return;
      }
      live++;
      const u = q.age / q.life;
      if (!q.w) {
        // slow turns of the air, the same for neighbours, so that wisps hold together
        const k = this.t * 0.7;
        q.v.x += (Math.sin(q.pos.y * 19 + k * 2.1 + q.pos.z * 3) * 0.05 + (q.seed - 0.5) * 0.03) * dt;
        q.v.z += (Math.cos(q.pos.y * 16 - k * 1.7 + q.pos.x * 3) * 0.05) * dt;
      }
      if (q.pull) {
        V.copy(q.pull).sub(q.pos);
        const d = V.length();
        q.v.addScaledVector(V, (dt * Math.min(1.6, 0.05 / (d * d + 0.01))) / Math.max(d, 0.03));
        if (d < 0.05) q.age = Math.max(q.age, q.life * 0.9);
      }
      q.v.y += q.lift * dt;
      q.v.multiplyScalar(Math.exp(-q.drag * dt * 0.5));
      q.pos.addScaledVector(q.v, dt);
      P.setXYZ(i, q.pos.x, q.pos.y, q.pos.z);
      S.setXYZW(i, q.size + q.grow * q.age, q.a * Math.min(1, u * 7) * (1 - u) ** (q.w ? 0.3 : 1.2), q.seed + q.age * 0.05, q.w);
      C.setXYZ(i, q.c.x, q.c.y, q.c.z);
    });
    P.needsUpdate = S.needsUpdate = C.needsUpdate = true;
    this.puffs.visible = live > 0;
    const m = this.sun.shadow.map?.depthTexture,
      U = this.dust.material.uniforms;
    this.dust.visible = !!m && this.sun.intensity > 0.3 && this.fine !== false;
    U.tSun.value = m;
    U.uSunM.value.copy(this.sun.shadow.matrix);
    U.uT.value = this.t;
    U.uC.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.28);
  }
}
