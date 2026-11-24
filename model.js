let activeItem, frontPhoto;
const canvas=document.querySelector('#model'), stage=canvas.parentElement, fallback=document.querySelector('#fallback');
const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false});
let base=0, drag=null, hoveringStage=false;
let renderer,angle=0,pitch=0,target=0,tilt=0,frame=0,version=0,orbitFrame=0,floatY=0;
const still=matchMedia('(prefers-reduced-motion: reduce)');
const isAccessoryItem=item=>item?.[2]==='Accessories';
// Coordinates are normalized to the cropped piece photograph used as the mesh texture.
const features={
  modern8:[['Branch embroidery',.48,.19],['Trouser pleats',.56,.57],['Sleeve drape',0.8,0.3]],
  modern1:[['High neckline',.49,.095],['Cape drape',.32,.78],['Waist opening',0.49,0.315]],
  modern4:[['Cropped hem',.48,.25],['Draped waist',.52,.47],['Cape sleeve',0.27,0.49]],
  modern5:[['Stand collar',.49,.11],['Tonal brocade',.53,.39],['Sleeve cuff',0.925,0.886]],
  modern6:[['Cropped bodice',.49,.19],['Side panel',.76,.54],['Waist pleats',0.49,0.4]],
  modern7:[['Embroidered bodice',.48,.21],['Trouser pleats',.48,.54],['Long sleeve',0.83,0.37]],
  modern9:[['Shoulder motif',.28,.085],['Pleated waist',.51,.44],['Bodice hem',0.52,0.32]],
  classic1:[['Gold floral embroidery',.59,.44],['Pointed collar',.45,.11],['Sleeve cuff',0.925,0.803]],
  classic2:[['Floral stitching',.51,.42],['Collar',.48,.12],['Front opening',0.51,0.61]],
  classic3:[['Embroidered panel',.56,.42],['Placket',.53,.25],['Pointed collar',0.53,0.1]],
  classic4:[['Front piping',.44,.42],['Collar edge',.52,.12],['Embroidered panel',0.58,0.47]],
  classic5:[['Black plume motif',.52,.57],['Upper plume',.61,.22],['Collar edge',0.52,0.11]],
  formal1:[['Lapel trim',.33,.28],['Jacket front',.49,.60],['Shoulder trim',0.73,0.097]],
  formal2:[['Silver lapel',.32,.26],['Gathered front',.50,.59],['Lapel edge',0.77,0.21]],
  formal4:[['Green shoulder panel',.68,.16],['Argyle pattern',.50,.56],['Lapel edge',0.61,0.23]],
  formal5:[['Gold braid',.54,.54],['Upper trim',.64,.28],['Lower braid',0.6,0.7]],
  creative1:[['Denim paneling',.42,.29],['Diamond patchwork',.52,.73],['Cropped hem',0.39,0.455]],
  creative2:[['Sculpted chest',.38,.29],['Silver relief',.55,.68],['Waist contour',0.27,0.71]],
  acc1:[['Laurel leaf veining',.37,.56],['Double-row stem',.56,.62],['Curved headband',.72,.36]],
  acc2:[['Honeycomb scale relief',.23,.52],['Beaded cuff border',.61,.25],['Open-back interior',.50,.63]],
  acc3:[['Textured filigree plate',.16,.62],['Hinged knuckle joint',.42,.30],['Amber cabochon tip',.87,.76]],
  acc4:[['Matte onyx stud',.86,.31],['Twisted outer hoop',.28,.088],['Beaded inner ring',.309,.458]],
  acc5:[['Gold floral lacework',.58,.39],['Pierced lattice ribs',.28,.66],['Carved guard stick',.74,.88]],
  acc6:[['Brushed pewter texture',.72,.52],['Sculpted drop curve',.28,.72],['Matching square stud',.62,.18]],
  acc7:[['High-polish dome',.32,.70],['Curved contour',.68,.38],['Clip-on clasp',.35,.44]],
  acc8:[['Botanical scrollwork',.23,.42],['Scalloped cuff rim',.34,.61],['Interior relief',.68,.34]]
};
const pins=document.querySelector('#feature-pins');
const options=document.querySelector('#detail-options');
const loupe=document.querySelector('#fabric-loupe');
const magnify=document.querySelector('#magnify');
let marks=[],pinned=null,inspected=null;

function inspect(mark){
  if(inspected!==mark){
    if(mark&&!still.matches)loupe.firstElementChild.animate(
      [{transform:'scale(.90)',filter:'brightness(.82)'},{transform:'scale(1)',filter:'brightness(1)'}],
      {duration:260,easing:'ease-out'}
    );
    inspected=mark;
  }
  for(const feature of marks){
    feature.pin.classList.toggle('examined',feature===mark);
    for(const button of [feature.pin,feature.option])button.setAttribute('aria-pressed',String(feature===pinned));
  }
  magnify.setAttribute('aria-pressed',String(!!pinned));
  loupe.hidden=!mark;
  if(!mark)return;

  const [label,u,v]=mark.data;
  const size=132,width=size*6,height=width/(frontPhoto.naturalWidth/frontPhoto.naturalHeight||.7);
  const swatch=loupe.firstElementChild;
  swatch.style.backgroundImage='url("'+frontPhoto.src+'")';
  swatch.style.backgroundSize=width+'px '+height+'px';
  swatch.style.backgroundPosition=(size/2-u*width)+'px '+(size/2-v*height)+'px';
  loupe.lastElementChild.textContent=label;
  loupe.classList.toggle('opposite',u>.55);
}

function toggleDetail(mark){
  pinned=pinned===mark?null:mark;
  inspect(pinned);
}

function preparePins(item){
  pins.replaceChildren();
  options.replaceChildren();
  marks=features[item[0]].map(data=>{
    const pin=document.createElement('button'),option=document.createElement('button');
    const mark={data,pin,option};
    for(const button of [pin,option]){
      button.type='button';
      button.onpointerenter=e=>{if(e.pointerType==='mouse')inspect(mark)};
      button.onpointerleave=()=>inspect(pinned);
      button.onfocus=()=>inspect(mark);
      button.onblur=()=>inspect(pinned);
      button.onclick=()=>toggleDetail(mark);
    }
    pin.className='fabric-pin';
    pin.setAttribute('aria-label','Inspect '+data[0]);
    option.textContent=data[0];
    pins.append(pin);
    options.append(option);
    return mark;
  });
  pinned=null;
  inspect(null);
}
function positionPins(aspect,depthAt){
  const w=stage.clientWidth,h=stage.clientHeight;
  pins.hidden=Math.cos(angle)<.72||!frontPhoto?.naturalWidth;
  if(pins.hidden)return;
  const zoom=Math.min(.88,.88*w/h/aspect);
  for(const mark of marks){
    const [,u,v]=mark.data,x=(u*2-1)*aspect,y=1-2*v,z=depthAt(u,v);
    const rx=x*Math.cos(angle)+z*Math.sin(angle),rz=z*Math.cos(angle)-x*Math.sin(angle);
    const ry=y*Math.cos(pitch)-rz*Math.sin(pitch)+floatY,k=3.8/(3.8-rz*Math.cos(pitch)-y*Math.sin(pitch));
    mark.pin.style.left=(w/2+rx*zoom*k*h/2)+'px';mark.pin.style.top=(h/2-ry*zoom*k*h/2)+'px';
  }
}
function createRenderer(canvas,gl){
  const program=gl.createProgram();
  for(const [kind,source] of [[gl.VERTEX_SHADER,`
    attribute vec3 point;attribute vec2 uv;varying vec2 tex;varying float light,sheen;
    uniform vec2 turn,scale; uniform float detailShift,side,rigid,floatOffset;
    void main(){
      float hem=smoothstep(.25,1.,uv.y);
      float sway=(1.-rigid)*hem*sin(turn.x)*.045*sin(uv.y*3.2+uv.x*4.);
      float x=(point.x+sway)*cos(turn.x)+side*point.z*sin(turn.x);
      float z=side*point.z*cos(turn.x)-point.x*sin(turn.x);
      float y=point.y*cos(turn.y)-z*sin(turn.y)+floatOffset;
      z=z*cos(turn.y)+point.y*sin(turn.y);
      float perspective=3.8/(3.8-z);
      gl_Position=vec4(vec2(x,y-detailShift)*scale*perspective,-z*.5,1.);
      tex=uv;
      // A broad studio light follows the visible curvature as the piece turns.
      light=1.+.17*z-.12*x+.025*point.y;
      float glint=exp(-pow((x-sin(turn.x*1.4)*.45)/.42,2.))*max(0.,z+.15);
      sheen=rigid*glint*.16;
    }`],[gl.FRAGMENT_SHADER,`
    precision mediump float;varying vec2 tex;varying float light,sheen;uniform sampler2D fabric;uniform float lining,solid,profileBlend,metallic;
    uniform vec3 profileCloth;
    void main(){vec4 c=texture2D(fabric,tex);if(solid<.5&&c.a<.45)discard;
      float luma=dot(c.rgb,vec3(.299,.587,.114));
      vec3 color=c.rgb*light+metallic*sheen*smoothstep(.22,.82,luma)*vec3(1.,.96,.86);
      if(lining>.5&&!gl_FrontFacing){
        vec2 local=(tex-vec2(.5,.46))*vec2(1.9,1.4);
        float curve=clamp(dot(local,local),0.,1.);
        float brushed=.017*sin(tex.y*1280.+5.*sin(tex.x*7.));
        float value=.37+.19*curve-.075*local.x+.04*cos(tex.y*15.)+brushed;
        color=vec3(value*.98,value,value*1.025);
      }
      // A profile exposes material depth where the photographs provide no direct view.
      float fabricShade=clamp(dot(color-profileCloth,vec3(.2126,.7152,.0722)),-.18,.18);
      vec3 profile=profileCloth*light+fabricShade*.42;
      color=mix(color,profile,profileBlend);
      gl_FragColor=vec4(color,1.);}
    `]]){
    const shader=gl.createShader(kind);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Mesh program unavailable');
  gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(const [name,size,offset] of [['point',3,0],['uv',2,12]]){
    const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,20,offset);
  }
  const textures=Array.from({length:2},()=>{
    const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
    for(const [key,value] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,value);
    return texture;
  });
  const rotation=gl.getUniformLocation(program,'turn'),scale=gl.getUniformLocation(program,'scale');
  const profileCloth=gl.getUniformLocation(program,'profileCloth');
  const profileBlend=gl.getUniformLocation(program,'profileBlend');
  const rigidLoc=gl.getUniformLocation(program,'rigid');
  const metallicLoc=gl.getUniformLocation(program,'metallic');
  const floatLoc=gl.getUniformLocation(program,'floatOffset');
  let count=0,rimCount=0,aspect=1,openShell=false,accessoryMode=false,depthAt=()=>0;
  return {
    set(image,back,opts={}){
      aspect=image.width/image.height;openShell=image.src.endsWith("/creative2-form.webp");
      accessoryMode=!!opts.accessory;
      const sample=document.createElement('canvas'), nx=100,ny=140;sample.width=nx+1;sample.height=ny+1;
      const ctx=sample.getContext('2d');ctx.drawImage(image,0,0,nx+1,ny+1);
      const pixels=ctx.getImageData(0,0,nx+1,ny+1).data,vertices=[],rows=[];
      const fullLength=aspect<.63;
      const clothSamples=[[],[],[]];
      for(let y=15;y<ny*.75;y++){
        for(let x=0;x<=nx;x++){
          if(!accessoryMode&&x>nx*.33&&x<nx*.67)continue;
          const pixel=(y*(nx+1)+x)*4;
          if(pixels[pixel+3]<230)continue;
          clothSamples.forEach((channel,c)=>channel.push(pixels[pixel+c]));
        }
      }
      gl.uniform3fv(profileCloth,clothSamples.map(channel=>{
        channel.sort((a,b)=>a-b);
        return (channel[Math.floor(channel.length/2)]??50)/255;
      }));
      // Distance to a silhouette edge approximates the rounded depth of each piece.
      const width=nx+1,dist=new Float32Array(width*(ny+1));
      for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
        const k=j*width+i;
        dist[k]=i&&j&&i<nx&&j<ny&&pixels[k*4+3]>95?Math.min(dist[k-1]+aspect/nx,dist[k-width]+1/ny):0;
      }
      for(let j=ny-1;j>0;j--)for(let i=nx-1;i>0;i--){
        const k=j*width+i;
        dist[k]=Math.min(dist[k],dist[k+1]+aspect/nx,dist[k+width]+1/ny);
      }
      for(let j=0;j<=ny;j++){
        const row=[];for(let i=0;i<=nx;i++){
          const u=i/nx,v=j/ny,d=dist[j*width+i];
          let z;
          if(accessoryMode){
            const radius=aspect>1.35?.14:.18;
            const t=Math.min(1,d/radius);
            z=.004+radius*Math.sqrt(t*(2-t));
          }else{
            // Rounded cross-section tapers continuously into cuffs, hems and cutouts.
            const waist=fullLength?.36:.69;
            const waistCurve=Math.exp(-Math.pow((v-waist)/.13,2));
            const chest=Math.exp(-Math.pow((v-waist*.48)/.18,2));
            const radius=(openShell?.15:fullLength?.24:.31)*(1+.17*chest-.23*waistCurve);
            const t=Math.min(1,d/radius);
            z=.002+radius*Math.sqrt(t*(2-t))*(1+.035*Math.sin(u*24+v*4));
          }
          row.push([(u*2-1)*aspect,1-2*v,z,u,v]);
        }rows.push(row);
      }
      depthAt=(u,v)=>rows[Math.round(v*ny)][Math.round(u*nx)][2];
      // Clip the caps to one alpha contour and bridge every contour segment, including holes.
      const rim=[];
      function node(i,j){
        if(i>=0&&i<=nx&&j>=0&&j<=ny)
          return {p:rows[j][i],a:pixels[(j*width+i)*4+3]};
        const u=i/nx,v=j/ny;
        return {p:[(2*u-1)*aspect,1-2*v,.021,u,v],a:0};
      }
      function triangle(tri){
        const poly=[],edge=[];
        for(let n=0;n<3;n++){
          const a=tri[n],b=tri[(n+1)%3];
          if(a.a>127.5)poly.push(a.p);
          if((a.a>127.5)===(b.a>127.5))continue;
          const t=(127.5-a.a)/(b.a-a.a);
          const p=a.p.map((value,k)=>value+(b.p[k]-value)*t);
          // Sample just inside the edge to avoid transparent background colors on the seam.
          p[2]=accessoryMode?.004:.002;
          const inner=a.a>b.a?a.p:b.p;
          const ix=Math.max(1,Math.min(nx-1,Math.round(inner[3]*nx)));
          const iy=Math.max(1,Math.min(ny-1,Math.round(inner[4]*ny)));
          const k=iy*width+ix,gx=dist[k+1]-dist[k-1],gy=dist[k+width]-dist[k-width];
          const length=Math.hypot(gx,gy)||1;
          p[3]=Math.max(0,Math.min(1,inner[3]+1.3*gx/(length*nx)));
          p[4]=Math.max(0,Math.min(1,inner[4]+1.3*gy/(length*ny)));
          poly.push(p);edge.push(p);
        }
        for(let n=1;n+1<poly.length;n++)vertices.push(...poly[0],...poly[n],...poly[n+1]);
        if(edge.length===2){
          const [a,b]=edge,ar=[...a],br=[...b];ar[2]*=-1;br[2]*=-1;
          rim.push(...a,...b,...ar,...b,...br,...ar);
        }
      }
      for(let j=-1;j<=ny;j++)for(let i=-1;i<=nx;i++){
        const a=node(i,j),b=node(i+1,j),c=node(i,j+1),d=node(i+1,j+1);
        triangle([a,b,c]);triangle([b,d,c]);
      }
      count=vertices.length/5;rimCount=rim.length/5;
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices.concat(rim)),gl.STATIC_DRAW);
      for(const [i,source] of [image,back].entries()){
        gl.bindTexture(gl.TEXTURE_2D,textures[i]);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      }
    },
    positionPins(){positionPins(aspect,depthAt)},
    draw(angle,pitch,yOffset=0){
      const dpr=Math.min(devicePixelRatio||1,2),w=Math.round(canvas.clientWidth*dpr),h=Math.round(canvas.clientHeight*dpr);
      if(!w||!h)return;
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      const zoom=Math.min(.88,.88*w/h/aspect);gl.uniform2f(scale,zoom*h/w,zoom);
      gl.uniform1f(gl.getUniformLocation(program,'detailShift'),0);gl.uniform2f(rotation,angle,pitch);
      gl.uniform1f(rigidLoc,accessoryMode?1:0);
      gl.uniform1f(metallicLoc,accessoryMode?1:0);
      gl.uniform1f(floatLoc,yOffset);
      const profile=Math.max(0,1-Math.abs(Math.cos(angle))/.55);
      const blend=openShell?0:(accessoryMode?.42:1)*profile*profile*(3-2*profile);
      gl.uniform1f(profileBlend,blend);
      for(let i=0;i<2;i++){
        const inside=openShell&&i===0;
        if(inside)gl.disable(gl.CULL_FACE);else gl.enable(gl.CULL_FACE);
        gl.uniform1f(gl.getUniformLocation(program,'lining'),inside?1:0);
        gl.uniform1f(gl.getUniformLocation(program,'solid'),i&&openShell?0:1);
        gl.frontFace(i?gl.CCW:gl.CW);gl.bindTexture(gl.TEXTURE_2D,textures[i]);gl.uniform1f(gl.getUniformLocation(program,'side'),i?-1:1);gl.drawArrays(gl.TRIANGLES,0,count);
      }
      gl.disable(gl.CULL_FACE);
      gl.uniform1f(gl.getUniformLocation(program,'side'),1);
      gl.uniform1f(gl.getUniformLocation(program,'solid'),1);
      gl.uniform1f(gl.getUniformLocation(program,'lining'),0);
      gl.bindTexture(gl.TEXTURE_2D,textures[0]);
      gl.drawArrays(gl.TRIANGLES,count,rimCount);

    }
  };
}
try{if(gl)renderer=createRenderer(canvas,gl)}catch(error){console.warn(error)}
if(!renderer){
  for(const id of ['left','right'])document.getElementById(id).hidden=true;
  stage.setAttribute('aria-label','Piece photograph. Use detail view to magnify.');
}
function drawStage(){
  if(renderer&&!canvas.hidden){
    renderer.positionPins();
    renderer.draw(angle,pitch,floatY);
  }else if(frontPhoto?.naturalWidth){
    positionPins(frontPhoto.naturalWidth/frontPhoto.naturalHeight,()=>0);
  }
}
function paint(){
  frame=0;angle+=(target-angle)*.2;pitch+=(tilt-pitch)*.2;drawStage();
  if(Math.abs(target-angle)+Math.abs(tilt-pitch)>.001)frame=requestAnimationFrame(paint);
}
function stopOrbit(){
  if(orbitFrame){cancelAnimationFrame(orbitFrame);orbitFrame=0}
  floatY=0;
}
function startOrbit(){
  if(orbitFrame||still.matches||!renderer||!isAccessoryItem(activeItem))return;
  const start=performance.now();
  function tick(now){
    orbitFrame=0;
    if(!isAccessoryItem(activeItem)||still.matches||canvas.hidden){floatY=0;return}
    if(!drag&&!hoveringStage&&!pinned){
      const t=(now-start)/1000;
      const desiredAngle=base+Math.sin(t*.72)*.42;
      const desiredPitch=Math.sin(t*.48)*.085;
      floatY=Math.sin(t*1.15)*.024;
      angle+=(desiredAngle-angle)*.08;
      pitch+=(desiredPitch-pitch)*.08;
      drawStage();
    }else if(Math.abs(floatY)>.0005){
      floatY*=.85;
      drawStage();
    }
    orbitFrame=requestAnimationFrame(tick);
  }
  orbitFrame=requestAnimationFrame(tick);
}
function rotate(x,y=0){target=x;tilt=y;if(still.matches){angle=target;pitch=y}if(!frame)frame=requestAnimationFrame(paint)}
function turn(x){
  base=x;rotate(base);
  const back=Math.cos(base)<0;
  document.querySelector('#reverse').textContent=back?'View front':'View back';
  if(!renderer&&activeItem){
    fallback.src='assets/'+activeItem[0]+(back?'-reverse.webp':'-form.webp');
    fallback.style.scale=back?'-1 1':'1';fallback.alt=activeItem[1]+(back?' rear view':' front view');
  }
}
stage.onpointerdown=e=>{if(e.button!==0||e.target.closest('button'))return;drag={id:e.pointerId,x:e.clientX,base};stage.setPointerCapture(e.pointerId)};
stage.onpointerenter=e=>{if(e.pointerType==='mouse')hoveringStage=true};
stage.onpointermove=e=>{
  if(e.target.closest('.fabric-pin'))return;
  if(drag?.id===e.pointerId){turn(drag.base+(e.clientX-drag.x)*Math.PI*2/stage.clientWidth);return}
  if(!still.matches&&e.pointerType==='mouse'){hoveringStage=true;const r=stage.getBoundingClientRect();rotate(base+((e.clientX-r.left)/r.width-.5)*.6,((e.clientY-r.top)/r.height-.5)*.16)}
};
stage.onlostpointercapture=()=>{drag=null};
stage.onpointerleave=()=>{hoveringStage=false;if(!drag)rotate(base)};
document.querySelector('#reverse').onclick=()=>turn((Math.round(base/Math.PI)+1)*Math.PI);
document.querySelector('#left').onclick=()=>turn(base-Math.PI/4);
document.querySelector('#right').onclick=()=>turn(base+Math.PI/4);
stage.onkeydown=e=>{if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();turn(base+(e.key==='ArrowRight'?1:-1)*Math.PI/4)}};
async function loadForm(item){
  return Promise.all(['-form.webp','-reverse.webp'].map(async suffix=>{
    const im=new Image();im.src='assets/'+item[0]+suffix;await im.decode();return im;
  }));
}
new ResizeObserver(drawStage).observe(stage);
export function showModel(item){
  activeItem=item;
  stopOrbit();
  const [id,name,type]=item,token=++version,url='assets/'+id+'-form.webp',accessory=isAccessoryItem(item);
  document.querySelector('#stageName').textContent=name;document.querySelector('#stageType').textContent=type;
  magnify.textContent=accessory?'Piece detail':'Fabric detail';
  turn(0);angle=0;pitch=0;
  document.querySelector('#view-note').textContent=accessory?'Gently animated in 3D — drag to rotate 360° and inspect the metalwork, finish, and silhouette.':id==='creative2'?'Turn the piece to see the black ribbon tied across the open back.':item[5]?'Follow the drape from shoulder to hem as you turn the garment.':'Turn the garment to explore its silhouette and modeled back.';
  frontPhoto=new Image();
  frontPhoto.src=url;
  frontPhoto.onload=()=>{
    if(token!==version)return;
    drawStage();
    if(inspected)inspect(inspected);
  };
  preparePins(item);
  pins.hidden=true;
  fallback.src=url;fallback.alt=name;fallback.hidden=false;canvas.hidden=true;
  if(renderer)loadForm(item).then(images=>{if(token!==version)return;renderer.set(images[0],images[1],{accessory});canvas.hidden=false;fallback.hidden=true;drawStage();if(accessory)startOrbit()}).catch(()=>{});

}

let cardCanvas,cardRenderer,hovered,hoverVersion=0;
export function attachHover(surface,item){
  if(!renderer||!matchMedia('(hover:hover) and (pointer:fine)').matches||still.matches)return;
  surface.onpointerenter=()=>{
    if(!cardRenderer){
      cardCanvas=document.createElement('canvas');
      cardCanvas.setAttribute('aria-hidden','true');
      const context=cardCanvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false});
      if(!context)return;
      cardRenderer=createRenderer(cardCanvas,context);
    }
    const token=++hoverVersion;
    hovered=surface;
    loadForm(item).then(images=>{
      if(token!==hoverVersion)return;
      cardRenderer.set(images[0],images[1],{accessory:isAccessoryItem(item)});
      surface.append(cardCanvas);
      cardRenderer.draw(0,0);
    }).catch(()=>{});
  };
  surface.onpointermove=e=>{
    if(cardCanvas?.parentElement!==surface)return;
    const rect=surface.getBoundingClientRect();
    cardRenderer.draw(((e.clientX-rect.left)/rect.width-.5)*1.25,((e.clientY-rect.top)/rect.height-.5)*.23);
  };
  surface.onpointerleave=()=>{
    if(hovered===surface)restoreStage();
  };
}

export function restoreStage(){
  hoverVersion++;
  hovered=null;
  cardCanvas?.remove();
}

magnify.onclick=()=>toggleDetail(pinned||marks[0]);
document.querySelector('.exhibit').addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    pinned=null;
    inspect(null);
  }
});
