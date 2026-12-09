import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
import {resolve} from 'node:path';
import {fillEnglish,fillSpelling} from './helpers/spelling';
import {isolatePracticeAudio} from './helpers/silent-practice';
const catalog=JSON.parse(fs.readFileSync('apps/public/public/library/catalog.json','utf8')),card=catalog[0],deck=JSON.parse(fs.readFileSync('apps/public/public/'+card.payload,'utf8'));
const parameters=(url:string)=>new URLSearchParams(url.split('?').at(-1));
// Serve the same production build HTML from disk so Linux WebKit's document
// transport and a fetch/fulfill round trip cannot race the navigation; browser URL,
// JavaScript, photos and every other request still come from the real server.
test.beforeEach(async({context,browserName})=>{if(browserName==='webkit')await context.route('**/piclex-web/',route=>route.fulfill({path:resolve('dist/index.html')}));});
test.afterEach(async({context})=>{await context.unrouteAll({behavior:'wait'});});
test('startup navigation before the first hash subscription is not lost',async({page})=>{
 await page.addInitScript(()=>{
  const add=window.addEventListener.bind(window);let moved=false;
  window.addEventListener=((type:string,listener:any,options:any)=>{
   if(type==='hashchange'&&!moved){moved=true;const oldURL=location.href;history.replaceState(null,'','#/settings/about');window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL,newURL:location.href}));}
   add(type,listener,options);
  }) as typeof window.addEventListener;
 });
 await page.goto('/piclex-web/#/decks');
 await expect(page).toHaveURL(/#\/settings\/about$/);
 await expect(page.getByRole('heading',{name:'关于',exact:true})).toBeVisible();
});
async function photoHash(page:Page){await expect(page.locator('.photo-browse img')).toBeVisible();return page.locator('.photo-browse img').evaluate(async(image)=>{const data=await (await fetch((image as HTMLImageElement).src)).arrayBuffer();return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(n=>n.toString(16).padStart(2,'0')).join('');});}
// The gallery icon belongs to its .photo-browse frame, not to the letterboxed
// photo inside it: both insets stay at 10px for any aspect ratio.
async function expectGalleryIconInset(page:Page){
 const icon=page.locator('.photo-browse .photo-open-icon');
 await expect(icon).toBeVisible();
 await expect.poll(()=>icon.evaluate(node=>{
  const frame=node.closest('.photo-browse');
  if(!frame)return Infinity;
  const overlay=node.getBoundingClientRect(),box=frame.getBoundingClientRect();
  return Math.max(Math.abs(overlay.top-box.top-10),Math.abs(box.right-overlay.right-10));
 })).toBeLessThanOrEqual(1);
}
test('a long free dictation scrolls below the stationary photo and gallery button',async({page},info)=>{
 const movie=catalog.find((entry:{title:string})=>entry.title==='经典电影台词');
 const movies=JSON.parse(fs.readFileSync('apps/public/public/'+movie.payload,'utf8'));
 const quote='I ate his liver with some fava beans and a nice Chianti.';
 const word=movies.words.find((item:{example:string})=>item.example===quote);
 expect(word).toBeTruthy();
 await page.setViewportSize(info.project.use.hasTouch?{width:390,height:720}:{width:515,height:699});
 await page.goto('/piclex-web/#/deck/'+movie.id+'?module=listening&mode=free&photo='+(word.imageIndex+1)+'&word='+encodeURIComponent(word.id));
 const photo=page.locator('.photo-browse'),icon=photo.locator('.photo-open-icon');
 const pane=page.getByRole('region',{name:'自由听写',exact:true});
 const footer=page.locator('.sentence-footer');
 await expectGalleryIconInset(page);
 await expect(icon).toBeInViewport({ratio:1});
 await pane.locator('input').last().focus();
 await expect(pane.locator('input').last()).toBeInViewport({ratio:1});
 await expect(icon).toBeInViewport({ratio:1});
 const fixed=()=>Promise.all([photo,icon,footer].map(item=>item.boundingBox()));
 const before=await fixed();

 await page.getByRole('button',{name:'听不懂',exact:true}).click();
 const answer=pane.getByText(quote,{exact:true});
 await expect(answer).toBeAttached();
 if(info.project.use.hasTouch){
  await pane.evaluate(node=>node.scrollTop=node.scrollHeight);
 }else{
  await pane.hover();
  await page.mouse.wheel(0,400);
 }
 await expect(answer).toBeInViewport({ratio:1});
 expect(await pane.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
 expect(await fixed()).toEqual(before);
 await expect(icon).toBeInViewport({ratio:1});

 const point=await icon.boundingBox();
 if(!point)throw new Error('Missing gallery icon after scrolling');
 const x=point.x+point.width/2,y=point.y+point.height/2;
 if(info.project.use.hasTouch)await page.touchscreen.tap(x,y);
 else await page.mouse.click(x,y);
 const gallery=page.getByRole('dialog',{name:'选择照片'});
 await expect(gallery).toBeVisible();
 await gallery.getByRole('button',{name:'关闭',exact:true}).click();
 await expect(icon).toBeInViewport({ratio:1});
 await page.getByRole('button',{name:'下一个',exact:true}).click();
 await expect(answer).toHaveCount(0);
 await expect.poll(()=>pane.evaluate(node=>node.scrollTop)).toBe(0);
});
test('photo picker opens at the current photo on every visit',async({page},info)=>{
 await isolatePracticeAudio(page);
 const tv=catalog.find((entry:{title:string})=>entry.title==='老友记 · Friends');
 const television=JSON.parse(fs.readFileSync('apps/public/public/'+tv.payload,'utf8'));
 const photoNumber=83;
 const word=television.words.find((item:{imageIndex:number;example:string})=>item.imageIndex===photoNumber-1&&item.example.trim());
 const last=television.photos.length;
 expect(word).toBeTruthy();
 const goToPhoto=async()=>{
  await page.goto('/piclex-web/#/deck/'+tv.id+'?module=listening&mode=free&photo='+photoNumber+'&word='+encodeURIComponent(word.id));
  await expect(page.getByRole('region',{name:'自由听写',exact:true})).toBeVisible();
  await expect.poll(()=>parameters(page.url()).get('photo')).toBe(String(photoNumber));
 };
 await goToPhoto();
 const picker=page.getByRole('dialog',{name:'选择照片'});
 const close=picker.getByRole('button',{name:'关闭',exact:true});
 const photo=(number:number)=>picker.getByRole('button',{name:new RegExp('^照片 '+number+'(?:，|$)')});
 const press=(locator:ReturnType<Page['locator']>)=>info.project.use.hasTouch?locator.tap():locator.click();
 const open=async()=>{
  await press(page.locator('.photo-open-icon'));
  await expect(picker).toBeVisible();
  await expect(close).toBeFocused();
 };
 const selected=async(number:number)=>{
  const card=photo(number);
  await expect(card).toHaveAttribute('aria-pressed','true');
  await expect(card).toBeInViewport({ratio:0.99});
  return card;
 };
 const expectTopRow=async(number:number)=>{
  const card=await selected(number);
  const gap=await card.evaluate(node=>{
   const header=node.closest('dialog')!.querySelector('header')!;
   return node.getBoundingClientRect().top-header.getBoundingClientRect().bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(-1);
  expect(gap).toBeLessThan(16);
 };

 await open();
 await expectTopRow(photoNumber);
 await expect(photo(1)).not.toBeInViewport();
 const nextPhoto=photoNumber+3;
 await press(photo(nextPhoto));
 await expect.poll(()=>parameters(page.url()).get('photo')).toBe(String(nextPhoto));
 await open();
 await expectTopRow(nextPhoto);

 await picker.evaluate(node=>{node.scrollTop=0;});
 await expect(picker.getByRole('button',{name:'分享卡组',exact:true})).toBeInViewport();
 await expect(picker.getByRole('button',{name:'下载卡组',exact:true})).toBeInViewport();
 await press(photo(1));
 await open();
 await selected(1);
 expect(await picker.evaluate(node=>node.scrollTop)).toBe(0);
 await expect(picker.getByRole('button',{name:'分享卡组',exact:true})).toBeInViewport();

 await picker.evaluate(node=>{node.scrollTop=node.scrollHeight;});
 await press(photo(last));
 await expect.poll(()=>parameters(page.url()).get('photo')).toBe(String(last));
 await open();
 await selected(last);
 await press(close);
 await expect(picker).toHaveCount(0);

 await goToPhoto();
 await open();
 await expectTopRow(photoNumber);
});
test('share restores module, photo and sentence in a fresh browser without sender progress',async({page,browser})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{(window as any).__shared=text;}}}));
 await page.goto('/piclex-web/#/deck/'+card.id);const input=page.getByRole('textbox',{name:'输入英文',exact:true});await expect(input).toBeVisible();
 const draft=deck.words[0].english.slice(0,1);await fillSpelling(page,draft);const spellingURL=page.url();const history=await page.evaluate(()=>window.history.length);
 await page.getByRole('tab',{name:'练听力',exact:true}).click();await page.getByLabel('句子练习模式').selectOption('listening');
 const galleryButton=page.getByRole('button',{name:'选择照片',exact:true});
 await expectGalleryIconInset(page);
 const icon=await galleryButton.locator('.photo-open-icon').boundingBox(),photoButton=await galleryButton.boundingBox();
 if(!icon||!photoButton)throw new Error('Missing photo gallery control');
 const iconCenter={x:icon.x-photoButton.x+icon.width/2,y:icon.y-photoButton.y+icon.height/2};
 expect(iconCenter.x).toBeGreaterThan(photoButton.width/2);
 expect(iconCenter.y).toBeLessThan(photoButton.height/2);
 await galleryButton.click({position:iconCenter});await page.getByRole('button',{name:'照片 2',exact:true}).click();
 await expect.poll(()=>parameters(page.url()).get('photo')).toBe('2');await page.getByRole('button',{name:'下一句',exact:true}).click();
 const shared=page.url(),text=await page.locator('.listening-sentence').innerText(),photo=await photoHash(page);
 expect(parameters(shared).get('module')).toBe('listening');expect(parameters(shared).get('mode')).toBe('listening');expect(parameters(shared).get('word')).toBeTruthy();expect(await page.evaluate(()=>window.history.length)).toBe(history);
 await page.getByRole('button',{name:'选择照片',exact:true}).click();await page.getByRole('button',{name:'分享卡组',exact:true}).click();expect(await page.evaluate(()=>(window as any).__shared)).toBe(shared);await page.getByRole('button',{name:'关闭',exact:true}).click();
 const clean=await browser.newContext();try{const receiver=await clean.newPage();await receiver.goto(shared);await expect(receiver.getByRole('tab',{name:'练听力',exact:true})).toHaveAttribute('aria-selected','true');await expect(receiver.locator('.listening-sentence')).toHaveText(text);expect(await photoHash(receiver)).toBe(photo);await expect(receiver.getByRole('button',{name:'播放',exact:true})).toBeVisible();await receiver.goto(spellingURL);await expect(receiver.getByRole('textbox',{name:'输入英文',exact:true})).toHaveValue('');}finally{await clean.close();}
 await page.reload();await expect(page.locator('.listening-sentence')).toHaveText(text);await page.getByRole('button',{name:'设置',exact:true}).click();await page.goBack();await expect(page.locator('.listening-sentence')).toHaveText(text);
 await page.goto(spellingURL);await expect(input).toHaveValue(draft);
});
test('same-deck links and refresh restore easy dictation, legacy links open Easy, invalid locations recover',async({page})=>{
 await page.goto('/piclex-web/#/deck/'+card.id+'?module=listening&mode=free&difficulty=easy&photo=2');
 await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByLabel('听写难度')).toHaveCount(0);await expect.poll(()=>parameters(page.url()).get('photo')).toBe('2');
 await page.goto('/piclex-web/#/deck/'+card.id+'?module=listening&mode=free&difficulty=hard&photo=2');
 await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByRole('textbox',{name:'听写句子',exact:true})).toHaveCount(0);await expect.poll(()=>parameters(page.url()).get('difficulty')).toBe('easy');await page.reload();await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByLabel('听写难度')).toHaveCount(0);
 const draft=page.locator('.guided-input input').first();
 await fillEnglish(draft,'x');
 const studyKey=await page.evaluate(()=>Object.keys(localStorage).find(key=>key.startsWith('piclex-web.study.v2.'))!);
 await expect.poll(()=>page.evaluate(key=>Object.values(JSON.parse(localStorage.getItem(key)!).sentences).some((item:any)=>item.freeText==='x'),studyKey)).toBe(true);
 await page.evaluate(key=>{
  const study=JSON.parse(localStorage.getItem(key)!);
  const sentence=Object.values(study.sentences).find((item:any)=>item.freeText==='x') as {guided:unknown};
  study.difficulty='hard';sentence.guided=null;
  localStorage.setItem(key,JSON.stringify(study));
 },studyKey);
 await page.reload();
 await expect(draft).toHaveValue('x');
 await expect(page.getByLabel('听写难度')).toHaveCount(0);
 await page.evaluate(id=>{location.hash=`/deck/${id}?module=speaking&photo=3`;},card.id);await expect(page.getByRole('tab',{name:'练口语',exact:true})).toHaveAttribute('aria-selected','true');await expect.poll(()=>parameters(page.url()).get('photo')).toBe('3');
 await page.goto('/piclex-web/#/deck/'+card.id);await expect(page.locator('.native-header')).toBeVisible();await expect.poll(()=>parameters(page.url()).get('photo')).toBe('3');
 await page.goto('/piclex-web/#/deck/'+card.id+'?module=invalid&photo=99999999&word=missing&sentence=-1');await expect(page.locator('.native-header')).toBeVisible();await expect.poll(()=>parameters(page.url()).get('photo')).toBe('3');
});
test('opening a link to an already completed spelling starts a writable new attempt',async({page})=>{
 const first=deck.words[0],second=deck.words[1],input=page.getByRole('textbox',{name:'输入英文',exact:true});
 await page.goto('/piclex-web/#/deck/'+card.id);
 await fillSpelling(page,first.english);
 await expect(page.getByRole('heading',{name:second.chinese,exact:true})).toBeVisible();
 const link=`/piclex-web/#/deck/${card.id}?module=spelling&photo=${first.imageIndex+1}&word=${encodeURIComponent(first.id)}`;
 await page.goto(link);await expect(page.getByRole('heading',{name:first.chinese,exact:true})).toBeVisible();
 await expect(input).toHaveValue('');await expect(page.getByRole('button',{name:'不认识'})).toBeEnabled();
 await fillSpelling(page,first.english.slice(0,1));await expect(input).toHaveValue(first.english.slice(0,1));
});
test('an incoming learning link wins over a pending local module update',async({page})=>{
 await page.goto('/piclex-web/#/deck/'+card.id);
 await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toBeVisible();
 const target=`/deck/${card.id}?module=listening&mode=free&difficulty=easy&photo=2`;
 // Both actions precede the queued hashchange: React must not write the older
 // tab state over the incoming link while committing the local interaction.
 await page.evaluate(hash=>{
  location.hash=hash;
  (Array.from(document.querySelectorAll<HTMLElement>('[role=tab]')).find(tab=>tab.textContent?.includes('练口语'))!).click();
 },target);
 await expect(page.getByRole('tab',{name:'练听力',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByLabel('听写难度')).toHaveCount(0);
 await expect.poll(()=>parameters(page.url()).get('photo')).toBe('2');
 await page.reload();
 await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByLabel('听写难度')).toHaveCount(0);
});

test('all learning modules use the current photo palette for the photo backdrop',async({page},info)=>{
 await page.addInitScript(()=>Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
  getVoices:()=>[],speak(){},cancel(){},pause(){},resume(){},addEventListener(){},removeEventListener(){},
 }}));
 const movie=catalog.find((entry:{title:string})=>entry.title==='经典电影台词');
 const photo=page.locator('.native-card .photo-focus');
 await page.goto('/piclex-web/#/deck/'+movie.id+'?module=listening&mode=free&photo=1');
 await expect(photo.locator('.focus-image')).toBeVisible();
 await expect.poll(()=>photo.evaluate(node=>getComputedStyle(node).getPropertyValue('--photo-background').trim())).not.toBe('');
 const palette=await photo.evaluate(node=>{
  const channels=getComputedStyle(node).getPropertyValue('--photo-background').match(/\d+/g)!;
  return `rgb(${channels.join(', ')})`;
 });
 const source=await photo.locator('.focus-image').getAttribute('src');
 await expect(photo).toHaveCSS('background-color',palette);
 for(const title of ['拼单词','练口语','练听力']){
  const tab=page.getByRole('tab',{name:title,exact:true});
  if(info.project.use.hasTouch)await tab.tap();else await tab.click();
  await expect(tab).toHaveAttribute('aria-selected','true');
  await expect(photo.locator('.focus-image')).toHaveAttribute('src',source!);
  await expect(photo).toHaveCSS('background-color',palette);
 }
});

test('movie titles blur independently and follow the current listening photo',async({page},info)=>{
 const movie=catalog.find((entry:{title:string})=>entry.title==='经典电影台词');
 const movies=JSON.parse(fs.readFileSync('apps/public/public/'+movie.payload,'utf8'));
 const previous=movies.words.find((word:{example:string})=>word.example==='My precious.');
 const nextTitle=movies.photos[previous.imageIndex+1].title;
 const press=(locator:ReturnType<Page['locator']>)=>info.project.use.hasTouch?locator.tap():locator.click();
 const title=page.locator('.listening-movie-title');
 const text=title.locator('span');
 const mode=page.getByLabel('句子练习模式',{exact:true});
 const draft=page.locator('.guided-input input').first();
 const gallery=page.getByRole('dialog',{name:'选择照片'});
 const root='/piclex-web/#/deck/'+movie.id;
 if(info.project.use.hasTouch)await page.setViewportSize({width:320,height:568});
 await page.goto(root+'?module=spelling&photo=1');
 await press(page.getByRole('button',{name:'隐藏中文提示',exact:true}));
 await press(page.getByRole('tab',{name:'练听力',exact:true}));
 await mode.selectOption('free');
 await expect(title).toHaveText(movies.photos[0].title);
 await expect(title).toHaveAttribute('aria-pressed','false');
 await fillEnglish(draft,'m');
 await press(title);
 await expect(text).toHaveCSS('filter','blur(6px)');
 await expect(text).toHaveAttribute('aria-hidden','true');
 await expect(draft).toHaveValue('m');
 await expect(draft).toBeFocused();
 await expect(gallery).toHaveCount(0);
 await expect(mode).toHaveValue('free');
 await press(title);
 await expect(text).toHaveCSS('filter','blur(0px)');
 const toolbar=page.locator('.sentence-toolbar');
 const bounds=await toolbar.evaluate(row=>['select','.listening-movie-title','summary'].map(selector=>{
  const box=row.querySelector(selector)!.getBoundingClientRect();return {left:box.left,right:box.right,height:box.height};
 }));
 expect(bounds[0].right).toBeLessThanOrEqual(bounds[1].left);
 expect(bounds[1].right).toBeLessThanOrEqual(bounds[2].left);
 expect(bounds.every(box=>box.left>=0&&box.height>=44)).toBe(true);
 expect(bounds[2].right).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth));
 await expect(title).toHaveAttribute('aria-label','隐藏电影名，'+movies.photos[0].title);
 // The longest bilingual Lord of the Rings title cannot fit the toolbar, so it
 // proves the stable 14px one-line overflow and real keyboard scrolling in
 // every project without toggling the blur or leaving the listening mode.
 const rings=movies.photos.map((photo:{title:string},index:number)=>({title:photo.title,index})).filter(photo=>/Lord of the Rings/i.test(photo.title)).sort((a,b)=>b.title.length-a.title.length)[0];
 expect(rings).toBeTruthy();
 await page.goto(root+'?module=listening&mode=free&photo='+(rings.index+1));
 await expect(title).toHaveText(rings.title);
 await expect(mode).toHaveValue('free');
 const typography=await text.evaluate(span=>{
  const style=getComputedStyle(span),box=span.getBoundingClientRect();
  return {whiteSpace:style.whiteSpace,textOverflow:style.textOverflow,fontSize:parseFloat(style.fontSize),lineHeight:parseFloat(style.lineHeight),height:box.height};
 });
 expect(typography.fontSize).toBe(14);
 expect(typography.whiteSpace).toBe('nowrap');
 expect(typography.textOverflow).not.toBe('ellipsis');
 expect(typography.height).toBeLessThanOrEqual(typography.lineHeight+1);
 const strip=await title.evaluate(node=>({overflowX:getComputedStyle(node).overflowX,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth}));
 expect(strip.overflowX).toBe('auto');
 expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
 await title.focus();
 await expect(title).toBeFocused();
 expect(await title.evaluate(node=>node.scrollLeft)).toBe(0);
 await page.keyboard.press('ArrowRight');
 await expect.poll(()=>title.evaluate(node=>node.scrollLeft)).toBeGreaterThan(0);
 const scrolled=await title.evaluate(node=>node.scrollLeft);
 await page.keyboard.press('ArrowLeft');
 await expect.poll(()=>title.evaluate(node=>node.scrollLeft)).toBeLessThan(scrolled);
 await expect(title).toHaveAttribute('aria-pressed','false');
 await expect(text).toHaveCSS('filter','blur(0px)');
 await expect(mode).toHaveValue('free');
 await expect(page.getByRole('tab',{name:'练听力',exact:true})).toHaveAttribute('aria-selected','true');
 await press(toolbar.locator('summary'));
 await expect(toolbar.getByLabel('背景声音量')).toBeVisible();
 await press(toolbar.locator('summary'));
 // These movie stills are letterboxed inside .photo-browse; the icon must not
 // drift with the image insets reported by the audio-unlock control.
 await expectGalleryIconInset(page);
 await press(page.locator('.photo-open-icon'));
 await expect(gallery).toBeVisible();
 await press(gallery.getByRole('button',{name:new RegExp('^照片 '+(previous.imageIndex+2)+'(?:，|$)')}));
 await expect(title).toHaveText(nextTitle);
 await page.goto(root+'?module=listening&mode=free&photo='+(previous.imageIndex+1)+'&word='+encodeURIComponent(previous.id));
 await expect(title).toHaveText(movies.photos[previous.imageIndex].title);
 await press(title);
 await expect(title).toHaveAttribute('aria-pressed','true');
 await draft.pressSequentially('myprecious');
 await expect(title).toHaveText(nextTitle,{timeout:8000});
 await expect(title).toHaveAttribute('aria-pressed','false');
 await expect(draft).toHaveValue('');
 await mode.selectOption('listening');
 await expect(title).toHaveText(nextTitle);
 await mode.selectOption('chunks');
 await expect(title).toHaveText(nextTitle);
 await press(page.getByRole('tab',{name:'拼单词',exact:true}));
 await expect(title).toHaveCount(0);
 await expect(page.getByRole('button',{name:'显示中文提示',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('free dictation starts each sentence with a blurred translation and one fresh answer',async({page},info)=>{
 const movie=catalog.find((entry:{title:string})=>entry.title==='经典电影台词');
 const movies=JSON.parse(fs.readFileSync('apps/public/public/'+movie.payload,'utf8'));
 type MovieWord={id:string;example:string;exampleChinese:string;imageIndex:number};
 const words=movies.words as MovieWord[];
 const filled=(word:MovieWord)=>typeof word.exampleChinese==='string'&&word.exampleChinese.trim()!=='';
 const first=words.find(word=>filled(word)&&/^[A-Za-z]{3,} /.test(word.example)&&word.example.trim().split(/\s+/).length>=6);
 if(!first)throw new Error('Movie payload has no Chinese example with at least six words and a three-letter first token');
 const second=words.find(word=>word.imageIndex!==first.imageIndex&&filled(word)&&/^[A-Za-z]+ [A-Za-z]+[.!?]$/.test(word.example));
 if(!second)throw new Error('Movie payload has no different photo with a two-word Chinese example');
 const partial=first.example.slice(0,2).toLowerCase();
 const press=(locator:ReturnType<Page['locator']>)=>info.project.use.hasTouch?locator.tap():locator.click();
 const translation=page.locator('.dictation-translation');
 const text=translation.locator('span');
 const answer=page.locator('.guided-input');
 const field=answer.locator('input').first();
 // Park the mouse off every control so a hover reveal cannot linger in the
 // assertion; touch projects have no desktop hover at all.
 const leave=async()=>{if(!info.project.use.hasTouch)await page.mouse.move(2,2);};
 await page.goto('/piclex-web/#/deck/'+movie.id+'?module=listening&mode=free&photo='+(first.imageIndex+1)+'&word='+encodeURIComponent(first.id));
 await expect(translation).toHaveAttribute('aria-label','显示中文译文');
 await expect(text).toHaveCSS('filter','blur(6px)');
 await fillEnglish(field,partial);
 if(!info.project.use.hasTouch){
  // Hovering the hidden control is a temporary read: it changes no state,
  // draft, focus or URL, and leaving blurs the text again.
  const address=page.url();
  await translation.hover();
  await expect(text).toHaveCSS('filter','blur(0px)');
  await expect(text).toHaveAttribute('aria-hidden','true');
  await expect(translation).toHaveAttribute('aria-label','显示中文译文');
  await expect(translation).toHaveAttribute('aria-pressed','true');
  await expect(field).toHaveValue(partial);
  await expect(field).toBeFocused();
  expect(page.url()).toBe(address);
  await page.mouse.move(2,2);
  await expect(text).toHaveCSS('filter','blur(6px)');
  await expect(translation).toHaveAttribute('aria-pressed','true');
 }
 await press(translation);
 await expect(text).toHaveCSS('filter','blur(0px)');
 await expect(field).toHaveValue(partial);
 await expect(field).toBeFocused();
 await leave();
 await expect(text).toHaveCSS('filter','blur(0px)');
 await expect(translation).toHaveAttribute('aria-pressed','false');
 await expect(translation).toHaveAttribute('aria-label','隐藏中文译文，'+first.exampleChinese);
 await press(translation);
 await expect(translation).toHaveAttribute('aria-label','显示中文译文');
 await press(translation);
 await expect(text).toHaveCSS('filter','blur(0px)');
 await press(page.locator('.photo-open-icon'));
 const gallery=page.getByRole('dialog',{name:'选择照片'});
 await press(gallery.getByRole('button',{name:new RegExp('^照片 '+(second.imageIndex+1)+'(?:，|$)')}));
 await expect(translation).toHaveText(second.exampleChinese);
 await expect(translation).toHaveAttribute('aria-label','显示中文译文');
 await leave();
 await expect(text).toHaveCSS('filter','blur(6px)');
 await expect(answer).toHaveCount(1);
 await expect(answer.locator('input')).toHaveCount(2);
 await expect(field).toHaveValue('');
 await expect(page.locator('.listening-movie-title')).toHaveAttribute('aria-pressed','false');
});

test('choosing a photo starts free dictation with empty writable slots',async({page},info)=>{
 const movie=catalog.find((entry:{title:string})=>entry.title==='经典电影台词');
 const movies=JSON.parse(fs.readFileSync('apps/public/public/'+movie.payload,'utf8'));
 const target=movies.words.find((word:{example:string})=>/my mama always said life was like a box of chocolates/i.test(word.example));
 const other=movies.words.find((word:{imageIndex:number;example:string})=>word.imageIndex!==target?.imageIndex&&word.example==='My precious.');
 if(!target||!other)throw new Error('Movie deck is missing the two dictation examples');
 const press=(locator:ReturnType<Page['locator']>)=>info.project.use.hasTouch?locator.tap():locator.click();
 const gallery=page.getByRole('dialog',{name:'选择照片'});
 const choose=async(photo:number)=>{
  await press(page.getByRole('button',{name:'选择照片',exact:true}));
  await press(gallery.getByRole('button',{name:new RegExp('^照片 '+photo+'(?:，|$)')}));
  await expect(gallery).toHaveCount(0);
  await expect.poll(()=>parameters(page.url()).get('photo')).toBe(String(photo));
 };
 const fields=page.locator('.guided-input input');
 const first=fields.first(),giveUp=page.getByRole('button',{name:'听不懂',exact:true});
 await page.goto('/piclex-web/#/deck/'+movie.id+'?module=listening&mode=free&photo='+(target.imageIndex+1)+'&word='+encodeURIComponent(target.id));
 await expect(first).toHaveValue('');
 const slots=await fields.count();
 await press(giveUp);
 await expect(first).toHaveValue(/^my$/i);
 await expect(page.getByRole('button',{name:'下一个',exact:true})).toBeVisible();
 await choose(other.imageIndex+1);
 await expect(fields).toHaveCount(2);
 await fillEnglish(first,'m');
 await expect(first).toHaveValue('m');
 await choose(target.imageIndex+1);
 await expect(fields).toHaveCount(slots);
 await expect(first).toHaveValue('');
 expect(await fields.evaluateAll(nodes=>nodes.map(node=>(node as HTMLInputElement).value))).toEqual(Array(slots).fill(''));
 await expect(giveUp).toBeVisible();
 await expect(first).toBeFocused();

 await fillEnglish(first,'my');
 await expect(fields.nth(1)).toBeFocused();
 await choose(target.imageIndex+1);
 await expect(first).toHaveValue('');
 await expect(first).toBeFocused();
 await fillEnglish(first,'m');
 await page.reload();
 await expect(first).toHaveValue('m');
});

test('Classic TV Quotes offers three independent decks',async({page})=>{
 await isolatePracticeAudio(page);
 const titles=['生活大爆炸 · The Big Bang Theory','破产姐妹 · 2 Broke Girls','老友记 · Friends'];
 const [,girls,friends]=titles.map(title=>catalog.find((entry:{title:string})=>entry.title===title));
 await page.goto('/piclex-web/#/decks');
 const shelf=page.getByRole('region',{name:'经典电视剧台词',exact:true});
 await expect(shelf.getByRole('button')).toHaveCount(3);
 for(const name of [/The Big Bang Theory/,/2 Broke Girls/,/Friends/]){
  await expect(shelf.getByRole('button',{name})).toBeVisible();
 }
 await shelf.getByRole('button',{name:/2 Broke Girls/}).click();
 await expect(page).toHaveURL(new RegExp('/deck/'+girls.id));
 await page.getByRole('button',{name:'当前卡组，学习设置',exact:true}).click();
 const picker=page.getByRole('dialog',{name:'选择卡组'});
 const group=picker.getByRole('region',{name:'经典电视剧台词',exact:true});
 for(const title of titles)await expect(group.getByRole('button',{name:title,exact:true})).toBeVisible();
 await group.getByRole('button',{name:friends.title,exact:true}).click();
 await expect(page).toHaveURL(new RegExp('/deck/'+friends.id));
});

test('legacy Classic TV links open the same scenes on initial load and on hash changes',async({page})=>{
 await isolatePracticeAudio(page);
 const combined='3c2eaf10-f893-4de8-8e77-ee709cb1c800';
 const friends=catalog.find((entry:{title:string})=>entry.title==='老友记 · Friends');
 const big=catalog.find((entry:{title:string})=>entry.title==='生活大爆炸 · The Big Bang Theory');
 const oldLink=(photo:number)=>'#/deck/'+combined+'?module=listening&mode=free&photo='+photo;
 const waitForPhoto=async(deckID:string,photo:number)=>{
  await expect(page).toHaveURL(new RegExp('/deck/'+deckID+'\\?'));
  await expect.poll(()=>parameters(page.url()).get('photo')).toBe(String(photo));
  await expect(page.getByRole('region',{name:'自由听写',exact:true})).toBeVisible();
 };
 await page.goto('/piclex-web/'+oldLink(134),{waitUntil:'domcontentloaded'});
 await waitForPhoto(friends.id,83);
 await page.evaluate(hash=>{location.hash=hash;},oldLink(208));
 await waitForPhoto(friends.id,157);
 await page.evaluate(hash=>{location.hash=hash;},oldLink(1));
 await waitForPhoto(big.id,1);
});
