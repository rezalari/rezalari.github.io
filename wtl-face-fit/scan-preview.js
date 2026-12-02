'use strict';
// Render the actual imported triangles or samples with depth testing.
const ScanPreview = (() => {
  const vertex = `#version 300 es
    in vec3 position;
    in vec3 colour;
    uniform vec3 centre;
    uniform vec2 angle;
    uniform vec2 viewportScale;
    uniform float extent;
    out vec3 surface;
    out vec3 rgb;
    void main() {
      vec3 p=(position-centre)/extent;
      float c=cos(angle.x),s=sin(angle.x),t=cos(angle.y),u=sin(angle.y);
      vec3 yaw=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);
      surface=vec3(yaw.x,t*yaw.y-u*yaw.z,u*yaw.y+t*yaw.z);
      gl_Position=vec4(surface.xy*viewportScale,-surface.z*.48,1.);
      gl_PointSize=2.1;
      rgb=colour;
    }`;
  const fragment = `#version 300 es
    precision highp float;
    in vec3 surface;
    in vec3 rgb;
    uniform bool mesh;
    uniform bool coloured;
    out vec4 outColour;
    void main() {
      vec3 base=coloured?rgb:vec3(.77,.82,.79);
      float light=1.;
      if(mesh) {
        vec3 normal=normalize(cross(dFdx(surface),dFdy(surface)));
        light=.48+.52*abs(dot(normal,normalize(vec3(-.4,.55,1.))));
      }
      outColour=vec4(base*light,1.);
    }`;
  function open(canvas,data,bounds) {
    if(!canvas.getContext)return null;
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:true});
    if(!gl)return null;
    const program=gl.createProgram(),buffers=[],shaders=[];
    let active=true,yaw=0,pitch=0,drag=null,zoom=1;
    const centre=bounds.min.map((lo,i)=>(lo+bounds.max[i])/2);
    const extent=Math.hypot(...bounds.span)/2;
    function close(){
      if(!active)return;active=false;
      canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=canvas.onkeydown=null;
      for(const buffer of buffers)gl.deleteBuffer(buffer);
      for(const shader of shaders)gl.deleteShader(shader);
      gl.deleteProgram(program);
    }
    try{
      if(!(extent>0))throw Error('Degenerate geometry');
      for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('Preview shader unavailable');
        gl.attachShader(program,shader);
      }
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Preview unavailable');
      gl.useProgram(program);
      function attribute(name,values,type,normalized){
        const location=gl.getAttribLocation(program,name),buf=gl.createBuffer();buffers.push(buf);
        gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW);
        gl.vertexAttribPointer(location,3,type,normalized,0,0);gl.enableVertexAttribArray(location);
      }
      attribute('position',data.positions,gl.FLOAT,false);
      const colorLoc=gl.getAttribLocation(program,'colour');
      if(data.colours)attribute('colour',data.colours,gl.UNSIGNED_BYTE,true);
      else{gl.disableVertexAttribArray(colorLoc);gl.vertexAttrib3f(colorLoc,1,1,1);}
      const mesh=Boolean(data.indices?.length);
      if(mesh){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,b);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.indices,gl.STATIC_DRAW);}
      const uniform=name=>gl.getUniformLocation(program,name);
      const angles=uniform('angle'),scale=uniform('viewportScale');
      gl.uniform3fv(uniform('centre'),centre);gl.uniform1f(uniform('extent'),extent);
      gl.uniform1i(uniform('mesh'),mesh);gl.uniform1i(uniform('coloured'),Boolean(data.colours));
      gl.enable(gl.DEPTH_TEST);gl.clearColor(.10,.13,.14,1);
      let width=0,height=0;
      function draw(){
        if(!active)return;
        const ratio=Math.min(2,window.devicePixelRatio||1);
        width=Math.max(1,Math.round((canvas.clientWidth||360)*ratio));height=Math.max(1,Math.round((canvas.clientHeight||270)*ratio));
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(angles,yaw,pitch);
        gl.uniform2f(scale,.99*zoom*Math.min(1,height/width),.99*zoom*Math.min(1,width/height));
        if(mesh)gl.drawElements(gl.TRIANGLES,data.indices.length,gl.UNSIGNED_INT,0);
        else gl.drawArrays(gl.POINTS,0,data.positions.length/3);
      }
      canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,e.pointerId];canvas.setPointerCapture(e.pointerId);};
      canvas.onpointermove=e=>{
        if(!drag||drag[2]!==e.pointerId)return;
        yaw+=(e.clientX-drag[0])*.012;pitch+=(e.clientY-drag[1])*.012;drag=[e.clientX,e.clientY,e.pointerId];draw();
      };
      canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
      canvas.onkeydown=e=>{
        const steps={ArrowLeft:[-.25,0],ArrowRight:[.25,0],ArrowUp:[0,-.25],ArrowDown:[0,.25]};
        if(steps[e.key]){e.preventDefault();yaw+=steps[e.key][0];pitch+=steps[e.key][1];draw();}
      };
      function changeZoom(factor){zoom=Math.min(3,Math.max(.65,zoom*factor));draw();}
      draw();if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('Preview buffers unavailable');
      return {close,changeZoom};
    }catch{close();return null;}
  }
  return {open};
})();
