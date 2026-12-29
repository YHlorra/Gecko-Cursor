// Offline QA only. Run scripts/browser_check.py --native-frames <folder> after hidden_gpu.
// Replay raw events through the browser implementation, independently of the
// native input adapter. Compare actual rasterized pixels on a transparent field.
import cases from './poseCases.json';
import { GeckoSdfEngine } from '../src/gecko/geckoSdfRenderer';
import { GeckoMotionRig, poseFromBrain } from '../src/gecko/kinematics';
import { GeckoBrain } from '../src/gecko/stateMachine';
import { readAdoptionCode, getMorphById } from '../src/gecko/morphs';

async function run(native: Record<string, string>) {
  const engine = await new Promise<GeckoSdfEngine>((resolve, reject) => {
    const gl = new GeckoSdfEngine(document.createElement('div'), status => {
      if (status === 'ready') resolve(gl);
      else reject(new Error('3D unavailable: ' + status));
    });
  });
  const gl = engine.canvas.getContext('webgl2')!;
  const canvas = (w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d', {willReadFrequently:true})!;
  };
  const tile = 192;
  const shot = (size: number) => {
    const src=engine.canvas;
    const rgba = new Uint8Array(size*size*4);
    gl.readPixels((src.width-size)/2,(src.height-size)/2,size,size,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    if (gl.getError()!==gl.NO_ERROR || gl.isContextLost()) throw new Error('No WebGL readback');
    const target = new ImageData(size,size);
    for (let y=0;y<size;y++) {
      target.data.set(rgba.subarray(y*size*4,(y+1)*size*4),(size-y-1)*size*4);
    }
    return target;
  };
  engine.resize(1024,768);
  const previews = canvas(4*tile,2*tile);
  const examples = ['idle','head_tilt','happy','sleep'];
  const sample = canvas(4*tile,2*tile);
  const summary = [];
  for (const c of cases) {
    const image = new Image();
    image.src = native[c.behavior];
    await image.decode();
    const actual = canvas(tile*8, tile);
    actual.drawImage(image,0,0);
    for (let m=1; m<=8; m++) {
      const pet=readAdoptionCode(String(m)+'-1024')!;
      const brain=new GeckoBrain(384,256);
      const rig=new GeckoMotionRig();
      brain.petSizePx=168;
      brain.cursorMode='cursor';
      brain.snapToCursorHotspot();
      const tick=(dt:number, snap=false) => {
        brain.update(dt);
        const pose=poseFromBrain(brain,rig,dt);
        engine.renderFrame(pose,brain.behavior,getMorphById(pet.morphId),pet.seed,
          brain.totalTime,brain.petX,brain.petY,168,false,dt,snap);
      };
      tick(0.016,true);
      if (c.behavior==='hover_pointer') brain.setCursorIntent('pointer');
      if (c.behavior==='tail_chase') brain.setCursorIntent('wait');
      for(const action of c.events) {
        switch(action) {
          case 'move': brain.handleMove(391,258,16); break;
          case 'left': brain.handleLeftClick(); break;
          case 'right': brain.handleRightClick(); break;
          case 'middle': brain.handleMiddleDown(); break;
          case 'wheel_up': brain.handleScroll(-1); break;
          case 'wheel_down': brain.handleScroll(1); break;
          case 'key': brain.handleKeyPress(false,16); break;
          case 'drag':
            brain.handleLeftClick();
            brain.setCursorIntent('grab');
            brain.handleMove(407,261,32);
            break;
          case 'gentle': case 'shake':
            for(let i=1;i<=6;i++) brain.handleMove(384 + (i%2 ? action==='gentle'?8:60 : 0),256,16*i);
            break;
          default: throw new Error(action);
        }
      }
      for(let i=0;i<c.ticks;i++) tick(c.behavior==='sleep'?.25:.016);
      if (brain.behavior!==c.behavior) throw new Error('Browser case '+c.behavior+' became '+brain.behavior);
      const left=tile*(m-1);
      const web=shot(tile);
      const desktop=actual.getImageData(left,0,tile,tile);
      let intersection=0, union=0, error=0, solid=0;
      for (let i=0;i<web.data.length;i+=4) {
        const a=web.data[i+3], b=desktop.data[i+3];
        if (Math.max(a,b)>127) union++;
        if (Math.min(a,b)>127) intersection++;
        if (Math.min(a,b)>250) {
          solid++;
          for(let k=0;k<3;k++) error+=Math.abs(web.data[i+k]-desktop.data[i+k]);
        }
      }
      if (solid<350) throw new Error('Empty rendered frame');
      summary.push({behavior:c.behavior,morph:pet.morphId,iou:intersection/union,mae:error/(solid*3)});
      if(c.behavior==='idle') previews.putImageData(web,((m-1)%4)*tile,Math.floor((m-1)/4)*tile);
      const col=examples.indexOf(c.behavior);
      if (col!==-1 && m===1) {
        sample.putImageData(web,col*tile,0);
        sample.putImageData(desktop,col*tile,tile);
      }
    }
  }
  // Re-render the startup pose from the live program, not from a drawn proxy.
  const opening = new GeckoBrain(0,0);
  opening.heading=.66;
  opening.cursorMode='cursor';
  opening.petSizePx=384*.85;
  opening.snapToCursorHotspot();
  opening.update(.016);
  const pose = poseFromBrain(opening,new GeckoMotionRig(),.016);
  engine.renderFrame(pose,'idle',getMorphById('tangerine'),1024,.016,512,384,384*.85,false,.016,true);
  const idle=canvas(384,384);
  idle.putImageData(shot(384),0,0);
  engine.dispose();
  return {summary, samples: sample.canvas.toDataURL(), morphs:previews.canvas.toDataURL(),
          idle:idle.canvas.toDataURL('image/webp',.9)};
}
Object.assign(window,{compareRenderers:run});
