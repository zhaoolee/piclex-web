import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { parseArchive, sha256 } from '../packages/deck-format/src/archive.mjs';
const root=new URL('../tests/fixtures/demo/',import.meta.url);
const cafe=()=>readFile(new URL('decks/cafe.piclexdeck',root));
const photoID=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
async function syntheticDeck(count, english = 'code'){
 const files={},photos=[];const image=new Uint8Array([255,216,255,0]);
 for(let i=0;i<count;i++){
   const id=photoID(i),imagePath=`p/${i}.jpg`,jsonPath=`p/${i}.json`;
   const meta=strToU8(JSON.stringify({formatVersion:1,id,imagePath,imageByteCount:image.length,imageSHA256:await sha256(image),labels:[{english,chinese:'示例'}]}));
   files[imagePath]=image;files[jsonPath]=meta;photos.push({id,jsonPath,jsonSHA256:await sha256(meta)});
 }
 files['manifest.json']=strToU8(JSON.stringify({formatIdentifier:'com.zhaoolee.piclex.photo-archive',formatVersion:1,photoCount:count,trashCount:0,deckName:'Synthetic',photos}));
 return zipSync(files);
}
test('all shipped examples satisfy archive checks and source protocol hashes',async()=>{
 const source=JSON.parse(await readFile(new URL('source.json',root),'utf8'));
 for(const id of ['cafe','travel','home']){
   const bytes=await readFile(new URL(`decks/${id}.piclexdeck`,root));const d=await parseArchive(bytes);
   assert.equal(d.words.length,6);assert.equal(d.photos.length,1);assert.equal(d.fingerprint,await sha256(bytes));
   assert.equal(d.words[0].focus.visible,true);assert.equal(d.words[0].focus.box.length,4);
   const item=source.decks.find(x=>x.packageURL.endsWith(`/${id}.piclexdeck`));assert.equal(item.packageSHA256,d.fingerprint);assert.equal(item.packageBytes,bytes.length);
 }
});
test('synthetic decks at the shared 1000-photo limit are accepted and larger ones are rejected',async()=>{
 const accepted=await parseArchive(await syntheticDeck(1000));
 assert.equal(accepted.photos.length,1000);assert.equal(accepted.words.length,1000);
 // Isolate the photo-count ceiling from the 2-per-photo archive member budget.
 const oversized=strToU8(JSON.stringify({formatIdentifier:'com.zhaoolee.piclex.photo-archive',formatVersion:1,photoCount:1001,trashCount:0,photos:Array.from({length:1001},(_,i)=>({id:photoID(i),jsonPath:`p/${i}.json`,jsonSHA256:'a'.repeat(64)}))}));
 await assert.rejects(parseArchive(zipSync({'manifest.json':oversized})),/摄影学英语/);
 await assert.rejects(parseArchive(await syntheticDeck(1001)),/解压/);
});
test('archive import preserves accented Latin names and still rejects unrelated scripts', async () => {
 const example = "Schrödinger's cat";
 const accepted = await parseArchive(await syntheticDeck(1, example));
 assert.equal(accepted.words[0].english, example);
 await assert.rejects(parseArchive(await syntheticDeck(1, 'name 名')), /不支持的词条/);
});
test('tampered photo and metadata fail before an import can be committed',async()=>{
 const files=unzipSync(await cafe()), manifest=JSON.parse(strFromU8(files['manifest.json']));
 const path=manifest.photos[0].jsonPath;files[path]=strToU8('{}');await assert.rejects(parseArchive(zipSync(files)),/校验失败/);
 const original=unzipSync(await cafe());const photo=Object.keys(original).find(x=>x.endsWith('.jpg'));original[photo][42]^=1;
 await assert.rejects(parseArchive(zipSync(original)),/校验失败/);
});
test('malformed packages, unsafe paths, excessive expansion, wrong versions and duplicate IDs are rejected',async()=>{
 await assert.rejects(parseArchive(new Uint8Array([1,2,3])));
 await assert.rejects(parseArchive(zipSync({'../secret':strToU8('x')})));
 await assert.rejects(parseArchive(zipSync({'manifest.json':new Uint8Array(9*1024*1024)})),/解压/);
 for(const mutate of [m=>m.formatVersion=2,m=>{m.photos.push(m.photos[0]);m.photoCount++},m=>m.trashCount=1,m=>m.photos[0]=null]){
   const files=unzipSync(await cafe());const m=JSON.parse(strFromU8(files['manifest.json']));mutate(m);files['manifest.json']=strToU8(JSON.stringify(m));await assert.rejects(parseArchive(zipSync(files)));
 }
});
