'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('./ground-engine');

const validInput=()=>({
  layers:E.cloneLayers(E.PROFILES[0].layers),
  gw:1,mw:7.2,pga:0.4,
  building:{bh:9,bw:10,df:50}
});

test('the supplied eight synthetic profiles and all 36 supplied locations are present',()=>{
  assert.equal(E.PROFILES.length,8);
  assert.equal(E.PT.length,36);
  assert.deepEqual(E.PROFILES[0].layers,[[2,6,60,1],[6,7,30,0],[10,12,20,0],[15,22,15,0],[20,28,10,0]]);
  assert.deepEqual(E.PT[0],['Adapazarı (merkez)','Sakarya',40.78,30.4,0,1]);
  assert.deepEqual(E.PT[35],['Gölpazarı','Bilecik',40.28,30.31,2,6]);
});

test('input validation enforces water, magnitude, PGA, layer order and building dimensions',()=>{
  assert.deepEqual(E.validate(validInput()),[]);
  const bad=validInput();
  bad.gw=-1;bad.mw=11;bad.pga=0;bad.layers=[[5,2,101,0],[4,3,20,0]];
  bad.building={bh:0,bw:0,df:101};
  assert.ok(E.validate(bad).length>=8);
});

test('CRR and FS follow the null guards for deep correction, groundwater, clay and zero magnitude',()=>{
  assert.equal(E.crr(100,0,100),null);
  assert.equal(E.fsAt(0.5,[2,6,10,0],1,7.2,0.4),null);
  assert.equal(E.fsAt(2,[2,6,60,1],1,7.2,0.4),null);
  assert.equal(E.fsAt(2,[2,6,10,0],1,0,0.4),null);
  assert.ok(E.crr(12,15,100)>0);
});

test('liquefaction profile samples the first 20 m and retains one minimum FS per layer',()=>{
  const result=E.liquefaction(E.PROFILES[0].layers,1,7.2,0.4);
  assert.ok(result.samples.length>0);
  assert.equal(result.minima.length,E.PROFILES[0].layers.length);
  assert.ok(result.lpi>=0);
  assert.equal(result.depth,20);
});

test('settlement and assessment return finite scenario values and the requested damage classes',()=>{
  const result=E.calculate(validInput());
  assert.equal(result.valid,true);
  assert.ok(Number.isFinite(result.settlement));
  assert.ok(Number.isFinite(result.assessment.ang));
  assert.ok(Number.isFinite(result.assessment.dr));
  assert.equal(E.assess(0.001,50,10).class.name,'Hasar yok');
  assert.equal(E.assess(0.7,50,10).class.name,'Çok ağır');
});

test('the first-eight-metre compaction splits a crossing layer and leaves clay unchanged',()=>{
  const layers=[[4,5,70,1],[12,10,20,0],[20,18,10,0]];
  assert.deepEqual(E.improveLayers(layers,8),[[4,5,70,1],[8,30,20,0],[12,10,20,0],[20,30,10,0]]);
});

test('interventions apply drainage, compaction, raft and pile parameters',()=>{
  const input=validInput();
  const drainage=E.applyIntervention(input,{dgw:2});
  const compact=E.applyIntervention(input,{imp:8});
  const raft=E.applyIntervention(input,{dfm:0.5});
  const pile=E.applyIntervention(input,{Sm:0.15,dfm:0.3});
  assert.equal(drainage.gw,3);
  assert.ok(compact.valid);
  assert.equal(compact.lp.samples.length,input.layers.reduce((sum,l)=>sum+Math.ceil((l[0]-(input.layers[input.layers.indexOf(l)-1]?.[0]||0))/.1),0));
  assert.equal(raft.dfm,0.5);
  assert.equal(pile.Sm,0.15);
  assert.equal(pile.dfm,0.3);
});

test('weighted neighbourhood profile returns ten two-metre layers and capped N60 values',()=>{
  const profile=E.avgProfile(40.78,30.4);
  assert.equal(profile.layers.length,10);
  assert.equal(profile.layers[0][0],2);
  assert.equal(profile.layers[9][0],20);
  assert.ok(profile.gw>=0);
  assert.ok(profile.layers.every(layer=>layer[1]<=60));
  assert.equal(profile.neighbors.length,5);
});

test('structural checks are severity ordered and region summary covers PT plus custom points',()=>{
  const result=E.calculate(validInput());
  const warnings=E.structureWarnings({concrete:20,steel:'S220',columnShort:25,columnLong:40,bars:3,barDia:12,stirrupDia:6,stirrupSpacing:20,beamWidth:20,beamHeight:25,foundation:'isolated',pileDepth:5},result,{});
  assert.equal(warnings[0].level,'danger');
  assert.equal(warnings[warnings.length-1].level,'info');
  const region=E.regionSummary(validInput().building,7.2,0.4,[{name:'Özel',lat:40.7,lon:30.4}]);
  assert.equal(region.count,37);
  assert.equal(region.top.length,5);
  assert.equal(region.distribution.reduce((sum,item)=>sum+item.count,0),37);
});
