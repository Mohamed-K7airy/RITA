/**
 * Splits Markdown into stable completed blocks so only the trailing live block
 * re-renders while streaming at 60fps. Properly tracks both ``` and ~~~ fences,
 * normalizes RTL/invisible prefixes on headings, and replaces literal <br> tags
 * with a safe sentinel rendered as real line breaks inside table cells.
 */
export const BR_SENTINEL = "@@RITA_BR@@";

const INVISIBLE_PREFIX_RE = /^[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00A0\u202F]+/;
const ATX_HEADING_RE = /^(#{1,6})[\s\u00A0\u202F\u200B-\u200F]*(.+)$/;

function normalizeLine(line: string, inFence: boolean): string {
  if (inFence) return line;
  let cleaned = line.replace(INVISIBLE_PREFIX_RE, "");
  // Convert literal <br> / <br/> HTML breaks emitted inside GFM table cells
  cleaned = cleaned.replace(/<br\s*\/?>/gi, ` ${BR_SENTINEL} `);
  // Guarantee a single ASCII space after ATX heading hashes (fixes "###أكبر" or "###\u00A0...")
  const trimmed = cleaned.trim();
  const hMatch = ATX_HEADING_RE.exec(trimmed);
  if (hMatch && !trimmed.startsWith("#|") && hMatch[2] && !hMatch[2].startsWith("#")) {
    return `${hMatch[1]} ${hMatch[2].replace(INVISIBLE_PREFIX_RE, "")}`;
  }
  return cleaned;
}

export function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return [];
  const lines = markdown.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let activeFence: string | null = null;

  for (const rawLine of lines) {
    const rawTrimmed = rawLine.trim();
    const fenceMatch = /^(```|~~~)/.exec(rawTrimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!activeFence) {
        activeFence = marker;
      } else if (activeFence === marker) {
        activeFence = null;
      }
      current.push(rawLine);
      continue;
    }

    const line = normalizeLine(rawLine, Boolean(activeFence));
    const trimmed = line.trim();

    if (!activeFence && trimmed === "") {
      if (current.length > 0) {
        blocks.push(current.join("\n"));
        current = [];
      }
      continue;
    }

    // Isolate ATX headings into their own block so headings immediately followed by
    // tables/lists (without a blank line) always render as proper <h1>-<h6> elements.
    if (!activeFence && /^#{1,6}\s+/.test(trimmed)) {
      if (current.length > 0) {
        blocks.push(current.join("\n"));
        current = [];
      }
      blocks.push(trimmed);
      continue;
    }

    // Start a new block when a markdown table begins right after non-table content.
    if (!activeFence && trimmed.startsWith("|") && current.length > 0) {
      const prevTrimmed = current[current.length - 1]!.trim();
      if (!prevTrimmed.startsWith("|")) {
        blocks.push(current.join("\n"));
        current = [];
      }
    }

    current.push(line);
  }

  if (current.length > 0) {
    blocks.push(current.join("\n"));
  }

  return blocks;
}
