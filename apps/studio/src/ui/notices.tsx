import { AddMenu } from './add-menu';
import { canAddOrRemoveIn } from './editing';
import { Info, WarningCircle, Watch, X } from './icons';
import { Island, IslandButton } from './island';
import { OpenButtons } from './open-actions';
import { canOpenFolder } from './open-files';
import { useViewer, viewer } from './viewer';

/** What the stage shows before a face is open. */
export function EmptyStage() {
  return (
    <div className="flex max-w-sm flex-col items-center gap-5 text-center">
      <div className="grid size-14 place-items-center rounded-[18px] bg-card shadow-island">
        <Watch className="size-6 text-muted-foreground" />
      </div>
      <div className="grid gap-1.5">
        <h1 className="text-lg font-semibold">Open a watch face</h1>
        <p className="text-[13px] text-balance text-muted-foreground">
          A new face kept in this browser, a project folder (
          {canOpenFolder ? 'live-reloads when its files change' : 'Chrome or Edge only'}), a{' '}
          <span className="font-mono">.bin</span>, or a stock face from Samsung’s catalogue. You can
          also drop a folder or a <span className="font-mono">.bin</span> here.
        </p>
      </div>
      <Island className="flex-wrap justify-center">
        <OpenButtons labels />
      </Island>
    </div>
  );
}

/** Why the last open or rebuild failed: a banner over the last good face, or the reasons. */
export function ProblemNotice() {
  const loaded = useViewer((s) => s.loaded);
  const problems = useViewer((s) => s.problems);
  if (problems.length === 0) return null;
  if (loaded)
    return (
      <div
        role="alert"
        className="absolute top-4 left-1/2 z-20 flex w-max max-w-[min(26rem,calc(100vw-24px))] -translate-x-1/2 max-md:top-32 items-start gap-2 rounded-[14px] bg-card px-3 py-2.5 text-[13px] shadow-island"
      >
        <WarningCircle className="mt-0.5 size-4 flex-none text-destructive" />
        <span className="line-clamp-4 first-letter:uppercase">
          <span className="font-medium">{problems[0]}</span>{' '}
          <span className="text-muted-foreground">Showing the last good face. See Validation.</span>
        </span>
      </div>
    );
  return (
    <div
      role="alert"
      className="absolute bottom-6 left-1/2 w-max max-w-[min(32rem,calc(100vw-24px))] -translate-x-1/2 rounded-[14px] bg-card px-4 py-3 text-[13px] break-words shadow-island"
    >
      {problems.slice(0, 6).map((p) => (
        <p key={p} className="text-destructive">
          {p}
        </p>
      ))}
    </div>
  );
}

/** Over a face that is only its background: what can be added to it, and the menu that adds it. */
export function EmptyFaceHint() {
  const canAdd = useViewer(canAddOrRemoveIn);
  const bare = useViewer((s) => (s.loaded?.project?.style.length ?? 0) <= 1);
  if (!canAdd || !bare) return null;
  return (
    <Island className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex-col gap-2 px-4 py-3">
      <p className="text-[13px] text-muted-foreground">Add time, date, battery…</p>
      <AddMenu labelled />
    </Island>
  );
}

/** What the last edit changed on its own, such as a picture scaled to fit, until it is dismissed. */
export function EditNotice() {
  const notices = useViewer((s) => s.notices);
  if (notices.length === 0) return null;
  return (
    <output className="absolute bottom-24 left-1/2 max-md:bottom-36 z-20 flex w-max max-w-[min(28rem,calc(100vw-24px))] -translate-x-1/2 items-start gap-2 rounded-[14px] bg-card py-1.5 pr-1.5 pl-3 text-[13px] shadow-island">
      <Info className="mt-1.5 size-4 flex-none text-muted-foreground" />
      <span className="grid gap-0.5 py-1">
        {notices.map((notice) => (
          <span key={notice}>{notice}</span>
        ))}
      </span>
      <IslandButton
        aria-label="Dismiss"
        className="h-7 min-w-7"
        onClick={() => viewer.getState().notify([])}
      >
        <X />
      </IslandButton>
    </output>
  );
}
