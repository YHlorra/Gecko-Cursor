import type { GeckoPose, Vec2 } from './kinematics';

export interface SdfLimbSegment {
  shoulder: Vec2;
  elbow: Vec2;
  foot: Vec2;
  lift: number;
  baseAngle: number;
}

export interface SdfGeckoRigFrame {
  /** 10 continuous dorsal+tail joints: spine[0..4] + tail[1..5] */
  joints: Vec2[];
  /** Corresponding anatomical radii for harmonious real Leopard Gecko silhouette */
  radii: number[];
  /** 4 articulated terrestrial limbs [FL, FR, BL, BR] */
  limbs: [SdfLimbSegment, SdfLimbSegment, SdfLimbSegment, SdfLimbSegment];
}

/**
 * Golden-ratio Leopard Gecko dorsal radii (logical units, total length ~86.5u):
 * Strict visual hierarchy: Head (9.0) > Sleek Torso (7.95) > Plump Teardrop Carrot-Tail (6.30) > Pelvis (4.95) > Neck (4.65)
 * Rounded leaf-teardrop tail profile avoids a sharp needle cone while never exceeding torso width.
 */
export const SPINE_RADII = [4.65, 7.25, 7.95, 6.85, 4.95] as const;
export const TAIL_RADII = [5.65, 6.3, 5.8, 4.3, 2.25] as const;

export function jointHeightY(
  idx: number,
  standFactor: number,
  happyLift: number,
  crouchDrop: number,
  headLift: number,
): number {
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  if (idx === 0) return mix(3.9, 8.3, standFactor) - crouchDrop * 0.4 + headLift * 0.72;
  if (idx === 1) return mix(3.7, 6.4, standFactor) - crouchDrop * 0.45;
  if (idx === 2) return mix(3.6, 5.8, standFactor) - crouchDrop * 0.50;
  if (idx === 3) return mix(3.4, 5.4, standFactor) - crouchDrop * 0.45;
  if (idx === 4) return mix(3.1, 5.0, standFactor) - crouchDrop * 0.35;
  if (idx === 5) return mix(2.9, 5.2, standFactor) + happyLift * 0.25;
  if (idx === 6) return mix(2.9, 6.4, standFactor) + happyLift * 0.55;
  if (idx === 7) return mix(2.8, 8.5, standFactor) + happyLift * 0.90;
  if (idx === 8) return mix(2.4, 11.2, standFactor) + happyLift * 1.25;
  return mix(2.0, 13.6, standFactor) + happyLift * 1.55;
}

export function buildSdfRigFrame(pose: GeckoPose): SdfGeckoRigFrame {
  const bw = pose.bodyWidthScale;
  const joints: Vec2[] = [
    pose.spine[0],
    pose.spine[1],
    pose.spine[2],
    pose.spine[3],
    pose.spine[4],
    pose.tail[1],
    pose.tail[2],
    pose.tail[3],
    pose.tail[4],
    pose.tail[5],
  ];

  const radii: number[] = [
    SPINE_RADII[0] * bw,
    SPINE_RADII[1] * bw,
    SPINE_RADII[2] * bw,
    SPINE_RADII[3] * bw,
    SPINE_RADII[4] * bw,
    TAIL_RADII[0] * (0.96 + 0.04 * bw),
    TAIL_RADII[1] * (0.96 + 0.04 * bw),
    TAIL_RADII[2],
    TAIL_RADII[3],
    TAIL_RADII[4],
  ];

  const configs: Array<{ spineIdx: number; side: number; isFront: boolean; isTap: boolean }> = [
    { spineIdx: 1, side: -1, isFront: true, isTap: true },
    { spineIdx: 1, side: 1, isFront: true, isTap: false },
    { spineIdx: 3, side: -1, isFront: false, isTap: false },
    { spineIdx: 3, side: 1, isFront: false, isTap: false },
  ];

  // Authentic terrestrial leopard gecko sprawling gait (balanced reach ~11.8-12.3u from spine):
  // - Front elbows angle slightly BACKWARD & outward; forearms angle FORWARD-OUTWARD so paws sit clearly outside shoulders
  // - Hind knees angle slightly FORWARD & outward; shins angle BACKWARD-OUTWARD so hind paws frame the hips
  const limbs = configs.map((cfg, idx) => {
    const anchor = pose.spine[cfg.spineIdx];
    const swing = pose.legSwing[idx];
    const lift = pose.legLift[idx];
    const reach = cfg.isTap ? pose.pawTapReach * 10.2 : 0;
    const bellySplay = pose.bellyRoll * 2.1;

    if (cfg.isFront) {
      const shoulder: Vec2 = {
        x: anchor.x + 1.0,
        y: anchor.y + cfg.side * 5.0 * bw,
      };
      const elbow: Vec2 = {
        x: shoulder.x - 1.5 + swing * 3.1 + reach * 0.38,
        y: shoulder.y + cfg.side * (4.3 + bellySplay + lift * 0.65),
      };
      const foot: Vec2 = {
        x: elbow.x + 5.7 + swing * 3.5 + reach * 0.68,
        y: elbow.y + cfg.side * (2.5 - reach * 0.15 + bellySplay * 0.48),
      };
      const baseAngle = Math.atan2(foot.y - elbow.y, foot.x - elbow.x);
      return { shoulder, elbow, foot, lift, baseAngle };
    }

    const shoulder: Vec2 = {
      x: anchor.x - 1.0,
      y: anchor.y + cfg.side * 4.9 * bw,
    };
    const elbow: Vec2 = {
      x: shoulder.x + 1.6 + swing * 2.9,
      y: shoulder.y + cfg.side * (4.6 + bellySplay + lift * 0.65),
    };
    const foot: Vec2 = {
      x: elbow.x - 4.9 + swing * 3.4,
      y: elbow.y + cfg.side * (2.7 + bellySplay * 0.48),
    };
    const baseAngle = Math.atan2(foot.y - elbow.y, foot.x - elbow.x);
    return { shoulder, elbow, foot, lift, baseAngle };
  }) as [SdfLimbSegment, SdfLimbSegment, SdfLimbSegment, SdfLimbSegment];

  return { joints, radii, limbs };
}

/** Computes harmonious anatomical length-to-width & tail-to-body ratios for unit test guardrails */
export function computeGeckoSlendernessRatio(frame: SdfGeckoRigFrame): {
  totalLength: number;
  maxBodyDiameter: number;
  maxTailDiameter: number;
  tailLength: number;
  lengthToWidth: number;
  tailShare: number;
} {
  let torsoLen = 0;
  for (let i = 1; i <= 4; i++) {
    torsoLen += Math.hypot(
      frame.joints[i].x - frame.joints[i - 1].x,
      frame.joints[i].y - frame.joints[i - 1].y,
    );
  }
  let tailLength = 0;
  for (let i = 5; i < frame.joints.length; i++) {
    tailLength += Math.hypot(
      frame.joints[i].x - frame.joints[i - 1].x,
      frame.joints[i].y - frame.joints[i - 1].y,
    );
  }
  // Include ~20.0u broad heart-shaped head length from neck junction to rounded snout tip
  const totalLength = 20.0 + torsoLen + tailLength;
  const maxBodyDiameter = Math.max(...frame.radii.slice(0, 5)) * 2;
  const maxTailDiameter = Math.max(...frame.radii.slice(5)) * 2;
  return {
    totalLength,
    maxBodyDiameter,
    maxTailDiameter,
    tailLength,
    lengthToWidth: totalLength / maxBodyDiameter,
    tailShare: tailLength / totalLength,
  };
}
