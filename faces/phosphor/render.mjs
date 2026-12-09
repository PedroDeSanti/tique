// Renders the "PHOSPHOR definitivo" face (gallery r3-phosphor, face 1; P1 green, CRT "sutil", R2 5x7 time dots)
// into watch assets for two small-text variants (jbm, bitmap), writes layout.json, and builds side-by-side previews.
// Run: node render.mjs   (needs google-chrome; reuses the gallery's own drawing code, no other deps)
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GALLERY = join(HERE, '../../../design/gallery/r3-phosphor.html');
const TMP = mkdtempSync(join(tmpdir(), 'phosphor-'));
const html = readFileSync(GALLERY, 'utf8');
const fontFace = html.match(/@font-face\{[^}]*\}/)[0];
const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('// ================= 2 CHUVA'))
  .replace('S=118', 'S=DONUT.S||118'); // v2.1 shrinks the donut's projection, same glyph grid
// v2 rows: 18 px pitch so the watch's 16 px ROM numbers fit; values at VX, suffixes at SX (clear of 3 ROM digits)
// v2.1 rows: 22 px pitch for the bigger labels and the 2x battery; the date is 2x (14 px advance)
const ROW0 = 298, PITCH = 22, VX = 132, SX = 164, DADV = 14, DATE_Y = 104;
const SAMPLE = { y: 2026, mo: 11, d: 9, h: 21, mi: 47 }; // Wed 09 DEZ 2026 21:47; hr 74, steps 6412, batt 87 (gallery defaults)

function chrome(file, query, budget = 30000) {
  const out = execFileSync(
    'google-chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--virtual-time-budget=${budget}`,
      '--dump-dom',
      `file://${file}${query}`,
    ],
    { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }
  ).toString();
  const m = out.match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error('no output from ' + file + query);
  return JSON.parse(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}
const done =
  "document.body.innerHTML='<pre id=\"out\"></pre>';document.getElementById('out').textContent=JSON.stringify(";

// ---------- 1) asset render page: every element on its own transparent full-panel layer, same CRT pipeline ----------
const PAGE = String.raw`
const V=new URLSearchParams(location.search).get("v"),r1=V==="jbm",P=PHOS.P1,L=CRT.sutil;
const T=(c,s,x,y,col,o)=>r1?stext(c,s,x,y-1,col,o):text(c,"f6x10",s,x,y,col,o);
// v2.1: labels and date bigger (wrist test: only the time read)
const LB=(c,s,x,y)=>r1?stext(c,s,x,y-2,P.on,{size:11}):text(c,"f6x13b",s,x,y-2,P.on);
const D2=(c,s,x,y)=>r1?stext(c,s,x,y-3,P.on,{size:20,ls:2}):text(c,"f6x10",s,x,y,P.on,{s:2,ls:1});
const BIG=(c,s,x,y)=>r1?stext(c,s,x,y-4,P.on,{size:24,ls:1}):text(c,"f6x13b",s,x,y,P.on,{s:2,ls:1});
const prompt=(c,x,y,cmd)=>{x+=T(c,"santi@fit3",x,y,P.dim);return x+T(c,":~$ "+cmd,x,y,P.on)};
const newC=()=>{const k=document.createElement("canvas");k.width=W;k.height=H;const c=k.getContext("2d");c.imageSmoothingEnabled=false;return c};
// draw, optionally cut by scanlines (only the donut sits under them), then the gallery's own bloom + vignette.
// source-atop keeps the layer's alpha: bloom adds a halo, vignette only darkens what is there.
function layer(draw,scanl){const c=newC();draw(c);c.globalCompositeOperation="source-atop";if(scanl)scan(c,L);crtPost(c,P.on,L,0);return c}
const OUT={},BOX={};
// one bbox for the whole set so every frame of a widget shares size and origin
function set(name,items,mk){const cs=items.map(([,d])=>mk(d));let x0=W,y0=H,x1=-1,y1=-1;
  for(const c of cs){const a=c.getImageData(0,0,W,H).data;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(a[(y*W+x)*4+3]>=3){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
  const b={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};BOX[name]=b;
  items.forEach(([k],i)=>{const o=document.createElement("canvas");o.width=b.w;o.height=b.h;o.getContext("2d").putImageData(cs[i].getImageData(b.x,b.y,b.w,b.h),0,0);OUT[name+k]=o.toDataURL("image/png")})}
const glow=d=>layer(d,0);
const DIG=[..."0123456789"];
const cellsAt=(c,s,x,y,off,col)=>{for(const q of cells57(s).cells){if(!q.on&&!off)continue;c.fillStyle=q.on?col:P.off;c.fillRect(x+q.x*8,y+q.y*8,7,7)}};
let CX=0;
// bg is text only: build.ts lays it over a Bayer-dithered tube glow + scanlines (a smooth gradient bands in RGB565)
set("bg",[["",c=>{
  prompt(c,18,24,"date");prompt(c,18,132,"./donut");CX=prompt(c,18,${ROW0+3*PITCH+6},"");
  ["hr","steps","batt"].forEach((k,i)=>{const y=${ROW0}+i*${PITCH};LB(c,k,18,y);T(c,"[",54,y,P.on);T(c,"]",120,y,P.on)});
  T(c,"bpm",${SX},${ROW0},P.on)}]],glow);
set("hour_d",DIG.map(d=>[d,c=>cellsAt(c,d,18,42,1,P.on)]),glow);
set("min_d",DIG.map(d=>[d,c=>cellsAt(c,d,130,42,1,P.on)]),glow);
set("colon",[["",c=>cellsAt(c,":",114,42,1,P.on)]],glow);
set("weekday_",DAYS.map((s,i)=>[i,c=>D2(c,s,18,${DATE_Y})]),glow);
set("day_d",DIG.map(d=>[d,c=>D2(c,d,18+4*${DADV},${DATE_Y})]),glow);
set("month_",MON.map((s,i)=>[i,c=>D2(c,s,18+7*${DADV},${DATE_Y})]),glow);
// battery %: Sprite 37 x101; the firmware shows frame floor(value*(n-1)/100), so frame n = n %
set("batv_",[...Array(101).keys()].map(n=>[String(n).padStart(3,"0"),c=>BIG(c,n+"%",${VX},${ROW0+2*PITCH}-9)]),glow);
set("bar_",[...Array(11)].map((_,n)=>[String(n).padStart(2,"0"),c=>{let x=60;if(n)x+=T(c,"#".repeat(n),x,${ROW0},P.on);if(n<10)T(c,".".repeat(10-n),x,${ROW0},P.faint)}]),glow);
set("num_",[...DIG.map(d=>["d"+d,d]),["dot","."],["k","k"],["pct","%"]].map(([k,ch])=>[k,c=>T(c,ch,${VX},${ROW0},P.on)]),glow);
DONUT.S=98; // 83 % of the gallery's 118: same glyph grid and ramp, a smaller ring
set("donut_",[...Array(DONUT.N)].map((_,f)=>[String(f).padStart(3,"0"),c=>{const o=donutFrame(f),ox=Math.round((W-DONUT.W*DONUT.cw)/2),oy=136;
  if(r1){c.font="7.5px JBM";c.textBaseline="top"}
  for(let y=0;y<DONUT.H;y++)for(let x=0;x<DONUT.W;x++){const v=o[x+DONUT.W*y];if(v<0)continue;const col=ramp(P.ramp,v/11);
    if(r1){c.fillStyle=col;c.fillText(DCH[v],ox+x*DONUT.cw,oy+y*DONUT.ch-1)}else glyph(c,"f4x6",DCH[v],col,1,ox+x*DONUT.cw,oy+y*DONUT.ch)}}]),d=>layer(d,1));
set("cursor_",[["on",c=>{c.fillStyle=P.on;c.fillRect(CX+2,${ROW0+3*PITCH+5},6,11)}],["off",c=>{}]],glow);
// AOD: on-dots only, dim phosphor, no glow, centred; one digit set for all four slots
const AX=Math.round((W-199)/2),AY=Math.round((H-55)/2),plain=d=>{const c=newC();d(c);return c};
set("aod_colon",[["",c=>cellsAt(c,":",AX+96,AY,0,P.dim)]],plain);
// aod digits crop to the full 5x7 cell box (not the lit bbox) so every frame shares one origin
for(const d of DIG){const c=plain(c=>cellsAt(c,d,AX,AY,0,P.dim)),o=document.createElement("canvas");o.width=39;o.height=55;o.getContext("2d").putImageData(c.getImageData(AX,AY,39,55),0,0);OUT["aod_d"+d]=o.toDataURL("image/png")}
BOX.aod_d={x:AX,y:AY,w:39,h:55};
const lc=plain(c=>{cellsAt(c,"21:47",AX,AY,0,P.dim)}),la=lc.getImageData(0,0,W,H).data;let lit=0;for(let i=3;i<la.length;i+=4)if(la[i])lit++;const LIT=lit/(W*H);
`;

// ---------- 2) gallery reference: the page itself, with the clock and the random walk pinned ----------
function reference(variant) {
  const pin =
    `<script>{const _D=Date,FIX=new _D(${SAMPLE.y},${SAMPLE.mo},${SAMPLE.d},${SAMPLE.h},${SAMPLE.mi},0).getTime();` +
    `Date=class extends _D{constructor(...a){super(...(a.length?a:[FIX]))}static now(){return FIX}};Math.random=()=>.5}</script>`;
  let h = html.replace('<script>', pin + '<script>');
  // the gallery ties R1 text to the smaller R1 dots; the chosen combo is R1 text + R2 dots
  if (variant === 'jbm')
    h = h.replace('px=r1?7:8,dot=r1?6:7', 'px=8,dot=7').replace('r1?100:108', '108');
  h = h.replace(
    '</body>',
    `<script>document.fonts.load("10px JBM").then(()=>{loop();const u=document.getElementById("phos").toDataURL();${done}u)})</script></body>`
  );
  const f = join(TMP, `ref-${variant}.html`);
  writeFileSync(f, h);
  return chrome(f, `?font=${variant === 'jbm' ? 'r1' : 'r2'}&phos=P1&crt=sutil&t=0`);
}

// ---------- 3) layout.json: positions come straight from the rendered bboxes ----------
const fr = (p, ks) => ks.map((k) => p.replace('{}', k));
const D10 = [...'0123456789'];
function layout(B) {
  const sp = (id, b, dx, dy, asset, frames, source, sourceName, extra = {}) => ({
    id,
    widget: 'Sprite',
    x: b.x + dx,
    y: b.y + dy,
    w: b.w,
    h: b.h,
    asset,
    frames,
    source,
    sourceName,
    ...extra,
  });
  const dg = (id, b, dx, src, name, pat) =>
    sp(id, b, dx, 0, pat, fr(pat, D10), src, name, { digits: 1, align: 'left' });
  const bar = (i, src, name, rule) =>
    sp(
      `bar_${['hr', 'steps', 'batt'][i]}`,
      B.bar_,
      0,
      PITCH * i,
      'bar_{00..10}.png',
      fr(
        'bar_{}.png',
        [...Array(11)].map((_, n) => String(n).padStart(2, '0'))
      ),
      src,
      name,
      {
        note: `11 states; gallery fills round(10*${rule}) '#'. Firmware picks the frame for progress sources itself (spec 8.3: unknown, app approximates fraction*(n-1)).`,
        alt: {
          widget: 'LineBar',
          box: [B.bar_.x, B.bar_.y + PITCH * i, B.bar_.w, B.bar_.h],
          texture: 'bar_10.png',
          note: 'untested: LineBar texture semantics unknown; would lose the faint dot track',
        },
      }
    );
  const num = (id, y, src, name, fmt, maxChars) => ({
    id,
    widget: 'Comp',
    x: B.num_.x,
    y: B.num_.y + y,
    w: B.num_.w * maxChars - (B.num_.w - 6) * (maxChars - 1),
    h: B.num_.h,
    source: src,
    sourceName: name,
    format: fmt,
    maxChars,
    align: 'left',
    advance: 6,
    glyphs: { '0-9': 'num_d{0-9}.png', '.': 'num_dot.png', k: 'num_k.png', '%': 'num_pct.png' },
    note: 'No per-digit source exists for this value (spec 9), so num_* glyphs cannot be bound by a Sprite. Fallback: Comp numeric text in a firmware font, colour #46ff7a. Glyph images are for a future skeleton/preview.',
  });
  const yearDx = 7 * DADV;
  return {
    panel: [256, 402],
    design:
      'r3-phosphor face 1 PHOSPHOR definitivo, P1 green, CRT sutil, R2 5x7 time (8px pitch, 7px dots)',
    sample: { date: '2026-12-09 21:47 (QUA)', hr: 74, steps: 6412, batt: 87 },
    style: [
      {
        id: 'bg',
        widget: 'Static',
        x: B.bg.x,
        y: B.bg.y,
        w: B.bg.w,
        h: B.bg.h,
        asset: 'bg.png',
        source: 0,
        sourceName: 'constant 0 (labels)',
        note: "text only on transparent (prompts, bar labels/brackets, 'bpm', '%'); build.ts puts it over a Bayer-dithered tube glow + scanlines; draw first",
      },
      {
        id: 'donut',
        widget: 'Animation',
        x: B.donut_.x,
        y: B.donut_.y,
        w: B.donut_.w,
        h: B.donut_.h,
        asset: 'donut_{000..035}.png',
        frames: fr(
          'donut_{}.png',
          [...Array(36)].map((_, f) => String(f).padStart(3, '0'))
        ),
        fps: 12,
        periodMs: 83,
        repeat: 255,
        note: 'scanlines and glow baked in; 36 frames = one seamless rotation (gallery DONUT.N)',
      },
      dg('hour_tens', B.hour_d, 0, 2, 'hour tens', 'hour_d{}.png'),
      dg('hour_units', B.hour_d, 48, 3, 'hour units', 'hour_d{}.png'),
      {
        id: 'colon',
        widget: 'Static',
        x: B.colon.x,
        y: B.colon.y,
        w: B.colon.w,
        h: B.colon.h,
        asset: 'colon.png',
        source: 0,
        sourceName: 'constant 0 (labels)',
        note: 'static, as in the gallery (no blink)',
      },
      dg('min_tens', B.min_d, 0, 10, 'minute tens', 'min_d{}.png'),
      dg('min_units', B.min_d, 48, 11, 'minute units', 'min_d{}.png'),
      sp(
        'weekday',
        B.weekday_,
        0,
        0,
        'weekday_{0..6}.png (0=DOM)',
        fr('weekday_{}.png', ['1', '2', '3', '4', '5', '6', '0']),
        17,
        'weekday, 0 = Monday … 6 = Sunday',
        { note: 'frames reordered SEG..SAB,DOM because the source counts from Monday' }
      ),
      dg('day_tens', B.day_d, 0, 19, 'day tens', 'day_d{}.png'),
      dg('day_units', B.day_d, DADV, 20, 'day units', 'day_d{}.png'),
      sp(
        'month',
        B.month_,
        0,
        0,
        'month_{0..11}.png',
        fr(
          'month_{}.png',
          [...Array(12)].map((_, i) => String(i))
        ),
        21,
        'month (Sprite: zero-based frame)'
      ),
      ...[25, 26, 27, 28].map((s, i) =>
        dg(
          `year_${['thousands', 'hundreds', 'tens', 'units'][i]}`,
          B.day_d,
          yearDx + DADV * i,
          s,
          `year ${['thousands', 'hundreds', 'tens', 'units'][i]}`,
          'day_d{}.png'
        )
      ),
      sp(
        'battery',
        B.batv_,
        0,
        0,
        'batv_{000..100}.png',
        fr(
          'batv_{}.png',
          [...Array(101)].map((_, n) => String(n).padStart(3, '0'))
        ),
        37,
        'battery %',
        { note: 'frame = floor(value*(101-1)/100) = value (emulator)' }
      ),
      bar(0, 41, 'heart rate', '(hr-40)/120'),
      bar(1, 29, 'steps', 'steps/10000'),
      bar(2, 37, 'battery %', 'batt/100'),
      num('hr_value', 0, 41, 'heart rate', '%03d', 3),
      {
        ...num('steps_value', PITCH, 29, 'steps', 'x.xk (steps/1000, 1 decimal)', 5),
        note: "Gallery shows '6.4k'; no source or Comp format can divide by 1000. Fallback: Comp '%d' steps.",
      },
      num('batt_value', 2 * PITCH, 37, 'battery %', '%d%', 4),
      {
        id: 'cursor',
        widget: 'Animation',
        x: B.cursor_.x,
        y: B.cursor_.y,
        w: B.cursor_.w,
        h: B.cursor_.h,
        asset: 'cursor_{on,off}.png',
        frames: ['cursor_on.png', 'cursor_off.png'],
        fps: 2,
        periodMs: 500,
        repeat: 255,
        note: 'block cursor, 0.5 s on / 0.5 s off',
      },
    ],
    aod: [
      {
        id: 'aod_hour_tens',
        widget: 'Sprite',
        x: B.aod_d.x,
        y: B.aod_d.y,
        w: 39,
        h: 55,
        asset: 'aod/aod_d{0-9}.png',
        frames: fr('aod/aod_d{}.png', D10),
        source: 2,
        sourceName: 'hour tens',
        digits: 1,
        align: 'left',
      },
      {
        id: 'aod_hour_units',
        widget: 'Sprite',
        x: B.aod_d.x + 48,
        y: B.aod_d.y,
        w: 39,
        h: 55,
        asset: 'aod/aod_d{0-9}.png',
        frames: fr('aod/aod_d{}.png', D10),
        source: 3,
        sourceName: 'hour units',
        digits: 1,
        align: 'left',
      },
      {
        id: 'aod_colon',
        widget: 'Static',
        x: B.aod_colon.x,
        y: B.aod_colon.y,
        w: B.aod_colon.w,
        h: B.aod_colon.h,
        asset: 'aod/aod_colon.png',
        source: 0,
        sourceName: 'constant 0 (labels)',
      },
      {
        id: 'aod_min_tens',
        widget: 'Sprite',
        x: B.aod_d.x + 112,
        y: B.aod_d.y,
        w: 39,
        h: 55,
        asset: 'aod/aod_d{0-9}.png',
        frames: fr('aod/aod_d{}.png', D10),
        source: 10,
        sourceName: 'minute tens',
        digits: 1,
        align: 'left',
      },
      {
        id: 'aod_min_units',
        widget: 'Sprite',
        x: B.aod_d.x + 160,
        y: B.aod_d.y,
        w: 39,
        h: 55,
        asset: 'aod/aod_d{0-9}.png',
        frames: fr('aod/aod_d{}.png', D10),
        source: 11,
        sourceName: 'minute units',
        digits: 1,
        align: 'left',
      },
    ],
  };
}

// ---------- 4) preview: composite from layout.json + PNGs, next to the gallery canvas, plus a x4 diff ----------
const PREVIEW =
  String.raw`
const S={2:2,3:1,10:4,11:7,17:2,19:0,20:9,21:11,25:2,26:0,27:2,28:6,41:74,29:6412,37:87};
const img=n=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=A[n]});
const text={41:String(74).padStart(3,"0"),29:(6412/1000).toFixed(1)+"k",37:"87%"};
const barN={41:Math.round((74-40)/120*10),29:Math.round(6412/10000*10),37:Math.round(87/100*10)};
(async()=>{const k=document.createElement("canvas");k.width=256;k.height=402;const c=k.getContext("2d");c.fillStyle="#010701";c.fillRect(0,0,256,402);
  for(const e of LAYOUT.style){let names;
    if(e.widget==="Comp"){let x=e.x;for(const ch of text[e.source]){const n=ch==="."?"num_dot.png":ch==="k"?"num_k.png":ch==="%"?"num_pct.png":"num_d"+ch+".png";c.drawImage(await img(n),x,e.y);x+=e.advance}continue}
    if(e.widget==="Static")names=[e.asset];
    else if(e.id.startsWith("bar_"))names=[e.frames[barN[e.source]]];
    else if(e.widget==="Animation")names=[e.frames[0]];
    else names=[e.frames[S[e.source]]];
    c.drawImage(await img(names[0]),e.x,e.y)}
  const ref=await img("REF"),o=document.createElement("canvas");o.width=256*3+24;o.height=402;const q=o.getContext("2d");q.fillStyle="#222";q.fillRect(0,0,o.width,402);
  q.drawImage(k,0,0);q.drawImage(ref,268,0);
  const a=c.getImageData(0,0,256,402).data;q.drawImage(ref,0,0,256,402,536,0,256,402);const b=q.getImageData(536,0,256,402);
  let sum=0,max=0,big=0;for(let i=0;i<a.length;i+=4){let m=0;for(let j=0;j<3;j++){const d=Math.abs(a[i+j]-b.data[i+j]);sum+=d;m=Math.max(m,d)}max=Math.max(max,m);if(m>24)big++;
    for(let j=0;j<3;j++)b.data[i+j]=Math.min(255,m*4);b.data[i+3]=255}
  q.putImageData(b,536,0);
  ` +
  done +
  `{png:o.toDataURL("image/png"),meanAbs:+(sum/(a.length/4*3)).toFixed(2),maxAbs:max,pctOver24:+(100*big/(a.length/4)).toFixed(2)})})()`;

// ---------- run ----------
const page = join(TMP, 'render.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><style>${fontFace}</style><body><script>${script}\ndocument.fonts.load("10px JBM").then(()=>{${PAGE}\n${done}{assets:OUT,boxes:BOX,lit:LIT})})</script></body>`
);
const png = (u) => Buffer.from(u.split(',')[1], 'base64');
const report = {};
for (const v of ['jbm', 'bitmap']) {
  const dir = join(HERE, 'out', v);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'aod'), { recursive: true });
  const { assets, boxes, lit } = chrome(page, `?v=${v}`);
  for (const [k, u] of Object.entries(assets))
    writeFileSync(join(dir, (k.startsWith('aod') ? 'aod/' : '') + k + '.png'), png(u));
  const L = layout(boxes);
  // byte budget: raw RGBA, Indexed8 (1024 palette + 1 B/px), RGB565+A (3 B/px); raster record = 12 hdr + data + 4 trailer
  const files = [
    ...readdirSync(dir).filter((f) => f.endsWith('.png')),
    ...readdirSync(join(dir, 'aod')).map((f) => 'aod/' + f),
  ];
  const dims = Object.fromEntries(
    files.map((f) => {
      const b = readFileSync(join(dir, f));
      return [f, [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]];
    })
  );
  for (const [f, [, , ct]] of Object.entries(dims))
    if (ct !== 6) throw new Error(`${f} is not RGBA (PNG colour type ${ct})`);
  const px = (f) => dims[f][0] * dims[f][1];
  const rec = (f, bpp, pal = 0) => 16 + pal + px(f) * bpp;
  const sum = (fs, fn) => fs.reduce((s, f) => s + fn(f), 0);
  const styleF = files.filter((f) => !f.startsWith('aod/') && !f.startsWith('num_')),
    aodF = files.filter((f) => f.startsWith('aod/'));
  const donutF = styleF.filter((f) => f.startsWith('donut_'));
  const mem = (els, fn) =>
    els.reduce(
      (s, e) => s + (e.widget === 'Comp' ? 0 : 64 + Math.max(...(e.frames || [e.asset]).map(fn))),
      0
    );
  const i8 = (f) => (f === 'bg.png' ? rec(f, 2) - 12 : rec(f, 1, 1024) - 12); // bg as opaque RGB565
  const a565 = (f) => (f === 'bg.png' ? rec(f, 2) - 12 : rec(f, 3) - 12);
  L.budget = {
    files: files.length,
    rawRGBA: sum(files, (f) => px(f) * 4),
    styleIndexed8: sum(styleF, (f) => (f === 'bg.png' ? rec(f, 2) : rec(f, 1, 1024))),
    styleRGB565A: sum(styleF, (f) => (f === 'bg.png' ? rec(f, 2) : rec(f, 3))),
    donutIndexed8: sum(donutF, (f) => rec(f, 1, 1024)),
    donutRGB565A: sum(donutF, (f) => rec(f, 3)),
    aodIndexed8: sum(aodF, (f) => rec(f, 1, 1024)),
    pictureMemStyleIndexed8: mem(L.style, i8),
    pictureMemStyleRGB565A: mem(L.style, a565),
    pictureMemAodIndexed8: mem(L.aod, (f) => rec(f, 1, 1024) - 12),
    aodLitRatioSample: +lit.toFixed(4),
    note: 'bg counted as opaque RGB565; num_* excluded (not bindable). Indexed8 partial alpha is untested on device (spec 7.1); RGB565+A blends partial alpha.',
  };
  report[v] = { L, dir };
}
// layout geometry is identical across variants except text bboxes; keep one file with per-variant sections
const out = { ...report.jbm.L, variants: {} };
for (const v of ['jbm', 'bitmap'])
  out.variants[v] = {
    dir: `out/${v}/`,
    style: report[v].L.style,
    aod: report[v].L.aod,
    budget: report[v].L.budget,
  };
delete out.style;
delete out.aod;
delete out.budget;
writeFileSync(join(HERE, 'layout.json'), JSON.stringify(out, null, 1));

for (const v of ['jbm', 'bitmap']) {
  const { dir, L } = report[v];
  const ref = reference(v);
  const A = { REF: ref };
  for (const e of L.style)
    for (const f of [
      ...(e.frames || [e.asset]),
      ...(e.glyphs
        ? [
            'num_dot.png',
            'num_k.png',
            'num_pct.png',
            ...[...'0123456789'].map((d) => `num_d${d}.png`),
          ]
        : []),
    ])
      if (f && f.endsWith('.png'))
        A[f] = 'data:image/png;base64,' + readFileSync(join(dir, f)).toString('base64');
  const f = join(TMP, `preview-${v}.html`);
  writeFileSync(
    f,
    `<!doctype html><body><script>const LAYOUT=${JSON.stringify({ style: L.style })},A=${JSON.stringify(A)};${PREVIEW}</script></body>`
  );
  const r = chrome(f, '');
  writeFileSync(join(HERE, `preview-${v}.png`), png(r.png));
  console.log(
    v,
    'composite vs gallery:',
    { meanAbs: r.meanAbs, maxAbs: r.maxAbs, pctOver24: r.pctOver24 },
    L.budget
  );
}
rmSync(TMP, { recursive: true, force: true });
