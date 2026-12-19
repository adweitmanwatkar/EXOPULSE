export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm3(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise3(p);
    p = p * 2.03 + vec3(11.3, 7.1, 5.7);
    amplitude *= 0.5;
  }
  return value;
}
`;

export const PLANET_VERTEX = /* glsl */ `
varying vec3 vPos;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vPos = normalize(position);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const PLANET_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uBands;
uniform float uBandStrength;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uHigh;
uniform vec3 uRim;
uniform vec3 uLightDir;

varying vec3 vPos;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${NOISE_GLSL}

void main() {
  vec3 p = normalize(vPos);
  float drift = uTime * 0.014;

  // Domain-warped flow creates slow-moving cloud bands.
  vec3 warpPos = p * vec3(1.9, 2.6, 1.9) + vec3(uSeed, uSeed * 0.37 - drift, -uSeed * 0.61);
  float warp = fbm3(warpPos);
  float flow = fbm3(p * 4.4 + vec3(uSeed * 1.7, drift * 1.8, uSeed * 0.3));
  float latitude = p.y * uBands + (warp - 0.5) * uBandStrength * 2.6 + uSeed * 0.7;
  float bands = sin(latitude * 3.14159265);
  float mixer = smoothstep(-0.78, 0.86, bands * 0.8 + (flow - 0.5) * 0.95);

  vec3 surface = mix(uDeep, uMid, smoothstep(0.08, 0.72, mixer));
  surface = mix(surface, uHigh, smoothstep(0.62, 1.0, mixer) * 0.78);
  // Bright storm systems.
  float storms = smoothstep(0.58, 0.84, flow * 0.65 + warp * 0.45);
  surface += uHigh * storms * 0.28 * uBandStrength;
  surface *= 0.86 + 0.28 * warp;

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = dot(N, L);
  float day = smoothstep(-0.18, 0.72, ndl);

  vec3 color = surface * (0.028 + 1.05 * day);
  color += uHigh * pow(max(ndl, 0.0), 16.0) * 0.16;

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);
  color += uRim * fresnel * (0.14 + 0.7 * smoothstep(-0.35, 0.65, ndl));

  // Cool night-side tint keeps the dark limb readable.
  color += uDeep * (1.0 - day) * 0.35;

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const ATMOSPHERE_VERTEX = PLANET_VERTEX;

export const ATMOSPHERE_FRAGMENT = /* glsl */ `
uniform vec3 uRim;
uniform vec3 uHigh;
uniform float uIntensity;
uniform float uPower;
uniform vec3 uLightDir;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), uPower);
  float sun = smoothstep(-0.55, 0.55, dot(N, normalize(uLightDir)));
  vec3 color = mix(uRim, uHigh, 0.22) * rim * uIntensity * (0.32 + 0.68 * sun);
  gl_FragColor = vec4(color, clamp(rim * uIntensity * 0.9, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const RING_VERTEX = /* glsl */ `
varying vec2 vLocal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vLocal = position.xy;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const RING_FRAGMENT = /* glsl */ `
uniform float uInner;
uniform float uOuter;
uniform vec3 uRim;
uniform vec3 uHigh;
uniform float uOpacity;
uniform float uTime;

varying vec2 vLocal;

void main() {
  float radius = length(vLocal);
  float t = clamp((radius - uInner) / (uOuter - uInner), 0.0, 1.0);
  float bandA = 0.5 + 0.5 * sin(t * 96.0 + uTime * 0.04);
  float bandB = 0.5 + 0.5 * sin(t * 41.0 + 1.3);
  float density = 0.45 + 0.32 * bandA + 0.23 * bandB;
  // Two narrow gaps.
  float gapA = smoothstep(0.0, 0.022, abs(t - 0.34));
  float gapB = smoothstep(0.0, 0.03, abs(t - 0.63));
  float edge = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.9, 1.0, t));
  density *= mix(0.08, 1.0, gapA) * mix(0.12, 1.0, gapB) * edge;
  vec3 color = mix(uRim, uHigh, smoothstep(0.25, 0.9, density));
  gl_FragColor = vec4(color, clamp(density * uOpacity, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
uniform float uScale;
varying vec3 vColor;
varying float vTwinkle;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = aSize * uPixelRatio * uScale * (42.0 / max(3.0, -mvPosition.z));
  vColor = aColor;
  vTwinkle = 0.72 + 0.28 * sin(uTime * (0.5 + aPhase * 0.9) + aPhase * 21.0);
}
`;

export const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vTwinkle;

void main() {
  float distanceToCenter = length(gl_PointCoord - vec2(0.5));
  float alpha = smoothstep(0.5, 0.02, distanceToCenter);
  alpha = pow(alpha, 2.4);
  gl_FragColor = vec4(vColor * (0.75 + 0.55 * vTwinkle), alpha * vTwinkle);
  #include <colorspace_fragment>
}
`;

export const NEBULA_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const NEBULA_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;

${NOISE_GLSL}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(1.85, 1.0);
  float t = uTime * 0.008;

  float n1 = fbm3(vec3(p * 1.7 + vec2(t, 0.15), 0.0));
  float n2 = fbm3(vec3(p * 3.4 + vec2(-t * 1.3, 0.7), 2.3));
  float n3 = fbm3(vec3(p * 6.0 + vec2(t * 0.5, -0.3), 5.1));

  vec3 base = vec3(0.006, 0.010, 0.032);
  float cloud = smoothstep(0.36, 0.82, n1 * 0.62 + n2 * 0.48);
  float wisps = smoothstep(0.42, 0.78, n2 * 0.6 + n3 * 0.5);

  vec3 violet = vec3(0.17, 0.10, 0.42);
  vec3 cyan = vec3(0.035, 0.26, 0.36);
  vec3 col = mix(base, violet, cloud * 0.52);
  col = mix(col, cyan, wisps * cloud * 0.5);

  // Soft galactic band and a warm glow toward the star.
  float band = exp(-pow((p.y + 0.06 - p.x * 0.18) * 3.0, 2.0));
  col += vec3(0.06, 0.08, 0.18) * band * (0.55 + 0.45 * n2);
  float starGlow = exp(-length((uv - vec2(0.42, 0.7)) * vec2(1.0, 1.35)) * 5.2);
  col += vec3(0.10, 0.22, 0.38) * starGlow * 0.8;

  // Vignette so the typography area stays deep and readable.
  float vignette = smoothstep(0.95, 0.28, length((uv - 0.5) * vec2(1.25, 1.1)));
  col *= 0.45 + 0.55 * vignette;
  col += (hash31(vec3(gl_FragCoord.xy, 1.0)) - 0.5) * 0.008;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const GLOW_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float d = length(c);
  float core = exp(-d * 30.0);
  float halo = exp(-d * 8.0) * 0.42;
  float streak = exp(-abs(c.y) * 90.0) * exp(-abs(c.x) * 5.0) * 0.42;
  float a = clamp(core * 1.4 + halo + streak, 0.0, 1.0);
  vec3 col = mix(vec3(0.32, 0.62, 1.0), vec3(1.0, 0.95, 0.88), clamp(core * 2.2, 0.0, 1.0));
  gl_FragColor = vec4(col * (0.7 + 0.8 * core), a * 0.9);
  #include <colorspace_fragment>
}
`;

export const SCAN_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
void main() {
  float angle = atan(vUv.y - 0.5, vUv.x - 0.5);
  float segments = 0.55 + 0.45 * step(0.25, fract(angle * 3.8197 + uTime * 0.12));
  gl_FragColor = vec4(uColor, 0.5 * segments);
}
`;

export const SCAN_VERTEX = GLOW_VERTEX;
