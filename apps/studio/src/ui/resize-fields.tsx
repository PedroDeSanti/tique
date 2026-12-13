import { fontFamily, MAX_PNG, picturesOf } from '@fit3/project';
import type { Area } from '@fit3/render';
import { useState, type KeyboardEvent } from 'react';

import { boxSize } from '@/lib/layers';
import {
  familySizes,
  fontOfFamily,
  scaledLength,
  selectionBox,
  sizedBox,
  steppedFont,
  type TextFont,
} from '@/lib/resize';
import type { Resampling } from '@/lib/resample';
import { textFonts, type BoundFont } from '@/lib/text-styles';

import { listShownIn } from './editing';
import { LinkSimple } from './icons';
import { Button } from './primitives/button';
import { Input } from './primitives/input';
import { Label } from './primitives/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './primitives/select';
import { Toggle } from './primitives/toggle';
import { canResizeIn, resizeSelected, setResampling, setSelectedFont } from './resizing';
import { useViewer } from './viewer';

type Boxes = readonly (Area | null)[];

const RESAMPLINGS: readonly Resampling[] = ['auto', 'sharp', 'smooth'];

const isResampling = (value: string): value is Resampling => RESAMPLINGS.some((r) => r === value);

/** A width or height typed in: committed on Enter or on leaving the field, reset on Escape. */
function SideField({
  label,
  value,
  max,
  onCommit,
}: {
  readonly label: 'W' | 'H';
  readonly value: number;
  readonly max: number;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const typed = Number(draft);
    const isSide = Number.isInteger(typed) && typed >= 1 && typed <= max;
    if (isSide && typed !== value) onCommit(typed);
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

/** A button that steps the selected text's font one size up or down its family, when there is one. */
function FontStep({
  fonts,
  font,
  step,
}: {
  readonly fonts: readonly BoundFont[];
  readonly font: TextFont;
  readonly step: 1 | -1;
}) {
  const next = steppedFont(fonts, font, step);
  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label={step > 0 ? 'Larger font' : 'Smaller font'}
      disabled={!next}
      onClick={() => {
        if (next) void setSelectedFont(next);
      }}
      className="font-mono max-md:size-10"
    >
      {step > 0 ? 'A+' : 'A−'}
    </Button>
  );
}

/**
 * The ROM font of the selected text, among those the face binds: its family, then its size in that
 * family, with buttons to step the size.
 */
function FontField({ font }: { readonly font: TextFont }) {
  const face = useViewer((s) => s.loaded?.face);
  const fonts = face ? textFonts(face) : [];
  const family = fontFamily(font.selector);
  const families = [...new Set(fonts.map((bound) => fontFamily(bound.font.selector)))];
  const sizes = familySizes(fonts, family);
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <Label htmlFor="element-font-family" className="w-12 text-muted-foreground">
          Font
        </Label>
        <Select
          value={family}
          onValueChange={(picked) => {
            const next = fontOfFamily(fonts, picked, font.size);
            if (next) void setSelectedFont(next);
          }}
        >
          <SelectTrigger id="element-font-family" className="h-8 flex-1 max-md:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {families.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor="element-font" className="w-12 text-muted-foreground">
          Size
        </Label>
        <Select
          value={fontKey(font)}
          onValueChange={(key) => {
            const picked = sizes.find((bound) => fontKey(bound.font) === key);
            if (picked) void setSelectedFont(picked.font);
          }}
        >
          <SelectTrigger id="element-font" className="h-8 flex-1 max-md:h-10">
            <SelectValue placeholder={`${font.size} px`} />
          </SelectTrigger>
          <SelectContent>
            {sizes.map((bound) => (
              <SelectItem key={fontKey(bound.font)} value={fontKey(bound.font)}>
                {bound.font.size} px
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FontStep fonts={fonts} font={font} step={-1} />
        <FontStep fonts={fonts} font={font} step={1} />
      </div>
    </div>
  );
}

function ResamplingField() {
  const resampling = useViewer((s) => s.view.resampling);
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="element-resampling" className="w-12 text-muted-foreground">
        Resize
      </Label>
      <Select
        value={resampling}
        onValueChange={(value) => {
          if (isResampling(value)) setResampling(value);
        }}
      >
        <SelectTrigger id="element-resampling" className="h-8 flex-1 max-md:h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">Auto: sharp for pixel art</SelectItem>
          <SelectItem value="sharp">Sharp pixels</SelectItem>
          <SelectItem value="smooth">Smooth</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * The size of the selected element or group, drawn in `boxes`: W and H with an aspect lock, and how
 * pictures are resampled; a lone text's size is its font instead. Each change is one edit.
 */
export function ResizeFields({ boxes }: { readonly boxes: Boxes }) {
  const resizable = useViewer(canResizeIn);
  const editable = useViewer((s) => s.loaded?.source.kind === 'project');
  const selected = useViewer((s) => s.view.selected);
  const transform = useViewer((s) => s.view.transform);
  const list = useViewer(listShownIn);
  const elements = useViewer((s) => s.loaded?.project?.[list]) ?? [];
  const [locked, setLocked] = useState(true);
  const from = selectionBox(boxes, selected);
  const members = selected.flatMap((index) => elements[index] ?? []);
  const [sole] = members;
  if (editable && members.length === 1 && sole?.kind === 'text')
    return (
      <div className="px-3 pb-3">
        <FontField font={sole.font} />
      </div>
    );
  if (!resizable || !from) return null;
  const shown = boxSize(transform?.to ?? from);
  const before = boxSize(from);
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
          max={MAX_PNG.width}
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
          max={MAX_PNG.height}
          onCommit={(height) =>
            resizeTo(
              locked ? scaledLength(before.width, height / before.height) : before.width,
              height
            )
          }
        />
      </div>
      {hasPictures ? <ResamplingField /> : null}
    </div>
  );
}
