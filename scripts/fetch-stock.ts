// Downloads every stock Galaxy Fit3 face container from the Samsung store into corpus/stock/.
// Adapted from prior-art/Galaxy-Fit3-Custom-Face/tools/fetch_seed.py (fetch_catalogue,
// store_hash, http_get). No login: hashValue = base64(SHA1(appId + "GALAXYAPPSAPI")).
// Usage: bun scripts/fetch-stock.ts [faceId ...]   (re-runs skip files already present)
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorMessage } from '../packages/format/src/index.ts';

const BASE = 'https://vas.samsungapps.com/vas';
const OUT = join(import.meta.dirname, '..', 'corpus', 'stock');

const COMMON = {
  callerId: 'com.samsung.wearable.fit3plugin',
  cc: 'KOR',
  deviceId: 'SM-R390',
  locale: 'en_US',
  mcc: '450',
  mnc: '10',
  csc: 'NONE',
  contentCategoryID: '0000004252',
  sdkVer: '34',
  pd: '0',
};
const CATALOG = {
  ...COMMON,
  imgWidth: '216',
  imgHeight: '432',
  status: '1',
  extraInfo: 'screenshot',
  alignOrder: 'recent',
};
const STUB = {
  ...COMMON,
  versionCode: '126071051',
  extuk: '83a1c4f7',
  systemId: '1730000000000',
  abiType: '64',
  loginType: 'N',
  oneUiVersion: '0',
};

async function httpGet(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

const storeHash = (text: string) =>
  createHash('sha1')
    .update(Buffer.from(text + 'GALAXYAPPSAPI', 'latin1'))
    .digest('base64');

const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`))?.[1] ?? '';

interface CatalogFace {
  id: string;
  appId: string;
  name: string;
}

async function fetchCatalogue(): Promise<CatalogFace[]> {
  const faces: CatalogFace[] = [];
  for (let start = 1; ; start += 100) {
    const qs = new URLSearchParams({ ...CATALOG, startNum: `${start}`, endNum: `${start + 99}` });
    const xml = new TextDecoder().decode(
      await httpGet(`${BASE}/product/getContentCategoryProductList.as?${qs}`)
    );
    const code = tag(xml, 'resultCode');
    if (code === '1007') break; // "No Items": past the end
    if (code !== '0') throw new Error(`catalogue failed: ${code} ${tag(xml, 'resultMsg')}`);
    for (const app of xml.match(/<appInfo>[\s\S]*?<\/appInfo>/g) ?? []) {
      const appId = tag(app, 'appId');
      const m = /sm_r390_(\d{4,5})$/.exec(appId);
      if (m)
        faces.push({ id: m[1]!.padStart(5, '0'), appId, name: tag(app, 'productName').trim() });
    }
    if (tag(xml, 'isEndOfList') === '1') break;
  }
  return faces;
}

async function downloadContainer(appId: string): Promise<Uint8Array | null> {
  const qs = new URLSearchParams({ ...STUB, appInfo: appId, hashValue: storeHash(appId) });
  const xml = new TextDecoder().decode(await httpGet(`${BASE}/stub/gearAppDownload.as?${qs}`));
  if (tag(xml, 'resultCode') !== '1') throw new Error(`download refused for ${appId}`);
  const uri = tag(xml, 'downloadURI').replaceAll('&amp;', '&');
  if (!/^https:\/\/[^/]+\.(samsungapps|galaxyappstore)\.com\//.test(uri)) {
    throw new Error(`unexpected download host: ${uri}`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'fit3-'));
  try {
    const apk = join(dir, 'face.apk');
    writeFileSync(apk, await httpGet(uri));
    const list = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).split('\n');
    const member = list.find((n) => /(?:^|\/)SM-R390_\d{5}_256x402\.bin$/.test(n));
    if (!member) return null; // e.g. 00254 Photos: preloaded in firmware, no container
    return new Uint8Array(execFileSync('unzip', ['-p', apk, member], { maxBuffer: 64 << 20 }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

mkdirSync(OUT, { recursive: true });
const wanted = process.argv.slice(2).map((s) => s.padStart(5, '0'));
const catalogue = await fetchCatalogue();
// Names for scripts/census.ts.
writeFileSync(join(OUT, 'catalogue.json'), JSON.stringify(catalogue, null, 2));
const faces = catalogue.filter((f) => !wanted.length || wanted.includes(f.id));
console.log(`${faces.length} faces in catalogue`);
let ok = 0;
for (const face of faces.toSorted((a, b) => a.id.localeCompare(b.id))) {
  const path = join(OUT, `SM-R390_${face.id}_256x402.bin`);
  if (existsSync(path)) {
    ok++;
    continue;
  }
  try {
    const bin = await downloadContainer(face.appId);
    if (!bin) {
      console.log(`${face.id} ${face.name}: no container in package, skipped`);
      continue;
    }
    writeFileSync(path, bin);
    ok++;
    console.log(`${face.id} ${face.name}: ${bin.length} bytes`);
  } catch (e) {
    console.error(`${face.id} ${face.name}: ${errorMessage(e)}`);
  }
}
console.log(`${ok} containers in ${OUT}`);
