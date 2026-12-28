import * as T from 'three'

// A single repeatable texture supports filtered grain, clouds and surface variation.
function noise() {
  const n = 256,
    pixels = new Uint8Array(n * n * 4)
  let seed = 85774
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const t = new T.DataTexture(pixels, n, n)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const air = `
uniform float winter;
uniform vec3 sunDir;
uniform sampler2D grain;
float cloud(vec2 p){
 vec2 a=texture2D(grain,p).rg;
 vec2 b=texture2D(grain,p*3.78).ba;
 return a.r*.39+texture2D(grain,p*2.12).g*.27+b.x*.19+texture2D(grain,p*8.).r*.10+texture2D(grain,p*17.).b*.05;
}
vec3 skyColor(vec3 d) {
 float y=max(0.,d.y);
 float glow=max(dot(d,normalize(sunDir)),0.);
 vec3 sky=mix(vec3(.865,.876,.88),mix(vec3(.415,.571,.733),vec3(.49,.61,.725),winter),pow(smoothstep(.0,1.,y),.64));
 vec2 p=d.xz*.016/(.26+y)+vec2(.03,.27);
 float w=cloud(p);
 sky=mix(sky,vec3(.98,.98,.96),smoothstep(.595,.77,w)*.72*smoothstep(.02,.27,y));
 return sky+vec3(1.,.88,.69)*(.22*pow(glow,6.)+.48*pow(glow,66.)+2.*pow(glow,1600.));
}
vec3 haze(vec3 c, float dist,vec3 dir){
 float aerial=smoothstep(45.,430.,cameraPosition.y);
 float d=dist*mix(1.,.38,aerial);
 float f=1.-exp(-d*(.00058+winter*.00032+smoothstep(320.,1050.,d)*.0017));
 return mix(c,vec3(.835,.855,.88)+vec3(.055,.047,.034)*max(dot(dir,normalize(sunDir)),0.),f);
}
`
const light = `
uniform sampler2D sunMap;
uniform sampler2D meetShadow;
uniform float meeting;
uniform sampler2D occlusion;

vec2 mapUV(vec3 p){return (vec2(p.x,-p.z)+vec2(292.,50.))/640.;}
// Compare depths before filtering to avoid dark seams where roofs meet walls.
float shadowAt(sampler2D depthMap,vec2 st,float level) {
 if(min(st.x,st.y)<.001||max(st.x,st.y)>.999)return 1.;
 vec2 f=st*vec2(textureSize(depthMap,0))-.5;
 ivec2 ij=ivec2(f); f=fract(f);
 vec4 h=vec4(texelFetch(depthMap,ij,0).r,texelFetch(depthMap,ij+ivec2(1,0),0).r,texelFetch(depthMap,ij+ivec2(0,1),0).r,texelFetch(depthMap,ij+ivec2(1),0).r);
 vec4 l=step(h*63.75,vec4(level));
 return mix(mix(l.x,l.y,f.x),mix(l.z,l.w,f.x),f.y);
}
float lit(vec3 p,vec3 n) {
 if(meeting>.5) {
   vec3 q=p+.07*n-p.y*sunDir;
   vec2 st=(vec2(q.x,-q.z)-vec2(40.,240.))/256.;
   if(min(st.x,st.y)>.001&&max(st.x,st.y)<.999)
      return shadowAt(meetShadow,st,p.y+.19);
   return shadowAt(sunMap,mapUV(p+.12*n-p.y*vec3(-.72964859/.6213402,1.,.285568267/.6213402)),p.y+.33);
 }
 return shadowAt(sunMap,mapUV(p+.12*n-p.y*sunDir),p.y+.33);
}
`
const frag =
  air +
  light +
  `
varying vec3 vWorld;
varying vec4 surface;
#ifdef STONE
varying vec3 vNorm;
#endif
uniform sampler2D reflectMap;
uniform sampler2D masonry;
uniform vec3 winterGrass;
uniform vec3 winterHolly;
float hash(vec2 p) {
 vec3 p3=fract(p.xyx*.1031);
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
// March through the campus height / albedo map only on reflective materials.
// Lateral samples give trees, roofs and parapets a stable reflected silhouette.
vec3 environment(vec3 p,vec3 d,vec3 n) {
 vec3 reflected=mix(vec3(.86,.894,.925),vec3(.41,.61,.825),max(d.y,0.));
 float reach=1.45;
 for(int k=0;k<12;k++){
   vec3 q=p+d*reach+n*.85;
   vec4 sampleColor=textureLod(reflectMap,mapUV(q),0.);
   float h=sampleColor.a*63.75-.5;
   if(q.y<h && h>.4){
     float bright=.62+.32*clamp(q.y/h,0.,1.);
     reflected=mix(sampleColor.rgb*bright,vec3(.69,.75,.81),smoothstep(15.,110.,reach)*.42);
     break;
   }
   if(q.y<.07){reflected=vec3(.33,.34,.30);break;}
   reach=reach*1.33+1.25;
 }
 return reflected;
}
void main(){
 vec3 p=vWorld;
 vec3 delta=p-cameraPosition;
 float dist=length(delta);
 vec3 dir=delta/dist;
 vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 #ifdef STONE
 n=normalize(vNorm);
 if(dot(dir,n)>0.)n=-n;
 #endif
 vec3 a=abs(n);
 vec2 uv=a.y>.65?p.xz:vec2(a.x>a.z?p.z:p.x,p.y);
 vec3 detail=texture2D(grain,uv*.128).rgb-.5;
 vec3 broad=texture2D(grain,uv*.0019).rgb-.5;
 vec3 micro=texture2D(grain,uv*.73).rgb-.5;
 int type=int(surface.a*255.+.5);
 vec3 albedo=surface.rgb;
 float variation=detail.x*.117+micro.g*.158+broad.r*.093;
 float ao=texture2D(occlusion,mapUV(p)).r*exp(-max(0.,p.y)*.82);
 float direct=lit(p,n);
 vec3 L=normalize(sunDir);
 float nl=max(dot(n,L),0.);
 float shine=0.;
 if(type>=32){
   vec4 b=texelFetch(masonry,ivec2(type-32,0),0);
   vec2 coord=uv/b.xy;
   vec2 fw=max(fwidth(coord),vec2(.0001));
   coord.x+=mod(floor(coord.y),2.)*b.w;
   vec2 edge=.5-abs(fract(coord)-.5);
   vec2 joint=(1.-smoothstep(b.z/b.xy-.45*fw,b.z/b.xy+.45*fw,edge))*(1.-smoothstep(vec2(.15),vec2(.9),fw));
   float tile=hash(floor(coord))-.5;
   float mortar=max(joint.x,joint.y);
   variation+=tile*.135*(1.-smoothstep(.15,1.35,max(fw.x,fw.y)))-mortar*.205;
   if(albedo.r>albedo.g*1.32)albedo+=vec3(.12,.142,.125)*mortar;
   shine=.038;
 }else if(type==3 || type==7 || type==9){
   if(type!=7) {
     if(type==9)albedo=mix(albedo,winterGrass,winter);
     variation+=broad.b*.27+detail.g*.33+micro.b*.41;
     albedo+=vec3(.08,.026,-.031)*broad.g;
   }else {
      variation+=detail.b*.16+micro.r*.15;
      if(albedo.g>albedo.r*1.23){
         albedo=mix(albedo,vec3(.435,.526,.401),.24);
         if(meeting>.5 && p.x>150. && p.z< -270.) albedo*=vec3(.48,.66,.81);
      }
   }
 }else if(type==4 || type==5 || type==10) {
   if(type!=5){
     if(type==10)albedo=mix(albedo,winterHolly,winter);
     nl=.48+.36*abs(dot(n,L));
     direct=.18+.82*direct;
     variation+=.17*broad.b;
   }
 }else if(type==11 || type==12) {
   // Flame-finished granite and the paler carved balustrade.
   albedo*=type==11 ? vec3(1.44,1.48,1.55) : vec3(1.29,1.31,1.34);
   variation+=detail.b*.20+micro.r*.28;
   shine=type==11 ? .04 : .09;
 }else if(type==13 || type==14 || type==15 || type==18){
   variation+=detail.g*.18+micro.r*.20+broad.g*.10;
   if(type==13)variation+=.16*micro.b;
   if(type==18)shine=.025;
 }else if(type==17 || type==19){
   variation+=detail.b*.19+micro.r*.22;
   shine=type==19?.065:.015;
 }else if(type==6 || type==8)shine=type==6?.43:.085;
 vec3 ambient=mix(vec3(.416,.428,.436),vec3(.66,.721,.813),n.y*.5+.5);
 vec3 sunlight=mix(vec3(.57,.516,.435),vec3(.60,.51,.39),winter);
 if(meeting>.5){
   sunlight=vec3(.76,.64,.49);
   ambient*=vec3(.84,.87,.92);
 }
 vec3 color=albedo*(1.+variation)*(ambient+sunlight*nl*direct);
 float opacity=1.;
 #ifdef PANE
 {
 #else
 if(type==1 || type==16 || type==2){
 #endif
   vec3 perturb=type==2?vec3(detail.x*.075+broad.y*.04,0.,detail.y*.047+micro.b*.04):vec3(broad.x,.6*broad.y,broad.z)*.019;
   vec3 r=reflect(dir,normalize(n+perturb));
   vec3 env=environment(p,r,n);
   float fresnel=pow(1.-max(0.,dot(-dir,n)),3.);
   #ifdef PANE
   // Actual transparent window geometry. Keep views through classrooms
   // open up close with stronger sky reflections at shallow angles.
   float nearWindow=1.-smoothstep(6.,42.,dist);
   opacity=mix(.44,.088,nearWindow)+.33*fresnel;
   color=env*vec3(.80,.91,.96);
   #else
   if(type!=2) {
     float curtains=sin(uv.x*45.)*.09*(1.-smoothstep(9.,38.,dist));
     float tint=smoothstep(.13,.68,albedo.r);
     color=mix(color*(.67+curtains),env*vec3(.70,.775,.825),.325-.15*tint+.48*fresnel);
     color+=vec3(.07,.06,.041)*smoothstep(.32,.69,albedo.r);
     color+=vec3(.015,.028,.046);
   }else{
     color=mix(color*.86,env*vec3(.92,.955,1.),.27+.68*fresnel);
   }
   #endif
   color+=direct*vec3(1.,.93,.75)*pow(max(dot(L,r),0.),360.)*.87;
 }
 #ifndef PANE
 else if(shine>.0){
   vec3 r=reflect(dir,n);
   color+=shine*(vec3(.11,.157,.21)*max(0.,r.y)+direct*vec3(.9,.838,.7)*pow(max(dot(L,r),0.),64.));
 }
 #endif
 color*=1.-ao*.45;
 color=mix(color,color*vec3(1.046,1.018,.965),winter*.67);
 gl_FragColor=vec4(haze(color,dist,dir),opacity);
}
`
export function lighting(brick: number[][], grass: number[], holly: number[]) {
  const table = new T.DataTexture(
    new Float32Array(brick.flat()),
    brick.length,
    1,
    T.RGBAFormat,
    T.FloatType,
  )
  table.needsUpdate = true
  const uniforms = {
    winterGrass: { value: new T.Vector3().fromArray(grass).multiplyScalar(1 / 255) },
    winterHolly: { value: new T.Vector3().fromArray(holly).multiplyScalar(1 / 255) },
    sunDir: { value: new T.Vector3(-0.72964859 / 0.6213402, 1, 0.285568267 / 0.6213402) },
    winter: { value: 0 },
    grain: { value: noise() },
    masonry: { value: table },
    reflectMap: { value: null as T.Texture | null },
    occlusion: { value: null as T.Texture | null },
    meeting: { value: 0 },
    meetShadow: { value: null as T.Texture | null },
    sunMap: { value: null as T.Texture | null },
    atlas: { value: null as T.Texture | null },
  }
  const sky = new T.Mesh(
    new T.SphereGeometry(2860, 32, 20),
    new T.ShaderMaterial({
      uniforms,
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:
        air + `varying vec3 dir; void main(){gl_FragColor=vec4(skyColor(normalize(dir)),1.);}`,
    }),
  )
  sky.renderOrder = 50
  sky.frustumCulled = false
  const material = (stone = false) =>
    new T.ShaderMaterial({
      uniforms,
      side: T.DoubleSide,
      defines: stone ? { STONE: 1 } : {},
      vertexShader: `
    attribute vec4 _surface;
    varying vec3 vWorld;
    varying vec4 surface;
    #ifdef STONE
    varying vec3 vNorm;
    #endif
    void main(){
      vec4 p=vec4(position,1.);
      #ifdef USE_INSTANCING
      p=instanceMatrix*p;
      #endif
      #ifdef STONE
      vNorm=normal;
      #endif
      vWorld=(modelMatrix*p).xyz;
      surface=_surface;
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
    }`,
      fragmentShader: frag,
    })
  const leaves = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms,
    vertexShader: `varying vec2 coord;
     attribute float plane;
     varying float overhead;
     varying vec3 vWorld;
     void main(){
       vec3 dir=normalize(cameraPosition-position);
       overhead=plane==2.?smoothstep(.25,.65,dir.y):1.-smoothstep(.79,.96,dir.y);
       coord=uv;
       vWorld=position;
       gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
     }`,
    fragmentShader:
      air +
      light +
      `
     varying vec2 coord;
     varying vec3 vWorld;
     varying float overhead;
     uniform sampler2D atlas;
     void main(){
       vec4 leaf=texture2D(atlas,coord);
       if(leaf.a*overhead<mix(.35,.21,winter)) discard;
       vec3 dir=vWorld-cameraPosition;
       float dist=length(dir);
       float shade=lit(vWorld,vec3(.0,1.,.0));
       vec3 c=leaf.rgb*(vec3(.61,.65,.694)+vec3(.31,.27,.197)*shade);
       gl_FragColor=vec4(haze(c,dist,dir/dist),1.);
     }`,
  })
  const glass = material()
  glass.defines = { PANE: 1 }
  glass.transparent = true
  glass.depthWrite = false
  glass.forceSinglePass = true
  return { uniforms, sky, buildings: material(), stone: material(true), leaves, glass }
}
