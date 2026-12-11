import { errorMessage } from '@fit3/format';
import { useRef, useState } from 'react';

import { readFontPack } from '@/lib/fontpack';
import { browserFaces, deleteBrowserFace, type BrowserFace } from '@/lib/new-face';
import { openFolder, openNewFace, openStock } from '@/lib/open';
import { fetchCatalogue, previewSources, type StockFace } from '@/lib/stock';

import { ArchiveImage } from './archive-image';
import { FileArrowUp, FolderOpen, Plus, Storefront, TextAa, Trash } from './icons';
import { Hint, IslandButton } from './island';
import { Button } from './primitives/button';
import { Input } from './primitives/input';
import { Popover, PopoverContent, PopoverTrigger } from './primitives/popover';
import { cn } from './primitives/utils';
import { canOpenFolder, openBinFile, pickFolder } from './open-files';
import { viewer } from './viewer';

const PREVIEW = 'h-10 w-[26px] flex-none rounded-[3px] bg-black object-cover';

const LIST_ROW =
  'flex min-w-0 flex-1 items-baseline gap-3 rounded-[10px] px-2 py-1.5 text-left text-[13px] hover:bg-accent';

/** The stock face picker: an id, a face of the stock catalogue, or a face kept in this browser. */
export function StockPicker({ children }: { readonly children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [faces, setFaces] = useState<StockFace[] | string | undefined>(undefined);
  const [kept, setKept] = useState<BrowserFace[] | string | undefined>(undefined);
  const listKept = () => browserFaces().then(setKept, (e: unknown) => setKept(errorMessage(e)));
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void listKept();
    if (next && !Array.isArray(faces)) {
      setFaces(undefined);
      fetchCatalogue().then(setFaces, (e: unknown) => setFaces(errorMessage(e)));
    }
  };
  const pick = (id: number, name?: string) => {
    setOpen(false);
    void openStock(viewer, id, name);
  };
  const pickBrowserFace = (folder: FileSystemDirectoryHandle) => {
    setOpen(false);
    void openFolder(viewer, folder);
  };
  const q = query.trim().toLowerCase();
  const shown = Array.isArray(faces)
    ? faces.filter((f) => !q || f.id.includes(q) || f.name.toLowerCase().includes(q))
    : [];
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const exact = /^\d{1,5}$/.test(q)
              ? Number(q)
              : shown[0]
                ? Number(shown[0].id)
                : undefined;
            if (exact !== undefined) pick(exact, shown.find((f) => Number(f.id) === exact)?.name);
          }}
        >
          <Input
            placeholder="Stock face id or name"
            aria-label="Stock face id or name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        <BrowserFacesSection
          faces={kept}
          onPick={pickBrowserFace}
          onDelete={(folder) =>
            void deleteBrowserFace(folder).then(listKept, (e: unknown) => setKept(errorMessage(e)))
          }
        />
        <ul className="mt-1.5 max-h-80 overflow-y-auto" aria-label="Stock faces">
          {faces === undefined ? (
            <li className="px-2 py-2 text-[13px] text-muted-foreground">Loading the catalogue…</li>
          ) : typeof faces === 'string' ? (
            <li className="px-2 py-2 text-[13px] text-destructive">{faces}</li>
          ) : (
            shown.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className={cn(LIST_ROW, 'w-full items-center')}
                  onClick={() => pick(Number(f.id), f.name)}
                >
                  <ArchiveImage sources={previewSources(Number(f.id))} className={PREVIEW} />
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {f.id}
                  </span>
                  <span className="truncate">{f.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function BrowserFaceRow({
  face: { folder, project },
  onPick,
  onDelete,
}: {
  readonly face: BrowserFace;
  readonly onPick: () => void;
  readonly onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (confirming)
    return (
      <li className="flex items-center gap-1 px-2 py-0.5">
        <span className="min-w-0 flex-1 truncate text-[13px]">Delete {project.name}?</span>
        <Button size="xs" variant="destructive" onClick={onDelete}>
          Delete
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setConfirming(false)}>
          Cancel
        </Button>
      </li>
    );
  return (
    <li className="flex items-center gap-1">
      <button type="button" className={LIST_ROW} onClick={onPick}>
        <span className="truncate">{project.name}</span>
        <span className="font-mono text-[11px] text-muted-foreground">{folder.name}</span>
      </button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={`Delete ${project.name}`}
        onClick={() => setConfirming(true)}
      >
        <Trash />
      </Button>
    </li>
  );
}

/** The faces kept in this browser, to open again or delete; nothing while there are none. */
function BrowserFacesSection({
  faces,
  onPick,
  onDelete,
}: {
  readonly faces: readonly BrowserFace[] | string | undefined;
  readonly onPick: (folder: FileSystemDirectoryHandle) => void;
  readonly onDelete: (folder: FileSystemDirectoryHandle) => void;
}) {
  if (typeof faces === 'string')
    return <p className="px-2 py-2 text-[13px] text-destructive">{faces}</p>;
  if (!faces?.length) return null;
  return (
    <section className="mt-1.5 border-b pb-1.5">
      <h2 className="px-2 py-1 text-[11px] font-medium text-muted-foreground">In this browser</h2>
      <ul aria-label="Faces in this browser" className="max-h-40 overflow-y-auto">
        {faces.map((face) => (
          <BrowserFaceRow
            key={face.folder.name}
            face={face}
            onPick={() => onPick(face.folder)}
            onDelete={() => onDelete(face.folder)}
          />
        ))}
      </ul>
    </section>
  );
}

/** The ways to open a face: a new one, a folder, a `.bin`, or a stock face or one kept in this browser. */
export function OpenButtons({ labels = false }: { readonly labels?: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Hint label="Start a blank face, kept in this browser" side="bottom">
        <IslandButton onClick={() => void openNewFace(viewer)} aria-label="New face">
          <Plus />
          {labels ? 'New face' : null}
        </IslandButton>
      </Hint>
      <Hint
        label={canOpenFolder ? 'Open a project folder' : 'Folders need Chrome or Edge'}
        side="bottom"
      >
        <IslandButton
          disabled={!canOpenFolder}
          onClick={() => void pickFolder()}
          aria-label="Open folder"
        >
          <FolderOpen />
          {labels ? 'Project folder' : null}
        </IslandButton>
      </Hint>
      <Hint label="Open a .bin" side="bottom">
        <IslandButton onClick={() => file.current?.click()} aria-label="Open .bin">
          <FileArrowUp />
          {labels ? '.bin file' : null}
        </IslandButton>
      </Hint>
      <input
        ref={file}
        type="file"
        accept=".bin"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openBinFile(f);
          e.target.value = '';
        }}
      />
      <StockPicker>
        <IslandButton aria-label="Open stock face">
          <Storefront />
          {labels ? 'Stock face' : null}
        </IslandButton>
      </StockPicker>
    </>
  );
}

export function FontPackButton() {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <IslandButton onClick={() => file.current?.click()} className="text-warning">
        <TextAa />
        Load font pack
      </IslandButton>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            readFontPack(f).then(
              (pack) => viewer.getState().setFonts(pack),
              (err: unknown) => {
                const { fail, request } = viewer.getState();
                fail(request, [`${f.name}: ${errorMessage(err)}`]);
              }
            );
        }}
      />
    </>
  );
}
