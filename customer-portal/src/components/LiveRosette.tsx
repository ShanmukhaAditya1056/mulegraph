import React, { Suspense, lazy } from 'react';
import { useMotionValue, useReducedMotion, type MotionValue } from 'motion/react';
import { GuillocheHero } from './Guilloche';

// three.js is only needed for this scene, so it loads in its own chunk.
const HeroScene = lazy(() => import('./HeroScene'));

/** If the 3D chunk fails to load or WebGL cannot start, show the flat SVG rosette instead of breaking the page. */
class SceneBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <GuillocheHero /> : this.props.children;
  }
}

/**
 * The animated 3D payment ring used on the landing and sign-in pages.
 * `progress` (0 → 1) moves the camera in on the mule; leave it out for a scene that does not react to scrolling.
 */
const LiveRosette: React.FC<{ progress?: MotionValue<number> }> = ({ progress }) => {
  const still = useMotionValue(0);
  const reduced = !!useReducedMotion();
  return (
    <SceneBoundary>
      <Suspense fallback={null}>
        <HeroScene progress={progress ?? still} reduced={reduced} />
      </Suspense>
    </SceneBoundary>
  );
};

export default LiveRosette;
