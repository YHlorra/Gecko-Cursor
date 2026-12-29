import { buildSdfRigFrame, jointHeightY } from './geckoSdfMath';
import {
  RENDER_PERF_PARAMS,
  RIM_STYLE_PRESETS,
  resolveDizzyEyePhase,
} from './geckoParams';
import type { GeckoPose } from './kinematics';
import type { GeckoMorph } from './morphs';
import type { GeckoBehavior } from './stateMachine';

export type RimStyle = 'soft' | 'none' | 'sticker';

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uPetCenter;
uniform float uScale;       // pixels per logical unit
uniform float uTime;
uniform float uSeed;
uniform float uOpacity;
uniform vec4 uRimConfig;    // x = rimWidth (0=off), yzw = rim RGB color

// CPU-precomputed world <-> gecko-local 3x3 rotation & head inverse rotation (ZERO per-pixel trig!)
uniform mat3 uWorldToLocal;
uniform mat3 uHeadInvMat;
uniform vec3 uHeadOrg;
uniform float uRotCos;
uniform float uRotSin;

// CPU-precomputed 3D skeleton: 10 joints (xyz = 3D pos, w = effective radius)
uniform vec4 uJointPos[10];
// CPU-precomputed 4 limbs 3D shoulder, elbow, foot (xyz) + lift/angle in w
uniform vec4 uLimbSh[4];
uniform vec4 uLimbEl[4];
uniform vec4 uLimbFt[4];

// Expression & gaze uniforms
uniform vec4 uFace;         // x = eyeLook.x, y = eyeLook.y, z = blinkClosed, w = headPitch
uniform vec4 uExpr;         // x = tongueOut, y = tongueCurl, z = bellyRoll, w = happyAmount
uniform vec4 uFlags;        // x = sleeping, y = dizzyPhase, z = pupilDilate, w = isCrouch

// Morph palette (all 8 real leopard gecko morphs switchable in 0ms!)
uniform vec3 uColHead;
uniform vec3 uColTorsoA;
uniform vec3 uColTorsoB;
uniform vec3 uColTailA;
uniform vec3 uColTailB;
uniform vec3 uColTailTip;
uniform vec3 uColBelly;
uniform vec3 uColLimb;
uniform vec3 uColSpot;
uniform vec3 uColIris;
uniform vec3 uColPupil;
uniform vec3 uColOutline;
uniform vec3 uColBlush;
uniform vec2 uPattern;      // x = carrotCoverage, y = spotDensity

// Material IDs for exact 3D hit shading
const float MAT_BODY   = 1.0;
const float MAT_HEAD   = 2.0;
const float MAT_LIMB   = 3.0;
const float MAT_EYE_L  = 4.0;
const float MAT_EYE_R  = 5.0;
const float MAT_TONGUE = 6.0;

// Constant elevated front-3/4 studio camera basis (pre-normalized constants)
const vec3 CAM_POS   = vec3(0.0, 44.5, 106.0);
const vec3 CAM_FWD   = vec3(0.0, -0.345976, -0.938243);
const vec3 CAM_RIGHT = vec3(1.0, 0.0, 0.0);
const vec3 CAM_UP    = vec3(0.0, 0.938243, -0.345976);

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

vec2 sminBlend(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return vec2(mix(b, a, h) - k * h * (1.0 - h), h);
}

float sdTaperedCapsule3D(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

float sdEllipsoid3D(vec3 p, vec3 r) {
  vec3 pr = p / r;
  float k0 = length(pr);
  if (k0 < 1e-5) return -min(r.x, min(r.y, r.z));
  float k1 = length(pr / r);
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7) + uSeed * 0.013);
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + uSeed * 0.007);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Fast 3D torso + plump Carrot-Tail SDF (distance only during marching!)
float mapTorsoTailDist(vec3 p) {
  if (p.x > 24.0 || p.x < -56.0 || p.y > 23.0 || p.y < -5.0 || abs(p.z) > 32.0) {
    return 20.0;
  }

  float d = 1e5;
  vec3 prevP = uJointPos[0].xyz;
  float prevR = uJointPos[0].w;

  for (int i = 0; i < 9; i++) {
    vec4 jB = uJointPos[i + 1];
    vec3 b = jB.xyz;
    float rb = jB.w;

    vec3 pa = p - prevP;
    vec3 ba = b - prevP;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    vec3 diff = pa - ba * h;
    float r = mix(prevR, rb, h);
    float yFlat = (i < 4) ? 1.24 : 1.14;
    float segD = length(vec3(diff.x, diff.y * yFlat, diff.z)) * ((i < 4) ? 0.9225 : 0.9533) - r;

    // Gentle plush caudal tail whorls
    if (i >= 5 && i <= 8) {
      float segT = (float(i) + h) * 0.111111;
      float tailEnv = smoothstep(0.52, 0.62, segT) * smoothstep(0.96, 0.84, segT);
      segD -= sin(segT * 46.0) * 0.15 * tailEnv;
    }

    float k = (i == 0 || i == 3 || i == 4) ? 1.85 : 2.35;
    d = smin(d, segD, k);
    prevP = b;
    prevR = rb;
  }
  return d;
}

// Detailed torso+tail parameter evaluation (called ONLY ONCE on surface hit!)
vec3 evalTorsoTailParams(vec3 p) {
  float d = 1e5;
  float bestT = 0.0;
  float bestLat = 0.0;
  vec3 prevP = uJointPos[0].xyz;
  float prevR = uJointPos[0].w;

  for (int i = 0; i < 9; i++) {
    vec4 jB = uJointPos[i + 1];
    vec3 b = jB.xyz;
    float rb = jB.w;

    vec3 pa = p - prevP;
    vec3 ba = b - prevP;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    vec3 diff = pa - ba * h;
    float r = mix(prevR, rb, h);
    float yFlat = (i < 4) ? 1.24 : 1.14;
    float segD = length(vec3(diff.x, diff.y * yFlat, diff.z)) * ((i < 4) ? 0.9225 : 0.9533) - r;
    float segT = (float(i) + h) * 0.111111;

    vec2 segDirXZ = normalize(ba.xz + vec2(1e-5, 0.0));
    float segLat = (diff.z * segDirXZ.x - diff.x * segDirXZ.y) / max(r, 0.5);

    float k = (i == 0 || i == 3 || i == 4) ? 1.85 : 2.35;
    vec2 m = sminBlend(d, segD, k);
    d = m.x;
    bestT = mix(bestT, segT, 1.0 - m.y);
    bestLat = mix(bestLat, segLat, 1.0 - m.y);

    prevP = b;
    prevR = rb;
  }
  return vec3(d, bestT, bestLat);
}

// Sculpted cute-authentic 3D Baby Leopard Gecko head
float mapHead3D(vec3 hp) {
  if (dot(hp, hp) > 320.0) return length(hp) - 13.0;

  // Symmetric cheeks & brow hoods folded via abs(hp.z) — cuts 2 ellipsoid SDFs cleanly!
  vec3 hps = vec3(hp.x, hp.y, abs(hp.z));
  float cranium = sdEllipsoid3D(hp - vec3(-0.9, 0.45, 0.0), vec3(7.8, 5.4, 7.6));
  float cheek   = sdEllipsoid3D(hps - vec3(-2.1, -0.45, 4.6), vec3(4.3, 3.6, 3.7));
  float brow    = sdEllipsoid3D(hps - vec3(2.8, 3.05, 4.45), vec3(3.2, 1.55, 2.20));
  float snout   = sdEllipsoid3D(hp - vec3(4.6, -0.35, 0.0), vec3(5.9, 3.85, 5.1));
  float nose    = sdEllipsoid3D(hp - vec3(8.5, -0.55, 0.0), vec3(2.8, 2.45, 3.1));
  float chin    = sdEllipsoid3D(hp - vec3(3.2, -2.55, 0.0), vec3(5.8, 2.25, 4.6));

  float h = smin(cranium, cheek, 2.4);
  h = smin(h, brow, 1.45);
  h = smin(h, snout, 2.6);
  h = smin(h, nose, 2.2);
  h = smin(h, chin, 2.0);
  return h;
}

vec2 mapEyes3D(vec3 hp) {
  float eyeR = 3.08 + uFlags.z * 0.22;
  float dL = length(hp - vec3(3.75, 1.45, -4.55)) - eyeR;
  float dR = length(hp - vec3(3.75, 1.45,  4.55)) - eyeR;
  return vec2(dL, dR);
}

float mapTongue3D(vec3 hp) {
  float outAmt = uExpr.x;
  if (outAmt < 0.03) return 1e5;
  float len = 5.4 * outAmt;
  float curl = uExpr.y;
  vec3 p0 = vec3(9.3, -1.35, 0.0);
  vec3 p1 = vec3(9.3 + len * 0.52, -0.95 + curl * 1.9, 0.25 + curl * 0.9);
  vec3 p2 = vec3(9.3 + len * 0.85, 0.45 + curl * 3.6, 0.55 + curl * 1.8);
  float s1 = sdTaperedCapsule3D(hp, p0, p1, 1.05, 1.32);
  float s2 = sdTaperedCapsule3D(hp, p1, p2, 1.32, 1.15);
  return smin(s1, s2, 0.72);
}

// 4 standing 3D terrestrial limbs (with optional toe skip during fast normal evaluation!)
float mapLimbs3D(vec3 p, bool withToes) {
  if (p.x > 28.0 || p.x < -30.0 || p.y > 14.0 || p.y < -3.0 || abs(p.z) > 26.0) {
    return 18.0;
  }

  float d = 1e5;
  for (int i = 0; i < 4; i++) {
    vec3 sh = uLimbSh[i].xyz;
    vec3 el = uLimbEl[i].xyz;
    vec3 ft = uLimbFt[i].xyz;

    vec3 dm = p - (sh + ft) * 0.5;
    if (dot(dm, dm) > 180.0) continue;

    float upper = sdTaperedCapsule3D(p, sh, el, 2.20, 1.78);
    float lower = sdTaperedCapsule3D(p, el, ft, 1.78, 1.52);
    float palm  = sdEllipsoid3D(p - ft, vec3(1.85, 1.15, 1.85));
    float limbD = smin(smin(upper, lower, 0.95), palm, 0.75);

    if (withToes) {
      vec3 df = p - ft;
      if (dot(df, df) < 26.0) {
        float ang = uLimbFt[i].w;
        for (int t = 0; t < 4; t++) {
          float ta = ang + (float(t) - 1.5) * 0.48;
          float tLen = (t == 1 || t == 2) ? 2.45 : 1.95;
          vec3 tip = ft + vec3(cos(ta) * tLen, -0.35, sin(ta) * tLen);
          float toe = sdTaperedCapsule3D(p, ft + vec3(0.0, -0.1, 0.0), tip, 0.58, 0.38);
          limbD = smin(limbD, toe, 0.25);
        }
      }
    }

    d = min(d, limbD);
  }
  return d;
}

// The surface trace includes eyes and toes. Normal samples use the smooth skin.
vec2 mapScene(vec3 p, bool surface) {
  float dBody = mapTorsoTailDist(p);
  vec3 hp = uHeadInvMat * (p - uHeadOrg);
  float dHead = mapHead3D(hp);
  float dLimb = mapLimbs3D(p, surface);

  float dBodyHead = smin(dBody, dHead, 1.85);
  float d = smin(dBodyHead, dLimb, 1.15);

  float mat = MAT_BODY;
  if (dHead < dBody + 0.5 && dHead < dLimb + 0.4) {
    mat = MAT_HEAD;
  } else if (dLimb < dBodyHead - 0.15) {
    mat = MAT_LIMB;
  }

  if (surface && uFlags.x < 0.5 && uExpr.w <= 0.25) {
    vec2 dEyes = mapEyes3D(hp);
    if (dEyes.x < d) { d = dEyes.x; mat = MAT_EYE_L; }
    if (dEyes.y < d) { d = dEyes.y; mat = MAT_EYE_R; }
  }

  if (uExpr.x > 0.03) {
    float dTongue = mapTongue3D(hp);
    if (dTongue < d) { d = dTongue; mat = MAT_TONGUE; }
  }

  return vec2(d, mat);
}

float sampleCleanSpots(vec2 uv, float density) {
  if (density < 0.02) return 0.0;
  vec2 warp = vec2(vnoise(uv * 2.4 + 1.3), vnoise(uv * 2.4 + 7.9)) - 0.5;
  vec2 wuv = uv + warp * 0.22;
  vec2 grid = wuv * mix(3.8, 6.8, density);
  vec2 cell = floor(grid);
  vec2 f = fract(grid) - 0.5;
  float rnd = hash21(cell);
  if (rnd < 1.0 - density * 0.70) return 0.0;
  vec2 jitter = (hash22(cell + vec2(13.7, 29.1)) - 0.5) * 0.34;
  float r = 0.15 + 0.16 * hash21(cell + 51.3);
  return 1.0 - smoothstep(r * 0.55, r, length(f - jitter));
}

float evalSoftPearlGrain(vec2 uv) {
  vec2 cell = floor(uv);
  vec2 f = fract(uv) - 0.5;
  vec2 jit = (hash22(cell + vec2(3.7, 9.2)) - 0.5) * 0.32;
  return smoothstep(0.38, 0.08, length(f - jit));
}

float evalFloorShadow(vec3 hitFloorWorld, float standFactor) {
  // Fast 2D rotation via precomputed uRotCos / uRotSin
  vec2 xz = vec2(
    uRotCos * hitFloorWorld.x + uRotSin * hitFloorWorld.z - 6.0,
   -uRotSin * hitFloorWorld.x + uRotCos * hitFloorWorld.z
  );
  vec2 q = xz - vec2(1.4, 0.8);

  float sh = 0.0;
  for (int i = 0; i < 10; i += 2) {
    vec2 j = uJointPos[i].xz;
    float r = uJointPos[i].w * (1.22 + (1.0 - standFactor) * 0.14);
    float w = (i >= 6) ? 0.52 : 0.88;
    sh = max(sh, (1.0 - smoothstep(r * 0.35, r * 1.65, length(q - j))) * w);
  }
  sh = max(sh, (1.0 - smoothstep(3.5, 13.5, length(q - uHeadOrg.xz))) * 0.74);

  for (int i = 0; i < 4; i++) {
    vec2 ft = uLimbFt[i].xz;
    float lift = uLimbEl[i].w;
    float pawSh = (1.0 - smoothstep(1.2, 4.6 + lift * 2.5, length(q - ft))) * (0.78 - lift * 0.35);
    sh = max(sh, pawSh);
  }

  return clamp(sh * 0.21, 0.0, 0.21);
}

void main() {
  vec2 fragPx = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 relPx = fragPx - uPetCenter;

  float maxRadiusPx = 68.0 * uScale;
  if (dot(relPx, relPx) > maxRadiusPx * maxRadiusPx) {
    discard;
  }

  vec2 screenU = vec2(relPx.x, -relPx.y) / max(uScale, 0.5);
  vec3 roW = CAM_POS + CAM_RIGHT * (screenU.x * 0.90) + CAM_UP * (screenU.y * 0.90);
  vec3 rdW = normalize(CAM_FWD + (CAM_RIGHT * screenU.x + CAM_UP * screenU.y) * 0.0022);

  float standFactor = 1.0 - max(uFlags.x * 0.88, uFlags.w * 0.52);

  // Soft grounded floor contact shadow
  float floorAlpha = 0.0;
  if (rdW.y < -0.001) {
    float tFloor = -roW.y / rdW.y;
    if (tFloor > 0.0 && tFloor < 240.0) {
      floorAlpha = evalFloorShadow(roW + rdW * tFloor, standFactor);
    }
  }

  // Transform ray into gecko-local 3D space via precomputed 3x3 matrix (0 trig!)
  vec3 pivotShift = vec3(0.0, 5.8 + sin(clamp(uExpr.z, 0.0, 1.0) * 3.14159265) * 1.4, 0.0);
  vec3 ro = uWorldToLocal * (roW - pivotShift) + pivotShift - vec3(6.0, 0.0, 0.0);
  vec3 rd = normalize(uWorldToLocal * rdW);

  // Tight bounding-sphere reject around the gecko
  vec3 oc = ro - vec3(-8.5, 6.4, 0.0);
  float bProj = dot(oc, rd);
  float cTerm = dot(oc, oc) - 46.5 * 46.5;
  float disc = bProj * bProj - cTerm;

  vec3 shadowCol = vec3(0.22, 0.18, 0.15);
  if (disc < 0.0) {
    if (floorAlpha < 0.004) discard;
    fragColor = vec4(shadowCol, floorAlpha * uOpacity);
    return;
  }

  float sqrtDisc = sqrt(disc);
  float tStart = max(0.0, -bProj - sqrtDisc);
  float tEnd = -bProj + sqrtDisc;

  // One call site for the scene keeps drivers from inlining the full gecko
  // again for each of the four normal samples in each material branch.
  const int traceSteps = 20;
  const int normalSamples = 4;
  const vec2 k = vec2(1.0, -1.0);
  const vec3 directions[4] = vec3[4](k.xyy, k.yyx, k.yxy, k.xxx);
  vec3 gradient = vec3(0.0);
  int sampleIndex = 0;
  float t = tStart;
  float minDist = 1e5;
  float hitMat = 0.0;
  bool hit = false;

  for (int i = 0; i < traceSteps + normalSamples; i++) {
    vec3 dir = hit ? directions[sampleIndex] : vec3(0.0);
    vec2 res = mapScene(ro + rd * t + dir * 0.20, !hit);
    if (hit) {
      // Freeze t at the hit and accumulate the tetrahedral gradient.
      gradient += dir * res.x;
      if (++sampleIndex == normalSamples) break;
      continue;
    }
    float d = res.x;
    minDist = min(minDist, d);
    if (d < 0.16) {
      hit = true;
      hitMat = res.y;
      // Eyes already have an analytic sphere normal.
      if (hitMat == MAT_EYE_L || hitMat == MAT_EYE_R) break;
      continue;
    }
    t += max(d * 1.02, 0.28);
    if (t > tEnd || i + 1 == traceSteps) break;
  }

  // Selectable rim outline: 'none' (0), 'soft' warm cream (1.42u), or 'sticker' crisp white (2.25u)
  float rimWidth = uRimConfig.x;
  float rimMask = 0.0;
  if (rimWidth > 0.05) {
    float aa = 0.72 / max(uScale, 0.5);
    rimMask = 1.0 - smoothstep(rimWidth - aa, rimWidth + aa, minDist);
  }

  if (!hit) {
    if (rimMask < 0.004 && floorAlpha < 0.004) discard;
    vec3 outCol = mix(shadowCol, uRimConfig.yzw, rimMask);
    float outAlpha = max(floorAlpha, rimMask * 0.96) * uOpacity;
    fragColor = vec4(outCol, clamp(outAlpha, 0.0, 1.0));
    return;
  }

  // --- SHADE THE 3D HIT SURFACE ---
  vec3 pHit = ro + rd * t;
  vec3 hp = uHeadInvMat * (pHit - uHeadOrg);
  vec3 V = -rdW;

  // Eye-comfort warm matte studio lighting (gentle, glare-free, zero harsh harshness!)
  vec3 Lkey  = normalize(vec3(-0.34, 0.78, 0.52));
  vec3 Lfill = normalize(vec3(0.55, 0.25, 0.78));
  vec3 Hkey  = normalize(Lkey + V);

  vec3 lit = vec3(1.0);

  if (hitMat == MAT_EYE_L || hitMat == MAT_EYE_R) {
    // Analytic sphere normal for eyes (zero extra SDF calls!)
    float side = (hitMat == MAT_EYE_L) ? -1.0 : 1.0;
    vec3 eyeC = vec3(3.75, 1.45, side * 4.55);
    vec3 eyeNHead = normalize(hp - eyeC);

    vec3 camDirHead = normalize(uHeadInvMat * (-rd));
    vec3 lookDir = normalize(
      camDirHead * 0.78 +
      vec3(0.32, 0.08 - uFace.y * 0.22, side * 0.24 + uFace.x * 0.30)
    );

    vec3 eyeUp = normalize(vec3(0.0, 1.0, 0.0) - lookDir * lookDir.y);
    vec3 eyeRight = cross(lookDir, eyeUp);

    float cosGaze = dot(eyeNHead, lookDir);
    float ang = acos(clamp(cosGaze, -1.0, 1.0));
    float ex = dot(eyeNHead, eyeRight);
    float ey = dot(eyeNHead, eyeUp);

    float irisEdge = 0.80;
    float pupilEdge = 0.62 + uFlags.z * 0.07;

    vec3 eyeCol = vec3(0.95, 0.91, 0.85);
    float irisMask = 1.0 - smoothstep(irisEdge - 0.08, irisEdge + 0.04, ang);
    vec3 warmIris = mix(uColIris, vec3(0.94, 0.64, 0.24), 0.38);
    eyeCol = mix(eyeCol, warmIris, irisMask);

    float pupilMask = 1.0 - smoothstep(pupilEdge - 0.06, pupilEdge + 0.03, ang);
    eyeCol = mix(eyeCol, uColPupil, pupilMask);

    if (uFlags.y > 0.05) {
      float spiral = sin(ang * 13.0 - atan(ey, ex) * 2.0 - uTime * 8.5);
      eyeCol = mix(vec3(0.96, 0.93, 0.88), vec3(0.24, 0.16, 0.12), smoothstep(-0.15, 0.25, spiral));
    } else {
      float c1 = 1.0 - smoothstep(0.11, 0.19, length(vec2(ex + 0.18, ey - 0.22)));
      float c2 = 1.0 - smoothstep(0.055, 0.105, length(vec2(ex - 0.20, ey + 0.16)));
      eyeCol = mix(eyeCol, vec3(0.99, 0.98, 0.96), clamp(c1 * 0.95 + c2 * 0.72, 0.0, 1.0));
    }

    // Gentle blinking eyelid cover
    float blink = clamp(uFace.z, 0.0, 1.0);
    if (blink > 0.02) {
      float lidLine = mix(0.96, -0.82, blink);
      float lidMask = smoothstep(lidLine - 0.09, lidLine + 0.05, eyeNHead.y);
      eyeCol = mix(eyeCol, uColHead * 0.92, lidMask);
    }

    vec3 N = normalize(transpose(uWorldToLocal) * (transpose(uHeadInvMat) * eyeNHead));
    float ndl = max(dot(N, Lkey), 0.0);
    float corneaSpec = pow(max(dot(N, Hkey), 0.0), 42.0) * 0.28;
    lit = eyeCol * (0.86 + 0.16 * ndl) + vec3(0.99, 0.98, 0.95) * corneaSpec;
  } else if (hitMat == MAT_TONGUE) {
    vec3 Nlocal = normalize(gradient);
    vec3 N = normalize(transpose(uWorldToLocal) * Nlocal);
    float ndlSoft = smoothstep(-0.35, 0.92, dot(N, Lkey));
    vec3 pink = mix(vec3(0.92, 0.48, 0.56), vec3(0.97, 0.65, 0.71), ndlSoft);
    float wet = pow(max(dot(N, Hkey), 0.0), 22.0) * 0.22;
    lit = pink + vec3(1.0, 0.95, 0.96) * wet;
  } else {
    vec3 Nlocal = normalize(gradient);
    vec3 N = normalize(transpose(uWorldToLocal) * Nlocal);
    float ndlSoft = smoothstep(-0.35, 0.92, dot(N, Lkey));
    float fillDiff = clamp(dot(N, Lfill) * 0.5 + 0.5, 0.0, 1.0);
    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);

    vec3 bt = evalTorsoTailParams(pHit);
    float bodyT = clamp(bt.y, 0.0, 1.0);
    float bodyLat = bt.z;

    float headWeight = (hitMat == MAT_HEAD) ? 1.0 : smoothstep(12.0, 18.0, pHit.x);
    float limbWeight = (hitMat == MAT_LIMB) ? 1.0 : 0.0;

    float torsoBlend = smoothstep(0.08, 0.48, bodyT);
    vec3 torsoCol = mix(uColTorsoA, uColTorsoB, torsoBlend);

    float tailLocalT = clamp((bodyT - 0.50) / 0.50, 0.0, 1.0);
    vec3 tailCol = mix(uColTailA, uColTailB, smoothstep(0.0, 0.58, tailLocalT));
    tailCol = mix(tailCol, uColTailTip, smoothstep(0.58, 1.0, tailLocalT));
    float carrotMask = smoothstep(0.46, 0.56, bodyT) * (1.0 - smoothstep(uPattern.x * 0.85, uPattern.x + 0.14, tailLocalT));
    tailCol = mix(tailCol, uColTailA, carrotMask * 0.72);

    vec3 baseCol = mix(torsoCol, tailCol, smoothstep(0.47, 0.56, bodyT));
    baseCol = mix(baseCol, uColHead, headWeight);
    baseCol = mix(baseCol, uColLimb, limbWeight);

    // Subtle soft leopard freckles
    vec2 skinUV = vec2(bodyT * 6.5, bodyLat * 1.45);
    float spotDensity = uPattern.y;
    float spotVal = 0.0;
    if (headWeight > 0.55) {
      vec2 hUV = vec2(hp.x * 0.14, hp.z * 0.15);
      spotVal = sampleCleanSpots(hUV, spotDensity * 0.42) * smoothstep(3.5, -2.5, hp.x);
    } else if (limbWeight < 0.5) {
      spotVal = sampleCleanSpots(skinUV, spotDensity) * smoothstep(-0.1, 0.55, Nlocal.y);
      float tailSpotBoost = smoothstep(0.56, 0.72, bodyT) * (1.0 - carrotMask * 0.72);
      spotVal = max(spotVal, sampleCleanSpots(skinUV * 1.35 + 4.1, spotDensity * 0.82) * tailSpotBoost);
    }
    baseCol = mix(baseCol, uColSpot, spotVal * 0.78);

    float pearl = evalSoftPearlGrain(skinUV * 5.2);
    baseCol *= mix(0.985, 1.015, pearl);

    // Warm creamy ventral belly wrap
    float bellyWave = sin(pHit.x * 0.35 + pHit.z * 0.4) * 0.12;
    float bellyMaskBody = smoothstep(0.12 + bellyWave, -0.34 + bellyWave, Nlocal.y);
    float bellyMaskHead = smoothstep(-0.75, -2.05, hp.y) * smoothstep(-4.5, 4.0, hp.x);
    float bellyMask = mix(bellyMaskBody, max(bellyMaskBody * 0.75, bellyMaskHead), headWeight);
    bellyMask *= (1.0 - limbWeight * 0.65);
    baseCol = mix(baseCol, uColBelly, clamp(bellyMask, 0.0, 0.96));

    // Eye-friendly soft matte warm lighting (zero harsh glare!)
    float skinLuma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    float darkMorphLift = smoothstep(0.25, 0.06, skinLuma);

    vec3 warmShadowTint = mix(vec3(0.87, 0.75, 0.69), vec3(0.92, 0.87, 0.83), smoothstep(0.55, 0.95, skinLuma));
    vec3 sunTint = vec3(0.99, 0.96, 0.92);
    vec3 shadeFactor = mix(warmShadowTint * (0.78 + 0.13 * fillDiff), sunTint * 1.01, ndlSoft);

    lit = baseCol * shadeFactor;

    float softSatin = pow(max(dot(N, Hkey), 0.0), 16.0) * (0.038 + pearl * 0.022);
    lit += vec3(1.0, 0.96, 0.90) * softSatin * (1.0 + darkMorphLift * 0.7);
    lit += mix(baseCol, vec3(0.99, 0.95, 0.88), 0.4) * fresnel * (0.11 + darkMorphLift * 0.18);

    float floorAO = smoothstep(0.0, 2.8, pHit.y);
    lit *= mix(0.92, 1.0, floorAO);

    // Facial warmth & smiling expression
    if (headWeight > 0.35) {
      float blushAmt = 0.18 + uExpr.w * 0.44;
      vec3 bS = vec3(hp.x - 2.4, hp.y + 0.95, abs(hp.z) - 5.75);
      float blushMask = (1.0 - smoothstep(0.9, 2.35, length(bS * vec3(0.62, 1.15, 0.75)))) * blushAmt;
      lit = mix(lit, uColBlush, blushMask);

      float mouthY = -1.55 + 0.048 * (hp.z * hp.z) - smoothstep(5.5, 9.5, hp.x) * 0.22;
      float mouthSpan = smoothstep(2.0, 4.4, hp.x) * smoothstep(5.4, 3.8, abs(hp.z));
      float mouthLine = (1.0 - smoothstep(0.14, 0.38, abs(hp.y - mouthY))) * mouthSpan;
      lit = mix(lit, vec3(0.40, 0.20, 0.11), mouthLine * 0.78);

      vec3 nosS = vec3(hp.x - 8.55, hp.y - 0.72, abs(hp.z) - 1.42);
      float nosMask = 1.0 - smoothstep(0.24, 0.48, length(nosS * vec3(1.1, 1.3, 1.1)));
      lit = mix(lit, vec3(0.35, 0.19, 0.11), nosMask * 0.62);

      vec3 earS = vec3(hp.x + 4.1, hp.y + 0.25, abs(hp.z) - 6.45);
      float earMask = 1.0 - smoothstep(0.35, 0.72, length(earS * vec3(0.9, 1.3, 1.0)));
      lit = mix(lit, vec3(0.34, 0.20, 0.13), earMask * 0.35);

      if (uFlags.x > 0.5 || uExpr.w > 0.25) {
        float side = (hp.z < 0.0) ? -1.0 : 1.0;
        vec3 relE = hp - vec3(3.75, 1.45, side * 4.55);
        float ex = relE.x * 0.78 - relE.z * side * 0.62;
        float ey = relE.y;
        float inSocket = smoothstep(3.5, 2.2, length(relE));
        float curve = (uFlags.x > 0.5) ? (-0.35 + ex * ex * 0.14) : (0.50 - ex * ex * 0.22);
        float dArc = length(vec2(max(0.0, abs(ex) - 1.92), ey - curve)) - 0.28;
        float m = (1.0 - smoothstep(-0.08, 0.22, dArc)) * inSocket;
        lit = mix(lit, vec3(0.29, 0.15, 0.09), m * 0.88);
      }
    }
  }

  fragColor = vec4(clamp(lit, 0.0, 1.0), clamp(uOpacity, 0.0, 1.0));
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  // LINK_STATUS validates both shaders. Reading COMPILE_STATUS here would stall.
  return shader;
}

function detectSoftwareWebGL(gl: WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const lower = renderer.toLowerCase();
    return (
      lower.includes('swiftshader') ||
      lower.includes('llvmpipe') ||
      lower.includes('software') ||
      lower.includes('mesa offscreen')
    );
  } catch {
    return true;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Computes active 3D head orientation (yaw, pitch, roll) so the gecko turns its head
 * smoothly toward the user and viewer camera for soulful eye contact!
 */
function computeHeadLook3D(
  pose: GeckoPose,
  behavior: GeckoBehavior,
): { yaw: number; pitch: number; roll: number; climbTilt: number } {
  const viewerDir = Math.PI * 0.5;
  const relViewer = wrapAngle(viewerDir - pose.globalRotation);

  let yaw = 0;
  let pitch = 0.14;
  let roll = pose.headRoll * 0.9;
  let climbTilt = 0;

  if (behavior === 'sleep') {
    yaw = 0.22;
    pitch = -0.14;
    roll = 0.12;
  } else if (behavior === 'dizzy') {
    yaw = Math.sin(pose.dizzyPhase * 4.0) * 0.35;
    pitch = 0.18;
    roll = Math.sin(pose.dizzyPhase * 5.0) * 0.45;
  } else if (behavior === 'climb_up') {
    yaw = 0.08;
    pitch = 0.36;
    climbTilt = 0.36;
  } else if (behavior === 'climb_down') {
    yaw = -0.06;
    pitch = 0.28;
    climbTilt = -0.32;
  } else if (behavior === 'head_tilt') {
    yaw = clamp(relViewer * 0.68, -0.78, 0.78);
    pitch = 0.34;
    roll = pose.headRoll * 1.15;
  } else if (behavior === 'happy') {
    yaw = clamp(relViewer * 0.72, -0.82, 0.82);
    pitch = 0.34;
    roll = Math.sin(pose.headTilt * 3.0) * 0.14;
  } else if (behavior === 'tongue_lick' || behavior === 'paw_tap') {
    yaw = clamp(relViewer * 0.54, -0.68, 0.68);
    pitch = 0.26;
    roll = pose.headRoll * 0.85;
  } else if (behavior === 'hover_pointer') {
    yaw = clamp(relViewer * 0.40 + pose.headTilt * 0.30, -0.58, 0.58);
    pitch = 0.24;
    roll = 0.10;
  } else if (behavior === 'typing') {
    yaw = clamp(relViewer * 0.56, -0.68, 0.68);
    pitch = 0.20 + pose.headPitch * 0.42;
    roll = pose.headRoll * 0.9;
  } else if (behavior === 'drag_tug') {
    yaw = clamp(pose.headTilt * 0.45, -0.35, 0.35);
    pitch = -0.08;
    roll = pose.headRoll * 0.85;
  } else if (behavior === 'tail_chase') {
    yaw = 0.68;
    pitch = 0.16;
    roll = 0.22;
  } else if (behavior === 'crouch') {
    yaw = clamp(relViewer * 0.38, -0.55, 0.55);
    pitch = 0.10;
    roll = pose.headRoll * 0.55;
  } else if (behavior === 'crawl') {
    yaw = clamp(relViewer * 0.26 + pose.headTilt * 0.40, -0.55, 0.55);
    pitch = 0.14;
    roll = pose.headRoll * 0.42;
  } else {
    // Calm idle: warm gaze toward viewer without restless jitter
    yaw = clamp(relViewer * 0.60, -0.78, 0.78);
    pitch = 0.24 + pose.headPitch * 0.28;
    roll = pose.headRoll * 0.7;
  }

  return { yaw, pitch, roll, climbTilt };
}

/**
 * Builds column-major 3x3 matrix for GLSL `uWorldToLocal` matching:
 * 1) rotXZ(-rotY), 2) rotXY(-climbTilt), 3) rotYZ(+bellyRoll * PI)
 */
function buildWorldToLocalMat3(
  rotY: number,
  climbTilt: number,
  bellyRoll: number,
  out: Float32Array,
): void {
  const cY = Math.cos(-rotY);
  const sY = Math.sin(-rotY);
  const cC = Math.cos(-climbTilt);
  const sC = Math.sin(-climbTilt);
  const rAng = clamp(bellyRoll, 0, 1) * Math.PI;
  const cR = Math.cos(rAng);
  const sR = Math.sin(rAng);

  // Apply R1 (XZ), then R2 (XY), then R3 (YZ) to basis vectors e1, e2, e3
  for (let col = 0; col < 3; col++) {
    let x = col === 0 ? 1 : 0;
    let y = col === 1 ? 1 : 0;
    let z = col === 2 ? 1 : 0;

    // 1. rot2(xz, -rotY)
    const x1 = cY * x - sY * z;
    const z1 = sY * x + cY * z;
    x = x1;
    z = z1;

    // 2. rot2(xy, -climbTilt)
    const x2 = cC * x - sC * y;
    const y2 = sC * x + cC * y;
    x = x2;
    y = y2;

    // 3. rot2(yz, rAng)
    const y3 = cR * y - sR * z;
    const z3 = sR * y + cR * z;
    y = y3;
    z = z3;

    out[col * 3] = x;
    out[col * 3 + 1] = y;
    out[col * 3 + 2] = z;
  }
}

/**
 * Builds column-major 3x3 matrix for GLSL `uHeadInvMat` matching:
 * 1) rotXZ(-yaw), 2) rotXY(-pitch), 3) rotYZ(-roll)
 */
function buildHeadInvMat3(yaw: number, pitch: number, roll: number, out: Float32Array): void {
  const cY = Math.cos(-yaw);
  const sY = Math.sin(-yaw);
  const cP = Math.cos(-pitch);
  const sP = Math.sin(-pitch);
  const cR = Math.cos(-roll);
  const sR = Math.sin(-roll);

  for (let col = 0; col < 3; col++) {
    let x = col === 0 ? 1 : 0;
    let y = col === 1 ? 1 : 0;
    let z = col === 2 ? 1 : 0;

    const x1 = cY * x - sY * z;
    const z1 = sY * x + cY * z;
    x = x1;
    z = z1;

    const x2 = cP * x - sP * y;
    const y2 = sP * x + cP * y;
    x = x2;
    y = y2;

    const y3 = cR * y - sR * z;
    const z3 = sR * y + cR * z;
    y = y3;
    z = z3;

    out[col * 3] = x;
    out[col * 3 + 1] = y;
    out[col * 3 + 2] = z;
  }
}

export class GeckoSdfEngine {
  readonly canvas: HTMLCanvasElement;
  readonly isSoftwareGl: boolean;
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private vao: WebGLVertexArrayObject | null = null;
  private readonly uLoc: Record<string, WebGLUniformLocation | null> = {};

  private readonly jointPosBuf = new Float32Array(10 * 4);
  private readonly limbShBuf = new Float32Array(4 * 4);
  private readonly limbElBuf = new Float32Array(4 * 4);
  private readonly limbFtBuf = new Float32Array(4 * 4);
  private readonly worldToLocalBuf = new Float32Array(9);
  private readonly headInvBuf = new Float32Array(9);

  private stageWidth = 800;
  private stageHeight = 520;
  private boxW = 240;
  private boxH = 240;
  private dpr = 1;
  private closeupBlend = 0;
  private headYawSmooth = 0.42;
  private headPitchSmooth = 0.16;
  private headRollSmooth = 0;
  private climbTiltSmooth = 0;
  private hasInitHead = false;
  private poll = 0;
  private disposed = false;
  private linked = false;
  get ready() { return this.linked && !this.disposed; }

  constructor(container: HTMLElement, private onStatus: (status: 'ready' | 'lost' | 'error') => void) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.position = 'absolute';
    this.canvas.style.left = '0';
    this.canvas.style.top = '0';
    this.canvas.style.willChange = 'transform';
    this.canvas.setAttribute('data-testid', 'gecko-sdf-canvas');

    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 unavailable');
    }
    this.gl = gl;
    this.isSoftwareGl = detectSoftwareWebGL(gl);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    container.appendChild(this.canvas);
    this.startLink();
  }

  private startLink() {
    const gl = this.gl;
    try {
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      this.program = this.linkProgram(gl);
      const check = () => {
        this.poll = 0;
        if (this.disposed || gl.isContextLost()) return;
        if (parallel && !gl.getProgramParameter(this.program, parallel.COMPLETION_STATUS_KHR)) {
          this.poll = requestAnimationFrame(check);
          return;
        }
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
          console.warn('Gecko Cursor: 3D unavailable', gl.getProgramInfoLog(this.program));
          this.onStatus('error');
          return;
        }
        this.bindResources();
        this.linked = true;
        this.onStatus('ready');
      };
      this.poll = requestAnimationFrame(check);
    } catch {
      this.onStatus('error');
    }
  }

  private linkProgram(gl: WebGL2RenderingContext) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private bindResources() {
    const gl = this.gl;
    const prog = this.program;
    this.vao = gl.createVertexArray();

    const names = [
      'uResolution',
      'uPetCenter',
      'uScale',
      'uTime',
      'uSeed',
      'uOpacity',
      'uRimConfig',
      'uWorldToLocal',
      'uHeadInvMat',
      'uHeadOrg',
      'uRotCos',
      'uRotSin',
      'uJointPos',
      'uLimbSh',
      'uLimbEl',
      'uLimbFt',
      'uFace',
      'uExpr',
      'uFlags',
      'uColHead',
      'uColTorsoA',
      'uColTorsoB',
      'uColTailA',
      'uColTailB',
      'uColTailTip',
      'uColBelly',
      'uColLimb',
      'uColSpot',
      'uColIris',
      'uColPupil',
      'uColOutline',
      'uColBlush',
      'uPattern',
    ];
    for (const name of names) {
      this.uLoc[name] = gl.getUniformLocation(prog, name);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.poll);
    this.linked = false;
    this.vao = null;
    this.canvas.style.visibility = 'hidden';
    this.onStatus('lost');
  };

  private handleContextRestored = () => {
    // Old programs, vertex arrays and every uniform location become invalid.
    if (!this.disposed) this.startLink();
  };

  resize(width: number, height: number): void {
    this.stageWidth = Math.max(1, Math.round(width));
    this.stageHeight = Math.max(1, Math.round(height));
  }

  private syncCanvasBacking(cssW: number, cssH: number, targetDpr: number): void {
    const bw = Math.max(1, Math.round(cssW * targetDpr));
    const bh = Math.max(1, Math.round(cssH * targetDpr));
    if (
      this.boxW === cssW &&
      this.boxH === cssH &&
      this.dpr === targetDpr &&
      this.canvas.width === bw &&
      this.canvas.height === bh
    ) {
      return;
    }
    this.boxW = cssW;
    this.boxH = cssH;
    this.dpr = targetDpr;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = bw;
    this.canvas.height = bh;
    this.gl.viewport(0, 0, bw, bh);
  }

  renderFrame(
    pose: GeckoPose,
    behavior: GeckoBehavior,
    morph: GeckoMorph,
    geneSeed: number,
    time: number,
    petX: number,
    petY: number,
    sizePx: number,
    closeupMode: boolean,
    dtSec: number,
    snapHeadImmediate = false,
    opacity = 1.0,
    rimStyle: RimStyle = 'soft',
  ): void {
    if (!this.ready) return;
    this.canvas.style.visibility = 'visible';

    const targetCloseup = closeupMode ? 1 : 0;
    const damp = 1 - Math.exp(-7.5 * Math.min(0.08, dtSec));
    this.closeupBlend += (targetCloseup - this.closeupBlend) * damp;
    if (Math.abs(this.closeupBlend - targetCloseup) < 0.002) {
      this.closeupBlend = targetCloseup;
    }

    const headTarget = computeHeadLook3D(pose, behavior);
    if (!this.hasInitHead || snapHeadImmediate) {
      this.headYawSmooth = headTarget.yaw;
      this.headPitchSmooth = headTarget.pitch;
      this.headRollSmooth = headTarget.roll;
      this.climbTiltSmooth = headTarget.climbTilt;
      this.hasInitHead = true;
    } else {
      const hDamp = 1 - Math.exp(-8.0 * Math.min(0.08, dtSec));
      this.headYawSmooth += (headTarget.yaw - this.headYawSmooth) * hDamp;
      this.headPitchSmooth += (headTarget.pitch - this.headPitchSmooth) * hDamp;
      this.headRollSmooth += (headTarget.roll - this.headRollSmooth) * hDamp;
      this.climbTiltSmooth += (headTarget.climbTilt - this.climbTiltSmooth) * hDamp;
    }

    const drawX = petX * (1 - this.closeupBlend) + this.stageWidth * 0.5 * this.closeupBlend;
    const drawY = petY * (1 - this.closeupBlend) + this.stageHeight * 0.51 * this.closeupBlend;
    const baseScale = (sizePx / 92) * (1 + this.closeupBlend * 1.32);

    const q = RENDER_PERF_PARAMS.localSpriteQuantizePx;
    const rawBox = Math.ceil((RENDER_PERF_PARAMS.scaleToBoxFactor * baseScale) / q) * q;
    const boxCss = clamp(
      rawBox,
      RENDER_PERF_PARAMS.minBoxCss,
      Math.min(RENDER_PERF_PARAMS.maxBoxCss, Math.max(this.stageWidth, this.stageHeight)),
    );
    const targetDpr = this.isSoftwareGl
      ? 1
      : Math.min(
          window.devicePixelRatio || 1,
          this.closeupBlend > 0.2
            ? RENDER_PERF_PARAMS.closeupDprCap
            : RENDER_PERF_PARAMS.roamingDprCap,
        );
    this.syncCanvasBacking(boxCss, boxCss, targetDpr);

    const leftCss = Math.round(drawX - boxCss * 0.5);
    const topCss = Math.round(drawY - boxCss * 0.5);
    this.canvas.style.transform = `translate3d(${leftCss}px, ${topCss}px, 0)`;

    // Preserve exact subpixel pet center inside the local sprite box!
    const centerPxX = (drawX - leftCss) * this.dpr;
    const centerPxY = (drawY - topCss) * this.dpr;

    this.draw(pose, behavior, morph, geneSeed, time, rimStyle, opacity,
      this.canvas.width, this.canvas.height, centerPxX, centerPxY, baseScale * this.dpr);
  }

  private draw(
    pose: GeckoPose, behavior: GeckoBehavior, morph: GeckoMorph, geneSeed: number,
    time: number, rimStyle: RimStyle, opacity: number, width: number, height: number,
    centerPxX: number, centerPxY: number, scale: number,
    head?: ReturnType<typeof computeHeadLook3D>,
  ) {
    const gl = this.gl;
    const pitch = head?.pitch ?? this.headPitchSmooth;
    // --- CPU PRECOMPUTATION OF ALL 3D RIG CONSTANTS (ONCE PER FRAME) ---
    const isSleeping = pose.sleeping ? 1 : 0;
    const isCrouch = behavior === 'crouch' || behavior === 'drag_tug' ? 1 : 0;
    const isDilated = behavior === 'head_tilt' || behavior === 'hover_pointer' ? 1 : 0;
    const standFactor = 1.0 - Math.max(isSleeping * 0.88, isCrouch * 0.52);
    const happyLift = pose.happyAmount * 2.0;
    const crouchDrop = isCrouch * 1.4;
    const headLift = Math.max(0, pitch) * 2.4;

    const rigFrame = buildSdfRigFrame(pose);
    for (let i = 0; i < 10; i++) {
      const idx = i * 4;
      const radScale = i === 0 ? 0.86 : i >= 5 && i <= 7 ? 1.04 : 0.95;
      this.jointPosBuf[idx] = rigFrame.joints[i].x;
      this.jointPosBuf[idx + 1] = jointHeightY(i, standFactor, happyLift, crouchDrop, headLift);
      this.jointPosBuf[idx + 2] = rigFrame.joints[i].y;
      this.jointPosBuf[idx + 3] = rigFrame.radii[i] * radScale;
    }

    const shY = 3.1 + (5.1 - 3.1) * standFactor - isCrouch * 0.9;
    const elBaseY = 2.2 + (3.6 - 2.2) * standFactor - isCrouch * 0.5;
    for (let i = 0; i < 4; i++) {
      const lm = rigFrame.limbs[i];
      const idx = i * 4;
      const tapBoost = i === 0 ? lm.lift * 2.2 : 0.0;
      this.limbShBuf[idx] = lm.shoulder.x;
      this.limbShBuf[idx + 1] = shY;
      this.limbShBuf[idx + 2] = lm.shoulder.y;
      this.limbShBuf[idx + 3] = 0;

      this.limbElBuf[idx] = lm.elbow.x;
      this.limbElBuf[idx + 1] = elBaseY + lm.lift * 2.2 + tapBoost * 0.45;
      this.limbElBuf[idx + 2] = lm.elbow.y;
      this.limbElBuf[idx + 3] = lm.lift;

      this.limbFtBuf[idx] = lm.foot.x;
      this.limbFtBuf[idx + 1] = 1.40 + lm.lift * 3.4 + tapBoost;
      this.limbFtBuf[idx + 2] = lm.foot.y;
      this.limbFtBuf[idx + 3] = lm.baseAngle;
    }

    const headOrgY = 4.4 + (9.6 - 4.4) * standFactor - isCrouch * 1.1 + pitch * 3.0;
    buildWorldToLocalMat3(
      pose.globalRotation,
      head?.climbTilt ?? this.climbTiltSmooth,
      pose.bellyRoll,
      this.worldToLocalBuf,
    );
    buildHeadInvMat3(
      head?.yaw ?? this.headYawSmooth,
      pitch,
      head?.roll ?? this.headRollSmooth,
      this.headInvBuf,
    );

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(this.uLoc.uResolution, width, height);
    gl.uniform2f(this.uLoc.uPetCenter, centerPxX, centerPxY);
    gl.uniform1f(this.uLoc.uScale, scale);
    gl.uniform1f(this.uLoc.uTime, time);
    gl.uniform1f(this.uLoc.uSeed, geneSeed);
    gl.uniform1f(this.uLoc.uOpacity, clamp(opacity, 0.1, 1.0));

    const rimPreset = RIM_STYLE_PRESETS[rimStyle];
    gl.uniform4f(
      this.uLoc.uRimConfig,
      rimPreset.width,
      rimPreset.rgb[0],
      rimPreset.rgb[1],
      rimPreset.rgb[2],
    );

    gl.uniformMatrix3fv(this.uLoc.uWorldToLocal, false, this.worldToLocalBuf);
    gl.uniformMatrix3fv(this.uLoc.uHeadInvMat, false, this.headInvBuf);
    gl.uniform3f(this.uLoc.uHeadOrg, pose.headPos.x, headOrgY, pose.headPos.y);
    gl.uniform1f(this.uLoc.uRotCos, Math.cos(pose.globalRotation));
    gl.uniform1f(this.uLoc.uRotSin, Math.sin(pose.globalRotation));

    gl.uniform4fv(this.uLoc.uJointPos, this.jointPosBuf);
    gl.uniform4fv(this.uLoc.uLimbSh, this.limbShBuf);
    gl.uniform4fv(this.uLoc.uLimbEl, this.limbElBuf);
    gl.uniform4fv(this.uLoc.uLimbFt, this.limbFtBuf);

    gl.uniform4f(
      this.uLoc.uFace,
      pose.eyeLook.x,
      pose.eyeLook.y,
      pose.blinkClosed,
      pose.headPitch,
    );
    gl.uniform4f(
      this.uLoc.uExpr,
      pose.tongueOut,
      pose.tongueCurl,
      pose.bellyRoll,
      pose.happyAmount,
    );
    const guardedDizzyPhase = resolveDizzyEyePhase(behavior, pose.dizzyPhase);
    gl.uniform4f(this.uLoc.uFlags, isSleeping, guardedDizzyPhase, isDilated, isCrouch);

    gl.uniform3fv(this.uLoc.uColHead, morph.headRgb);
    gl.uniform3fv(this.uLoc.uColTorsoA, morph.torsoStartRgb);
    gl.uniform3fv(this.uLoc.uColTorsoB, morph.torsoEndRgb);
    gl.uniform3fv(this.uLoc.uColTailA, morph.tailBaseRgb);
    gl.uniform3fv(this.uLoc.uColTailB, morph.tailMidRgb);
    gl.uniform3fv(this.uLoc.uColTailTip, morph.tailTipRgb);
    gl.uniform3fv(this.uLoc.uColBelly, morph.bellyRgb);
    gl.uniform3fv(this.uLoc.uColLimb, morph.limbRgb);
    gl.uniform3fv(this.uLoc.uColSpot, morph.spotRgb);
    gl.uniform3fv(this.uLoc.uColIris, morph.irisRgb);
    gl.uniform3fv(this.uLoc.uColPupil, morph.pupilRgb);
    gl.uniform3fv(this.uLoc.uColOutline, morph.outlineRgb);
    gl.uniform3fv(this.uLoc.uColBlush, morph.blushRgb);
    gl.uniform2f(this.uLoc.uPattern, morph.carrotCoverage, morph.spotDensity);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Use the live program and a temporary render target. Never resize the stage for an export. */
  portrait(size: number, pose: GeckoPose, behavior: GeckoBehavior, time: number,
           morph: GeckoMorph, seed: number, fraction: number): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const gl = this.gl;
    const target = gl.createFramebuffer();
    const pixels = gl.createRenderbuffer();
    try {
      if (!target || !pixels) return null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.bindRenderbuffer(gl.RENDERBUFFER, pixels);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixels);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
      gl.viewport(0, 0, size, size);
      this.draw(pose, behavior, morph, seed, time, 'sticker', 1, size, size,
        size * 0.5, size * 0.54, size * fraction / 92, computeHeadLook3D(pose, behavior));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const rgba = new Uint8Array(size * size * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) return null;
      const image = ctx.createImageData(size, size);
      const row = size * 4;
      for (let y = 0; y < size; y++) {
        image.data.set(rgba.subarray(y * row, (y + 1) * row), (size - y - 1) * row);
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.deleteRenderbuffer(pixels);
      gl.deleteFramebuffer(target);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  clear(): void {
    this.canvas.style.visibility = 'hidden';
    if (!this.ready) return;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  scheduleAfterDraw(cb: () => void, minDelayMs: number): { cancel: () => void } {
    let timerId = 0;
    let cancelled = false;
    const gl = this.gl;
    let sync =
      typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (sync) {
      gl.flush();
      const poll = () => {
        if (cancelled || !sync) return;
        if (!this.ready || gl.isContextLost()) {
          cb();
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          timerId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          sync = null;
          timerId = window.setTimeout(cb, Math.max(45, minDelayMs));
        }
      };
      timerId = window.setTimeout(poll, 5);
    } else {
      timerId = window.setTimeout(cb, Math.max(45, minDelayMs));
    }

    return {
      cancel: () => {
        cancelled = true;
        window.clearTimeout(timerId);
        if (sync && this.ready && !gl.isContextLost()) {
          try {
            gl.deleteSync(sync);
          } catch {
            // ignore already-deleted sync
          }
        }
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.poll);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    if (this.program && !this.gl.isContextLost()) this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }
}
