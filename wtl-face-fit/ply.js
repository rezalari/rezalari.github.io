// Read coloured PLY meshes and point clouds. Geometry remains in the source units.
const PlyReader = (() => {
  const types = {};
  for (const [names, bytes, getter] of [
    ['char int8',1,'getInt8'], ['uchar uint8',1,'getUint8'],
    ['short int16',2,'getInt16'], ['ushort uint16',2,'getUint16'],
    ['int int32',4,'getInt32'], ['uint uint32',4,'getUint32'],
    ['float float32',4,'getFloat32'], ['double float64',8,'getFloat64']
  ]) for (const name of names.split(' ')) types[name] = {bytes, getter};
  function read(buffer) {
    const head = new TextDecoder('latin1').decode(new Uint8Array(buffer,0,Math.min(65536,buffer.byteLength)));
    const end = /^end_header[ \t]*\r?\n/m.exec(head);
    if (!end || !/^ply\r?\n/.test(head)) throw Error('Choose a PLY file with a complete header.');
    const offset = end.index + end[0].length;
    let format, element;
    const elements = [];
    for (const line of head.slice(0,end.index).trim().split(/\r?\n/)) {
      const w = line.trim().split(/\s+/);
      if (w[0] === 'format') format = w[1];
      if (w[0] === 'element') {
        const count = Number(w[2]);
        if (!Number.isSafeInteger(count) || count < 0 || count > 5000000) throw Error('Invalid or oversized PLY element count.');
        element = {name:w[1], count, props:[]}; elements.push(element);
      }
      if (w[0] === 'property') {
        const list = w[1] === 'list', kind = list ? w[3] : w[1];
        if (!element || !Object.hasOwn(types,kind) || (list && !Object.hasOwn(types,w[2]))) throw Error('Unsupported PLY property.');
        element.props.push({name:w[list?4:2], kind, lengthKind:list?w[2]:null});
      }
    }
    const verts = elements.find(e=>e.name==='vertex');
    const keys = verts?.props.map(p=>p.name) || [];
    if (!verts?.count || !['x','y','z'].every(k=>keys.includes(k))) throw Error('The scan has no XYZ vertices.');
    const hasColour = ['red','green','blue'].every(k=>keys.includes(k));
    const positions = new Float32Array(verts.count*3);
    const colours = hasColour ? new Uint8Array(verts.count*3) : null;
    const indices = [];
    const ascii = format==='ascii', little = format==='binary_little_endian';
    if (!ascii && !little && format!=='binary_big_endian') throw Error('Unsupported PLY encoding.');
    const view = new DataView(buffer);
    const body = ascii ? new TextDecoder().decode(new Uint8Array(buffer,offset)) : '';
    let cursor = ascii ? 0 : offset, tokens, token;
    function beginRow() {
      let line;
      do {
        if (cursor>=body.length) throw Error('Incomplete PLY data.');
        let last=body.indexOf('\n',cursor);
        if (last<0) last=body.length;
        line=body.slice(cursor,last).trim(); cursor=last+1;
      } while (!line);
      tokens=line.split(/\s+/); token=0;
    }
    function scalar(kind) {
      if (ascii) {
        if (token >= tokens.length) throw Error('Incomplete PLY row.');
        return Number(tokens[token++]);
      }
      const t=types[kind];
      if (cursor+t.bytes>buffer.byteLength) throw Error('Incomplete binary PLY.');
      const value=view[t.getter](cursor,little); cursor+=t.bytes;
      return value;
    }
    for (const e of elements) {
      const vertex=e===verts, face=e.name==='face';
      for (let row=0;row<e.count;row++) {
        if (ascii) beginRow();
        for (const p of e.props) {
          if (p.lengthKind) {
            const n=scalar(p.lengthKind);
            if (!Number.isInteger(n)||n<0||n>100000) throw Error('Invalid PLY list length.');
            const isFace=face && (p.name==='vertex_indices'||p.name==='vertex_index');
            let first,prev;
            for (let k=0;k<n;k++) {
              const v=scalar(p.kind);
              if (isFace) {
                if (!Number.isInteger(v)||v<0||v>=verts.count) throw Error('Invalid triangle index.');
                if (!k) first=v;
                if (k>=2) indices.push(first,prev,v);
                prev=v;
              }
            }
          } else {
            const v=scalar(p.kind);
            if (!vertex) continue;
            if (p.name==='x'||p.name==='y'||p.name==='z') {
              if (!Number.isFinite(v)||Math.abs(v)>1e15) throw Error('Invalid XYZ coordinate in scan.');
              positions[row*3+('xyz'.indexOf(p.name))]=v;
            } else if (hasColour && ['red','green','blue'].includes(p.name)) {
              const floatColour=p.kind.startsWith('float')||p.kind==='double';
              colours[row*3+['red','green','blue'].indexOf(p.name)]=Math.round(Math.max(0,Math.min(255,floatColour?v*255:v)));
            }
          }
        }
      }
    }
    return {positions,colours,indices:indices.length?Uint32Array.from(indices):null};
  }
  return {read};
})();
