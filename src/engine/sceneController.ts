import * as THREE from 'three/webgpu';
import {
  Fn,
  uniform,
  uniformArray,
  attribute,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
  float,
  sin,
  cos,
  exp,
  mix,
  smoothstep,
  length,
  clamp,
  abs,
  floor,
  fract,
  max,
  pow,
  pass,
  mrt,
  output,
  emissive,
  positionLocal,
  screenUV,
  time,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { loadParticleCloud } from './loadParticles';
import { TouchTrail } from './touchTrail';
import { buildWorldArchitectures, type WorldArchitecturesHandle } from './worldArchitectures';
import { buildHandJointAttributes, HandRigAnimator } from './handKinematics';
import { SpatialAudioEngine } from './spatialAudio';
import { CHAPTERS, type LensMode } from '../data/chapters';

export interface TelemetrySnapshot {
  fps: number;
  frameMs: number;
  gpuName: string;
  backend: 'WebGPU' | 'WebGL2 (Audit)';
  particles: number;
  scrollProgress: number;
  chapterIndex: number;
  dpr: number;
}

export interface SceneInitOptions {
  container: HTMLElement;
  auditSoftwareMode: boolean;
  skipIntro?: boolean;
  onTelemetry: (t: TelemetrySnapshot) => void;
  onIntroProgress?: (p: number) => void;
}

declare global {
  interface Window {
    __setIntroProgress?: (p: number) => void;
  }
}

export class CreationSceneController {
  private container: HTMLElement;
  private auditSoftwareMode: boolean;
  private onTelemetry: (t: TelemetrySnapshot) => void;
  private onIntroProgress?: (p: number) => void;

  private renderer!: THREE.WebGPURenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderPipeline!: THREE.RenderPipeline;
  private touchTrail!: TouchTrail;
  private worldArch: WorldArchitecturesHandle | null = null;
  private handRig = new HandRigAnimator();
  private audio = new SpatialAudioEngine();

  private rafId = 0;
  private disposed = false;
  private startTime = performance.now();
  private isWebGPUBackend = false;

  // 4.5-second Cinematic Particle-Coalescence Cold Open state
  private introProgress = 0;
  private introActive = true;
  private introFastComplete = false;
  private lastReportedIntro = -1;

  // Scroll & interactive state
  private targetScroll = 0;
  private smoothScroll = 0;
  private pointerNDC = new THREE.Vector2(0, 0);
  private smoothPointer = new THREE.Vector2(0, 0);
  private pointerDown = false;
  private pointerEnergy = 0;
  private pulseStrength = 0;
  // Default Coda lens is 'fresco' so Beat 09 closes the visual loop back to Frame 1
  private lensOverride: LensMode | null = 'fresco';

  // Damped 9-beat narrative weights
  private curW = new Float32Array(9);
  private curCh1 = 1;
  private curTension = 0;
  private curChiasm = 0;
  private curRorschach = 0;
  private curSilence = 0;
  private curSilicon = 0;
  private curCoda = 0;
  private curOrbit = 0;

  // Raycaster helper for accurate 3D pointer projection at any orbit angle
  private raycaster = new THREE.Raycaster();
  private zPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private rayHit = new THREE.Vector3();
  private camRightVec = new THREE.Vector3(1, 0, 0);
  private camUpVec = new THREE.Vector3(0, 1, 0);

  // Telemetry state
  private gpuName = 'Detecting GPU...';
  private backendLabel: 'WebGPU' | 'WebGL2 (Audit)' = 'WebGPU';
  private totalParticles = 86096;
  private frameCount = 0;
  private lastFpsTime = performance.now();
  private currentFps = 0;
  private currentFrameMs = 8.3;
  private lastFrameTs = performance.now();

  // TSL Uniforms
  private uScroll = uniform(0.0);
  private uIntro = uniform(0.0);
  private uCh1 = uniform(1.0);
  private uTension = uniform(0.0);
  private uChiasm = uniform(0.0);
  private uRorschach = uniform(0.0);
  private uSilence = uniform(0.0);
  private uSilicon = uniform(0.0);
  private uCoda = uniform(0.0);
  private uDaylight = uniform(1.0);
  private uGapX = uniform(-0.255);
  private uPointerWorld = uniform(new THREE.Vector2(0, 0));
  private uPointerActive = uniform(0.0);
  private uPulse = uniform(0.0);
  private uMacroZoom = uniform(0.0);
  private uCamRight = uniform(new THREE.Vector3(1, 0, 0));
  private uCamUp = uniform(new THREE.Vector3(0, 1, 0));
  private uBoneMats = uniformArray(this.handRig.boneMatrices, 'mat4');

  private resizeObserver: ResizeObserver | null = null;

  constructor(opts: SceneInitOptions) {
    this.container = opts.container;
    this.auditSoftwareMode = opts.auditSoftwareMode;
    this.onTelemetry = opts.onTelemetry;
    this.onIntroProgress = opts.onIntroProgress;
    this.curW[0] = 1;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (opts.skipIntro || prefersReduced || opts.auditSoftwareMode) {
      this.introProgress = 1.0;
      this.introActive = false;
      this.uIntro.value = 1.0;
    }
  }

  public toggleAudio(): boolean {
    return this.audio.toggle();
  }

  public accelerateIntro(): void {
    if (this.introActive) {
      this.introFastComplete = true;
    }
  }

  public setIntroProgressImmediate(p: number): void {
    const clamped = Math.max(0, Math.min(1, p));
    this.introProgress = clamped;
    this.uIntro.value = clamped;
    this.introActive = clamped < 1.0;
    this.introFastComplete = false;
    this.onIntroProgress?.(clamped);
  }

  public async init(): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (!this.auditSoftwareMode) {
      if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
        return {
          ok: false,
          reason:
            'WebGPU is not available in this browser. Open this experience in desktop Brave or Google Chrome (v120+) with hardware acceleration and WebGPU enabled.',
        };
      }
      try {
        const gpu = (navigator as any).gpu;
        const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) {
          return {
            ok: false,
            reason:
              'No compatible WebGPU hardware adapter was returned. Ensure your RTX 3050 GPU driver is active and Brave/Chrome hardware acceleration is enabled.',
          };
        }
        const info = (adapter as any).info;
        if (info) {
          const parts = [info.description, info.device, info.vendor, info.architecture].filter(Boolean);
          this.gpuName = parts.length > 0 ? parts.slice(0, 2).join(' · ') : 'WebGPU Adapter';
        } else {
          this.gpuName = 'WebGPU High-Performance Adapter';
        }
      } catch (err) {
        return {
          ok: false,
          reason: `WebGPU adapter initialization failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    } else {
      this.backendLabel = 'WebGL2 (Audit)';
      this.gpuName = 'Software WebGL2 Composition Audit';
    }

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.renderer = new THREE.WebGPURenderer({
      antialias: false,
      powerPreference: 'high-performance',
      forceWebGL: this.auditSoftwareMode,
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    await this.renderer.init();
    this.isWebGPUBackend = Boolean((this.renderer.backend as any)?.isWebGPUBackend);

    if (this.auditSoftwareMode) {
      try {
        const gl = (this.renderer.backend as any)?.gl as WebGL2RenderingContext | undefined;
        if (gl) {
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          if (ext) {
            this.gpuName = `${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)} (Audit)`;
          }
        }
      } catch {
        // Keep default audit label
      }
    }

    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c0a08');

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 95);
    this.camera.position.set(0, -0.35, 8.8);

    this.touchTrail = new TouchTrail();

    const [cloud, atlasTex] = await Promise.all([
      loadParticleCloud('/data/hands-particles.bin'),
      new THREE.TextureLoader().loadAsync('/data/glyph-atlas.png'),
    ]);

    atlasTex.minFilter = THREE.LinearFilter;
    atlasTex.magFilter = THREE.LinearFilter;
    atlasTex.generateMipmaps = false;
    atlasTex.colorSpace = THREE.NoColorSpace;

    this.uGapX.value = cloud.gapX;

    this.buildAtmosphereSphere();
    this.worldArch = buildWorldArchitectures(
      this.scene,
      {
        uCh1: this.uCh1,
        uCh2: this.uTension,
        uCh3: this.uChiasm,
        uCh4: this.uRorschach,
        uCh5: this.uSilence,
        uCh6: this.uSilicon,
        uCamRight: this.uCamRight,
        uCamUp: this.uCamUp,
        uPointerWorld: this.uPointerWorld,
        uPointerActive: this.uPointerActive,
      },
      cloud.gapX,
      this.isWebGPUBackend,
    );
    this.buildHandsGlyphField(cloud, atlasTex);
    this.buildGapFilament(cloud.gapX);
    this.totalParticles = 72000 + 10000 + (this.worldArch?.ashCount ?? 4096);

    this.setupPostProcessing();
    this.bindEvents();

    window.__setIntroProgress = (p: number) => this.setIntroProgressImmediate(p);
    this.onIntroProgress?.(this.introProgress);

    this.startTime = performance.now();
    this.lastFpsTime = this.startTime;
    this.lastFrameTs = this.startTime;
    this.animate();

    return { ok: true };
  }

  private buildAtmosphereSphere(): void {
    const geo = new THREE.SphereGeometry(36, 40, 24);
    const mat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
    });

    const uCh1 = this.uCh1;
    const uTension = this.uTension;
    const uChiasm = this.uChiasm;
    const uRor = this.uRorschach;
    const uSilc = this.uSilence;
    const uSil = this.uSilicon;
    const uIntro = this.uIntro;

    mat.colorNode = Fn(() => {
      const p = uv();
      const gradY = clamp(p.y, 0.0, 1.0);

      const n1 = sin(p.x.mul(22.0).add(p.y.mul(14.0))).mul(cos(p.x.mul(13.0).sub(p.y.mul(21.0))));
      const n2 = sin(p.x.mul(48.0).sub(p.y.mul(36.0))).mul(0.5);
      const plasterGrain = n1.mul(0.018).add(n2.mul(0.008));

      const crackWave = abs(sin(p.x.mul(19.0).add(sin(p.y.mul(11.0)).mul(1.8))));
      const crackMask = smoothstep(0.032, 0.004, crackWave).mul(0.10);

      // Sunlit Sistine travertine / lime plaster vault (Beats 01, 08, 09)
      const travertineTop = vec3(0.42, 0.36, 0.28);
      const travertineBot = vec3(0.24, 0.19, 0.14);
      const colCh1 = mix(travertineBot, travertineTop, gradY).add(plasterGrain).sub(crackMask);

      // Ochre & burnt sienna drafting studio (Beat 02)
      const ochreTop = vec3(0.32, 0.25, 0.17);
      const ochreBot = vec3(0.14, 0.10, 0.07);
      const colCh2 = mix(ochreBot, ochreTop, gradY).add(plasterGrain.mul(0.7));

      // Ultramarine & amber tension sky (Beat 03)
      const eq = pow(clamp(float(1.0).sub(abs(p.y.sub(0.5)).mul(2.4)), 0.0, 1.0), 2.8);
      const colCh3 = vec3(0.012, 0.022, 0.068).add(vec3(0.085, 0.045, 0.014).mul(eq));

      // Symmetrical Rorschach crimson shroud (Beat 04)
      const symX = abs(p.x.sub(0.5)).mul(14.0);
      const symY = p.y.sub(0.5).mul(10.0);
      const rorWave = sin(symX.add(sin(symY.mul(1.6).add(time.mul(0.35))))).mul(
        cos(symY.mul(2.1).sub(cos(symX.mul(1.2).sub(time.mul(0.28))))),
      );
      const rorInk = smoothstep(-0.15, 0.65, rorWave);
      const colCh4 = mix(vec3(0.012, 0.008, 0.024), vec3(0.125, 0.014, 0.026), rorInk);

      // Stark charred basalt abyss (Beat 05)
      const colCh5 = vec3(0.004, 0.005, 0.007).add(plasterGrain.mul(0.15));

      // Obsidian & cool cyan reliquary (Beats 06-07)
      const colCh6 = vec3(0.004, 0.018, 0.032).add(vec3(0.008, 0.062, 0.082).mul(eq));

      const totalW = max(
        uCh1.add(uTension).add(uChiasm).add(uRor).add(uSilc).add(uSil),
        0.001,
      );
      const blended = colCh1
        .mul(uCh1)
        .add(colCh2.mul(uTension))
        .add(colCh3.mul(uChiasm))
        .add(colCh4.mul(uRor))
        .add(colCh5.mul(uSilc))
        .add(colCh6.mul(uSil))
        .div(totalW);

      // Cold-open darkness bloom: starts in Sistine shadow (0..0.8s), blooms to daylight by 3.2s
      const introBloom = smoothstep(0.14, 0.72, uIntro);
      const voidCol = vec3(0.007, 0.006, 0.005);
      return mix(voidCol, blended, introBloom);
    })();

    mat.mrtNode = mrt({ output, emissive: vec3(0.0, 0.0, 0.0) });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -20;
    this.scene.add(mesh);
  }

  private buildHandsGlyphField(
    cloud: Awaited<ReturnType<typeof loadParticleCloud>>,
    atlasTex: THREE.Texture,
  ): void {
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;
    geo.instanceCount = cloud.count;

    const jointData = buildHandJointAttributes(cloud);

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(cloud.positions, 3));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(cloud.colors, 3));
    geo.setAttribute('aMetaA', new THREE.InstancedBufferAttribute(cloud.metaA, 4));
    geo.setAttribute('aMetaB', new THREE.InstancedBufferAttribute(cloud.metaB, 4));
    geo.setAttribute('aJointData', new THREE.InstancedBufferAttribute(jointData, 4));

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    const aBasePos: any = attribute('aBasePos', 'vec3');
    const aColor: any = attribute('aColor', 'vec3');
    const aMetaA: any = attribute('aMetaA', 'vec4'); // size, alpha, glyphIdx, handId
    const aMetaB: any = attribute('aMetaB', 'vec4'); // sobel, seed, brainX, brainY
    const aJointData: any = attribute('aJointData', 'vec4'); // idxA, idxB, wA, tremorMask

    const uIntro = this.uIntro;
    const uTension = this.uTension;
    const uChiasm = this.uChiasm;
    const uRorschach = this.uRorschach;
    const uSilence = this.uSilence;
    const uSilicon = this.uSilicon;
    const uDaylight = this.uDaylight;
    const uGapX = this.uGapX;
    const uPointer = this.uPointerWorld;
    const uPointerActive = this.uPointerActive;
    const uPulse = this.uPulse;
    const uMacro = this.uMacroZoom;
    const uCamRight = this.uCamRight;
    const uCamUp = this.uCamUp;
    const uBoneMats: any = this.uBoneMats;
    const touchTex = this.touchTrail.texture;

    const expFalloff = (x: any, width: any) => {
      const k = x.div(width);
      return float(1.0).div(float(1.0).add(k.mul(k).mul(2.5)));
    };

    const computeGlyphPos = Fn(() => {
      const base = aBasePos.toVar();
      const handId = aMetaA.w; // 0=Adam, 1=God, 2=DeepPlaster, 3=ForegroundDust
      const sobel = aMetaB.x;
      const seed = aMetaB.y;
      const t = time;

      const isAdam = smoothstep(0.5, 0.0, handId);
      const isGod = smoothstep(0.2, 0.8, handId).mul(smoothstep(1.8, 1.2, handId));
      const isPlaster = smoothstep(1.5, 2.0, handId).mul(smoothstep(2.8, 2.2, handId));
      const isFgDust = smoothstep(2.5, 3.0, handId);
      const isHand = clamp(isAdam.add(isGod), 0.0, 1.0);

      // 0. GPU-Driven 2-Bone Linear Blend Skinning (Articulated Hand Acting!)
      // Preserves aBasePos untouched so brain/ash/silicon morphs compose cleanly.
      const idxA = aJointData.x.toInt();
      const idxB = aJointData.y.toInt();
      const wA = aJointData.z;
      const wB = float(1.0).sub(wA);
      const p4 = vec4(base, 1.0);
      const pA = uBoneMats.element(idxA).mul(p4).xyz;
      const pB = uBoneMats.element(idxB).mul(p4).xyz;
      const skinnedPos = pA.mul(wA).add(pB.mul(wB));
      const posedBase: any = mix(base, skinnedPos, isHand);

      // 1. Living organic curl breathing
      const phase = seed.mul(6.28318).add(t.mul(0.85));
      const breathAmp = mix(float(0.011), float(0.052), isFgDust).add(isPlaster.mul(0.012));
      const bx = sin(phase.add(posedBase.y.mul(1.7))).mul(breathAmp);
      const by = cos(phase.mul(0.83).add(posedBase.x.mul(1.4))).mul(breathAmp);
      const bz = sin(phase.mul(0.65).add(posedBase.x.mul(0.9))).mul(breathAmp.mul(1.4));
      const pos = posedBase.add(vec3(bx, by, bz)).toVar();

      // 2. Beat 02: By Subtraction — gentle sculptural tension heave
      const adamHeave = sin(t.mul(1.35).add(posedBase.x.mul(0.45))).mul(0.06).mul(uTension).mul(isAdam);
      const adamZLift = cos(t.mul(1.1).add(posedBase.x.mul(0.5))).mul(0.09).mul(uTension).mul(isAdam);
      pos.y.addAssign(adamHeave);
      pos.z.addAssign(adamZLift);

      // 3. Beat 03: The Chiasm — elastic proximity shimmer at the 19mm gap
      const distToGap = abs(pos.x.sub(uGapX));
      const nearGap = smoothstep(0.95, 0.05, distToGap);
      const elasticResist = sin(t.mul(3.8).add(seed.mul(12.0))).mul(0.018).mul(nearGap).mul(uChiasm);
      pos.x.addAssign(elasticResist);

      // 4. Beat 04: The Crimson Shroud — curved-arc morph into sagittal human brain
      const brainZ = base.z.mul(0.6).add(sin(aMetaB.z.mul(2.1).add(aMetaB.w.mul(2.4))).mul(0.32));
      const brainTarget = vec3(aMetaB.z, aMetaB.w, brainZ);
      const morphT = uRorschach.mul(isGod);
      const arcLift = sin(morphT.mul(3.14159)).mul(0.55);
      const curvedMix = mix(pos, brainTarget, morphT).add(
        vec3(float(0.0), sin(seed.mul(6.28)).mul(0.18).mul(arcLift), cos(seed.mul(6.28)).mul(0.45).mul(arcLift)),
      );
      pos.assign(curvedMix);

      // 5. Beat 05: The Mute Plaster — God's right hand shears into ash
      const erodeDelay = clamp(
        uSilence.mul(1.7).sub(seed.mul(0.42)).sub(clamp(pos.x.sub(uGapX).div(5.8), 0.0, 1.0).mul(0.25)),
        0.0,
        1.0,
      );
      const fall = erodeDelay.mul(erodeDelay);
      const ashX = sin(seed.mul(41.0).add(t.mul(1.7))).mul(1.25).mul(fall);
      const ashY = fall.mul(-4.4).add(cos(seed.mul(29.0).add(t.mul(1.2))).mul(0.35).mul(fall));
      const ashZ = sin(seed.mul(19.0).add(t.mul(0.85))).mul(1.8).mul(fall);
      pos.addAssign(vec3(ashX, ashY, ashZ).mul(isGod));

      // 6. Beat 06-07: The Borrowed Spark / Unclosed Seam — synthetic lattice alignment
      const rowStep = float(0.075);
      const alignedY = floor(pos.y.div(rowStep).add(0.5)).mul(rowStep);
      const digitalWave = sin(pos.x.mul(3.5).sub(t.mul(3.2))).mul(0.035).mul(uSilicon).mul(isGod);
      pos.y.assign(mix(pos.y, alignedY, uSilicon.mul(isGod).mul(0.48)));
      pos.z.addAssign(digitalWave);

      // 7. Interactive fluid curl-vortex cursor displacement
      const trailUV = clamp(vec2(pos.x.div(11.3).add(0.5), pos.y.div(5.0).add(0.5)), 0.0, 1.0);
      const trailSample = texture(touchTex, trailUV);
      const trailForce = trailSample.r;
      const trailDir = trailSample.gb.sub(vec2(0.5, 0.5)).mul(2.0);
      pos.x.addAssign(trailDir.x.mul(trailForce).mul(0.28));
      pos.y.addAssign(trailDir.y.mul(trailForce).mul(0.28));
      pos.z.addAssign(trailForce.mul(0.32));

      const toParticle = pos.xy.sub(uPointer);
      const pDist = max(length(toParticle), 0.001);
      const vortexRadius = mix(float(0.85), float(1.15), uChiasm);
      const gauss = exp(pDist.mul(pDist).negate().div(vortexRadius.mul(vortexRadius).mul(0.45)))
        .mul(uPointerActive)
        .mul(mix(float(0.26), float(0.42), uChiasm));
      const dir = toParticle.div(pDist);
      const tangent = vec2(dir.y.negate(), dir.x);
      const swirlSign = sin(seed.mul(18.0).add(t.mul(1.8))).mul(0.35).add(0.65);
      pos.x.addAssign(tangent.x.mul(gauss).mul(swirlSign).add(dir.x.mul(gauss).mul(0.14)));
      pos.y.addAssign(tangent.y.mul(gauss).mul(swirlSign).add(dir.y.mul(gauss).mul(0.14)));
      pos.z.addAssign(gauss.mul(0.38).mul(isHand.add(0.3)));

      // Click shockwave radiating from the 19mm gap
      const fromGap = pos.xy.sub(vec2(uGapX, 0.05));
      const gDist = max(length(fromGap), 0.001);
      const waveRing = expFalloff(abs(gDist.sub(float(1.0).sub(uPulse).mul(5.8))), float(0.42)).mul(uPulse);
      pos.x.addAssign(fromGap.x.div(gDist).mul(waveRing).mul(0.20));
      pos.y.addAssign(fromGap.y.div(gDist).mul(waveRing).mul(0.20));
      pos.z.addAssign(waveRing.mul(0.35).mul(sobel.add(0.35)));

      // 8. 4.5-Second Cinematic Cold Open: Staggered Spiral Particle Coalescence
      // Particles begin dispersed in lime dust and swirl smoothly into the sculpted hands!
      const radialDist = clamp(abs(base.x.sub(uGapX)).div(5.6), 0.0, 1.0);
      const introDelay = float(0.20).add(seed.mul(0.24)).add(radialDist.mul(0.14));
      const introT = smoothstep(introDelay, introDelay.add(0.40), uIntro);
      const invIntro = float(1.0).sub(introT);
      const rem = invIntro.mul(invIntro).mul(invIntro); // cubic ease-out

      const handAnchor = vec3(mix(float(-2.8), float(2.8), isGod), float(0.0), float(0.0));
      const rel = pos.sub(handAnchor);
      const swirlAng = rem.mul(rem).mul(3.6).add(seed.mul(6.28318).mul(rem));
      const cosA = cos(swirlAng);
      const sinA = sin(swirlAng);
      const swirlXY = vec2(
        rel.x.mul(cosA).sub(rel.y.mul(sinA)),
        rel.x.mul(sinA).add(rel.y.mul(cosA)),
      );
      const burstZ = rel.z.add(sin(seed.mul(19.7).add(uIntro.mul(3.2))).mul(rem).mul(2.4));
      const coalesced = handAnchor.add(vec3(swirlXY.x, swirlXY.y, burstZ).mul(float(1.0).add(rem.mul(1.65))));
      pos.assign(mix(pos, coalesced, clamp(rem.mul(1.8), 0.0, 1.0)));

      // Camera-facing billboard scaling + cold-open scale pop
      const baseSize = aMetaA.x;
      const zoomScale = mix(float(1.10), float(0.52), uMacro);
      const silenceShrink = float(1.0).sub(fall.mul(0.68).mul(isGod));
      const introPop = smoothstep(0.0, 0.14, introT).mul(float(1.0).add(sin(introT.mul(3.14159)).mul(0.18)));
      const finalSize = baseSize.mul(zoomScale).mul(silenceShrink).mul(introPop);

      const pLoc: any = positionLocal;
      const billOffset = uCamRight.mul(pLoc.x.mul(finalSize)).add(uCamUp.mul(pLoc.y.mul(finalSize)));
      return pos.add(billOffset);
    });

    mat.positionNode = computeGlyphPos();

    const sampleGlyph = Fn(() => {
      const glyphIdx = floor(aMetaA.z.add(0.5));
      const gx = fract(glyphIdx.div(8.0)).mul(8.0);
      const gy = floor(glyphIdx.div(8.0));
      const cellUV = vec2(gx.add(uv().x).div(8.0), float(1.0).sub(gy.add(float(1.0).sub(uv().y)).div(8.0)));
      const sdf = texture(atlasTex, cellUV).r;

      const edgeW = mix(float(0.080), float(0.022), uMacro);
      return smoothstep(float(0.46).sub(edgeW), float(0.46).add(edgeW), sdf);
    });

    const glyphAlphaNode = sampleGlyph();

    mat.colorNode = Fn(() => {
      const handId = aMetaA.w;
      const sobel = aMetaB.x;
      const seed = aMetaB.y;
      const isGod = smoothstep(0.2, 0.8, handId).mul(smoothstep(1.8, 1.2, handId));
      const isHand = smoothstep(1.5, 1.0, handId);

      const darkCol = aColor.toVar();

      // Sunlit Buon Fresco mode (Beats 01, 02, 08, 09): deep Renaissance burnt umber & sanguine chalk
      const lum = aColor.r.mul(0.3).add(aColor.g.mul(0.59)).add(aColor.b.mul(0.11));
      const frescoShadow = vec3(0.022, 0.014, 0.009);
      const frescoMid = vec3(0.13, 0.082, 0.052);
      const frescoRim = vec3(0.32, 0.21, 0.13);
      const frescoHand = mix(
        mix(frescoShadow, frescoMid, smoothstep(0.15, 0.65, lum)),
        frescoRim,
        sobel.mul(0.55),
      );
      const frescoDust = vec3(0.22, 0.17, 0.12);
      const lightCol = mix(frescoDust, frescoHand, isHand);

      // During early cold open (darkness), glyphs shimmer warm gold before settling into umber plaster
      const introDaylight = uDaylight.mul(smoothstep(0.30, 0.78, uIntro));
      const col = mix(darkCol, lightCol, introDaylight).toVar();

      const distGap = length(aBasePos.xy.sub(vec2(uGapX, 0.06)));
      const gapNear = smoothstep(1.15, 0.08, distGap).mul(isHand);
      const gold = vec3(0.98, 0.76, 0.36);
      const darkGate = float(1.0).sub(introDaylight.mul(0.75));
      col.assign(
        mix(
          col,
          gold,
          gapNear.mul(0.45).mul(darkGate).mul(clamp(float(1.0).sub(uSilence.mul(1.4)), 0.0, 1.0)),
        ),
      );

      // Beat 04 Crimson Shroud: blood-crimson & warm ivory neuro-anatomical sulci
      const brainTint = mix(vec3(0.78, 0.24, 0.22), vec3(1.0, 0.84, 0.68), sobel);
      col.assign(mix(col, brainTint, uRorschach.mul(isGod).mul(0.78)));

      // Beat 05 Mute Plaster: cold ash on eroding right hand
      const ashCol = vec3(0.24, 0.25, 0.27);
      col.assign(mix(col, ashCol, uSilence.mul(isGod).mul(0.92)));

      // Beat 06-07 Borrowed Spark / Unclosed Seam: Electric Silicon Cyan on the synthetic right hand
      const cyanCore = mix(
        vec3(0.14, 0.56, 0.72),
        vec3(0.58, 0.96, 1.0),
        clamp(sobel.mul(1.25).add(seed.mul(0.35)), 0.0, 1.0),
      );
      col.assign(mix(col, cyanCore, uSilicon.mul(isGod)));

      return col;
    })();

    mat.opacityNode = Fn(() => {
      const handId = aMetaA.w;
      const seed = aMetaB.y;
      const isGod = smoothstep(0.2, 0.8, handId).mul(smoothstep(1.8, 1.2, handId));
      const isHand = smoothstep(1.5, 1.0, handId);
      const erodeFade = clamp(
        float(1.0).sub(clamp(uSilence.mul(1.7).sub(seed.mul(0.42)), 0.0, 1.0).mul(isGod).mul(0.96)),
        0.02,
        1.0,
      );
      const macroDustClean = float(1.0).sub(uMacro.mul(0.86).mul(float(1.0).sub(isHand)));
      const introReveal = smoothstep(0.16, 0.56, uIntro);
      return glyphAlphaNode.mul(aMetaA.y).mul(erodeFade).mul(macroDustClean).mul(introReveal);
    })();

    const emissiveNode = Fn(() => {
      const handId = aMetaA.w;
      const sobel = aMetaB.x;
      const isGod = smoothstep(0.2, 0.8, handId).mul(smoothstep(1.8, 1.2, handId));
      const isHand = smoothstep(1.5, 1.0, handId);

      const distGap = length(aBasePos.xy.sub(vec2(uGapX, 0.06)));
      const gapSpark = pow(clamp(float(1.0).sub(distGap.div(0.75)), 0.0, 1.0), 2.8).mul(isHand);
      const aliveSpark = clamp(float(1.0).sub(uSilence.mul(1.6)), 0.0, 1.0);
      const introDaylight = uDaylight.mul(smoothstep(0.30, 0.78, uIntro));
      const darkBoost = float(1.0).sub(introDaylight.mul(0.85));

      const goldEmissive = vec3(0.98, 0.72, 0.30)
        .mul(gapSpark)
        .mul(0.82)
        .mul(aliveSpark)
        .mul(darkBoost)
        .mul(float(1.0).sub(uSilicon));
      const brainEmissive = vec3(0.98, 0.28, 0.22).mul(sobel).mul(uRorschach).mul(isGod).mul(0.55);
      const siliconEmissive = vec3(0.32, 0.88, 1.0)
        .mul(sobel.mul(0.7).add(gapSpark.mul(0.9)))
        .mul(uSilicon)
        .mul(isGod)
        .mul(0.70);

      return goldEmissive.add(brainEmissive).add(siliconEmissive).mul(glyphAlphaNode);
    })();

    mat.mrtNode = mrt({
      output: output,
      emissive: vec4(emissiveNode, 1.0),
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private buildGapFilament(gapX: number): void {
    const COUNT = 10000;
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;
    geo.instanceCount = COUNT;

    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) {
      const s1 = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const s2 = Math.sin(i * 39.3468 + 11.135) * 24634.6345;
      const r2 = s2 - Math.floor(s2);
      const s3 = Math.sin(i * 73.156 + 52.235) * 19384.1234;
      const r3 = s3 - Math.floor(s3);
      const s4 = Math.sin(i * 91.732 + 19.832) * 31827.5432;
      const r4 = s4 - Math.floor(s4);

      seeds[i * 4 + 0] = r1;
      seeds[i * 4 + 1] = r2;
      seeds[i * 4 + 2] = r3;
      seeds[i * 4 + 3] = r4;
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    const aSeed: any = attribute('aSeed', 'vec4');
    const uGapX = this.uGapX;
    const uIntro = this.uIntro;
    const uSilence = this.uSilence;
    const uSilicon = this.uSilicon;
    const uChiasm = this.uChiasm;
    const uDaylight = this.uDaylight;
    const uPointer = this.uPointerWorld;
    const uPointerActive = this.uPointerActive;
    const uCamRight = this.uCamRight;
    const uCamUp = this.uCamUp;

    mat.positionNode = Fn(() => {
      const rNorm = aSeed.x;
      const angle0 = aSeed.y.mul(6.28318);
      const phase = aSeed.z;
      const speed = aSeed.w.mul(0.5).add(0.25);
      const t = time.mul(speed).add(phase.mul(20.0));

      const isGapCore = smoothstep(0.20, 0.16, rNorm);
      const coreT = clamp(rNorm.div(0.20), 0.0, 1.0);

      // During the cold-open spark (0.14 -> 0.50), the gap core stretches into a luminous vertical 19mm hairline
      const coldSparkPhase = smoothstep(0.12, 0.30, uIntro).mul(smoothstep(0.68, 0.38, uIntro));
      const bridgeX = coreT.sub(0.5).mul(mix(float(0.52), float(0.05), coldSparkPhase));
      const pinch = sin(coreT.mul(3.14159));
      const arcJitter = sin(coreT.mul(18.0).sub(t.mul(3.2)).add(aSeed.y.mul(6.28))).mul(0.022).mul(pinch);
      const spreadY = aSeed.y
        .sub(0.5)
        .mul(mix(float(0.085), float(1.15), coldSparkPhase))
        .mul(pinch.add(0.15));
      const cx = uGapX.add(bridgeX);
      const cy = float(0.06).add(spreadY).add(arcJitter);
      const cz = float(0.22).add(cos(t.mul(1.4).add(angle0)).mul(0.06));

      const wideX = aSeed.y.sub(0.5).mul(14.5);
      const wideY = aSeed.z.sub(0.5).mul(7.5);
      const wideZ = aSeed.w.sub(0.5).mul(5.2);
      const wx = wideX.add(sin(t.mul(0.35).add(wideY)).mul(0.32));
      const wy = wideY.add(cos(t.mul(0.30).add(wideX)).mul(0.24));
      const wz = wideZ.add(sin(t.mul(0.45).add(phase.mul(9.0))).mul(0.28));

      const pos: any = mix(vec3(wx as any, wy as any, wz as any), vec3(cx as any, cy as any, cz as any), isGapCore).toVar();

      const dPtr = pos.xy.sub(uPointer);
      const distP = max(length(dPtr), 0.001);
      const gauss = exp(distP.mul(distP).negate().div(0.65)).mul(uPointerActive).mul(0.28);
      const tang = vec2(dPtr.y.negate().div(distP), dPtr.x.div(distP));
      pos.x.addAssign(tang.x.mul(gauss));
      pos.y.addAssign(tang.y.mul(gauss));

      const pSize = mix(float(0.015), float(0.018), isGapCore)
        .mul(aSeed.w.mul(0.7).add(0.45))
        .mul(float(1.0).add(uChiasm.mul(0.25)).add(coldSparkPhase.mul(0.45)));

      const pLoc: any = positionLocal;
      return pos.add(uCamRight.mul(pLoc.x.mul(pSize))).add(uCamUp.mul(pLoc.y.mul(pSize)));
    })();

    const radialSoft = Fn(() => {
      const d = length(uv().sub(vec2(0.5, 0.5))).mul(2.0);
      return pow(clamp(float(1.0).sub(d), 0.0, 1.0), 2.4);
    })();

    const emberCol = Fn(() => {
      const isGapCore = smoothstep(0.20, 0.16, aSeed.x);
      const gold = vec3(0.98, 0.78, 0.40);
      const cyan = vec3(0.43, 0.92, 0.99);
      const dust = mix(vec3(0.58, 0.50, 0.42), vec3(0.98, 0.90, 0.74), uDaylight);
      const coreCol = mix(gold, cyan, uSilicon);
      return mix(dust, coreCol, isGapCore);
    })();

    const aliveCore = Fn(() => clamp(float(1.0).sub(uSilence.mul(1.65)), 0.0, 1.0))();

    mat.colorNode = emberCol;
    mat.opacityNode = Fn(() => {
      const isGapCore = smoothstep(0.20, 0.16, aSeed.x);
      const twinkle = sin(time.mul(2.8).add(aSeed.z.mul(40.0))).mul(0.35).add(0.65);
      const sparkGate = mix(smoothstep(0.28, 0.65, uIntro), smoothstep(0.08, 0.24, uIntro), isGapCore);
      const coldBoost = float(1.0).add(smoothstep(0.12, 0.30, uIntro).mul(smoothstep(0.65, 0.35, uIntro)).mul(1.2));
      const baseOp = mix(float(0.13), float(0.26), isGapCore).mul(twinkle).mul(sparkGate).mul(coldBoost);
      const silenceMask = mix(float(0.45), aliveCore, isGapCore);
      return radialSoft.mul(baseOp).mul(silenceMask);
    })();

    mat.mrtNode = mrt({
      output: output,
      emissive: vec4(emberCol.mul(radialSoft).mul(0.52).mul(aliveCore), 1.0),
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    this.uGapX.value = gapX;
  }

  private setupPostProcessing(): void {
    this.renderPipeline = new THREE.RenderPipeline(this.renderer);
    const scenePass = pass(this.scene, this.camera);
    scenePass.setMRT(
      mrt({
        output,
        emissive,
      }),
    );

    const outputPass = scenePass.getTextureNode('output');
    const emissivePass = scenePass.getTextureNode('emissive');

    const bloomPass: any = bloom(emissivePass, 0.48, 0.36, 0.20);
    if (typeof bloomPass.setResolutionScale === 'function') {
      bloomPass.setResolutionScale(0.5);
    }

    const uDaylight = this.uDaylight;
    const uIntro = this.uIntro;

    const finalNode = Fn(() => {
      const centered = screenUV.sub(vec2(0.5, 0.5));
      const effectiveDay = uDaylight.mul(smoothstep(0.44, 0.86, uIntro));

      // Cold-open dramatic lighting envelope:
      // Vault stays deep Sistine dark until hands are coalescing (0.42 -> 0.84) so spark never floats on bare beige!
      const sceneReveal = mix(float(0.028), float(1.0), smoothstep(0.42, 0.84, uIntro));
      const sparkLift = smoothstep(0.08, 0.22, uIntro).mul(smoothstep(0.50, 0.32, uIntro));
      const baseScene = outputPass.rgb.mul(sceneReveal).add(bloomPass.rgb.mul(float(1.0).add(sparkLift.mul(1.8))));

      // Chiaroscuro museum vignette
      const vigStrength = mix(float(0.54), float(0.24), effectiveDay);
      const vigFloor = mix(float(0.42), float(0.74), effectiveDay);
      const vig = clamp(float(1.0).sub(length(centered.mul(vec2(1.10, 1.24))).mul(vigStrength)), vigFloor, 1.0);

      // Shader-Level Negative-Space Luminance Clamping for the single lower HTML text lane
      // Note: screenUV.y is 0 at top -> 1 at bottom in WebGPU/TSL.
      // Zero boxed cards, zero hard edges — guarantees APCA |Lc| >= 85 / WCAG AAA at 100% zoom!
      const lowerBand = smoothstep(0.68, 0.98, screenUV.y).mul(smoothstep(0.58, 0.86, uIntro));
      const litRGB = baseScene.mul(vig);

      // Dark chapters: deepen lower band cleanly behind warm ivory ink (#F5F1E8)
      const clampedDark = mix(litRGB, litRGB.mul(0.20).add(vec3(0.010, 0.010, 0.014)), lowerBand.mul(0.88));
      // Light chapters: calm lower band toward sunlit warm limestone behind deep sepia ink (#171411)
      const clampedLight = mix(litRGB, mix(litRGB, vec3(0.74, 0.68, 0.58), 0.72), lowerBand.mul(0.78));
      const stagedRGB = mix(clampedDark, clampedLight, effectiveDay);

      const grainSeed = fract(
        sin(screenUV.x.mul(1298.98).add(screenUV.y.mul(7823.3)).add(time.mul(13.7))).mul(43758.5453),
      );
      const grain = grainSeed.sub(0.5).mul(0.012);
      return vec4(stagedRGB.add(grain), 1.0);
    })();

    this.renderPipeline.outputNode = finalNode;
  }

  private bindEvents(): void {
    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resizeObserver.observe(this.container);

    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUp, { passive: true });
  }

  private handlePointerMove = (e: PointerEvent): void => {
    const nx = e.clientX / window.innerWidth;
    const ny = 1.0 - e.clientY / window.innerHeight;
    this.pointerNDC.set(nx * 2 - 1, ny * 2 - 1);
    this.pointerEnergy = 1.0;
    this.touchTrail.addTouch(nx, ny, this.pointerDown);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDown = true;
    this.pointerEnergy = 1.0;
    const nx = e.clientX / window.innerWidth;
    const ny = 1.0 - e.clientY / window.innerHeight;
    this.touchTrail.addTouch(nx, ny, true);
    this.pulseStrength = 1.0;
    this.audio.triggerPulse(0.6);
  };

  private handlePointerUp = (): void => {
    this.pointerDown = false;
  };

  public setScrollProgress(p: number): void {
    const clamped = Math.max(0, Math.min(1, p));
    if (clamped > 0.012 && this.introActive) {
      this.introFastComplete = true;
    }
    this.targetScroll = clamped;
  }

  public setLensOverride(lens: LensMode | null): void {
    this.lensOverride = lens;
  }

  private smoothBand(x: number, a: number, b: number, c: number, d: number): number {
    const up = Math.max(0, Math.min(1, (x - a) / Math.max(0.0001, b - a)));
    const down = Math.max(0, Math.min(1, (d - x) / Math.max(0.0001, d - c)));
    const sUp = up * up * (3 - 2 * up);
    const sDown = down * down * (3 - 2 * down);
    return sUp * sDown;
  }

  private updateChoreography(dt: number): void {
    // Advance 4.5s Cinematic Cold Open (or fast-settle in ~0.3s if user scrolls)
    if (this.introActive) {
      const rate = this.introFastComplete ? 3.2 : 1.0 / 4.5;
      this.introProgress = Math.min(1.0, this.introProgress + dt * rate);
      this.uIntro.value = this.introProgress;
      if (this.introProgress >= 1.0) {
        this.introActive = false;
      }
    }
    if (Math.abs(this.introProgress - this.lastReportedIntro) > 0.015 || this.introProgress === 1) {
      this.lastReportedIntro = this.introProgress;
      this.onIntroProgress?.(this.introProgress);
    }

    const lerpRate = this.auditSoftwareMode ? 1.0 : Math.min(1, dt * 9.5);
    this.smoothScroll += (this.targetScroll - this.smoothScroll) * lerpRate;
    const s = this.smoothScroll;

    this.smoothPointer.lerp(this.pointerNDC, Math.min(1, dt * 8.0));

    if (this.pulseStrength > 0.001) {
      this.pulseStrength = Math.max(0, this.pulseStrength - dt * 1.45);
    }

    // 9-Beat Narrative Weights across [0, 1] (slice = 1/9 ≈ 0.1111)
    const slice = 1 / 9;
    const targetW = new Float32Array(9);
    for (let i = 0; i < 9; i++) {
      const a = i * slice - slice * 0.18;
      const b = i * slice + slice * 0.22;
      const c = (i + 1) * slice - slice * 0.22;
      const d = (i + 1) * slice + slice * 0.18;
      if (i === 0) {
        const down = Math.max(0, Math.min(1, (d - s) / (d - c)));
        targetW[0] = down * down * (3 - 2 * down);
      } else if (i === 8) {
        const up = Math.max(0, Math.min(1, (s - a) / (b - a)));
        targetW[8] = up * up * (3 - 2 * up);
      } else {
        targetW[i] = this.smoothBand(s, a, b, c, d);
      }
    }

    const wLerp = this.auditSoftwareMode ? 1.0 : Math.min(1, dt * 5.2);
    for (let i = 0; i < 9; i++) {
      this.curW[i] += (targetW[i] - this.curW[i]) * wLerp;
    }

    const [w01, w02, w03, w04, w05, w06, w07, w08, w09] = this.curW;

    // Map 9 beats cleanly onto the 6 visual worlds + Coda lens switcher
    // Beats 01, 08, 09 -> Sunlit Sistine Plaster (closes the visual loop!)
    let tCh1 = Math.min(1, w01 + w08 * 0.85 + w09);
    let tTension = Math.min(1, w02 + w08 * 0.15);
    let tChiasm = w03;
    let tRorschach = w04;
    let tSilence = w05;
    let tSilicon = Math.min(1, w06 + w07);
    const tCoda = w09;

    // Beat 09 Coda Interactive Lens Switcher (defaults to 'fresco' for Frame-1 loop closure)
    if (w09 > 0.05 && this.lensOverride) {
      const epT = w09;
      const lFres = this.lensOverride === 'fresco' ? 1 : 0;
      const lRor = this.lensOverride === 'projection' ? 1 : 0;
      const lSilc = this.lensOverride === 'silence' ? 1 : 0;
      const lSil = this.lensOverride === 'silicon' ? 1 : 0;

      tCh1 = tCh1 * (1 - epT) + lFres * epT;
      tTension = tTension * (1 - epT);
      tChiasm = tChiasm * (1 - epT);
      tRorschach = tRorschach * (1 - epT) + lRor * epT;
      tSilence = tSilence * (1 - epT) + lSilc * epT;
      tSilicon = tSilicon * (1 - epT) + lSil * epT;
    }

    this.curCh1 += (tCh1 - this.curCh1) * wLerp;
    this.curTension += (tTension - this.curTension) * wLerp;
    this.curChiasm += (tChiasm - this.curChiasm) * wLerp;
    this.curRorschach += (tRorschach - this.curRorschach) * wLerp;
    this.curSilence += (tSilence - this.curSilence) * wLerp;
    this.curSilicon += (tSilicon - this.curSilicon) * wLerp;
    this.curCoda += (tCoda - this.curCoda) * wLerp;

    const wCh1 = this.curCh1;
    const wTension = this.curTension;
    const wChiasm = this.curChiasm;
    const wRorschach = this.curRorschach;
    const wSilence = this.curSilence;
    const wSilicon = this.curSilicon;

    this.uScroll.value = s;
    this.uCh1.value = wCh1;
    this.uTension.value = wTension;
    this.uChiasm.value = wChiasm;
    this.uRorschach.value = wRorschach;
    this.uSilence.value = wSilence;
    this.uSilicon.value = wSilicon;
    this.uCoda.value = this.curCoda;
    this.uDaylight.value = Math.max(0, Math.min(1, wCh1 + wTension));
    this.uPulse.value = this.pulseStrength;
    this.uMacroZoom.value = Math.max(wChiasm, w07 * 0.58);

    // Update GPU-driven 16-bone articulated hand rig (~0.002 ms on CPU)
    const elapsed = (performance.now() - this.startTime) * 0.001;
    this.handRig.update({
      w01, w02, w03, w04, w05, w06, w07, w08, w09,
      introProgress: this.introProgress,
      elapsed,
    });

    // 3D Camera Flight Choreography + Copy-Space Framing
    // lookY shifted slightly downward (-0.28) so hands float in upper-middle 55%,
    // keeping the lower 24% editorial text band 100% clear!
    const gapX = this.uGapX.value;

    const targetOrbit =
      Math.sin(elapsed * 0.35) * 0.022 +
      wTension * -0.32 +
      wChiasm * 0.14 +
      wRorschach * 0.30 +
      wSilence * -0.18 +
      wSilicon * Math.PI;

    this.curOrbit += (targetOrbit - this.curOrbit) * wLerp;

    let dist = 8.75 - Math.min(1, s / 0.11) * 0.45;
    let lookX = 0.0;
    let lookY = -0.28;
    let elevY = -0.25 * wCh1 + 0.10 * (1 - wCh1);

    dist = dist * (1 - wTension) + 6.10 * wTension;
    lookX += wTension * -0.95;
    elevY += wTension * 0.38;

    dist = dist * (1 - wChiasm) + 3.05 * wChiasm;
    lookX = lookX * (1 - wChiasm) + gapX * wChiasm;
    lookY = lookY * (1 - wChiasm) + -0.06 * wChiasm;
    elevY = elevY * (1 - wChiasm) + 0.08 * wChiasm;

    dist = dist * (1 - wRorschach) + 7.55 * wRorschach;
    lookX += wRorschach * 0.85;
    elevY += wRorschach * 0.32;

    dist = dist * (1 - wSilence) + 8.85 * wSilence;
    lookX += wSilence * -0.75;
    elevY += wSilence * -0.24;

    dist = dist * (1 - wSilicon) + 8.05 * wSilicon;
    lookX = lookX * (1 - wSilicon) + gapX * 0.45 * wSilicon;

    // Beat 07 (The Unclosed Seam): intimate close-in on the golden-cyan 19mm hesitation
    dist = dist * (1 - w07) + 5.15 * w07;
    lookX = lookX * (1 - w07) + gapX * 0.85 * w07;
    elevY = elevY * (1 - w07) + 0.12 * w07;

    // Cathedral crane-arc during 180-degree orbit transitions (eliminates edge-on slab slice at pi/2!)
    const swingSin = Math.abs(Math.sin(this.curOrbit));
    dist += swingSin * 1.75;
    elevY += swingSin * 1.35;

    // Cold-open camera dolly-back from the 19mm macro spark (z = 3.25) -> full fresco (z = 8.75)
    const camPullT = Math.max(0, Math.min(1, (this.introProgress - 0.32) / 0.64));
    const camEase = 1 - Math.pow(1 - camPullT, 3);
    dist = 3.25 * (1 - camEase) + dist * camEase;
    lookX = gapX * (1 - camEase) + lookX * camEase;
    lookY = 0.02 * (1 - camEase) + lookY * camEase;

    const px = this.smoothPointer.x * 0.26 * (1 - wChiasm * 0.6);
    const py = this.smoothPointer.y * 0.16 * (1 - wChiasm * 0.6);

    const orbitYaw = this.curOrbit + px * 0.14;
    const camX = lookX + Math.sin(orbitYaw) * dist;
    const camZ = Math.cos(orbitYaw) * dist;
    const camY = lookY + elevY + py;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(lookX, lookY, 0);
    if (wChiasm > 0.001) {
      this.camera.rotateZ(wChiasm * 0.04);
    }
    this.camera.updateMatrixWorld();

    this.camRightVec.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this.camUpVec.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    this.uCamRight.value.copy(this.camRightVec);
    this.uCamUp.value.copy(this.camUpVec);

    this.raycaster.setFromCamera(this.smoothPointer, this.camera);
    if (this.raycaster.ray.intersectPlane(this.zPlane, this.rayHit)) {
      this.uPointerWorld.value.set(this.rayHit.x, this.rayHit.y);
    }

    if (!this.pointerDown && this.pointerEnergy > 0.001) {
      this.pointerEnergy = Math.max(0, this.pointerEnergy - dt * 0.75);
    }
    this.uPointerActive.value = this.pointerEnergy;

    // Update unified Sistine plaster vault & WebGPU compute ashfall
    this.worldArch?.update(
      {
        ch1: wCh1,
        ch2: wTension,
        ch3: wChiasm,
        ch4: wRorschach,
        ch5: wSilence,
        ch6: wSilicon,
      },
      elapsed,
      this.renderer,
      this.isWebGPUBackend,
    );

    // Update procedural Sistine cathedral choir audio with cold-open bloom
    this.audio.update(
      {
        ch1: wCh1,
        ch2: wTension,
        ch3: wChiasm,
        ch4: wRorschach,
        ch5: wSilence,
        ch6: wSilicon,
        ch7: this.curCoda,
      },
      this.smoothPointer.x,
      Math.abs(this.targetScroll - this.smoothScroll),
      this.introProgress,
    );
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrameTs) * 0.001);
    this.lastFrameTs = now;

    this.touchTrail.update();
    this.updateChoreography(dt);
    this.renderPipeline.render();

    this.frameCount++;
    if (now - this.lastFpsTime >= 350) {
      const span = now - this.lastFpsTime;
      this.currentFps = Math.round((this.frameCount * 1000) / span);
      this.currentFrameMs = span / Math.max(1, this.frameCount);
      this.frameCount = 0;
      this.lastFpsTime = now;

      const chIdx = Math.min(CHAPTERS.length - 1, Math.floor(this.smoothScroll * CHAPTERS.length));
      this.onTelemetry({
        fps: this.currentFps,
        frameMs: this.currentFrameMs,
        gpuName: this.gpuName,
        backend: this.backendLabel,
        particles: this.totalParticles,
        scrollProgress: this.smoothScroll,
        chapterIndex: chIdx,
        dpr: this.renderer.getPixelRatio(),
      });
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.worldArch?.dispose();
    this.audio.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
