import * as THREE from 'three/webgpu';
import type { ParticleCloudData } from './loadParticles';

/**
 * GPU-Driven 16-Bone Articulated Hand Kinematics (8 bones per hand, 0 extra draw calls)
 *
 * Bone layout:
 *   Adam (Left,  handId = 0):
 *     0: Forearm (root)
 *     1: Wrist
 *     2: Palm
 *     3: Thumb Proximal
 *     4: Thumb Distal
 *     5: Index Proximal (MCP -> PIP)
 *     6: Index Distal   (PIP -> Tip)
 *     7: Lower Fingers  (Middle / Ring / Pinky)
 *
 *   God  (Right, handId = 1):
 *     8:  Forearm (root)
 *     9:  Wrist
 *     10: Palm
 *     11: Thumb Proximal
 *     12: Thumb Distal
 *     13: Index Proximal (MCP -> PIP)
 *     14: Index Distal   (PIP -> Tip)
 *     15: Lower Fingers  (Middle / Ring / Pinky)
 *
 * Precomputed once/frame on CPU (~0.002 ms) into 16 THREE.Matrix4 skin matrices,
 * uploaded via uniformArray(boneMats, 'mat4') (1,024 bytes UBO) and applied via
 * 2-bone Linear Blend Skinning (LBS) in Three.js TSL positionNode.
 */

export const BONE_COUNT = 16;

interface BoneDef {
  parent: number;
  pivot: [number, number, number];
}

// Anatomical pivots calibrated directly to hands-particles.bin bounding geometry
const BONE_DEFS: BoneDef[] = [
  // Adam (Left: X in [-5.80, -0.26])
  { parent: -1, pivot: [-5.40, -0.35, 0.0] },  // 0: Adam Forearm
  { parent: 0,  pivot: [-3.25,  0.42, 0.0] },  // 1: Adam Wrist
  { parent: 1,  pivot: [-2.45,  0.22, 0.0] },  // 2: Adam Palm
  { parent: 2,  pivot: [-2.40, -0.10, 0.08] }, // 3: Adam Thumb Prox
  { parent: 3,  pivot: [-1.80, -0.34, 0.10] }, // 4: Adam Thumb Dist
  { parent: 2,  pivot: [-1.62,  0.08, 0.04] }, // 5: Adam Index Prox
  { parent: 5,  pivot: [-0.92, -0.02, 0.04] }, // 6: Adam Index Dist
  { parent: 2,  pivot: [-1.68, -0.30, -0.04] },// 7: Adam Lower Fingers

  // God (Right: X in [-0.25, +5.80])
  { parent: -1, pivot: [ 5.40, -0.10, 0.0] },  // 8:  God Forearm
  { parent: 8,  pivot: [ 3.35,  0.12, 0.0] },  // 9:  God Wrist
  { parent: 9,  pivot: [ 2.45, -0.06, 0.0] },  // 10: God Palm
  { parent: 10, pivot: [ 2.40, -0.28, 0.08] }, // 11: God Thumb Prox
  { parent: 11, pivot: [ 1.78, -0.52, 0.10] }, // 12: God Thumb Dist
  { parent: 10, pivot: [ 1.58, -0.02, 0.04] }, // 13: God Index Prox
  { parent: 13, pivot: [ 0.68, -0.05, 0.04] }, // 14: God Index Dist
  { parent: 10, pivot: [ 1.62, -0.36, -0.04] },// 15: God Lower Fingers
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Assigns each particle a packed vec4: [idxA, idxB, weightA, tremorMask]
 * Smooth axial smoothstep blending prevents knuckle tearing across joints.
 */
export function buildHandJointAttributes(cloud: ParticleCloudData): Float32Array {
  const { count, positions, metaA } = cloud;
  const out = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const x = positions[i * 3 + 0];
    const y = positions[i * 3 + 1];
    const handId = metaA[i * 4 + 3];

    let idxA = 0;
    let idxB = 0;
    let wA = 1.0;
    let tremor = 0.0;

    if (handId < 0.5) {
      // Adam (Left hand, X from -5.80 -> -0.26)
      tremor = smoothstep(-1.45, -0.28, x);

      if (x < -3.55) {
        idxA = 0; idxB = 1; wA = 1.0;
      } else if (x < -2.95) {
        // Forearm -> Wrist seam
        const t = smoothstep(-3.55, -2.95, x);
        idxA = 0; idxB = 1; wA = 1.0 - t;
      } else if (x < -2.25) {
        // Wrist -> Palm seam
        const t = smoothstep(-2.95, -2.25, x);
        idxA = 1; idxB = 2; wA = 1.0 - t;
      } else if (x < -1.52) {
        // Palm -> Thumb (lower) or Index Prox (upper)
        if (y < -0.24) {
          const t = smoothstep(-2.35, -1.75, x);
          idxA = 2; idxB = 3; wA = 1.0 - t;
        } else {
          const t = smoothstep(-1.95, -1.52, x);
          idxA = 2; idxB = 5; wA = 1.0 - t;
        }
      } else {
        // Finger region: X in [-1.52, -0.26]
        if (y < -0.32) {
          if (x < -1.20) {
            const t = smoothstep(-1.60, -1.20, x);
            idxA = 3; idxB = 4; wA = 1.0 - t;
          } else {
            const t = smoothstep(-1.55, -1.10, x);
            idxA = 2; idxB = 7; wA = 1.0 - t;
          }
        } else {
          // Index finger proximal -> distal
          const t = smoothstep(-1.18, -0.68, x);
          idxA = 5; idxB = 6; wA = 1.0 - t;
        }
      }
    } else if (handId < 1.5) {
      // God (Right hand, X from +5.80 -> -0.25)
      tremor = smoothstep(1.35, -0.20, x);

      if (x > 3.65) {
        idxA = 8; idxB = 9; wA = 1.0;
      } else if (x > 3.05) {
        // Forearm -> Wrist seam
        const t = smoothstep(3.65, 3.05, x);
        idxA = 8; idxB = 9; wA = 1.0 - t;
      } else if (x > 2.25) {
        // Wrist -> Palm seam
        const t = smoothstep(3.05, 2.25, x);
        idxA = 9; idxB = 10; wA = 1.0 - t;
      } else if (x > 1.48) {
        // Palm -> Thumb (lower) or Index Prox (upper)
        if (y < -0.38) {
          const t = smoothstep(2.30, 1.70, x);
          idxA = 10; idxB = 11; wA = 1.0 - t;
        } else {
          const t = smoothstep(1.92, 1.48, x);
          idxA = 10; idxB = 13; wA = 1.0 - t;
        }
      } else {
        // Finger region: X in [-0.25, +1.48]
        if (y < -0.30) {
          if (x > 1.15) {
            const t = smoothstep(1.55, 1.15, x);
            idxA = 11; idxB = 12; wA = 1.0 - t;
          } else {
            const t = smoothstep(1.52, 1.05, x);
            idxA = 10; idxB = 15; wA = 1.0 - t;
          }
        } else {
          // Index finger proximal -> distal
          const t = smoothstep(1.02, 0.42, x);
          idxA = 13; idxB = 14; wA = 1.0 - t;
        }
      }
    } else {
      // Plaster & Foreground dust — identity bone, zero tremor
      idxA = 0; idxB = 0; wA = 1.0; tremor = 0.0;
    }

    out[i * 4 + 0] = idxA;
    out[i * 4 + 1] = idxB;
    out[i * 4 + 2] = wA;
    out[i * 4 + 3] = tremor;
  }

  return out;
}

export interface HandPoseState {
  // Beat / Chapter weights (0..1)
  w01: number; // The 19mm Seam
  w02: number; // By Subtraction
  w03: number; // The Chiasm (trembling reach)
  w04: number; // The Crimson Shroud (Adam recoil)
  w05: number; // The Mute Plaster (Adam curls in solitude)
  w06: number; // The Borrowed Spark (Adam palm-up offering, rigid synthetic counter-reach)
  w07: number; // The Unclosed Seam (mirrored hesitation)
  w08: number; // Return to Stone (exhale & relax)
  w09: number; // Coda: Open Gap (Frame-1 living breath)
  introProgress: number; // 0 -> 1 cold open (Adam lifts from curled rest)
  elapsed: number;
}

const DEG = Math.PI / 180;

export class HandRigAnimator {
  public readonly boneMatrices: THREE.Matrix4[];

  private localRotZ = new Float32Array(BONE_COUNT);
  private localRotY = new Float32Array(BONE_COUNT);
  private localShiftX = new Float32Array(BONE_COUNT);
  private localShiftY = new Float32Array(BONE_COUNT);

  private tmpT1 = new THREE.Matrix4();
  private tmpT2 = new THREE.Matrix4();
  private tmpRz = new THREE.Matrix4();
  private tmpRy = new THREE.Matrix4();
  private tmpLocal = new THREE.Matrix4();

  constructor() {
    this.boneMatrices = Array.from({ length: BONE_COUNT }, () => new THREE.Matrix4());
  }

  public update(state: HandPoseState): void {
    const {
      w01, w02, w03, w04, w05, w06, w07, w08, w09,
      introProgress,
      elapsed,
    } = state;

    this.localRotZ.fill(0);
    this.localRotY.fill(0);
    this.localShiftX.fill(0);
    this.localShiftY.fill(0);

    // Cold-open waking curl: Adam's hand starts relaxed/curled and lifts into position on 0.65 -> 1.0
    const introWake = 1.0 - smoothstep(0.62, 1.0, introProgress);

    // Subtle organic living breath
    const breathA = Math.sin(elapsed * 0.95) * 1.4;
    const breathG = Math.sin(elapsed * 0.88 + 1.2) * 1.1;

    // Micro-tremor during Beat 03 (The Chiasm) & Beat 07 (Unclosed Seam)
    const tremorAmp = (w03 * 1.85 + w07 * 0.65) * Math.sin(elapsed * 19.0);

    // =========================================================================
    // ADAM (LEFT HAND: bones 0..7) — Expressive Acting Across All 9 Beats
    // Positive Z rotation tilts fingers UP; negative Z curls fingers DOWN
    // =========================================================================
    const adamForearmZ =
      introWake * -5.0 +
      w01 * (breathA * 0.35) +
      w02 * 2.5 +
      w03 * 3.0 +
      w04 * -4.5 + // Recoils slightly from the crimson brain revelation
      w05 * -3.5 + // Sinks gently in solitude
      w06 * 3.5 +  // Lifts in palm-up offering
      w07 * 1.5 +
      w08 * (breathA * 0.4) +
      w09 * (breathA * 0.35);

    const adamWristZ =
      introWake * -11.0 +
      w01 * (-2.0 + breathA * 0.5) +
      w02 * 5.5 +
      w03 * 4.0 +
      w04 * -9.5 + // Wrist draws back in awe
      w05 * -7.0 +
      w06 * 7.5 +  // Offering upward tilt
      w07 * 2.0 +
      w08 * (-1.0 + breathA * 0.4) +
      w09 * (-1.5 + breathA * 0.5);

    const adamIndexProxZ =
      introWake * -18.0 +
      w01 * (1.5 + breathA * 0.6) +
      w02 * 6.0 +  // Testing the void
      w03 * (4.5 + tremorAmp) +
      w04 * 8.5 +  // Fingers spread open in shock
      w05 * -13.0 +// Slowly curling half-closed alone
      w06 * 5.0 +
      w07 * (2.5 + tremorAmp * 0.5) +
      w08 * 1.0 +
      w09 * (1.5 + breathA * 0.5);

    const adamIndexDistZ =
      introWake * -16.0 +
      w01 * 1.0 +
      w02 * 4.5 +
      w03 * (3.0 + tremorAmp * 1.2) +
      w04 * 6.0 +
      w05 * -11.0 +
      w06 * 3.0 +
      w07 * 1.5 +
      w08 * 0.5 +
      w09 * 1.0;

    const adamLowerFingersZ =
      introWake * -16.0 +
      w01 * (-2.0 + breathA * 0.4) +
      w02 * -9.0 +  // Curled inward while index extends
      w03 * -6.0 +
      w04 * 10.0 +  // Splayed open
      w05 * -17.0 + // Curling into quiet solitude
      w06 * 7.0 +   // Open palm offering
      w07 * -4.0 +
      w08 * -1.5 +
      w09 * (-2.0 + breathA * 0.4);

    const adamThumbZ =
      introWake * -8.0 +
      w04 * -9.0 +
      w05 * 6.0 +
      w06 * -7.0;

    // Subtle Y-axis palm roll (turns palm slightly toward viewer in Beat 03 / 06)
    const adamPalmY =
      w03 * 11.0 +
      w04 * -10.0 +
      w06 * 16.0 +
      w07 * 6.0;

    // Subtle horizontal reach/recoil shift on root
    const adamShiftX =
      introWake * -0.22 +
      w02 * 0.08 +
      w03 * 0.14 +
      w04 * -0.18 +
      w05 * -0.06 +
      w06 * 0.06;

    this.localRotZ[0] = adamForearmZ * DEG;
    this.localShiftX[0] = adamShiftX;
    this.localRotZ[1] = adamWristZ * DEG;
    this.localRotY[2] = adamPalmY * DEG;
    this.localRotZ[3] = adamThumbZ * DEG;
    this.localRotZ[4] = (adamThumbZ * 0.6) * DEG;
    this.localRotZ[5] = adamIndexProxZ * DEG;
    this.localRotZ[6] = adamIndexDistZ * DEG;
    this.localRotZ[7] = adamLowerFingersZ * DEG;

    // =========================================================================
    // GOD / SYNTHETIC HAND (RIGHT HAND: bones 8..15)
    // Negative Z tilts fingers UP toward center; positive Z curls DOWN
    // =========================================================================
    const godForearmZ =
      introWake * 4.0 +
      w01 * (breathG * 0.3) +
      w02 * -2.5 +
      w03 * -2.5 +
      w06 * -1.5 + // Crisp geometric stance
      w07 * -1.5 +
      w08 * (breathG * 0.3) +
      w09 * (breathG * 0.3);

    const godWristZ =
      introWake * 8.0 +
      w01 * (breathG * 0.4) +
      w02 * -5.0 +
      w03 * -3.5 +
      w06 * -4.0 +
      w07 * -2.0 +
      w08 * (breathG * 0.4) +
      w09 * (breathG * 0.4);

    const godIndexProxZ =
      introWake * 12.0 +
      w01 * (-1.0 + breathG * 0.4) +
      w02 * -4.5 +
      w03 * (-4.0 - tremorAmp) +
      w06 * -6.5 + // Rigid synthetic reach
      w07 * (-2.5 - tremorAmp * 0.5) +
      w08 * -1.0 +
      w09 * (-1.0 + breathG * 0.4);

    const godIndexDistZ =
      introWake * 10.0 +
      w02 * -3.0 +
      w03 * (-2.5 - tremorAmp * 1.1) +
      w06 * -4.0 +
      w07 * -1.5;

    const godLowerFingersZ =
      introWake * 12.0 +
      w01 * 1.5 +
      w02 * 7.5 +
      w03 * 5.0 +
      w06 * 11.0 + // Tight synthetic curl while index points
      w07 * 4.0 +
      w08 * 1.5 +
      w09 * 1.5;

    const godPalmY =
      w03 * -11.0 +
      w06 * -14.0 +
      w07 * -6.0;

    const godShiftX =
      introWake * 0.22 +
      w02 * -0.06 +
      w03 * -0.14 +
      w06 * -0.05;

    this.localRotZ[8] = godForearmZ * DEG;
    this.localShiftX[8] = godShiftX;
    this.localRotZ[9] = godWristZ * DEG;
    this.localRotY[10] = godPalmY * DEG;
    this.localRotZ[11] = (introWake * 6.0) * DEG;
    this.localRotZ[12] = (introWake * 4.0) * DEG;
    this.localRotZ[13] = godIndexProxZ * DEG;
    this.localRotZ[14] = godIndexDistZ * DEG;
    this.localRotZ[15] = godLowerFingersZ * DEG;

    // Hierarchical Forward Kinematics: M_world[b] = M_world[parent] * T(pivot + shift) * Ry * Rz * T(-pivot)
    for (let b = 0; b < BONE_COUNT; b++) {
      const def = BONE_DEFS[b];
      const [px, py, pz] = def.pivot;

      this.tmpT1.makeTranslation(px + this.localShiftX[b], py + this.localShiftY[b], pz);
      this.tmpRy.makeRotationY(this.localRotY[b]);
      this.tmpRz.makeRotationZ(this.localRotZ[b]);
      this.tmpT2.makeTranslation(-px, -py, -pz);

      this.tmpLocal.copy(this.tmpT1).multiply(this.tmpRy).multiply(this.tmpRz).multiply(this.tmpT2);

      if (def.parent >= 0) {
        this.boneMatrices[b].multiplyMatrices(this.boneMatrices[def.parent], this.tmpLocal);
      } else {
        this.boneMatrices[b].copy(this.tmpLocal);
      }
    }
  }
}
