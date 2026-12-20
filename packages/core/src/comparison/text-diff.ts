import type { TextDiffLine } from "@traceback/shared";

/**
 * Line-based diff (longest common subsequence). Returns null when the
 * differing region is too large to diff within `maxCells` comparisons.
 * Long runs of unchanged lines are collapsed into `skip` entries.
 */
export function diffLines(
  before: string,
  after: string,
  { maxCells = 2_000_000, context = 3 } = {},
): TextDiffLine[] | null {
  const a = before.split("\n");
  const b = after.split("\n");

  // Trim the common prefix and suffix; only the middle needs the LCS table.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if ((midA.length + 1) * (midB.length + 1) > maxCells) return null;

  // lcs[i][j] = length of the LCS of midA[i..] and midB[j..]
  const width = midB.length + 1;
  const lcs = new Uint32Array((midA.length + 1) * width);
  for (let i = midA.length - 1; i >= 0; i--) {
    for (let j = midB.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        midA[i] === midB[j]
          ? lcs[(i + 1) * width + j + 1]! + 1
          : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
    }
  }

  const lines: TextDiffLine[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  let i = 0;
  let j = 0;
  while (i < midA.length || j < midB.length) {
    if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
      lines.push({ kind: "same", text: midA[i]! });
      i++;
      j++;
    } else if (
      i < midA.length &&
      (j >= midB.length || lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!)
    ) {
      // Removals come before additions, as in a unified diff.
      lines.push({ kind: "removed", text: midA[i]! });
      i++;
    } else {
      lines.push({ kind: "added", text: midB[j]! });
      j++;
    }
  }
  for (const text of a.slice(endA)) lines.push({ kind: "same", text });
  return collapse(lines, context);
}

function collapse(lines: TextDiffLine[], context: number): TextDiffLine[] {
  const out: TextDiffLine[] = [];
  let run: TextDiffLine[] = [];
  const flush = (atStart: boolean, atEnd: boolean) => {
    const keepHead = atStart ? 0 : context;
    const keepTail = atEnd ? 0 : context;
    if (run.length > keepHead + keepTail + 1) {
      out.push(...run.slice(0, keepHead));
      out.push({ kind: "skip", count: run.length - keepHead - keepTail });
      out.push(...run.slice(run.length - keepTail));
    } else {
      out.push(...run);
    }
    run = [];
  };
  let seenChange = false;
  for (const line of lines) {
    if (line.kind === "same") {
      run.push(line);
    } else {
      flush(!seenChange, false);
      seenChange = true;
      out.push(line);
    }
  }
  flush(!seenChange, true);
  return out;
}
