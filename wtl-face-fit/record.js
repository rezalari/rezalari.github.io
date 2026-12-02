'use strict';
// The ZIP stores the selected scan byte-for-byte. No server or compression worker is required.
const FaceFitRecord = (() => {
  const encoder = new TextEncoder();
  const factors = {mm:1, cm:10, m:1000, in:25.4, ft:304.8};
  const unitNames = {
    mm:'mm', millimeter:'mm', millimeters:'mm', millimetre:'mm', millimetres:'mm',
    m:'m', meter:'m', meters:'m', metre:'m', metres:'m', cm:'cm', centimeter:'cm',
    centimeters:'cm', centimetre:'cm', centimetres:'cm', in:'in', inch:'in', inches:'in', ft:'ft', foot:'ft', feet:'ft'
  };
  const crcTable = Uint32Array.from({length:256},(_,byte)=>{
    let c=byte; for(let n=0;n<8;n++) c=(c&1)?0xedb88320^(c>>>1):c>>>1; return c>>>0;
  });
  async function fileCRC(blob) {
    let crc=0xffffffff;
    for(let start=0;start<blob.size;start+=1024*1024){
      const chunk=new Uint8Array(await blob.slice(start,start+1024*1024).arrayBuffer());
      for(const byte of chunk) crc=crcTable[(crc^byte)&255]^(crc>>>8);
    }
    return (crc^0xffffffff)>>>0;
  }
  function header(size){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
  async function zip(entries,date){
    const local=[],directory=[];let offset=0,dirSize=0;
    const day=(Math.max(0,Math.min(127,date.getFullYear()-1980))<<9)|((date.getMonth()+1)<<5)|date.getDate();
    const time=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1);
    for(const [name,blob] of entries){
      const text=encoder.encode(name),size=blob.size,crc=await fileCRC(blob);
      if(size+offset+text.length+30>=0xffffffff)throw Error('Scan exceeds the ZIP file size limit.');
      const l=header(30),v=l.view;
      v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);
      v.setUint16(10,time,true);v.setUint16(12,day,true);v.setUint32(14,crc,true);v.setUint32(18,size,true);v.setUint32(22,size,true);v.setUint16(26,text.length,true);
      local.push(l.bytes,text,blob);
      const d=header(46),w=d.view;w.setUint32(0,0x02014b50,true);
      w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(12,time,true);w.setUint16(14,day,true);w.setUint32(16,crc,true);w.setUint32(20,size,true);w.setUint32(24,size,true);w.setUint16(28,text.length,true);w.setUint32(42,offset,true);
      directory.push(d.bytes,text);dirSize+=46+text.length;offset+=30+text.length+size;
    }
    const e=header(22),w=e.view;w.setUint32(0,0x06054b50,true);w.setUint16(8,entries.length,true);w.setUint16(10,entries.length,true);w.setUint32(12,dirSize,true);w.setUint32(16,offset,true);
    return new Blob([...local,...directory,e.bytes],{type:'application/zip'});
  }
  async function inspect(blob){
    const start=await blob.slice(0,65536).arrayBuffer(),prefix=new DataView(start);
    if(start.byteLength>=4&&prefix.getUint32(0,true)===0x46546c67){
      if(start.byteLength<20||prefix.getUint32(4,true)!==2||prefix.getUint32(8,true)!==blob.size||
         prefix.getUint32(16,true)!==0x4e4f534a||prefix.getUint32(12,true)>blob.size-20)throw Error('This GLB is incomplete or has an unsupported version. Export it again.');
      return {format:'glb',encoding:'glTF 2.0 binary',hasDeclaredUnit:true,declaredUnit:'m'};
    }
    const s=new TextDecoder('latin1').decode(start);
    const end=/^end_header[ \t]*\r?\n/m.exec(s);
    if(!/^ply\r?\n/.test(s)||!end)throw Error('Choose a GLB or PLY exported by the 3D scanner.');
    const h=s.slice(0,end.index);
    const fmt=/^format\s+(ascii|binary_little_endian|binary_big_endian)\s+1\.0\s*$/m.exec(h);
    const verts=/^element\s+vertex\s+(\d+)\s*$/m.exec(h),faces=/^element\s+face\s+(\d+)\s*$/m.exec(h);
    if(!fmt||!verts||Number(verts[1])<1)throw Error('This PLY has no readable 3D scan points.');
    const u=/^(?:comment|obj_info)\s+(?:(?:length|length[_ ]measurement|export|model|coordinate)[_ ]+)?units?\s*[:=]?\s+([a-zA-Z]+)\s*$/im.exec(h);
    return {format:'ply',encoding:fmt[1],vertexCount:Number(verts[1]),faceCount:faces?Number(faces[1]):0,hasDeclaredUnit:!!u,declaredUnit:u?(unitNames[u[1].toLowerCase()]||null):null};
  }
  function bounds(positions){
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<positions.length;i+=3)for(let j=0;j<3;j++){
      const v=positions[i+j];if(v<lo[j])lo[j]=v;if(v>hi[j])hi[j]=v;
    }
    return {min:lo,max:hi,span:hi.map((v,i)=>v-lo[i])};
  }
  function scale(info,box,source,confirmedMm=false){
    const native=source==='WTL TrueDepth',unit=native?'m':info.hasDeclaredUnit?info.declaredUnit:confirmedMm?'mm':null;
    const basis=native?'native scanner contract':info.format==='glb'?'glTF 2.0 scene metres':info.hasDeclaredUnit?'PLY header':confirmedMm?'operator confirmed millimetre export':'unknown';
    if(!Object.hasOwn(factors,unit))return {unit:null,basis,usable:false,reason:info.hasDeclaredUnit?'The scan declares an unsupported unit.':'This PLY has no units. Export as GLB for automatic scale, or confirm a known millimetre export.'};
    const span=Math.max(...box.span)*factors[unit];
    if(!Number.isFinite(span)||span<70||span>850)return {unit,basis,usable:false,reason:'Scan size is outside the head-scan screening range. Check export units and cropping.'};
    return {unit,basis,usable:true,reason:''};
  }
  function csvCell(v){
    if(v===null||v===undefined)return '""';
    let s=String(v);if(typeof v==='string'&&/^[\s]*[=+@-]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  function csv(record){
    const rows=[['participant','capture_id','measurement','measurement_id','status','value_mm','method','reason']];
    for(const v of record.measurements)rows.push([record.participant,record.captureId,v.label,v.id,v.status,Number.isFinite(v.valueMm)?Number(v.valueMm.toFixed(3)):null,v.method,v.reason]);
    return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
  }
  async function archive(scan,record,analysisPly){
    const entries=[[record.rawScan.path,scan]];
    if(analysisPly)entries.push(['scan.ply',analysisPly]);
    entries.push(['measurements.csv',new Blob([csv(record)],{type:'text/csv'})],['record.json',new Blob([JSON.stringify(record,null,2)+'\n'],{type:'application/json'})]);
    return zip(entries,new Date(record.createdAt));
  }
  return {inspect,bounds,scale,csv,archive};
})();
