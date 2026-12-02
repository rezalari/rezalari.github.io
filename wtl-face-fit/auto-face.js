/* Automatic, local landmark estimates. Face data never leaves this module's browser. */
window.WTLFaceAuto = (() => {
  'use strict';
  const here = new URL('.', document.currentScript?.src || location.href);
  const factors = {mm:1,cm:10,m:1000,in:25.4,ft:304.8};
  const dimensions = [
    ['nose_wing_width','Nasal-base width estimate',31,35],
    ['inner_eye_corner_span','Inner eye-corner span',39,42],
    ['outer_eye_corner_span','Outer eye-corner span',36,45],
    ['left_eye_opening_width','Left eye-corner width',42,45],
    ['right_eye_opening_width','Right eye-corner width',36,39],
    ['mouth_width','Mouth-corner span',48,54]
  ];
  const method = '68-point face model on two or more coloured scan projections; 3D surface chord';
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const normal = a => {const n=Math.hypot(...a);return n>1e-9?a.map(x=>x/n):null;};
  const add = (a,b,k) => a.map((x,i)=>x+k*b[i]);
  const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  const median = nums => {nums.sort((a,b)=>a-b);const i=Math.floor(nums.length/2);return nums.length%2?nums[i]:(nums[i-1]+nums[i])/2;};
  const yieldUI = () => new Promise(ok=>setTimeout(ok,0));
  const row = ([id,label,a,b],reason) => ({
    id,label,method,landmarkIndices:[a,b],pointsMm:[],valueMm:null,status:'unavailable',reason
  });
  function unavailable(reason) {
    return {status:'unavailable',reason,quality:{accepted:false},landmarksMm:Array(68).fill(null),measurements:dimensions.map(d=>row(d,reason))};
  }
  function script(name) {
    return new Promise((resolve,reject)=>{
      const s=document.createElement('script');s.src=new URL('model/'+name,here).href;
      s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('The local landmark models could not be opened.'));};document.head.appendChild(s);
    });
  }
  let models;
  async function loadModels() {
    if(models)return models;
    models=(async()=>{
      if(!window.faceapi)await script('face-api.min.js');
      if(!window.WTLFaceWeights)await script('weights.js');
      const api=window.faceapi;
      // The CPU backend is deterministic across Safari GPU versions and needs no executable-code permission.
      await api.tf.setBackend('cpu');
      for(const [network,key] of [[api.nets.tinyFaceDetector,'d'],[api.nets.faceLandmark68TinyNet,'l']]){
        if(network.isLoaded)continue;
        const {bytes,spec}=window.WTLFaceWeights[key];
        const raw=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
        network.loadFromWeightMap(api.tf.io.decodeWeights(raw.buffer,spec));
      }
      return api;
    })();
    try{return await models;}catch(e){models=null;throw e;}
  }
  // Area sampling avoids mesh tessellation density bias and returns actual barycentric surface positions.
  function sample(data,factor) {
    const src=data.positions,col=data.colours,idx=data.indices;
    const triangleCount=Math.floor((idx?.length||0)/3);
    const count=triangleCount?105000:Math.min(125000,Math.floor(src.length/3));
    const pos=new Float32Array(count*3),rgb=new Uint8Array(count*3);
    if(!triangleCount){
      const stride=(src.length/3)/count;
      for(let i=0;i<count;i++){
        const j=3*Math.floor((i+0.5)*stride);
        for(let k=0;k<3;k++){pos[3*i+k]=src[j+k]*factor;rgb[3*i+k]=col[j+k];}
      }
    }else{
      const cdf=new Float64Array(triangleCount);
      let total=0;
      for(let f=0;f<triangleCount;f++){
        const a=3*idx[f*3],b=3*idx[f*3+1],c=3*idx[f*3+2];
        const abx=src[b]-src[a],aby=src[b+1]-src[a+1],abz=src[b+2]-src[a+2];
        const acx=src[c]-src[a],acy=src[c+1]-src[a+1],acz=src[c+2]-src[a+2];
        total+=Math.hypot(aby*acz-abz*acy,abz*acx-abx*acz,abx*acy-aby*acx);
        cdf[f]=total;
      }
      if(!Number.isFinite(total)||total<=0)throw Error('The scan has no measurable triangle surface.');
      let f=0,seed=32893119;
      function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
      for(let i=0;i<count;i++){
        const q=(i+0.5)*total/count;while(f<triangleCount-1&&cdf[f]<q)f++;
        const a=3*idx[f*3],b=3*idx[f*3+1],c=3*idx[f*3+2];
        const r=Math.sqrt(random()),w0=1-r,w1=r*(1-random()),w2=1-w0-w1;
        for(let k=0;k<3;k++){
          pos[3*i+k]=(w0*src[a+k]+w1*src[b+k]+w2*src[c+k])*factor;
          rgb[3*i+k]=w0*col[a+k]+w1*col[b+k]+w2*col[c+k];
        }
      }
    }
    return {pos,rgb,count};
  }
  function principalFrame(cloud){
    const {pos,count}=cloud;
    const mean=[0,0,0],cov=[[0,0,0],[0,0,0],[0,0,0]];
    const step=Math.max(1,Math.floor(count/2500));let used=0;
    for(let i=0;i<count;i+=step){used++;for(let k=0;k<3;k++)mean[k]+=pos[3*i+k];}
    for(let k=0;k<3;k++)mean[k]/=used;
    for(let i=0;i<count;i+=step){const p=mean.map((x,k)=>pos[3*i+k]-x);for(let a=0;a<3;a++)for(let b=0;b<3;b++)cov[a][b]+=p[a]*p[b];}
    const vectors=[[1,0,0],[0,1,0],[0,0,1]];
    for(let iter=0;iter<24;iter++){
      let p=0,q=1;for(const [a,b] of [[0,2],[1,2]])if(Math.abs(cov[a][b])>Math.abs(cov[p][q])){p=a;q=b;}
      if(Math.abs(cov[p][q])<1e-8)break;
      const angle=.5*Math.atan2(2*cov[p][q],cov[q][q]-cov[p][p]),c=Math.cos(angle),s=Math.sin(angle);
      for(let i=0;i<3;i++){const a=cov[i][p],b=cov[i][q];cov[i][p]=c*a-s*b;cov[i][q]=s*a+c*b;}
      for(let i=0;i<3;i++){const a=cov[p][i],b=cov[q][i];cov[p][i]=c*a-s*b;cov[q][i]=s*a+c*b;}
      for(let i=0;i<3;i++){const a=vectors[p][i],b=vectors[q][i];vectors[p][i]=c*a-s*b;vectors[q][i]=s*a+c*b;}
    }
    return vectors;
  }
  function makePose(front,up) {
    const n=normal(front),r=normal(cross(up,n));return {n,r,u:cross(n,r)};
  }
  function orientations(cloud){
    const axis=[[1,0,0],[0,1,0],[0,0,1]],out=[];
    function addPose(n,u){
      const pose=makePose(n,u);if(!out.some(p=>dot(p.n,pose.n)>.99&&dot(p.u,pose.u)>.99))out.push(pose);
    }
    for(const basis of [axis,principalFrame(cloud)]){
      for(const up of [1,2,0]){
        const [a,b]=[2,0,1].filter(i=>i!==up).map(i=>basis[i]);
        for(const sign of [1,-1]){
          const u=basis[up].map(x=>x*sign);
          for(const angle of [0,180,90,-90,45,-45,135,-135]){
            const t=angle*Math.PI/180;addPose(a.map((x,k)=>x*Math.cos(t)+b[k]*Math.sin(t)),u);
          }
        }
      }
    }
    return out;
  }
  function render(cloud,pose,size) {
    const {pos,rgb,count}=cloud,{n,r,u}=pose;
    const xs=[],ys=[];
    for(let i=0;i<count;i+=Math.max(1,Math.floor(count/2300))){
      const a=i*3,p=[pos[a],pos[a+1],pos[a+2]];xs.push(dot(p,r));ys.push(dot(p,u));
    }
    xs.sort((a,b)=>a-b);ys.sort((a,b)=>a-b);
    const low=Math.floor(xs.length*.005),high=xs.length-1-low;
    const span=Math.max(xs[high]-xs[low],ys[high]-ys[low]);
    if(!Number.isFinite(span)||span<=0)throw Error('The scan has insufficient physical extent.');
    const scale=size*.87/span,cx=(xs[low]+xs[high])/2,cy=(ys[low]+ys[high])/2;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const im=ctx.createImageData(size,size),pixels=im.data;
    const depth=new Float32Array(size*size);depth.fill(-Infinity);
    const ids=new Int32Array(size*size);ids.fill(-1);
    for(let i=0;i<pixels.length;i+=4){pixels[i]=pixels[i+1]=pixels[i+2]=100;pixels[i+3]=255;}
    const rad=size>300?2:1;
    for(let i=0;i<count;i++){
      const j=3*i,x=pos[j],y=pos[j+1],z=pos[j+2];
      const px=Math.round((x*r[0]+y*r[1]+z*r[2]-cx)*scale+size/2);
      const py=Math.round((cy-x*u[0]-y*u[1]-z*u[2])*scale+size/2);
      if(px<rad||py<rad||px>=size-rad||py>=size-rad)continue;
      const pz=x*n[0]+y*n[1]+z*n[2];
      for(let h=-rad;h<=rad;h++)for(let k=-rad;k<=rad;k++){
        if(h*h+k*k>rad*rad+1)continue;
        const ix=(py+h)*size+px+k;
        if(pz<=depth[ix])continue;
        depth[ix]=pz;ids[ix]=i;const o=4*ix;pixels[o]=rgb[j];pixels[o+1]=rgb[j+1];pixels[o+2]=rgb[j+2];
      }
    }
    ctx.putImageData(im,0,0);return {canvas,ids,size,scale,cx,cy,pose};
  }
  function hit(im,cloud,p){
    const {size,ids,scale,cx,cy,pose}=im;
    const radius=3;let best=null,bestD=Infinity;
    for(let y=Math.round(p.y)-radius;y<=Math.round(p.y)+radius;y++)for(let x=Math.round(p.x)-radius;x<=Math.round(p.x)+radius;x++){
      if(x<0||y<0||x>=size||y>=size)continue;
      const id=ids[y*size+x];if(id<0)continue;
      const a=id*3,q=[cloud.pos[a],cloud.pos[a+1],cloud.pos[a+2]];
      const err=Math.hypot((dot(q,pose.r)-cx)*scale+size/2-p.x,(cy-dot(q,pose.u))*scale+size/2-p.y);
      if(err<bestD){best=q;bestD=err;}
    }
    return bestD<=Math.min(3,scale*2.5)?best:null;
  }
  async function detect(api,im,cloud){
    const result=await api.detectSingleFace(im.canvas,new api.TinyFaceDetectorOptions({inputSize:224,scoreThreshold:.48})).withFaceLandmarks(true);
    if(!result)return null;
    const p=result.landmarks.positions,eyes=p[45].x-p[36].x;
    if(eyes<im.size*.11||Math.abs(p[45].y-p[36].y)>eyes*.28)return null;
    const a=p[39].x-p[36].x,b=p[45].x-p[42].x,slant=Math.abs(p[30].x-(p[36].x+p[45].x)/2)/eyes;
    if(a<=0||b<=0||Math.min(a,b)/Math.max(a,b)<.64||slant>.19||p[30].y<=p[39].y||p[51].y<=p[30].y)return null;
    const xyz=p.map(pt=>hit(im,cloud,pt));
    if([30,39,42].some(k=>!xyz[k]))return null;
    const eyeDepth=(dot(xyz[39],im.pose.n)+dot(xyz[42],im.pose.n))/2;
    const relief=dot(xyz[30],im.pose.n)-eyeDepth;
    const eyeMm=eyes/im.scale;
    if(eyeMm<32||eyeMm>145||relief<eyeMm*.045||relief>eyeMm*.85)return null;
    const score=result.detection.score-.5*slant;
    return {pose:im.pose,score,detectionScore:result.detection.score,xyz,eyeMm};
  }
  function consensus(views){
    const lead=views[0],cloud=Array(68).fill(null);
    for(let k=0;k<68;k++){
      const a=lead.xyz[k];if(!a)continue;
      const mates=views.slice(1).map(v=>v.xyz[k]).filter(b=>b&&distance(a,b)<=Math.min(6,lead.eyeMm*.075));
      if(!mates.length)continue;
      const cluster=[a,...mates];
      // Medoid preserves a sampled scan point instead of placing an average inside the skin.
      cloud[k]=cluster.reduce((best,p)=>cluster.reduce((t,q)=>t+distance(p,q),0)<cluster.reduce((t,q)=>t+distance(best,q),0)?p:best);
    }
    const rows=dimensions.map(d=>{
      const [, ,i,j]=d;const r=row(d,'Both endpoints must be visible and stable across nearby views.');
      if(!cloud[i]||!cloud[j])return r;
      const lengths=views.filter(v=>v.xyz[i]&&v.xyz[j]&&distance(v.xyz[i],cloud[i])<=6&&distance(v.xyz[j],cloud[j])<=6).map(v=>distance(v.xyz[i],v.xyz[j]));
      if(lengths.length<2||Math.max(...lengths)-Math.min(...lengths)>Math.max(3,median([...lengths])*.10))return r;
      return {...r,pointsMm:[cloud[i],cloud[j]],valueMm:distance(cloud[i],cloud[j]),status:'estimated',reason:''};
    });
    const accepted=rows.some(r=>r.status==='estimated');
    return {status:accepted?'estimated':'unavailable',reason:accepted?'':'Landmark positions were inconsistent across viewpoints.',measurements:rows,landmarksMm:cloud,quality:{accepted,viewsCompared:views.length,faceDetectionScore:lead.detectionScore,methodVersion:'wtl-face-1',units:'mm'}};
  }
  async function measure(data,options={}){
    const factor=Object.prototype.hasOwnProperty.call(factors,options.unit)?factors[options.unit]:null;
    if(!factor)return unavailable('The export units have not been confirmed.');
    if(!data?.positions||data.positions.length<900)return unavailable('The scan has too few surface samples.');
    if(!data.colours||data.colours.length!==data.positions.length)return unavailable('A coloured scan is needed to locate facial landmarks.');
    const low=[255,255,255],high=[0,0,0];
    const step=3*Math.max(1,Math.floor(data.colours.length/3000));
    for(let i=0;i<data.colours.length;i+=step){
      for(let k=0;k<3;k++){const v=data.colours[i+k];low[k]=Math.min(low[k],v);high[k]=Math.max(high[k],v);}
    }
    if(high.every((v,k)=>v-low[k]<5))return unavailable('The scan contains too little colour variation to locate facial landmarks.');
    const progress=t=>{try{options.onProgress?.(t);}catch{}};
    try{
      progress('Loading the on-device facial landmark model…');
      const api=await loadModels();const cloud=sample(data,factor),poses=orientations(cloud);
      let attempted=0;
      const stop=()=>options.signal?.aborted;
      for(const pose of poses){
        if(stop())return unavailable('Analysis stopped.');
        if(attempted++%6===0){progress('Locating the front of the face…');await yieldUI();}
        const coarse=await detect(api,render(cloud,pose,224),cloud);
        if(!coarse||coarse.score<.55)continue;
        progress('Checking facial landmarks across viewpoints…');await yieldUI();
        const views=[];
        for(const [yaw,pitch] of [[0,0],[.12,0],[-.12,.03],[0,.10]]){
          if(stop())return unavailable('Analysis stopped.');
          const alt=makePose(add(add(pose.n,pose.r,yaw),pose.u,pitch),pose.u);
          const v=await detect(api,render(cloud,alt,384),cloud);
          if(v)views.push(v);
          if(views.length>=3)break;
        }
        if(views.length>=2){
          const out=consensus(views.sort((a,b)=>b.score-a.score));
          if(out.quality.accepted)return out;
        }
        await yieldUI();
      }
      return unavailable('A stable frontal landmark set could not be confirmed on this scan.');
    }catch(e){return unavailable(e?.message||'The on-device landmark analysis could not finish.');}
  }
  return {measure,unavailable};
})();
