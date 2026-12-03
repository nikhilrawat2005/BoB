import type { ReelWebEdge, ReelWebJob, ReelWebNode } from './api';

export const RW_DYNAMIC_PALETTE = [
  '#00f2fe',
  '#10b981',
  '#a855f7',
  '#f59e0b',
  '#38bdf8',
  '#ec4899',
  '#f43f5e',
  '#14b8a6',
  '#84cc16',
  '#f97316',
  '#818cf8',
  '#22d3ee',
];

export const RW_DOMAIN_COLORS: Record<string, string> = {
  frontend: '#00f2fe',
  backend: '#10b981',
  'ai-ml': '#a855f7',
  'ai-agents': '#a855f7',
  devops: '#f59e0b',
  mobile: '#38bdf8',
  'design-ui': '#ec4899',
  security: '#f43f5e',
  tools: '#14b8a6',
  resume: '#f59e0b',
  books: '#84cc16',
};

export function getDomainColor(domain?: string): string {
  const key = String(domain || 'general').toLowerCase();
  if (RW_DOMAIN_COLORS[key]) return RW_DOMAIN_COLORS[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
  }
  return RW_DYNAMIC_PALETTE[Math.abs(hash) % RW_DYNAMIC_PALETTE.length];
}

export function formatDomainLabel(domain?: string): string {
  const clean = String(domain || 'general').trim();
  if (!clean) return 'General';
  return clean
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function isNodeHub(node?: Partial<ReelWebNode> | null): boolean {
  return Boolean(node?.isDomainHub || node?.isHub);
}

export const ACTIVE_REEL_JOB_STATUSES = new Set([
  'queued',
  'booting',
  'downloading',
  'transcribing',
  'reading_frames',
  'cleaning_media',
  'enriching',
  'merging',
]);

export const WORKING_REEL_JOB_STATUSES = new Set([
  'booting',
  'downloading',
  'transcribing',
  'reading_frames',
  'cleaning_media',
  'enriching',
  'merging',
]);

export const RW_JOB_STAGES = [
  { key: 'queued', label: 'Queue', statuses: ['queued', 'booting'] },
  { key: 'downloading', label: 'Download', statuses: ['downloading'] },
  { key: 'transcribing', label: 'Voice', statuses: ['transcribing'] },
  { key: 'reading_frames', label: 'Frames', statuses: ['reading_frames', 'cleaning_media'] },
  { key: 'enriching', label: 'Research', statuses: ['enriching'] },
  { key: 'merging', label: 'Mind Map', statuses: ['merging', 'done'] },
];

export function stageIndexForStatus(status?: string): number {
  if (status === 'done') return 6;
  for (let i = 0; i < RW_JOB_STAGES.length; i++) {
    if (RW_JOB_STAGES[i].statuses.includes(status || '')) return i;
  }
  return 0;
}

export function formatElapsedLabel(createdAt?: string, updatedAt?: string, isFinished = false): string {
  if (!createdAt) return '';
  const start = new Date(createdAt).getTime();
  const end = isFinished && updatedAt ? new Date(updatedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '';
  const sec = Math.max(0, Math.round((end - start) / 1000));
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

export function jobDisplayTitle(job: ReelWebJob): string {
  return job.title || job.shortcode || job.url || 'Reel Job';
}

export function nodeMatchesFilter(
  node: ReelWebNode,
  filterDomain: string,
  searchTerm: string
): boolean {
  const dom = String(node.domain || 'general').toLowerCase();
  if (filterDomain !== 'all' && dom !== filterDomain) return false;
  const q = searchTerm.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    node.label,
    node.domain,
    ...(node.aliases || []),
    ...(node.keyConcepts || []),
    ...(node.resources || []).map((r) => `${r.title || ''} ${r.url || ''}`),
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

export type PositionedNode = ReelWebNode & {
  x: number;
  y: number;
  radius: number;
  hub: boolean;
  color: string;
};

/**
 * Deterministic force-directed spatial layout for SVG cosmic map rendering.
 * Separates domain hubs and clusters connected child nodes without continuous CPU loop.
 */
export function computeCosmicGraphLayout(
  nodes: ReelWebNode[],
  edges: ReelWebEdge[],
  prevPositions?: Map<string, { x: number; y: number }>
): { nodes: PositionedNode[]; edges: ReelWebEdge[] } {
  const count = Math.max(1, nodes.length);
  const simNodes = nodes.map((n, idx) => {
    const old = prevPositions?.get(n.id);
    const hub = isNodeHub(n);
    const angle = (idx / count) * Math.PI * 2;
    const spread = count <= 3 ? 110 : 120 + (idx % 5) * 44;
    const baseR = hub ? 21 : 13.5;
    const radius = Math.min(31, Math.max(13, baseR + Math.sqrt(n.reelCount || 1) * 3.2));
    return {
      ...n,
      hub,
      color: getDomainColor(n.domain),
      x: old ? old.x : Math.cos(angle) * spread,
      y: old ? old.y : Math.sin(angle) * spread,
      vx: 0,
      vy: 0,
      radius,
    };
  });

  const nodeSet = new Set(simNodes.map((n) => n.id));
  const seenPairs = new Set<string>();
  const dedupedEdges = (edges || []).filter((e) => {
    if (!nodeSet.has(e.fromNodeId) || !nodeSet.has(e.toNodeId) || e.fromNodeId === e.toNodeId) {
      return false;
    }
    const key = [e.fromNodeId, e.toNodeId].sort().join('::');
    if (seenPairs.has(key)) return false;
    seenPairs.add(key);
    return true;
  });

  const nodeMap = new Map(simNodes.map((n) => [n.id, n]));
  const iterations = simNodes.length > 0 ? 85 : 0;

  for (let step = 0; step < iterations; step++) {
    const cooling = Math.max(0.15, 1 - step / iterations);

    for (let i = 0; i < simNodes.length; i++) {
      const a = simNodes[i];
      for (let j = i + 1; j < simNodes.length; j++) {
        const b = simNodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 0.01;
        if (distSq > 700000) continue;
        const dist = Math.sqrt(distSq);
        const minDist = a.radius + b.radius + 54;
        const repulse = ((13500 / distSq) + (dist < minDist ? (minDist - dist) * 0.16 : 0)) * cooling;
        const fx = (dx / dist) * repulse;
        const fy = (dy / dist) * repulse;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    for (const e of dedupedEdges) {
      const a = nodeMap.get(e.fromNodeId);
      const b = nodeMap.get(e.toNodeId);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = e.relation === 'part_of' ? 145 : 185;
      const force = (dist - targetLen) * 0.032 * cooling;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    for (const n of simNodes) {
      n.vx += -n.x * 0.005 * cooling;
      n.vy += -n.y * 0.005 * cooling;
      n.vx *= 0.82;
      n.vy *= 0.82;
      n.x += n.vx;
      n.y += n.vy;
    }
  }

  return {
    nodes: simNodes.map(({ vx: _vx, vy: _vy, ...rest }) => rest),
    edges: dedupedEdges,
  };
}

export type StarSpec = {
  id: number;
  rx: number;
  ry: number;
  r: number;
  opacity: number;
  tint: string;
  sparkle: boolean;
};

export function generateStarfield(count = 72): StarSpec[] {
  const stars: StarSpec[] = [];
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < count; i++) {
    const bright = i < 8;
    stars.push({
      id: i,
      rx: nextRand(),
      ry: nextRand(),
      r: bright ? 1.5 + nextRand() * 0.8 : 0.55 + nextRand() * 0.9,
      opacity: bright ? 0.65 + nextRand() * 0.35 : 0.18 + nextRand() * 0.45,
      tint: i % 5 === 0 ? '#bae6fd' : '#ffffff',
      sparkle: bright,
    });
  }
  return stars;
}
