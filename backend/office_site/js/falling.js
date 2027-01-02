// Noxdock: snow and rain in the air outside. A box of flakes or drops moves with the camera, and is only drawn in front of the building
// (z > 0), so none of it falls inside.
import * as THREE from 'three';
const MANY = 5200,
  BOX = [44, 20, 30];
export class Falling {
  constructor(scene) {
    const g = new THREE.BufferGeometry(),
      at = new Float32Array(MANY * 3),
      own = new Float32Array(MANY);
    for (let i = 0; i < MANY; i++) {
      for (let k = 0; k < 3; k++) at[i * 3 + k] = Math.random() * BOX[k];
      own[i] = Math.random();
    }
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('own', new THREE.BufferAttribute(own, 1));
    this.u = { t: { value: 0 }, snow: { value: 0 }, rain: { value: 0 }, tall: { value: 800 }, light: { value: 1 }, box: { value: new THREE.Vector3(...BOX) } };
    this.o = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: this.u,
        vertexShader: `attribute float own; uniform float t,snow,rain,tall; uniform vec3 box; varying float a,wet;
        void main(){ float much=max(snow,rain); wet=step(own*(snow+rain),rain)*step(.001,rain); if(snow<=0.) wet=1.;
          vec3 mid=vec3(cameraPosition.x,cameraPosition.y+2.,max(cameraPosition.z,box.z*.5+.4)), p=position;
          p.y-=t*mix(.9+.7*own,9.+2.*own,wet); p.xz+=(1.-wet)*vec2(sin(t*.7+own*40.)*.5+t*.35,cos(t*.6+own*23.)*.4)+wet*vec2(t*.6,0.);
          p=mod(p-mid,box)+mid-box*.5; vec4 v=viewMatrix*vec4(p,1.); float d=max(-v.z,.1);
          a=step(fract(own*7.31),.25+.75*much)*step(.35,p.z)*step(-3.2,p.y)*smoothstep(.5,2.,d)*(1.-smoothstep(16.,26.,d));
          gl_Position=projectionMatrix*v; if(a<=0.) gl_Position=vec4(2.,2.,2.,1.);
          gl_PointSize=clamp(tall*projectionMatrix[1][1]*.5*mix(.028+.03*own,.34,wet)/d,1.5,wet>.5?90.:22.); }`,
        fragmentShader: `varying float a,wet; uniform float light; void main(){ vec2 q=gl_PointCoord-.5;
          float s=wet>.5?(1.-smoothstep(.006,.022,abs(q.x+q.y*.05)))*smoothstep(.5,.2,abs(q.y))*.3:smoothstep(.5,.15,length(q))*.9;
          if(s*a<.01) discard; gl_FragColor=vec4(mix(vec3(.95,.97,1.),vec3(.7,.76,.84),wet)*light,s*a); }`,
      }),
    );
    this.o.frustumCulled = false;
    this.o.renderOrder = 2.5; // after the sky, before the glass
    this.o.visible = false;
    scene.add(this.o);
  }
  update(t, sky, day, tall, outside) {
    this.o.visible = outside && (sky.snow > 0 || sky.rain > 0);
    if (!this.o.visible) return;
    this.u.t.value = t;
    this.u.snow.value = sky.snow;
    this.u.rain.value = sky.rain;
    this.u.tall.value = tall;
    this.u.light.value = 0.22 + 1.1 * day;
  }
}
