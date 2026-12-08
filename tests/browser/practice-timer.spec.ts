import {expect,test,type Page} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import {isolatePracticeAudio} from './helpers/silent-practice';

const catalog=[{
 id:'11111111-1111-4111-8111-111111111111',title:'测试卡组',description:'',count:1,photoCount:1,
 fingerprint:'a'.repeat(64),payloadSHA256:'b'.repeat(64),cover:'library/fixture/cover.jpg',
 package:'library/fixture/deck.piclexdeck',payload:'library/fixture/deck.json',preview:{english:'coffee',chinese:'咖啡'},
}];
const fixture=fileURLToPath(new URL('../fixtures/demo/decks/cafe.piclexdeck',import.meta.url));
const practiceTimer=(page:Page)=>page.locator('.practice-timer');
const levelButton=(page:Page)=>page.locator('.practice-level-target');

async function setupPage(page:Page){
 await isolatePracticeAudio(page);
 await page.route('**/library/catalog.json',route=>route.fulfill({json:catalog}));
 await page.addInitScript(()=>{
  let focused=true,hidden=false;
  document.hasFocus=()=>focused;
  Object.defineProperty(document,'hidden',{get:()=>hidden});
  window.addEventListener('test-practice-focus',event=>{
   focused=(event as CustomEvent<boolean>).detail;
   window.dispatchEvent(new Event(focused?'focus':'blur'));
  });
  window.addEventListener('test-practice-visibility',event=>{
   hidden=(event as CustomEvent<boolean>).detail;
   document.dispatchEvent(new Event('visibilitychange'));
  });
 });
}

async function installClock(page:Page,time:Date){
 await setupPage(page);
 await page.clock.install({time:new Date(time.getTime()-1000)});
 await page.clock.pauseAt(time);
}

async function importDeck(page:Page){
 await page.goto('/piclex-web/#/decks');
 await page.getByLabel('选择照片卡组文件').setInputFiles(fixture);
 await expect(page.getByRole('timer',{name:'今日练习时长'})).toHaveText('今日练习 0:00');
}
async function runClock(page:Page,seconds:number,time:string){
 await page.clock.runFor(seconds*1000);
 await expect(practiceTimer(page)).toHaveText('今日练习 '+time);
}
async function runLongClock(page:Page,seconds:number,time:string){
 // Fast-forward in short steps so the tracker still observes each interval.
 while(seconds>10){
  await page.clock.fastForward(10_000);
  seconds-=10;
 }
 await runClock(page,seconds,time);
}
async function changePageState(page:Page,state:'focus'|'visibility',value:boolean){
 await page.evaluate(({state,value})=>{
  window.dispatchEvent(new CustomEvent('test-practice-'+state,{detail:value}));
 },{state,value});
}

test('practice time awards each full minute to the level bar and survives navigation and reload',async({page})=>{
 await installClock(page,new Date(2026,11,8,12));
 await importDeck(page);
 await runClock(page,59,'0:59');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，0 经验');
 await runClock(page,1,'1:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，1 经验');
 await expect(page.getByRole('progressbar',{name:'等级经验'})).toHaveAttribute('aria-valuenow','50');
 await expect(page.locator('.experience-particles')).toBeAttached();

 const href=page.url();
 await page.getByRole('tab',{name:'练听力'}).click();
 await runClock(page,24,'1:24');

 await page.getByRole('button',{name:'选择照片',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'选择照片'})).toBeVisible();
 await runClock(page,15,'1:24');
 await page.getByRole('button',{name:'关闭',exact:true}).click();

 await page.evaluate(()=>{location.hash='/settings';});
 await expect(practiceTimer(page)).toHaveCount(0);
 await page.clock.runFor(20_000);
 await page.goto(href);
 await expect(practiceTimer(page)).toHaveText('今日练习 1:24');
 await runClock(page,36,'2:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV1，2 经验');
 await page.reload();
 await expect(practiceTimer(page)).toHaveText('今日练习 2:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV1，2 经验');
});

test('leaving a visible window or hiding the page pauses immediately and resumes without missing time',async({page})=>{
 await installClock(page,new Date(2026,11,8,12));
 await importDeck(page);
 await runClock(page,59,'0:59');
 await changePageState(page,'focus',false);
 await runClock(page,30,'0:59');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，0 经验');
 await changePageState(page,'focus',true);
 await runClock(page,1,'1:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，1 经验');

 await changePageState(page,'visibility',true);
 await runClock(page,25,'1:00');
 await changePageState(page,'visibility',false);
 await runClock(page,3,'1:03');
});

test('missed focus events, browser suspension and history restores do not count time away',async({page})=>{
 await installClock(page,new Date(2026,11,8,12));
 await importDeck(page);
 await runClock(page,5,'0:05');

 await page.evaluate(()=>{document.hasFocus=()=>false;});
 await runClock(page,20,'0:05');
 await page.evaluate(()=>{document.hasFocus=()=>true;window.dispatchEvent(new Event('focus'));});
 await runClock(page,1,'0:06');

 await page.evaluate(()=>document.dispatchEvent(new Event('freeze')));
 await runClock(page,20,'0:06');
 await page.evaluate(()=>document.dispatchEvent(new Event('resume')));
 await runClock(page,1,'0:07');

 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 await runClock(page,20,'0:07');
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await runClock(page,1,'0:08');

 await page.clock.fastForward(30_000);
 await expect(practiceTimer(page)).toHaveText('今日练习 0:08');
 await runClock(page,1,'0:09');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，0 经验');
});

test('midnight resets today without removing earned experience or counting overlapping tabs twice',async({page,context})=>{
 await installClock(page,new Date(2026,11,8,23,58,58));
 await importDeck(page);
 await runClock(page,60,'1:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV0，1 经验');

 const other=await context.newPage();
 await setupPage(other);
 await other.goto(page.url());
 await expect(practiceTimer(other)).toHaveText('今日练习 1:00');
 // Deliberately overlap two foreground reports to exercise the shared store.
 await changePageState(page,'focus',true);
 await runClock(page,1,'1:01');
 await expect(practiceTimer(other)).toHaveText('今日练习 1:01');

 await runClock(page,1,'0:00');
 await expect(practiceTimer(other)).toHaveText('今日练习 0:00');
 await runClock(page,3,'0:03');
 await expect(practiceTimer(other)).toHaveText('今日练习 0:03');
 await expect(levelButton(other)).toHaveAccessibleName('等级 LV0，1 经验');
});

const goalButton=(page:Page)=>page.getByRole('button',{name:'设置每日练习目标'});
const goalDialog=(page:Page)=>page.getByRole('dialog',{name:'每日练习目标'});
const goalOption=(page:Page,name:string)=>goalDialog(page).getByRole('radio',{name,exact:true});
async function saveGoal(page:Page,choice:string){
 await goalOption(page,choice).check();
 await goalDialog(page).getByRole('button',{name:'保存目标'}).click();
 await expect(goalDialog(page)).toHaveCount(0);
}

test('the counter offers four goals and the 10-minute default awards five extra XP once',async({page})=>{
 await installClock(page,new Date(2026,11,8,12));
 await importDeck(page);
 await goalButton(page).click();
 await expect(goalDialog(page)).toBeVisible();
 await expect(goalDialog(page).getByRole('radio')).toHaveCount(4);
 for(const choice of ['10 分钟','30 分钟','1 小时','2 小时'])await expect(goalOption(page,choice)).toBeVisible();
 await expect(goalOption(page,'10 分钟')).toBeChecked();
 await expect(goalDialog(page).getByText('每天首次达成目标，额外获得 5 点经验。')).toBeVisible();
 await runClock(page,12,'0:00');
 await page.keyboard.press('Escape');
 await expect(goalDialog(page)).toHaveCount(0);

 await runLongClock(page,599,'9:59');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV2，9 经验');
 await runClock(page,1,'10:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV3，15 经验');
 await page.reload();
 await expect(practiceTimer(page)).toHaveText('今日练习 10:00');
 await goalButton(page).focus();
 await page.keyboard.press('Enter');
 await expect(goalOption(page,'10 分钟')).toBeChecked();
 await expect(goalDialog(page).getByRole('progressbar')).toHaveAttribute('value','600');
 await expect(goalDialog(page).getByRole('status')).toHaveText('今日目标奖励已获得');
 await saveGoal(page,'1 小时');

 await goalButton(page).click();
 await expect(goalOption(page,'1 小时')).toBeChecked();
 await expect(goalDialog(page).getByRole('progressbar')).toHaveAttribute('max','3600');
 await goalOption(page,'2 小时').check();
 await page.keyboard.press('Escape');
 await expect(goalDialog(page)).toHaveCount(0);
 await goalButton(page).click();
 await expect(goalOption(page,'1 小时')).toBeChecked();
 await saveGoal(page,'10 分钟');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV3，15 经验');

 await page.setViewportSize({width:844,height:390});
 await page.clock.runFor(50);
 await page.getByRole('button',{name:'选择照片',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'选择照片'})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog',{name:'选择照片'})).toHaveCount(0);
 await goalButton(page).click();
 await expect(goalOption(page,'10 分钟')).toBeChecked();
});

test('saving a reached goal credits today, and the same goal is eligible again after midnight',async({page,context})=>{
 await installClock(page,new Date(2026,11,8,23,49,55));
 await importDeck(page);
 await goalButton(page).click();
 await saveGoal(page,'30 分钟');
 await runLongClock(page,600,'10:00');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV2，10 经验');
 await goalButton(page).click();
 await saveGoal(page,'10 分钟');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV3，15 经验');

 await runClock(page,5,'0:00');
 const other=await context.newPage();
 await setupPage(other);
 await other.goto(page.url());
 await expect(practiceTimer(other)).toHaveText('今日练习 0:00');

 await goalButton(other).click();
 await expect(goalOption(other,'10 分钟')).toBeChecked();
 await expect(goalDialog(other).getByRole('status')).toHaveCount(0);
 await goalDialog(other).getByRole('button',{name:'关闭'}).click();
 await runLongClock(other,600,'10:00');
 await expect(levelButton(other)).toHaveAccessibleName('等级 LV5，30 经验');
 await expect(levelButton(page)).toHaveAccessibleName('等级 LV5，30 经验');
});
