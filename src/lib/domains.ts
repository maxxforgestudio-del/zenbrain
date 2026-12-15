export const DOMAINS = [
  { id: "01-Studio", label: "Studio", hue: "#FF9ACB" },
  { id: "02-Clients", label: "Clients", hue: "#C8A2FF" },
  { id: "03-Creative", label: "Creative", hue: "#FF6FB5" },
  { id: "04-Gear", label: "Gear", hue: "#FFC1A6" },
  { id: "05-Personal", label: "Personal", hue: "#A8D8FF" },
  { id: "06-AI-Notes", label: "AI Notes", hue: "#E9B8FF" },
] as const;

export type DomainId = (typeof DOMAINS)[number]["id"];
export const isDomain = (d: string): d is DomainId => DOMAINS.some((x) => x.id === d);

export type NoteSummary = {
  id: string; // relative path without .md, e.g. "01-Studio/Q1 Release Roadmap"
  title: string;
  domain: DomainId;
  tags: string[];
  updated: string | null;
  links: string[]; // resolved outgoing note ids
  backlinks: string[];
  weight: number; // 0..1 – link count + recency
  excerpt: string;
};

export type Note = NoteSummary & { body: string; frontmatter: Record<string, unknown> };

export type Edge = { source: string; target: string; kind: "link" | "tag" };
export type Graph = { notes: NoteSummary[]; edges: Edge[] };
