/**
 * Samsung's Galaxy Fit3 face catalogue, for the dev server: the same requests as
 * `scripts/fetch-stock.ts` (no login; hashValue = base64(SHA1(appId + "GALAXYAPPSAPI"))), with the
 * results kept in a cache folder so each face is downloaded once.
 *
 * @module
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = 'https://vas.samsungapps.com/vas';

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

/** A face of the catalogue: its five-digit id, store app id and English name. */
export interface CatalogFace {
  id: string;
  appId: string;
  name: string;
}

/** The store's request signature for `text`: base64(SHA1(text + "GALAXYAPPSAPI")). */
export const storeHash = (text: string): string =>
  createHash('sha1')
    .update(Buffer.from(text + 'GALAXYAPPSAPI', 'latin1'))
    .digest('base64');

/** The container's file name for stock face `id`, as the corpus and the cache name it. */
export const stockFileName = (id: number): string =>
  `SM-R390_${String(id).padStart(5, '0')}_256x402.bin`;

/** A stock id from a URL segment: 1–5 digits, else `undefined` (no path can sneak through). */
export function parseStockId(segment: string): number | undefined {
  return /^\d{1,5}$/.test(segment) ? Number(segment) : undefined;
}

const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`))?.[1] ?? '';

async function httpGet(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Every R390 face the store lists. */
export async function fetchCatalogue(): Promise<CatalogFace[]> {
  const faces: CatalogFace[] = [];
  for (let start = 1; ; start += 100) {
    const qs = new URLSearchParams({
      ...CATALOG,
      startNum: String(start),
      endNum: String(start + 99),
    });
    const xml = new TextDecoder().decode(
      await httpGet(`${BASE}/product/getContentCategoryProductList.as?${qs.toString()}`)
    );
    const code = tag(xml, 'resultCode');
    if (code === '1007') break;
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

/** Download `appId`'s APK and take the face container out of it; `null` when it has none. */
export async function downloadContainer(appId: string): Promise<Uint8Array | null> {
  const qs = new URLSearchParams({ ...STUB, appInfo: appId, hashValue: storeHash(appId) });
  const xml = new TextDecoder().decode(
    await httpGet(`${BASE}/stub/gearAppDownload.as?${qs.toString()}`)
  );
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
    if (!member) return null;
    return new Uint8Array(execFileSync('unzip', ['-p', apk, member], { maxBuffer: 64 << 20 }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Where the stock store looks for faces and keeps what it downloads. */
export interface StockDirs {
  /** Read-only folders searched first, such as `corpus/stock`. */
  readonly corpus: readonly string[];
  /** The gitignored cache the downloads go to. */
  readonly cache: string;
}

/** A catalogue file's faces; entries that are not faces are dropped. */
export function parseCatalogue(text: string): CatalogFace[] {
  const json: unknown = JSON.parse(text);
  if (!Array.isArray(json)) throw new Error('catalogue.json is not a list');
  return json.flatMap((f: unknown) =>
    typeof f === 'object' &&
    f !== null &&
    'id' in f &&
    typeof f.id === 'string' &&
    'appId' in f &&
    typeof f.appId === 'string' &&
    'name' in f &&
    typeof f.name === 'string'
      ? [{ id: f.id, appId: f.appId, name: f.name }]
      : []
  );
}

/** The stock face store of the dev server: corpus first, then cache, then Samsung. */
export function stockStore(dirs: StockDirs, net = { fetchCatalogue, downloadContainer }) {
  const find = (name: string) =>
    [...dirs.corpus, dirs.cache].map((d) => join(d, name)).find((f) => existsSync(f));

  async function catalogue(): Promise<CatalogFace[]> {
    const hit = find('catalogue.json');
    if (hit) return parseCatalogue(readFileSync(hit, 'utf8'));
    const faces = await net.fetchCatalogue();
    mkdirSync(dirs.cache, { recursive: true });
    writeFileSync(join(dirs.cache, 'catalogue.json'), JSON.stringify(faces, null, 2));
    return faces;
  }

  async function face(id: number): Promise<Uint8Array | null> {
    const name = stockFileName(id);
    const hit = find(name);
    if (hit) return new Uint8Array(readFileSync(hit));
    const entry = (await catalogue()).find((f) => Number(f.id) === id);
    if (!entry) return null;
    const bin = await net.downloadContainer(entry.appId);
    if (!bin) return null;
    mkdirSync(dirs.cache, { recursive: true });
    writeFileSync(join(dirs.cache, name), bin);
    return bin;
  }

  return { catalogue, face };
}
