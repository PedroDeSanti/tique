// PHOSPHOR v2.2 (bitmap): renders the watch assets and layout.json for build.ts with the r3-phosphor gallery's own
// bitmap fonts, 5x7 cells, donut and CRT finish (P1 green, CRT "sutil").
// v2.2 over v2.1: content runs to ~4 px from the panel edge (the bezel is black) but clear of the rounded corners
// (stock bgs mask them; see CORNER), so the time, date and prompts grow; the bottom block is the vim statusline
// (blocos #2) with the battery segment inverted; the donut is back to v2's full size.
// Run: node render.mjs   (needs google-chrome)
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '../../../design/gallery/r3-phosphor.html'), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('// ================= 2 CHUVA'));
const ROM = readFileSync(join(HERE, 'out/rom16_digits.png')).toString('base64');
const TMP = mkdtempSync(join(tmpdir(), 'phosphor-'));

function chrome(file) {
  const out = execFileSync(
    'google-chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--virtual-time-budget=60000',
      '--dump-dom',
      `file://${file}`,
    ],
    { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }
  ).toString();
  const m = out.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error('no output from ' + file);
  return JSON.parse(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

const PAGE = String.raw`
const P=PHOS.P1,L=CRT.sutil,DARK="#06220e";
// Stock full-bleed bgs (00096 and 30 others) blank this many px per row at each corner, rows 0..18 from the
// top/bottom edge: the panel's rounded corners. Nothing here may light a pixel inside it (checked at the end).
const CORNER=[19,16,14,12,10,9,8,7,6,5,4,4,3,3,2,2,1,1,1];
const X0=4; // left/right margin
const newC=()=>{const k=document.createElement("canvas");k.width=W;k.height=H;const c=k.getContext("2d");c.imageSmoothingEnabled=false;return c};
// v2's layer: optional scanlines (donut only), then the gallery's bloom + vignette on the layer's own alpha
function layer(draw,scanl){const c=newC();draw(c);c.globalCompositeOperation="source-atop";if(scanl)scan(c,L);crtPost(c,P.on,L,0);c.globalCompositeOperation="source-over";return c}
const glow=d=>layer(d,0),OUT={},BOX={},LAY={style:{},values:{}};
function set(name,items,mk){const cs=items.map(([,d])=>mk(d));let x0=W,y0=H,x1=-1,y1=-1;
  for(const c of cs){const a=c.getImageData(0,0,W,H).data;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(a[(y*W+x)*4+3]>=3){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
    const d=Math.min(y,H-1-y);if(d<CORNER.length&&(x<CORNER[d]||W-1-x<CORNER[d]))throw new Error(name+" lights the corner at "+x+","+y)}}
  const b={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};BOX[name]=b;
  items.forEach(([k],i)=>{const o=document.createElement("canvas");o.width=b.w;o.height=b.h;o.getContext("2d").putImageData(cs[i].getImageData(b.x,b.y,b.w,b.h),0,0);OUT[name+k]=o.toDataURL("image/png")})}
const at=(id,s,dx=0)=>{LAY.style[id]={x:BOX[s].x+dx,y:BOX[s].y,w:BOX[s].w,h:BOX[s].h}};
const DIG=[..."0123456789"];
const PR=(c,s,x,y,col)=>text(c,"f9x15b",s,x,y,col); // prompts and cmdline: 9x15 bold (v2.1: 6x10)
const prompt=(c,x,y,cmd)=>{x+=PR(c,"santi@fit3",x,y,P.dim);return x+PR(c,":~$ "+cmd,x,y,P.on)};
const D2=(c,s,x,y)=>text(c,"f6x13b",s,x,y,P.on,{s:2,ls:1}),DA=14; // date: 6x13 bold at 2x, 14 px advance
const cells=(c,s,x,y,p,d,off,col)=>{for(const q of cells57(s).cells){if(!q.on&&!off)continue;c.fillStyle=q.on?col:P.off;c.fillRect(x+q.x*p,y+q.y*p,d,d)}};
const romImg=romImgLoaded;
// '%' at the ROM digits' 12 px cap height, drawn the way Roboto Medium shapes it (two rings and a slash,
// ~1.6 px strokes, anti-aliased like the ROM text); 11 px wide, ink top = y, baseline = y + 12
function pctRom(c,x,y,col){c.save();c.imageSmoothingEnabled=true;c.strokeStyle=col;c.lineWidth=1.6;
  for(const[cx,cy]of[[2.6,2.9],[8.2,9.1]]){c.beginPath();c.ellipse(x+cx,y+cy,1.8,2.1,0,0,TAU);c.stroke()}
  c.lineWidth=1.5;c.beginPath();c.moveTo(x+9.4,y+0.4);c.lineTo(x+1.6,y+11.6);c.stroke();c.restore();return x+11}
function rom(c,s,x,y,col){const k=document.createElement("canvas");k.width=9*s.length;k.height=21;const q=k.getContext("2d");
  [...s].forEach((d,i)=>q.drawImage(romImg,+d*9,0,9,21,i*9,0,9,21));q.globalCompositeOperation="source-in";q.fillStyle=col;q.fillRect(0,0,k.width,21);c.drawImage(k,x,y);return x+9*s.length}

// rows, top to bottom (panel 402 px)
const V=new URLSearchParams(location.search).get("v"),LIN=V==="linhas"; // linhas: v2.1's terminal rows, v2.2's sizes
// cmd1..cmd6: candidates for the line under the STATUS statusline (phosphor-cmdline.html); the shipped STATUS (bitmap) uses 5,
// the [hh:mm:ss] ok log line the user picked. cmd6: no line; the statusline drops to the bottom, inset from the corners.
const CMD=/^cmd\d$/.test(V)?+V[3]:5,C6=CMD===6,CX=12; // CX: 12, clear of the corner glow
const TP=10,TD=9,SB=C6?362:352,SBH=22,CY=380,BL=C6?6:0,BR=C6?W-6:W,[PX1,PY1,TY,DY,PY2,OY]=LIN?[12,7,25,100,131,147]:[X0,18,40,118,154,C6?184:178];
// time: 5x7 cells at 10 px (v2.1: 8), 249 px wide; one digit pool for all four Sprites
set("dig_d",DIG.map(k=>[k,c=>cells(c,k,X0,TY,TP,TD,1,P.on)]),glow);
[["hour_tens",0],["hour_units",6],["min_tens",14],["min_units",20]].forEach(([id,n])=>at(id,"dig_d",n*TP));
// date: weekday, day, month, year Sprites on one line
set("wd_",DAYS.map((s,i)=>[i,c=>D2(c,s,X0,DY)]),glow);at("weekday","wd_");
set("dd_d",DIG.map(k=>[k,c=>D2(c,k,X0+4*DA,DY)]),glow);at("day_tens","dd_d");at("day_units","dd_d",DA);
set("mo_",MON.map((s,i)=>[i,c=>D2(c,s,X0+7*DA,DY)]),glow);at("month","mo_");
set("yr_d",DIG.map(k=>[k,c=>D2(c,k,X0+11*DA,DY)]),glow);
["year_thousands","year_hundreds","year_tens","year_units"].forEach((id,i)=>at(id,"yr_d",i*DA));
// donut: v2's own drawing (S=118, f4x6 glyphs, P1 ramp, scanlines), centred
set("donut_",[...Array(DONUT.N)].map((_,f)=>[String(f).padStart(3,"0"),c=>{const o=donutFrame(f),ox=Math.round((W-DONUT.W*DONUT.cw)/2);
  for(let y=0;y<DONUT.H;y++)for(let x=0;x<DONUT.W;x++){const v=o[x+DONUT.W*y];if(v>=0)glyph(c,"f4x6",DCH[v],ramp(P.ramp,v/11),1,ox+x*DONUT.cw,OY+y*DONUT.ch)}}]),d=>layer(d,1));
LAY.style.donut=BOX.donut_;
const block=LIN?linhas:status;block();
// the line under the statusline: static text in 9x15 bold, live parts as Sprites (a 9x15 digit pool) or a ROM Pair
function cmdline(c){const t=s=>PR(c,s,CX,CY,P.on);
  if(CMD===1)PR(c,"-- INSERÇÃO --",CX,CY,P.dim);
  if(CMD===2){const x=CX+t(":wq");c.fillStyle=P.on;c.fillRect(x+2,CY+1,8,13)}
  if(CMD===3){t(":sleep");PR(c,"s",CX+9*9,CY,P.on)}
  if(CMD===4)t(":echo kcal");
  if(CMD===5){t("[");PR(c,":",CX+27,CY,P.on);PR(c,":",CX+54,CY,P.on);t("         ] ok")}}
function cmdlineLive(){const pool=x=>set("cl_d",DIG.map(k=>[k,c=>PR(c,k,x,CY,P.on)]),glow);
  if(CMD===3){pool(CX+7*9);at("sec_tens","cl_d");at("sec_units","cl_d",9)}
  if(CMD===4)LAY.values.kcal={x:CX+11*9,y:CY+1};
  if(CMD===5){pool(CX+9);[["lh_tens",0],["lh_units",1],["lm_tens",3],["lm_units",4],["ls_tens",6],["ls_units",7]].forEach(([id,n])=>at(id,"cl_d",9*n))}}
function status(){
// statusline: bright bar; NORMAL, icons and separators baked dark into bg; HR and steps are dark ROM Pairs on it;
// the battery segment is inverted back to dark, with 5 cells and ROM digits + a small '%' right after them
const top=SB+(SBH-12)/2; // ROM digit ink top: 12 px digits centred in the bar
set("bat_",[...Array(101).keys()].map(n=>[String(n).padStart(3,"0"),n]),n=>{const c=glow(c=>{c.fillStyle=DARK;c.fillRect(182,SB,BR-182,SBH);
  const lit=Math.round(n/20);for(let i=0;i<5;i++){c.fillStyle=i<lit?P.on:P.faint;c.fillRect(187+i*5,SB+6,3,10)}
  });const x=rom(c,String(n),214,top,P.on);pctRom(c,x+1,top,P.on);return c});
at("battery","bat_");
LAY.values={hr:{x:82,y:top},steps:{x:132,y:top}};cmdlineLive();
set("bg",[["",c=>{prompt(c,PX1,PY1,"date");prompt(c,X0,PY2,"./donut");
  cells(c,":",X0+12*TP,TY,TP,TD,1,P.on);
  c.fillStyle=P.on;c.fillRect(BL,SB,BR-BL,SBH);text(c,"f9x15b","NORMAL",BL?8:6,SB+4,DARK);
  c.fillStyle=DARK;for(const x of[63,113,181])c.fillRect(x,SB+3,1,SBH-6);
  icon(c,"heart",68,SB+6,DARK,2);icon(c,"up",118,SB+6,DARK,2);
  cmdline(c)}]],glow);
}
// linhas: v2.1's rows (label [####....] value) at 20 px pitch, then the prompt with its cursor; R = ROM ink tops
function linhas(){
const R=[318,338,358],BX=62,VX=134;
const bar=(c,n,y)=>{for(let i=0;i<10;i++)text(c,"f6x10",i<n?"#":".",BX+i*6,y+1,i<n?P.on:P.faint)};
set("bar_",[...Array(11).keys()].map(n=>[String(n).padStart(2,"0"),n]),n=>glow(c=>bar(c,n,R[1])));
LAY.style.bar_steps=BOX.bar_;LAY.style.bar_batt={...BOX.bar_,y:BOX.bar_.y+R[2]-R[1]};
// battery: ROM digits with a full-size '%' right after them (each value is its own frame)
set("bat_",[...Array(101).keys()].map(n=>[String(n).padStart(3,"0"),n]),n=>{const c=glow(()=>{});pctRom(c,rom(c,String(n),VX,R[2],P.on)+1,R[2],P.on);return c});
at("battery","bat_");
LAY.values={hr:{x:VX,y:R[0]},steps:{x:VX,y:R[1]}};
LAY.rule={x1:BX,x2:BX+60,y:R[0]+6,th:5};
set("bg",[["",c=>{prompt(c,PX1,PY1,"date");prompt(c,X0,PY2,"./donut");
  cells(c,":",X0+12*TP,TY,TP,TD,1,P.on);
  [["hr",R[0]],["steps",R[1]],["batt",R[2]]].forEach(([k,y])=>{PR(c,k,X0,y-2,P.on);text(c,"f6x10","[",BX-6,y+1,P.on);text(c,"f6x10","]",BX+60,y+1,P.on)});
  for(let i=0;i<10;i++)text(c,"f6x10",".",BX+i*6,R[0]+1,P.faint);PR(c,"bpm",VX+32,R[0]-2,P.on); // label font, on the value baseline like the row labels
  const x=prompt(c,8,378,"");c.fillStyle=P.on;c.fillRect(x+2,380,8,13)}]],glow);
}
LAY.bg=BOX.bg;
// AOD: v2's dim on-dots only, centred; one digit set for all four slots
const AX=Math.round((W-199)/2),AY=Math.round((H-55)/2),plain=d=>{const c=newC();d(c);return c};
set("aod_colon",[["",c=>cells(c,":",AX+96,AY,8,7,0,P.dim)]],plain);
for(const d of DIG){const c=plain(c=>cells(c,d,AX,AY,8,7,0,P.dim)),o=document.createElement("canvas");o.width=39;o.height=55;o.getContext("2d").putImageData(c.getImageData(AX,AY,39,55),0,0);OUT["aod_d"+d]=o.toDataURL("image/png")}
LAY.aod={hour_units:{x:AX+48,y:AY},colon:BOX.aod_colon,slots:[AX,AX+48,AX+112,AX+160],y:AY};
`;

const page = join(TMP, 'render.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><body><script>${script}\nconst romImgLoaded=new Image();romImgLoaded.src="data:image/png;base64,${ROM}";romImgLoaded.onload=()=>{${PAGE}\ndocument.body.innerHTML='<pre id="out"></pre>';document.getElementById('out').textContent=JSON.stringify({assets:OUT,layout:LAY})}</script></body>`
);
const layout = {};
// bitmap = PHOSPHOR v2.2 STATUS (face 201), linhas = PHOSPHOR linhas (face 202)
for (const v of ['bitmap', 'linhas', ...[1, 2, 3, 4, 5, 6].map((n) => `cmd${n}`)]) {
  const dir = join(HERE, 'out', v);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'aod'), { recursive: true });
  const { assets, layout: L } = chrome(`${page}?v=${v}`);
  for (const [k, u] of Object.entries(assets))
    writeFileSync(
      join(dir, (k.startsWith('aod') ? 'aod/' : '') + k + '.png'),
      Buffer.from(u.split(',')[1], 'base64')
    );
  layout[v] = L;
  console.log(v, Object.keys(assets).length, 'assets');
}
writeFileSync(join(HERE, 'layout.json'), JSON.stringify(layout, null, 1));
if (!process.env.KEEP) rmSync(TMP, { recursive: true, force: true });
