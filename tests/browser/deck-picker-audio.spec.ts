import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {fillSpelling} from './helpers/spelling';
const catalog=JSON.parse(fs.readFileSync('apps/public/public/library/catalog.json','utf8'));
const song=catalog.find((c:any)=>c.id==='0a1ff2e2-3db0-4bb1-889a-b27b62798cbe'),payload=JSON.parse(fs.readFileSync('apps/public/public/'+song.payload,'utf8'));
test('learning settings switches public and personal decks directly and restores each draft',async({page},info)=>{
 await page.goto('/piclex-web/#/decks');await expect(page.getByRole('button',{name:'导入自己的卡组',exact:true})).toBeEnabled();await page.getByLabel('选择照片卡组文件').setInputFiles(path.resolve('tests/fixtures/demo/decks/cafe.piclexdeck'));
 await fillSpelling(page,'cr');const localID=decodeURIComponent(page.url().split('/deck/')[1].split('?')[0]);
 await page.getByRole('button',{name:'当前卡组，学习设置',exact:true}).click();const picker=page.getByRole('group',{name:'切换卡组',exact:true});await expect(picker.locator(`[data-deck-id="${localID}"]`)).toHaveAttribute('aria-pressed','true');await expect(picker.locator('[data-deck-id]:enabled')).toHaveCount(catalog.length + 1);await page.screenshot({path:info.outputPath('deck-picker.png')});
 await picker.getByRole('button',{name:song.title,exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page).toHaveURL(new RegExp('/deck/'+song.id+'(?:\\?|$)'));await expect(page.getByRole('heading',{name:payload.words[0].chinese,exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'虚拟键盘'}).getByRole('button')).toHaveCount(27);
 const prefix=payload.words[0].english.slice(0,1);await fillSpelling(page,prefix);
 await page.getByRole('button',{name:'当前卡组，学习设置',exact:true}).click();await picker.locator(`[data-deck-id="${localID}"]`).click();await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toHaveValue('cr');
 await page.getByRole('button',{name:'当前卡组，学习设置',exact:true}).click();await picker.getByRole('button',{name:song.title,exact:true}).click();await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toHaveValue(prefix);await page.reload();await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toHaveValue(prefix);
});
test('song clips decode, respect rate, precede word TTS and stop on mode or deck changes',async({page})=>{
 await page.addInitScript(()=>{const w=window as any,OriginalAudio=window.Audio;w.__media=[];w.__played=[];w.__spoken=[];w.Audio=class extends OriginalAudio{constructor(src?:string){super(src);this.muted=true;if(src?.startsWith('blob:')||src?.endsWith('.mp3')&&src.includes('/library/')){w.__media.push(this);this.addEventListener('playing',()=>w.__played.push({src:this.currentSrc,rate:this.playbackRate}));}}};Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak:(utterance:any)=>{w.__spoken.push(utterance.text);queueMicrotask(()=>utterance.onend?.());},cancel(){},getVoices:()=>[]}});});
 await page.goto('/piclex-web/#/deck/'+song.id);await expect(page.getByRole('heading',{name:payload.words[0].chinese,exact:true})).toBeVisible();
 await page.getByLabel('播放速度',{exact:true}).selectOption('0.75');await expect.poll(()=>page.evaluate(()=>(window as any).__played.at(-1)?.rate)).toBe(.75);
 // First-entry autoplay can precede this explicit rate change; inspect its newest play.
 const played=await page.evaluate(()=>(window as any).__played.at(-1));expect(played.src).toContain(payload.words[0].audio.sha256+'.mp3');expect(played.rate).toBe(.75);
 await expect(page.getByRole('progressbar',{name:'播放进度'})).toBeVisible();await expect(page.getByRole('button',{name:'停止播放'})).toHaveCount(0);await expect.poll(async()=>Number(await page.getByRole('progressbar',{name:'播放进度'}).getAttribute('aria-valuenow'))).toBeGreaterThan(0);
 await expect.poll(()=>page.evaluate(()=>(window as any).__spoken),{timeout:15000}).toEqual([payload.words[0].english]);
 await page.getByLabel('播放速度',{exact:true}).selectOption('1.15');await expect.poll(()=>page.evaluate(()=>(window as any).__played.at(-1)?.rate)).toBe(1.15);
 await page.getByRole('tab',{name:'练听力',exact:true}).click();expect(await page.evaluate(()=>(window as any).__media.every((a:HTMLAudioElement)=>a.paused&&!a.getAttribute('src')))).toBe(true);
 await page.getByLabel('句子练习模式',{exact:true}).selectOption('free');await page.getByRole('button',{name:'播放句子',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__played.length)).toBeGreaterThanOrEqual(3);
 await page.getByRole('button',{name:'当前卡组，学习设置',exact:true}).click();await page.getByRole('group',{name:'切换卡组',exact:true}).getByRole('button',{name:catalog[0].title,exact:true}).click();await expect(page).toHaveURL(new RegExp('/deck/'+catalog[0].id+'(?:\\?|$)'));expect(await page.evaluate(()=>(window as any).__media.every((a:HTMLAudioElement)=>a.paused&&!a.getAttribute('src')))).toBe(true);
});

test('original listening audio seeks by time and resumes from its paused position',async({page})=>{
 await page.addInitScript(()=>{const w=window as any,Original=window.Audio;w.__listening=[];w.Audio=class extends Original{constructor(src?:string){super(src);this.muted=true;if(src?.endsWith('.mp3')||src?.startsWith('blob:'))w.__listening.push(this);}};});
 await page.goto('/piclex-web/#/deck/'+song.id);await page.getByRole('tab',{name:'练听力',exact:true}).click();await page.getByLabel('句子练习模式',{exact:true}).selectOption('listening');await page.getByRole('button',{name:'播放',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__listening.at(-1)?.currentTime||0)).toBeGreaterThan(.1);
 // Seek and pause in one event turn, before a timeupdate can refresh the displayed progress.
 await page.evaluate(()=>{const a=(window as any).__listening.at(-1) as HTMLAudioElement;a.ontimeupdate=null;a.onplaying=null;a.pause();a.currentTime=a.duration*.25;(document.querySelector('.listening-transport>button:nth-child(2)') as HTMLButtonElement).click();});
 const slider=page.getByRole('slider',{name:'句子播放位置'});await expect(slider).toHaveAttribute('max','1000');expect(Number(await slider.inputValue())).toBeCloseTo(250,0);
 await slider.fill('500');await page.getByRole('button',{name:'播放',exact:true}).click();await expect.poll(()=>page.evaluate(()=>{const a=(window as any).__listening.at(-1);return a?.currentTime/a?.duration||0;})).toBeGreaterThanOrEqual(.5);
 await page.getByRole('button',{name:'暂停',exact:true}).click();const before=Number(await slider.inputValue());await page.getByRole('button',{name:'播放',exact:true}).click();await expect.poll(()=>page.evaluate(()=>{const a=(window as any).__listening.at(-1);return a?.currentTime/a?.duration||0;})).toBeGreaterThanOrEqual(before/1000-.01);
});

test('advancing original audio clears preparation even when playing notification is lost; buffered stalls retain Pause',async({page})=>{
 await page.addInitScript(()=>{const Original=window.Audio,w=window as any;w.__advancing=[];w.Audio=class extends Original{constructor(src?:string){super(src);this.muted=true;if(!src?.endsWith('.mp3')&&!src?.startsWith('blob:'))return;w.__advancing.push(this);this.addEventListener('playing',e=>e.stopImmediatePropagation(),true);const play=this.play.bind(this);this.play=()=>play().then(()=>new Promise<void>(()=>{}));}};});
 await page.goto('/piclex-web/#/deck/'+song.id+'?module=listening&mode=listening&photo=1');await page.getByLabel('循环方式').selectOption('single');await page.getByRole('button',{name:'播放',exact:true}).click();
 await expect(page.getByRole('button',{name:'暂停',exact:true})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>{const a=(window as any).__advancing.at(-1);return a?.currentTime>0&&a?.readyState>=2&&!a?.paused&&!a?.seeking;})).toBe(true);
 // Explicitly test a buffered stall; Linux WebKit may report only CURRENT_DATA during normal playback.
 await page.evaluate(()=>{const a=(window as any).__advancing.at(-1);Object.defineProperty(a,'readyState',{configurable:true,value:3});a.dispatchEvent(new Event('stalled'));delete a.readyState;});await expect(page.getByRole('button',{name:'暂停',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'暂停',exact:true}).click();const slider=page.getByRole('slider',{name:'句子播放位置'});await slider.fill('500');await page.getByRole('button',{name:'播放',exact:true}).click();await expect(page.getByRole('button',{name:'暂停',exact:true})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>{const a=(window as any).__advancing.at(-1);return a?.currentTime/a?.duration||0;})).toBeGreaterThanOrEqual(.5);
 await page.getByRole('button',{name:'暂停',exact:true}).click();expect(Number(await slider.inputValue())).toBeGreaterThanOrEqual(500);
});

test('Galway Girl preloads the next recording and advances without a new network wait',async({page},info)=>{
 const [first,next]=payload.words.filter((word:any)=>word.occurrenceID?.startsWith('SONG-GALWAY-'));
 const requests:string[]=[];
 await page.route(url=>url.pathname.endsWith('/'+next.audio.path),async route=>{
  requests.push(route.request().resourceType());
  await new Promise(resolve=>setTimeout(resolve,1200));
  await route.continue();
 });
 await page.addInitScript(({firstPath,nextPath})=>{
  const w=window as any,Original=window.Audio;
  w.__songTransition={players:[],speech:0};
  const transition=w.__songTransition;
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],speak(){transition.speech++;},cancel(){}}});
  w.Audio=class extends Original{
   constructor(src?:string){
    super(src);this.muted=true;
    if(!src)return;
    if(!src.startsWith('blob:')&&!src.endsWith(firstPath)&&!src.endsWith(nextPath))return;
    const isFirst=transition.players.length===0;
    transition.players.push(this);
    if(isFirst)this.addEventListener('ended',()=>{transition.firstEnd=performance.now();},{once:true});
    else this.addEventListener('playing',()=>{transition.nextStart=performance.now();transition.next=this;},{once:true});
   }
  };
 },{firstPath:first.audio.path,nextPath:next.audio.path});
 const warmed=page.waitForResponse(response=>response.url().endsWith('/'+next.audio.path)&&response.request().resourceType()==='fetch');
 await page.goto('/piclex-web/#/deck/'+song.id+'?module=listening&mode=listening&photo=1');
 await page.getByLabel('循环方式').selectOption('once');
 expect(await (await warmed).finished()).toBeNull();
 expect(requests).toEqual(['fetch']);
 await page.getByRole('button',{name:'播放',exact:true}).click();
 const read=()=>page.evaluate(()=>{
  const {firstEnd,nextStart,next,speech}=(window as any).__songTransition;
  return {firstEnd,nextStart,elapsed:next?.currentTime||0,speech};
 });
 await expect.poll(async()=>(await read()).elapsed,{timeout:12000}).toBeGreaterThan(.1);
 await expect(page.getByLabel('播放列表位置')).toHaveText(new RegExp('^2/'));
 const timing=await read();
 await info.attach('song-transition',{body:JSON.stringify({...timing,requests,gap:timing.nextStart-timing.firstEnd}),contentType:'application/json'});
 expect(timing.speech).toBe(0);
 expect(timing.nextStart-timing.firstEnd).toBeGreaterThanOrEqual(0);
 expect(timing.nextStart-timing.firstEnd).toBeLessThan(650);
 expect(requests).toEqual(['fetch']);
 await page.getByRole('button',{name:'暂停',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__songTransition.players.every((a:HTMLAudioElement)=>a.paused&&!a.getAttribute('src')))).toBe(true);
});


test('free dictation downloads current and next recordings before replay and reuses the current clip',async({page})=>{
 const tv=catalog.find((item:any)=>item.id==='3c2eaf10-f893-4de8-8e77-ee709cb1c800');
 const tvDeck=JSON.parse(fs.readFileSync('apps/public/public/'+tv.payload,'utf8'));
 const [first,next]=tvDeck.words.filter((word:{audio?:{path:string}})=>word.audio);
 const loadedPaths=[first.audio.path,next.audio.path];
 const requests:string[]=[];
 await page.route(url=>loadedPaths.some(audio=>url.pathname.endsWith('/'+audio)),async route=>{
  requests.push(route.request().resourceType());
  await route.continue();
 });
 await page.addInitScript(()=>{
  const w=window as any,Original=window.Audio;
  w.__dictationMedia=[];
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],speak(){},cancel(){}}});
  w.Audio=class extends Original{
   constructor(src?:string){super(src);this.muted=true;if(src?.startsWith('blob:'))w.__dictationMedia.push(this);}
  };
 });
 const downloads=loadedPaths.map(audio=>page.waitForResponse(response=>
  response.url().endsWith('/'+audio)&&response.request().resourceType()==='fetch'));
 await page.goto('/piclex-web/#/deck/'+tv.id+'?module=listening&mode=free&photo=1');
 const fetched=await Promise.all(downloads);
 expect(await Promise.all(fetched.map(response=>response.finished()))).toEqual([null,null]);
 expect(requests).toEqual(['fetch','fetch']);
 await page.getByRole('button',{name:/^(播放句子|重新播放)$/}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__dictationMedia.at(-1)?.currentTime||0)).toBeGreaterThan(.1);
 expect(requests).toEqual(['fetch','fetch']);
});

test('free dictation streams past a slow preload and advances its replay bar from the real clip',async({page},info)=>{
 const tv=catalog.find((item:any)=>item.id==='3c2eaf10-f893-4de8-8e77-ee709cb1c800');
 const deck=JSON.parse(fs.readFileSync('apps/public/public/'+tv.payload,'utf8'));
 const word=deck.words.find((item:any)=>item.occurrenceID==='FR-sarcastic-comment');
 expect(word?.audio?.path).toBeTruthy();
 const requests:string[]=[];
 const held=Promise.withResolvers<void>();
 await page.route(url=>url.pathname.endsWith('/'+word.audio.path),async route=>{
  const preload=route.request().resourceType()==='fetch';
  requests.push(preload?'preload':'stream');
  if(preload){await held.promise;await route.abort().catch(()=>{});}
  else await route.continue();
 });
 await page.addInitScript(hash=>{
  const w=window as any,Original=window.Audio;
  w.__dictationClip={player:null,players:0,seeks:0,starts:0,denied:false};
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],speak(){},cancel(){}}});
  w.Audio=class extends Original{
   constructor(src?:string){
    super(src);this.muted=true;
    if(!src?.includes(hash))return;
    w.__dictationClip.player=this;
    w.__dictationClip.players++;
    this.addEventListener('seeking',()=>w.__dictationClip.seeks++);
    this.addEventListener('playing',()=>w.__dictationClip.starts++);
   }
   play(){
    const result=super.play();
    if(w.__dictationClip.player===this)void result.catch(error=>{
     if(error.name==='NotAllowedError')w.__dictationClip.denied=true;
    });
    return result;
   }
  };
 },word.audio.sha256);
 try{
  const query=new URLSearchParams({module:'listening',mode:'free',difficulty:'easy',photo:String(word.imageIndex+1),word:word.id,sentence:'1',sentenceWord:word.id});
  await page.goto('/piclex-web/#/deck/'+tv.id+'?'+query);
  const button=page.locator('.playback-button');
  const bar=page.getByRole('progressbar',{name:'播放进度'});
  const clock=()=>page.evaluate(()=>{
   const {player,players,seeks,starts,denied}=(window as any).__dictationClip;
   return {time:player?.currentTime||0,players,seeks,starts,denied,paused:player?.paused};
  });
  await expect.poll(()=>requests.slice(0,2),{timeout:2500}).toEqual(['preload','stream']);
  await expect.poll(async()=>{const {starts,denied}=await clock();return starts>0||denied;}).toBe(true);
  if((await clock()).denied)await page.locator('.audio-unlock').click();
  await expect.poll(async()=>(await clock()).time).toBeGreaterThan(.2);
  expect((await clock()).seeks).toBe(0);
  await expect.poll(async()=>Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(5);
  await expect.poll(()=>bar.locator('.playback-fill').evaluate(fill=>new DOMMatrixReadOnly(getComputedStyle(fill).transform).a)).toBeGreaterThan(.05);
  const bounds=await button.boundingBox();
  await expect(button.locator('.playback-label')).toHaveText('播放句子');
  if(info.project.use.hasTouch)await button.tap();else await button.click();
  await expect.poll(async()=>(await clock()).starts).toBe(2);
  await expect.poll(async()=>Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(5);
  expect((await clock()).seeks).toBe(1);
  expect((await clock()).players).toBe(1);
  expect(requests.filter(request=>request==='preload')).toEqual(['preload']);
  expect(await button.boundingBox()).toEqual(bounds);
  await page.getByRole('tab',{name:'拼单词',exact:true}).click();
  await expect(bar).toHaveCount(0);
  expect((await clock()).paused).toBe(true);
 }finally{held.resolve();}
});
