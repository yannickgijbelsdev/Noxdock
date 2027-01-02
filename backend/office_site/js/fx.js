// Effects on the finished picture, at full quality only: light shafts, reflections on tables and metal, motion blur.
// They use the depth and normals that the contact shadow pass (GTAOPass) has drawn already, so the room isn't drawn again.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const COMMON = `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInv;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec3 at(vec2 uv, float d){ vec4 p = uInv*vec4(vec3(uv,d)*2.-1.,1.); return p.xyz/p.w; }
`;
const mat = (uniforms, fragmentShader) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });

/** Light shafts and reflections. ao: the pass whose depth and normals are used. sun: the light whose shadow map cuts the shafts. */
export class LightPass extends Pass {
  constructor(camera, ao, sun) {
    super();
    Object.assign(this, { camera, ao, sun });
    this.needsSwap = true;
    this.haze = 1;
    this.mirror = 1;
    this.small = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const inv = { value: new THREE.Matrix4() },
      depth = { value: null };
    // sunlight on the dust in the air, at a third of the size: it's blurred afterwards
    this.march = mat(
      { tDepth: depth, uInv: inv, tSun: { value: null }, uSunM: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uL: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color() }, uT: { value: 0 } },
      `${COMMON} uniform sampler2D tSun; uniform mat4 uSunM; uniform vec3 uEye,uL,uCol; uniform float uT;
      float h3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
        return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){
        vec3 p=at(vUv,texture2D(tDepth,vUv).x), v=p-uEye; float len=length(v); v/=len;
        // only the part of the view that is inside the rooms
        vec3 s=mix(vec3(1e-4),v,step(1e-4,abs(v))), a=(vec3(0.,0.,-11.)-uEye)/s, b=(vec3(22.9,3.4,0.)-uEye)/s, lo=min(a,b), hi=max(a,b);
        float t0=max(max(max(lo.x,lo.y),lo.z),0.), t1=min(min(min(hi.x,hi.y),hi.z),min(len,16.));
        if (t1<=t0) { gl_FragColor=vec4(0.,0.,0.,len); return; }
        const int N=22; float dt=(t1-t0)/float(N), sum=0., j=ign(gl_FragCoord.xy);
        for (int i=0;i<N;i++){ vec3 q=uEye+v*(t0+dt*(float(i)+j)); vec3 c=(uSunM*vec4(q,1.)).xyz;
          sum+=step(c.z-.0012,texture2D(tSun,c.xy).r)*(.55+.9*n3(q*1.7+vec3(uT*.05,-uT*.03,uT*.04))); }
        float g=.62, c=dot(v,-uL), ph=(1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.6+.4;
        gl_FragColor=vec4(uCol*sum*dt*ph,len); }`,
    );
    this.blur = mat(
      { t: { value: null }, uD: { value: new THREE.Vector2() } },
      `varying vec2 vUv; uniform sampler2D t; uniform vec2 uD; void main(){ vec4 c=texture2D(t,vUv); vec3 s=c.rgb; float w=1.;
      for(int i=-4;i<=4;i++){ if(i==0) continue; vec4 q=texture2D(t,vUv+uD*float(i)); float k=exp(-float(i*i)*.09)*step(abs(q.a-c.a),.12+c.a*.06); s+=q.rgb*k; w+=k; } gl_FragColor=vec4(s/w,c.a); }`,
    );
    this.join = mat(
      { tDepth: depth, uInv: inv, tDiffuse: { value: null }, tNormal: { value: null }, tAir: { value: null }, uP: { value: new THREE.Matrix4() }, uPI: { value: new THREE.Matrix4() }, uMirror: { value: 1 }, uAir: { value: 1 }, tAO: { value: null }, uAO: { value: 0 } },
      `${COMMON} uniform sampler2D tDiffuse,tNormal,tAir,tAO; uniform mat4 uP,uPI; uniform float uMirror,uAir,uAO;
      vec3 vp(vec2 uv){ vec4 p=uPI*vec4(vec3(uv,texture2D(tDepth,uv).x)*2.-1.,1.); return p.xyz/p.w; }
      void main(){ vec4 c=texture2D(tDiffuse,vUv); vec3 col=c.rgb*mix(vec3(1.),texture2D(tAO,vUv).rgb,uAO); // the contact shadows
        // the room's materials leave in alpha how smooth they are, see core.js: up to .5 is polished, above is metal
        float g=1.-c.a;
        if (uMirror>.5 && g>.03) {
          float metal=step(.55,g), gl=mix(min(g/.5,1.),(g-.55)/.4,metal);
          vec3 P=vp(vUv), N=normalize(texture2D(tNormal,vUv).xyz*2.-1.), V=normalize(P), R=reflect(V,N);
          float cs=clamp(dot(-V,N),0.,1.), F=mix(.045,.55,metal); F+=(1.-F)*pow(1.-cs,5.); F*=gl*smoothstep(.0,.2,cs+.12);
          if (F>.01) {
            float j=ign(gl_FragCoord.xy), t=.006+.008*j, pt=0., hit=0.; vec2 u=vUv; vec3 q=P+N*.006;
            for(int i=0;i<28;i++){ vec3 r=q+R*t; vec4 k=uP*vec4(r,1.); if(k.w<=0.) break; u=k.xy/k.w*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.) break;
              float dz=vp(u).z-r.z; if(dz>0. && dz<.05+t*.14){ hit=1.; break; } pt=t; t=t*1.18+.009; }
            if(hit>.5){ float a=pt,b=t; for(int i=0;i<6;i++){ float m=(a+b)*.5; vec3 r=q+R*m; vec4 k=uP*vec4(r,1.); u=k.xy/k.w*.5+.5; if(vp(u).z>r.z) b=m; else a=m; }
              vec2 e=smoothstep(vec2(0.),vec2(.09),u)*smoothstep(vec2(0.),vec2(.09),1.-u);
              float far=1.-smoothstep(1.8,4.,b), sp=(1.-gl)*min(b,1.5)*.012+.0007; vec3 h=vec3(0.);
              for(int i=0;i<4;i++){ float an=(float(i)+j)*1.5708; h+=min(texture2D(tDiffuse,u+vec2(cos(an),sin(an))*sp).rgb,vec3(6.)); }
              col=mix(col,h*.25*mix(vec3(1.),col/max(max(col.r,max(col.g,col.b)),.001),metal*.7),clamp(F*e.x*e.y*far,0.,.9)); } } }
        col+=texture2D(tAir,vUv).rgb*uAir;
        gl_FragColor=vec4(col,1.); }`,
    );
    this.quad = new FullScreenQuad(this.march);
  }
  setSize(w, h) {
    for (const t of this.small) t.setSize(Math.ceil(w / 3), Math.ceil(h / 3));
  }
  draw(r, m, to) {
    this.quad.material = m;
    r.setRenderTarget(to);
    this.quad.render(r);
  }
  render(r, write, read) {
    const c = this.camera,
      m = this.march.uniforms,
      j = this.join.uniforms,
      s = this.sun,
      map = s.shadow.map?.depthTexture,
      [A, B] = this.small;
    m.tDepth.value = this.ao.depthTexture;
    m.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    const air = this.haze > 0 && map && s.intensity > 0.05;
    if (air) {
      m.tSun.value = map;
      m.uSunM.value.copy(s.shadow.matrix);
      m.uEye.value.copy(c.position);
      m.uL.value.copy(s.target.position).sub(s.position).normalize();
      m.uCol.value.copy(s.color).multiplyScalar(s.intensity * 0.0019 * this.haze);
      m.uT.value = this.time || 0;
      this.draw(r, this.march, A);
      for (const [f, t, x, y] of [[A, B, 1 / A.width, 0], [B, A, 0, 1 / A.height]]) {
        this.blur.uniforms.t.value = f.texture;
        this.blur.uniforms.uD.value.set(x, y);
        this.draw(r, this.blur, t);
      }
    }
    j.uAir.value = air ? 1 : 0;
    j.uMirror.value = this.mirror;
    j.tAir.value = A.texture;
    j.tDiffuse.value = read.texture;
    j.tNormal.value = this.ao.normalTexture;
    j.tAO.value = this.ao.gtaoMap;
    j.uAO.value = this.ao.blendIntensity;
    j.uP.value.copy(c.projectionMatrix);
    j.uPI.value.copy(c.projectionMatrixInverse);
    this.draw(r, this.join, this.renderToScreen ? null : write);
  }
}

/** Blur while the camera moves, as long as a film camera's shutter is open. Still pictures stay sharp. */
export class MotionPass extends Pass {
  constructor(camera, ao) {
    super();
    Object.assign(this, { camera, ao });
    this.last = new THREE.Matrix4();
    this.now = new THREE.Matrix4();
    this.mat = mat(
      { tDepth: { value: null }, tDiffuse: { value: null }, uInv: { value: new THREE.Matrix4() }, uLast: { value: this.last }, uK: { value: 0.4 } },
      `${COMMON} uniform sampler2D tDiffuse; uniform mat4 uLast; uniform float uK;
      void main(){ vec4 q=uLast*vec4(at(vUv,texture2D(tDepth,vUv).x),1.); vec2 v=(vUv-(q.xy/q.w*.5+.5))*uK; float l=length(v); v*=min(1.,.011/max(l,1e-5));
        if(l<.0004){ gl_FragColor=texture2D(tDiffuse,vUv); return; }
        vec3 s=vec3(0.); float j=ign(gl_FragCoord.xy)-.5; for(int i=0;i<9;i++) s+=texture2D(tDiffuse,vUv+v*((float(i)+j)/8.-.5)).rgb; gl_FragColor=vec4(s/9.,1.); }`,
    );
    this.quad = new FullScreenQuad(this.mat);
  }
  /** Before each frame: is the camera moving enough to blur? A cut to another place isn't movement. */
  check(dt, on) {
    const c = this.camera;
    c.updateMatrixWorld();
    this.now.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse.copy(c.matrixWorld).invert());
    this.moved = this.p ? this.p.distanceTo(c.position) + this.q.angleTo(c.quaternion) : 9;
    this.enabled = on && this.moved > 0.0012 && this.moved < 0.6;
    (this.p ??= new THREE.Vector3()).copy(c.position);
    (this.q ??= new THREE.Quaternion()).copy(c.quaternion);
    this.mat.uniforms.uK.value = Math.min(1, 0.0083 / Math.max(dt, 0.004));
    if (!this.enabled) this.last.copy(this.now);
  }
  render(r, write, read) {
    const u = this.mat.uniforms,
      c = this.camera;
    u.tDepth.value = this.ao.depthTexture;
    u.tDiffuse.value = read.texture;
    u.uInv.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
    r.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(r);
    this.last.copy(this.now);
  }
}
