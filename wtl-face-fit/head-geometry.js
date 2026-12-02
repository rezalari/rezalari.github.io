/* WTL study-defined surface sections. Calculations use physical millimetres. */
(() => {
  'use strict';
  const factors = {mm:1, cm:10, m:1000, in:25.4, ft:304.8};
  const bridgeMethods = [4,8].map(depth =>
    'Lateral width of the sampled nasal profile 12 mm below upper bridge landmark 27, ' +
    depth + ' mm behind the central ridge. The profile uses 1 mm lateral bins and a ±1.5 mm vertical band.');
  const ringMethod = 'External scan section 30 mm above the outer-eye midpoint, including hair. ' +
    'Span of measured representatives from 72 occupied 5° sectors within a ±1.5 mm vertical band. ';
  const specs = [
    ['nose_tip_forward_offset','Nose tip forward offset','Forward component from midpoint of lower nose landmarks 31 and 35 to tip landmark 30.',[30,31,35]],
    ['bridge_section_w4','Bridge section width at 4 mm depth',bridgeMethods[0],[27,30]],
    ['bridge_section_w8','Bridge section width at 8 mm depth',bridgeMethods[1],[27,30]],
    ['upper_head_section_width','Upper head section breadth',ringMethod+'Lateral span.',[36,45,48,54]],
    ['upper_head_section_length','Upper head section length',ringMethod+'Front-to-back span.',[36,45,48,54]]
  ];
  const add=(a,b)=>a.map((v,i)=>v+b[i]);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const times=(a,s)=>a.map(v=>v*s);
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const norm=a=>Math.hypot(...a);
  const mid=(a,b)=>times(add(a,b),.5);
  const validPoint=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
  const quantile=(sorted,q)=>{
    const place=(sorted.length-1)*q, i=Math.floor(place);
    return sorted[i]+(sorted[Math.ceil(place)]-sorted[i])*(place-i);
  };
  function emptyRows(reason) {
    return specs.map(([id,label,method,landmarkIndices])=>({
      id,label,valueMm:null,status:'unavailable',method,reason,landmarkIndices,pointsMm:[]
    }));
  }
  function record(row,valueMm,pointsMm,evidence) {
    Object.assign(row,{valueMm,status:'estimated',reason:'',pointsMm,evidence});
  }
  function faceFrame(p) {
    if(![30,36,45,48,54].every(i=>validPoint(p[i])))return null;
    const origin=mid(p[36],p[45]),across=sub(p[45],p[36]),span=norm(across);
    if(span<20)return null;
    const x=times(across,1/span),up=sub(origin,mid(p[48],p[54]));
    const vertical=sub(up,times(x,dot(up,x))),height=norm(vertical);
    if(height<15)return null;
    const y=times(vertical,1/height);
    let z=cross(x,y);
    const tip=dot(sub(p[30],origin),z);
    if(Math.abs(tip)<3)return null;
    if(tip<0)z=times(z,-1);
    return {origin,x,y,z,span};
  }
  function world(f,x,y,z) {
    return f.origin.map((o,i)=>o+x*f.x[i]+y*f.y[i]+z*f.z[i]);
  }
  function local(f,p){const q=sub(p,f.origin);return [dot(q,f.x),dot(q,f.y),dot(q,f.z)];}
  // Use the local upper-bridge and tip locations to centre a frontal section.
  // The surface itself supplies the ridge depth and both side-wall crossings.
  function bridgeStation(f,landmarks) {
    if(!validPoint(landmarks[27]))return null;
    const a=local(f,landmarks[27]),b=local(f,landmarks[30]),dy=a[1]-b[1];
    if(dy<=14)return null;
    return {x:a[0]+(b[0]-a[0])*12/dy,y:a[1]-12,z:a[2]+(b[2]-a[2])*12/dy};
  }
  function profileOf(buckets) {
    return buckets.map((zs,i)=>{
      if(zs.length<2)return null;
      zs.sort((a,b)=>a-b);
      // Overlapping surfaces or an edge-on fold make a single depth ambiguous.
      if(quantile(zs,.9)-quantile(zs,.1)>4)return null;
      return {x:i-32,z:quantile(zs,.5)};
    });
  }
  function crossing(profile,centreIndex,level,direction) {
    let last=profile[centreIndex],candidate=null;
    for(let i=centreIndex+direction;i>=0&&i<profile.length;i+=direction){
      const p=profile[i];
      if(!p)continue;
      if(Math.abs(p.x-last.x)>2)return null;
      if(candidate){
        if(p.z<=level+.25)return candidate;
        candidate=null;
      }
      if(p.z<=level&&last.z>level){
        candidate={x:last.x+(p.x-last.x)*(last.z-level)/(last.z-p.z),z:level};
      }
      last=p;
    }
    return null;
  }
  function measureBridge(rows,buckets,station,f) {
    const profile=profileOf(buckets);
    const centre=profile.map((p,i)=>p&&Math.abs(p.x)<=2?i:-1).filter(i=>i>=0);
    if(centre.length<3)return;
    const peak=centre.reduce((best,i)=>profile[i].z>profile[best].z?i:best,centre[0]);
    for(const [k,depth] of [4,8].entries()){
      const level=profile[peak].z-depth;
      const a=crossing(profile,peak,level,-1),b=crossing(profile,peak,level,1);
      if(!a||!b||a.x>=0||b.x<=0)continue;
      record(rows[k+1],b.x-a.x,
        [world(f,station.x+a.x,station.y,level),world(f,station.x+b.x,station.y,level)],
        {verticalBandMm:3,maxGapMm:2,depthBehindRidgeMm:depth,interpolatedProfileCrossings:true});
    }
  }
  function measureRing(rows,sectors,f) {
    if(sectors.some(points=>points.length<2))return;
    const representatives=[];
    for(const points of sectors){
      points.sort((a,b)=>a.r-b.r);
      const radii=points.map(p=>p.r);
      if(quantile(radii,.90)-quantile(radii,.10)>8)return;
      representatives.push(points[Math.floor(points.length/2)]);
    }
    for(let i=0;i<72;i++){
      if(Math.abs(representatives[i].r-representatives[(i+1)%72].r)>12)return;
    }
    for(const [axis,row] of [['x',rows[3]],['z',rows[4]]]){
      let low=representatives[0],high=low;
      for(const p of representatives){
        if(p[axis]<low[axis])low=p;
        if(p[axis]>high[axis])high=p;
      }
      record(row,high[axis]-low[axis],[world(f,low.x,low.y,low.z),world(f,high.x,high.y,high.z)],
        {occupiedSectors:72,sectorDegrees:5,verticalBandMm:3,stationAboveEyeMidpointMm:30,includesHair:true});
    }
  }
  function measure(data,options={}) {
    const unit=factors[options.unit],p=options.face?.landmarksMm;
    if(!Object.hasOwn(factors,options.unit))return emptyRows('Scan units were not confirmed.');
    if(!options.face?.quality?.accepted||!Array.isArray(p))return emptyRows('A reliable face frame was unavailable.');
    const f=faceFrame(p);
    if(!f)return emptyRows('The outer eye corners, mouth corners and nose tip could not define a stable face frame.');
    const rows=emptyRows('Insufficient continuous surface coverage at this section.');
    if(validPoint(p[31])&&validPoint(p[35])){
      const base=mid(p[31],p[35]),offset=dot(sub(p[30],base),f.z);
      if(offset>0&&offset<45)record(rows[0],offset,[base,p[30]],{reference:'midpoint of lower lateral nose landmarks'});
      else rows[0].reason='Nose tip projection did not pass the geometric check.';
    }else rows[0].reason='The lower nose landmarks were unavailable.';
    const station=bridgeStation(f,p);
    if(!station)rows[1].reason=rows[2].reason='The bridge landmarks did not bracket the section.';
    const positions=data?.positions;
    if(positions&&positions.length%3===0){
      const buckets=Array.from({length:65},()=>[]),sectors=Array.from({length:72},()=>[]);
      let profileCount=0,ringCount=0;
      // A section's polar centre only partitions observations. It does not fit a head shape.
      const polarZ=-.65*f.span;
      for(let i=0;i<positions.length;i+=3){
        const dx=positions[i]*unit-f.origin[0],dy=positions[i+1]*unit-f.origin[1],dz=positions[i+2]*unit-f.origin[2];
        const y=dx*f.y[0]+dy*f.y[1]+dz*f.y[2];
        const atNose=station&&Math.abs(y-station.y)<=1.5,atHead=Math.abs(y-30)<=1.5;
        if(!atNose&&!atHead)continue;
        const x=dx*f.x[0]+dy*f.x[1]+dz*f.x[2],z=dx*f.z[0]+dy*f.z[1]+dz*f.z[2];
        if(!Number.isFinite(x)||!Number.isFinite(z))continue;
        if(atNose&&Math.abs(z-station.z)<=27&&Math.abs(x-station.x)<32.5){
          if(++profileCount<=150000)buckets[32+Math.round(x-station.x)].push(z);
        }
        if(atHead){
          const relative=z-polarZ,r=Math.hypot(x,relative);
          if(r<.28*f.span||r>1.8*f.span)continue;
          const sector=Math.min(71,Math.floor((Math.atan2(relative,x)+Math.PI)*72/(2*Math.PI)));
          if(++ringCount<=150000)sectors[sector].push({x,y,z,r});
        }
      }
      if(station&&profileCount<=150000)measureBridge(rows,buckets,station,f);
      if(ringCount<=150000)measureRing(rows,sectors,f);
    }
    for(const row of rows)if(row.status==='estimated')row.evidence.frame={
      originMm:f.origin,lateral:f.x,up:f.y,forward:f.z,
      reference:'Outer-eye midpoint, outer-eye line, and orthogonalized direction from mouth midpoint to eyes.'
    };
    return rows;
  }
  (typeof window==='object'?window:globalThis).WTLHeadGeometry={measure};
})();
