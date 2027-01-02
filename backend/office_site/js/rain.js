// Rain on the windows. A drop is a small lens: it shows the view outside upside down, bright at the bottom and dark at its rim.
// Most drops sit still and grow as rain lands on them, then go. Now and then one runs down in fits and starts: it leaves a thin
// line of water that breaks into small beads, and it takes the drops in its way with it, so its track stays clear for a while.
// Everything is measured in metres on the glass, so drops have their true size from near and far. From far, drops smaller than
// a pixel still darken and mottle the glass a little, the way a rainy window looks from across a room.
// fine: 1 at Full with "Drops on the windows" on. Below that the drops are shaded from the wet glass around them, which saves
// a second look outside, and running drops don't take the beads with them.
export const RAIN = `
      uniform float rain,time,day,fine; uniform samplerCube outT;
      float rh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      vec2 rh2(vec2 p){ return vec2(rh(p),rh(p+57.31)); }
      float rn2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(rh(i),rh(i+vec2(1,0)),f.x),mix(rh(i+vec2(0,1)),rh(i+vec2(1,1)),f.x),f.y); }
      // what is outside in one direction: a small picture all around, taken in front of the building (main.js). lod: how blurred
      vec3 street(vec3 at, vec3 d, float lod){ return min(textureLod(outT,d,max(lod-1.2,0.)).rgb,vec3(5.)); }
      // o: where on the drop (xy, -1 to 1, y up) and how much of the drop covers this point (z). A drop smaller than a pixel covers less
      void put(inout vec3 o, vec2 q, float r, float px){ float l=length(q)/r; if(l<1.3){ float e=min(px/r,.6), m=(1.-smoothstep(1.-e,1.+e*.5,l))*min(1.,r/px); if(m>o.z) o=vec3(q/r,m); } }
      float way(float y, float s){ return sin(y*3.1+s*6.3)*.012+sin(y*8.7+s*17.)*.005+sin(y*23.+s*31.)*.0018+sin(y*61.+s*43.)*.0007; }
      // the running drop of one column: x across from its path, f above its head, its radius, the length of its track. z<0: none this time
      vec4 runner(vec2 p, float wide, float seed, out float r){
        float id=floor(p.x/wide), s=rh(vec2(id,seed)), v=.035+.1*rh(vec2(id,seed+3.)), w=.5+s*.8, len=1.1+1.7*rh(vec2(id,seed+5.));
        float y=p.y+v*(time+.93*sin(time*w+s*6.3)/w)+s*9.; float cy=floor(y/len), f=y-cy*len-.1, e=rh(vec2(id,cy+seed));
        r=.0034+.0052*rh(vec2(cy,id+seed));
        return vec4(p.x-(id+.5+(e-.3)*.55)*wide-way(p.y,s+e), f, e>.6?-1.:e, len); }
      // how fresh the clear track of a running drop is here
      float wake(vec2 p, float wide, float seed){ float r; vec4 k=runner(p,wide,seed,r); if(k.z<0.) return 0.;
        return smoothstep(0.,.015,k.y)*(1.-smoothstep(.2,k.w-.3,k.y))*(1.-smoothstep(r*.7,r*1.25,abs(k.x))); }
      // returns how much of the film is wiped away here
      float runs(inout vec3 o, vec2 p, float wide, float px, float seed){ float r; vec4 k=runner(p,wide,seed,r); if(k.z<0.) return 0.;
        float x=k.x, f=k.y, e=k.z, len=k.w;
        // the drop, longer behind than in front
        put(o,vec2(x*(1.+.5*clamp(f/r*.4,0.,1.)),f*(f>0.?.42:.95)),r,px);
        // right behind it a thin line of water, narrower further up, which then breaks into small beads
        float rw=r*(.6-.36*smoothstep(0.,len*.3,f)), line=step(0.,f)*(1.-smoothstep(len*.1,len*.3,f));
        if(line>0.){ float m=(1.-smoothstep(rw-min(px,rw*.5),rw+px*.5,abs(x)))*line*min(1.,rw*2./px); if(m>o.z) o=vec3(x/max(rw,1e-5)*.85,.12,m); }
        float c=.011+.009*e, j=floor(f/c), b=rh(vec2(j,floor(p.x/wide)+e*7.)), old=1.-smoothstep(.15,len-.35,f);
        if(b>.35&&f>len*.16){ put(o,vec2(x-(b-.67)*.0035,(fract(f/c)-.5-(b-.67)*.3)*c*.85),(.0007+.0019*(b-.35))*(.45+.55*old)*1.4,px); }
        return smoothstep(0.,.02,f)*old*(1.-smoothstep(r*.55,r*1.05+px,abs(x))); }
      // beads of one size. much: how many places have one. hid: what drops too small to see add to the glass
      void beads(inout vec3 o, inout float hid, vec2 p, vec2 off, float cell, float much, float px, float seed){
        float fade=smoothstep(.55,.2,px/cell*2.2); hid+=(1.-fade)*much*.22; if(fade<=0.) return;
        mat2 T=mat2(cos(seed),sin(seed),-sin(seed),cos(seed)); vec2 g=T*(p+off)/cell,i=floor(g); // each layer turned another way, so that no rows show
        vec2 a=rh2(i+seed); float s=rh(i+seed+11.7); if(s>much) return;
        // it grows as rain lands on it, then goes at once: it ran off or joined another
        float k=time*(.012+.02*a.x)+a.y*7., age=fract(k); vec2 b=rh2(i+seed+floor(k)*3.1);
        float z=.1+.24*b.x*b.x, r=cell*z*(.45+.55*sqrt(age))*smoothstep(0.,.012,age)*(1.-smoothstep(.93,1.,age));
        vec2 q=((fract(g)-.5-(rh2(i+seed+floor(k)*5.3)-.5)*(1.-z*2.6))*T)*cell; // never over the edge of its place
        // a running drop took it with it
        if(fine>.5){ vec2 at=p-q; float gone=max(wake(at,.13,71.),wake(at+.057,.21,97.)); r*=1.-gone; if(r<=0.) return; }
        // round where small, slightly sagging and uneven where large
        q.y*=1.-.16*b.x; q.x*=1.+.22*b.x*(q.y/max(r,1e-5)); float w=atan(q.y,q.x); q*=1.+.09*sin(w*2.+a.x*6.3)+.05*sin(w*3.+a.y*6.3);
        vec3 t=vec3(0.); put(t,q,r,px); t.z*=fade; if(t.z>o.z) o=t; }
      vec4 wet(vec3 w, vec3 v){ vec2 p=w.xy; float px=max(length(fwidth(p))*.7,1e-5), hid=0.; vec3 o=vec3(0.);
        float track=max(runs(o,p,.13,px,71.),runs(o,p+.057,.21,px,97.));
        if(fine>.5) beads(o,hid,p,vec2(.0017),.0036,.5,px,7.);
        beads(o,hid,p,vec2(0.),.0075,.62,px,3.); beads(o,hid,p,vec2(.0031),.016,.5,px,19.); beads(o,hid,p,vec2(.0083),.034,.3,px,41.);
        // the film: thin, a little thicker low down and in patches, and wiped where a drop ran
        float film=(.1+.2*rn2(p*vec2(2.1,1.3))+.08*rn2(p*9.))*mix(1.,.8,smoothstep(.2,2.6,p.y))*(1.-track);
        vec3 c=street(w,normalize(v+vec3(rn2(p*60.)-.5,rn2(p*60.+9.)-.5,0.)*.025),2.6)*.97+vec3(.012,.014,.016);
        // drops too small to see: darker on the whole, in patches
        // a speck about two pixels wide: some bend the bright sky towards you, some the dark ground
        float lp=log2(px*2.5), l0=floor(lp), c0=exp2(l0), sp=mix(rn2(p/c0),rn2(p/c0*.5+19.),lp-l0);
        hid*=(1.-track)*(.55+.9*rn2(p*38.)); c*=1.-.3*hid+(sp-.5)*hid*1.3; film=min(film+hid*.8,.85);
        vec4 k=vec4(c,film);
        if(o.z>0.){ float l=min(length(o.xy),1.), bend=l*(.55+.75*l*l); vec2 t=o.xy/max(l,1e-3)*bend; vec3 q;
          // looking through its upper half you see down, and the other way round
          if(fine>.5) q=street(w,normalize(v+vec3(-t*vec2(.95,.8),0.)),clamp(log2(1100.*px/.004),1.,6.));
          else q=c*(1.05-.25*o.y)+vec3(.16,.18,.2)*mix(.2,1.,day)*smoothstep(.1,-.7,o.y);
          // a bright light right behind it is gathered in its middle, as the lamps in the street after dark
          q+=max(c-.3,0.)*1.5*smoothstep(.55,0.,l)*(1.-.75*day);
          q*=mix(1.06,.3,smoothstep(.62,1.,l)); q+=vec3(.5,.54,.6)*mix(.12,1.,day)*smoothstep(.34,.0,length(o.xy-vec2(-.34,.42)))*.55;
          k=mix(k,vec4(q,.94),o.z); }
        return k; }`;
