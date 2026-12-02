#!/usr/bin/env node
// Standalone, real-page release measurement. Transport fixtures never replace app processing.
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import http from 'node:http';import {createHash} from 'node:crypto';import {gzipSync} from 'node:zlib';import {parseArgs} from 'node:util';
import {chromium,expect} from '@playwright/test';import {createPhotoDeck} from '../packages/deck-format/src/create.mjs';import {emptyProgress,spellingEvent,decodeProgress} from '../packages/backup/src/progress.mjs';import {limits,scenarios,assessSample,assessSuite} from './web-performance-policy.mjs';
import {shards,shardFailures} from './performance-shards.mjs';
const {values:args}=parseArgs({options:{url:{type:'string'},dist:{type:'string'},manifest:{type:'string'},output:{type:'string'},source:{type:'string'},channel:{type:'string'},'diagnostic-scenario':{type:'string'},shard:{type:'string'},help:{type:'boolean'}}});
if(args.help){console.log('node scripts/run-web-performance.mjs (--dist dist | --url https://host/piclex-web/) --source <40-char SHA> --output <new directory> [--channel chrome] [--manifest server-release.json]\nRuns 24 rounds (or --shard desktop/spelling for three partial rounds), retains raw traces, exits nonzero on any missing coverage or performance failure. Run only in an audio-isolated Linux environment.');process.exit(0);}
if(process.platform!=='linux'||!args.output||!args.source||!((!!args.url)!=(!!args.dist)))throw Error('Require isolated Linux, source/output, and exactly one of --url/--dist');
if(args.shard&&(!shards.includes(args.shard)||args['diagnostic-scenario']))throw Error('Invalid shard or diagnostic/shard combination');
if(args['diagnostic-scenario']&&!scenarios.includes(args['diagnostic-scenario']))throw Error('Unknown diagnostic scenario');
if(!/^[a-f0-9]{40}$/.test(args.source))throw Error('Invalid source revision');
// Refuse host audio passthrough; --mute-audio alone cannot isolate system speech.
for(const p of ['/dev/snd','/run/user/1000/pulse/native','/tmp/.X11-unix'])try{await fs.access(p);throw Error('Audio/display host integration present: '+p);}catch(e){if(e.code!=='ENOENT')throw e;}
await fs.mkdir(args.output,{recursive:false});const output=path.resolve(args.output),report={schema:1,sourceRevision:args.source,startedAt:new Date().toISOString(),limits,environment:{platform:process.platform,arch:process.arch,node:process.version,audio:'isolated Linux plus mute-audio and speech stub',effects:'full; no reduced motion'},samples:[],status:'running'};
const save=()=>fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));let browser,server;
const sha=b=>createHash('sha256').update(b).digest('hex');
async function cpu(){const values=(await fs.readFile('/proc/stat','utf8')).split('\n')[0].trim().split(/\s+/).slice(1,9).map(Number);return {total:values.reduce((a,b)=>a+b,0),idle:values[3]+values[4]};}
const busy=(a,b)=>100*(1-(b.idle-a.idle)/(b.total-a.total));
async function waitForIdle(observations){
 let previous=await cpu(),quiet=0;
 const loadLimit=os.cpus().length*.8;
 for(let i=0;i<600;i++){
  await new Promise(resolve=>setTimeout(resolve,1000));
  const next=await cpu(),percent=busy(previous,next),load=os.loadavg()[0];
  previous=next;
  observations.push({at:new Date().toISOString(),cpuBusyPercent:percent,load});
  quiet=percent<35&&load<loadLimit?quiet+1:0;
  if(quiet>=5)return;
  if(i%10===0)console.log(`Waiting for an idle measurement environment: CPU ${percent.toFixed(1)}%, load ${load.toFixed(2)}`);
 }
 throw Error('Environment remained busy; no performance certificate created');
}

try{
 report.shard=args.shard||null;
 report.harness={shardsSHA256:sha(await fs.readFile(new URL('./performance-shards.mjs',import.meta.url))),runnerSHA256:sha(await fs.readFile(new URL(import.meta.url))),policySHA256:sha(await fs.readFile(new URL('./web-performance-policy.mjs',import.meta.url))),diagnosticScenario:args['diagnostic-scenario']||null};
 let base=args.url;
 if(args.dist){const root=path.resolve(args.dist);server=http.createServer(async(req,res)=>{try{const rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/piclex-web\//,''),file=path.resolve(root,rel||'index.html');if(!file.startsWith(root+path.sep))throw Error('path');const data=await fs.readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg','.wav':'audio/wav'})[path.extname(file)]||'application/octet-stream');res.end(data);}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}/piclex-web/`;}
 base=base.endsWith('/')?base:base+'/';
 const read=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(45000),headers:{'cache-control':'no-cache'}});if(!r.ok)throw Error(`HTTP ${r.status}: ${url}`);return Buffer.from(await r.arrayBuffer());};
 if(args.manifest&&!args.url)throw Error('--manifest is only for live sites with a private deployment manifest');const manifest=JSON.parse(args.manifest?await fs.readFile(args.manifest,'utf8'):(await read(base+'release.json')).toString());if(manifest.sourceRevision!==args.source)throw Error('Wrong deployed/build source revision');
 const html=await read(base),refs=['index.html',...[...html.toString().matchAll(/(?:src|href)="\/piclex-web\/([^"?#]+\.(?:js|css))"/g)].map(m=>m[1])];
 refs.push(...Object.keys(manifest.files).filter(p=>/\.(js|css)$/.test(p)).map(p=>p.replace(/^piclex-web\//,'')));report.artifact={releaseID:manifest.releaseID,base,assets:[]};for(const rel of new Set(refs)){const bytes=rel==='index.html'?html:await read(base+rel),digest=sha(bytes);if(digest!==manifest.files['piclex-web/'+rel]?.sha256)throw Error('Artifact mismatch '+rel);report.artifact.assets.push({path:rel,sha256:digest});}
 const words=['glass partition','coffee machine','wooden cupboard','comfortable chair','colorful painting','delicious croissant','ceramic coffee cup','beautiful window'];
 const sentences=words.map(w=>`The ${w} is beside the table.`),deck=Buffer.from(await createPhotoDeck({image:new Uint8Array(await fs.readFile('tests/fixtures/covers/portrait.jpg')),id:'88888888-8888-4888-8888-888888888888',date:1700000000000,title:'Performance fixture',labels:words.map((english,i)=>({english,chinese:'隔离测试',relation:'visible',bbox:[100,100,800,800],anchor:[400,400],example:sentences[i],exampleChinese:'隔离性能测试句子'}))}));
 const content=emptyProgress(),xp=[];for(let i=0;i<limits.historyRows;i++){const id=(i.toString(16).padStart(8,'0')+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa').toUpperCase(),wordKey='synthetic-word-'+i,at=1700000000000+i*1000;content.events.push(spellingEvent(id,wordKey,'correct',at));content.progress.push({wordKey,attempts:1,correctAnswers:1,streak:1,lastPracticedAt:at,nextReviewAt:at+86400000,misspelledIndices:[]});xp.push({id:'native:'+id,portableID:id,kind:'spelling',credit:1,at,nativeRecord:true});}
 report.fixture={historyRows:limits.historyRows,historySHA256:sha(JSON.stringify({content,xp})),words,sentences};
 report.environment.idleObservations=[];
 await waitForIdle(report.environment.idleObservations);
 report.environment.cpus=os.cpus().length;
 browser=await chromium.launch({headless:true,channel:args.channel,args:['--mute-audio']});report.environment.browser=browser.version();
 for(const viewport of ['desktop','touch'])for(const scenario of args['diagnostic-scenario']?[args['diagnostic-scenario']]:scenarios)for(let round=1;round<=limits.rounds;round++){
  if(args.shard&&args.shard!==`${viewport}/${scenario}`)continue;
  const id=`${viewport}-${scenario}-${round}`,sample={viewport,scenario,round,actions:{letters:0,completed:0,modules:{spelling:0,listening:0,speaking:0},syncUploads:0,syncedRows:0}},context=await browser.newContext({viewport:viewport==='desktop'?{width:1440,height:1000}:{width:390,height:844},hasTouch:viewport==='touch',isMobile:viewport==='touch',reducedMotion:'no-preference'});let cdp,traceStarted=false,cpuStart;
  const idleBeforeTrace=[];
  try{
   const page=await context.newPage(),files=new Map(),folders=new Set(['/dav/','/dav/PicLex/','/dav/PicLex/progress/','/dav/PicLex/positions/']);
   await context.route('https://performance-webdav.invalid/**',async route=>{const req=route.request(),p=new URL(req.url()).pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};let status=200,body='';if(method==='OPTIONS')status=204;else if(method==='MKCOL'){folders.add(p.endsWith('/')?p:p+'/');status=201;}else if(method==='PROPFIND'){const folder=p.endsWith('/')?p:p+'/';if(!folders.has(folder))status=404;else {status=207;body='<d:multistatus xmlns:d="DAV:">'+[folder,...[...files.keys()].filter(n=>n.startsWith(folder)&&!n.slice(folder.length).includes('/'))].map(n=>`<d:response><d:href>${n}</d:href><d:propstat><d:prop><d:resourcetype>${n.endsWith('/')?'<d:collection/>':''}</d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('')+'</d:multistatus>';}}else if(method==='MOVE'){const target=new URL(req.headers().destination).pathname;if(!files.has(p))status=404;else{files.set(target,files.get(p));files.delete(p);status=201;}}else if(method==='DELETE'){files.delete(p);status=204;}else if(method==='PUT'){files.set(p,req.postDataBuffer());status=201;}else if(method==='GET'){body=files.get(p)||'';if(!files.has(p))status=404;}else status=405;await route.fulfill({status,headers,body});});
   await page.addInitScript(()=>{
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>[],speak(u){queueMicrotask(()=>{u.onstart?.();u.onend?.();});},cancel(){},pause(){},resume(){},addEventListener(){},removeEventListener(){}}});
    const p=window.__perf={active:false,frames:[],events:[],eventDetails:[],touchEvents:[],trustedEventCounts:{},longTasks:[],longFrames:[],visibility:[],errors:[],trustedInputs:0,glyphs:0,particles:0,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches};
    for(const type of ['longtask','long-animation-frame','event']){if(!PerformanceObserver.supportedEntryTypes.includes(type))throw Error('Missing observer '+type);new PerformanceObserver(list=>{if(!p.active)return;for(const e of list.getEntries())if(e.startTime>=p.start){if(type==='event'){p.events.push(e.duration);p.eventDetails.push({...e.toJSON(),key:e.target?.getAttribute('data-key')});}else p[type==='longtask'?'longTasks':'longFrames'].push(e.toJSON());}}).observe({type,buffered:false,...(type==='event'?{durationThreshold:16}:{})});}
    let previous;function frame(t){if(p.active){if(previous!==undefined)p.frames.push(t-previous);previous=t;}else previous=undefined;requestAnimationFrame(frame);}requestAnimationFrame(frame);
    for(const event of ['keydown','pointerdown'])addEventListener(event,e=>{if(p.active&&e.isTrusted)p.trustedInputs++;},true);
    for(const type of ['touchstart','touchend'])addEventListener(type,e=>{if(p.active)p.touchEvents.push({type,time:e.timeStamp,trusted:e.isTrusted,key:e.target?.getAttribute('data-key')});},true);
    for(const type of ['pointerdown','pointerup','touchstart','touchend','click'])addEventListener(type,e=>{if(p.active&&e.isTrusted)p.trustedEventCounts[type]=(p.trustedEventCounts[type]||0)+1;},true);
    addEventListener('error',e=>{if(p.active)p.errors.push(e.message);});document.addEventListener('visibilitychange',()=>{if(p.active)p.visibility.push(document.visibilityState);});
    const animate=Element.prototype.animate;Element.prototype.animate=function(...a){if(p.active&&this.classList.contains('letter-glyph'))p.glyphs++;return animate.apply(this,a);};const arc=CanvasRenderingContext2D.prototype.arc;CanvasRenderingContext2D.prototype.arc=function(...a){if(p.active&&(this.canvas.classList.contains('character-ripples')||this.canvas.classList.contains('experience-particles')))p.particles++;return arc.apply(this,a);};
   });
   const documentResponse=await page.goto(base+'#/decks');if(sha(await documentResponse.body())!==sha(html))throw Error('Live HTML changed since version verification');await page.getByLabel('选择照片卡组文件').setInputFiles({name:'performance.piclexdeck',mimeType:'application/zip',buffer:deck});await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toBeVisible();const toast=page.getByRole('button',{name:'关闭提示',exact:true});if(await toast.isVisible())await toast.click();const learningURL=page.url();
   if(scenario==='sync'){
    await page.goto(base+'#/settings/data/webdav/connection');await page.getByLabel('服务器地址',{exact:true}).fill('https://performance-webdav.invalid/dav/');await page.getByLabel('账号',{exact:true}).fill('fixture');await page.getByLabel('密码',{exact:true}).fill('fixture');await page.getByRole('button',{name:'保存并连接',exact:true}).click();await expect(page.getByText('连接成功',{exact:true})).toBeVisible();await page.goto(base+'#/settings/data/webdav');await expect(page.getByText('等级与学习进度已自动同步',{exact:true})).toBeVisible({timeout:20000});
    await page.evaluate(async({content,xp})=>{const open=name=>new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});const db=await open('piclex-web-v1');await new Promise((resolve,reject)=>{const t=db.transaction('backupMeta','readwrite');t.objectStore('backupMeta').put(content,'progress');t.oncomplete=resolve;t.onerror=()=>reject(t.error);});db.close();const x=await open('piclex-web-experience-v1');await new Promise((resolve,reject)=>{const t=x.transaction(['events','meta'],'readwrite');for(const row of xp)t.objectStore('events').put(row);const milestones=[];for(let n=1;n*(n+1)<=xp.length;n++)milestones.push({level:n,at:1700000000000+(n*(n+1)-1)*1000});t.objectStore('meta').put({total:xp.length,statistics:{spelling:xp.length},milestones},'account');t.oncomplete=resolve;t.onerror=()=>reject(t.error);});x.close();},{content,xp});await page.goto(learningURL);await expect(page.getByRole('textbox',{name:'输入英文',exact:true})).toBeVisible();
   }
   if(scenario==='dictation'){await page.getByRole('tab',{name:'练听力',exact:true}).click();await page.getByLabel('句子练习模式').selectOption('free');await expect(page.locator('.guided-input input').first()).toBeVisible();}
   await page.waitForTimeout(1500);
   // Startup and earlier samples can change host load after the initial check.
   await waitForIdle(idleBeforeTrace);
   cpuStart=await cpu();cdp=await context.newCDPSession(page);if(viewport==='touch')await cdp.send('Emulation.setEmitTouchEventsForMouse',{enabled:true,configuration:'mobile'});await cdp.send('Tracing.start',{categories:'toplevel,devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame',transferMode:'ReturnAsStream'});traceStarted=true;
   await page.evaluate(()=>{const p=window.__perf;p.start=performance.now();p.visibility.push(document.visibilityState);p.active=true;performance.mark('piclex-performance-start');});
   // Chrome's touch emulator preserves trusted touch and compatibility click.
   // Mouse protocol ACKs do not arrive when the browser consumes them as touch.
   // Acknowledge actual trusted touchend + click instead; retain all timings.
   let touchCount=0,touchInputError;
   const sendTouch=params=>{cdp.send('Input.dispatchMouseEvent',params).catch(error=>{touchInputError=error;});};
   const tap=async button=>{
    await expect(button).toBeVisible();await expect(button).toBeEnabled();
    const box=await button.boundingBox();if(!box)throw Error('Missing touch target bounds');const point={x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};
    if(!await button.evaluate((element,p)=>element.contains(document.elementFromPoint(p.x,p.y)),point))throw Error('Touch target is covered');
    sendTouch({type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
    // Physical press duration counts from the browser receiving touchstart.
    await page.waitForFunction(count=>window.__perf.trustedEventCounts.touchstart===count,touchCount+1,{timeout:5000});
    await new Promise(resolve=>setTimeout(resolve,50));
    sendTouch({type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1});
    await page.waitForFunction(count=>window.__perf.trustedEventCounts.touchend===count&&window.__perf.trustedEventCounts.click===count,++touchCount,{timeout:5000});
    if(touchInputError)throw touchInputError;
   };
   const type=async text=>{for(const letter of text.toLowerCase().replace(/[^a-z]/g,'')){
    if(viewport==='touch')await tap(page.locator(`.virtual-key[data-key="${letter}"]`));else await page.keyboard.press(letter);
    sample.actions.letters++;await page.waitForTimeout(viewport==='touch'?0:65);
   }};
   if(scenario==='sync')await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   if(scenario==='spelling'||scenario==='sync'){
    for(let i=0;i<6;i++){const input=page.getByRole('textbox',{name:'输入英文',exact:true}),beforeURL=page.url();await input.focus();await type(words[i]);await expect.poll(()=>page.url()).not.toBe(beforeURL);await expect(input).toHaveValue('',{timeout:5000});sample.actions.completed++;}
   }else if(scenario==='dictation'){
    for(let i=0;i<3;i++){const input=page.locator('.guided-input input').first(),beforeURL=page.url();await input.focus();await type(sentences[i]);await expect.poll(()=>page.url()).not.toBe(beforeURL);await expect(input).toHaveValue('',{timeout:5000});sample.actions.completed++;}
   }else for(let i=0;i<3;i++)for(const [module,name] of [['listening','练听力'],['speaking','练口语'],['spelling','拼单词']]){const tab=page.getByRole('tab',{name,exact:true});if(viewport==='touch')await tap(tab);else await tab.click();await expect(page.locator('.native-practice')).toHaveAttribute('data-module',module);sample.actions.modules[module]++;await page.waitForTimeout(1000);}
   if(scenario==='sync')await expect.poll(()=>[...files.keys()].filter(n=>/\/progress\/PicLex-progress-v1-[a-f0-9]{20}\.json$/.test(n)).length,{timeout:20000}).toBeGreaterThan(0);
   await page.waitForTimeout(2200);await page.evaluate(()=>{const p=window.__perf;p.end=performance.now();performance.mark('piclex-performance-end');p.active=false;});
   // Transfer detailed evidence in a separate task after the measurement ends.
   // Serializing it in the stop-marker task incorrectly charges collection time.
   sample.raw=await page.evaluate(()=>window.__perf);
   if(viewport==='touch'){
    const starts=sample.raw.touchEvents.filter(e=>e.type==='touchstart'),ends=sample.raw.touchEvents.filter(e=>e.type==='touchend');
    const expectedTouches=scenario==='modules'?9:sample.actions.letters;
    if(starts.length!==expectedTouches||ends.length!==starts.length||sample.raw.trustedEventCounts.click!==expectedTouches||sample.raw.touchEvents.some(e=>!e.trusted)||starts.some((e,i)=>ends[i].key!==e.key||ends[i].time-e.time<40))throw Error('Missing trusted physical-duration touch gestures');
   }
   if(scenario==='sync'){for(const [name,bytes] of files)if(/\/progress\/PicLex-progress-v1-[a-f0-9]{20}\.json$/.test(name)){const restored=await decodeProgress(new Uint8Array(bytes));sample.actions.syncUploads++;sample.actions.syncedRows=Math.max(sample.actions.syncedRows,restored.events.length);}sample.actions.integrity=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('piclex-web-experience-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const t=db.transaction(['events','meta'],'readonly'),count=t.objectStore('events').count(),account=t.objectStore('meta').get('account');t.oncomplete=()=>resolve({events:count.result,total:account.result.total});t.onerror=()=>reject(t.error);});}finally{db.close();}});}
  }catch(e){sample.error=e.stack||String(e);}
  finally{
   if(traceStarted){const complete=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));await cdp.send('Tracing.end');const {stream}=await complete;let data='';for(;;){const part=await cdp.send('IO.read',{handle:stream});data+=part.base64Encoded?Buffer.from(part.data,'base64').toString():part.data;if(part.eof)break;}await cdp.send('IO.close',{handle:stream});await fs.writeFile(path.join(output,id+'.trace.json.gz'),gzipSync(data));const events=JSON.parse(data).traceEvents,start=events.find(e=>e.name==='piclex-performance-start'),end=events.find(e=>e.name==='piclex-performance-end');if(start&&end){const same=events.filter(e=>e.pid===start.pid&&e.tid===start.tid&&e.ts>=start.ts&&e.ts<=end.ts);const taskKind=same.some(e=>e.name==='RunTask')?'RunTask':'ThreadControllerImpl::RunTask';const tasks=same.filter(e=>e.ph==='X'&&e.name===taskKind);sample.trace={tasks:tasks.map(e=>e.dur/1000),taskCount:tasks.length,paints:same.filter(e=>e.name==='Paint').length};}else sample.trace={tasks:[],taskCount:0,paints:0};}
   sample.environment={idleBeforeTrace,...(cpuStart?{cpuBusyPercent:busy(cpuStart,await cpu()),load:os.loadavg()[0]}:{})};sample.failures=sample.error?[sample.error]:assessSample(sample);report.samples.push(sample);await fs.writeFile(path.join(output,id+'.json'),JSON.stringify(sample,null,2));await save();await context.close();console.log(id+': '+(sample.failures.length?'FAIL '+sample.failures.map(s=>s.split('\n')[0]).join('; '):'PASS')+` [max task ${Math.max(0,...(sample.trace?.tasks||[])).toFixed(1)}ms, frame ${Math.max(0,...(sample.raw?.frames||[])).toFixed(1)}ms]`);
  }
 }
 if(sha(await read(base))!==sha(html))throw Error('Release HTML changed during measurement');if(!args.manifest){const finalManifest=JSON.parse((await read(base+'release.json')).toString());if(finalManifest.releaseID!==manifest.releaseID)throw Error('Release changed during measurement; report cannot certify either version');}report.failures=args.shard?shardFailures(report,args.shard):assessSuite(report);report.status=report.failures.length?'failed':args.shard?'shard-passed':'passed';report.finishedAt=new Date().toISOString();await save();if(report.failures.length)process.exitCode=1;
}catch(e){report.status='error';report.error=e.stack||String(e);await save();console.error(e);process.exitCode=1;}
finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
