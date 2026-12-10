// Samsung's Galaxy Fit3 face store, without login: hashValue = base64(SHA1(appId + "GALAXYAPPSAPI")).
// Adapted from prior-art/Galaxy-Fit3-Custom-Face/tools/fetch_seed.py.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The fit3-archive mirror of the stock faces, the firmware and its font pack (open CORS, static). */
export const ARCHIVE = 'https://pedrodesanti.github.io/fit3-archive';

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

/** True for an https URL on samsungapps.com or one of its subdomains. */
export function isStoreUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === 'https:' &&
      (hostname === 'samsungapps.com' || hostname.endsWith('.samsungapps.com'))
    );
  } catch {
    return false;
  }
}

const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`))?.[1] ?? '';

/** GET from the store only: the URL and, after redirects, the final URL must both be store URLs. */
async function storeGet(url: string): Promise<Uint8Array> {
  if (!isStoreUrl(url)) throw new Error(`not a Samsung store URL: ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
  if (!isStoreUrl(res.url)) throw new Error(`${url} redirected off the store to ${res.url}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

const text = async (url: string) => new TextDecoder().decode(await storeGet(url));

/** Every R390 face the store lists. */
export async function fetchCatalogue(): Promise<CatalogFace[]> {
  const faces: CatalogFace[] = [];
  for (let start = 1; ; start += 100) {
    const qs = new URLSearchParams({ ...CATALOG, startNum: `${start}`, endNum: `${start + 99}` });
    const xml = await text(`${BASE}/product/getContentCategoryProductList.as?${qs.toString()}`);
    const code = tag(xml, 'resultCode');
    const pastTheEnd = code === '1007';
    if (pastTheEnd) break;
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

/**
 * Download `appId`'s APK and take the face container out of it. `null` when the package holds
 * none (00254 Photos is preloaded in firmware).
 */
export async function downloadContainer(appId: string): Promise<Uint8Array | null> {
  const qs = new URLSearchParams({ ...STUB, appInfo: appId, hashValue: storeHash(appId) });
  const xml = await text(`${BASE}/stub/gearAppDownload.as?${qs.toString()}`);
  if (tag(xml, 'resultCode') !== '1') throw new Error(`download refused for ${appId}`);
  const uri = tag(xml, 'downloadURI').replaceAll('&amp;', '&');
  const dir = mkdtempSync(join(tmpdir(), 'fit3-'));
  try {
    const apk = join(dir, 'face.apk');
    writeFileSync(apk, await storeGet(uri));
    const list = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).split('\n');
    const member = list.find((n) => /(?:^|\/)SM-R390_\d{5}_256x402\.bin$/.test(n));
    if (!member) return null;
    return new Uint8Array(execFileSync('unzip', ['-p', apk, member], { maxBuffer: 64 << 20 }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
