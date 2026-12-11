import { picturesOf } from '@fit3/project';
import type { Area } from '@fit3/render';
import { useState, type KeyboardEvent } from 'react';

import { boxSize } from '@/lib/layers';
import { scaledLength, selectionBox, sizedBox, type TextFont } from '@/lib/resize';
import { boundFonts } from '@/lib/text-styles';

import { listShownIn } from './editing';
import { LinkSimple } from './icons';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './primitives/select';
import { Toggle } from './primitives/toggle';
import { canResizeIn, resizeSelected, setResampling, setSelectedFont } from './resizing';
import { useViewer } from './viewer';

type Boxes = readonly (Area | null)[];

const MAX_SIDE = 4096;

const isSide = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE;

/** A width or height typed in: committed on Enter or on leaving the field, reset on Escape. */
function SideField({
  label,
  value,
  onCommit,
}: {
  readonly label: 'W' | 'H';
  readonly value: number;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const typed = Number(draft);
    if (isSide(typed) && typed !== value) onCommit(typed);
    else setDraft(String(value));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') setDraft(String(value));
  };
  const id = `element-${label.toLowerCase()}`;
  return (
    <div className="flex flex-1 items-center gap-2">
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        inputMode="numeric"
        className="h-8 font-mono tabular-nums max-md:h-10"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

const fontKey = ({ selector, size, binding }: TextFont) => `${selector}/${size}/${binding ?? ''}`;

/** The ROM font of the selected text, among those the face binds. */
function FontField({ font }: { readonly font: TextFont }) {
  const face = useViewer((s) => s.loaded?.face);
  const fonts = face ? boundFonts(face) : [];
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="element-font" className="w-12 text-muted-foreground">
        Size
      </Label>
      <Select
        value={fontKey(font)}
        onValueChange={(key) => {
          const picked = fonts.find((bound) => fontKey(bound.font) === key);
          if (picked) setSelectedFont(picked.font);
        }}
      >
        <SelectTrigger id="element-font" className="h-8 flex-1 max-md:h-10">
          <SelectValue placeholder={`${font.size} px`} />
        </SelectTrigger>
        <SelectContent>
          {fonts.map((bound) => (
            <SelectItem key={fontKey(bound.font)} value={fontKey(bound.font)}>
              {bound.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** How resized pictures are resampled. */
function ResamplingField() {
  const resampling = useViewer((s) => s.view.resampling);
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="element-resampling" className="w-12 text-muted-foreground">
        Resize
      </Label>
      <Select
        value={resampling}
        onValueChange={(value) => setResampling(value === 'sharp' ? 'sharp' : 'smooth')}
      >
        <SelectTrigger id="element-resampling" className="h-8 flex-1 max-md:h-10">
          <SelectValue placeholder="Auto: sharp for pixel art" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="sharp">Sharp pixels</SelectItem>
          <SelectItem value="smooth">Smooth</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * The size of the selected element or group, drawn in `boxes`: W and H with an aspect lock, how
 * pictures are resampled, and a text's font size. Each change is one resize.
 */
export function ResizeFields({ boxes }: { readonly boxes: Boxes }) {
  const resizable = useViewer(canResizeIn);
  const selected = useViewer((s) => s.view.selected);
  const transform = useViewer((s) => s.view.transform);
  const list = useViewer(listShownIn);
  const elements = useViewer((s) => s.loaded?.project?.[list]) ?? [];
  const [locked, setLocked] = useState(true);
  const from = selectionBox(boxes, selected);
  if (!resizable || !from) return null;
  const shown = boxSize(transform?.to ?? from);
  const before = boxSize(from);
  const members = selected.flatMap((index) => elements[index] ?? []);
  const [sole] = members;
  const hasPictures = members.some((element) => picturesOf(element).length > 0);
  const resizeTo = (width: number, height: number) =>
    void resizeSelected(boxes, { from, to: sizedBox(from, width, height) });
  return (
    <div className="grid gap-2 px-3 pb-3">
      <div className="flex items-center gap-3">
        <SideField
          key={`w ${shown.width}`}
          label="W"
          value={shown.width}
          onCommit={(width) =>
            resizeTo(
              width,
              locked ? scaledLength(before.height, width / before.width) : before.height
            )
          }
        />
        <Toggle
          aria-label="Keep aspect ratio"
          size="sm"
          pressed={locked}
          onPressedChange={setLocked}
        >
          <LinkSimple />
        </Toggle>
        <SideField
          key={`h ${shown.height}`}
          label="H"
          value={shown.height}
          onCommit={(height) =>
            resizeTo(
              locked ? scaledLength(before.width, height / before.height) : before.width,
              height
            )
          }
        />
      </div>
      {hasPictures ? <ResamplingField /> : null}
      {members.length === 1 && sole?.kind === 'text' ? <FontField font={sole.font} /> : null}
    </div>
  );
}
