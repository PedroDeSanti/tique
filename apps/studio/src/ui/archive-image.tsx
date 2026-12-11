import { useState } from 'react';

/**
 * A picture from the first of `sources` that loads, fetched only once it nears the screen; nothing
 * when none does, so no broken image shows. It is decorative: the name beside it says what it is.
 */
export function ArchiveImage({
  sources,
  className,
  style,
}: {
  readonly sources: readonly string[];
  readonly className?: string;
  readonly style?: React.CSSProperties;
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const source = sources.find((candidate) => !failed.has(candidate));
  if (source === undefined) return null;
  return (
    <img
      src={source}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className={className}
      style={style}
      onError={() => setFailed(new Set([...failed, source]))}
    />
  );
}
