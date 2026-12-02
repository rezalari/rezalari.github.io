'use strict';
(() => {
  const el=id=>document.getElementById(id);
  const native=window.webkit?.messageHandlers?.faceFit;
  const stages=['welcome','scanner','inspection','processing','finished'];
  const codePattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
  let participant='',stage='welcome',record=null,archive=null,archiveName='',sourceFile=null,incoming=null;
  let completedSave=false, saving=false;
  const pendingDefinitions=[
    ['pupil_spacing','Pupil-centre spacing','A calibrated pupil reference or validated pupil detector is required.'],
    ['worn_eye_clearance','Eye clearance to worn mask','Requires a worn-mask check, including gasket compression.'],
    ['tragion_span','Ear-to-ear straight width','Ear attachment landmarks need staff verification.'],
    ['left_ear_height','Left ear height','Ear outline needs staff verification.'],
    ['right_ear_height','Right ear height','Ear outline needs staff verification.'],
    ['left_ear_breadth','Left ear breadth','Ear outline needs staff verification.'],
    ['right_ear_breadth','Right ear breadth','Ear outline needs staff verification.'],
    ['left_ear_to_root','Left ear to nasal root','Ear attachment landmark needs staff verification.'],
    ['right_ear_to_root','Right ear to nasal root','Ear attachment landmark needs staff verification.'],
    ...[['crown','over crown'],['forehead','over forehead'],['subnasale','under nose'],['chin','across front of chin'],['under_jaw','under jaw']].map(([key,route])=>['ear_route_'+key,'Ear-to-ear path '+route,'Requires verified ear endpoints and the intended surface route.'])
  ];
  const pending=()=>pendingDefinitions.map(([id,label,reason])=>({id,label,method:'staff verification',status:'requires_review',valueMm:null,reason}));
  function setStage(name){
    stage=name;for(const s of stages)el(s).hidden=s!==name;
    document.querySelectorAll('.codeTag').forEach(n=>n.textContent='Participant '+participant);
    if(name==='scanner'){
      el('safariGuide').hidden=!!native;el('appGuide').hidden=!native;
      el('nativeLaunchWrap').hidden=!/iPhone|iPad/i.test(navigator.userAgent)||!!native;
      el('nativeLaunch').href='wtlfacefit://capture?participant='+encodeURIComponent(participant);
    }
  }
  function remember(){try{sessionStorage.setItem('wtl-scan-in-progress',participant)}catch{}}
  function forget(){try{sessionStorage.removeItem('wtl-scan-in-progress')}catch{}}
  function setParticipant(s){
    const code=String(s??'').trim();
    if(!codePattern.test(code))throw Error('Use a code such as P001. Letters, numbers, hyphens and underscores are allowed.');
    if(stage==='inspection'||stage==='processing'||(stage==='finished'&&!completedSave))throw Error('Finish or save the current participant record first.');
    participant=code;el('participant').value=code;el('scanError').textContent='';remember();setStage('scanner');
  }
  function progress(message){if(stage==='processing')el('progressText').textContent=message;}
  function startNative(){
    if(!native||stage!=='scanner')return;
    el('retake').disabled=true;
    Promise.resolve(native.postMessage({action:'capture',participant})).catch(e=>nativeError(e.message||'Could not start the camera.')).finally(()=>{el('retake').disabled=false;});
  }
  el('participantForm').onsubmit=e=>{
    e.preventDefault();
    try{setParticipant(el('participant').value);el('welcomeError').textContent='';if(native)startNative();}
    catch(err){el('welcomeError').textContent=err.message;el('participant').focus();}
  };
  el('retake').onclick=startNative;
  el('changeCode').onclick=()=>{forget();setStage('welcome');el('participant').focus();};
  function deadline(job,ms,controller){
    let timer;
    const expiry=new Promise((_,reject)=>{
      timer=setTimeout(()=>{
        controller.abort();
        reject(Error('Automatic analysis timed out on this device.'));
      },ms);
    });
    return Promise.race([job,expiry]).finally(()=>clearTimeout(timer));
  }
  function fallbackRows(reason){
    const dims=[['nose_wing_width','Nasal-base width estimate'],['inner_eye_corner_span','Inner eye-corner span'],['outer_eye_corner_span','Outer eye-corner span'],['left_eye_opening_width','Left eye-corner width'],['right_eye_opening_width','Right eye-corner width'],['mouth_width','Mouth-corner span']];
    return dims.map(([id,label])=>({id,label,method:'automatic surface landmarks',status:'requires_review',valueMm:null,reason}));
  }
  function summarise(){
    const estimates=record.measurements.filter(row=>Number.isFinite(row.valueMm));
    el('summary').textContent=estimates.length
      ?estimates.length+' automatic estimates and the original 3D scan are in this record.'
      :'Your original 3D scan is in this record. The measurements need staff review.';
    el('outcomes').replaceChildren();
    for(const m of estimates){const li=document.createElement('li');li.textContent=m.label+' · '+m.valueMm.toFixed(1)+' mm';el('outcomes').append(li);}
    el('reviewInfo').textContent=(record.analysisNote?record.analysisNote+' ':'')+
      'The CSV lists unavailable measurements and their reasons. WTL can review the original scan later.';
  }
  function timestamp(){return new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');}
  async function inspectShape(data,bounds){
    setStage('inspection');
    const canvas=el('shapeCanvas');canvas.hidden=false;
    let preview=null;
    try{preview=ScanPreview.open(canvas,data,bounds);}catch{}
    canvas.hidden=!preview;el('zoomControls').hidden=!preview;
    el('shapeHint').textContent=preview
      ?'Drag to rotate. Check for a single nose outline, continuous cheeks and visible ears wherever you need strap measurements.'
      :'This browser could not display the shape. Check the model in your scanner before using it.';
    el('shapeNote').textContent=data.indices?.length?'':'This scan consists of individual depth samples.';
    el('zoomIn').onclick=()=>preview?.changeZoom(1.3);el('zoomOut').onclick=()=>preview?.changeZoom(1/1.3);
    const accepted=await new Promise(resolve=>{
      el('acceptShape').onclick=()=>resolve(true);el('retryShape').onclick=()=>resolve(false);
    });
    el('acceptShape').onclick=el('retryShape').onclick=el('zoomIn').onclick=el('zoomOut').onclick=null;
    preview?.close();
    return accepted?{status:'operator_accepted',previewAvailable:Boolean(preview),time:new Date().toISOString()}:null;
  }
  async function processFile(file,source,confirmedMm=false){
    if(stage!=='scanner'||!participant)throw Error('Enter a participant code before adding a scan.');
    if(!file||file.size<=0||file.size>0xe0000000)throw Error('Choose a non-empty scan smaller than 3.5 GiB.');
    setStage('processing');progress('Checking the scan…');
    let header;
    try{header=await FaceFitRecord.inspect(file);}catch(e){setStage('scanner');throw e;}
    sourceFile=file;completedSave=false;archive=null;
    const captureId=timestamp()+'-'+(globalThis.crypto?.randomUUID?.().slice(0,8)||Math.random().toString(36).slice(2,10));
    archiveName='WTL-'+participant+'-'+captureId+'.zip';
    const glb=header.format==='glb';
    let analysisPly=null;
    record={schema:'wtl-face-fit-3',participant,captureId,createdAt:new Date().toISOString(),source,sourceFilename:file.name,
      rawScan:{path:'scan.'+header.format,bytes:file.size,...header},scale:null,modelBounds:null,analysisNote:'',landmarkQuality:null,measurements:[]};
    try{
      if(file.size>128*1024*1024)throw Error('This scan exceeds the on-device analysis size limit. The full original is preserved.');
      progress('Reading the 3D surface…');
      const bytes=await file.arrayBuffer();
      const data=glb?await GlbScan.read(bytes):PlyReader.read(bytes);
      if(glb){
        analysisPly=GlbScan.toPly(data);
        record.analysisSurface={path:'scan.ply',unit:'m',vertexCount:data.positions.length/3,faceCount:(data.indices?.length||0)/3};
      }
      record.modelBounds=FaceFitRecord.bounds(data.positions);record.scale=FaceFitRecord.scale(header,record.modelBounds,source,confirmedMm);
      const review=await inspectShape(data,record.modelBounds);
      if(!review){
        sourceFile=null;record=null;archive=null;setStage('scanner');
        el('scanError').textContent='The original stays in Files. Choose a new scan for '+participant+'.';
        if(native)startNative();
        return;
      }
      record.surfaceReview=review;setStage('processing');
      if(!record.scale.usable)throw Error(record.scale.reason);
      if(!window.WTLFaceAuto)throw Error('The automatic analysis module could not load.');
      progress('Locating facial landmarks…');
      const controller=new AbortController();
      const onProgress=message=>{if(!controller.signal.aborted&&record?.captureId===captureId)progress(message);};
      const job=Promise.resolve().then(()=>window.WTLFaceAuto.measure(data,{unit:record.scale.unit,signal:controller.signal,onProgress}));
      const face=await deadline(job,100000,controller);
      record.landmarkQuality=face.quality??null;
      record.surfaceLandmarksMm=face.landmarksMm??null;
      record.analysisNote=face.reason||'Automatic surface estimates are provisional until checked against physical measurements.';
      record.measurements=Array.isArray(face.measurements)?face.measurements:fallbackRows(record.analysisNote);
      if(window.WTLHeadGeometry){
        try{record.measurements.push(...WTLHeadGeometry.measure(data,{unit:record.scale.unit,face}));}
        catch{record.analysisNote+=' Head-section analysis requires staff review.';}
      }
    }catch(e){
      record.analysisNote=e?.message||'Automatic measurement is unavailable for this scan.';
      record.measurements=fallbackRows(record.analysisNote);
      if(window.WTLHeadGeometry){try{record.measurements.push(...WTLHeadGeometry.measure({}, {unit:null,face:null}));}catch{}}
    }
    const ids=new Set(record.measurements.map(r=>r.id));record.measurements.push(...pending().filter(r=>!ids.has(r.id)));
    progress('Packing the original scan and results…');
    try{archive=await FaceFitRecord.archive(file,record,analysisPly);}catch(e){record.analysisNote+=' ZIP preparation failed on this device.';}
    el('saveStatus').textContent='';el('next').hidden=true;el('save').hidden=false;el('save').disabled=false;
    el('save').textContent=archive?'Save participant ZIP':'Save original scan';
    el('unitHelp').hidden=glb||header.hasDeclaredUnit||native||confirmedMm||record.scale?.basis!=='unknown';
    el('resultHeading').textContent=record.measurements.some(r=>Number.isFinite(r.valueMm))?'Scan ready':'Measurements need review';setStage('finished');summarise();
    if(!archive)el('summary').textContent='The phone could not package this scan. Save the original for WTL to process.';
    if(native&&archive)await save();
  }
  function download(blob,name){
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);
  }
  async function sendArchive(blob){
    const post=(p)=>native.postMessage(p);
    await post({action:'archiveBegin',participant,name:archiveName,size:blob.size});
    const block=192*1024;
    for(let pos=0;pos<blob.size;pos+=block){
      const bytes=new Uint8Array(await blob.slice(pos,pos+block).arrayBuffer());
      let s='';for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.subarray(i,i+4096));
      await post({action:'archiveChunk',offset:pos,data:btoa(s)});
    }
    return await post({action:'archiveFinish'});
  }
  async function save(){
    if(saving||!sourceFile)return;saving=true;el('save').disabled=true;
    try{
      if(native&&archive){
        el('saveStatus').textContent='Saving to Files…';
        const location=await sendArchive(archive);
        el('resultHeading').textContent='Participant saved';
        el('saveStatus').textContent='Saved in Files → On My iPhone → WTL Face Fit'+(typeof location==='string'?' → '+location:'.');
        el('save').hidden=true;
      }else{
        download(archive||sourceFile,archive?archiveName:'WTL-'+participant+'-'+record.rawScan.path);
        el('saveStatus').textContent='Check Files → Downloads (or your selected download folder) before starting another participant.';
      }
      completedSave=true;forget();el('next').hidden=false;
    }catch(e){el('saveStatus').textContent='Could not finish saving. Tap Save again. '+(e.message||'');}
    finally{saving=false;el('save').disabled=false;}
  }
  el('plyFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;el('scanError').textContent='';
    try{await processFile(file,'Local file import');}catch(err){el('scanError').textContent=err.message;}
  };
  el('useMm').onclick=async()=>{
    if(stage!=='finished'||saving||el('unitHelp').hidden)return;
    setStage('scanner');
    try{await processFile(sourceFile,'Local file import',true);}catch(err){el('scanError').textContent=err.message;}
  };
  el('save').onclick=save;
  el('next').onclick=()=>{if(!completedSave||saving)return;sourceFile=null;record=null;archive=null;participant='';incoming=null;completedSave=false;forget();el('participant').value='';el('saveStatus').textContent='';el('outcomes').replaceChildren();el('welcomeError').textContent='';setStage('welcome');el('participant').focus();};
  function nativeError(message){incoming=null;el('scanError').textContent=String(message);if(stage!=='finished')setStage('scanner');}
  window.WTLIntake={
    setParticipant,
    beginNative(total,name,unit){
      if(!native||unit!=='m'||!participant||stage!=='scanner')throw Error('Unexpected native capture.');
      if(!Number.isSafeInteger(total)||total<=0||total>128*1024*1024)throw Error('Original retained in Files; scan exceeds on-device transfer limit.');
      incoming={total,name:String(name||'scan.ply'),chunks:[],count:0};
    },
    pushNative(text){
      if(!incoming)throw Error('No pending capture.');
      const s=atob(text),b=new Uint8Array(s.length);
      if(incoming.count+b.length>incoming.total)throw Error('Unexpected scan bytes.');
      for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);
      incoming.chunks.push(b);incoming.count+=b.length;
    },
    finishNative(){
      if(!incoming||incoming.count!==incoming.total)throw Error('Incomplete capture.');
      const file=new File(incoming.chunks,incoming.name,{type:'application/octet-stream'});incoming=null;
      setTimeout(()=>processFile(file,'WTL TrueDepth').catch(e=>nativeError(e.message)),0);
    },nativeError
  };
  let saved='';try{saved=sessionStorage.getItem('wtl-scan-in-progress')||'';}catch{}
  if(codePattern.test(saved)&&!native)setParticipant(saved);else setStage('welcome');
})();
