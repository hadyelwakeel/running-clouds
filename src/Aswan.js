import * as T from 'three'
import {createAswanBoss} from './AswanBoss.js'
const {sin,cos,PI}=Math
export const length=720
export const path=d=>2.55*sin(d*.064)+1.55*sin(d*.123)
export const sections=['قرية النوبة','جزر النيل','طريق المعبد','أبو سمبل']
export const section=d=>sections[Math.min(3,Math.max(0,Math.floor(d/180)))]
export const platforms=Array.from({length:36},(_,i)=>({
 start:i?20*i+1.7:-11,end:i===35?729:20*i+18.3,
 x:path(i*20+10),halfWidth:5.1,height:0}))
export const motes=Array.from({length:179},(_,i)=>{
 const d=4*(i+1);return {id:i,x:path(d)+1.4*sin(d*.24),y:d%20===0?1.65:.94,z:-d}})
export function floorAt(x,d){
 const p=platforms[Math.max(0,Math.min(35,Math.floor(d/20)))]
 return d>=p.start&&d<=p.end&&Math.abs(x-p.x)<=p.halfWidth?0:null
}
export async function createAswan(scene,url='./aswan/',opts={}){

 let seed=130,rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const loader=new T.TextureLoader(),[village,temple]=await Promise.all(['village','temple'].map(n=>loader.loadAsync(url+n+'.webp')))
 village.colorSpace=temple.colorSpace=T.SRGBColorSpace
 const root=new T.Group(),old=[scene.background,scene.fog],chunks=[],moving=[],materials=new Set(),geos=new Set()
 scene.add(root);scene.background=new T.Color(0xffebbf);scene.fog=new T.FogExp2(0xffe6bb,.010)
 function add(parent,g,m,x=0,y=0,z=0){
 const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);materials.add(m);geos.add(g);return o}
 const sky=add(root,new T.SphereGeometry(340,32,16),new T.ShaderMaterial({
 side:T.BackSide,depthWrite:false,vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 v;void main(){vec3 n=normalize(v);float h=max(0.,n.y);float s=distance(n,normalize(vec3(-.5,.28,-1.)));
 vec3 c=mix(vec3(1.,.79,.51),vec3(.075,.49,.9),smoothstep(-.04,.47,h));c+=vec3(1.,.68,.29)*(.25/(.06+s*4.)+1.-smoothstep(.035,.039,s)); gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`}))
 const clock={value:0}
 const water=add(root,new T.PlaneGeometry(410,1150),new T.ShaderMaterial({
 uniforms:{t:clock},vertexShader:`varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
 fragmentShader:`varying vec3 p;uniform float t;
 void main(){float d=distance(cameraPosition,p);vec2 u=p.xz;
 float f=sin(u.y*5.+sin(u.x*1.8+t)+t*2.)*.45+.32*sin(u.x*2.-u.y*10.+t*1.4)+.23*sin(u.y*14.+sin(u.x*4.)+t);
 vec3 c=mix(vec3(.006,.39,.44),vec3(.01,.11,.29),smoothstep(4.,44.,d)+.12*sin(u.x*.42+u.y*.19));c+=.043*f+vec3(1.,.91,.68)*smoothstep(.72,.98,f)*(1.-smoothstep(12.,45.,d));c=mix(c,vec3(1.,.78,.5),smoothstep(36.,137.,d));gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`}),0,-1.45,-360);water.rotation.x=-PI/2
 const plane=new T.PlaneGeometry(),vm=new T.MeshBasicMaterial({map:village,alphaTest:.48,side:T.DoubleSide})
 const end=add(root,plane,new T.MeshBasicMaterial({map:temple,alphaTest:.5}),path(720),14,-730);end.scale.set(48,32,1)
 const lit=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
 const cube=new T.BoxGeometry(),stone=new T.DodecahedronGeometry(1),pole=new T.CylinderGeometry(.74,1,1,9),dome=new T.SphereGeometry(1,12,6,0,PI*2,0,PI/2)
 const green=[0x277851,0x569745,0x82a437,0x347349],rock=[0xa95c3b,0xc88961,0xd89b6b,0xab7356]
 let batches,group
 const dummy=new T.Object3D()
 function shape(g,c,x,y,z,w,h,b,ry=0,rz=0,rx=0){
 dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(w,h,b);dummy.updateMatrix()
 if(!batches.has(g))batches.set(g,[])
 batches.get(g).push([dummy.matrix.clone(),c])}
 function flush(){
 for(const [g,items] of batches){
 if(!g.attributes.color){
 const n=g.attributes.normal,cols=[]
 for(let i=0;i<n.count;i++){let k=.49+.38*n.getY(i)+.12*n.getZ(i)-.17*n.getX(i);cols.push(k+.22,k+.13,k+.08)}
 g.setAttribute('color',new T.Float32BufferAttribute(cols,3))}
 let o=new T.InstancedMesh(g,lit,items.length);group.add(o);geos.add(g);materials.add(lit)
 items.forEach(([mat,c],i)=>{o.setMatrixAt(i,mat);o.setColorAt(i,new T.Color(c))});o.computeBoundingSphere()
 }}
 function tri(v){let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.computeVertexNormals();return g}
 const leaf=tri([0,0,0,.52,.35,-.085,.52,.45,0,0,0,0,.52,.45,0,.52,.35,.085,.52,.35,-.085,1,.04,0,.52,.45,0,.52,.45,0,1,.04,0,.52,.35,.085])
 const fr=[]
 for(let i=1;i<=12;i++){
 const a=i/13,y=.38*sin(PI*a),w=.19*(1-a*.7)
 for(let sign of [-1,1])fr.push(a,y,0,a+.08,.38*sin(PI*(a+.08)),0,a+.14,y-.19,w*sign)}
 const fringe=tri(fr)
 const sail=tri([-1.8,3,0,1.25,.34,0,-1.42,.64,.24])
 function palm(x,y,z,h){
 shape(pole,0x85452e,x,y+h/2,z,.168,h,.168,0,.07)
 for(let i=0;i<13;i++){
 const a=i*2.4,k=(i%5-2)*.25
 for(let g of [leaf,fringe])shape(g,green[i%4],x-h*.035,y+h,z,h*.56,h*.49,h*.58,a,k)
 }
 if(y===0){
 let dx=x>0?-1:1
 shape(cube,0xb98962,x+dx*1.45,.015,z+.6,3.2,.006,.13,-dx*.36)
 for(let i=0;i<10;i++)shape(leaf,0xbf956c,x+dx*2.95,.015,z+1.15,1.7,.013,1.8,i*.63)
 }
 for(let i=-1;i<=1;i++)shape(stone,0xb66223,x+i*.2-h*.035,y+h-.18,z+.09,.15,.25,.14)
 }
 function house(x,y,z,c){
 shape(cube,c,x,y+1.6,z,5,3.2,4)
 shape(dome,0xffedbc,x,y+3.2,z,2,1.24,1.88)
 shape(cube,0xffdf88,x,y+3.15,z,5.2,.18,4.2)
 for(let i=-1;i<=1;i++){
 let a=i?1.5:.8,b=i?.8:1.65
 for(let j=0;j<2;j++){
 let w=(i?.46:.65)-j*.11,k=j?0x163d58:0xffedbc
 shape(cube,k,x+i*1.65,y+a,z+2.03+j*.04,w*2,b,.05)
 shape(dome,k,x+i*1.65,y+a+b/2,z+2.03+j*.04,w,w,.05)}}
 for(let i=-5;i<=5;i++)shape(cube,i%2?0xffdf72:0x107ea0,x+i*.44,y+2.8,z+2.04,.26,.26,.05,0,PI/4)
 }
 for(let j=0;j<18;j++){
 group=new T.Group();root.add(group);chunks.push(group);batches=new Map()
 let d=40*j
 for(let p of platforms.slice(2*j,2*j+2)){
 let z=-(p.end+p.start)/2,l=p.end-p.start,x=p.x
 shape(cube,0xb87652,x,-.87,z,10.2,1.55,l)
 shape(cube,0xf5ce92,x,-.105,z,10.2,.21,l)
 for(let s of [-1,1]){
 for(let i=0;i<12;i++){
 let zz=z+l*((i+.5)/12-.5),xx=x+s*4.92
 shape(cube,[0x11979e,0xffedbb,0xe76d3f,0xffedbb][i%4],xx,.03,zz,.35,.15,l/12)
 shape(stone,rock[i%4],xx+s*.44,-.84,zz,.53+rand(),.62+rand()*.48,1.28,rand())
 if(i%3===0)for(let k=0;k<8;k++)shape(leaf,green[k%4],xx-s*.51,0,zz,.54,.69,.62,k*2.4,.36)
 }
 if((j<5||j>8)&&rand()>.22)palm(x+s*4.27,0,z+rand()*4,4+rand()*2)
 for(let i=0;i<2;i++)shape(cube,0xfef1bd,x+s*4.55,.012,z+(i?1:-1)*(l/2-.2),.38,.02,.38,0,PI/4)
 }
 for(let i=0;i<70;i++)shape(cube,i%2?0xeec183:0xffe1a7,x+rand()*9,.007,z+(rand()-.5)*l,.06+rand()*.22,.006,.045,rand()*3)
 for(let i of [-1,1]){
 shape(cube,0xfaf0cb,x,.012,z+i*(l/2-.22),9,.014,.16)
 shape(cube,0x994323,x,.012,z+i*(l/2-.075),9.65,.012,.14)
 if(i<0&&p.end<725)for(let m=-4;m<=4;m++)for(let r of [-1,1])shape(cube,0x147f86,x+m+r*.13,.022,z-l/2+.59,.36,.008,.095,-r*.62)
 }
 for(let s of [-1,1])for(let m=-3;m<=3;m++){
 shape(cube,0xd69c66,x+s*3.7,.012,z+m*2,.33,.005,.33,PI/4)
 shape(cube,0xffe5ab,x+s*3.7,.018,z+m*2,.16,.005,.16,PI/4)
 }
 }
 for(let s of [-1,1]){
 const near=j<5?1:j<9?0:j<14?-1:0
 let x=s*(s===near?17:37),z=-d-24
 for(let i=0;i<14;i++)shape(stone,rock[i%4],x+s*rand()*6,-1,z+rand()*40-20,4+rand()*3,1+rand()*3,5,rand())
 if(s===near){
 for(let i=0;i<6;i++){let f=x+s*(i%2)*4;house(f,1,z+i*6-15,[0x00b5c6,0xffb12f,0xf27b61,0x1686cc,0xf8efe4,0xfac948][i]);palm(f-s*3,.48,z+i*6-13,5+rand()*3)}
 }else{
 shape(stone,0xce8056,x+s*10,-1,z,15,7+rand()*7,26)
 for(let i=0;i<4;i++)palm(x-s*3,.13,z+i*6-12,5+rand()*3)
 let bank=group,prev=batches;group=new T.Group();bank.add(group);batches=new Map()
 let bx=s*(13+rand()*9),bz=-d-15-rand()*12
 shape(stone,0x753424,bx,-1.36,bz,2.7,.5,.69)
 shape(cube,0xf8e6be,bx,-1.07,bz,3.8,.2,.91)
 shape(pole,0x865139,bx,1,bz,.06,4.9,.06,0,.52)
 shape(sail,0xfff9d8,bx,-1.13,bz,1.63,1.72,1.7);flush();moving.push({group,d:bz});group=bank;batches=prev
 }
 let bg=add(group,plane,vm,s*(near===s?32:48),8,-d-34);bg.scale.set(63,21,1);bg.rotation.y=-s*1.09
 }
 flush()
 }

 // --- Crocodile guards (Aswan only) ---
 const crocTex = [];
 const crocBase = url.replace(/aswan\/?$/, '') + 'assets/crocodile/';
 for (let i=1;i<=20;i++){
  try {
   const t = await loader.loadAsync(crocBase + 'crocodile_' + String(i).padStart(2,'0') + '.png');
   t.colorSpace = T.SRGBColorSpace; crocTex.push(t);
  } catch {
   // keep frame slot empty; guard will fallback
  }
 }
 // frame helpers (0-based)
 const F = {
  GUARD_SIDE:[0,4,5,13,19], // 01,05,06,14,20
  GUARD_FRONT:[1,2,3], // 02,03,04
  BACK:6, // 07
  THREAT:7, // 08
  AIM1:8, AIM2:10, // 09,11
  STAB_FWD:9, // 10
  STAB_SIDE:11, // 12
  SWEEP:12, // 13
  ROAR:14, // 15
  LUNGE:15, // 16
  HIT:16, DOWN:17, GETUP:18, ANGRY:19
 };
 function makeCroc(x,y,z,opts={}){
  const g=new T.Group(); g.position.set(x,y,z); root.add(g);
  const mat=new T.SpriteMaterial({map:crocTex[0], transparent:true, depthWrite:false});
  materials.add(mat);
  const sp=new T.Sprite(mat);
  const sc=2.9; sp.scale.set(sc,sc,1); sp.position.y=sc*0.45; g.add(sp);
  const home=new T.Vector3(x,y,z);
  return {
   group:g, sprite:sp, mat, home, baseX:x, baseZ:z, baseY:y,
   current:new T.Vector3(x,y+1.1,z),
   facing: opts.facing || 1, // 1 right, -1 left
   mode: opts.mode || 'side', // side/front
   state:'guard', stateT:0, frameT:0, frameI:0,
   bobPhase:rand()*Math.PI*2,
   stepDir:1, stepT: 1.5+rand()*2.5, stepOffset:0,
   cooldown: 1+rand()*1.5, warnT:0, aimPhase:0,
   attackActive:false, attackDidHit:false, lungeT:0, lungeBack:false,
   playerWasNear:false, roarT:0, returnT:0,
   hitCooldown:0, // prevents same croc re-hit lockout timer
   activeDist: 95,
  };
 }
 const crocodiles=[];
 // 5 crocodile guards spread across Aswan; the final obstacle is the boss at 680 m.
 crocodiles.push(makeCroc(path(90)+2.4, 0, -90, {facing:-1, mode:'side'}));      // near Nile bank / road edge
 crocodiles.push(makeCroc(path(200)-2.6, 0, -200, {facing:1, mode:'front'}));    // in front of Nubian houses area
 crocodiles.push(makeCroc(path(320)+2.8, 0, -320, {facing:-1, mode:'side'}));    // among palms / near boats side
 crocodiles.push(makeCroc(path(440)-1.6, 0, -440, {facing:1, mode:'side'}));     // on the road itself (slightly offset)
 crocodiles.push(makeCroc(path(560)+2.5, 0, -560, {facing:-1, mode:'front'}));   // among palms / houses
 // Final crocodile slot replaced by the fire-breathing boss at 680 m.

 function setCrocFrame(c, idx){
  c.frameI=idx;
  c.mat.map = crocTex[idx] || crocTex[0];
  c.mat.needsUpdate = true;
 }
 function facePlayer(c, player){
  if(!player) return;
  const dx = player.x - c.group.position.x;
  if (Math.abs(dx) > 0.15) c.facing = dx >= 0 ? 1 : -1;
 }
 function setFacingScale(c){
  const base=2.9;
  // front/back frames should not be mirrored oddly; side frames flip by facing
  const sideFrames = new Set([0,4,5,13,19,7,8,9,10,11,12,14,15,16,17,18]);
  const flip = sideFrames.has(c.frameI) ? (c.facing < 0 ? -1 : 1) : 1;
  c.sprite.scale.x = base * flip;
  c.sprite.scale.y = base;
 }
 function dist2D(a,b){ const dx=a.x-b.x, dz=a.z-b.z; return Math.sqrt(dx*dx+dz*dz); }

 function updateCroc(c, dt, time, player, playerDist){
  c.hitCooldown = Math.max(0, c.hitCooldown - dt);
  const nearToCamera = Math.abs(( -c.baseZ) - playerDist) < c.activeDist;
  c.group.visible = nearToCamera;
  if (!nearToCamera) { c.attackActive=false; return; }

  c.stateT += dt;
  c.frameT += dt;
  c.cooldown = Math.max(0, c.cooldown - dt);

  const px = player ? player.x : c.baseX;
  const pz = player ? player.z : c.baseZ;
  const dx = px - c.group.position.x;
  const dz = pz - c.group.position.z;
  const d = Math.sqrt(dx*dx+dz*dz);
  const inRange = d < 8.0;
  const farAway = d > 10.5;

  // small bob
  const bob = Math.sin(time*2.2 + c.bobPhase) * 0.04;

  if (c.state === 'guard') {
   c.attackActive = false;
   // idle frames
   const guardFrames = c.mode === 'front' ? F.GUARD_FRONT : F.GUARD_SIDE;
   if (c.frameT > 0.28) { c.frameT=0; setCrocFrame(c, guardFrames[Math.floor(time*1.2 + c.bobPhase) % guardFrames.length]); }
   // side-to-side guard movement like other map monsters
   const t = time * 1.0 + c.bobPhase;
   c.stepOffset = Math.sin(t) * 2.0;
   c.group.position.x = c.baseX + c.stepOffset;
   c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt * 2);
   c.group.position.y = c.baseY + Math.abs(Math.sin(t * 2)) * 0.04;
   c.facing = Math.cos(t) >= 0 ? 1 : -1;
   if (c.mode !== 'front') {
    // keep default facing but slight look
    // no-op; facing stays as patrol/guard
   } else {
    // front guard can still face player subtly by switching not necessary
   }
   if (inRange && c.cooldown <= 0) { c.state='alert'; c.stateT=0; c.frameT=0; c.playerWasNear=true; facePlayer(c, player); setCrocFrame(c, F.THREAT); }
  }
  else if (c.state === 'alert') {
   c.attackActive=false;
   facePlayer(c, player);
   c.group.position.x += (c.baseX + c.stepOffset - c.group.position.x) * Math.min(1, dt*1.5);
   c.group.position.y = c.baseY + bob;
   setCrocFrame(c, F.THREAT);
   if (farAway) { c.state='guard'; c.stateT=0; }
   else if (c.stateT > 0.45) { c.state='aim'; c.stateT=0; c.frameT=0; c.aimPhase=0; setCrocFrame(c, F.AIM1); }
  }
  else if (c.state === 'aim') {
   c.attackActive=false;
   facePlayer(c, player);
   c.group.position.y = c.baseY + bob;
   if (c.stateT < 0.25) setCrocFrame(c, F.AIM1);
   else setCrocFrame(c, F.AIM2);
   if (farAway) { c.state='guard'; c.stateT=0; }
   else if (c.stateT > 0.55) {
    // choose attack
    c.state='attack'; c.stateT=0; c.frameT=0; c.attackDidHit=false; c.attackActive=true; c.lungeT=0; c.lungeBack=false;
    const adx = px - c.group.position.x; const adz = pz - c.group.position.z;
    const side = Math.abs(adx) > Math.abs(adz) * 0.8 && Math.abs(adx) > 0.7;
    const front = Math.abs(adz) > Math.abs(adx) * 0.7;
    if (side && !front) { c.attackKind='side'; setCrocFrame(c, F.STAB_SIDE); }
    else if (front) { c.attackKind='fwd'; setCrocFrame(c, F.STAB_FWD); }
    else { c.attackKind = Math.random() < 0.5 ? 'sweep' : 'fwd'; setCrocFrame(c, c.attackKind==='sweep'?F.SWEEP:F.STAB_FWD); }
    // occasional lunge bite follow-up decision
    c.doLunge = Math.random() < 0.35;
    facePlayer(c, player);
   }
  }
  else if (c.state === 'attack') {
   c.attackActive = c.stateT < 0.35; // active hit window
   const lungeSpeed = 4.2;
   if (c.attackKind === 'fwd') {
    // short thrust toward player then return
    const dirZ = (pz - c.baseZ) >= 0 ? 1 : -1;
    if (c.stateT < 0.18) c.group.position.z += dirZ * lungeSpeed * dt * 0.8;
    else c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt*4);
    setCrocFrame(c, F.STAB_FWD);
   } else if (c.attackKind === 'side') {
    const dirX = c.facing;
    if (c.stateT < 0.18) c.group.position.x += dirX * lungeSpeed * dt * 0.8;
    else c.group.position.x += (Math.max(c.baseX-2,Math.min(c.baseX+2,c.baseX + c.stepOffset)) - c.group.position.x) * Math.min(1, dt*4);
    setCrocFrame(c, F.STAB_SIDE);
   } else if (c.attackKind === 'sweep') {
    if (c.stateT < 0.18) c.group.position.x += c.facing * 1.5 * dt;
    else c.group.position.x += (c.baseX + c.stepOffset - c.group.position.x) * Math.min(1, dt*4);
    setCrocFrame(c, F.SWEEP);
   } else if (c.attackKind === 'lunge') {
    // short lunge bite then return home
    c.attackActive = c.stateT < 0.4;
    const tx = c.lungeTargetX ?? c.baseX;
    const tz = c.lungeTargetZ ?? c.baseZ;
    if (!c.lungeBack && c.stateT < 0.25) {
     c.group.position.x += (tx - c.group.position.x) * Math.min(1, dt*6);
     c.group.position.z += (tz - c.group.position.z) * Math.min(1, dt*6);
    } else {
     c.lungeBack = true;
     c.group.position.x += (c.baseX + c.stepOffset - c.group.position.x) * Math.min(1, dt*3.5);
     c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt*3.5);
    }
    setCrocFrame(c, F.LUNGE);
   }
   c.group.position.y = c.baseY + bob;
   if (c.stateT > 0.42 && c.doLunge && c.attackKind !== 'lunge') {
    // follow-up lunge bite, short
    c.state='attack'; c.stateT=0; c.attackKind='lunge'; c.doLunge=false; c.attackActive=true; c.lungeBack=false;
    const dirX = (px - c.group.position.x); const dirZ = (pz - c.group.position.z); const len=Math.hypot(dirX,dirZ)||1;
    c.lungeTargetX = c.group.position.x + (dirX/len)*1.2;
    c.lungeTargetZ = c.group.position.z + (dirZ/len)*1.2;
    setCrocFrame(c, F.LUNGE);
   } else if (c.stateT > 0.55) {
    // if player passed without touch
    const passed = !c.attackDidHit && (d < 3.0 ? false : true);
    if (passed && d < 9) { c.state='roar'; c.stateT=0; c.attackActive=false; setCrocFrame(c,F.ROAR); }
    else { c.state='cooldown'; c.stateT=0; c.attackActive=false; c.cooldown = 1.1 + rand()*0.7; }
   }
  }
  else if (c.state === 'roar') {
   c.attackActive=false;
   setCrocFrame(c, F.ROAR);
   c.group.position.x += (c.baseX + c.stepOffset - c.group.position.x) * Math.min(1, dt*2);
   c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt*2);
   c.group.position.y = c.baseY + bob;
   if (c.stateT > 0.7) { c.state='cooldown'; c.stateT=0; c.cooldown = 0.9 + rand()*0.6; }
  }
  else if (c.state === 'cooldown') {
   c.attackActive=false;
   const guardFrames = c.mode === 'front' ? F.GUARD_FRONT : F.GUARD_SIDE;
   if (c.frameT > 0.28) { c.frameT=0; setCrocFrame(c, guardFrames[Math.floor(time*1.2 + c.bobPhase) % guardFrames.length]); }
   c.group.position.x += (c.baseX + c.stepOffset - c.group.position.x) * Math.min(1, dt*2);
   c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt*2);
   c.group.position.y = c.baseY + bob;
   if (farAway) { c.state='guard'; c.stateT=0; }
   else if (c.cooldown <= 0) { c.state = inRange ? 'alert' : 'guard'; c.stateT=0; if(c.state==='alert'){ facePlayer(c,player); setCrocFrame(c,F.THREAT);} }
  }
  else if (c.state === 'hit') {
   c.attackActive=false;
   if (c.stateT < 0.25) setCrocFrame(c, F.HIT);
   else { c.state='down'; c.stateT=0; setCrocFrame(c,F.DOWN); }
   c.group.position.y = c.baseY;
  }
  else if (c.state === 'down') {
   c.attackActive=false; setCrocFrame(c, F.DOWN);
   if (c.stateT > 1.0) { c.state='getup'; c.stateT=0; setCrocFrame(c,F.GETUP); }
  }
  else if (c.state === 'getup') {
   c.attackActive=false;
   if (c.stateT < 0.2) setCrocFrame(c, F.GETUP); else setCrocFrame(c, F.ANGRY);
   c.group.position.x += (c.baseX - c.group.position.x) * Math.min(1, dt*2);
   c.group.position.z += (c.baseZ - c.group.position.z) * Math.min(1, dt*2);
   if (c.stateT > 0.7) { c.state='cooldown'; c.stateT=0; c.cooldown=0.8; }
  }

  setFacingScale(c);
  c.current.set(c.group.position.x, c.baseY + 1.1, c.group.position.z);
 }

 function markCrocHitPlayer(c){ c.attackDidHit = true; c.attackActive=false; c.state='cooldown'; c.stateT=0; c.cooldown = 1.3 + rand()*0.6; c.hitCooldown = 1.2; }
 function hitCroc(c){ if(c.state==='hit'||c.state==='down'||c.state==='getup') return; c.state='hit'; c.stateT=0; c.attackActive=false; setCrocFrame(c,F.HIT); }

 const boss = await createAswanBoss({
  root, loader, baseUrl: url, difficulty: opts.difficulty || 'medium',
  x: path(680), z: -680,
 });

 function update(distance,time,dt=0.016,player){
 for(let o of moving){o.group.position.y=.072*sin(time*1.8+o.d);o.group.position.x=2*sin(time*.21+o.d)}
 clock.value=time;sky.position.z=-distance
 for(const c of crocodiles) updateCroc(c, dt, time, player, distance);
 boss.update(distance, time, dt, player);
 for(let j=0;j<chunks.length;j++)chunks[j].visible=j*40<distance+150&&j*40>distance-65
 }
 update(0,0,0,null)
 return {root,update,crocodiles,boss,setBossDifficulty(d){boss.setDifficulty(d)},markCrocHitPlayer,hitCroc,dispose(){boss.dispose();root.removeFromParent();root.traverse(o=>{if(o.isInstancedMesh)o.dispose()});for(let m of materials)m.dispose();for(let g of geos)g.dispose();for(let t of crocTex)t.dispose?.();village.dispose();temple.dispose();[scene.background,scene.fog]=old}}
}

const key='runningClouds.chapter2.aswan'
let sessionOpen=false
export function onSkywayVictory(){sessionOpen=true;try{localStorage.setItem(key,'1')}catch{}}
export function isAswanUnlocked(){try{return sessionOpen||localStorage.getItem(key)==='1'}catch{return sessionOpen}}
export function newAswanRun(){
 const collected=new Set()
 return {collect(id){if(!Number.isInteger(id)||id<0||id>=motes.length||collected.has(id))return false;collected.add(id);return true},
 get score(){return collected.size},
 has(id){return collected.has(id)},finished(x,d){return d>=length&&floorAt(x,d)!==null}}
}
