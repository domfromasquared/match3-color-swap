export const NOISE = /* glsl */ `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+17.1; a*=.5; } return s; }
`;

// ---------- cut gems ----------
export const gemVert = /* glsl */ `
attribute vec3 aEdge;
varying vec3 vP; varying vec3 vNo; varying vec3 vWorld; varying vec3 vEdge;
void main(){
  vP=position; vNo=normal; vEdge=aEdge;
  vec4 w=modelMatrix*vec4(position,1.); vWorld=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
export const gemFrag = /* glsl */ `
uniform mat4 modelMatrix;
uniform sampler2D uTex;
uniform vec3 uDeep,uMid,uHot,uEnv;
uniform float uTime,uGlow,uSp,uSeed,uFacets,uWhite,uFade,uDim;
varying vec3 vP; varying vec3 vNo; varying vec3 vWorld; varying vec3 vEdge;
${NOISE}
// A little jeweller's studio: one key softbox, one coloured rim, one floor bounce.
vec3 env(vec3 d){
  vec3 c=mix(vec3(.02,.02,.05),vec3(.32,.36,.5),pow(d.y*.5+.5,2.));
  c+=vec3(1.,.97,.92)*4.2*smoothstep(.86,.93,dot(d,normalize(vec3(-.45,.72,.55))));
  c+=vec3(1.)*1.4*smoothstep(.93,.97,dot(d,normalize(vec3(.5,.6,.6))));
  c+=uEnv*1.9*smoothstep(.72,.96,dot(d,normalize(vec3(.8,-.25,.5))));
  c+=vec3(.5,.65,1.)*.8*smoothstep(.8,.97,dot(d,normalize(vec3(-.2,-.85,.45))));
  return c;
}
vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
void main(){
  mat3 rot=mat3(normalize(modelMatrix[0].xyz),normalize(modelMatrix[1].xyz),normalize(modelMatrix[2].xyz));
  vec3 Vw=normalize(cameraPosition-vWorld);
  vec3 V=normalize(Vw*rot);            // view direction in the gem's own space
  vec3 N=normalize(vNo);
  float ndv=max(dot(N,V),0.);
  float fres=.05+.95*pow(1.-ndv,4.);

  // Light enters, bounces off a faceted pavilion, comes back out. Each channel bends differently: that is the fire.
  vec3 brill=vec3(0.); vec2 huv=vP.xy;
  for(int i=0;i<3;i++){
    float ior=1.55+float(i)*.045;
    vec3 T=refract(-V,N,1./ior);
    vec2 h=vP.xy+T.xy/max(-T.z,.25)*(vP.z+.26);
    if(i==1) huv=h;
    float a=atan(h.y,h.x)+.26, k=6.28318/uFacets;
    float q=(floor(a/k)+.5)*k;
    float ring=step(.2,length(h));
    vec3 pn=normalize(vec3(-cos(q)*(.62+.3*ring),-sin(q)*(.62+.3*ring),1.));
    vec3 B=reflect(T,pn);
    float e=dot(env(rot*normalize(B)),vec3(.333));
    brill[i]=e;
  }
  vec3 tex=texture2D(uTex,clamp(huv*.72+.5,.17,.83)).rgb;
  float lum=dot(tex,vec3(.3,.55,.15));
  vec3 body=mix(uDeep,uMid,smoothstep(.02,.55,lum));
  body=mix(body,uHot,smoothstep(.62,1.,lum)*.45);
  // Each facet catches the key light by a different amount: this is what makes it read as cut stone.
  vec3 Nw=rot*N; float lit=dot(Nw,normalize(vec3(-.42,.66,.62)));
  float face=smoothstep(.25,1.,lit); float table=smoothstep(.97,.995,N.z);
  vec3 col=body*(.16+.5*brill)*mix(.35+1.25*face*face,.85,table)+uMid*brill*brill*.035;
  col+=mix(uMid,uHot,.5)*pow(max(0.,lit),14.)*(1.-table)*.55;

  // glowing heart
  float heart=exp(-dot(huv,huv)*9.);
  col+=uMid*heart*(.12+.04*sin(uTime*1.7+uSeed*6.));

  if(uSp>3.5){ // prism
    float h=fract(atan(huv.y,huv.x)/6.283+length(huv)*.8-uTime*.12+dot(N,vec3(.4,.7,.2))*.35);
    vec3 rb=hue(h);
    col=tex*tex*.9+rb*rb*(.05+.42*brill)*(.4+face)+rb*heart*.12;
  }
  vec3 R=reflect(-V,N);
  vec3 refl=env(rot*R);
  col+=min(refl,vec3(2.2))*fres*.6*(1.-table*.65)+min(refl,vec3(2.))*.035*(1.-table*.7);

  // bright cut lines between facets
  float e=min(vEdge.x,min(vEdge.y,vEdge.z));
  float w=fwidth(e)*.9+.0015;
  float line=1.-smoothstep(0.,w,e);
  col+=mix(uHot,vec3(1.),.35)*line*(.025+.3*pow(max(0.,dot(Nw,normalize(vec3(-.5,.8,.4)))),3.));

  // slow sparkle sweeping across the whole board
  float sw=fract((vWorld.x*.8+vWorld.y)*.05-uTime*.09);
  col+=uHot*smoothstep(.965,.99,sw)*smoothstep(1.,.99,sw)*(.25+brill.g)*.55;

  if(uSp>.5&&uSp<2.5){ // beam: three hot bands along the firing line
    float t=uSp<1.5?vP.y:vP.x, along=uSp<1.5?vP.x:vP.y;
    float b=abs(fract(t*4.2+.5)-.5);
    float band=smoothstep(.24,.12,b)*step(abs(t),.36);
    float flow=.65+.35*sin(abs(along)*22.-uTime*9.);
    col=mix(col*.6,mix(uHot,vec3(1.),.72)*1.1*flow,band*.9);
  }else if(uSp>2.5&&uSp<3.5){ // nova: a star trying to get out
    float r=length(vP.xy), a=atan(vP.y,vP.x);
    float star=smoothstep(.36,.05,r*(1.-.35*abs(cos(a*2.+uTime*.8))));
    float rg=smoothstep(.05,.0,abs(r-(.12+.24*fract(uTime*.7))))*(1.-fract(uTime*.7));
    col=col*.75+mix(uHot,vec3(1.),.6)*(star*1.5+rg*1.6);
  }
  col*=1.+uGlow;
  col=mix(col,uHot*1.25+.12,uWhite);
  col*=uDim;
  gl_FragColor=vec4(col,uFade);
}`;

// ---------- ice ----------
export const quadVert = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld;
void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vWorld=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
export const iceFrag = /* glsl */ `
uniform float uLevel,uSeed,uGrow,uTime; varying vec2 vUv; varying vec3 vWorld;
${NOISE}
vec2 cell(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.;
  for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 g=vec2(x,y); vec2 o=vec2(hash(i+g+uSeed),hash(i+g+uSeed+7.3)); float d=length(g+o-f); if(d<a){b=a;a=d;}else if(d<b)b=d; }
  return vec2(a,b); }
void main(){
  vec2 p=vUv-.5; vec2 q=abs(p)-(.485-.1);
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.1;
  if(d>0.) discard;
  float in_=-d;
  float n=fbm(vUv*5.+uSeed);
  float rim=smoothstep(.09+.09*n,.0,in_);
  vec2 c=cell(vUv*(uLevel>1.5?2.6:3.6));
  float crack=smoothstep(.045,.0,c.y-c.x);
  vec3 col=mix(vec3(.38,.68,.95),vec3(.9,.98,1.),rim*.8+n*.2);
  float a=.07+.62*rim+.08*n;
  if(uLevel>1.5){ a=.3+.55*rim+.1*n; col=mix(col,vec3(.72,.88,1.),.35); float r2=smoothstep(.03,.0,abs(in_-.15)); col+=r2*.5; a+=r2*.25; col+=crack*.16; }
  else { col+=crack*.4; a+=crack*.38; }
  float gl=smoothstep(.05,.0,abs(p.x+p.y+.28))*.7+smoothstep(.02,.0,abs(p.x+p.y+.16))*.4;
  col+=gl; a+=gl*.35;
  float bev=smoothstep(.05,.0,in_)*max(0.,dot(normalize(p+.0001),vec2(-.7,.7)));
  col+=bev*1.1;
  float grow=smoothstep(1.-uGrow,1.-uGrow+.25,1.-in_*2.+n*.3);
  gl_FragColor=vec4(col,clamp(a,0.,1.)*max(grow,step(1.,uGrow)));
}`;

// ---------- halo behind / around gems ----------
export const auraFrag = /* glsl */ `
uniform float uKind,uTime,uA; uniform vec3 uCol; varying vec2 vUv;
vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
void main(){
  vec2 p=(vUv-.5)*2.; float r=length(p), a=atan(p.y,p.x); vec3 c=uCol; float v=0.;
  if(uKind<2.5){ vec2 q=uKind<1.5?p:p.yx; // beam arrows
    float tip=abs(q.x); float body=smoothstep(.16*(1.05-tip),0.,abs(q.y))*smoothstep(1.,.55,tip);
    float ch=smoothstep(.05,.0,abs(abs(q.y)-(.92-tip)))*step(.7,tip)*step(tip,.92);
    v=body*.9+ch*(.7+.5*sin(uTime*6.)); c=mix(c,vec3(1.),.4);
  } else if(uKind<3.5){ // nova orbit
    v=smoothstep(.05,.0,abs(r-.76))*.55; float k=mod(a+uTime*2.2,2.0944)-1.0472; v+=exp(-(k*k*18.+(r-.76)*(r-.76)*160.))*2.2; v+=exp(-r*r*3.)*.45; c=mix(c,vec3(1.),.3);
  } else if(uKind<4.5){ // prism corona
    float ray=.5+.5*sin(a*8.+uTime*1.4)*sin(a*5.-uTime); v=pow(max(0.,1.-r),1.6)*(.4+.5*ray)*.9; c=mix(hue(a/6.283+uTime*.15),vec3(1.),.35);
  } else { // reticle: selection, hint, cursor, target
    vec2 q=abs(p); float box=max(q.x,q.y); float ln=smoothstep(.05,.0,abs(box-.88+.03*sin(uTime*7.)));
    v=ln*step(.5,min(q.x,q.y))*1.6+smoothstep(1.,.6,box)*.05;
  }
  gl_FragColor=vec4(c*v*uA,1.);
}`;

// ---------- board tray ----------
export const trayFrag = /* glsl */ `
uniform float uTime,uCargo,uFlash; uniform vec3 uAcc,uDeep; uniform vec4 uRip[4]; varying vec2 vUv;
${NOISE}
float box(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
void main(){
  vec2 p=(vUv-.5)*8.7;
  float d=box(p,vec2(4.3),.42);
  if(d>0.) discard;
  vec2 g=p+4.; vec2 id=floor(g); vec2 f=fract(g)-.5;
  bool inside=all(greaterThanEqual(g,vec2(0.)))&&all(lessThan(g,vec2(8.)));
  vec3 col=uDeep*.14+vec3(.003,.003,.007);
  if(inside){
    float cd=box(f,vec2(.465),.13);
    float chk=mod(id.x+id.y,2.);
    vec3 well=mix(uDeep*.20,uDeep*.34,chk)+vec3(.003);
    well*=.7+.5*smoothstep(-.5,.5,-f.y);
    float lip=smoothstep(.035,.0,abs(cd+.012));
    well+=uAcc*lip*(.06+.12*max(0.,-f.y-.2)*2.);
    well-=lip*max(0.,f.y)*.05;
    col=mix(well,col,smoothstep(-.005,.01,cd));
    for(int i=0;i<4;i++){ vec4 w=uRip[i]; if(w.w<=0.) continue; float k=length(id+.5-4.-w.xy); col+=uAcc*w.w*exp(-pow((k-w.z)*1.1,2.))*.5*smoothstep(.01,-.02,cd); }
  }
  col+=uAcc*smoothstep(.09,.0,abs(d+.05))*(.18+uFlash*1.4);
  if(uCargo>0.&&p.y<-4.02){ // where cargo leaves the board
    float x=fract(p.x)-.5, y=(p.y+4.16)*1.; float ch=smoothstep(.045,.015,abs(y+.0-abs(x)*.42+.05));
    col+=vec3(1.,.82,.45)*ch*step(abs(x),.2)*step(abs(p.x),4.)*uCargo*(.7+.6*sin(uTime*4.-floor(p.x)));
  }
  gl_FragColor=vec4(col,.97);
}`;

// ---------- beams and lightning ----------
export const beamFrag = /* glsl */ `
uniform float uKind,uT,uSeed,uLen; uniform vec3 uCol; varying vec2 vUv;
${NOISE}
void main(){
  vec2 p=vec2((vUv.x-.5)*uLen,(vUv.y-.5)*2.); float fade=1.-uT; vec3 c; float v;
  if(uKind<.5){ // beam bursting out from the middle
    float reach=smoothstep(0.,.35,uT)*uLen*.55; float x=abs(p.x);
    float head=smoothstep(reach,reach-1.2,x);
    float w=(.55*fade*fade+.05)*(1.+.5*(noise(vec2(p.x*2.5-sign(p.x)*uT*16.,uSeed))-.5));
    float core=exp(-pow(p.y/(w*.42),2.)), glow=exp(-abs(p.y)/(w*.95));
    float fil=smoothstep(.09,.0,abs(p.y-(fbm(vec2(p.x*1.6-sign(p.x)*uT*9.,uSeed+3.))-.5)*1.7*fade));
    v=(core*2.4+glow*.85+fil*.9)*head*pow(fade,.6); c=mix(uCol,vec3(1.),clamp(core*.9+fil*.3,0.,1.));
  } else { // bolt from left end to right end
    float x=vUv.x; float env=sin(x*3.1416); float st=floor(uT*12.);
    float off=((fbm(vec2(x*uLen*1.5,uSeed+st))-.5)*2.2+(noise(vec2(x*uLen*6.,uSeed-st))-.5)*.4)*env;
    float d=abs(p.y-off*.8); v=(exp(-d*22.)*2.8+exp(-d*5.)*.55)*step(x,uT*7.)*pow(fade,.5); c=mix(uCol,vec3(1.),exp(-d*18.));
  }
  gl_FragColor=vec4(c*v*smoothstep(1.,.75,abs(vUv.y-.5)*2.),1.);
}`;

// ---------- particles ----------
export const partVert = /* glsl */ `
attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iDat; varying vec2 vQ; varying vec4 vC; varying float vK;
void main(){
  vQ=position.xy*2.; vC=iCol; vK=iDat.w;
  float c=cos(iDat.z),s=sin(iDat.z); vec2 q=position.xy*iDat.xy; q=vec2(c*q.x-s*q.y,s*q.x+c*q.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(iPos+vec3(q,0.),1.);
}`;
export const partFrag = /* glsl */ `
varying vec2 vQ; varying vec4 vC; varying float vK;
void main(){
  float r=length(vQ), v; vec3 c=vC.rgb;
  if(vK<.5){ v=exp(-r*r*4.5)*smoothstep(1.,.8,r); c=mix(c,vec3(1.),exp(-r*r*18.)*.7); }
  else if(vK<1.5){ float a=1.-abs(vQ.x), b=abs(vQ.y); v=smoothstep(a*.55+.02,0.,b)*step(0.,a); c*=.75+.7*step(0.,vQ.y+vQ.x*.4); }
  else if(vK<2.5){ v=smoothstep(1.,0.,r)*.35; }
  else if(vK<3.5){ v=max(exp(-abs(vQ.x)*18.)*exp(-abs(vQ.y)*2.6),exp(-abs(vQ.y)*18.)*exp(-abs(vQ.x)*2.6))*smoothstep(1.,.6,r)*1.6; c=mix(c,vec3(1.),.5); }
  else { float l=1.-vQ.x*vQ.x; v=smoothstep(l*.5,l*.5-.12,abs(vQ.y)); c*=.7+.5*smoothstep(.06,.0,abs(vQ.y)); }
  gl_FragColor=vec4(c*v*vC.a,1.);
}`;

// ---------- realm backdrops ----------
export const skyFrag = /* glsl */ `
uniform float uTime,uAspect,uJag,uStars,uRays,uWater,uBeat; uniform vec2 uPar; uniform vec3 uZen,uMid,uHor,uFog,uSun; uniform vec3 uSunP; varying vec2 vUv;
${NOISE}
float ridge(float x,float s,float jag){
  float h=fbm(vec2(x*1.4,s))*.55;
  float c=floor(x*5.+s), f=fract(x*5.+s); float ph=hash(vec2(c,s)); float lean=.3+.4*hash(vec2(c,s+3.));
  float sp=ph*max(0.,1.-abs(f-lean)*(f<lean?1./lean:1./(1.-lean)));
  return mix(h,h*.45+sp*.42,jag);
}
void main(){
  vec2 p=vec2((vUv.x-.5)*uAspect,vUv.y-.5);
  float y=vUv.y;
  vec3 c=mix(uHor,uMid,smoothstep(.12,.55,y)); c=mix(c,uZen,smoothstep(.45,1.,y));
  float t=uTime*.012;
  vec2 q=p*1.6+uPar*.05; float w=fbm(q+vec2(t,-t*.6)); float n=fbm(q*1.7+w*1.8+vec2(-t*2.,t));
  c+=uSun*pow(n,3.)*.55*smoothstep(.05,.6,y); c*=.72+.55*w;
  vec2 g=p*70.; float s=hash(floor(g)); vec2 sf=fract(g)-.5;
  c+=vec3(.8,.9,1.)*uStars*step(.982,s)*exp(-dot(sf,sf)*60.)*(.5+.5*sin(uTime*(1.+s*3.)+s*90.))*smoothstep(.3,.75,y);
  vec2 sp=p-uSunP.xy*vec2(min(uAspect,1.6)*.5,1.)-uPar*.015; float sd=length(sp);
  c+=uSun*(exp(-sd*sd*90./uSunP.z)*1.1+exp(-sd*5.)*.42)*(1.+uBeat*.3);
  vec2 an=sp/max(sd,1e-3); c+=uSun*uRays*pow(noise(an*4.5+vec2(uTime*.1,20.)),2.)*exp(-sd*2.1)*.55;
  for(int i=0;i<4;i++){
    float k=float(i); float dep=.35+k*.3; float x=p.x*(1.5-k*.24)+k*7.3+uPar.x*.05*dep;
    float h=.30-k*.092+ridge(x,k*13.7+2.,uJag)*(.34-k*.025)+uPar.y*.012*dep;
    float m=smoothstep(h,h-.004-.004*k,y);
    vec3 lay=mix(uFog*(.75-k*.13),uZen*.10,k*.27);
    float lf=ridge(x-.012,k*13.7+2.,uJag)-ridge(x+.012,k*13.7+2.,uJag); lay*=.75+clamp(lf*(uSunP.x>p.x?-14.:14.),-.35,.7);
    lay+=uSun*smoothstep(.007,.0,h-y)*(.10-.03*k)*exp(-sd*2.2);
    lay=mix(lay,mix(uFog,uHor,.35)*.8,smoothstep(.0,.34,h-y+.02)*(.5-.13*k));
    c=mix(c,lay,m);
  }
  if(uWater>.01){ float wl=.17; if(y<wl){ float dy=(wl-y)/wl; float rp=noise(vec2(p.x*(9.-dy*5.),dy*24.-uTime*.7)); vec3 wc=mix(uFog*.7,uZen*.2,dy); wc+=uSun*smoothstep(.62,.95,rp)*exp(-abs(p.x-uSunP.x*.5)*2.6)*1.1; c=mix(c,wc,uWater); } }
  c+=uFog*.22*fbm(vec2(p.x*2.-uTime*.03,y*5.))*smoothstep(.42,.0,y);
  gl_FragColor=vec4(c,1.);
}`;

// ---------- final grade ----------
export const finalShader = {
  uniforms: { tDiffuse: { value: null }, uWave: { value: null }, uAb: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 }, uFlash: { value: null }, uDanger: { value: 0 }, uFrost: { value: 0 }, uSat: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse; uniform vec4 uWave[6]; uniform float uAb,uAspect,uTime,uDanger,uFrost,uSat; uniform vec4 uFlash; varying vec2 vUv;
${NOISE}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 uv=vUv, off=vec2(0.);
  for(int i=0;i<6;i++){ vec4 w=uWave[i]; if(w.w<=0.) continue; vec2 d=(uv-w.xy)*vec2(uAspect,1.); float l=length(d); float k=exp(-pow((l-w.z)*26.,2.)); off-=normalize(d+1e-5)*k*w.w*.03/vec2(uAspect,1.); }
  uv+=off; vec2 c=uv-.5; float ab=uAb*.012+length(off)*.35;
  vec3 col=vec3(texture2D(tDiffuse,uv+c*ab).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-c*ab).b);
  col+=uFlash.rgb*uFlash.a;
  col=aces(col*.86);
  float l=dot(col,vec3(.299,.587,.114)); col=max(vec3(0.),mix(vec3(l),col,1.14*uSat));
  float v=dot(c,c); col*=1.-v*.75;
  float ed=smoothstep(.12,.5,v+.04*sin(uTime*7.)*uDanger);
  col=mix(col,vec3(.85,.05,.08),ed*uDanger*.55);
  if(uFrost>.01){ float fr=smoothstep(.3,.75,v*(1.+fbm(vUv*vec2(uAspect,1.)*9.))); col=mix(col,vec3(.6,.85,1.),fr*uFrost*.7); }
  col=pow(col,vec3(1./2.2));
  col+=(hash(vUv*913.+fract(uTime))-.5)*.016;
  gl_FragColor=vec4(col,1.);
}`,
};
