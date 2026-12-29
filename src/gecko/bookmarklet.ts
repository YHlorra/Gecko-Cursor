import { rgb01ToCss, type GeckoMorph } from './morphs';

/**
 * Generates a zero-dependency, self-contained Bookmarklet URL (`javascript:(function(){...})()`).
 * Users drag it to their browser bookmarks bar (or click once) to spawn a live click-through
 * crawling leopard gecko on ANY website (Notion, GitHub, Bilibili, Google Docs, etc.)!
 */
export function buildGeckoBookmarklet(morph: GeckoMorph): string {
  const cHead = rgb01ToCss(morph.headRgb);
  const cTorso = rgb01ToCss(morph.torsoStartRgb);
  const cTail = rgb01ToCss(morph.tailBaseRgb);
  const cTip = rgb01ToCss(morph.tailTipRgb);
  const cIris = rgb01ToCss(morph.irisRgb);
  const cPupil = rgb01ToCss(morph.pupilRgb);
  const cOut = rgb01ToCss(morph.outlineRgb);

  const code = `(function(){var id='__gecko_cursor_pet__';var old=document.getElementById(id);if(old){old.remove();return;}var c=document.createElement('canvas');c.id=id;c.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;';document.body.appendChild(c);var x=c.getContext('2d'),mx=innerWidth/2,my=innerHeight/2,px=mx+48,py=my+40,h=-0.5,t=0,ph=0,lk=0;function rs(){var d=Math.min(devicePixelRatio||1,2);c.width=innerWidth*d;c.height=innerHeight*d;x.setTransform(d,0,0,d,0,0);}rs();addEventListener('resize',rs);addEventListener('pointermove',function(e){mx=e.clientX;my=e.clientY;},{passive:true});addEventListener('pointerdown',function(){lk=1;},{passive:true});function loop(){if(!document.getElementById(id))return;t+=0.016;lk=Math.max(0,lk-0.025);var dx=mx+46-px,dy=my+38-py,dist=Math.hypot(dx,dy);px+=dx*0.13;py+=dy*0.13;if(dist>2){var th=Math.atan2(dy,dx),df=th-h;while(df>Math.PI)df-=6.283;while(df<-Math.PI)df+=6.283;h+=df*0.18;ph+=Math.min(0.32,dist*0.012);}x.clearRect(0,0,innerWidth,innerHeight);x.save();x.translate(px,py);x.rotate(h);x.scale(0.95,0.95);var sp=[],tl=[];for(var i=0;i<5;i++){var u=i/4;sp.push([18-u*36,Math.sin(ph-u*3.2)*(dist>4?5:1.2)*(0.4+0.6*u)]);}tl.push(sp[4]);for(var j=1;j<6;j++){var v=j/5;tl.push([sp[4][0]-j*7.6,sp[4][1]+Math.sin(ph-3.2-v*2.8)*(dist>4?7.5:2.2)*(0.6+v)]);}var sr=[4.2,6.8,7.8,6.5,4.3],tr=[4,6.5,7.1,5.7,3.6,1.4];x.fillStyle='#FFFDF9';sp.forEach(function(p,i){x.beginPath();x.arc(p[0],p[1],sr[i]+2.2,0,6.283);x.fill();});tl.forEach(function(p,i){x.beginPath();x.arc(p[0],p[1],tr[i]+2.1,0,6.283);x.fill();});tl.forEach(function(p,i){x.fillStyle=i<3?'${cTail}':'${cTip}';x.beginPath();x.arc(p[0],p[1],tr[i],0,6.283);x.fill();});sp.forEach(function(p,i){x.fillStyle='${cTorso}';x.beginPath();x.arc(p[0],p[1],sr[i],0,6.283);x.fill();});x.save();x.translate(sp[0][0]+11,sp[0][1]);x.fillStyle='${cOut}';x.beginPath();x.ellipse(0,0,8.6,8,0,0,6.283);x.ellipse(5,0,6.4,4.9,0,0,6.283);x.fill();x.fillStyle='${cHead}';x.beginPath();x.ellipse(0,0,7.8,7.2,0,0,6.283);x.ellipse(5,0,5.6,4.2,0,0,6.283);x.fill();if(lk>0.1){x.strokeStyle='#FF5E88';x.lineWidth=3;x.lineCap='round';x.beginPath();x.moveTo(9,0);x.lineTo(9+8*Math.sin(lk*3.14),2);x.stroke();}[-1,1].forEach(function(s){x.fillStyle='${cIris}';x.beginPath();x.arc(3.5,s*5,3.1,0,6.283);x.fill();x.fillStyle='${cPupil}';x.beginPath();x.arc(3.8,s*5,2.1,0,6.283);x.fill();x.fillStyle='#fff';x.beginPath();x.arc(4.6,s*5-0.8,0.85,0,6.283);x.fill();});x.restore();x.restore();requestAnimationFrame(loop);}loop();})();`;

  return `javascript:${encodeURIComponent(code)}`;
}
