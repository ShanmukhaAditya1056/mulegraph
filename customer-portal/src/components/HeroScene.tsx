import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { MotionValue } from 'motion/react';
import { tokens } from '../theme';
import { hypotrochoidPoints } from './guillocheMath';

/**
 * Landing hero in 3D: a payment network inside three guilloche bands, with money flowing into
 * one mule account. Loaded lazily so three.js stays out of the app bundle.
 * - On load the bands draw themselves, then the network and the mule appear (once).
 * - Scrolling out of the hero (`progress` 0 → 1) dollies the camera in on the mule.
 * - With reduced motion one still frame is drawn. Without WebGL2 the renderer throws and the
 *   error boundary in Landing.tsx shows the SVG rosette.
 */

// Deterministic random numbers so the network looks the same on every visit.
const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

// Guilloche bands: (R, r, d, scale) as in the SVG rosette. They face the viewer with a slight tilt and
// turn in their own planes at different speeds, like the rose-engine lathe that cuts banknote linework.
const BANDS: { curve: [number, number, number, number]; tilt: [number, number]; spin: number }[] = [
  { curve: [120, 42, 70, 0.0162], tilt: [0.3, 0], spin: 0.04 },
  { curve: [96, 36, 52, 0.0188], tilt: [-0.22, 0.28], spin: -0.06 },
  { curve: [75, 30, 38, 0.0217], tilt: [0.12, -0.32], spin: 0.09 },
];

const network = (() => {
  const rand = rng(11);
  const N = 46;
  // Accounts spread over a loose sphere (Fibonacci spiral with jittered radius).
  const nodes = Array.from({ length: N }, (_, i) => {
    const y = 1 - ((i + 0.5) / N) * 2;
    const ring = Math.sqrt(1 - y * y);
    const theta = i * 2.399963;
    const r = 1.3 + rand() * 0.5;
    return new THREE.Vector3(Math.cos(theta) * ring * r, y * r * 0.9, Math.sin(theta) * ring * r);
  });
  const mule = new THREE.Vector3(0.2, 0.05, 0.3);
  const fanIn = nodes.map((_, i) => i).filter((i) => i % 5 === 1); // senders paying the mule
  const fanOut = [8, 27, 40]; // where the mule forwards the money
  // Ordinary payments: each account to its two nearest neighbours.
  const plain: [THREE.Vector3, THREE.Vector3][] = [];
  const seen = new Set<string>();
  nodes.forEach((a, i) => {
    nodes
      .map((b, j) => ({ j, d: a.distanceToSquared(b) }))
      .filter((o) => o.j !== i)
      .sort((x, y) => x.d - y.d)
      .slice(0, 2)
      .forEach(({ j }) => {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!seen.has(key)) {
          seen.add(key);
          plain.push([a, nodes[j]]);
        }
      });
  });
  const flow: [THREE.Vector3, THREE.Vector3][] = [...fanIn.map((i): [THREE.Vector3, THREE.Vector3] => [nodes[i], mule]), ...fanOut.map((i): [THREE.Vector3, THREE.Vector3] => [mule, nodes[i]])];
  return { nodes, mule, plain, flow, suspects: new Set(fanOut) };
})();

const HeroScene: React.FC<{ progress: MotionValue<number>; reduced: boolean }> = ({ progress, reduced }) => {
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    // Throws without WebGL2; the error boundary around the scene (Landing.tsx) then shows the SVG rosette.
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    const root = new THREE.Group(); // the payment network turns in 3D
    const net = new THREE.Group();
    root.add(net);
    const lathe = new THREE.Group(); // the bands stay facing the viewer
    scene.add(root, lathe);

    // Guilloche bands
    const bandGeos = BANDS.map(({ curve: [R, r, d, s] }) =>
      new THREE.BufferGeometry().setFromPoints(hypotrochoidPoints(R, r, d, s, 1400).map(([x, y]) => new THREE.Vector3(x, y, 0))),
    );
    const bands = BANDS.map(({ tilt }, i) => {
      const mat = new THREE.LineBasicMaterial({ color: i % 2 === 0 ? tokens.threadOnInk : tokens.paper, transparent: true, opacity: i % 2 === 0 ? 0.4 : 0.18 });
      const line = new THREE.Line(bandGeos[i], mat);
      line.rotation.set(tilt[0], tilt[1], 0);
      lathe.add(line);
      return line;
    });

    // Payments
    const segments = (pairs: [THREE.Vector3, THREE.Vector3][]) => new THREE.BufferGeometry().setFromPoints(pairs.flat());
    const edgeMat = new THREE.LineBasicMaterial({ color: tokens.paper, transparent: true, opacity: 0 });
    const flowMat = new THREE.LineBasicMaterial({ color: tokens.sealOnInk, transparent: true, opacity: 0 });
    net.add(new THREE.LineSegments(segments(network.plain), edgeMat));
    net.add(new THREE.LineSegments(segments(network.flow), flowMat));

    // Accounts (ochre = where the mule forwards money)
    const m = new THREE.Matrix4();
    const ochreOnInk = new THREE.Color(tokens.ochre).lerp(new THREE.Color(tokens.white), 0.35);
    const nodeMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
    const nodes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.034, 12, 8), nodeMat, network.nodes.length);
    network.nodes.forEach((p, i) => {
      nodes.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      nodes.setColorAt(i, network.suspects.has(i) ? ochreOnInk : new THREE.Color(tokens.paper));
    });
    net.add(nodes);

    // The mule, and a ring that faces the camera and pulses around it
    const muleMat = new THREE.MeshBasicMaterial({ color: tokens.sealOnInk, transparent: true, opacity: 0 });
    const mule = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), muleMat);
    mule.position.copy(network.mule);
    net.add(mule);
    const pulseMat = new THREE.MeshBasicMaterial({ color: tokens.sealOnInk, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    const pulse = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.165, 48), pulseMat);
    scene.add(pulse);

    // Money moving along the mule's payments
    const PER_ROUTE = 2;
    const packetMat = new THREE.MeshBasicMaterial({ color: tokens.white, transparent: true, opacity: 0 });
    const packets = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 10, 8), packetMat, network.flow.length * PER_ROUTE);
    net.add(packets);

    const start = performance.now();
    const tilt = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    const muleWorld = new THREE.Vector3();
    const look = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    let baseZ = 8.8;

    const frame = (now: number) => {
      const t = reduced ? 99 : (now - start) / 1000;
      const p = reduced ? 0 : clamp01(progress.get());

      // Intro: bands draw (0–1.8s), network appears (1–1.9s), the mule is flagged (1.7–2.3s)
      const draw = easeOut(t / 1.8);
      bandGeos.forEach((g) => g.setDrawRange(0, Math.floor(draw * g.attributes.position.count)));
      const shown = easeOut((t - 1) / 0.9);
      nodeMat.opacity = 0.55 * shown; // accounts stay quiet so the moving money reads first
      edgeMat.opacity = 0.2 * shown;
      net.scale.setScalar(0.7 + 0.3 * shown);
      const flagged = easeOut((t - 1.7) / 0.6);
      muleMat.opacity = flagged;
      flowMat.opacity = 0.7 * flagged;
      packetMat.opacity = flagged;

      tilt.x += (target.x - tilt.x) * 0.05;
      tilt.y += (target.y - tilt.y) * 0.05;
      root.rotation.y = (reduced ? 0.6 : t * 0.07) + tilt.y + p * 1.1;
      root.rotation.x = 0.18 + tilt.x + p * 0.25;
      bands.forEach((line, i) => (line.rotation.z = (reduced ? 0.4 : t) * BANDS[i].spin));
      lathe.rotation.set(tilt.x + p * 0.25, tilt.y, 0);

      network.flow.forEach(([a, b], r) => {
        for (let k = 0; k < PER_ROUTE; k++) {
          const f = reduced ? ((k + 0.5) / PER_ROUTE) * 0.8 : (t * 0.28 + k / PER_ROUTE + r * 0.137) % 1;
          tmp.lerpVectors(a, b, f);
          packets.setMatrixAt(r * PER_ROUTE + k, m.makeTranslation(tmp.x, tmp.y, tmp.z));
        }
      });
      packets.instanceMatrix.needsUpdate = true;

      // Scroll: move in on the mule
      root.updateMatrixWorld();
      muleWorld.copy(network.mule).applyMatrix4(net.matrixWorld);
      camera.position.set(0, 0, baseZ * (1 - 0.5 * p));
      camera.lookAt(look.copy(muleWorld).multiplyScalar(p));
      pulse.position.copy(muleWorld);
      pulse.quaternion.copy(camera.quaternion);
      const phase = reduced ? 0.3 : (((t - 2.2) % 3) + 3) % 3 / 3;
      pulse.scale.setScalar(1 + phase * 2.2);
      pulseMat.opacity = t < 2.2 ? 0 : 0.6 * (1 - phase);

      renderer.render(scene, camera);
    };

    let raf = 0;
    const loop = (now: number) => {
      frame(now);
      raf = requestAnimationFrame(loop);
    };
    const play = () => {
      if (!raf && !reduced) raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      baseZ = 8.8 * Math.max(1, 1 / camera.aspect); // keep the whole ring in view on narrow screens
      camera.updateProjectionMatrix();
      if (reduced) frame(performance.now());
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // Only animate while the hero is on screen
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) play();
      else stop();
    });
    io.observe(el);

    const onPointer = (e: PointerEvent) => {
      target.y = (e.clientX / window.innerWidth - 0.5) * 0.5;
      target.x = (e.clientY / window.innerHeight - 0.5) * 0.3;
    };
    if (!reduced) window.addEventListener('pointermove', onPointer, { passive: true });

    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
      scene.traverse((o) => {
        const { geometry, material } = o as Partial<THREE.Mesh>;
        geometry?.dispose();
        if (Array.isArray(material)) material.forEach((mat) => mat.dispose());
        else material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [progress, reduced]);

  return (
    <div
      ref={mount}
      role="img"
      aria-label="A payment network inside guilloche linework, with money flowing into one flagged mule account"
      style={{ width: '100%', height: '100%' }}
    />
  );
};

export default HeroScene;
