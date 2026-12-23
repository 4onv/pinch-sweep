import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import app from './pinch.js';
const {header,audit,csv,duties}=app;
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8').replaceAll('\r','').trim();
const cross=read('synthetic.csv'),plateau=read('plateau.csv');
function data(h,c){
  return [header,...h.map(row=>'hot,'+row),...c.map(row=>'cold,'+row)].join('\n');
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);
test('standalone examples agree with the CLI fixtures',()=>{
  for(const f of [cross,plateau])assert.ok(read('index.html').includes(f));
});
test('reproduce the published original duty discrepancies without inventing a profile',()=>{
  const b=duties('4688.530','4372.829','7116.719');
  assert.equal(b.hotErrorKW,-315.701);assert.equal(b.coldErrorKW,2428.189);
  assert.equal(b.match,false);
  assert.equal(duties('1.000000',1,'1.0').match,true);
});
test('unequal sampling grids and a hot reversal reveal an internal cross',()=>{
  const {status,profile:p}=audit(cross,1000);
  assert.equal(status,'cross');assert.equal(p.endsPass,true);
  assert.equal(p.atKW,600);assert.equal(p.minGapK,-10);
  assert.deepEqual(p.rows.map(x=>x.qKW),[0,200,250,600,1000]);
  assert.deepEqual(p.rows[1].hotRows,[5,4]);
  assert.deepEqual(p.rows[2].coldRows,[7,8]);
  assert.equal(p.rows[2].gapK,6.875);
  close(p.crosses[0].fromKW,250+350*6.875/16.875);
  close(p.crosses[0].toKW,600+400*10/35);
  close(p.below[0].fromKW,200*30/35);
  close(p.below[0].toKW,600+400*20/35);
});
test('mismatched or equally wrong duty endpoints prevent a profile comparison',()=>{
  for(const [s,q] of [[cross,999],[cross.replace('hot,1000','hot,999.999999'),1000],[cross.replace('cold,1000','cold,1001'),1000]]){
    const result=audit(s,q);
    assert.equal(result.status,'duty-mismatch');assert.equal(result.profile,null);
    assert.throws(()=>csv(result),/mismatch/);
  }
});
test('phase plateaus and threshold equality',()=>{
  const r=audit(plateau,600,12);
  assert.equal(r.status,'pass');assert.equal(r.profile.minGapK,12);
  assert.equal(r.profile.atKW,480);assert.deepEqual(r.profile.below,[]);
  assert.equal(audit(plateau,600,12.000001).status,'below-target');
});
test('zero approach is not negative and equal minima pick the first',()=>{
  const t=data([[0,60],[10,20]],[[0,20],[10,60]]);
  assert.equal(audit(t,10,0).status,'pass');
  const p=audit(t,10,1).profile;
  assert.equal(p.atKW,0);assert.deepEqual(p.crosses,[]);
  assert.deepEqual(p.below,[{fromKW:0,toKW:10}]);
});
test('equality at a knot splits two strict violations',()=>{
  const t=data([[0,40],[5,40],[10,30]],[[0,25],[5,30],[10,35]]);
  assert.deepEqual(audit(t,10,10).profile.below,[{fromKW:0,toKW:5},{fromKW:5,toKW:10}]);
});
test('negative temperatures and exact interpolation near a target',()=>{
  const t=data([[0,-79],[3,-80]],[[0,-91],[1,-89.666667],[3,-89]]);
  assert.equal(audit(t,3,10).status,'pass');
  assert.equal(audit(t.replace('89.666667','89.666666'),3,10).status,'below-target');
});
test('a tiny negative gap survives cancellation even when displayed temperatures agree',()=>{
  const t=data([[0,800.000001],[100000000,800]],[[0,800],[99999999,800.000001],[100000000,800.000001]]);
  const r=audit(t,100000000,0);
  assert.equal(r.status,'cross');assert.equal(r.profile.rows[1].crossed,true);
  assert.ok(r.profile.minGapK<0);
});
test('a hot-side knot alone reveals a narrow internal cross',()=>{
  const t=data([[0,125],[4.999999,125],[5,99.999999],[10,99.999999]],[[0,80],[10,120]]);
  const p=audit(t,10,0).profile;
  assert.equal(p.endsPass,true);
  assert.deepEqual(p.rows[1].coldRows,[6,7]);
  assert.equal(p.atKW,5);
  assert.equal(p.minGapK,-0.000001);
  assert.ok(p.crosses[0].fromKW<5&&p.crosses[0].toKW>5);
  assert.ok(p.crosses[0].toKW-p.crosses[0].fromKW<0.000001);
});
test('100 differently sampled straight-line profiles match analytical limits',()=>{
  for(let i=1;i<=100;i++){
    const t=data([[0,200],[i,200-i],[150,50]],[[0,20],[150-i,20+150-i],[150,170]]);
    const p=audit(t,150,30).profile;
    assert.ok(p.rows.every(r=>r.gapK===30&&!r.below));
    assert.deepEqual(p.crosses,[]);
  }
});
test('CSV and tabular imports preserve physical source line numbers',()=>{
  const r=audit('\uFEFF'+cross.replaceAll(',','\t').replaceAll('\n','\r\n')+'\r\n',1000);
  assert.deepEqual(r,audit(cross,1000));
  const lines=csv(r).trim().split('\r\n');
  assert.equal(lines.length,6);
  assert.equal(lines[2],'200,85,80,5,10,true,false,L5 L4,L7');
});
test('reject malformed, nonphysical and reversed inputs',()=>{
  for(const s of [header,'bad',cross.replace('hot,0','hot,1'),cross.replace('cold,200','cold,0'),
    cross.replace('170','-274'),cross.replace('cold,600,105','cold,600,79'),
    cross.replace('hot,400,95','hot,400,180'),cross.replace('95','1e2'),cross.replace('95',''),
    cross.replace('95','1.0000001'),cross.replace('hot','__proto__'),'x'.repeat(150001)])
    assert.throws(()=>audit(s,1000));
  for(const v of ['0','-1','NaN','Infinity','1e3',''])assert.throws(()=>audit(cross,v));
  assert.throws(()=>audit(cross,1000,-1));
});
test('CLI separates numerical findings, mismatches and usage errors',()=>{
  const run=(...a)=>spawnSync(process.execPath,['pinch.js',...a],{cwd:new URL('.',import.meta.url),encoding:'utf8'});
  const r=run('synthetic.csv','1000');
  assert.equal(r.status,1);assert.deepEqual(JSON.parse(r.stdout),audit(cross,1000));
  const ok=run('plateau.csv','600','--csv');assert.equal(ok.status,0);assert.match(ok.stdout,/gap_k/);
  const miss=run('plateau.csv','599','--csv');assert.equal(miss.status,1);assert.equal(miss.stdout,'');
  assert.match(miss.stderr,/mismatch/);
  assert.equal(run('--duties','4688.530','4372.829','7116.719').status,1);
  assert.equal(run('synthetic.csv','-1').status,2);
});

test('endpoint-only sampling misses a cross and shifts the first minimum',()=>{
  const base=read('coarse.csv');
  assert.equal(app.endpoints(cross.replaceAll(',','\t')),base);
  const r=app.compare(base,cross,1000);
  assert.equal(r.reference.status,'pass');
  assert.equal(r.current.status,'cross');
  assert.deepEqual(r.change,{minGapK:-35,atKW:-400,statusChanged:true,newCross:true});
  assert.equal(app.compare(cross,base,1000).change.newCross,false);
  assert.equal(app.compare(base,base,1000,26).reference.status,'below-target');
});
test('unbalanced profiles retain diagnostics without comparison in either direction',()=>{
  for(const pair of [[plateau,cross],[cross,plateau]]){
    const r=app.compare(...pair,1000);
    assert.equal(r.comparable,false);
    assert.equal(r.change,null);
    assert.notEqual(r.reference.balance.match,r.current.balance.match);
  }
});
test('comparison uses exact minima before display rounding',()=>{
  const a=data([[0,100],[3,99]],[[0,0],[1,50],[3,50]]);
  const b=a.replace('hot,0,100','hot,0,100.000001');
  close(app.compare(a,b,3).change.minGapK,1e-6/3);
});
test('compare CLI returns machine-readable audits and distinguishes invalid arguments',()=>{
  const run=(...args)=>spawnSync(process.execPath,['pinch.js','--compare',...args],{encoding:'utf8'});
  const r=run('coarse.csv','synthetic.csv','1000');
  assert.equal(r.status,1);
  assert.equal(JSON.parse(r.stdout).change.newCross,true);
  assert.equal(run('coarse.csv','coarse.csv','1000','25').status,0);
  assert.equal(run('coarse.csv','synthetic.csv').status,2);
  assert.equal(run('coarse.csv','synthetic.csv','1000','--csv').status,2);
});
