'use strict';

const PinchSweep = (() => {
  const scale=1000000n;
  const header='side,q_kw,t_c';
  function fixed(value,label){
    const s=String(value).trim();
    if(!/^-?\d{1,9}(?:\.\d{1,6})?$/.test(s))
      throw Error(label+' needs a plain decimal with up to 9 integer and 6 fractional digits.');
    const [n,f='']=s.replace(/^-/,'').split('.');
    return BigInt(n+f.padEnd(6,'0'))*(s.startsWith('-')?-1n:1n);
  }
  function positive(value,label){
    const q=fixed(value,label);
    if(q<=0n)throw Error(label+' must be positive.');
    return q;
  }
  // Rates and temperatures use millionths. All decisions precede Number conversion.
  function display(n,d=1n){
    if(n%d===0n)return Number(n/d)/Number(scale);
    return Number((Number(n)/Number(d*scale)).toPrecision(15));
  }
  function closure(solved,hot,cold){
    return {solvedKW:display(solved),hotKW:display(hot),coldKW:display(cold),
      hotErrorKW:display(hot-solved),coldErrorKW:display(cold-solved),
      match:solved===hot&&solved===cold};
  }
  function duties(solved,hot,cold){
    return closure(positive(solved,'Solved duty'),positive(hot,'Hot duty'),positive(cold,'Cold duty'));
  }
  function parse(raw){
    if(typeof raw!=='string'||raw.length>150000)throw Error('Use a table up to 150 kB.');
    const lines=raw.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
    const sep=lines[0].includes('\t')?'\t':',';
    const fields=line=>line.split(sep).map(x=>x.trim());
    const head=fields(lines.shift());
    if(head.length!==3||head.join(',')!==header)throw Error('Expected header '+header);
    if(lines.length>2000)throw Error('Use up to 2,000 points.');
    const sides={hot:[],cold:[]};
    lines.forEach((line,i)=>{
      const parts=fields(line),side=parts[0],row=i+2,where='Row '+row;
      if(parts.length!==3||!['hot','cold'].includes(side))throw Error(where+' needs side hot or cold and two values.');
      const q=fixed(parts[1],where+' duty'),t=fixed(parts[2],where+' temperature');
      if(t< -273150000n)throw Error(where+' is below absolute zero.');
      const prev=sides[side].at(-1);
      if(prev?q<=prev.q:q!==0n)throw Error(where+' must start at zero or increase strictly along the '+side+' stream.');
      if(prev&&(side==='hot'?t>prev.t:t<prev.t))throw Error(where+' reverses temperature direction. Check the inlet order.');
      sides[side].push({q,t,row});
    });
    for(const side of ['hot','cold'])if(sides[side].length<2)throw Error('Supply at least two '+side+' points.');
    return sides;
  }
  // Advance once through an increasing grid. Record both source rows for interpolated points.
  function sampler(points){
    let i=0;
    return q=>{
      while(points[i+1].q<q)i++;
      const a=points[i],b=points[i+1],d=b.q-a.q;
      const rows=q===a.q?[a.row]:q===b.q?[b.row]:[a.row,b.row];
      return {n:a.t*d+(q-a.q)*(b.t-a.t),d,rows};
    };
  }
  function windows(points,target){
    const result=[];
    let start;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      const u=(a.n-target*a.d)*b.d,v=(b.n-target*b.d)*a.d;
      if(u>=0n&&v>=0n)continue;
      const crossing=()=>display(a.q*(u-v)+(b.q-a.q)*u,u-v);
      if(u>=0n)start=crossing();
      else if(start===undefined)start=display(a.q);
      if(v>=0n||i===points.length-1){
        result.push({fromKW:start,toKW:v>=0n?crossing():display(b.q)});
        start=undefined;
      }
    }
    return result;
  }
  function analyze(raw,solved,minimum='10'){
    const duty=positive(solved,'Solved duty'),target=fixed(minimum,'Minimum approach');
    if(target<0n)throw Error('Minimum approach must be nonnegative.');
    const {hot,cold}=parse(raw);
    const balance=closure(duty,hot.at(-1).q,cold.at(-1).q);
    const base={schemaVersion:1,balance,targetK:display(target)};
    if(!balance.match)return {report:{...base,status:'duty-mismatch',profile:null}};
    // Q runs from the cold inlet to the cold outlet. Never rescale either curve.
    const reversed=hot.slice().reverse().map(p=>({...p,q:duty-p.q}));
    const grid=[...new Set([...cold,...reversed].map(p=>p.q))].sort((a,b)=>a<b?-1:a>b?1:0);
    const h=sampler(reversed),c=sampler(cold);
    const points=grid.map(q=>{
      const a=h(q),b=c(q);
      return {q,a,b,n:a.n*b.d-b.n*a.d,d:a.d*b.d};
    });
    const worst=points.reduce((a,b)=>a.n*b.d<=b.n*a.d?a:b);
    const rows=points.map(({q,a,b,n,d})=>({
      qKW:display(q),hotC:display(a.n,a.d),coldC:display(b.n,b.d),gapK:display(n,d),
      below:n<target*d,crossed:n<0n,hotRows:a.rows,coldRows:b.rows
    }));
    return {worst,report:{...base,status:worst.n<0n?'cross':worst.n<target*worst.d?'below-target':'pass',
      profile:{minGapK:display(worst.n,worst.d),atKW:display(worst.q),
        endsPass:!rows[0].below&&!rows.at(-1).below,below:windows(points,target),
        crosses:windows(points,0n),rows}}};
  }
  function audit(raw,solved,minimum){
    return analyze(raw,solved,minimum).report;
  }
  function endpoints(raw){
    const {hot,cold}=parse(raw),lines=raw.split(/\r?\n/);
    return [header,...[hot[0],hot.at(-1),cold[0],cold.at(-1)].map(p=>lines[p.row-1].replaceAll('\t',','))].join('\n');
  }
  function compare(reference,current,solved,minimum){
    const a=analyze(reference,solved,minimum),b=analyze(current,solved,minimum);
    const base={schemaVersion:1,reference:a.report,current:b.report};
    if(!a.worst||!b.worst)return {...base,comparable:false,change:null};
    // Subtract before display rounding, even for near-coincident pinch points.
    const u=a.worst,v=b.worst;
    return {...base,comparable:true,change:{
      minGapK:display(v.n*u.d-u.n*v.d,v.d*u.d),atKW:display(v.q-u.q),
      statusChanged:a.report.status!==b.report.status,
      newCross:a.report.status!=='cross'&&b.report.status==='cross'
    }};
  }
  function csv(result){
    if(!result.profile)throw Error('Resolve the duty mismatch before exporting a profile.');
    const lines=['q_kw,hot_c,cold_c,gap_k,target_k,below_target,crossed,hot_rows,cold_rows'];
    for(const r of result.profile.rows)lines.push([r.qKW,r.hotC,r.coldC,r.gapK,result.targetK,r.below,
      r.crossed,'L'+r.hotRows.join(' L'),'L'+r.coldRows.join(' L')].join(','));
    return lines.join('\r\n')+'\r\n';
  }
  return {audit,duties,csv,header,compare,endpoints};
})();
if(typeof module!=='undefined'&&module.exports){
  module.exports=PinchSweep;
  if(require.main===module){
    try{
      const fs=require('node:fs'),args=process.argv.slice(2);
      const usage='Usage: node pinch.js FILE DUTY_KW [MIN_K] [--csv] or node pinch.js --duties SOLVED HOT COLD or node pinch.js --compare REFERENCE CURRENT DUTY_KW [MIN_K]';
      function read(file){
        const info=fs.statSync(file);
        if(!info.isFile()||info.size>150000)throw Error('Use a regular file up to 150 kB.');
        return fs.readFileSync(file,'utf8');
      }
      if(args[0]==='--compare'){
        if(args.length<4||args.length>5)throw Error(usage);
        const result=PinchSweep.compare(read(args[1]),read(args[2]),args[3],args[4]);
        console.log(JSON.stringify(result,null,2));
        if(result.reference.status!=='pass'||result.current.status!=='pass')process.exitCode=1;
      }else if(args[0]==='--duties'){
        if(args.length!==4)throw Error(usage);
        const result=PinchSweep.duties(...args.slice(1));
        console.log(JSON.stringify(result,null,2));
        if(!result.match)process.exitCode=1;
      }else{
        const csv=args.at(-1)==='--csv';
        if(csv)args.pop();
        if(args.length<2||args.length>3||args[0].startsWith('--'))throw Error(usage);
        const result=PinchSweep.audit(read(args[0]),args[1],args[2]);
        if(csv&&!result.profile)console.error('Duty mismatch. Run without --csv for residuals.');
        else process.stdout.write(csv?PinchSweep.csv(result):JSON.stringify(result,null,2)+'\n');
        if(result.status!=='pass')process.exitCode=1;
      }
    }catch(e){console.error(e.message);process.exitCode=2}
  }
}
