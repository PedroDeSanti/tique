// PHOSPHOR blocos: five alternatives for the bottom info block (battery, HR, steps) of PHOSPHOR v2.1 bitmap.
// Draws each block's static layer and its battery (and steps-bar) Sprite frames with the r3-phosphor gallery's
// own bitmap fonts and CRT finish; battery digits are the watch's ROM Roboto 16 glyphs (../phosphor/out/rom16_digits.png).
// Run: node render.mjs   (needs google-chrome). build.ts puts the block on top of the v2.1 bitmap build.
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '../../../design/gallery/r3-phosphor.html'), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('// ================= 2 CHUVA'));
const ROM = readFileSync(join(HERE, '../phosphor/out/rom16_digits.png')).toString('base64');
const TMP = mkdtempSync(join(tmpdir(), 'phosphor-blocos-'));

function chrome(file, query) {
  const out = execFileSync(
    'google-chrome',
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=60000', '--dump-dom', `file://${file}${query}`],
    { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }
  ).toString();
  const m = out.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error('no output from ' + file + query);
  return JSON.parse(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

const PAGE = String.raw`
const V=+new URLSearchParams(location.search).get("v"),P=PHOS.P1,A=PHOS.P3,LBL="#2fbf5a",DARK="#06220e";
const newC=()=>{const k=document.createElement("canvas");k.width=W;k.height=H;const c=k.getContext("2d");c.imageSmoothingEnabled=false;return c};
// v2's CRT finish (bloom + vignette, CRT "sutil"); ROM digits go on after it, unbloomed, like the watch's own text
const crt=(draw,after)=>{const c=newC();draw(c);c.globalCompositeOperation="source-atop";crtPost(c,P.on,CRT.sutil,0);c.globalCompositeOperation="source-over";if(after)after(c);return c};
const OUT={},BOX={},L={};
function set(name,items,mk){const cs=items.map(([,d])=>mk(d));let x0=W,y0=H,x1=-1,y1=-1;
  for(const c of cs){const a=c.getImageData(0,0,W,H).data;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(a[(y*W+x)*4+3]>=3){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
  const b={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};BOX[name]=b;
  items.forEach(([k],i)=>{const o=document.createElement("canvas");o.width=b.w;o.height=b.h;o.getContext("2d").putImageData(cs[i].getImageData(b.x,b.y,b.w,b.h),0,0);OUT[name+k]=o.toDataURL("image/png")})}
const T=(c,s,x,y,col)=>text(c,"f6x10",s,x,y,col);
const LB=(c,s,x,y,col=LBL)=>text(c,"f6x13b",s,x,y,col);
// ROM digits: 9 px cells, ink rows 0-11 = the Pair's ink box; y is the ink top, as for a Pair at that y
function rom(c,s,x,y,col=P.on){const k=document.createElement("canvas");k.width=9*s.length;k.height=21;const q=k.getContext("2d");
  [...s].forEach((d,i)=>q.drawImage(romImg,+d*9,0,9,21,i*9,0,9,21));q.globalCompositeOperation="source-in";q.fillStyle=col;q.fillRect(0,0,k.width,21);c.drawImage(k,x,y);return x+9*s.length}
const pct=(c,x,y,col)=>T(c,"%",x+1,y+4,col); // f6x10 '%' sits on the digits' baseline (as 'bpm' does)
const BATS=[...Array(101).keys()].map(n=>[String(n).padStart(3,"0"),n]);
const bat=(draw,after)=>{set("bat_",BATS.map(([k,n])=>[k,n]),n=>crt(c=>draw(c,n),after&&(c=>after(c,n))));L.bat=BOX.bat_};
const stepsBar=draw=>{set("stp_",[...Array(11).keys()].map(k=>[String(k).padStart(2,"0"),k]),k=>crt(c=>draw(c,k)));L.stp=BOX.stp_};
const prompt=(c,x,y)=>{x+=T(c,"santi@fit3",x,y,P.dim);x+=T(c,":~$ ",x,y,P.on);c.fillStyle=P.on;c.fillRect(x+2,y-1,6,11)};
let BG;L.hr={};L.steps={};
if(V===1){ // HTOP meters
  const R=[302,324,346],cells=(c,n,x0,from,to)=>{for(let i=0;i<n;i++){const x=x0+i*6;if(x>=from&&x<to)T(c,"|",x,R[0]+1,P.on)}};
  bat((c,n)=>{const s=String(n),vx=220-(9*s.length+7);cells(c,Math.round(n*29/100),48,48,vx-4);pct(c,220-7,R[0],P.on)},
      (c,n)=>{const s=String(n);rom(c,s,220-(9*s.length+7),R[0])});
  stepsBar((c,k)=>{for(let i=0;i<Math.round(k*22/10);i++)T(c,"|",48+i*6,R[2]+1,P.on)});
  L.rule={x1:49,x2:178,y:R[1]+6,th:7};L.hr={x:192,y:R[1]};L.steps={x:192,y:R[2]};
  BG=c=>{[["Bat",R[0],228],["Bpm",R[1],180],["Pas",R[2],180]].forEach(([k,y,e])=>{LB(c,k,18,y-1);T(c,"[",42,y+1,P.on);T(c,"]",e,y+1,P.on)});
    for(let i=0;i<22;i++)T(c,".",48+i*6,R[1]+1,P.faint);prompt(c,18,372)};
}else if(V===2){ // vim statusline: bright bar, dark ROM text on it, battery segment inverted back to dark
  const Y=348,top=Y+3;
  bat((c,n)=>{c.fillStyle=DARK;c.fillRect(168,Y,88,18);const lit=Math.round(n/20);for(let i=0;i<5;i++){c.fillStyle=i<lit?P.on:P.faint;c.fillRect(174+i*6,Y+5,4,8)}
    pct(c,206+9*String(n).length,top,P.on)},(c,n)=>rom(c,String(n),206,top));
  L.hr={x:68,y:top,color:DARK};L.steps={x:114,y:top,color:DARK};
  BG=c=>{for(const y of[298,312,326])T(c,"~",18,y,P.dim);c.fillStyle=P.on;c.fillRect(0,Y,W,18);
    LB(c,"NORMAL",12,Y+3,DARK);c.fillStyle=DARK;for(const x of[54,100,166])c.fillRect(x,Y+2,1,14);
    icon(c,"heart",60,Y+6,DARK);icon(c,"up",106,Y+6,DARK);T(c,":set fósforo=P1",12,372,P.dim)};
}else if(V===3){ // big ASCII battery, amber under 20 %, an inverted !BAIXA tag under 10 %
  const Y=300;
  bat((c,n)=>{const ph=n<20?A:P,f=n*8/100;text(c,"f6x13b","[",18,Y,ph.on,{s:2});text(c,"f6x13b","]",128,Y,ph.on,{s:2});
    for(let i=0;i<8;i++){const w=i<Math.floor(f)?10:i<f&&f-i>=.5?5:0;c.fillStyle=ph.off;c.fillRect(32+i*12,Y+5,10,16);if(w){c.fillStyle=ph.on;c.fillRect(32+i*12,Y+5,w,16)}}
    const s=String(n);pct(c,152+9*s.length,Y+7,ph.on);
    if(n<10){c.fillStyle=A.on;c.fillRect(186,Y+5,42,16);T(c,"!BAIXA",189,Y+8,A.bg)}},
    (c,n)=>rom(c,String(n),152,Y+7,n<20?A.on:P.on));
  L.hr={x:84,y:340};L.steps={x:84,y:362};
  BG=c=>{LB(c,"pulso",18,339);LB(c,"passos",18,361);T(c,"bpm",116,344,P.on)};
}else if(V===4){ // neofetch: band logo, key: value lines, colour blocks
  const X=70,ys=[324,342,360];
  bat(()=>{},(c,n)=>{const x=rom(c,String(n),124,ys[0]);pct(c,x,ys[0],P.on)});
  L.hr={x:124,y:ys[1]};L.steps={x:124,y:ys[2]};
  BG=c=>{["  .==.","  |  |"," .----."," |.--.|"," ||  ||"," ||  ||"," |'--'|"," '----'","  |  |","  '=='"].forEach((s,i)=>text(c,"f5x7",s,10,300+i*8,i%9?P.on:P.dim));
    LB(c,"santi",X,296,P.on);LB(c,"@",X+30,296,P.dim);LB(c,"fit3",X+36,296,P.on);T(c,"----------",X,309,P.dim);
    ["bateria:","pulso:","passos:"].forEach((k,i)=>LB(c,k,X,ys[i]-1,P.on));T(c,"bpm",156,ys[1]+4,P.on);
    ["#04140a","#0e4a1f","#1f9a45","#2fbf5a","#46ff7a","#7dffa0","#b8ffcc","#e4ffe9"].forEach((col,i)=>{c.fillStyle=col;c.fillRect(X+i*18,378,16,8)})};
}else{ // df -h table
  const R=[318,340,362],bar=(c,n,y)=>{for(let i=0;i<15;i++)T(c,i<n?"#":".",82+i*6,y+1,i<n?P.on:P.faint)};
  bat((c,n)=>{bar(c,Math.round(n*15/100),R[0]);pct(c,188+9*String(n).length,R[0],P.on)},(c,n)=>rom(c,String(n),188,R[0]));
  stepsBar((c,k)=>bar(c,Math.round(k*15/10),R[2]));
  L.rule={x1:83,x2:171,y:R[1]+6,th:7};L.hr={x:188,y:R[1]};L.steps={x:188,y:R[2]};
  BG=c=>{T(c,"RECURSO",18,300,P.dim);T(c,"USO",78,300,P.dim);T(c,"VALOR",188,300,P.dim);c.fillStyle=P.faint;for(let x=18;x<238;x+=2)c.fillRect(x,312,1,1);
    [["bateria",R[0]],["pulso",R[1]],["passos",R[2]]].forEach(([k,y])=>{LB(c,k,18,y-1);T(c,"[",76,y+1,P.on);T(c,"]",172,y+1,P.on)});
    for(let i=0;i<15;i++)T(c,".",82+i*6,R[1]+1,P.faint);T(c,"bpm",218,R[1]+4,P.on)};
}
set("blk",[["",BG]],d=>crt(d));L.blk=BOX.blk;
`;

const page = join(TMP, 'render.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><body><script>${script}\nconst romImg=new Image();romImg.src="data:image/png;base64,${ROM}";romImg.onload=()=>{${PAGE}\ndocument.body.innerHTML='<pre id="out"></pre>';document.getElementById('out').textContent=JSON.stringify({assets:OUT,layout:L})}</script></body>`
);
const layout = {};
for (const v of [1, 2, 3, 4, 5]) {
  const dir = join(HERE, 'out', String(v));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { assets, layout: L } = chrome(page, `?v=${v}`);
  for (const [k, u] of Object.entries(assets)) writeFileSync(join(dir, k + '.png'), Buffer.from(u.split(',')[1], 'base64'));
  layout[v] = L;
  console.log(v, Object.keys(assets).length, 'assets');
}
writeFileSync(join(HERE, 'layout.json'), JSON.stringify(layout, null, 1));
rmSync(TMP, { recursive: true, force: true });
