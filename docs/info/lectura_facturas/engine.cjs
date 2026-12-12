const ort=require('onnxruntime-node'),sharp=require('sharp'),fs=require('fs');
const M='../ocr/Lib/site-packages/rapidocr_onnxruntime/models/';
const dict=['',...fs.readFileSync('latin/dict.txt','utf8').replace(/\r?\n$/,'').split(/\r?\n/),' '];
let det,rec;
const init=async()=>{const o={intraOpNumThreads:+(process.env.T||4),enableCpuMemArena:false,enableMemPattern:false};det??=await ort.InferenceSession.create(M+'ch_PP-OCRv4_det_infer.onnx',o);rec??=await ort.InferenceSession.create('latin/rec.onnx',o)};
async function load(file,side){const r=await sharp(file).rotate().resize({width:side,height:side,fit:'inside'}).removeAlpha().raw().toBuffer({resolveWithObject:true});return{d:r.data,w:r.info.width,h:r.info.height}}
function rot(im,q){if(!q)return im;const{d,w,h}=im,W=q===2?w:h,H=q===2?h:w,o=Buffer.allocUnsafe(d.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const X=q===1?h-1-y:q===2?w-1-x:y,Y=q===1?x:q===2?h-1-y:w-1-x,a=(y*w+x)*3,b=(Y*W+X)*3;o[b]=d[a];o[b+1]=d[a+1];o[b+2]=d[a+2]}return{d:o,w:W,h:H}}
function hull(p){p.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const c=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);const f=q=>{const r=[];for(const x of q){while(r.length>1&&c(r[r.length-2],r[r.length-1],x)<=0)r.pop();r.push(x)}r.pop();return r};return[...f(p),...f([...p].reverse())]}
function minRect(pts){const h=hull(pts);let best=null;for(let i=0;i<h.length;i++){const a=h[i],b=h[(i+1)%h.length],t=Math.atan2(b[1]-a[1],b[0]-a[0]),c=Math.cos(t),s=Math.sin(t);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const[x,y]of h){const u=x*c+y*s,v=-x*s+y*c;x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v)}
 const w=x1-x0,H=y1-y0;if(!best||w*H<best.A){const u=(x0+x1)/2,v=(y0+y1)/2;best={A:w*H,w,h:H,t,cx:u*c-v*s,cy:u*s+v*c}}}return best}
async function detect(im){const W=Math.ceil(im.w/32)*32,H=Math.ceil(im.h/32)*32,x=new Float32Array(3*W*H).fill(-1);
 for(let y=0;y<im.h;y++)for(let c=0,i=y*im.w*3;c<im.w;c++,i+=3){const j=y*W+c;x[j]=im.d[i+2]/127.5-1;x[j+W*H]=im.d[i+1]/127.5-1;x[j+2*W*H]=im.d[i]/127.5-1}
 const p=Object.values(await det.run({x:new ort.Tensor('float32',x,[1,3,H,W])}))[0].data,b=new Uint8Array(W*H);
 for(let y=0;y<H;y++)for(let c=0;c<W;c++){const j=y*W+c;if(p[j]>.3){b[j]=1;if(c+1<W)b[j+1]=1;if(y+1<H){b[j+W]=1;if(c+1<W)b[j+W+1]=1}}}
 const out=[],st=new Int32Array(W*H);for(let s=0;s<b.length;s++)if(b[s]===1){let n=0;st[n++]=s;b[s]=2;let sum=0,k=0;const row=new Map();while(k<n){const j=st[k++],X=j%W,Y=(j/W)|0;sum+=p[j];const r=row.get(Y);if(!r)row.set(Y,[X,X]);else{if(X<r[0])r[0]=X;if(X>r[1])r[1]=X}
   for(const q of[X?j-1:-1,X+1<W?j+1:-1,j-W,j+W])if(q>=0&&q<b.length&&b[q]===1){b[q]=2;st[n++]=q}}
  if(n<12||sum/n<.45)continue;const pts=[];for(const[Y,[a,z]]of row)pts.push([a,Y],[z+1,Y],[a,Y+1],[z+1,Y+1]);const r=minRect(pts);if(!r)continue;const d=r.w*r.h*1.6/(2*(r.w+r.h));r.w+=2*d;r.h+=2*d;if(Math.min(r.w,r.h)<6)continue;out.push(r)}return out}
// RectÃ¡ngulo con el eje largo como horizontal y Ã¡ngulo en (-90,90]
const norm=r=>{let{w,h,t}=r;if(h>w*1.15){[w,h]=[h,w];t+=Math.PI/2}while(t>Math.PI/2)t-=Math.PI;while(t<=-Math.PI/2)t+=Math.PI;if(r.h<=r.w*1.15&&Math.abs(t)>Math.PI/4){[w,h]=[h,w];t-=Math.sign(t)*Math.PI/2}return{...r,w,h,t}};
function crop(im,r){const H=48,W=Math.max(16,Math.round(H*r.w/r.h)),o=new Float32Array(3*H*W),c=Math.cos(r.t),s=Math.sin(r.t);for(let y=0;y<H;y++){const v=((y+.5)/H-.5)*r.h;for(let x=0;x<W;x++){const u=((x+.5)/W-.5)*r.w;let X=r.cx+u*c-v*s-.5,Y=r.cy+u*s+v*c-.5;X=Math.min(Math.max(X,0),im.w-1.001);Y=Math.min(Math.max(Y,0),im.h-1.001);const a=X|0,b=Y|0,f=X-a,g=Y-b,i=(b*im.w+a)*3,k=i+im.w*3;for(let q=0;q<3;q++){const z=(im.d[i+q]*(1-f)+im.d[i+3+q]*f)*(1-g)+(im.d[k+q]*(1-f)+im.d[k+3+q]*f)*g;o[(2-q)*H*W+y*W+x]=z/127.5-1}}}return{o,W}}
async function recognize(im,rects){const items=rects.map((r,i)=>({i,r,...crop(im,r)})).sort((a,b)=>a.W-b.W),res=[];for(let s=0;s<items.length;s+=6){const g=items.slice(s,s+6),W=Math.ceil(Math.max(48,...g.map(x=>x.W))/32)*32,x=new Float32Array(g.length*3*48*W);g.forEach((it,n)=>{for(let q=0;q<3;q++)for(let y=0;y<48;y++)x.set(it.o.subarray((q*48+y)*it.W,(q*48+y+1)*it.W),((n*3+q)*48+y)*W)});
  const t=Object.values(await rec.run({x:new ort.Tensor('float32',x,[g.length,3,48,W])}))[0],[,L,C]=t.dims;if(C!==dict.length)throw Error('dict '+C+' '+dict.length);g.forEach((it,n)=>{let last=0,ch=[],sc=0;for(let k=0;k<L;k++){const o=(n*L+k)*C;let m=0,v=-1;for(let c=0;c<C;c++)if(t.data[o+c]>v){v=t.data[o+c];m=c}if(m&&m!==last){ch.push([dict[m],(k+.5)/L*W/it.W]);sc+=v}last=m}res[it.i]={text:ch.map(c=>c[0]).join(''),ch,score:ch.length?sc/ch.length:0}})}return res}
async function read(file,{side=1920}={}){await init();const t0=Date.now();let im=await load(file,side);let R=(await detect(im)).map(norm);const t1=Date.now();
 const long=R.filter(r=>r.w>r.h*3),vert=long.filter(r=>Math.abs(r.t)>Math.PI/4).length>long.length/2;
 const turn=q=>{const w=im.w,h=im.h;im=rot(im,q);R=R.map(r=>norm({...r,t:r.t+q*Math.PI/2,cx:q===1?h-r.cy:q===2?w-r.cx:r.cx,cy:q===1?r.cx:q===2?h-r.cy:r.cy}))};
 let q=0;if(vert){turn(1);q=1}
 const s=[...R].filter(r=>r.w>r.h*4).filter(r=>r.w<r.h*14).sort((a,b)=>b.w-a.w).slice(0,10),f=async flip=>(await recognize(im,s.map(r=>({...r,t:r.t+(flip?Math.PI:0)})))).reduce((a,x)=>a+x.score,0);
 if(await f(1)>await f(0)){turn(2);q+=2}const t2=Date.now();
 const T=await recognize(im,R);const t3=Date.now();
 return{w:im.w,h:im.h,q,ms:{det:t1-t0,dir:t2-t1,rec:t3-t2},boxes:R.map((r,i)=>({cx:r.cx,cy:r.cy,w:r.w,h:r.h,t:r.t,...T[i]})).filter(b=>b.text&&b.score>.5)}}
// Relee una celda: recorte en (x0..x1, y) siguiendo la inclinación del renglón
async function cell(im,list){await init();return recognize(im,list.map(c=>({cx:c.cx,cy:c.cy,w:c.w,h:c.h,t:c.t})))}
async function image(file,q,side=1920){return rot(await load(file,side),q)}
module.exports={read,cell,image};
