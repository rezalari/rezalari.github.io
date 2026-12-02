'use strict';
const el = id => document.getElementById(id);
const views = [
  ['front','Front','Keep the head upright and camera level at eye height. For eye spacing, include a reference of known length beside the face in the pupil plane.'],
  ['left','Left profile','Capture the participant’s left ear, brow, cheek and nose in profile. Move hair away from the ear.'],
  ['right','Right profile','Capture the participant’s right ear, brow, cheek and nose in profile. Use the same camera height as on the left.'],
  ['crown','Crown','Look down on the crown and both ear attachment points. Record the hair condition used with the mask.'],
  ['jaw','Under the jaw','Include the underside of the chin, both jaw angles and the intended lower strap route.'],
  ['rear','Rear','Include both ears, the widest part of the head and the back strap contact area.']
];
const names = ['Reference start','Reference end','Participant’s left pupil','Participant’s right pupil'];
const session = new Map();
let selected = 'front', armed = false, revision = 0;
const context = el('photo').getContext('2d');
const info = () => session.get(selected);
views.forEach(([value,text])=>el('view').add(new Option(text,value)));
for(const anchor of document.querySelectorAll('a[href="./measure.html"]')){anchor.target='_blank';anchor.rel='noopener';}
function status(message,err=false){el('status').textContent=message;el('status').classList.toggle('error',err);}
function scale(){const n=Number(el('ref').value);return Number.isFinite(n)&&n>0?n:null;}
function estimate(){
  const m=info(),r=scale();
  if(!m||m.points.length!==4||!r)return null;
  const [a,b,l,h]=m.points;
  const base=Math.hypot(a.x-b.x,a.y-b.y);
  if(base<2||Math.abs(l.x-h.x)<1)return null;
  return r*Math.abs(l.x-h.x)/base;
}
function paint(){
  const m=info(),c=el('photo');
  if(!m)return;
  c.width=m.image.width;c.height=m.image.height;
  context.drawImage(m.image,0,0);
  const ratio=Math.max(c.width,c.height)/620;
  for(let i=0;i<m.points.length;i++){
    const p=m.points[i];
    context.fillStyle=i<2?'#ffb642':'#79ddff';context.strokeStyle='#132c2c';context.lineWidth=1.4*ratio;
    if(i===1||i===3){const prev=m.points[i-1];context.beginPath();context.moveTo(prev.x,prev.y);context.lineTo(p.x,p.y);context.stroke();}
    context.beginPath();context.arc(p.x,p.y,3.5*ratio,0,2*Math.PI);context.fill();context.stroke();
    context.font='bold '+Math.max(9,Math.round(12*ratio))+'px sans-serif';context.strokeText(String(i+1),p.x+6*ratio,p.y-4*ratio);context.fillText(String(i+1),p.x+6*ratio,p.y-4*ratio);
  }
}
function update(){
  const m=info(),eye=selected==='front'&&!!m,n=m?.points.length||0,v=estimate();
  el('viewHelp').textContent=views.find(row=>row[0]===selected)[2];
  el('empty').hidden=!!m;el('photoBox').hidden=!m;
  el('planar').hidden=!eye;el('savePic').disabled=!m;
  el('count').textContent=session.size?'Captured views: '+views.filter(([k])=>session.has(k)).map(([,s])=>s).join(', '):'';
  el('mark').disabled=!scale()||n===4;el('mark').textContent=armed?'Pause marking':n?'Continue marking':'Mark points';
  el('undo').disabled=!n;
  el('readout').textContent=v===null?'':v.toFixed(1)+' mm';
  el('pHelp').textContent=armed?'Tap '+names[n]+' on the photo.':v!==null?'Horizontal pupil spacing estimated in the reference plane.':n===4?'Check the reference length and point positions.':'Mark both ends of the reference, then both pupil centres.';
  el('csv').disabled=v===null;
  if(m)paint();
}
function exportFile(blob,filename){
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function id(){return (el('code').value.trim()||'participant').replace(/[^a-zA-Z0-9_-]/g,'_');}
async function loadImage(file){
  const key=selected, ticket=++revision, img=new Image(),url=URL.createObjectURL(file);
  try{
    img.src=url;await img.decode();
    if(ticket!==revision||key!==selected)return;
    if(!img.naturalWidth||!img.naturalHeight)throw Error('Empty image.');
    if(session.has(key)&&!window.confirm('Replace this view and its marked points?'))return;
    // Downsample once for bounded memory while keeping the unmarked original file for export.
    const s=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));
    const image=document.createElement('canvas');image.width=Math.max(1,Math.round(img.naturalWidth*s));image.height=Math.max(1,Math.round(img.naturalHeight*s));
    image.getContext('2d').drawImage(img,0,0,image.width,image.height);
    session.set(key,{file,image,points:[]});armed=false;if(key==='front')el('ref').value='';
    status('Photo ready.');update();
  }catch(e){if(ticket===revision)status('This browser could not read that photo. Choose a JPEG, PNG or another supported image.',true);}
  finally{URL.revokeObjectURL(url);}
}
for(const key of ['choose','take'])el(key).addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file)loadImage(file);});
el('view').onchange=()=>{revision++;selected=el('view').value;armed=false;status('');update();};
el('ref').oninput=()=>{if(!scale())armed=false;update();};
el('mark').onclick=()=>{if(!info()||!scale())return;armed=!armed;update();if(armed)el('photoBox').scrollIntoView({block:'center'});};
el('undo').onclick=()=>{if(!info())return;info().points.pop();armed=!!scale();update();};
el('photo').onclick=e=>{
  const m=info();if(!armed||!m||m.points.length>=4)return;
  const rect=e.target.getBoundingClientRect();if(!rect.width||!rect.height)return;
  const p={x:(e.clientX-rect.left)*m.image.width/rect.width,y:(e.clientY-rect.top)*m.image.height/rect.height};
  if(m.points.length===1&&Math.hypot(p.x-m.points[0].x,p.y-m.points[0].y)<2){status('Choose the other end of the reference.',true);return;}
  m.points.push(p);if(m.points.length===4)armed=false;status('');update();
};
el('savePic').onclick=()=>{
  const m=info();if(!m)return;
  const ext=(m.file.name.match(/\.(jpe?g|png|heic|heif|webp|gif|avif)$/i)||[])[1] || ({'image/jpeg':'jpg','image/png':'png','image/heic':'heic','image/webp':'webp'}[m.file.type]) || 'img';
  exportFile(m.file,'WTL-'+id()+'-'+selected+'.'+ext.toLowerCase());status('Original photo prepared for download.');
};
function csvCell(s){let str=String(s);if(/^[\s]*[=+\-@]/.test(str))str="'"+str;return '"'+str.replaceAll('"','""')+'"';}
el('csv').onclick=()=>{
  const n=estimate(),m=info();if(n===null)return;
  const cols=['participant','view','method','gaze_protocol','reference_mm','horizontal_pupil_spacing_estimate_mm','analysis_width_px','analysis_height_px'];
  const data=[el('code').value.trim(),'front','scaled_frontal_horizontal_projection','distant target requested',scale(),n.toFixed(3),m.image.width,m.image.height];
  for(const [i,p] of m.points.entries()){cols.push('point_'+(i+1)+'_x_px','point_'+(i+1)+'_y_px');data.push(p.x.toFixed(2),p.y.toFixed(2));}
  const csv=[cols,data].map(a=>a.map(csvCell).join(',')).join('\r\n')+'\r\n';
  exportFile(new Blob([csv],{type:'text/csv;charset=utf-8'}),'WTL-'+id()+'-frontal-eye-spacing.csv');
};
el('reset').onclick=()=>{if(session.size&&!window.confirm('Clear this participant’s photos and points? Save anything you need first.'))return;revision++;session.clear();el('code').value='';el('ref').value='';selected='front';el('view').value=selected;armed=false;status('');el('photo').width=1;el('photo').height=1;update();};
update();
