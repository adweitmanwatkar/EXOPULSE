import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Planet } from '../../types';
import {
  ATMOSPHERE_FRAGMENT,
  ATMOSPHERE_VERTEX,
  GLOW_VERTEX,
  PLANET_FRAGMENT,
  PLANET_VERTEX,
  RING_FRAGMENT,
  RING_VERTEX,
  SCAN_FRAGMENT,
} from './shaders';

export interface PlanetPalette {
  key: string;
  deep: string;
  mid: string;
  high: string;
  rim: string;
  bands: number;
  bandStrength: number;
  seed: number;
  hasRing: boolean;
}

export const PALETTES: Record<string, PlanetPalette> = {
  abyssal: {
    key: 'abyssal',
    deep: '#04132b',
    mid: '#0d4f7e',
    high: '#63dcff',
    rim: '#48c9ff',
    bands: 4.6,
    bandStrength: 0.72,
    seed: 1.7,
    hasRing: false,
  },
  glacial: {
    key: 'glacial',
    deep: '#071a33',
    mid: '#28649c',
    high: '#c9efff',
    rim: '#9ddcff',
    bands: 2.6,
    bandStrength: 0.36,
    seed: 3.1,
    hasRing: false,
  },
  verdant: {
    key: 'verdant',
    deep: '#041a1a',
    mid: '#0f5c50',
    high: '#93f2cf',
    rim: '#64e7ff',
    bands: 3.1,
    bandStrength: 0.42,
    seed: 5.4,
    hasRing: false,
  },
  desert: {
    key: 'desert',
    deep: '#221207',
    mid: '#8c4a1d',
    high: '#ffd08a',
    rim: '#ffb36b',
    bands: 2.8,
    bandStrength: 0.5,
    seed: 7.2,
    hasRing: false,
  },
  ember: {
    key: 'ember',
    deep: '#230a11',
    mid: '#7b2b22',
    high: '#ffb06c',
    rim: '#ff8f70',
    bands: 7.0,
    bandStrength: 1.05,
    seed: 9.3,
    hasRing: true,
  },
  amethyst: {
    key: 'amethyst',
    deep: '#120a33',
    mid: '#45258f',
    high: '#bda9ff',
    rim: '#907dff',
    bands: 6.0,
    bandStrength: 0.94,
    seed: 11.6,
    hasRing: true,
  },
  solar: {
    key: 'solar',
    deep: '#2a1405',
    mid: '#9c4c12',
    high: '#ffe1a6',
    rim: '#ffc078',
    bands: 8.0,
    bandStrength: 1.18,
    seed: 13.4,
    hasRing: true,
  },
};

export interface PlanetShaderProps {
  palette: PlanetPalette;
  radius?: number;
  rings?: boolean;
  spinSpeed?: number;
  timeScale?: number;
  phase?: number;
  ringOpacity?: number;
  scanRing?: boolean;
  lightDir?: [number, number, number];
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function paletteForPlanet(planet: Planet | null): PlanetPalette {
  if (!planet) return PALETTES.abyssal;
  const radius = planet.radius_earth;
  const name = planet.name.toLowerCase();
  const index = hashString(name) % 3;
  if (radius === null) return PALETTES[index === 0 ? 'amethyst' : index === 1 ? 'abyssal' : 'glacial'];
  if (radius < 1.3) {
    if (name.includes('trappist')) return index === 1 ? PALETTES.verdant : PALETTES.abyssal;
    return index === 0 ? PALETTES.desert : index === 1 ? PALETTES.verdant : PALETTES.glacial;
  }
  if (radius < 2.5) {
    return index === 0 ? PALETTES.abyssal : index === 1 ? PALETTES.verdant : PALETTES.glacial;
  }
  if (radius < 6) {
    return index === 0 ? PALETTES.amethyst : index === 1 ? PALETTES.abyssal : PALETTES.glacial;
  }
  return index === 0 ? PALETTES.ember : index === 1 ? PALETTES.amethyst : PALETTES.solar;
}

export default function PlanetShader({
  palette,
  radius = 1,
  rings = false,
  spinSpeed = 0.055,
  timeScale = 1,
  phase = 0,
  ringOpacity = 0.62,
  scanRing = false,
  lightDir = [-0.62, 0.48, 0.72],
}: PlanetShaderProps) {
  const spinRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const scanRef = useRef<THREE.Mesh>(null);
  const planetMaterial = useRef<THREE.ShaderMaterial>(null);
  const atmosphereMaterial = useRef<THREE.ShaderMaterial>(null);
  const haloMaterial = useRef<THREE.ShaderMaterial>(null);
  const ringMaterial = useRef<THREE.ShaderMaterial>(null);
  const scanMaterial = useRef<THREE.ShaderMaterial>(null);

  const light = useMemo(() => new THREE.Vector3(...lightDir).normalize(), [lightDir]);
  const ringInner = radius * 1.42;
  const ringOuter = radius * 2.18;

  const uniforms = useMemo(
    () => ({
      planet: {
        uTime: { value: phase * 10 },
        uSeed: { value: palette.seed },
        uBands: { value: palette.bands },
        uBandStrength: { value: palette.bandStrength },
        uDeep: { value: new THREE.Color(palette.deep) },
        uMid: { value: new THREE.Color(palette.mid) },
        uHigh: { value: new THREE.Color(palette.high) },
        uRim: { value: new THREE.Color(palette.rim) },
        uLightDir: { value: light },
      },
      atmosphere: {
        uTime: { value: 0 },
        uSeed: { value: palette.seed },
        uBands: { value: palette.bands },
        uBandStrength: { value: palette.bandStrength },
        uDeep: { value: new THREE.Color(palette.deep) },
        uMid: { value: new THREE.Color(palette.mid) },
        uHigh: { value: new THREE.Color(palette.high) },
        uRim: { value: new THREE.Color(palette.rim) },
        uLightDir: { value: light },
        uIntensity: { value: 0.72 },
        uPower: { value: 2.7 },
      },
      halo: {
        uTime: { value: 0 },
        uSeed: { value: palette.seed },
        uBands: { value: palette.bands },
        uBandStrength: { value: palette.bandStrength },
        uDeep: { value: new THREE.Color(palette.deep) },
        uMid: { value: new THREE.Color(palette.mid) },
        uHigh: { value: new THREE.Color(palette.high) },
        uRim: { value: new THREE.Color(palette.rim) },
        uLightDir: { value: light },
        uIntensity: { value: 0.5 },
        uPower: { value: 1.55 },
      },
      ring: {
        uInner: { value: ringInner },
        uOuter: { value: ringOuter },
        uRim: { value: new THREE.Color(palette.rim) },
        uHigh: { value: new THREE.Color(palette.high) },
        uOpacity: { value: ringOpacity },
        uTime: { value: phase * 6 },
      },
      scan: {
        uTime: { value: phase * 6 },
        uColor: { value: new THREE.Color('#35DFFF') },
      },
    }),
    [palette, light, ringInner, ringOuter, ringOpacity, phase],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime * timeScale;
    if (spinRef.current) spinRef.current.rotation.y = phase * Math.PI * 2 + t * spinSpeed;
    if (planetMaterial.current) planetMaterial.current.uniforms.uTime.value = t + phase * 10;
    if (atmosphereMaterial.current) atmosphereMaterial.current.uniforms.uTime.value = t;
    if (haloMaterial.current) haloMaterial.current.uniforms.uTime.value = t;
    if (ringMaterial.current) ringMaterial.current.uniforms.uTime.value = t + phase * 6;
    if (scanMaterial.current) scanMaterial.current.uniforms.uTime.value = t;
    if (scanRef.current) {
      scanRef.current.rotation.z = t * 0.12;
      scanRef.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.2) * 0.08;
    }
    if (glowRef.current) {
      glowRef.current.position.y = -radius * 2.45 + Math.sin(t * 0.4 + phase) * 0.06;
      const scale = radius * (2.1 + Math.sin(t * 0.34 + phase) * 0.08);
      glowRef.current.scale.setScalar(scale);
    }
  });

  return (
    <group>
      <group rotation={[0.12, 0, 0.24]}>
        <group ref={spinRef}>
          <mesh>
            <sphereGeometry args={[radius, 96, 96]} />
            <shaderMaterial
              ref={planetMaterial}
              vertexShader={PLANET_VERTEX}
              fragmentShader={PLANET_FRAGMENT}
              uniforms={uniforms.planet}
            />
          </mesh>
          <mesh scale={1.035}>
            <sphereGeometry args={[radius, 72, 72]} />
            <shaderMaterial
              ref={atmosphereMaterial}
              vertexShader={ATMOSPHERE_VERTEX}
              fragmentShader={ATMOSPHERE_FRAGMENT}
              uniforms={uniforms.atmosphere}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>

        <mesh scale={1.1}>
          <sphereGeometry args={[radius, 64, 64]} />
          <shaderMaterial
            ref={haloMaterial}
            vertexShader={ATMOSPHERE_VERTEX}
            fragmentShader={ATMOSPHERE_FRAGMENT}
            uniforms={uniforms.halo}
            transparent
            depthWrite={false}
            side={THREE.BackSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>

        {rings && (
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[ringInner, ringOuter, 192, 1]} />
            <shaderMaterial
              ref={ringMaterial}
              vertexShader={RING_VERTEX}
              fragmentShader={RING_FRAGMENT}
              uniforms={uniforms.ring}
              transparent
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}

        {scanRing && (
          <mesh ref={scanRef} rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[radius * 1.32, radius * 1.335, 160, 1]} />
            <shaderMaterial
              ref={scanMaterial}
              vertexShader={GLOW_VERTEX}
              fragmentShader={SCAN_FRAGMENT}
              uniforms={uniforms.scan}
              transparent
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
      </group>

      {/* A soft reflection glow under the planet adds depth to the scene. */}
      <mesh ref={glowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, -radius * 2.45, 0]}>
        <circleGeometry args={[1, 64]} />
        <shaderMaterial
          vertexShader={GLOW_VERTEX}
          fragmentShader={/* glsl */ `
            varying vec2 vUv;
            void main() {
              float d = length(vUv - 0.5) * 2.0;
              float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.4) * 0.32;
              gl_FragColor = vec4(vec3(0.16, 0.48, 0.92) * a, a);
            }
          `}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
