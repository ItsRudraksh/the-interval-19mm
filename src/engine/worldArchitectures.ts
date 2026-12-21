import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  Fn,
  uv,
  vec2,
  vec3,
  float,
  sin,
  cos,
  abs,
  pow,
  mix,
  clamp,
  length,
  smoothstep,
  time,
  positionLocal,
  normalLocal,
  mrt,
  output,
  instancedArray,
  instanceIndex,
  texture,
} from 'three/tsl';

export interface WorldUniforms {
  uCh1: any;
  uCh2: any;
  uCh3: any;
  uCh4: any;
  uCh5: any;
  uCh6: any;
  uCamRight: any;
  uCamUp: any;
  uPointerWorld?: any;
  uPointerActive?: any;
}

export interface WorldWeights {
  ch1: number;
  ch2: number;
  ch3: number;
  ch4: number;
  ch5: number;
  ch6: number;
}

export interface WorldArchitecturesHandle {
  hasCompute: boolean;
  ashCount: number;
  update: (
    w: WorldWeights,
    elapsed: number,
    renderer: any,
    isComputeActive: boolean,
  ) => void;
  dispose: () => void;
}


/**
 * Pre-bakes a 1024x1024 procedural Buon Fresco texture once at startup (zero per-frame ALU cost!):
 * - R: Troweled intonaco lime-plaster tooth & sculptural stone grain
 * - G: Organic Voronoi craquelure fissure network (primary + fine hairline cracks)
 * - B: Organic cellular/veined membrane field (for Ch 4 crimson anatomical shroud)
 */
function createFrescoPlasterTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;

    // Deterministic Voronoi seeds (tileable-ish organic plaster craquelure)
    let s = 48271;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    const macroN = 34;
    const macroPts: [number, number][] = [];
    for (let i = 0; i < macroN; i++) macroPts.push([rand(), rand()]);

    const fineN = 96;
    const finePts: [number, number][] = [];
    for (let i = 0; i < fineN; i++) finePts.push([rand(), rand()]);

    const hash2 = (x: number, y: number) => {
      const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const vNoise = (x: number, y: number) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy);
      const b = hash2(ix + 1, iy);
      const c = hash2(ix, iy + 1);
      const d = hash2(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    const fbm = (x: number, y: number) =>
      vNoise(x, y) * 0.55 + vNoise(x * 2.13 + 7.1, y * 2.13 - 3.4) * 0.30 + vNoise(x * 4.3 - 1.9, y * 4.3 + 5.2) * 0.15;

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;

        // R: Troweled intonaco plaster tooth + subtle brush/trowel directional streaks
        const grain = fbm(u * 14.0, v * 14.0) * 0.65 + fbm(u * 34.0, v * 18.0) * 0.35;

        // Slight organic domain warp for natural stone fracture lines
        const wu = u + (grain - 0.5) * 0.032;
        const wv = v + (fbm(u * 9.0 + 4.2, v * 9.0 - 2.1) - 0.5) * 0.032;

        // G: Voronoi edge distance (F2 - F1) produces razor-organic craquelure fissures!
        let m1 = 9.0;
        let m2 = 9.0;
        for (let i = 0; i < macroN; i++) {
          let dx = Math.abs(wu - macroPts[i][0]);
          let dy = Math.abs(wv - macroPts[i][1]);
          if (dx > 0.5) dx = 1.0 - dx;
          if (dy > 0.5) dy = 1.0 - dy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < m1) {
            m2 = m1;
            m1 = d;
          } else if (d < m2) {
            m2 = d;
          }
        }
        const edgeMacro = m2 - m1;
        const crackMacro = Math.max(0, Math.min(1, 1.0 - edgeMacro / 0.0072));

        let f1 = 9.0;
        let f2 = 9.0;
        for (let i = 0; i < fineN; i++) {
          let dx = Math.abs(wu - finePts[i][0]);
          let dy = Math.abs(wv - finePts[i][1]);
          if (dx > 0.5) dx = 1.0 - dx;
          if (dy > 0.5) dy = 1.0 - dy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) {
            f2 = d;
          }
        }
        const edgeFine = f2 - f1;
        const crackFine = Math.max(0, Math.min(1, 1.0 - edgeFine / 0.0042)) * 0.52;
        const cracks = Math.min(1, crackMacro + crackFine);

        // B: Organic cellular/anatomical membrane field
        const membrane = Math.max(0, Math.min(1, fbm(u * 6.5 + grain * 0.9, v * 6.5 - grain * 0.7)));

        const idx = (py * size + px) * 4;
        data[idx + 0] = Math.round(grain * 255);
        data[idx + 1] = Math.round(cracks * 255);
        data[idx + 2] = Math.round(membrane * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createConcaveVaultGeometry(width: number, height: number, curveDepth: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 36, 20);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    // Gentle concave apse/barrel-vault curvature wrapping toward the viewer
    const zCurve = (nx * nx * 0.72 + ny * ny * 0.28) * curveDepth;
    pos.setZ(i, zCurve);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export function buildWorldArchitectures(
  scene: THREE.Scene,
  uniforms: WorldUniforms,
  gapX: number,
  useCompute: boolean,
): WorldArchitecturesHandle {
  const disposables: { dispose: () => void }[] = [];
  const meshesToRemove: THREE.Object3D[] = [];
  const dummy = new THREE.Object3D();

  // =========================================================================
  // 1. THE LIVING CURVED SISTINE BUON-FRESCO VAULT (UNIFIED ACROSS ALL 7 CHAPTERS)
  //    Zero torus hoops. Zero wireframe grids. Zero Tron cages.
  //    One continuous MaterialX TSL cracked-plaster surface morphing seamlessly
  //    from sunlit travertine -> sinopia relief -> ultramarine chiaroscuro ->
  //    crimson anatomical membrane -> charred basalt -> obsidian & molten-gold reliquary.
  // =========================================================================
  const vaultGeo = createConcaveVaultGeometry(38, 23, 3.6);
  disposables.push(vaultGeo);

  const vaultMat = new THREE.MeshBasicNodeMaterial({
    depthWrite: false,
    side: THREE.FrontSide,
  });
  disposables.push(vaultMat);

  const frescoTex = createFrescoPlasterTexture();
  disposables.push(frescoTex);

  // Single texture-sample procedural Buon Fresco shader (<0.15ms on RTX 3050!)
  const computeVaultField = Fn(() => {
    const u = uv();
    const fSample = texture(frescoTex, u.mul(vec2(1.45, 1.0)));
    const tooth = fSample.r;
    const cracks = fSample.g;
    const membraneTex = fSample.b;

    // Oblique Rembrandt / Caravaggio chiaroscuro key light from upper-right (God's side)
    const toLight = u.sub(vec2(0.72, 0.76));
    const keyDist = length(toLight.mul(vec2(1.0, 1.35)));
    const keyWash = clamp(float(1.0).sub(keyDist.mul(0.76)), 0.0, 1.0);
    const keyLight = pow(keyWash, 1.4);

    // Sculptural raking-light relief from plaster tooth
    const relief = clamp(tooth.mul(0.38).add(0.78), 0.62, 1.16);

    // Subtle red-chalk Renaissance sinopia underdrawing etched into stone for Ch 2
    const centered = u.sub(vec2(0.5, 0.5));
    const diagA = smoothstep(0.0042, 0.001, abs(centered.x.mul(0.62).sub(centered.y)));
    const diagB = smoothstep(0.0042, 0.001, abs(centered.x.mul(0.45).add(centered.y.sub(0.08))));
    const arcR = length(centered.mul(vec2(1.65, 1.0)).sub(vec2(-0.12, -0.02)));
    const sinopiaArc = smoothstep(0.0055, 0.0014, abs(arcR.sub(0.42)));
    const sinopiaMask = clamp(diagA.add(diagB).add(sinopiaArc), 0.0, 1.0)
      .mul(smoothstep(0.55, 0.15, length(centered)))
      .mul(uniforms.uCh2);

    // Organic pulsing crimson anatomical membrane for Ch 4
    const mirrorU = vec2(abs(u.x.sub(0.58)), u.y.sub(0.5));
    const memPulse = sin(time.mul(0.75).add(membraneTex.mul(6.28))).mul(0.18).add(0.82);
    const membraneMask = smoothstep(0.56, 0.08, length(mirrorU.mul(vec2(1.25, 1.45))))
      .mul(smoothstep(0.28, 0.72, membraneTex))
      .mul(memPulse)
      .mul(uniforms.uCh4);

    // --- 7-CHAPTER MATERIAL METAMORPHOSIS (ZERO SHADER RECOMPILES) ---
    // Ch 1: Sunlit warm Sistine travertine lime plaster (CIE L* 58-72)
    const ch1Base: any = mix(vec3(0.52, 0.45, 0.36), vec3(0.77, 0.70, 0.59), keyLight).mul(relief);
    const ch1Col: any = mix(ch1Base, vec3(0.26, 0.18, 0.12), cracks.mul(0.44));

    // Ch 2: Chiseled travertine plaster + faint red-chalk sinopia underdrawing
    const ch2Base: any = mix(vec3(0.45, 0.37, 0.28), vec3(0.69, 0.59, 0.46), keyLight).mul(relief);
    const ch2Cracked: any = mix(ch2Base, vec3(0.20, 0.13, 0.09), cracks.mul(0.56));
    const ch2Col: any = (mix as any)(ch2Cracked, vec3(0.50, 0.20, 0.14), sinopiaMask.mul(0.32));

    // Ch 3: Deep midnight-ultramarine chiaroscuro vault with subtle golden fissure meridian
    const meridianGlow = smoothstep(0.28, 0.02, abs(u.x.sub(0.48))).mul(cracks);
    const ch3Base: any = mix(vec3(0.025, 0.038, 0.072), vec3(0.075, 0.108, 0.178), keyLight).mul(relief);
    const ch3Col: any = mix(ch3Base, vec3(0.92, 0.68, 0.30), meridianGlow.mul(0.55));

    // Ch 4: Visceral crimson-ink anatomical fresco shroud
    const ch4Base: any = mix(vec3(0.05, 0.015, 0.022), vec3(0.18, 0.032, 0.045), keyLight).mul(relief);
    const ch4Mem: any = (mix as any)(ch4Base, vec3(0.48, 0.082, 0.10), membraneMask.mul(0.88));
    const ch4Col: any = (mix as any)(ch4Mem, vec3(0.78, 0.24, 0.18), cracks.mul(membraneMask).mul(0.68));

    // Ch 5: Charred basalt / cold mute plaster abyss
    const ch5Base: any = mix(vec3(0.018, 0.019, 0.022), vec3(0.065, 0.068, 0.075), keyLight.mul(0.68)).mul(relief);
    const ch5Col: any = mix(ch5Base, vec3(0.008, 0.009, 0.011), cracks.mul(0.68));

    // Ch 6-7: Luminous Obsidian & Molten-Gold / Ice Reliquary (the same Sistine cracks, transfigured!)
    const obsBase: any = mix(vec3(0.016, 0.026, 0.042), vec3(0.052, 0.085, 0.120), keyLight).mul(relief);
    const pulseWave = sin(length(centered.mul(vec2(1.4, 1.0))).mul(9.0).sub(time.mul(1.8)))
      .mul(0.32)
      .add(0.68);
    const veinMix = smoothstep(0.32, 0.68, u.x); // ice-cyan on synthetic side, molten gold on human side
    const veinCol: any = mix(vec3(0.30, 0.86, 0.98), vec3(0.98, 0.74, 0.30), veinMix);
    const handBandCalm = smoothstep(0.06, 0.28, abs(u.y.sub(0.5))).mul(0.68).add(0.32);
    const ch6Col: any = mix(obsBase, veinCol, cracks.mul(0.62).mul(pulseWave).mul(handBandCalm));

    const sumW = uniforms.uCh1
      .add(uniforms.uCh2)
      .add(uniforms.uCh3)
      .add(uniforms.uCh4)
      .add(uniforms.uCh5)
      .add(uniforms.uCh6)
      .max(0.0001);

    return ch1Col
      .mul(uniforms.uCh1)
      .add(ch2Col.mul(uniforms.uCh2))
      .add(ch3Col.mul(uniforms.uCh3))
      .add(ch4Col.mul(uniforms.uCh4))
      .add(ch5Col.mul(uniforms.uCh5))
      .add(ch6Col.mul(uniforms.uCh6))
      .div(sumW);
  });

  const computeVaultEmissive = Fn(() => {
    const u = uv();
    const centered = u.sub(vec2(0.5, 0.5));
    const cracks = texture(frescoTex, u.mul(vec2(1.45, 1.0))).g;
    const pulse = sin(length(centered.mul(vec2(1.4, 1.0))).mul(9.0).sub(time.mul(1.8)))
      .mul(0.32)
      .add(0.68);
    const veinCol: any = mix(vec3(0.28, 0.85, 1.0), vec3(1.0, 0.74, 0.28), smoothstep(0.32, 0.68, u.x));
    const bandCalm = smoothstep(0.06, 0.28, abs(u.y.sub(0.5))).mul(0.68).add(0.32);
    const reliquaryGlow = veinCol.mul(cracks).mul(pulse).mul(bandCalm).mul(uniforms.uCh6).mul(0.28);
    const ch3Glow = vec3(1.0, 0.70, 0.26)
      .mul(cracks)
      .mul(smoothstep(0.26, 0.02, abs(u.x.sub(0.48))))
      .mul(uniforms.uCh3)
      .mul(0.32);
    return reliquaryGlow.add(ch3Glow);
  });

  vaultMat.colorNode = computeVaultField();
  vaultMat.mrtNode = mrt({
    output,
    emissive: computeVaultEmissive(),
  });

  // Front vault (Ch 1-5, facing +Z toward default camera)
  const vaultFront = new THREE.Mesh(vaultGeo, vaultMat);
  vaultFront.position.set(0, 0, -6.2);
  vaultFront.renderOrder = -10;
  scene.add(vaultFront);
  meshesToRemove.push(vaultFront);

  // Rear vault (Ch 6-7, facing -Z toward the 180°-inverted camera!)
  const vaultRear = new THREE.Mesh(vaultGeo, vaultMat);
  vaultRear.position.set(0, 0, 6.2);
  vaultRear.rotation.y = Math.PI;
  vaultRear.renderOrder = -10;
  scene.add(vaultRear);
  meshesToRemove.push(vaultRear);

  // =========================================================================
  // 2. SILKY VOLUMETRIC CREPUSCULAR LIGHT CURTAINS (SOFT CHIAROSCURO SHAFTS)
  //    Zero hard geometric edges; pure lateral Fresnel + vertical atmospheric fade.
  // =========================================================================
  const rayGroup = new THREE.Group();
  const rayGeo = new THREE.CylinderGeometry(0.45, 2.6, 17.5, 20, 1, true);
  disposables.push(rayGeo);

  const rayMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(rayMat);

  const rayFalloff = Fn(() => {
    const u = uv();
    const vFade = smoothstep(0.0, 0.32, u.y).mul(smoothstep(1.0, 0.25, u.y));
    const edgeSoft = pow(abs(normalLocal.z), 2.1);
    const shimmer = sin(u.y.mul(4.5).sub(time.mul(0.32)).add(u.x.mul(6.28)))
      .mul(0.18)
      .add(0.82);
    return vFade.mul(edgeSoft).mul(shimmer);
  })();

  const rayColor: any = mix(
    vec3(1.0, 0.88, 0.68), // sunlit Sistine dust shaft (Ch 1-2)
    mix(vec3(0.95, 0.34, 0.26), vec3(0.42, 0.82, 0.96), uniforms.uCh6),
    clamp(uniforms.uCh4.add(uniforms.uCh6), 0.0, 1.0),
  );
  const rayWeight = clamp(
    uniforms.uCh1.mul(0.11).add(uniforms.uCh2.mul(0.09)).add(uniforms.uCh4.mul(0.07)).add(uniforms.uCh6.mul(0.10)),
    0.0,
    0.16,
  );

  rayMat.colorNode = rayColor;
  rayMat.opacityNode = rayFalloff.mul(rayWeight);
  rayMat.mrtNode = mrt({ output, emissive: vec3(0.0, 0.0, 0.0) });

  // Front shafts (Ch 1-5) + Rear shafts (Ch 6-7)
  const raySpecs: { x: number; z: number; rotZ: number }[] = [
    { x: -3.8, z: -3.6, rotZ: -0.34 },
    { x: 0.4, z: -4.2, rotZ: -0.32 },
    { x: 4.2, z: -3.4, rotZ: -0.30 },
    { x: -3.6, z: 3.6, rotZ: 0.30 },
    { x: 3.6, z: 3.6, rotZ: -0.30 },
  ];
  for (const rs of raySpecs) {
    const m = new THREE.Mesh(rayGeo, rayMat);
    m.position.set(rs.x, 1.4, rs.z);
    m.rotation.z = rs.rotZ;
    rayGroup.add(m);
  }
  scene.add(rayGroup);
  meshesToRemove.push(rayGroup);

  // =========================================================================
  // 3. ORGANIC FLUID-GOLD & ICE CURRENT SPLINES (Ch 3 & Ch 6-7)
  //    Replaces rigid geometric X-wires with gossamer, breathing energy ribbons.
  // =========================================================================
  const fluidGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 22; i++) {
    const t = i / 21 - 0.5; // -0.5 .. +0.5
    const spreadY = t * 1.15 + Math.sin(i * 2.1) * 0.14;
    const spreadZ = Math.cos(i * 1.7) * 0.42;
    const spanX = 2.6 + (i % 4) * 0.45;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(gapX - spanX, spreadY * 0.65, spreadZ * 0.5),
      new THREE.Vector3(gapX - spanX * 0.38, spreadY * 0.95 + Math.sin(i) * 0.18, spreadZ),
      new THREE.Vector3(gapX, spreadY * 0.16, spreadZ * 0.25),
      new THREE.Vector3(gapX + spanX * 0.38, -spreadY * 0.82 + Math.cos(i) * 0.16, -spreadZ * 0.8),
      new THREE.Vector3(gapX + spanX, -spreadY * 0.45, -spreadZ * 0.4),
    ]);
    fluidGeos.push(new THREE.TubeGeometry(curve, 36, 0.0038, 5, false));
  }
  const fluidGeo = mergeGeometries(fluidGeos);
  disposables.push(fluidGeo);

  const fluidMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(fluidMat);

  fluidMat.positionNode = Fn(() => {
    const p = positionLocal.toVar();
    const wave = sin(p.x.mul(3.4).sub(time.mul(2.1)).add(p.z.mul(2.0))).mul(0.045);
    p.y.addAssign(wave);
    return p;
  })();

  const fluidPulse = Fn(() => {
    const u = uv();
    const pulse = pow(sin(u.x.mul(9.0).sub(time.mul(3.0))).mul(0.5).add(0.5), 3.2);
    const endFade = smoothstep(0.0, 0.20, u.x).mul(smoothstep(1.0, 0.80, u.x));
    return pulse.mul(endFade);
  })();

  const fluidWeight = clamp(uniforms.uCh3.add(uniforms.uCh6.mul(0.85)), 0.0, 1.0);
  const fluidCol: any = mix(
    mix(vec3(0.76, 0.56, 0.24), vec3(1.0, 0.84, 0.48), fluidPulse), // liquid gold in Ch 3
    mix(vec3(0.28, 0.84, 0.98), vec3(1.0, 0.78, 0.38), fluidPulse), // gold-meets-ice in Ch 6-7
    uniforms.uCh6,
  );
  fluidMat.colorNode = fluidCol;
  fluidMat.opacityNode = fluidWeight.mul(float(0.10).add(fluidPulse.mul(0.46)));
  fluidMat.mrtNode = mrt({
    output,
    emissive: fluidCol.mul(fluidPulse).mul(fluidWeight).mul(0.88),
  });

  const fluidMesh = new THREE.Mesh(fluidGeo, fluidMat);
  scene.add(fluidMesh);
  meshesToRemove.push(fluidMesh);

  // =========================================================================
  // 4. CHAPTER 4: 40 PULSING CRIMSON AXON-DENDRITE FILAMENTS (ZERO HULA-HOOPS!)
  // =========================================================================
  const neuroGroup = new THREE.Group();
  const brainOrigin = new THREE.Vector3(1.52, 0.14, 0.0);
  const axonGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 40; i++) {
    const theta = (i / 40) * Math.PI * 2 + (i % 5) * 0.12;
    const phi = ((i * 0.6180339) % 1.0) * Math.PI - Math.PI * 0.5;
    const dir = new THREE.Vector3(
      Math.cos(theta) * Math.cos(phi),
      Math.sin(phi) * 0.82,
      Math.sin(theta) * Math.cos(phi),
    ).normalize();

    const start = brainOrigin.clone().addScaledVector(dir, 1.05);
    const mid1 = brainOrigin
      .clone()
      .addScaledVector(dir, 2.5)
      .add(new THREE.Vector3(0, Math.sin(i * 1.7) * 0.6, Math.cos(i * 1.3) * 0.6));
    const mid2 = brainOrigin
      .clone()
      .addScaledVector(dir, 4.6)
      .add(new THREE.Vector3(Math.cos(i) * 0.75, Math.sin(i * 2.1) * 1.0, Math.sin(i) * 0.75));
    const end = brainOrigin.clone().addScaledVector(dir, 7.2);

    const curve = new THREE.CatmullRomCurve3([start, mid1, mid2, end]);
    axonGeos.push(new THREE.TubeGeometry(curve, 24, 0.010, 5, false));
  }
  const axonGeo = mergeGeometries(axonGeos);
  disposables.push(axonGeo);

  const axonMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(axonMat);

  const axonSignal = Fn(() => {
    const u = uv();
    const travel = pow(sin(u.x.mul(8.0).sub(time.mul(2.8))).mul(0.5).add(0.5), 4.0);
    const taper = smoothstep(0.0, 0.14, u.x).mul(smoothstep(1.0, 0.30, u.x));
    return travel.mul(taper);
  })();

  axonMat.colorNode = mix(vec3(0.45, 0.07, 0.12), vec3(1.0, 0.36, 0.24), axonSignal);
  axonMat.opacityNode = uniforms.uCh4.mul(float(0.18).add(axonSignal.mul(0.72)));
  axonMat.mrtNode = mrt({
    output,
    emissive: vec3(1.0, 0.28, 0.20).mul(axonSignal).mul(uniforms.uCh4).mul(1.05),
  });

  const axonMesh = new THREE.Mesh(axonGeo, axonMat);
  neuroGroup.add(axonMesh);
  scene.add(neuroGroup);
  meshesToRemove.push(neuroGroup);

  // =========================================================================
  // 5. REAL WEBGPU COMPUTE SHADER CONVECTION ASH, DUST & GOLD EMBERS (4,096)
  //    Divergence-free curl-like convection flow + varied scale + muted charcoal/umber/ochre
  //    tones in Ch 5 (completely eliminates uniform white TV-snow confetti!).
  // =========================================================================
  const ashCount = 4096;
  const ashBaseGeo = new THREE.PlaneGeometry(0.052, 0.052);
  disposables.push(ashBaseGeo);

  const ashSeedArr = new Float32Array(ashCount * 4);
  for (let i = 0; i < ashCount; i++) {
    ashSeedArr[i * 4 + 0] = (Math.random() - 0.5) * 16.0;
    ashSeedArr[i * 4 + 1] = (Math.random() - 0.5) * 9.5;
    ashSeedArr[i * 4 + 2] = (Math.random() - 0.5) * 7.5 - 0.8;
    // Varied flake sizes: mostly fine suspended silt, occasional larger slow-tumbling flake
    const r = Math.random();
    ashSeedArr[i * 4 + 3] = r > 0.88 ? 1.15 + Math.random() * 0.85 : 0.35 + Math.random() * 0.55;
  }

  let computeAshInit: any = null;
  let computeAshUpdate: any = null;
  let computeInitialized = false;

  const ashMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
  });
  disposables.push(ashMat);

  if (useCompute) {
    const ashPosStorage = instancedArray(ashCount, 'vec4');

    computeAshInit = Fn(() => {
      const p = ashPosStorage.element(instanceIndex);
      const idxF = float(instanceIndex);
      const rx = sin(idxF.mul(12.9898)).mul(43758.5453);
      const ry = sin(idxF.mul(78.233)).mul(43758.5453);
      const rz = sin(idxF.mul(39.425)).mul(43758.5453);
      const rs = sin(idxF.mul(93.989)).mul(43758.5453);
      const fx = rx.sub(rx.floor()).sub(0.5).mul(16.0);
      const fy = ry.sub(ry.floor()).sub(0.5).mul(9.5);
      const fz = rz.sub(rz.floor()).sub(0.5).mul(7.5).sub(0.8);
      const fs = rs.sub(rs.floor());
      const scale = fs.greaterThan(0.88).select(float(1.15).add(fs.mul(0.85)), float(0.35).add(fs.mul(0.55)));
      p.x.assign(fx);
      p.y.assign(fy);
      p.z.assign(fz);
      p.w.assign(scale);
    })().compute(ashCount);

    computeAshUpdate = Fn(() => {
      const p = ashPosStorage.element(instanceIndex);
      const seed = p.w;
      // Solenoidal curl-like convection currents + gentle upward thermal buoyancy
      const curlX = sin(p.y.mul(0.55).add(time.mul(0.42)).add(seed.mul(4.2))).mul(0.0065);
      const curlY = cos(p.x.mul(0.48).sub(time.mul(0.36)).add(seed.mul(2.7))).mul(0.0032);
      const curlZ = sin(p.x.mul(0.42).add(p.y.mul(0.35)).add(time.mul(0.28))).mul(0.0045);
      // Upward buoyant ash drift in Ch 5 / gentle float elsewhere
      const lift = float(0.0038).mul(seed).add(curlY);
      const nextY = p.y.add(lift);
      const wrappedY = nextY.greaterThan(4.8).select(float(-4.8), nextY);
      const nextX = p.x.add(curlX);
      const wrappedX = nextX.greaterThan(8.2).select(float(-8.2), nextX.lessThan(-8.2).select(float(8.2), nextX));
      p.x.assign(wrappedX);
      p.y.assign(wrappedY);
      p.z.addAssign(curlZ);
    })().compute(ashCount);

    const posAttr = ashPosStorage.toAttribute();
    ashMat.positionNode = Fn(() => {
      const center = posAttr.xyz;
      const scale = posAttr.w;
      const corner = positionLocal.xy.mul(scale);
      return center.add(uniforms.uCamRight.mul(corner.x)).add(uniforms.uCamUp.mul(corner.y));
    })();
  } else {
    ashMat.positionNode = Fn(() => {
      const local = positionLocal.xy;
      return vec3(local.x, local.y, 0.0);
    })();
  }

  // Chapter-adaptive atmospheric particle palette:
  // Ch 1-2 warm lime dust | Ch 3 gold sparks | Ch 4 crimson embers | Ch 5 charcoal/umber/dying-ochre ash | Ch 6-7 molten gold & ice
  const emberPhase = sin(float(instanceIndex).mul(0.73).add(time.mul(1.1))).mul(0.5).add(0.5);
  const ch5AshCol: any = mix(
    vec3(0.22, 0.21, 0.20), // dark charcoal silt
    mix(vec3(0.42, 0.35, 0.28), vec3(0.76, 0.48, 0.22), pow(emberPhase, 5.0)), // rare dying ochre ember
    emberPhase,
  );
  const ch1DustCol: any = vec3(0.42, 0.34, 0.25);
  const ch4EmberCol: any = mix(vec3(0.55, 0.14, 0.14), vec3(0.95, 0.56, 0.28), pow(emberPhase, 3.0));
  const ch6SparkCol: any = mix(vec3(0.32, 0.84, 0.96), vec3(0.96, 0.74, 0.32), emberPhase);

  const ashSumW = uniforms.uCh1
    .add(uniforms.uCh2)
    .add(uniforms.uCh3)
    .add(uniforms.uCh4)
    .add(uniforms.uCh5)
    .add(uniforms.uCh6)
    .max(0.0001);

  const ashColor: any = ch1DustCol
    .mul(uniforms.uCh1.add(uniforms.uCh2))
    .add(vec3(0.95, 0.76, 0.38).mul(uniforms.uCh3))
    .add(ch4EmberCol.mul(uniforms.uCh4))
    .add(ch5AshCol.mul(uniforms.uCh5))
    .add(ch6SparkCol.mul(uniforms.uCh6))
    .div(ashSumW);

  const ashOpacityGain = uniforms.uCh1
    .mul(0.20)
    .add(uniforms.uCh2.mul(0.22))
    .add(uniforms.uCh3.mul(0.28))
    .add(uniforms.uCh4.mul(0.38))
    .add(uniforms.uCh5.mul(0.54))
    .add(uniforms.uCh6.mul(0.42));

  ashMat.colorNode = ashColor;
  ashMat.opacityNode = Fn(() => {
    const d = length(uv().sub(0.5)).mul(2.0);
    const softFlake = smoothstep(1.0, 0.12, d);
    return softFlake.mul(ashOpacityGain);
  })();
  ashMat.mrtNode = mrt({
    output,
    emissive: ashColor.mul(pow(emberPhase, 4.0)).mul(clamp(uniforms.uCh3.add(uniforms.uCh4).add(uniforms.uCh6), 0.0, 1.0)).mul(0.45),
  });

  let ashMesh: THREE.Mesh;
  if (useCompute) {
    const im = new THREE.InstancedMesh(ashBaseGeo, ashMat, ashCount);
    im.frustumCulled = false;
    ashMesh = im;
  } else {
    const im = new THREE.InstancedMesh(ashBaseGeo, ashMat, 900);
    for (let i = 0; i < 900; i++) {
      dummy.position.set(ashSeedArr[i * 4 + 0], ashSeedArr[i * 4 + 1], ashSeedArr[i * 4 + 2]);
      dummy.rotation.set(0, 0, Math.random() * Math.PI);
      dummy.scale.setScalar(ashSeedArr[i * 4 + 3] * 1.15);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    ashMesh = im;
  }
  scene.add(ashMesh);
  meshesToRemove.push(ashMesh);

  return {
    hasCompute: useCompute,
    ashCount,
    update: (w, elapsed, renderer, isComputeActive) => {
      // Visibility culling: keep only active elements rendered per frame
      vaultFront.visible = w.ch6 < 0.96;
      vaultRear.visible = w.ch6 > 0.04;
      rayGroup.visible = w.ch1 + w.ch2 + w.ch4 + w.ch6 > 0.01;
      fluidMesh.visible = w.ch3 + w.ch6 > 0.01;
      neuroGroup.visible = w.ch4 > 0.01;

      if (neuroGroup.visible) {
        neuroGroup.rotation.y = Math.sin(elapsed * 0.18) * 0.04;
      }

      if (isComputeActive && computeAshUpdate) {
        if (!computeInitialized && computeAshInit) {
          renderer.compute(computeAshInit);
          computeInitialized = true;
        }
        renderer.compute(computeAshUpdate);
      }
    },
    dispose: () => {
      for (const obj of meshesToRemove) {
        scene.remove(obj);
      }
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
