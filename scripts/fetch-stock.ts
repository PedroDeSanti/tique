// Downloads every stock Galaxy Fit3 face container into corpus/stock/.
// Usage: bun scripts/fetch-stock.ts [faceId ...]   (re-runs skip files already present)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { errorMessage } from '../packages/format/src/index.ts';
import { CORPUS, stockPath } from '../packages/project/node/index.ts';
import { containerName } from '../packages/project/src/zip.ts';
import {
  ARCHIVE,
  downloadContainer,
  fetchCatalogue,
  parseCatalogue,
  type CatalogFace,
} from '../packages/project/node/stock.ts';

mkdirSync(CORPUS, { recursive: true });
const wanted = process.argv.slice(2).map((s) => s.padStart(5, '0'));
async function fromArchive(path: string): Promise<Uint8Array | undefined> {
  const res = await fetch(`${ARCHIVE}/${path}`).catch(() => undefined);
  return res?.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
}

async function archivedCatalogue(): Promise<CatalogFace[]> {
  const bytes = await fromArchive('stock/catalogue.json');
  if (!bytes) throw new Error('neither the store nor the archive has the catalogue');
  return parseCatalogue(new TextDecoder().decode(bytes));
}

const catalogue = await fetchCatalogue().catch(archivedCatalogue);
writeFileSync(join(CORPUS, 'catalogue.json'), JSON.stringify(catalogue, null, 2));
const faces = catalogue.filter((f) => !wanted.length || wanted.includes(f.id));
console.log(`${faces.length} faces in catalogue`);
let ok = 0;
for (const face of faces.toSorted((a, b) => a.id.localeCompare(b.id))) {
  const path = stockPath(Number(face.id));
  if (existsSync(path)) {
    ok++;
    continue;
  }
  try {
    const bin =
      (await fromArchive(`stock/${containerName(Number(face.id))}`)) ??
      (await downloadContainer(face.appId));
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
console.log(`${ok} containers in ${CORPUS}`);
