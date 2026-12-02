'use strict';
// Read an embedded, static glTF 2 scan in its scene coordinates (metres).
const GlbScan = (() => {
  const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  const component = {
    5120:['getInt8',1,127], 5121:['getUint8',1,255], 5122:['getInt16',2,32767],
    5123:['getUint16',2,65535], 5125:['getUint32',4,4294967295], 5126:['getFloat32',4,1]
  };
  const dims = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
  function requireValue(ok, message){ if(!ok)throw Error(message); }
  function localMatrix(node) {
    if(node.matrix)return node.matrix;
    const [x,y,z,w]=node.rotation||[0,0,0,1], [a,b,c]=node.scale||[1,1,1], t=node.translation||[0,0,0];
    return [(1-2*(y*y+z*z))*a,2*(x*y+z*w)*a,2*(x*z-y*w)*a,0,
      2*(x*y-z*w)*b,(1-2*(x*x+z*z))*b,2*(y*z+x*w)*b,0,
      2*(x*z+y*w)*c,2*(y*z-x*w)*c,(1-2*(x*x+y*y))*c,0,...t,1];
  }
  function multiply(a,b){
    return identity.map((_,i)=>{
      const row=i%4,col=i-row;
      return a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3];
    });
  }
  function texturePixels(bytes,mime){
    requireValue(mime==='image/png'||mime==='image/jpeg','This embedded texture format needs staff conversion.');
    return new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([bytes],{type:mime})),img=new Image();
      img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('The embedded scan texture could not be decoded.'));};
      img.onload=()=>{
        try{
          const ratio=Math.min(1,1536/Math.max(img.naturalWidth,img.naturalHeight));
          const canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(img,0,0,canvas.width,canvas.height);resolve(ctx.getImageData(0,0,canvas.width,canvas.height));
        }catch(e){reject(e);}finally{URL.revokeObjectURL(url);}
      };
      img.src=url;
    });
  }
  function texCoord(x,wrap) {
    if(wrap===33071)return Math.max(0,Math.min(1,x));
    if(wrap===33648){const phase=((x%2)+2)%2;return phase>1?2-phase:phase;}
    return x-Math.floor(x);
  }
  const linear=Array.from({length:256},(_,i)=>{const s=i/255;return s<=0.04045?s/12.92:Math.pow((s+.055)/1.055,2.4);});
  function srgb(l){return Math.round(255*Math.max(0,Math.min(1,l<=0.0031308?12.92*l:1.055*Math.pow(l,1/2.4)-.055)));}
  async function read(buffer){
    const file=new DataView(buffer);
    requireValue(file.byteLength>=28&&file.getUint32(0,true)===0x46546c67&&file.getUint32(4,true)===2&&file.getUint32(8,true)===file.byteLength,'Invalid GLB 2.0 file.');
    let doc,bin;
    for(let start=12;start<file.byteLength;){
      requireValue(start+8<=file.byteLength,'Incomplete GLB chunk.');
      const size=file.getUint32(start,true),type=file.getUint32(start+4,true);start+=8;
      requireValue(size%4===0 && start+size<=file.byteLength,'Invalid GLB chunk length.');
      if(type===0x4e4f534a){requireValue(!doc&&start===20,'Invalid GLB manifest.');doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,start,size)));}
      if(type===0x004e4942){requireValue(!bin,'Duplicate GLB binary data.');bin=new DataView(buffer,start,size);}
      start+=size;
    }
    requireValue(doc?.asset?.version==='2.0'&&bin&&doc.buffers?.[0]&&!doc.buffers[0].uri&&doc.buffers[0].byteLength<=bin.byteLength,'Choose a GLB with embedded mesh data.');
    const supported=new Set(['KHR_mesh_quantization','KHR_texture_transform','KHR_materials_unlit']);
    requireValue((doc.extensionsRequired||[]).every(x=>supported.has(x)),'This GLB uses an extension the on-device reader cannot process.');
    function slice(index){
      const v=doc.bufferViews?.[index],offset=v?.byteOffset??0,size=v?.byteLength;
      requireValue(v?.buffer===0&&!v.extensions?.EXT_meshopt_compression&&Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(size)&&size>=0&&offset+size<=doc.buffers[0].byteLength,'Invalid or compressed GLB buffer view.');
      return {offset,size,stride:v.byteStride};
    }
    function accessor(index,type){
      const a=doc.accessors?.[index],n=dims[a?.type],c=component[a?.componentType];
      requireValue(a&&type.includes(a.type)&&c&&!a.sparse&&Number.isSafeInteger(a.count)&&a.count>0&&a.count<=6000000,'Unsupported or invalid scan attribute.');
      const v=slice(a.bufferView),offset=a.byteOffset??0,stride=v.stride??(c[1]*n);
      requireValue(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(stride)&&stride>=c[1]*n&&offset+(a.count-1)*stride+c[1]*n<=v.size,'Scan attribute exceeds its buffer.');
      return {count:a.count,kind:a.componentType,get(i,k=0){const x=bin[c[0]](v.offset+offset+i*stride+k*c[1],true);return a.normalized?Math.max(-1,x/c[2]):x;}};
    }
    const parts=[],visited=new Set(),textureCache=new Map();
    let vertexCount=0,triangleCount=0;
    function visit(id,parent){
      const node=doc.nodes?.[id];
      requireValue(node&&!visited.has(id)&&visited.size<10000,'Invalid GLB scene hierarchy.');visited.add(id);
      const world=multiply(parent,localMatrix(node));
      requireValue(world.every(Number.isFinite)&&node.skin===undefined&&!node.extensions?.EXT_mesh_gpu_instancing,'Unsupported scan node transform.');
      if(node.mesh!==undefined){
        const mesh=doc.meshes?.[node.mesh];requireValue(mesh?.primitives,'Missing GLB mesh.');
        for(const p of mesh.primitives){
          const mode=p.mode??4;
          requireValue((mode===0||mode===4)&&!p.targets&&!p.extensions?.KHR_draco_mesh_compression,'Use an uncompressed point cloud or triangle mesh.');
          const pos=accessor(p.attributes?.POSITION,['VEC3']),idx=p.indices===undefined?null:accessor(p.indices,['SCALAR']);
          requireValue(!idx||[5121,5123,5125].includes(idx.kind),'Invalid scan indices.');
          const samples=idx?.count??pos.count;
          requireValue(mode!==4||samples%3===0,'Incomplete GLB triangles.');
          // Indexed points can refer to only part of a shared vertex buffer.
          const count=mode===0?samples:pos.count;
          vertexCount+=count;triangleCount+=mode===4?samples/3:0;
          requireValue(vertexCount<=2500000&&triangleCount<=2000000,'This mesh exceeds the on-device analysis budget.');
          parts.push({p,world,pos,idx,count,mode,samples});
        }
      }
      for(const child of node.children||[])visit(child,world);
    }
    const scene=doc.scenes?.[doc.scene??0];requireValue(scene?.nodes?.length,'No default scan scene.');
    for(const id of scene.nodes)visit(id,identity);
    requireValue(vertexCount>0,'This GLB has no scan points.');
    const positions=new Float32Array(3*vertexCount),colours=new Uint8Array(3*vertexCount);
    const indices=triangleCount?new Uint32Array(3*triangleCount):null;
    let base=0,faceIndex=0,hasColour=false;
    for(const {p,world:m,pos,idx,count,mode,samples} of parts){
      const mat=doc.materials?.[p.material]?.pbrMetallicRoughness||{},factor=mat.baseColorFactor||[1,1,1,1];
      const attr=p.attributes.COLOR_0===undefined?null:accessor(p.attributes.COLOR_0,['VEC3','VEC4']);
      const tex=mat.baseColorTexture,transform=tex?.extensions?.KHR_texture_transform||{};
      let pixels,uv,sampler;
      if(tex){
        const spec=doc.textures?.[tex.index],id=spec?.source,img=doc.images?.[id];
        requireValue(img?.bufferView!==undefined&&!img.uri,'Export with an embedded PNG or JPEG texture.');
        if(!textureCache.has(id)){const v=slice(img.bufferView);textureCache.set(id,await texturePixels(new Uint8Array(buffer,bin.byteOffset+v.offset,v.size),img.mimeType));}
        pixels=textureCache.get(id);sampler=doc.samplers?.[spec.sampler]||{};
        uv=accessor(p.attributes['TEXCOORD_'+(transform.texCoord??tex.texCoord??0)],['VEC2']);
      }
      requireValue((!attr||attr.count===pos.count)&&(!uv||uv.count===pos.count),'Mismatched scan vertex attributes.');
      if(attr||pixels)hasColour=true;
      const cs=Math.cos(transform.rotation||0),sn=Math.sin(transform.rotation||0),us=transform.scale||[1,1],ut=transform.offset||[0,0];
      function vertex(i){const v=idx?idx.get(i):i;requireValue(Number.isInteger(v)&&v>=0&&v<pos.count,'GLB vertex index out of range.');return v;}
      for(let i=0;i<count;i++){
        const v=mode===0?vertex(i):i,x=pos.get(v),y=pos.get(v,1),z=pos.get(v,2),o=3*(base+i);
        for(let k=0;k<3;k++){
          const coord=m[k]*x+m[4+k]*y+m[8+k]*z+m[12+k];
          requireValue(Number.isFinite(coord)&&Math.abs(coord)<1e12,'Invalid scan coordinates.');positions[o+k]=coord;
        }
        let pixel=0;
        if(pixels){
          const u=uv.get(v)*us[0],w=uv.get(v,1)*us[1];
          const s=texCoord(ut[0]+cs*u-sn*w,sampler.wrapS),t=texCoord(ut[1]+sn*u+cs*w,sampler.wrapT);
          const px=Math.min(pixels.width-1,Math.floor(s*pixels.width)),py=Math.min(pixels.height-1,Math.floor(t*pixels.height));
          pixel=4*(py*pixels.width+px);
        }
        for(let k=0;k<3;k++)colours[o+k]=srgb(factor[k]*(attr?attr.get(v,k):1)*(pixels?linear[pixels.data[pixel+k]]:1));
      }
      if(mode===4)for(let i=0;i<samples;i++)indices[faceIndex++]=base+vertex(i);
      base+=count;
    }
    return {positions,colours:hasColour?colours:null,indices};
  }
  function toPly({positions,colours,indices}){
    const n=positions.length/3,faces=(indices?.length||0)/3;
    const head=['ply','format binary_little_endian 1.0','comment units m','element vertex '+n,'property float x','property float y','property float z'];
    if(colours)head.push('property uchar red','property uchar green','property uchar blue');
    if(faces)head.push('element face '+faces,'property list uchar uint vertex_indices');
    head.push('end_header','');const bytes=new ArrayBuffer(n*(colours?15:12)+faces*13),view=new DataView(bytes);let pos=0;
    for(let i=0;i<positions.length;i+=3){
      for(let k=0;k<3;k++,pos+=4)view.setFloat32(pos,positions[i+k],true);
      if(colours)for(let k=0;k<3;k++)view.setUint8(pos++,colours[i+k]);
    }
    for(let i=0;i<faces;i++){view.setUint8(pos++,3);for(let k=0;k<3;k++,pos+=4)view.setUint32(pos,indices[3*i+k],true);}
    return new Blob([head.join('\n'),bytes],{type:'application/octet-stream'});
  }
  return {read,toPly};
})();
