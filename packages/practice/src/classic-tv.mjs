// The published combined V13 listed 51 Big Bang Theory cards before Friends.
export const combinedTVDeckID='3c2eaf10-f893-4de8-8e77-ee709cb1c800';
export const bigBangDeckID='832401ae-3629-5cd5-a83e-cdb64e13dd65';
export const friendsDeckID='a13a7875-da4c-5aad-a45c-76357e92dee3';
export const brokeGirlsDeckID='3bb68f79-98ce-4932-982f-f76784fb359d';

const bigBangPhotos=new Set([
 "9e1867f2-a19b-43d2-814e-f6afffd1fb7a",
 "3999f42c-a0b5-49c4-9003-67d75f9236ad",
 "96d3065b-05b0-4bf2-ab08-9b5c55fd7ae0",
 "b865c319-f71a-4616-98d0-997aed0fee5c",
 "8efb602d-d4b5-4c69-9bc7-e9a5f88c407f",
 "28850d9c-d72b-4b41-a25c-4ff35dac5ffc",
 "cc7f1e39-56d5-43f9-a342-e23a99821d3d",
 "99076c20-d525-458b-ae67-fd2ff3d2f686",
 "2abdd092-18a5-4fde-ac9b-fb9e866ef93f",
 "a36030dc-35c8-49f4-9ea3-166706518099",
 "3b8c901e-7c7b-4fb1-8f12-97bed6fa3f6c",
 "11780dc3-8be4-4b54-9adc-6bff85e67ec1",
 "9c14a623-805a-4e71-afc3-e437832a6718",
 "153392b2-db5c-422e-8fe7-b5dc22de7148",
 "70966a3a-5ed5-4848-94fe-7e453779cb06",
 "79d44169-d772-4ca2-ba17-65258af97f5e",
 "02a6b65f-479e-4416-b82a-0b8ef9af7697",
 "b5a4cccd-9655-495b-9540-26934ad269a9",
 "3f3ab629-8e35-4ae6-a83a-17348aa7cce1",
 "06b2fd87-b054-423d-98dd-041ad26d0e7d",
 "adc8c65f-2fad-48db-88ba-3ae2a942114f",
 "389649aa-1613-4295-8487-afd4237b3423",
 "417696b8-cdb8-478f-90a9-fe549ca7eede",
 "5e2a7077-ae25-4f83-8b7f-d5bce5d72991",
 "47973243-a0aa-4600-ac60-ccadc1ad2e6f",
 "9be7fc80-aac0-4b44-994e-77156788baa8",
 "74a6930f-9f1e-49e4-9be1-cf450383769c",
 "e50ee2b5-6eb3-4de3-b57d-9938c2e097a6",
 "7dd118c0-49d7-40ca-b494-ac530c0fbe58",
 "99a4a4ff-0148-4fea-92e3-fcfb28efd921",
 "f87b4a4c-9c32-4c83-810c-61931ebfd749",
 "98403c6c-8526-42ef-ba89-cc5926ec4979",
 "320db341-7d41-48ba-b4e7-751282ca876e",
 "28293cdd-f02c-4b69-9ef3-ed56776bfcb1",
 "da143a27-cc84-4ac8-b1d6-c1fac36144f6",
 "ce2efe2b-3b8f-482f-b889-f4fe4d504ee4",
 "debb43fe-845b-4c8c-968c-352e470bbcc6",
 "baab4baa-b53a-42f8-8005-dad5bab2af4b",
 "54351762-e3a5-462a-9317-d0dafc91d215",
 "6bbe4033-c13e-4b22-8772-b205b978ecfa",
 "a9816687-3ae9-435d-b9bc-7881a4861577",
 "a70c7d5a-ea3c-46e9-981e-66dcda08db30",
 "6f8a3884-9108-456b-99ac-1e8ef036d51e",
 "2de5b76d-9ad1-42ab-a63f-992dbd371c8d",
 "ac3d5b6f-a7d5-4375-9607-42a238ce86b9",
 "db09fd1c-1953-4298-9113-1c3b3e44645a",
 "0830a15c-d267-451d-8123-a55f3b425ca6",
 "4ddd83ea-2501-4e2b-ba91-e736b8cefdc1",
 "9b35933b-ba1f-48e8-b0d9-d615b93ed5ef",
 "ffd699d9-4f3e-4290-9e2b-9f80ab900eb1",
 "3b8e90db-2225-4889-9c3b-0b1dc3b75ea7"
]);
const bigBangCardCount=bigBangPhotos.size;
const combinedFingerprint='8484660ba4dbd7bdc174c3392203412bed0858276b58e9cd5412353c953ca15e';
const splitProgress={
 [bigBangDeckID]:{fingerprint:'faf673395d7352c9a9f07139ddab88e41713d0367e1b1723ecb8b3dfeadf03fc',wordOffset:0,promptOffset:0,promptCount:51},
 [friendsDeckID]:{fingerprint:'d90408e63979a15c9336b474a1bd6459008f73dca6b4a0c8af83f23522ed2e83',wordOffset:108,promptOffset:51,promptCount:709},
};

export function splitTVLearningHash(hash){
 if(typeof hash!=='string')return hash;
 const combined='#/deck/'+combinedTVDeckID;
 if(hash!==combined&&!hash.startsWith(combined+'?'))return hash;
 const params=new URLSearchParams(hash.slice(combined.length+1));
 const value=params.get('photo');
 const position=value&&/^[1-9]\d{0,2}$/.test(value)?Number(value):0;
 const photo=position<=760?position:0;
 const wordID=(params.get('word')||'').split(':')[0];
 const isBigBang=photo?photo<=bigBangCardCount:bigBangPhotos.has(wordID);
 if(photo&&!isBigBang)params.set('photo',String(photo-bigBangCardCount));
 const query=params.toString();
 return '#/deck/'+(isBigBang?bigBangDeckID:friendsDeckID)+(query?'?'+query:'');
}

export function readCombinedTVStudy(deck,read){
 const range=splitProgress[deck.id];
 if(!range||range.fingerprint!==deck.fingerprint)return null;
 const saved=read('piclex-web.study.v2.'+combinedFingerprint);
 if(saved?.version!==2||saved.fingerprint!==combinedFingerprint)return null;
 const localIndex=(index,start,length)=>Number.isInteger(index)&&index>=start&&index<start+length?index-start:null;
 const sentenceIndex=localIndex(saved.sentenceIndex,range.promptOffset,range.promptCount);
 return {...saved,fingerprint:deck.fingerprint,
  index:localIndex(saved.index,range.wordOffset,deck.words.length)??0,
  sentenceIndex:sentenceIndex??0,sentenceFinished:sentenceIndex!==null&&saved.sentenceFinished===true};
}
