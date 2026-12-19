import { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import SceneBoundary, { hasWebGL } from './SceneBoundary';
import PlanetShader, { PALETTES } from './Planet';
import {
  GLOW_FRAGMENT,
  GLOW_VERTEX,
  NEBULA_FRAGMENT,
  NEBULA_VERTEX,
  STAR_FRAGMENT,
  STAR_VERTEX,
} from './shaders';

interface StarFieldProps {
  count?: number;
  innerRadius?: number;
  outerRadius?: number;
  sizeScale?: number;
  brightness?: number;
  seed?: number;
}

export function StarField({
  count = 3200,
  innerRadius = 16,
  outerRadius = 48,
  sizeScale = 1,
  brightness = 1,
  seed = 7,
}: StarFieldProps) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const { gl } = useThree();

  const geometry = useMemo(() => {
    let state = seed * 9301 + 49297;
    const random = () => {
      state = (state * 9301 + 49297) % 233280;
      return state / 233280;
    };
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#d8ecff'),
      new THREE.Color('#8ee8ff'),
      new THREE.Color('#a99bff'),
      new THREE.Color('#ffd9b8'),
      new THREE.Color('#6ea8ff'),
    ];
    for (let i = 0; i < count; i += 1) {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      const radius = innerRadius + random() * (outerRadius - innerRadius);
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta) - 6;
      const color = palette[Math.floor(random() * palette.length)];
      const dim = 0.45 + random() * 0.55;
      colors[i * 3] = color.r * dim * brightness;
      colors[i * 3 + 1] = color.g * dim * brightness;
      colors[i * 3 + 2] = color.b * dim * brightness;
      sizes[i] = (0.55 + Math.pow(random(), 3.2) * 2.3) * sizeScale;
      phases[i] = random();
    }
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    buffer.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    buffer.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    buffer.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return buffer;
  }, [count, innerRadius, outerRadius, sizeScale, brightness, seed]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uScale: { value: 1 },
    }),
    [gl],
  );

  useFrame((state) => {
    if (material.current) material.current.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        vertexShader={STAR_VERTEX}
        fragmentShader={STAR_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

function NebulaBackdrop() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  useFrame((state) => {
    if (material.current) material.current.uniforms.uTime.value = state.clock.elapsedTime;
  });
  return (
    <mesh position={[0, 0, -24]} renderOrder={-2}>
      <planeGeometry args={[86, 50]} />
      <shaderMaterial
        ref={material}
        vertexShader={NEBULA_VERTEX}
        fragmentShader={NEBULA_FRAGMENT}
        uniforms={uniforms}
        depthWrite={false}
      />
    </mesh>
  );
}

function StarGlow() {
  const material = useRef<THREE.ShaderMaterial>(null);
  const group = useRef<THREE.Group>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (material.current) material.current.uniforms.uTime.value = t;
    if (group.current) {
      const pulse = 1 + Math.sin(t * 0.5) * 0.035;
      group.current.scale.setScalar(pulse);
      group.current.position.x = -4.7 + state.pointer.x * 0.18;
      group.current.position.y = 2.9 - state.pointer.y * 0.1;
    }
  });
  return (
    <group ref={group} position={[-4.7, 2.9, -8]}>
      <mesh renderOrder={-1}>
        <planeGeometry args={[7.5, 7.5]} />
        <shaderMaterial
          ref={material}
          vertexShader={GLOW_VERTEX}
          fragmentShader={GLOW_FRAGMENT}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

function DustField() {
  const group = useRef<THREE.Group>(null);
  const count = 180;
  const geometry = useMemo(() => {
    let state = 1337;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (random() - 0.5) * 13;
      positions[i * 3 + 1] = (random() - 0.5) * 7;
      positions[i * 3 + 2] = -4 + random() * 6;
    }
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return buffer;
  }, []);
  useFrame((state, delta) => {
    if (group.current) {
      group.current.rotation.y += Math.min(delta, 0.05) * 0.018;
      group.current.position.y = Math.sin(state.clock.elapsedTime * 0.08) * 0.15;
    }
  });
  return (
    <group ref={group}>
      <points geometry={geometry}>
        <pointsMaterial
          color="#6fd9ff"
          size={0.026}
          sizeAttenuation
          transparent
          opacity={0.45}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

function Moon({ radius = 1, orbitRadius = 3.1 }: { radius?: number; orbitRadius?: number }) {
  const group = useRef<THREE.Group>(null);
  const moon = useRef<THREE.Mesh>(null);
  const orbit = useMemo(() => {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 160; i += 1) {
      const angle = (i / 160) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius * 0.36, Math.sin(angle) * orbitRadius * 0.86));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [orbitRadius]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (group.current) group.current.rotation.y = 0.5 + t * 0.055;
    if (moon.current) moon.current.rotation.y = t * 0.2;
  });

  return (
    <group rotation={[0.18, 0, 0.24]}>
      <lineLoop geometry={orbit}>
        <lineBasicMaterial color="#6f9bd8" transparent opacity={0.13} />
      </lineLoop>
      <group ref={group} rotation={[0, 0.5, 0]}>
        <mesh ref={moon} position={[orbitRadius, 0, 0]}>
          <sphereGeometry args={[radius * 0.12, 32, 32]} />
          <meshStandardMaterial color="#a9b9d6" roughness={0.92} metalness={0.05} />
        </mesh>
      </group>
    </group>
  );
}

function SceneContent() {
  const { viewport } = useThree();
  const planetGroup = useRef<THREE.Group>(null);
  const narrow = viewport.width < 7.0;

  useFrame((state, delta) => {
    const camera = state.camera;
    const dt = Math.min(delta, 0.05);
    const scroll = Math.min(window.scrollY, 1400);
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, state.pointer.x * 0.48, dt * 2.2);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, -state.pointer.y * 0.28 + scroll * 0.0005, dt * 2.2);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, 7.0 + scroll * 0.0012, dt * 1.6);
    camera.lookAt(narrow ? 0 : 0.9, narrow ? 0.1 : 0.0, 0);

    if (planetGroup.current) {
      const targetX = narrow ? 0.52 : 2.22;
      const targetY = narrow ? 1.02 : -0.02;
      planetGroup.current.position.x = THREE.MathUtils.lerp(planetGroup.current.position.x, targetX + state.pointer.x * 0.2, dt * 2);
      planetGroup.current.position.y = THREE.MathUtils.lerp(planetGroup.current.position.y, targetY - state.pointer.y * 0.12, dt * 2);
    }
  });

  return (
    <>
      <NebulaBackdrop />
      <StarField count={3400} innerRadius={18} outerRadius={52} sizeScale={1.05} seed={11} />
      <StarField count={130} innerRadius={7} outerRadius={18} sizeScale={0.7} brightness={0.75} seed={29} />
      <StarGlow />
      <ambientLight intensity={0.35} />
      <directionalLight position={[-6, 4, 5]} intensity={2.2} color="#cfe8ff" />
      <group ref={planetGroup} position={[2.22, -0.02, 0]} scale={narrow ? 0.76 : 1.12}>
        <PlanetShader palette={PALETTES.abyssal} radius={1.55} rings spinSpeed={0.05} phase={0.14} ringOpacity={0.6} />
        <Moon radius={1.55} orbitRadius={4.05} />
      </group>
      <DustField />
    </>
  );
}

export default function HeroScene() {
  const webgl = useMemo(() => hasWebGL(), []);
  return (
    <div className="absolute inset-0" aria-hidden="true">
      {webgl && (
        <SceneBoundary>
          <Canvas
            dpr={[1, 1.75]}
            camera={{ position: [0, 0, 7], fov: 42, near: 0.1, far: 140 }}
            gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              gl.setClearColor('#050711', 1);
              gl.toneMapping = THREE.ACESFilmicToneMapping;
              gl.toneMappingExposure = 1.08;
            }}
          >
            <Suspense fallback={null}>
              <SceneContent />
            </Suspense>
          </Canvas>
        </SceneBoundary>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050711] via-[#050711]/55 to-transparent sm:via-[#050711]/30" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#050711] via-[#050711]/60 to-transparent" />
    </div>
  );
}
