// All pet behaviour, posing, materials and expressions come from the same modules
// as useGeckoStage. This file only adapts a window's coordinates and OS events.
import { GeckoBrain, getTargetFps } from '../gecko/stateMachine';
import type { CursorIntent } from '../gecko/cursorSemantics';
import { GeckoMotionRig, poseFromBrain } from '../gecko/kinematics';
import { GeckoScene, VERT_SRC, FRAG_SRC, SCENE_FIELDS, type RimStyle } from '../gecko/geckoScene';
import { adoptionCode, getMorphById, readAdoptionCode, GECKO_MORPHS } from '../gecko/morphs';

type HostEvent = 'position' | 'move' | 'down' | 'up' | 'right' | 'crouch' | 'release' | 'wheel' | 'key';

export function createRuntime() {
  let brain = new GeckoBrain();
  let rig = new GeckoMotionRig();
  let scene = new GeckoScene();
  let pet = readAdoptionCode('1-1024')!;
  let down: [number, number] | null = null;
  let drag = false;
  let start = true;

  return {
    // Trusted, offline program and binding metadata. User data is never JS source.
    shaders: () => JSON.stringify({vertex: VERT_SRC, fragment: FRAG_SRC, fields: SCENE_FIELDS}),
    adopt(code: string) {
      const next = readAdoptionCode(code);
      if (next) pet = next;
      return !!next;
    },
    cycle() {
      const n = GECKO_MORPHS.findIndex(m => m.id === pet.morphId);
      pet = {...pet, morphId: GECKO_MORPHS[(n + 1) % GECKO_MORPHS.length].id};
    },
    morphs: () => GECKO_MORPHS.map(m => m.name),
    select(index: number) {
      if (GECKO_MORPHS[index]) pet = {...pet, morphId: GECKO_MORPHS[index].id};
    },
    action(name: 'happy' | 'dizzy' | 'sleep') {
      down = null;
      drag = false;
      brain.quickAction(name);
    },
    title() {
      return adoptionCode(pet.morphId, pet.seed) + ' · ' + getMorphById(pet.morphId).name;
    },
    input(kind: HostEvent, x: number, y: number, timestamp: number) {
      switch (kind) {
        case 'position':
          brain = new GeckoBrain(x, y);
          rig = new GeckoMotionRig();
          scene = new GeckoScene();
          start = true;
          down = null;
          drag = false;
          break;
        case 'move':
          if (down && Math.hypot(x - down[0], y - down[1]) > 10) drag = true;
          if (drag) brain.setCursorIntent('grab');
          brain.handleMove(x, y, timestamp);
          break;
        case 'down':
          down = [brain.cursorX, brain.cursorY];
          brain.handleLeftClick();
          break;
        case 'up':
          down = null;
          if (drag) brain.setCursorIntent('default');
          drag = false;
          break;
        case 'right': brain.handleRightClick(); break;
        case 'crouch': brain.handleMiddleDown(); break;
        case 'release': brain.handleMiddleUp(); break;
        case 'wheel': brain.handleScroll(-y); break; // rdev scroll up is positive.
        case 'key': brain.handleKeyPress(x !== 0, timestamp); break;
      }
    },
    frame(dt: number, w: number, h: number, size: number, pixelRatio: number,
          cursor: boolean, intent: CursorIntent, style: RimStyle) {
      const diameter = size * pixelRatio;
      const mode = cursor ? 'cursor' : 'follow';
      const snap = start || brain.cursorMode !== mode || brain.petSizePx !== size;
      brain.petSizePx = size;
      brain.cursorMode = mode;
      if (snap) brain.snapToCursorHotspot();
      start = false;
      brain.setCursorIntent(drag ? 'grab' : intent);
      brain.update(dt);
      const pose = poseFromBrain(brain, rig, dt);
      scene.advanceHead(pose, brain.behavior, dt);
      const x = brain.petX * pixelRatio, y = brain.petY * pixelRatio;
      const centerX = w / 2 + x - Math.round(x), centerY = h / 2 + y - Math.round(y);
      const uniforms = scene.prepare(pose, brain.behavior, getMorphById(pet.morphId), pet.seed,
        brain.totalTime, style, 1, w, h, centerX, centerY, diameter / 92);
      return {x: brain.petX, y: brain.petY, behavior: brain.behavior, elapsed: brain.stateElapsed,
        rotation: pose.globalRotation, opacity: brain.typingOpacity,
        fps: getTargetFps(brain.behavior, false), uniforms};
    },
  };
}
