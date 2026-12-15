"use client";

import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { CameraControls, Html, Line, Sparkles, Stars } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { DOMAINS, type DomainId, type Graph } from "@/lib/domains";
import { computeLayout, type Layout, type Vec3 } from "@/lib/layout";
import { glowTexture, rng } from "./textures";

const HOT = "#FF4FA3";
const BUBBLEGUM = "#FF9ACB";
const FOG = "#4a1650";

type Props = {
  graph: Graph;
  selected: string | null;
  focusIsland: DomainId | null;
  visibleDomains: Set<DomainId>;
  highlight: Set<string>;
  ripples: Record<string, number>;
  onSelectNote: (id: string) => void;
  onSelectIsland: (d: DomainId) => void;
};

export default function Scene(props: Props) {
  const layout = useMemo(() => computeLayout(props.graph), [props.graph]);
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 16, 36], fov: 45, far: 600 }} gl={{ antialias: true }}>
      <fog attach="fog" args={[FOG, 40, 130]} />
      <Sky />
      <Stars radius={160} depth={40} count={1400} factor={3} saturation={0.6} fade speed={0.6} />
      <ambientLight intensity={0.45} color="#ffd6ec" />
      <hemisphereLight args={["#ffc2e2", "#3d1046", 0.7]} />
      <directionalLight position={[-14, 22, 10]} intensity={1.1} color="#fff0f7" />
      <Planet />
      <SkyClouds />
      <Sparkles count={140} scale={[60, 22, 60]} size={4} speed={0.35} color="#ffd1ea" opacity={0.9} />
      <Sparkles count={60} scale={[50, 18, 50]} size={7} speed={0.2} color="#ffffff" opacity={0.7} />
      {DOMAINS.map((d) => (
        <Island key={d.id} id={d.id} label={d.label} hue={d.hue} layout={layout}
          dim={!props.visibleDomains.has(d.id)} onClick={() => props.onSelectIsland(d.id)} />
      ))}
      <Ribbons graph={props.graph} layout={layout} selected={props.selected} visible={props.visibleDomains} />
      {props.graph.notes.map((n) => (
        <Heart key={n.id} id={n.id} title={n.title} pos={layout.lanterns[n.id]} weight={n.weight} hue={DOMAINS.find((d) => d.id === n.domain)!.hue}
          selected={props.selected === n.id} highlighted={props.highlight.has(n.id)}
          dim={!props.visibleDomains.has(n.domain)} ripple={props.ripples[n.id]}
          onClick={() => props.onSelectNote(n.id)} />
      ))}
      <CameraRig layout={layout} selected={props.selected} focusIsland={props.focusIsland} />
    </Canvas>
  );
}

function CameraRig({ layout, selected, focusIsland }: { layout: Layout; selected: string | null; focusIsland: DomainId | null }) {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let target: Vec3 | null = null, dist = 0, lift = 0;
    if (selected && layout.lanterns[selected]) { target = layout.lanterns[selected]; dist = 8; lift = 2.2; }
    else if (focusIsland) { target = layout.islands[focusIsland].pos; dist = 14; lift = 6; }
    // Keep the focused heart clear of the 440px reader drawer on wide screens.
    c.setFocalOffset(selected && window.innerWidth >= 640 ? 2.4 : 0, 0, 0, true);
    if (!target) { c.setLookAt(0, 16, 36, 0, 0, 0, true); return; }
    const [x, y, z] = target;
    const out = new THREE.Vector3(x, 0, z).normalize();
    if (out.lengthSq() === 0) out.set(0, 0, 1);
    c.setLookAt(x + out.x * dist, y + lift, z + out.z * dist, x, y, z, true);
  }, [selected, focusIsland, layout]);
  return <CameraControls ref={ref} makeDefault minDistance={3} maxDistance={70} maxPolarAngle={Math.PI * 0.52} smoothTime={0.6} />;
}

/** Dreamy pink sunset dome: plum overhead, bubblegum at the horizon, peach below. */
function Sky() {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color("#12051f") }, mid: { value: new THREE.Color("#b8377a") }, low: { value: new THREE.Color("#3d1046") } },
    vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;
      void main(){ float h = normalize(vP).y; vec3 c = mix(low, mid, smoothstep(-0.35, 0.02, h)); c = mix(c, top, smoothstep(0.02, 0.55, h)); gl_FragColor = vec4(c, 1.0); }`,
  }), []);
  return <mesh material={mat}><sphereGeometry args={[300, 32, 16]} /></mesh>;
}

function Planet() {
  const tex = useMemo(() => glowTexture(), []);
  const ring = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => { if (ring.current) ring.current.rotation.z += dt * 0.03; });
  return (
    <group position={[-38, 30, -70]} rotation={[0.25, 0, 0.35]}>
      <mesh><sphereGeometry args={[6, 48, 32]} /><meshStandardMaterial color="#ffc6e0" emissive="#ff7fbf" emissiveIntensity={0.55} roughness={0.5} fog={false} /></mesh>
      <mesh ref={ring} rotation={[Math.PI / 2.3, 0, 0]}><torusGeometry args={[9.5, 0.35, 8, 96]} /><meshBasicMaterial color="#ffe3f1" transparent opacity={0.7} fog={false} /></mesh>
      <sprite scale={[40, 40, 1]}><spriteMaterial map={tex} color="#ff8fc7" transparent opacity={0.45} depthWrite={false} fog={false} /></sprite>
    </group>
  );
}

/** A puffy low-poly cloud: a seeded cluster of soft spheres. */
function Cloud({ seed, scale = 1, color = "#ffc9e3", opacity = 1, flat = false }: { seed: number; scale?: number; color?: string; opacity?: number; flat?: boolean }) {
  const puffs = useMemo(() => {
    const r = rng(seed);
    const n = 7 + Math.floor(r() * 5);
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + r();
      const d = i === 0 ? 0 : 0.6 + r() * 0.8;
      return { p: [Math.cos(a) * d * 1.4, (r() - 0.3) * 0.5, Math.sin(a) * d * (flat ? 1.4 : 0.8)] as Vec3, s: i === 0 ? 1.25 : 0.55 + r() * 0.55 };
    });
  }, [seed, flat]);
  return (
    <group scale={scale}>
      {puffs.map((p, i) => (
        <mesh key={i} position={p.p} scale={p.s}>
          <icosahedronGeometry args={[1, 2]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.12} roughness={1} transparent={opacity < 1} opacity={opacity} />
        </mesh>
      ))}
    </group>
  );
}

function SkyClouds() {
  const clouds = useMemo(() => {
    const r = rng(11);
    const palette = ["#ffc9e3", "#f7b6d9", "#e6c4ff", "#ffd3c4", "#ffb0d4"];
    return Array.from({ length: 16 }, (_, i) => {
      const a = r() * Math.PI * 2, d = 26 + r() * 30;
      return { pos: [Math.cos(a) * d, -9 + r() * 22, Math.sin(a) * d] as Vec3, s: 1.6 + r() * 2.4, c: palette[i % palette.length], speed: 0.02 + r() * 0.03, phase: r() * 10 };
    });
  }, []);
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((c, i) => {
      const k = clouds[i];
      c.position.x = k.pos[0] + Math.sin(clock.elapsedTime * k.speed + k.phase) * 5;
      c.position.y = k.pos[1] + Math.sin(clock.elapsedTime * k.speed * 3 + k.phase) * 0.6;
    });
  });
  return (
    <group ref={group}>
      {clouds.map((k, i) => (
        <group key={i} position={k.pos}><Cloud seed={i * 97 + 3} scale={k.s} color={k.c} opacity={0.92} /></group>
      ))}
    </group>
  );
}

const heartGeometry = (() => {
  let geo: THREE.ExtrudeGeometry | null = null;
  return () => {
    if (geo) return geo;
    const s = new THREE.Shape();
    s.moveTo(0.25, 0.25);
    s.bezierCurveTo(0.25, 0.25, 0.2, 0, 0, 0);
    s.bezierCurveTo(-0.3, 0, -0.3, 0.35, -0.3, 0.35);
    s.bezierCurveTo(-0.3, 0.55, -0.1, 0.77, 0.25, 0.95);
    s.bezierCurveTo(0.6, 0.77, 0.8, 0.55, 0.8, 0.35);
    s.bezierCurveTo(0.8, 0.35, 0.8, 0, 0.5, 0);
    s.bezierCurveTo(0.35, 0, 0.25, 0.25, 0.25, 0.25);
    geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24 });
    geo.center();
    geo.rotateZ(Math.PI);
    return geo;
  };
})();

function Island({ id, label, hue, layout, dim, onClick }: { id: DomainId; label: string; hue: string; layout: Layout; dim: boolean; onClick: () => void }) {
  const { pos, radius } = layout.islands[id];
  const seed = id.charCodeAt(1) * 31 + id.length * 7;
  const [hover, setHover] = useState(false);
  const deco = useMemo(() => {
    const r = rng(seed);
    return {
      crystals: Array.from({ length: 4 }, () => ({ a: r() * Math.PI * 2, d: radius * (0.35 + r() * 0.45), h: 0.5 + r() * 0.8 })),
      pearls: Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * Math.PI * 2, s: 0.09 + r() * 0.05 })),
    };
  }, [radius, seed]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (group.current) group.current.position.y = pos[1] + Math.sin(clock.elapsedTime * 0.35 + seed) * 0.15;
  });
  const opacity = dim ? 0.25 : 1;
  return (
    <group ref={group} position={pos}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onClick(); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}>
      {/* cloud base */}
      <group position={[0, -0.55 - radius * 0.28, 0]} scale={[1, 0.62, 1]}><Cloud seed={seed} scale={radius * 0.5} color={hue} opacity={dim ? 0.3 : 1} flat /></group>
      {/* glossy vanity top */}
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[radius * 0.92, radius * 0.92, 0.32, 48]} />
        <meshPhysicalMaterial color="#fff2f8" roughness={0.25} clearcoat={1} clearcoatRoughness={0.15} emissive={hue} emissiveIntensity={hover ? 0.35 : 0.12} transparent opacity={opacity} />
      </mesh>
      <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[radius * 0.92, 0.06, 8, 64]} /><meshStandardMaterial color={hue} metalness={0.6} roughness={0.25} transparent opacity={opacity} />
      </mesh>
      {deco.pearls.map((p, i) => (
        <mesh key={i} position={[Math.cos(p.a) * radius * 0.92, 0.3, Math.sin(p.a) * radius * 0.92]} scale={p.s}>
          <sphereGeometry args={[1, 16, 12]} /><meshPhysicalMaterial color="#fffafc" roughness={0.15} clearcoat={1} transparent opacity={opacity} />
        </mesh>
      ))}
      {deco.crystals.map((c, i) => (
        <mesh key={i} position={[Math.cos(c.a) * c.d, 0.25 + c.h * 0.5, Math.sin(c.a) * c.d]} scale={[0.22, c.h, 0.22]}>
          <octahedronGeometry args={[1, 0]} />
          <meshPhysicalMaterial color={hue} roughness={0.05} transmission={0.4} thickness={0.5} emissive={hue} emissiveIntensity={0.4} flatShading transparent opacity={opacity} />
        </mesh>
      ))}
      <pointLight position={[0, 2.2, 0]} color="#ff8fc7" intensity={dim ? 0.5 : 7} distance={radius * 3.4} decay={1.6} />
      <Html position={[0, -1.6, radius + 0.6]} center distanceFactor={22} style={{ pointerEvents: "none" }}>
        <div className={`island-label ${dim ? "opacity-30" : ""}`}>{label}</div>
      </Html>
    </group>
  );
}

function Heart({ id, title, pos, weight, hue, selected, highlighted, dim, ripple, onClick }: {
  id: string; title: string; pos: Vec3; weight: number; hue: string; selected: boolean; highlighted: boolean; dim: boolean; ripple?: number; onClick: () => void;
}) {
  const tex = useMemo(() => glowTexture(), []);
  const geo = useMemo(() => heartGeometry(), []);
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.SpriteMaterial>(null);
  const [hover, setHover] = useState(false);
  const phase = useMemo(() => [...id].reduce((s, c) => s + c.charCodeAt(0), 0) % 100, [id]);
  const size = 0.95 + weight * 0.7;
  const base = dim ? 0.12 : 0.45 + weight * 0.4 + (highlighted ? 0.35 : 0) + (selected || hover ? 0.4 : 0);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (group.current) group.current.position.y = pos[1] + Math.sin(t * 0.9 + phase) * 0.14;
    if (body.current) {
      body.current.rotation.y = t * 0.6 + phase;
      const beat = selected || hover ? 1 + Math.max(0, Math.sin(t * 6)) * 0.08 : 1;
      body.current.scale.setScalar(beat);
    }
    if (halo.current) halo.current.opacity = base * (0.85 + Math.sin(t * 2.3 + phase) * 0.1);
  });
  return (
    <group ref={group} position={pos} scale={size}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onClick(); }}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ""; }}>
      <mesh ref={body} geometry={geo} scale={1}>
        <meshPhysicalMaterial color={selected ? "#ff2e8f" : HOT} emissive="#e0136f" emissiveIntensity={dim ? 0.08 : 0.35 + weight * 0.5 + (selected ? 0.5 : 0)}
          roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} transparent opacity={dim ? 0.35 : 1} />
      </mesh>
      <sprite scale={[2.6, 2.6, 1]}><spriteMaterial ref={halo} map={tex} color={selected ? "#ffd1ea" : "#ff7fbf"} transparent depthWrite={false} blending={THREE.AdditiveBlending} /></sprite>
      {ripple ? <Ripple key={ripple} start={ripple} /> : null}
      {(hover || selected) && (
        <Html position={[0, 0.85, 0]} center distanceFactor={12} style={{ pointerEvents: "none" }}>
          <div className="lantern-label">{title}</div>
        </Html>
      )}
    </group>
  );
}

function Ripple({ start }: { start: number }) {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const t = (performance.now() - start) / 1000;
    meshes.current.forEach((m, i) => {
      if (!m) return;
      const p = Math.min(1, Math.max(0, (t - i * 0.35) / 1.8));
      m.scale.setScalar(0.4 + p * 4.5);
      (m.material as THREE.MeshBasicMaterial).opacity = p >= 1 || p <= 0 ? 0 : (1 - p) * 0.85;
    });
  });
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.5, 0]}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => { meshes.current[i] = m; }}>
          <ringGeometry args={[0.48, 0.53, 64]} />
          <meshBasicMaterial color={i === 1 ? "#ffffff" : BUBBLEGUM} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

function Ribbons({ graph, layout, selected, visible }: { graph: Graph; layout: Layout; selected: string | null; visible: Set<DomainId> }) {
  const domainOf = useMemo(() => new Map(graph.notes.map((n) => [n.id, n.domain])), [graph]);
  const arcs = useMemo(() => graph.edges.map((e) => {
    const a = new THREE.Vector3(...layout.lanterns[e.source]), b = new THREE.Vector3(...layout.lanterns[e.target]);
    const mid = a.clone().lerp(b, 0.5);
    mid.y += 1 + a.distanceTo(b) * 0.28;
    return { ...e, points: new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(48) };
  }), [graph, layout]);
  return (
    <group>
      {arcs.map((arc, i) => {
        const touches = selected === arc.source || selected === arc.target;
        const shown = visible.has(domainOf.get(arc.source)!) && visible.has(domainOf.get(arc.target)!);
        return <Ribbon key={i} points={arc.points} kind={arc.kind} strong={touches} faded={!shown || (!!selected && !touches)} />;
      })}
    </group>
  );
}

function Ribbon({ points, kind, strong, faded }: { points: THREE.Vector3[]; kind: "link" | "tag"; strong: boolean; faded: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = useRef<any>(null);
  useFrame((_, dt) => { if (ref.current?.material) ref.current.material.dashOffset -= dt * (strong ? 0.9 : 0.35); });
  const opacity = faded ? 0.12 : strong ? 1 : kind === "link" ? 0.75 : 0.4;
  return (
    <>
      <Line points={points} color={HOT} lineWidth={kind === "link" ? (strong ? 3.2 : 2) : 1.1} transparent opacity={opacity * 0.85} />
      <Line ref={ref} points={points} color="#ffffff" lineWidth={kind === "link" ? (strong ? 2.2 : 1.1) : 0.6}
        dashed dashScale={2.2} dashSize={0.35} gapSize={2.6} transparent opacity={opacity} />
    </>
  );
}
