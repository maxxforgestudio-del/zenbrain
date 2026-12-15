import { DOMAINS, type Graph } from "./domains";

export type Vec3 = [number, number, number];
export type Layout = {
  islands: Record<string, { pos: Vec3; radius: number }>;
  lanterns: Record<string, Vec3>;
};

const RING = 12;

/** Deterministic placement: islands on a pentagon, lanterns on a ring above each island. */
export function computeLayout(graph: Graph): Layout {
  const islands: Layout["islands"] = {};
  DOMAINS.forEach((d, i) => {
    const a = (i / DOMAINS.length) * Math.PI * 2 - Math.PI / 2;
    const count = graph.notes.filter((n) => n.domain === d.id).length;
    islands[d.id] = { pos: [Math.cos(a) * RING, Math.sin(i * 1.7) * 1.6, Math.sin(a) * RING], radius: 2.6 + Math.min(2.2, count * 0.25) };
  });
  const lanterns: Layout["lanterns"] = {};
  for (const d of DOMAINS) {
    const notes = graph.notes.filter((n) => n.domain === d.id).sort((a, b) => a.id.localeCompare(b.id));
    const { pos, radius } = islands[d.id];
    notes.forEach((n, i) => {
      const a = (i / Math.max(1, notes.length)) * Math.PI * 2 + 0.6;
      const r = notes.length === 1 ? 0 : radius * 0.62;
      lanterns[n.id] = [pos[0] + Math.cos(a) * r, pos[1] + 1.5 + n.weight * 1.4 + (i % 2) * 0.35, pos[2] + Math.sin(a) * r];
    });
  }
  return { islands, lanterns };
}
