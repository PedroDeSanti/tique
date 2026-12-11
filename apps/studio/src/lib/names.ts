/**
 * Naming new things in a project without clashing: asset files and element ids.
 *
 * @module
 */

/** `name` without its extension. */
export function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * `name`, or `name` with `-2`, `-3`… before its extension, whichever `taken` does not hold in any
 * letter case, as macOS and Windows file systems compare names; it joins `taken`, which holds names
 * in lower case.
 */
export function claimName(taken: Set<string>, name: string): string {
  const stem = stemOf(name);
  const extension = name.slice(stem.length);
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem}-${n}${extension}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** `name` in lower case with every run of other characters than letters and digits as one `-`. */
export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)
    .join('-');
