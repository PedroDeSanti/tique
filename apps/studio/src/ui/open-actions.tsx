import { errorMessage } from '@fit3/format';
import { useRef, useState } from 'react';

import { readFontPack } from '@/lib/fontpack';
import { openNewFace, openStock } from '@/lib/open';
import { fetchCatalogue, type StockFace } from '@/lib/stock';

import { FileArrowUp, FolderOpen, Plus, Storefront, TextAa } from './icons';
import { Hint, IslandButton } from './island';
import { Input } from './primitives/input';
import { Popover, PopoverContent, PopoverTrigger } from './primitives/popover';
import { canOpenFolder, openBinFile, pickFolder } from './open-files';
import { viewer } from './viewer';

/** The stock face picker: an id, or a face of the stock catalogue. */
export function StockPicker({ children }: { readonly children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [faces, setFaces] = useState<StockFace[] | string | undefined>(undefined);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && !Array.isArray(faces)) {
      setFaces(undefined);
      fetchCatalogue().then(setFaces, (e: unknown) => setFaces(errorMessage(e)));
    }
  };
  const pick = (id: number, name?: string) => {
    setOpen(false);
    void openStock(viewer, id, name);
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
                  className="flex w-full items-baseline gap-3 rounded-[10px] px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                  onClick={() => pick(Number(f.id), f.name)}
                >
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

/** The ways to open a face: a new one, a folder, a `.bin` or a stock face. */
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
