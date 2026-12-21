// galleryMore.ts — "Load more" paging for the H3 galleries and the video picker: the first
// page, then one more page per click, so a 400-clip gallery does not have to load all at once.
// The page size is the user's own setting (Settings > Output > Gallery — items per load).
// Port of the node's web/shared/gallery_more.js.
import { C } from "../identity";
import { el } from "./ui";

const ROUTE_CAP = 300; // the list routes refuse more than this in one request

/** Rows per page: state.galleryPageSize, 10–300, default 50. */
export function galleryPageSize(state: { galleryPageSize?: number } | null | undefined): number {
  const n = Math.round(Number(state?.galleryPageSize));
  return Number.isFinite(n) ? Math.min(ROUTE_CAP, Math.max(10, n)) : 50;
}

/**
 * The first `want` rows of a list route.
 * @param fetchPage  (offset, limit) => Promise<{ [key]: row[], total }>
 */
export async function fetchFirst<T>(
  fetchPage: (offset: number, limit: number) => Promise<Record<string, any>>,
  key: string,
  want: number,
): Promise<{ rows: T[]; total: number }> {
  const rows: T[] = [];
  let total = 0;
  while (rows.length < want) {
    const d = await fetchPage(rows.length, Math.min(ROUTE_CAP, want - rows.length));
    const page: T[] = d[key] || [];
    total = Number(d.total) || 0;
    rows.push(...page);
    if (!page.length || rows.length >= total) break;
  }
  return { rows, total };
}

/** `list` plus the rows of `more` it does not already hold (same subfolder + filename). */
export function mergeUnique<T extends { subfolder?: string; filename: string }>(list: T[], more: T[]): T[] {
  const keyOf = (v: T) => `${v.subfolder || ""}|${v.filename}`;
  const seen = new Set(list.map(keyOf));
  return list.concat(more.filter((v) => !seen.has(keyOf(v))));
}

/** The centered "Load more" button that sits at the end of a gallery grid, with "Load All" beside it. (node v1.98.7) */
export function loadMoreButton(onClick: () => Promise<void>, onAll?: () => Promise<void>): HTMLElement {
  const make = (label: string, run: () => Promise<void>) => {
    const b = el("button", {
      type: "button", text: label,
      style: {
        cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "8px 28px", borderRadius: "6px",
        background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
      },
    }) as HTMLButtonElement;
    b.addEventListener("click", async () => {
      b.disabled = true; b.textContent = "Loading…";
      try { await run(); } finally { b.disabled = false; b.textContent = label; }
    });
    return b;
  };
  return el("div", { style: { gridColumn: "1 / -1", justifySelf: "center", display: "flex", gap: "8px", margin: "8px 0" } },
    [make("Load more", onClick), ...(onAll ? [make("Load All", onAll)] : [])]);
}
