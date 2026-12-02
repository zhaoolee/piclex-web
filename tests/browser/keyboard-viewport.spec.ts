import {test,expect,type Page,type Locator} from '@playwright/test';
import path from 'node:path';
import {isolatePracticeAudio} from './helpers/silent-practice';
test.beforeEach(async ({page})=>isolatePracticeAudio(page));
async function keyboardIsUncovered(page:Page){
 const keyboard=page.getByRole('region',{name:'虚拟键盘'});
 await expect(keyboard).toBeVisible();
 await expect.poll(()=>keyboard.locator('button').evaluateAll(keys=>keys.every(key=>{
  const box=key.getBoundingClientRect(),bar=document.querySelector('.app-tabs')!.getBoundingClientRect();
  return box.top>=0&&box.bottom<=bar.top&&box.bottom<=visualViewport!.height&&key.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
 }))).toBe(true);
 expect(await page.locator('.native-practice').evaluate(n=>n.scrollHeight-n.clientHeight)).toBeLessThanOrEqual(1);
}
test('every keyboard row stays clickable with browser chrome, short screens and mode changes',async({page},info)=>{
 test.setTimeout(90000);
 await page.goto('/piclex-web/#/decks');await expect(page.getByRole('button',{name:'导入自己的卡组'})).toBeEnabled();
 await page.getByLabel('选择照片卡组文件').setInputFiles(path.resolve('tests/fixtures/demo/decks/cafe.piclexdeck'));
 const activate=async(key:Locator)=>info.project.use.hasTouch?key.tap():key.click();
 // These are usable page heights, after the phone browser has taken its bars.
 for(const size of [{width:390,height:668},{width:393,height:640},{width:320,height:568},{width:390,height:430},{width:844,height:390},{width:390,height:844}]){
  await page.setViewportSize(size);await page.getByRole('tab',{name:'拼单词',exact:true}).click();
  await keyboardIsUncovered(page);
  const spelling=page.getByRole('textbox',{name:'输入英文',exact:true});await spelling.click();
  await expect(spelling).toHaveAttribute('readonly','');await expect(spelling).toHaveAttribute('inputmode','none');
  const keyboard=page.getByRole('region',{name:'虚拟键盘'});
  await activate(keyboard.getByRole('button',{name:'按键 Z',exact:true}));await expect(spelling).toHaveValue('z');
  await keyboardIsUncovered(page);await expect(page.locator('.native-answer').getByRole('button',{name:'退格',exact:true})).toHaveCount(0);await activate(keyboard.getByRole('button',{name:'退格',exact:true}));await expect(spelling).toHaveValue('');
  if(size.height===668)await page.screenshot({path:info.outputPath('spelling-browser-chrome.png')});
  await page.getByRole('tab',{name:'练听力',exact:true}).click();await page.getByLabel('句子练习模式',{exact:true}).selectOption('free');
  await expect(page.getByLabel('听写难度')).toHaveCount(0);
  await keyboardIsUncovered(page);
  const fields=page.locator('.guided-input input');
  for(const field of await fields.all()){await expect(field).toHaveAttribute('readonly','');await expect(field).toHaveAttribute('inputmode','none');}
  const first=fields.first();await first.click();await first.press('ControlOrMeta+a');
  // A complete lower keyboard row must work without scrolling the page to it.
  await activate(keyboard.getByRole('button',{name:'按键 Z',exact:true}));await expect(first).toHaveValue('z');
  await first.focus();await first.press('End');await activate(keyboard.getByRole('button',{name:'退格',exact:true}));await expect(first).toHaveValue('');
  await keyboardIsUncovered(page);
  if(size.height===668)await page.screenshot({path:info.outputPath('dictation-browser-chrome.png')});
  for(const mode of ['chunks','listening']){await page.getByLabel('句子练习模式',{exact:true}).selectOption(mode);await expect(keyboard).toHaveCount(0);}
 }
});
test('legacy hard links open guided dictation with hardware editing and English paste while remaining keyboard protected',async({page})=>{
 await page.goto('/piclex-web/#/decks');await expect(page.getByRole('button',{name:'导入自己的卡组'})).toBeEnabled();
 await page.getByLabel('选择照片卡组文件').setInputFiles(path.resolve('tests/fixtures/demo/decks/cafe.piclexdeck'));
 await page.getByRole('tab',{name:'练听力',exact:true}).click();await page.getByLabel('句子练习模式').selectOption('free');
 await page.evaluate(()=>{const [base,query]=location.hash.split('?'),parameters=new URLSearchParams(query||'');parameters.set('difficulty','hard');location.hash=base+'?'+parameters;});
 await expect(page.locator('.guided-input')).toBeVisible();await expect(page.getByRole('textbox',{name:'听写句子',exact:true})).toHaveCount(0);
 const fields=page.locator('.guided-input input'),field=fields.nth(1);
 await field.pressSequentially('hello');await expect(field).toHaveValue('hello');await field.press('ArrowLeft');await field.press('Backspace');await expect(field).toHaveValue('helo');expect(await field.evaluate((node:HTMLInputElement)=>node.selectionStart)).toBe(3);
 await field.press('ControlOrMeta+a');await field.evaluate(node=>{const data=new DataTransfer();data.setData('text/plain','hello world');node.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});
 await expect(fields.nth(1)).toHaveValue('hello');await expect(fields.nth(2)).toHaveValue('world');await expect(field).toHaveAttribute('readonly','');
 await page.reload();await expect(fields.nth(1)).toHaveValue('hello');await expect(fields.nth(2)).toHaveValue('world');await expect(field).toHaveAttribute('inputmode','none');await keyboardIsUncovered(page);
});

test('landscape shows the complete photo above the keyboard', async ({page}, info) => {
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
 await page.setViewportSize({width:844,height:390});
 await page.goto('/piclex-web/#/decks');
 await expect(page.getByRole('button',{name:'导入自己的卡组'})).toBeEnabled();
 await page.getByLabel('选择照片卡组文件').setInputFiles(path.resolve('tests/fixtures/demo/decks/cafe.piclexdeck'));

 const image=page.locator('.photo-browse .focus-image');
 const body=page.locator('.native-body');
 const keyboard=page.getByRole('region',{name:'虚拟键盘'});
 const fullPhotoAboveKeyboard=()=>image.evaluate((photo:HTMLImageElement)=>{
  const pane=photo.closest('.native-body')!.getBoundingClientRect();
  const keys=document.querySelector('.virtual-keyboard')!.getBoundingClientRect();
  const rect=photo.getBoundingClientRect();
  return photo.naturalWidth>0 && rect.height>=24 &&
    Math.abs(rect.width/rect.height-photo.naturalWidth/photo.naturalHeight)<.02 &&
    rect.left>=pane.left-.5 && rect.right<=pane.right+.5 &&
    rect.top>=pane.top-.5 && rect.bottom<=pane.bottom+.5 && rect.bottom<keys.top;
 });

 await expect.poll(fullPhotoAboveKeyboard).toBe(true);
 const toast=page.getByRole('button',{name:'关闭提示',exact:true});
 if(await toast.isVisible())await toast.click();
 await keyboardIsUncovered(page);
 await page.getByRole('tab',{name:'练听力',exact:true}).click();
 await page.getByLabel('句子练习模式',{exact:true}).selectOption('free');
 const field=page.locator('.guided-input input').first();
 if(!info.project.use.hasTouch)await expect(field).toBeFocused();
 await expect.poll(fullPhotoAboveKeyboard).toBe(true);
 await keyboardIsUncovered(page);
 await page.screenshot({path:info.outputPath('landscape-free-dictation.png'),fullPage:true});

 const z=keyboard.getByRole('button',{name:'按键 Z',exact:true});
 await (info.project.use.hasTouch?z.tap():z.click());
 await expect(field).toHaveValue('z');
 await expect.poll(()=>body.evaluate(pane=>pane.scrollTop)).toBeGreaterThan(0);
 await keyboardIsUncovered(page);

 await page.setViewportSize({width:390,height:844});
 await expect.poll(()=>image.evaluate(photo=>photo.getBoundingClientRect().height)).toBeGreaterThan(100);
 await page.setViewportSize({width:844,height:390});
 await expect.poll(fullPhotoAboveKeyboard).toBe(true);
 await page.reload();
 await expect.poll(fullPhotoAboveKeyboard).toBe(true);
});
