import { buildSdfRigFrame, jointHeightY } from './geckoSdfMath';
import {
  EYE_EXPRESSION_PARAMS,
  RIM_STYLE_PRESETS,
  resolveDizzyEyePhase,
} from './geckoParams';
import type { GeckoPose } from './kinematics';
import type { GeckoMorph } from './morphs';
import type { GeckoBehavior } from './stateMachine';

export type RimStyle = 'soft' | 'none' | 'sticker';

export const VERT_SRC = `#version 300 es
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

export const FRAG_SRC = `#version 300 es
precision highp float;
#ifdef GL_ES
precision highp int;
#endif

out vec4 fragColor;

uniform vec2 uResolution;
uniform vec2 uPetCenter;
uniform float uScale;       // pixels per logical unit
uniform float uTime;
uniform float uSeed;
uniform float uOpacity;
uniform float uReaction;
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
// Slightly larger rounded cheeks and a broad, low muzzle stay legible at 96px.
const float HEAD_SCALE = 1.12;
const vec3 EYE_CENTER = vec3(4.0, 1.66, 4.85);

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

// Keep freckle placement deterministic. Fused multiply-add rounding used to
// flip entire spots on some combinations of WebGL and native drivers.
uint patternCell(vec2 p) {
  uvec2 grid = uvec2(ivec2(floor(p)));
  uint n = grid.x * 198491317u + grid.y * 6542989u + uint(uSeed) * 357239u;
  n = (n ^ (n >> 16u)) * 2246822519u;
  n = (n ^ (n >> 13u)) * 3266489917u;
  return n ^ (n >> 16u);
}

float hash21(vec2 p) {
  return float(patternCell(p) >> 8u) * (1.0 / 16777216.0);
}

vec2 hash22(vec2 p) {
  uint n = patternCell(p);
  return vec2(n & 65535u, n >> 16u) * (1.0 / 65536.0);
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
      float tailEnv = smoothstep(0.52, 0.62, segT) * (1.0 - smoothstep(0.84, 0.96, segT));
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
  float eyeR = ${EYE_EXPRESSION_PARAMS.eyeRadius} + uFlags.z * ${EYE_EXPRESSION_PARAMS.dilateBoost};
  float dL = length(hp - EYE_CENTER * vec3(1.0,1.0,-1.0)) - eyeR;
  float dR = length(hp - EYE_CENTER) - eyeR;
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
        for (int t = 0; t < 5; t++) {
          float ta = ang + (float(t) - 2.0) * 0.48;
          float tLen = 2.7 - abs(float(t) - 2.0) * 0.28;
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
  vec3 hp = (uHeadInvMat * (p - uHeadOrg)) / HEAD_SCALE;
  float dHead = mapHead3D(hp) * HEAD_SCALE;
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
    vec2 dEyes = mapEyes3D(hp) * HEAD_SCALE;
    if (dEyes.x < d) { d = dEyes.x; mat = MAT_EYE_L; }
    if (dEyes.y < d) { d = dEyes.y; mat = MAT_EYE_R; }
  }

  if (uExpr.x > 0.03) {
    float dTongue = mapTongue3D(hp) * HEAD_SCALE;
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
  return 1.0 - smoothstep(0.08, 0.38, length(f - jit));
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

// World-upright sticker details share the pet's single GPU pass, including
// captures and the transparent desktop window. No font or second animal layer.
float lineDistance(vec2 p, vec2 a, vec2 b) {
  vec2 v = b - a;
  return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0));
}

vec4 reaction(vec2 p) {
  const vec3 amber = vec3(0.85, 0.37, 0.09);
  float aa = 0.62 / max(uScale, 0.5);
  float d = 100.0;
  if (uReaction < 1.5) {
    float a = 0.0;
    for (int i = 0; i < 3; ++i) {
      float f = fract(uTime * 1.55 + float(i) * 0.34);
      vec2 q = p - vec2(float(i-1)*16.0 + sin(f*6.0)*3.0, -22.0-f*24.0);
      float r = 3.6 + sin(f * 3.14159) * 1.1;
      q.x = abs(q.x);
      float lobe = length(q - vec2(r*0.36, -r*0.28)) - r*0.52;
      float tip = max((q.x+q.y-r*0.83)*0.707, -q.y-r*0.025);
      a = max(a, (1.0-f) * (1.0-smoothstep(-aa,aa,min(lobe,tip))));
    }
    return vec4(1.0,0.34,0.45,a);
  }
  if (uReaction < 2.5) {
    for (int i=0; i<3; ++i) {
      float a = uTime*5.2 + float(i)*2.094395;
      vec2 q=p-vec2(cos(a)*17.0,-28.0+sin(a)*5.5);
      if (dot(q,q)<25.0) d=min(d,length(q)-2.6-1.0*cos(5.0*atan(q.x,-q.y)));
    }
    return vec4(1.0,0.76,0.12,1.0-smoothstep(-aa,aa,d));
  }
  if (uReaction < 3.5) {
    vec2 q=p-vec2(19.0,-29.0 + sin(uTime*6.5)*1.8);
    float hook=max(abs(length(q)-2.85),min(-q.x,q.y));
    d=min(hook,lineDistance(q,vec2(1.7,2.25),vec2(0.0,4.1)))-0.92;
    d=min(d,length(q-vec2(0.0,6.8))-1.1);
  } else if (uReaction < 4.5) {
    float a=0.0;
    for(int i=0;i<3;++i){
      float f=fract(uTime*0.45+float(i)*0.33);
      float s=1.7+f*1.6;
      vec2 q=p-vec2(15.0+f*16.0,-17.0-f*22.0);
      float z=min(length(vec2(max(abs(q.x)-s,0.0),abs(q.y)-s)),
        lineDistance(q,vec2(-s,s),vec2(s,-s)))-s*0.3;
      a=max(a,(1.0-f)*(1.0-smoothstep(-aa,aa,z)));
    }
    return vec4(0.70,0.42,0.15,a*0.88);
  } else if (uReaction < 5.5) {
    vec2 q=p-vec2(18.0,-20.0-abs(sin(uTime*12.0))*5.0);
    d=min(length((q+vec2(1.5,0.0))*vec2(0.82,1.0))-1.6,
      min(lineDistance(q,vec2(0.0),vec2(0.0,-7.5)),
      lineDistance(q,vec2(0.0,-7.5),vec2(2.9,-5.3)))-0.7);
  } else {
    float v=sin(uTime*18.0)*2.0;
    d=min(lineDistance(p,vec2(14,-22.0+v),vec2(19,-26.0+v)),
      lineDistance(p,vec2(20,-18.0-v),vec2(25,-21.0-v)))-0.8;
  }
  return vec4(amber,1.0-smoothstep(-aa,aa,d));
}

void main() {
  vec2 fragPx = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 relPx = fragPx - uPetCenter;

  if (uReaction > 0.5) {
    vec2 p = relPx * (106.0/92.0) / uScale;
    if (p.y < -10.0 && p.y > -54.0 && abs(p.x)<38.0) {
      vec4 detail = reaction(p);
      if (detail.a > 0.005) {
        fragColor = vec4(detail.rgb,detail.a*uOpacity);
        return;
      }
    }
  }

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

  // The same three rim presets are available on both surfaces.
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
  vec3 hp = (uHeadInvMat * (pHit - uHeadOrg)) / HEAD_SCALE;
  vec3 V = -rdW;

  // Eye-comfort warm matte studio lighting (gentle, glare-free, zero harsh harshness!)
  vec3 Lkey  = normalize(vec3(-0.34, 0.78, 0.52));
  vec3 Lfill = normalize(vec3(0.55, 0.25, 0.78));
  vec3 Hkey  = normalize(Lkey + V);

  vec3 lit = vec3(1.0);

  if (hitMat == MAT_EYE_L || hitMat == MAT_EYE_R) {
    // Analytic sphere normal for eyes (zero extra SDF calls!)
    float side = (hitMat == MAT_EYE_L) ? -1.0 : 1.0;
    vec3 eyeC = EYE_CENTER * vec3(1.0,1.0,side);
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

    float irisEdge = ${EYE_EXPRESSION_PARAMS.irisEdgeRad};
    float pupilEdge = ${EYE_EXPRESSION_PARAMS.pupilEdgeRad} + uFlags.z * ${EYE_EXPRESSION_PARAMS.pupilDilateRad};

    vec3 eyeCol = mix(vec3(0.32, 0.20, 0.13), uColIris, 0.22);
    float irisMask = 1.0 - smoothstep(irisEdge - 0.08, irisEdge + 0.04, ang);
    vec3 warmIris = mix(uColIris, vec3(0.84, 0.56, 0.24), 0.38);
    eyeCol = mix(eyeCol, warmIris, irisMask);

    float pupilMask = 1.0 - smoothstep(pupilEdge - 0.06, pupilEdge + 0.03, ang);
    eyeCol = mix(eyeCol, uColPupil, pupilMask);

    if (uFlags.y > 0.05) {
      float spiral = sin(ang * 13.0 - atan(ey, ex) * 2.0 - uTime * 8.5);
      eyeCol = mix(vec3(0.96, 0.93, 0.88), vec3(0.24, 0.16, 0.12), smoothstep(-0.15, 0.25, spiral));
    } else {
      float c1 = 1.0 - smoothstep(0.16, 0.27, length(vec2(ex + 0.22, ey - 0.26)));
      float c2 = 1.0 - smoothstep(0.065, 0.14, length(vec2(ex - 0.23, ey + 0.18)));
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
    float corneaSpec = pow(max(dot(N, Hkey), 0.0), 42.0) * 0.20;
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

    // Use one call site for the procedural spot pattern. Drivers can otherwise
    // inline the entire noise function three times into the fragment shader.
    vec2 skinUV = vec2(bodyT * 6.5, bodyLat * 1.45);
    float spotDensity = uPattern.y;
    bool faceSpots = headWeight > 0.55;
    int layers = faceSpots ? 1 : (limbWeight < 0.5 ? 2 : 0);
    vec2 spotUV = faceSpots ? vec2(hp.x * 0.14, hp.z * 0.15) : skinUV;
    float density = faceSpots ? spotDensity * 0.42 : spotDensity;
    float weight = faceSpots ? 1.0 - smoothstep(-2.5, 3.5, hp.x) : smoothstep(-0.1, 0.55, Nlocal.y);
    float spotVal = 0.0;
    for (int layer = 0; layer < layers; ++layer) {
      if (layer == 1) {
        spotUV = skinUV * 1.35 + 4.1;
        density = spotDensity * 0.82;
        weight = smoothstep(0.56, 0.72, bodyT) * (1.0 - carrotMask * 0.72);
      }
      spotVal = max(spotVal, sampleCleanSpots(spotUV, density) * weight);
    }
    baseCol = mix(baseCol, uColSpot, spotVal * 0.78);

    float pearl = evalSoftPearlGrain(skinUV * 5.2);
    baseCol *= mix(0.985, 1.015, pearl);

    // Warm creamy ventral belly wrap
    float bellyWave = sin(pHit.x * 0.35 + pHit.z * 0.4) * 0.12;
    float bellyMaskBody = 1.0 - smoothstep(-0.34 + bellyWave, 0.12 + bellyWave, Nlocal.y);
    float bellyMaskHead = (1.0 - smoothstep(-1.85, -0.48, hp.y)) * smoothstep(-4.5, 4.0, hp.x);
    float bellyMask = mix(bellyMaskBody, max(bellyMaskBody * 0.75, bellyMaskHead), headWeight);
    bellyMask *= (1.0 - limbWeight * 0.65);
    baseCol = mix(baseCol, uColBelly, clamp(bellyMask, 0.0, 0.96));

    // Eye-friendly soft matte warm lighting (zero harsh glare!)
    float skinLuma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    float darkMorphLift = 1.0 - smoothstep(0.06, 0.25, skinLuma);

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
      float blushAmt = 0.27 + uExpr.w * 0.35;
      vec3 bS = vec3(hp.x - 3.35, hp.y + 1.25, abs(hp.z) - 6.0);
      float blushMask = (1.0 - smoothstep(0.75, 2.2, length(bS * vec3(0.48, 1.42, 0.62)))) * blushAmt;
      lit = mix(lit, uColBlush, blushMask);

      float mouthY = -1.55 + 0.048 * (hp.z * hp.z) - smoothstep(5.5, 9.5, hp.x) * 0.22;
      float mouthSpan = smoothstep(3.1, 5.1, hp.x) * (1.0 - smoothstep(3.25, 4.3, abs(hp.z)));
      float mouthLine = (1.0 - smoothstep(0.14, 0.38, abs(hp.y - mouthY))) * mouthSpan;
      lit = mix(lit, vec3(0.40, 0.20, 0.11), mouthLine * 0.78);

      vec2 nosS = vec2((hp.y - 0.45)*1.3, abs(hp.z) - 1.4);
      float nosMask = (1.0 - smoothstep(0.16, 0.42, length(nosS))) * smoothstep(8.6, 9.7, hp.x);
      lit = mix(lit, vec3(0.35, 0.19, 0.11), nosMask * 0.48);

      vec3 earS = vec3(hp.x + 4.1, hp.y + 0.25, abs(hp.z) - 6.45);
      float earMask = 1.0 - smoothstep(0.35, 0.72, length(earS * vec3(0.9, 1.3, 1.0)));
      lit = mix(lit, vec3(0.34, 0.20, 0.13), earMask * 0.35);

      if (uFlags.x > 0.5 || uExpr.w > 0.25) {
        float side = (hp.z < 0.0) ? -1.0 : 1.0;
        vec3 relE = hp - EYE_CENTER * vec3(1.0,1.0,side);
        float ex = relE.x * 0.78 - relE.z * side * 0.62;
        float ey = relE.y;
        float inSocket = 1.0 - smoothstep(2.2, 3.5, length(relE));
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
export function computeHeadLook3D(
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

// Both WebGL and the native offscreen renderer bind this frame. Derive the
// layout from the actual shader once, so an added uniform cannot silently
// shift all subsequent joints or colours on one platform.
const fieldSizes = {float: 1, vec2: 2, vec3: 3, vec4: 4, mat3: 9} as const;
const REACTION: Partial<Record<GeckoBehavior, number>> = {
  happy: 1, dizzy: 2, head_tilt: 3, sleep: 4, typing: 5, drag_tug: 6,
};
let floatCount = 0;
export const SCENE_FIELDS = Array.from(
  FRAG_SRC.matchAll(/uniform\s+(float|vec[234]|mat3)\s+(\w+)(?:\[(\d+)\])?;/g),
  ([, type, name, count]) => {
    const width = fieldSizes[type as keyof typeof fieldSizes];
    const length = width * Number(count || 1);
    const offset = floatCount;
    floatCount += length;
    return {name, width, offset, length};
  },
);

export class GeckoScene {
  readonly values = new Float32Array(floatCount);
  readonly uniforms = Object.fromEntries(SCENE_FIELDS.map(({name, offset, length}) =>
    [name, this.values.subarray(offset, offset + length)])) as Record<string, Float32Array>;
  private headYawSmooth = 0.42;
  private headPitchSmooth = 0.16;
  private headRollSmooth = 0;
  private climbTiltSmooth = 0;
  private hasInitHead = false;

  advanceHead(pose: GeckoPose, behavior: GeckoBehavior, dtSec: number, snapHeadImmediate = false) {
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
  }

  prepare(
    pose: GeckoPose, behavior: GeckoBehavior, morph: GeckoMorph, geneSeed: number,
    time: number, rimStyle: RimStyle, opacity: number, width: number, height: number,
    centerPxX: number, centerPxY: number, scale: number,
    head?: ReturnType<typeof computeHeadLook3D>,
  ) {
    const u = this.uniforms;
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
      u.uJointPos[idx] = rigFrame.joints[i].x;
      u.uJointPos[idx + 1] = jointHeightY(i, standFactor, happyLift, crouchDrop, headLift);
      u.uJointPos[idx + 2] = rigFrame.joints[i].y;
      u.uJointPos[idx + 3] = rigFrame.radii[i] * radScale;
    }

    const shY = 3.1 + (5.1 - 3.1) * standFactor - isCrouch * 0.9;
    const elBaseY = 2.2 + (3.6 - 2.2) * standFactor - isCrouch * 0.5;
    for (let i = 0; i < 4; i++) {
      const lm = rigFrame.limbs[i];
      const idx = i * 4;
      const tapBoost = i === 0 ? lm.lift * 2.2 : 0.0;
      u.uLimbSh[idx] = lm.shoulder.x;
      u.uLimbSh[idx + 1] = shY;
      u.uLimbSh[idx + 2] = lm.shoulder.y;
      u.uLimbSh[idx + 3] = 0;

      u.uLimbEl[idx] = lm.elbow.x;
      u.uLimbEl[idx + 1] = elBaseY + lm.lift * 2.2 + tapBoost * 0.45;
      u.uLimbEl[idx + 2] = lm.elbow.y;
      u.uLimbEl[idx + 3] = lm.lift;

      u.uLimbFt[idx] = lm.foot.x;
      u.uLimbFt[idx + 1] = 1.40 + lm.lift * 3.4 + tapBoost;
      u.uLimbFt[idx + 2] = lm.foot.y;
      u.uLimbFt[idx + 3] = lm.baseAngle;
    }

    const headOrgY = 4.4 + (9.6 - 4.4) * standFactor - isCrouch * 1.1 + pitch * 3.0;
    buildWorldToLocalMat3(
      pose.globalRotation,
      head?.climbTilt ?? this.climbTiltSmooth,
      pose.bellyRoll,
      u.uWorldToLocal,
    );
    buildHeadInvMat3(
      head?.yaw ?? this.headYawSmooth,
      pitch,
      head?.roll ?? this.headRollSmooth,
      u.uHeadInvMat,
    );

    u.uResolution.set([width, height]);
    u.uPetCenter.set([centerPxX, centerPxY]);
    u.uScale[0] = scale;
    u.uTime[0] = time;
    u.uSeed[0] = geneSeed;
    u.uOpacity[0] = clamp(opacity, 0.1, 1);
    u.uReaction[0] = REACTION[behavior] ?? 0;
    const rim = RIM_STYLE_PRESETS[rimStyle];
    u.uRimConfig[0] = rim.width;
    u.uRimConfig.set(rim.rgb, 1);
    u.uHeadOrg.set([pose.headPos.x, headOrgY, pose.headPos.y]);
    u.uRotCos[0] = Math.cos(pose.globalRotation);
    u.uRotSin[0] = Math.sin(pose.globalRotation);
    u.uFace.set([pose.eyeLook.x, pose.eyeLook.y, pose.blinkClosed, pose.headPitch]);
    u.uExpr.set([pose.tongueOut, pose.tongueCurl, pose.bellyRoll, pose.happyAmount]);
    u.uFlags.set([isSleeping, resolveDizzyEyePhase(behavior, pose.dizzyPhase), isDilated, isCrouch]);
    u.uColHead.set(morph.headRgb);
    u.uColTorsoA.set(morph.torsoStartRgb);
    u.uColTorsoB.set(morph.torsoEndRgb);
    u.uColTailA.set(morph.tailBaseRgb);
    u.uColTailB.set(morph.tailMidRgb);
    u.uColTailTip.set(morph.tailTipRgb);
    u.uColBelly.set(morph.bellyRgb);
    u.uColLimb.set(morph.limbRgb);
    u.uColSpot.set(morph.spotRgb);
    u.uColIris.set(morph.irisRgb);
    u.uColPupil.set(morph.pupilRgb);
    u.uColOutline.set(morph.outlineRgb);
    u.uColBlush.set(morph.blushRgb);
    u.uPattern.set([morph.carrotCoverage, morph.spotDensity]);
    return this.values;
  }
}
