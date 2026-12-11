import { useState } from 'react';

/**
 * A picture from the first of `sources` that loads, fetched only once it nears the screen; nothing
 * when none does, so a picture the archive does not have yet leaves no broken image.
 * It is decorative: the name beside it says what it is.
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
  const [failed, setFailed] = useState(0);
  const source = sources[failed];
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
      onError={() => setFailed(failed + 1)}
    />
  );
}
