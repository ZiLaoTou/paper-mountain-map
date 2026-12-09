import * as THREE from 'three';

const TERRAIN_VERT = `
  attribute float shade;
  varying float light;
  varying vec3 world;
  varying vec3 surfaceNormal;
  void main() {
    light = shade;
    surfaceNormal = normal;
    world = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TERRAIN_FRAG = `
  uniform float uMaxHeight;
  uniform vec3 uFocusPos;
  uniform float uFocusRadius;
  uniform float uFocusStrength;
  varying float light;
  varying vec3 world;
  varying vec3 surfaceNormal;

  float contour(float h, float stepSize) {
    float d = abs(fract(h / stepSize + 0.5) - 0.5) * stepSize;
    float pixel = max(fwidth(h), 0.0001);
    return (1.0 - smoothstep(0.1, 1.0, d / pixel))
      * (1.0 - smoothstep(0.35, 0.95, pixel / stepSize));
  }

  void main() {
    float h = world.y / uMaxHeight;
    vec3 paper = vec3(.9098,.9373,.9373);
    vec3 base = mix(paper, vec3(.70,.84,.83), smoothstep(.0,.055,h));
    base = mix(base, vec3(.37,.66,.63), smoothstep(.035,.24,h));
    base = mix(base, vec3(.64,.76,.56), smoothstep(.20,.46,h));
    base = mix(base, vec3(.99,.83,.50), smoothstep(.40,.68,h));
    base = mix(base, vec3(.88,.45,.27), smoothstep(.63,.92,h));
    base = mix(base, vec3(.69,.28,.18), smoothstep(.90,1.,h));
    vec3 n = normalize(surfaceNormal);
    float sun = dot(n, normalize(vec3(-.65,.85,.22)));
    float relief = mix(1., .81 + .35 * sun, smoothstep(.0,.05,h));
    vec3 col = base * relief * light;
    vec2 uv = world.xz / 1.8;
    vec2 grid = abs(fract(uv + .5) - .5) / fwidth(uv);
    col -= .049 * (1. - smoothstep(.0, .92, min(grid.x,grid.y))) * (1. - smoothstep(.0,.04,h));
    float lines = .14 * contour(h,.025) + .23 * contour(h,.1);
    col = mix(col, col * vec3(.40,.48,.48), lines * smoothstep(.002,.014,h));
    col -= .095 * contour(h-.012, 2.);
    float dist = length(world.xz - uFocusPos.xz) / uFocusRadius;
    col += vec3(.06,.07,.035) * exp(-dist * dist) * uFocusStrength;
    col = mix(col, paper, smoothstep(11.5,13.55,max(abs(world.x),abs(world.z))));
    gl_FragColor = vec4(col, 1.);
  }
`;

// Subdivide the stored height field without changing the data used for analysis.
function smoothGrid(rows) {
  function expand(values) {
    const result = [];
    for (let i = 0; i < values.length - 1; i++) {
      const a = values[i - 1] ?? values[i];
      const b = values[i], c = values[i + 1];
      const d = values[i + 2] ?? c;
      result.push(b, THREE.MathUtils.clamp((9 * (b + c) - a - d) / 16, Math.min(b,c), Math.max(b,c)));
    }
    result.push(values.at(-1));
    return result;
  }
  const transpose = grid => grid[0].map((_, i) => grid.map(row => row[i]));
  return transpose(transpose(rows.map(expand)).map(expand));
}

// Approximate sky occlusion and a soft cast shadow from the northwest.
function illumination(grid, x, y, spacing) {
  let shadow = 0;
  for (let offset = -2; offset <= 2; offset++) {
    let horizon = 0;
    for (let d = 1; d < 35; d += 2) {
      const sample = grid[y + Math.round(d * (.34 + offset * .11))]?.[x - d];
      if (sample == null) break;
      horizon = Math.max(horizon, (sample - grid[y][x]) / (d * spacing));
    }
    shadow += THREE.MathUtils.smoothstep(horizon, .22, 1.8);
  }
  return 1 - shadow * .036;
}

export function createTerrainMesh(terrainData) {
  const { extent, max_height: maxH } = terrainData;
  const heights = smoothGrid(smoothGrid(terrainData.heights));
  const N = heights.length;
  const shade = new Float32Array(N * N);
  const positions = new Float32Array(N * N * 3);
  const indices = [];

  for (let iy = 0; iy < N; iy++) {
    const wz = -extent + (iy / (N - 1)) * 2 * extent;
    for (let ix = 0; ix < N; ix++) {
      const wx = -extent + (ix / (N - 1)) * 2 * extent;
      const wy = heights[iy][ix];
      const idx = (iy * N + ix) * 3;
      shade[iy * N + ix] = illumination(heights, ix, iy, 2 * extent / (N - 1));
      positions[idx] = wx;
      positions[idx + 1] = wy;
      positions[idx + 2] = wz;
    }
  }

  for (let iy = 0; iy < N - 1; iy++) {
    for (let ix = 0; ix < N - 1; ix++) {
      const a = iy * N + ix;
      const b = a + 1;
      const c = (iy + 1) * N + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const uniforms = {
    uMaxHeight: { value: maxH || 3.6 },
    uFocusPos: { value: new THREE.Vector3(0, 0, 0) },
    uFocusRadius: { value: 2.8 },
    uFocusStrength: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'terrain';
  return { mesh, uniforms };
}

export function createPassBridges(passes, clusters) {
  const group = new THREE.Group();
  const clusterMap = Object.fromEntries(clusters.map(c => [c.id, c]));
  const bridgeObjects = {};

  passes.forEach(ps => {
    const cA = clusterMap[ps.from_cluster];
    const cB = clusterMap[ps.to_cluster];
    if (!cA || !cB) return;

    const pA = new THREE.Vector3(cA.summit.x, cA.summit.z + 0.08, cA.summit.y);
    const pB = new THREE.Vector3(cB.summit.x, cB.summit.z + 0.08, cB.summit.y);
    const pMid = new THREE.Vector3(ps.saddle.x, ps.saddle.z + 0.22, ps.saddle.y);

    // Slight graceful curve through saddle
    const curve = new THREE.CatmullRomCurve3([pA, pMid, pB]);
    const pts = curve.getPoints(48);
    const geom = new THREE.BufferGeometry().setFromPoints(pts);

    const mat = new THREE.LineDashedMaterial({
      color: 0x3b9b8e,
      dashSize: 0.26,
      gapSize: 0.18,
      transparent: true,
      opacity: 0.72,
    });

    const line = new THREE.Line(geom, mat);
    line.computeLineDistances();
    line.userData = { passId: ps.id };
    group.add(line);

    // Subtle glowing saddle beacon ring right at the pass floor
    const ringGeom = new THREE.RingGeometry(0.14, 0.24, 24);
    ringGeom.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x14b8a6,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.position.set(ps.saddle.x, ps.saddle.z + 0.04, ps.saddle.y);
    group.add(ring);

    bridgeObjects[ps.id] = { line, mat, ring, ringMat, curve, pA, pB, pMid };
  });

  return { group, bridgeObjects };
}

export function createGradientField(gradientArrows) {
  const group = new THREE.Group();

  // Conference density or normalized between-cohort density difference.
  gradientArrows.forEach(a => {
    const dir = new THREE.Vector3(a.dx, 0.12, a.dy).normalize();
    const len = 0.42 + Math.min(a.magnitude, 1.2) * 0.34;
    const isRising = a.surge >= 0;
    const color = isRising ? 0xf97316 : 0x0ea5e9;
    const origin = new THREE.Vector3(a.x, a.z + 0.09, a.y);

    const arrow = new THREE.ArrowHelper(dir, origin, len, color, len * 0.34, len * 0.22);
    arrow.line.material.transparent = true;
    arrow.line.material.opacity = isRising ? 0.52 : 0.32;
    arrow.cone.material.transparent = true;
    arrow.cone.material.opacity = isRising ? 0.65 : 0.4;
    group.add(arrow);
  });

  return group;
}

export function createActiveBridgeHighlight() {
  const group = new THREE.Group();
  group.visible = false;
  return group;
}

export function updateActiveBridgeHighlight(group, curve, colorHex = 0x10b981) {
  while (group.children.length > 0) {
    const ch = group.children[0];
    group.remove(ch);
    if (ch.geometry) ch.geometry.dispose();
    if (ch.material) ch.material.dispose();
  }
  if (!curve) {
    group.visible = false;
    return;
  }

  // Smooth elevated glowing tube across the pass
  const tubeGeom = new THREE.TubeGeometry(curve, 48, 0.045, 8, false);
  const tubeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
  });
  group.add(new THREE.Mesh(tubeGeom, tubeMat));

  // Directional gradient chevrons along the bridge
  [0.25, 0.5, 0.75].forEach(t => {
    const pt = curve.getPoint(t);
    const tan = curve.getTangent(t).normalize();
    const coneGeom = new THREE.ConeGeometry(0.11, 0.28, 12);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const cone = new THREE.Mesh(coneGeom, coneMat);
    cone.position.copy(pt).add(new THREE.Vector3(0, 0.06, 0));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
    group.add(cone);
  });

  group.visible = true;
}
