// PHOSPHOR v3: three legibility variants (a, b, c) of the PHOSPHOR face, drawn with the r3-phosphor gallery's own
// bitmap fonts, 5x7 cells, donut and bloom, into watch assets plus layout.json for build.ts.
// Run: node render.mjs   (needs google-chrome; same harness as ../phosphor/render.mjs)
// Wrist feedback on v2: only the time read well. So: black glass (build.ts adds a faint dithered glow), no vignette
// on the foreground, 2x-4x bigger bitmap date and battery, brighter labels, prompts cut, donut shrunk to decoration.
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(HERE, '../../../design/gallery/r3-phosphor.html'), 'utf8');
const script = html
  .slice(html.indexOf('<script>') + 8, html.indexOf('// ================= 2 CHUVA'))
  .replace('S=118', 'S=DONUT.S||118'); // the donut's projection scale, so a variant can shrink it
const TMP = mkdtempSync(join(tmpdir(), 'phosphor-v3-'));

function chrome(file, query) {
  const out = execFileSync(
    'google-chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--virtual-time-budget=60000',
      '--dump-dom',
      `file://${file}${query}`,
    ],
    { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }
  ).toString();
  const m = out.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error('no output from ' + file + query);
  return JSON.parse(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

const PAGE = String.raw`
const V=new URLSearchParams(location.search).get("v");
// on = time/date/battery, lbl = labels and year (v2's dim #1f9a45 was unreadable on the wrist), line = rules and decoration
const C={on:"#46ff7a",lbl:"#34d062",dim:"#1f9a45",line:"#155e2a",off:"#06220e",seg:"#0b3a18"};
const RAMP=["#05200c","#0f5223","#22893f","#3ccf66"]; // donut capped below the data's brightness
const newC=()=>{const k=document.createElement("canvas");k.width=W;k.height=H;const c=k.getContext("2d");c.imageSmoothingEnabled=false;return c};
const glow=d=>{const c=newC();d(c);bloom(c,.32,3);return c}; // bloom only: v2's vignette dimmed every label near the edge
const plain=d=>{const c=newC();d(c);return c};
const OUT={},BOX={},L={style:[],values:{}};
function set(name,items,mk){const cs=items.map(([,d])=>mk(d));let x0=W,y0=H,x1=-1,y1=-1;
  for(const c of cs){const a=c.getImageData(0,0,W,H).data;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(a[(y*W+x)*4+3]>=3){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
  const b={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};BOX[name]=b;
  items.forEach(([k],i)=>{const o=document.createElement("canvas");o.width=b.w;o.height=b.h;o.getContext("2d").putImageData(cs[i].getImageData(b.x,b.y,b.w,b.h),0,0);OUT[name+k]=o.toDataURL("image/png")})}
const at=(id,s,dx=0,dy=0)=>L.style.push({id,set:s,x:BOX[s].x+dx,y:BOX[s].y+dy,w:BOX[s].w,h:BOX[s].h});
const DIG=[..."0123456789"];
const cells=(c,s,x,y,p,d,col=C.on)=>{for(const q of cells57(s).cells){c.fillStyle=q.on?col:C.off;c.fillRect(x+q.x*p,y+q.y*p,d,d)}};
const T=(c,f,s,x,y,col,o)=>text(c,f,s,x,y,col,o);
// 2x bold bitmap: 1 px strokes (10x20, 12x24) read thin and dim on the wrist; doubled bold ones do not
const X2=(c,f,s,x,y,col)=>text(c,f,s,x,y,col,{s:2,ls:1});
const A2=14; // advance of X2 with f6x13b

// time: one digit pool for the four Sprites (stock 00069 shares images 1-10); the colon goes in the static bg
function time(x,y,p,d){set("dig_d",DIG.map(k=>[k,c=>cells(c,k,x,y,p,d)]),glow);
  [["hour_tens",0],["hour_units",6],["min_tens",14],["min_units",20]].forEach(([id,n])=>at(id,"dig_d",n*p));
  return c=>cells(c,":",x+12*p,y,p,d)}
// weekday, day and month Sprites; f = font, a = advance, each piece at its own [x,y] (dd = the day's tens digit)
function date(wd,dd,mo){const f="f6x13b";set("wd_",DAYS.map((s,i)=>[i,c=>X2(c,f,s,wd[0],wd[1],C.on)]),glow);at("weekday","wd_");
  set("dd_d",DIG.map(k=>[k,c=>X2(c,f,k,dd[0],dd[1],C.on)]),glow);at("day_tens","dd_d");at("day_units","dd_d",A2);
  set("mo_",MON.map((s,i)=>[i,c=>X2(c,f,s,mo[0],mo[1],C.on)]),glow);at("month","mo_")}
function year(f,x,y,a,col,o){set("yr_d",DIG.map(k=>[k,c=>T(c,f,k,x,y,col,o)]),glow);
  ["year_thousands","year_hundreds","year_tens","year_units"].forEach((id,i)=>at(id,"yr_d",i*a))}
// battery: Sprite 37 with 101 frames; the firmware picks frame floor(value*(n-1)/100), i.e. the value itself
const BATS=[...Array(101).keys()].map(n=>[String(n).padStart(3,"0"),n]);
function battery(draw){set("bat_",BATS.map(([k,n])=>[k,c=>draw(c,n)]),glow);at("battery","bat_")}
const gauge=(c,n,x,y,h)=>{const lit=Math.round(n/10);for(let i=0;i<10;i++){c.fillStyle=i<lit?C.on:C.seg;c.fillRect(x+i*10,y,8,h)}};
function donut(S,cy,glyphFont="f4x6"){DONUT.S=S;DONUT.cache=[];const ox=Math.round((W-DONUT.W*DONUT.cw)/2),oy=Math.round(cy-DONUT.H*DONUT.ch/2);
  set("donut_",[...Array(DONUT.N)].map((_,f)=>[String(f).padStart(3,"0"),c=>{const o=donutFrame(f);
    for(let y=0;y<DONUT.H;y++)for(let x=0;x<DONUT.W;x++){const v=o[x+DONUT.W*y];if(v>=0)glyph(c,glyphFont,DCH[v],ramp(RAMP,v/11),1,ox+x*DONUT.cw,oy+y*DONUT.ch)}}]),d=>{const c=newC();d(c);bloom(c,.2,2);return c});
  L.donut={x:BOX.donut_.x,y:BOX.donut_.y,w:BOX.donut_.w,h:BOX.donut_.h}}
// ROM-text values (heart rate, steps): x = ink left, cy = ink centre line; build.ts turns that into a Pair box
const value=(id,x,cy)=>{L.values[id]={x,cy}};
const hline=(c,x0,x1,y,col=C.line,step=1)=>{c.fillStyle=col;for(let x=x0;x<x1;x+=step)c.fillRect(x,y,1,1)};

let BG;
if(V==="a"){ // PHOSPHOR legivel: v2's column, one short prompt, bigger date, battery promoted to the first data row
  const colon=time(18,30,8,7);
  date([18,98],[18+4*A2,98],[18+7*A2,98]);year("f6x13b",18+11*A2,98,A2,C.lbl,{s:2,ls:1});
  donut(84,198);
  battery((c,n)=>X2(c,"f6x13b",n+"%",78,280,C.on));
  value("hr",78,323);value("steps",78,349);
  BG=c=>{colon(c);T(c,"f6x10","~$ date",18,14,C.dim);
    [["bat",286],["bpm",317],["passos",343]].forEach(([k,y])=>T(c,"f6x13b",k,18,y,C.lbl));
    T(c,"f6x10","~$",18,376,C.dim);c.fillStyle=C.dim;c.fillRect(34,375,6,11)};
}else if(V==="b"){ // DASHBOARD: centred stack, time > date > battery > hr/steps > a small donut as footer
  const colon=time(28,26,8,7);
  date([59,96],[59+4*A2,96],[59+7*A2,96]);
  battery((c,n)=>{X2(c,"f9x15b",n+"%",28,166,C.on);gauge(c,n,122,173,16)});
  value("hr",28,264);value("steps",136,264);
  donut(46,336);
  BG=c=>{colon(c);hline(c,24,232,136,C.line,2);hline(c,24,232,222,C.line,2);
    T(c,"f6x13b","BATERIA",28,146,C.lbl);
    icon(c,"heart",28,234,C.lbl,2);T(c,"f6x13b","BPM",42,233,C.lbl);
    icon(c,"up",136,234,C.lbl,2);T(c,"f6x13b","PASSOS",150,233,C.lbl)};
}else{ // C TMUX: tmux panes on black, a bigger clock, date and battery side by side, a dim status bar
  const colon=time(16,28,9,8);
  date([16,122],[16,152],[16+3*A2,152]); // weekday over "09 DEZ"
  year("f6x13b",16,182,7,C.lbl);
  battery((c,n)=>{X2(c,"f9x15b",n+"%",140,136,C.on);gauge(c,n,140,182,8)});
  value("hr",16,248);value("steps",140,248);
  donut(52,320);
  BG=c=>{colon(c);[106,206,266].forEach(y=>hline(c,0,W,y));c.fillStyle=C.line;c.fillRect(128,107,1,159);
    T(c,"f6x13b","bat",140,112,C.lbl);
    icon(c,"heart",16,218,C.lbl,2);T(c,"f6x13b","bpm",30,217,C.lbl);
    icon(c,"up",140,218,C.lbl,2);T(c,"f6x13b","passos",154,217,C.lbl);
    c.fillStyle=C.line;c.fillRect(0,378,W,14);T(c,"f6x10","[fit3] 0:donut*",22,380,C.on)};
}
set("bg",[["",BG]],glow);L.bg=BOX.bg;
// AOD: v2's dim on-dots only, centred; one digit set for all four slots (00069's AOD shape is fixed)
const AX=Math.round((W-199)/2),AY=Math.round((H-55)/2);
set("aod_colon",[["",c=>{for(const q of cells57(":").cells)if(q.on){c.fillStyle=C.dim;c.fillRect(AX+96+q.x*8,AY+q.y*8,7,7)}}]],plain);
for(const d of DIG){const c=plain(c=>{for(const q of cells57(d).cells)if(q.on){c.fillStyle=C.dim;c.fillRect(AX+q.x*8,AY+q.y*8,7,7)}}),o=document.createElement("canvas");
  o.width=39;o.height=55;o.getContext("2d").putImageData(c.getImageData(AX,AY,39,55),0,0);OUT["aod_d"+d]=o.toDataURL("image/png")}
L.aod=[["aod_hour_tens",0],["aod_hour_units",48],["aod_min_tens",112],["aod_min_units",160]].map(([id,dx])=>({id,x:AX+dx,y:AY,w:39,h:55}));
L.aod.push({id:"aod_colon",...BOX.aod_colon});
`;

const page = join(TMP, 'render.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><body><script>${script}\n${PAGE}\ndocument.body.innerHTML='<pre id="out"></pre>';document.getElementById('out').textContent=JSON.stringify({assets:OUT,layout:L})</script></body>`
);
const layout = { panel: [256, 402], design: 'PHOSPHOR v3 (legibility round)', variants: {} };
for (const v of ['a', 'b', 'c']) {
  const dir = join(HERE, 'out', v);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'aod'), { recursive: true });
  const { assets, layout: L } = chrome(page, `?v=${v}`);
  for (const [k, u] of Object.entries(assets))
    writeFileSync(
      join(dir, (k.startsWith('aod') ? 'aod/' : '') + k + '.png'),
      Buffer.from(u.split(',')[1], 'base64')
    );
  layout.variants[v] = L;
  console.log(v, Object.keys(assets).length, 'assets');
}
writeFileSync(join(HERE, 'layout.json'), JSON.stringify(layout, null, 1));
rmSync(TMP, { recursive: true, force: true });
