import {makeFlight,flightPoint,symbols,MAX_PARTICLES} from './experience-flight.mjs';
import {emojiSprite,prepareEmojiSprites,stopEmojiPreparation} from './emoji-sprites';
export {prepareEmojiSprites as prepareExperienceEffects} from './emoji-sprites';
const animalEmojiIndices=['🐶','🐱','🐼','🦊','🐸'].map(symbol=>symbols.indexOf(symbol));
let canvas:HTMLCanvasElement|null=null,frame=0,particles:any[]=[];
let animationMeter:Element|null=null,meterBounds:DOMRect|null=null,meterObserver:ResizeObserver|undefined;
function invalidateMeterBounds(){meterBounds=null;}
function invalidateMeterScroll(event:Event){
 // Scrolling a sibling, such as the spelling input, cannot move the meter.
 if(animationMeter&&(!(event.target instanceof Element)||event.target.contains(animationMeter)))invalidateMeterBounds();
}
function observeMeter(meter:Element){
 if(animationMeter===meter)return;
 meterObserver??=new ResizeObserver(entries=>{
  // ResizeObserver delivers after layout, so this read does not force it in draw().
  const meter=animationMeter;
  if(meter&&entries.some(entry=>entry.target===meter))meterBounds=meter.getBoundingClientRect();
 });
 meterObserver.disconnect();
 meterObserver.observe(meter);
 animationMeter=meter;
 invalidateMeterBounds();
}
export function clearExperienceEffects(){
 stopEmojiPreparation();cancelAnimationFrame(frame);frame=0;particles=[];canvas?.remove();canvas=null;
 meterObserver?.disconnect();animationMeter=null;invalidateMeterBounds();
}
export function emitExperience(sources:DOMRect[],complete=false,perfect=false,effect='socialCode'){
 if(!sources.length||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 prepareEmojiSprites();
 const animals=effect==='animals';
 const origin=animals?sources[0]:document.querySelector('.native-answer')?.getBoundingClientRect()||sources[0];
 const photo=document.querySelector('.photo-browse')?.getBoundingClientRect()||origin;
 const meter=document.querySelector('.learning-experience');if(!meter)return;
 observeMeter(meter);
 meterBounds??=meter.getBoundingClientRect();
 const bounds=document.querySelector('.native-practice')?.getBoundingClientRect();
 if(!canvas){
  canvas=document.createElement('canvas');
  canvas.className='experience-particles';canvas.setAttribute('aria-hidden','true');
  // The full-screen transparent canvas can repaint independently of the controls.
  canvas.style.contain='paint';canvas.style.willChange='transform';
 }
 if(!canvas.isConnected)document.body.append(canvas);
 const ratio=Math.min(2,devicePixelRatio||1),width=Math.round(innerWidth*ratio),height=Math.round(innerHeight*ratio);
 // Assigning even the same dimensions clears every live particle and resets
 // the backing store. Reuse it throughout a burst; resize only when needed.
 if(canvas.width!==width)canvas.width=width;
 if(canvas.height!==height)canvas.height=height;
 const now=performance.now(),count=complete?32:Math.min(15,sources.length*5);
 for(let i=0;i<count&&particles.length<MAX_PARTICLES;i++){
  const flight=makeFlight({source:sources[i%sources.length],origin,photo,width:bounds?.right||innerWidth,leftBound:bounds?.left||0,perfect});
  if(animals)flight.emoji=animalEmojiIndices[i%animalEmojiIndices.length];
  particles.push({...flight,start:now,effect});
 }
 if(frame)return;
 const ctx=canvas.getContext('2d');if(!ctx){clearExperienceEffects();return;}
 const draw=(time:number)=>{
  if(document.hidden){clearExperienceEffects();return;}
  const meter=animationMeter?.isConnected?animationMeter:document.querySelector('.learning-experience');
  if(!meter){clearExperienceEffects();return;}
  observeMeter(meter);
  const bounds=meterBounds??=meter.getBoundingClientRect();
  const fraction=Number(meter.getAttribute('aria-valuenow')||0)/100,target={x:bounds.left+bounds.width*fraction,y:bounds.top+bounds.height/2};
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,innerWidth,innerHeight);
  let count=0;
  for(const particle of particles)if(time<particle.start+particle.delay+particle.duration)particles[count++]=particle;
  particles.length=count;
  for(const p of particles){const t=(time-p.start-p.delay)/p.duration;if(t<0)continue;const pt=flightPoint(p,t,target),distance=Math.hypot(pt.x-target.x,pt.y-target.y),scale=t>=p.stages[4]?Math.min(1,distance/3):1;ctx.save();ctx.translate(pt.x,pt.y);ctx.rotate(p.rotation+p.spin*t);ctx.scale(scale,scale);ctx.globalAlpha=Math.min(1,t*35);if(p.effect==='judgmentLight'){ctx.fillStyle='#fff';ctx.shadowColor='#8dbafc';ctx.shadowBlur=6;const r=p.radius*1.8;ctx.beginPath();ctx.moveTo(0,-r);ctx.lineTo(r*.23,-r*.23);ctx.lineTo(r,0);ctx.lineTo(r*.23,r*.23);ctx.lineTo(0,r);ctx.lineTo(-r*.23,r*.23);ctx.lineTo(-r,0);ctx.lineTo(-r*.23,-r*.23);ctx.closePath();ctx.fill();}else{const sprite=emojiSprite(p.emoji);if(sprite){const size=sprite.cell/sprite.ratio*Math.min(14,p.radius*4)/14;ctx.drawImage(sprite.image,sprite.x,sprite.y,sprite.cell,sprite.cell,-size/2,-size/2,size,size);}else{ctx.font=`${Math.min(14,p.radius*4)}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(symbols[p.emoji],0,0);}}ctx.restore();}
  if(particles.length)frame=requestAnimationFrame(draw);else clearExperienceEffects();
 };frame=requestAnimationFrame(draw);
}
if(typeof window!=='undefined'){window.addEventListener('pagehide',clearExperienceEffects);window.addEventListener('resize',clearExperienceEffects);window.addEventListener('scroll',invalidateMeterScroll,{capture:true,passive:true});window.visualViewport?.addEventListener('scroll',invalidateMeterBounds,{passive:true});document.addEventListener('visibilitychange',()=>{if(document.hidden)clearExperienceEffects();});matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{if(e.matches)clearExperienceEffects();});}
