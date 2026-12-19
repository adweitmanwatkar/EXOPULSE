import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { Planet } from '../../types';
import PlanetShader, { paletteForPlanet } from './Planet';
import { StarField } from './HeroScene';
import SceneBoundary, { hasWebGL } from './SceneBoundary';

interface FocusRigProps {
  autoRotate: boolean;
  resetKey: string;
}

function FocusRig({ autoRotate, resetKey }: FocusRigProps) {
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const { camera } = useThree();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    camera.position.set(0, 0.25, 6.3);
    controls.current?.target.set(0, 0, 0);
    controls.current?.update();
  }, [resetKey, camera]);

  useFrame((_, delta) => {
    if (autoRotate && controls.current) {
      controls.current.setAzimuthalAngle(controls.current.getAzimuthalAngle() + Math.min(delta, 0.05) * 0.085);
      controls.current.update();
    }
  });

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      enableDamping
      dampingFactor={0.06}
      minDistance={4.2}
      maxDistance={9.2}
      minPolarAngle={Math.PI * 0.18}
      maxPolarAngle={Math.PI * 0.82}
      rotateSpeed={0.55}
      zoomSpeed={0.65}
    />
  );
}

interface PlanetViewerProps {
  planet: Planet | null;
  autoRotate: boolean;
}

export default function PlanetViewer({ planet, autoRotate }: PlanetViewerProps) {
  const palette = useMemo(() => paletteForPlanet(planet), [planet]);
  const radius = planet?.radius_earth ?? 1;
  const showRings = palette.hasRing || radius >= 6;
  // Visually normalise the scale so tiny rocky worlds and gas giants both fill the frame.
  const visualRadius = radius >= 6 ? 1.42 : radius >= 2.5 ? 1.28 : radius >= 1.5 ? 1.18 : 1.06;

  return (
    <div className="h-full w-full" role="img" aria-label={planet ? `Interactive 3D view of ${planet.name}` : 'Interactive 3D planet viewer'}>
      {hasWebGL() ? (
      <SceneBoundary>
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: [0, 0.25, 6.3], fov: 40, near: 0.1, far: 120 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.setClearColor('#050711', 0);
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <Suspense fallback={null}>
          <StarField count={1100} innerRadius={16} outerRadius={42} sizeScale={0.85} brightness={0.85} seed={41} />
          <ambientLight intensity={0.45} />
          <directionalLight position={[-5, 4, 5]} intensity={2} color="#d8ecff" />
          <group position={[0, 0, 0]}>
            <PlanetShader
              key={`${planet?.id ?? 'empty'}-${palette.key}`}
              palette={palette}
              radius={visualRadius}
              rings={showRings}
              scanRing
              spinSpeed={0.085}
              phase={0.2}
              ringOpacity={0.7}
            />
          </group>
          <FocusRig autoRotate={autoRotate} resetKey={planet?.id ?? 'empty'} />
        </Suspense>
      </Canvas>
      </SceneBoundary>
      ) : (
        <div className="flex h-full w-full items-center justify-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#2a5c8a,#071226_70%)] text-[10px] uppercase tracking-[0.2em] text-cyan-soft/70">
          3D preview needs WebGL
        </div>
      )}
    </div>
  );
}
