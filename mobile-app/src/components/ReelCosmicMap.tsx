import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  RadialGradient,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import type { ReelWebEdge, ReelWebNode } from '../lib/api';
import {
  formatDomainLabel,
  generateStarfield,
  nodeMatchesFilter,
  PositionedNode,
} from '../lib/reelWebUtils';

type Props = {
  nodes: PositionedNode[];
  edges: ReelWebEdge[];
  filterDomain: string;
  searchTerm: string;
  selectedNodeId: string | null;
  focusTrigger?: { nodeId: string; ts: number } | null;
  onSelectNode: (nodeId: string | null) => void;
  onOpenNodeReader: (nodeId: string) => void;
};

type Camera = { x: number; y: number; scale: number };

const STARS = generateStarfield(72);

function wrapLabelLines(label: string): string[] {
  const words = String(label || '').trim().split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 18 && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) {
    lines[1] = lines[1].slice(0, 15) + '...';
    return lines.slice(0, 2);
  }
  return lines;
}

export default function ReelCosmicMap({
  nodes,
  edges,
  filterDomain,
  searchTerm,
  selectedNodeId,
  focusTrigger,
  onSelectNode,
  onOpenNodeReader,
}: Props) {
  const [size, setSize] = useState({ width: 340, height: 440 });
  const [layoutMeasured, setLayoutMeasured] = useState(false);
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, scale: 1 });
  const camRef = useRef<Camera>(cam);
  const sizeRef = useRef(size);
  const nodesRef = useRef(nodes);
  const selectedIdRef = useRef(selectedNodeId);
  const onSelectRef = useRef(onSelectNode);
  const onOpenReaderRef = useRef(onOpenNodeReader);
  const lastFittedRef = useRef({ count: -1, width: 0, height: 0 });

  const worldGroupRef = useRef<any>(null);
  const starsGroupRef = useRef<any>(null);

  camRef.current = cam;
  sizeRef.current = size;
  nodesRef.current = nodes;
  selectedIdRef.current = selectedNodeId;
  onSelectRef.current = onSelectNode;
  onOpenReaderRef.current = onOpenNodeReader;

  const gestureRef = useRef<{
    mode: 'pan' | 'pinch';
    hadPinch: boolean;
    startCamX: number;
    startCamY: number;
    startGsDx: number;
    startGsDy: number;
    startScale: number;
    startDist: number;
    pinchWorldX: number;
    pinchWorldY: number;
  }>({
    mode: 'pan',
    hadPinch: false,
    startCamX: 0,
    startCamY: 0,
    startGsDx: 0,
    startGsDy: 0,
    startScale: 1,
    startDist: 1,
    pinchWorldX: 0,
    pinchWorldY: 0,
  });

  const applyCameraNative = React.useCallback((next: Camera) => {
    camRef.current = next;
    const { width, height } = sizeRef.current;
    const tx = width / 2 + next.x * next.scale;
    const ty = height / 2 + next.y * next.scale;
    worldGroupRef.current?.setNativeProps?.({
      matrix: [next.scale, 0, 0, next.scale, tx, ty],
    });
    const sx = ((next.x * 0.1 * next.scale) % 36);
    const sy = ((next.y * 0.1 * next.scale) % 36);
    starsGroupRef.current?.setNativeProps?.({
      matrix: [1, 0, 0, 1, sx, sy],
    });
  }, []);

  const commitCamera = React.useCallback(
    (next: Camera) => {
      applyCameraNative(next);
      setCam(next);
    },
    [applyCameraNative]
  );

  const fitToScreen = React.useCallback(() => {
    const list = nodesRef.current;
    const { width, height } = sizeRef.current;
    if (!list.length || width <= 0 || height <= 0) {
      commitCamera({ x: 0, y: 0, scale: 1 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of list) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const gw = Math.max(180, maxX - minX + 160);
    const gh = Math.max(180, maxY - minY + 180);
    const nextScale = Math.min(1.4, Math.max(0.38, Math.min(width / gw, height / gh) * 0.85));
    commitCamera({
      scale: nextScale,
      x: -(minX + maxX) / 2,
      y: -(minY + maxY) / 2 - 12 / nextScale,
    });
  }, [commitCamera]);

  useEffect(() => {
    if (nodes.length === 0) {
      lastFittedRef.current = { count: -1, width: 0, height: 0 };
      return;
    }
    if (!layoutMeasured) return;
    const prev = lastFittedRef.current;
    const countChanged = prev.count !== nodes.length;
    const sizeChanged =
      Math.abs(prev.width - size.width) > 2 || Math.abs(prev.height - size.height) > 2;
    if (countChanged || sizeChanged) {
      lastFittedRef.current = { count: nodes.length, width: size.width, height: size.height };
      fitToScreen();
    }
  }, [layoutMeasured, nodes.length, size.width, size.height, fitToScreen]);

  useEffect(() => {
    if (!focusTrigger?.nodeId) return;
    const target = nodesRef.current.find((n) => n.id === focusTrigger.nodeId);
    if (target) {
      commitCamera({
        x: -target.x,
        y: -target.y,
        scale: Math.max(camRef.current.scale, 1.05),
      });
    }
  }, [focusTrigger, commitCamera]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt, gs) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            const dx = touches[1].pageX - touches[0].pageX;
            const dy = touches[1].pageY - touches[0].pageY;
            const dist = Math.max(12, Math.hypot(dx, dy));
            const midX = (touches[0].locationX + touches[1].locationX) / 2;
            const midY = (touches[0].locationY + touches[1].locationY) / 2;
            const { width, height } = sizeRef.current;
            const c = camRef.current;
            gestureRef.current = {
              mode: 'pinch',
              hadPinch: true,
              startCamX: c.x,
              startCamY: c.y,
              startGsDx: gs.dx,
              startGsDy: gs.dy,
              startScale: c.scale,
              startDist: dist,
              pinchWorldX: (midX - width / 2) / c.scale - c.x,
              pinchWorldY: (midY - height / 2) / c.scale - c.y,
            };
          } else {
            const c = camRef.current;
            gestureRef.current = {
              mode: 'pan',
              hadPinch: false,
              startCamX: c.x,
              startCamY: c.y,
              startGsDx: gs.dx,
              startGsDy: gs.dy,
              startScale: c.scale,
              startDist: 1,
              pinchWorldX: 0,
              pinchWorldY: 0,
            };
          }
        },
        onPanResponderMove: (evt, gs) => {
          const touches = evt.nativeEvent.touches;
          if (touches && touches.length >= 2) {
            const dx = touches[1].pageX - touches[0].pageX;
            const dy = touches[1].pageY - touches[0].pageY;
            const dist = Math.max(12, Math.hypot(dx, dy));
            const midX = (touches[0].locationX + touches[1].locationX) / 2;
            const midY = (touches[0].locationY + touches[1].locationY) / 2;
            const { width, height } = sizeRef.current;

            if (gestureRef.current.mode !== 'pinch') {
              const c = camRef.current;
              gestureRef.current = {
                ...gestureRef.current,
                mode: 'pinch',
                hadPinch: true,
                startScale: c.scale,
                startDist: dist,
                pinchWorldX: (midX - width / 2) / c.scale - c.x,
                pinchWorldY: (midY - height / 2) / c.scale - c.y,
              };
              return;
            }

            const rawScale = gestureRef.current.startScale * (dist / gestureRef.current.startDist);
            const nextScale = Math.min(3.2, Math.max(0.3, rawScale));
            const nextX = (midX - width / 2) / nextScale - gestureRef.current.pinchWorldX;
            const nextY = (midY - height / 2) / nextScale - gestureRef.current.pinchWorldY;
            applyCameraNative({ x: nextX, y: nextY, scale: nextScale });
            return;
          }

          if (gestureRef.current.mode === 'pinch') {
            const c = camRef.current;
            gestureRef.current = {
              ...gestureRef.current,
              mode: 'pan',
              startCamX: c.x,
              startCamY: c.y,
              startGsDx: gs.dx,
              startGsDy: gs.dy,
              startScale: c.scale,
            };
            return;
          }

          const s = camRef.current.scale || 1;
          applyCameraNative({
            scale: s,
            x: gestureRef.current.startCamX + (gs.dx - gestureRef.current.startGsDx) / s,
            y: gestureRef.current.startCamY + (gs.dy - gestureRef.current.startGsDy) / s,
          });
        },
        onPanResponderRelease: (evt, gs) => {
          const hadPinch = gestureRef.current.hadPinch;
          setCam({ ...camRef.current });

          if (!hadPinch && Math.hypot(gs.dx, gs.dy) < 9) {
            const { width, height } = sizeRef.current;
            const c = camRef.current;
            const lx = evt.nativeEvent.locationX;
            const ly = evt.nativeEvent.locationY;
            const wx = (lx - width / 2) / c.scale - c.x;
            const wy = (ly - height / 2) / c.scale - c.y;
            const hitPadding = 14 / Math.max(0.5, c.scale);
            let hit: PositionedNode | null = null;
            for (let i = nodesRef.current.length - 1; i >= 0; i--) {
              const n = nodesRef.current[i];
              const d = Math.hypot(wx - n.x, wy - n.y);
              if (d <= n.radius + hitPadding) {
                hit = n;
                break;
              }
            }
            if (hit && hit.id === selectedIdRef.current) {
              onOpenReaderRef.current(hit.id);
            } else {
              onSelectRef.current(hit ? hit.id : null);
            }
          }
        },
        onPanResponderTerminate: () => {
          setCam({ ...camRef.current });
        },
      }),
    [applyCameraNative]
  );

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const e of edges) {
      if (e.fromNodeId === selectedNodeId) set.add(e.toNodeId);
      if (e.toNodeId === selectedNodeId) set.add(e.fromNodeId);
    }
    return set;
  }, [selectedNodeId, edges]);

  const selectedNode: ReelWebNode | null = selectedNodeId
    ? nodeMap.get(selectedNodeId) || null
    : null;

  function handleLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    if (width <= 0 || height <= 0) return;
    if (!layoutMeasured) {
      setLayoutMeasured(true);
    }
    if (Math.abs(width - size.width) > 2 || Math.abs(height - size.height) > 2) {
      setSize({ width, height });
    }
  }

  return (
    <View style={styles.stage} onLayout={handleLayout}>
      <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="nebulaA" cx="25%" cy="28%" r="55%">
            <Stop offset="0%" stopColor="#008cd2" stopOpacity={0.11} />
            <Stop offset="100%" stopColor="#02040a" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="nebulaB" cx="78%" cy="74%" r="50%">
            <Stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.1} />
            <Stop offset="100%" stopColor="#02040a" stopOpacity={0} />
          </RadialGradient>
          {nodes.map((n) => (
            <RadialGradient key={`grad_${n.id}`} id={`planet_${n.id}`} cx="34%" cy="34%" r="68%">
              <Stop offset="0%" stopColor="#ffffff" stopOpacity={0.95} />
              <Stop offset="32%" stopColor={n.color} stopOpacity={1} />
              <Stop offset="85%" stopColor={n.color} stopOpacity={0.9} />
              <Stop offset="100%" stopColor="#04060c" stopOpacity={1} />
            </RadialGradient>
          ))}
        </Defs>

        {/* Deep outer space backdrop */}
        <Ellipse
          cx={size.width * 0.25}
          cy={size.height * 0.28}
          rx={size.width * 0.6}
          ry={size.height * 0.5}
          fill="url(#nebulaA)"
        />
        <Ellipse
          cx={size.width * 0.78}
          cy={size.height * 0.74}
          rx={size.width * 0.55}
          ry={size.height * 0.48}
          fill="url(#nebulaB)"
        />

        {/* Twinkling starfield */}
        <G
          ref={starsGroupRef}
          matrix={[
            1,
            0,
            0,
            1,
            (cam.x * 0.1 * cam.scale) % 36,
            (cam.y * 0.1 * cam.scale) % 36,
          ]}
        >
          {STARS.map((s) => {
            const sx = s.rx * size.width;
            const sy = s.ry * size.height;
            return (
              <G key={s.id} opacity={s.opacity}>
                <Circle cx={sx} cy={sy} r={s.r} fill={s.tint} />
                {s.sparkle && (
                  <>
                    <Line
                      x1={sx - s.r * 2.8}
                      y1={sy}
                      x2={sx + s.r * 2.8}
                      y2={sy}
                      stroke={s.tint}
                      strokeWidth={0.6}
                      strokeOpacity={0.45}
                    />
                    <Line
                      x1={sx}
                      y1={sy - s.r * 2.8}
                      x2={sx}
                      y2={sy + s.r * 2.8}
                      stroke={s.tint}
                      strokeWidth={0.6}
                      strokeOpacity={0.45}
                    />
                  </>
                )}
              </G>
            );
          })}
        </G>

        {/* World transform (updated directly via native matrix during pan/pinch gestures) */}
        <G
          ref={worldGroupRef}
          matrix={[
            cam.scale,
            0,
            0,
            cam.scale,
            size.width / 2 + cam.x * cam.scale,
            size.height / 2 + cam.y * cam.scale,
          ]}
        >
          {/* Constellation edges */}
          {edges.map((e) => {
            const a = nodeMap.get(e.fromNodeId);
            const b = nodeMap.get(e.toNodeId);
            if (!a || !b) return null;
            const matchA = nodeMatchesFilter(a, filterDomain, searchTerm);
            const matchB = nodeMatchesFilter(b, filterDomain, searchTerm);
            const isFocused =
              !!selectedNodeId && (e.fromNodeId === selectedNodeId || e.toNodeId === selectedNodeId);
            const dimmed = !matchA || !matchB || (!!selectedNodeId && !isFocused);

            return (
              <G key={e.id}>
                {isFocused && (
                  <Line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="#00f2fe"
                    strokeWidth={4 / cam.scale}
                    strokeOpacity={0.22}
                  />
                )}
                <Line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isFocused ? '#7dd3fc' : dimmed ? '#64748b' : a.color}
                  strokeWidth={(isFocused ? 2.4 : dimmed ? 0.9 : 1.5) / cam.scale}
                  strokeOpacity={isFocused ? 0.95 : dimmed ? 0.14 : 0.45}
                />
              </G>
            );
          })}

          {/* Planetary nodes */}
          {nodes.map((n) => {
            const matches = nodeMatchesFilter(n, filterDomain, searchTerm);
            const isSelected = n.id === selectedNodeId;
            const isNeighbor = !selectedNodeId || connectedIds.has(n.id);
            const nodeOpacity = !matches || !isNeighbor ? 0.22 : 1;
            const labelLines = wrapLabelLines(n.label);
            const showLabel = cam.scale > 0.5 || n.hub || isSelected || (!!selectedNodeId && isNeighbor);
            const fontSize = Math.max(10.5, (n.hub ? 12.5 : 11) / Math.max(0.85, Math.min(1.25, cam.scale)));

            return (
              <G key={n.id} opacity={nodeOpacity}>
                {/* Cosmic aura halo */}
                <Circle
                  cx={n.x}
                  cy={n.y}
                  r={n.radius * (isSelected ? 2.25 : n.hub ? 1.85 : 1.55)}
                  fill={n.color}
                  fillOpacity={isSelected ? 0.22 : 0.11}
                />

                {/* Tilted orbital ring for domain hubs */}
                {n.hub && (
                  <Ellipse
                    cx={n.x}
                    cy={n.y}
                    rx={n.radius * 1.58}
                    ry={n.radius * 0.45}
                    transform={`rotate(-18, ${n.x}, ${n.y})`}
                    fill="none"
                    stroke={n.color}
                    strokeOpacity={isSelected ? 0.85 : 0.55}
                    strokeWidth={(isSelected ? 1.8 : 1.2) / cam.scale}
                  />
                )}

                {/* 3D planetary body */}
                <Circle
                  cx={n.x}
                  cy={n.y}
                  r={n.radius}
                  fill={`url(#planet_${n.id})`}
                  stroke={isSelected ? '#ffffff' : n.color}
                  strokeOpacity={isSelected ? 1 : 0.75}
                  strokeWidth={(isSelected ? 2.2 : 0.9) / cam.scale}
                />

                {/* Label */}
                {showLabel &&
                  labelLines.map((line, li) => (
                    <SvgText
                      key={li}
                      x={n.x}
                      y={n.y + n.radius + 14 / Math.max(0.85, cam.scale) + li * (fontSize * 1.2)}
                      fontSize={fontSize}
                      fontWeight={n.hub || isSelected ? '700' : '500'}
                      fill={isSelected ? '#ffffff' : '#e2e8f0'}
                      stroke="#02040a"
                      strokeWidth={2.5 / Math.max(0.85, cam.scale)}
                      textAnchor="middle"
                    >
                      {line}
                    </SvgText>
                  ))}
              </G>
            );
          })}
        </G>
      </Svg>

      {/* Transparent gesture capture layer for reliable pan & world-space tap hit-testing */}
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="box-only"
        {...panResponder.panHandlers}
      />

      {/* Empty state */}
      {nodes.length === 0 && (
        <View style={styles.emptyOverlay} pointerEvents="none">
          <Text style={styles.emptyTitle}>Your Cosmic Mind Map is empty</Text>
          <Text style={styles.emptySub}>
            Paste an Instagram tech reel URL above or share directly from Instagram to Bob.
          </Text>
        </View>
      )}

      {/* Floating Zoom & Fit Controls */}
      <View style={styles.controlsCol}>
        <TouchableOpacity
          style={styles.ctrlBtn}
          onPress={() => {
            const c = camRef.current;
            commitCamera({ ...c, scale: Math.min(3.2, c.scale * 1.28) });
          }}
          activeOpacity={0.8}
        >
          <Text style={styles.ctrlBtnText}>+</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.ctrlBtn}
          onPress={() => {
            const c = camRef.current;
            commitCamera({ ...c, scale: Math.max(0.3, c.scale / 1.28) });
          }}
          activeOpacity={0.8}
        >
          <Text style={styles.ctrlBtnText}>−</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.ctrlBtn} onPress={fitToScreen} activeOpacity={0.8}>
          <Text style={styles.ctrlBtnSmall}>Fit</Text>
        </TouchableOpacity>
      </View>

      {/* Selected Node Floating Preview Bar */}
      {selectedNode && (
        <View style={styles.previewBar}>
          <View style={styles.previewInfo}>
            <View style={styles.previewTitleRow}>
              <Text style={styles.previewTitle} numberOfLines={1}>
                {selectedNode.label}
              </Text>
              <View style={styles.previewDomainPill}>
                <Text style={styles.previewDomainText}>
                  {formatDomainLabel(selectedNode.domain)}
                </Text>
              </View>
            </View>
            <Text style={styles.previewMeta} numberOfLines={1}>
              {selectedNode.reelCount || 0} reel(s) · {(selectedNode.resources || []).length} repo/site(s) ·{' '}
              {selectedNode.studyStatus === 'applied'
                ? 'Applied'
                : selectedNode.studyStatus === 'studying'
                ? 'Studying'
                : 'Unread'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.previewOpenBtn}
            onPress={() => onOpenNodeReader(selectedNode.id)}
            activeOpacity={0.85}
          >
            <Text style={styles.previewOpenText}>Open Study Guide →</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.previewCloseBtn}
            onPress={() => onSelectNode(null)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.previewCloseText}>✕</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    height: 440,
    backgroundColor: '#02040a',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#151b2a',
    overflow: 'hidden',
    position: 'relative',
  },
  emptyOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  emptyTitle: {
    color: '#f8fafc',
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySub: {
    color: '#64748b',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  controlsCol: {
    position: 'absolute',
    top: 12,
    right: 12,
    gap: 6,
  },
  ctrlBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(13, 17, 27, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnText: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  ctrlBtnSmall: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '800',
  },
  previewBar: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(13, 17, 27, 0.96)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewInfo: {
    flex: 1,
    gap: 3,
  },
  previewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewTitle: {
    color: '#f8fafc',
    fontSize: 13.5,
    fontWeight: '800',
    flexShrink: 1,
  },
  previewDomainPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  previewDomainText: {
    color: '#38bdf8',
    fontSize: 10,
    fontWeight: '700',
  },
  previewMeta: {
    color: '#94a3b8',
    fontSize: 11,
  },
  previewOpenBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  previewOpenText: {
    color: '#040508',
    fontSize: 11.5,
    fontWeight: '900',
  },
  previewCloseBtn: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  previewCloseText: {
    color: '#64748b',
    fontSize: 14,
    fontWeight: '700',
  },
});
