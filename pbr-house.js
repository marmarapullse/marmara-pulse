(()=>{'use strict';
const $=id=>document.getElementById(id);
let THREE=null,preview=null,stage=null,state={floors:4,t:0,amp:0,yaw:-.38,mode:'3d'},raf=0,last=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function mat(color,roughness=.78,metalness=0,extra={}){return new THREE.MeshStandardMaterial({color,roughness,metalness,...extra})}
function box(parent,w,h,d,x,y,z,material,cast=true,receive=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=receive;parent.add(m);return m}
function line(parent,a,b,r,material){const v=new THREE.Vector3(...a),w=new THREE.Vector3(...b),dir=w.clone().sub(v);const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,dir.length(),8),material);mesh.position.copy(v).add(w).multiplyScalar(.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());mesh.castShadow=true;parent.add(mesh);return mesh}
function makeHouse(target,isPreview){
 const scene=new THREE.Scene();scene.background=new THREE.Color('#dce7ec');scene.fog=new THREE.Fog('#dce7ec',32,75);
 const camera=new THREE.PerspectiveCamera(34,1,.1,150);camera.position.set(13,10,17);
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;renderer.domElement.className='soil-pbr-canvas';renderer.setClearColor('#dce7ec',1);
 target.insertBefore(renderer.domElement,target.firstChild);
 scene.add(new THREE.HemisphereLight('#e9f5ff','#8c7860',2.05));
 const sun=new THREE.DirectionalLight('#fff0d9',3.1);sun.position.set(-12,20,14);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-18;sun.shadow.camera.right=18;sun.shadow.camera.top=22;sun.shadow.camera.bottom=-16;sun.shadow.bias=-.00025;scene.add(sun);
 const fill=new THREE.DirectionalLight('#9fc9e5',1.1);fill.position.set(12,8,-12);scene.add(fill);
 const root=new THREE.Group();scene.add(root);
 const groundMat=mat('#8a9b88',1),roadMat=mat('#59636a',.95),curbMat=mat('#d4d6d0',.9),soilMats=['#b99c78','#927d65','#788579','#667a75'].map(c=>mat(c,1)),concrete=mat('#bfc8ca',.85),concreteDark=mat('#89989b',.9),wall=mat('#e7e1d5',.82),wallSide=mat('#c4d0d0',.86),trim=mat('#f7f4ea',.42),roofMat=mat('#596d78',.76),glass=mat('#37647b',.18,.35,{transparent:true,opacity:.92,metalness:.25}),glassLit=mat('#a9d2df',.22,.15),metal=mat('#4b5d66',.42,.7),wood=mat('#8a6042',.62),green=mat('#526e54',.95);
 const floors=clamp(Number(state.floors)||4,1,12),floorH=2.75,W=7.2,D=5.5,H=floors*floorH,front=D/2;
 // landscaped plot, street and neighboring context
 box(root,28,.24,22,0,-.28,0,groundMat,false,true);
 box(root,28,.12,5,0,-.1,10.2,roadMat,false,true);
 for(let k=-2;k<=2;k++)box(root,.18,.04,.5,k*2.2,-.015,10.2,mat('#e5dfbf',.9),false,false);
 box(root,10,.22,8,-10,-.1,-2,mat('#b9c5c0',1),false,true);
 box(root,10,.22,8,10,-.1,-2,mat('#b9c5c0',1),false,true);
 // soil strata: split around the front cutaway so the footing system remains visible
 const soilDepth=5.2,band=soilDepth/4;
 for(let i=0;i<4;i++){
  const y=-.4-band*(i+.5);
  box(root,8.5,band,13,-7.5,y,-1,soilMats[i],false,true);
  box(root,8.5,band,13,7.5,y,-1,soilMats[i],false,true);
  box(root,24,band,3.2,0,y,-5.9,soilMats[i],false,true);
  box(root,9,.12,.42,0,-.4-band*(i+1),5.35,soilMats[i],false,true);
 }
 // narrow strata seams at the exposed cutaway edge
 for(let i=1;i<4;i++)box(root,9,.035,.44,0,-.4-band*i,5.35,mat('#d2c1a5',.95),false,false);
 // footing pads and reinforced concrete grade beams
 box(root,8,.38,6.2,0,-.22,0,concrete,false,true);
 for(let x of [-2.75,0,2.75])for(let z of [-2,2]){box(root,.8,.55,.8,x,-.65,z,concreteDark);box(root,.38,2.25,.38,x,-1.95,z,concrete)}
 box(root,7.8,.24,.32,0,-.48,0,concreteDark);box(root,.32,.24,5.8,0,-.48,0,concreteDark);
 // building shell, floor bands, facade and side
 box(root,W,H,D,0,H/2,0,wall);
 box(root,W+.08,.24,D+.08,0,.12,0,concrete);
 for(let f=1;f<floors;f++)box(root,W+.12,.16,D+.12,0,f*floorH,0,concrete);
 // side facade cladding panels
 box(root,.035,H,D-.15,-W/2-.02,H/2,0,wallSide,false,true);
 // front pilasters / structural frame
 for(let x of [-W/2+.18,W/2-.18])box(root,.22,H+.05,.24,x,H/2,front+.06,concrete);
 for(let f=0;f<=floors;f++)box(root,W+.12,.12,.22,0,f*floorH,front+.05,concreteDark);
 // windows, frames, balconies and balcony rails
 for(let f=0;f<floors;f++){
  const y=f*floorH+.55,winH=1.28,winW=1.18;
  for(let j=0;j<3;j++){
   const x=-2.15+j*2.15;
   box(root,winW+.12,winH+.12,.12,x,y+.72,front+.095,trim,false,true);
   box(root,winW,winH,.055,x,y+.72,front+.17,glass,false,false);
   box(root,.045,winH,.035,x,y+.72,front+.205,metal,false,false);
   box(root,winW,.045,.035,x,y+.72,front+.205,metal,false,false);
   box(root,.04,winH,.04,x,y+.72,front+.22,glassLit,false,false);
   // balcony slab, returns, top rail and vertical balusters
   const bz=front+.82,bw=1.7;
   box(root,bw,.13,1.15,x,y+.05,bz,concrete);
   for(let z of [front+.28,front+1.36])box(root,.08,.95,.08,x,y+.57,z,metal);
   line(root,[x-bw/2,y+.96,front+.28],[x+bw/2,y+.96,front+.28],.035,metal);
   for(let q=0;q<7;q++)box(root,.035,.78,.035,x-bw/2+q*bw/6,y+.52,front+.28,metal,false,false);
   // warm interior ceiling glow behind glass
   box(root,winW*.72,.07,.025,x,y+.2,front+.235,glassLit,false,false);
  }
  // side elevation windows
  for(let j=0;j<2;j++){const z=-1.35+j*2.5;box(root,.055,1.2,1.05,W/2+.045,y+.72,z,glass,false,false);box(root,.07,1.3,1.15,W/2+.075,y+.72,z,trim,false,false)}
 }
 // ground floor entrance, door, canopy and path
 box(root,1.5,2.25,.1,-.15,1.16,front+.12,wood,false,true);box(root,.52,1.9,.04,-.38,1.1,front+.19,glassLit,false,false);box(root,.08,.08,.06,.42,1.05,front+.22,metal,false,false);
 box(root,2.3,.16,1.05,-.1,2.35,front+.45,concreteDark);box(root,.08,1.8,.08,-1.65,.9,front+.2,concrete);box(root,.08,1.8,.08,1.4,.9,front+.2,concrete);
 // roof deck, parapet, stair headhouse, tank and solar panels
 box(root,W+.3,.2,D+.3,0,H+.1,0,concrete);
 box(root,W+.28,.75,.18,0,H+.52,front,wallSide);box(root,W+.28,.75,.18,0,H+.52,-front,wallSide);
 box(root,.18,.75,D, -W/2,H+.52,0,wallSide);box(root,.18,.75,D,W/2,H+.52,0,wallSide);
 box(root,2.5,1.45,2.1,-1.75,H+.92,-.75,wallSide);box(root,2.56,.12,2.16,-1.75,H+1.7,-.75,roofMat);
 const tank= new THREE.Mesh(new THREE.CylinderGeometry(.48,.48,1.25,24),mat('#dce4e3',.38));tank.position.set(2.15,H+.95,-1.25);tank.castShadow=true;root.add(tank);
 for(let j=0;j<2;j++){const panel=box(root,1.35,.07,1.05,.6+j*1.45,H+.25,-.2,mat('#244d68',.28,.65),false,false);panel.rotation.x=-.12}
 // front garden, trees and walkway
 box(root,3.2,.16,3.2,-6,-.04,1,mat('#d4d2c8',.9),false,true);
 for(const x of [-5.7,5.7]){const trunk=mat('#75563d',.95);box(root,.28,1.6,.28,x,.7,2.5,trunk);const crown=new THREE.Mesh(new THREE.SphereGeometry(1.05,14,12),green);crown.position.set(x,2.05,2.5);crown.scale.set(1,1.2,1);crown.castShadow=true;root.add(crown)}
 const labelGroup=new THREE.Group();root.add(labelGroup);
 const rig=new THREE.Group();rig.add(root);scene.add(rig);
 const targetPoint=new THREE.Vector3(0,H*.48,0);camera.lookAt(targetPoint);
 let azimuth=.65,polar=.95,distance=isPreview?22:26,drag=null,autoRotate=isPreview;
 const resize=()=>{const r=target.getBoundingClientRect();if(r.width<20||r.height<20)return;renderer.setSize(r.width,r.height,false);camera.aspect=r.width/r.height;camera.updateProjectionMatrix()};
 const update=(v={})=>{state={...state,...v};if(v.auto!==undefined)autoRotate=!!v.auto;const now=clamp(Number(state.floors)||floors,1,12),p=clamp(Number(state.amp)||0,0,10),t=Math.max(0,Number(state.t)||0);if(now!==floors)return false;const drift=Math.sin(t*7.2)*p*.006,tilt=Math.sin(t*5.4)*p*.0008;rig.position.set(drift, -Math.min(1,t/20*p*.012),0);rig.rotation.z=tilt;rig.rotation.y=0;return true};
 const pointerDown=e=>{e.stopPropagation();drag={x:e.clientX,y:e.clientY,azimuth,polar};renderer.domElement.setPointerCapture?.(e.pointerId)};
 const pointerMove=e=>{if(!drag)return;e.stopPropagation();azimuth=drag.azimuth-(e.clientX-drag.x)*.008;polar=clamp(drag.polar+(e.clientY-drag.y)*.006,.35,1.38)};
 const pointerUp=e=>{e.stopPropagation();drag=null};
 renderer.domElement.addEventListener('pointerdown',pointerDown);renderer.domElement.addEventListener('pointermove',pointerMove);renderer.domElement.addEventListener('pointerup',pointerUp);renderer.domElement.addEventListener('pointercancel',pointerUp);
 renderer.domElement.addEventListener('wheel',e=>{e.preventDefault();distance=clamp(distance*(e.deltaY>0?1.08:.92),isPreview?13:15,42)},{passive:false});
 const render=(ts)=>{if(!renderer.domElement.isConnected)return;const dt=Math.min(.05,(ts-last)/1000||0);last=ts;if(autoRotate)azimuth+=dt*.035;const r=clamp(distance*Number(state.zoom||1),12,48);camera.position.set(Math.sin(azimuth)*Math.sin(polar)*r,H*.42+Math.cos(polar)*r,Math.cos(azimuth)*Math.sin(polar)*r);camera.lookAt(targetPoint);update();renderer.render(scene,camera);requestAnimationFrame(render)};
 const ro=new ResizeObserver(resize);ro.observe(target);resize();requestAnimationFrame(render);
 return {update,renderer,scene,camera,target,ro,isPreview};
}
function boot(){
 if(!window.THREE)return;THREE=window.THREE;
 const p=$('soil-building-canvas'),s=$('soil-canvas');
 if(p){const host=p.parentElement;preview=makeHouse(host,true);p.style.display='none';host.classList.add('soil-pbr-ready')}
 if(s){const host=s.parentElement;stage=makeHouse(host,false);s.style.display='none';host.classList.add('soil-pbr-ready')}
 window.MarmaraPulsePBR={
  update(v={}){state={...state,...v};if(preview&&!preview.update({...v,auto:true})){const host=preview.target;preview.ro.disconnect();preview.renderer.dispose();preview.renderer.domElement.remove();preview=makeHouse(host,true)}if(stage&&!stage.update({...v,auto:false})){const host=stage.target;stage.ro.disconnect();stage.renderer.dispose();stage.renderer.domElement.remove();stage=makeHouse(host,false)}},
  mode(v){if(!stage)return;stage.target.querySelector('canvas')?.style.setProperty('display',v==='3d'?'block':'none');const fallback=$('soil-canvas');if(fallback)fallback.style.display=v==='2d'?'block':'none'},
  available:true
 };
 window.dispatchEvent(new CustomEvent('mp-pbr-ready'));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();