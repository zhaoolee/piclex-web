import {levelProgress,settleCredit} from './experience.mjs';
const databaseName='piclex-web-experience-v1';
let channel;
function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open(databaseName,1);r.onupgradeneeded=()=>{r.result.createObjectStore('events',{keyPath:'id'});r.result.createObjectStore('meta');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('经验记录暂时无法保存，请检查浏览器存储空间。'));r.onblocked=()=>reject(Error('请关闭其他页面后重试。'));});}
export async function experienceReport(){const db=await database();try{return await new Promise((resolve,reject)=>{const t=db.transaction('meta','readonly'),r=t.objectStore('meta').get('account');t.oncomplete=()=>resolve({...levelProgress(r.result?.total||0),statistics:r.result?.statistics||{},milestones:r.result?.milestones||[]});t.onerror=t.onabort=()=>reject(Error('经验记录无法读取。'));});}finally{db.close();}}

const newAccount=()=>({total:0,statistics:{},milestones:[]});
function creditAccount(account,category,delta,at){
 const oldLevel=levelProgress(account.total).level;
 account.total+=delta;
 account.statistics[category]=(account.statistics[category]||0)+Math.abs(delta);
 const newLevel=levelProgress(account.total).level;
 for(let level=oldLevel+1;level<=newLevel;level++){
  if(!account.milestones.some(m=>m.level===level))account.milestones.push({level,at});
 }
}
function notifyExperience(){
 window.dispatchEvent(new Event('piclex-experience'));
 channel??=typeof BroadcastChannel!=='undefined'?new BroadcastChannel(databaseName):null;
 channel?.postMessage('changed');
}
export async function transactExperience(event){
 const db=await database();let result;
 try{
  result=await new Promise((resolve,reject)=>{
   const t=db.transaction(['events','meta'],'readwrite'),events=t.objectStore('events'),meta=t.objectStore('meta');
   const current=meta.get('account');
   current.onsuccess=()=>{
    const account=current.result||newAccount(),old=events.get(event.id);
    old.onsuccess=()=>{
     const outcome=settleCredit(account.total,event,old.result);
     if(outcome.status==='accepted'&&outcome.delta){
      const at=Date.now(),category=event.kind==='laboratory'?(outcome.delta<0?'gameSpent':'gameEarned'):event.kind;
      creditAccount(account,category,outcome.delta,at);
      events.put({...event,credit:outcome.credit,at});
      meta.put(account,'account');
     }
     result={...outcome,snapshot:{...levelProgress(account.total),statistics:account.statistics,milestones:account.milestones}};
    };
   };
   t.oncomplete=()=>resolve(result);
   t.onerror=t.onabort=()=>reject(Error('经验未能保存，原记录已保留。'));
  });
 }finally{db.close();}
 if(result.status==='accepted'&&result.delta)notifyExperience();
 return result;
}

function localDayKey(time){
 const date=new Date(time);
 return `practice-time:${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}`;
}
function addPracticeInterval(intervals,start,end){
 // Grace periods can overlap when two practice tabs exchange focus.
 const merged=[];
 for(const [from,to] of intervals){
  if(to<start){merged.push([from,to]);continue;}
  if(end<from){merged.push([start,end]);start=from;end=to;continue;}
  start=Math.min(start,from);
  end=Math.max(end,to);
 }
 merged.push([start,end]);
 return merged;
}

export const practiceGoalBonus=5;
export const practiceGoalOptions=Object.freeze([10,30,60,120]);
export const defaultPracticeGoal=practiceGoalOptions[0];
const minuteMs=60_000;
const practiceGoalKey='practice-goal-minutes';

export function recordPracticeTime(start,end){
 return updatePracticeTime(start,end);
}

export function setPracticeGoal(minutes){
 if(!practiceGoalOptions.includes(minutes)){
  return Promise.reject(Error('请选择一个每日练习目标。'));
 }
 const now=Date.now();
 return updatePracticeTime(now,now,minutes);
}

// Save the goal, covered time, and the XP they earn in the same transaction.
async function updatePracticeTime(start,end,nextGoalMinutes){
 const today=localDayKey(end),windows=[];
 for(let from=start;from<end;){
  const midnight=new Date(from);
  midnight.setHours(24,0,0,0);
  const to=Math.min(end,midnight.getTime());
  windows.push({key:localDayKey(from),from,to});
  from=to;
 }
 if(windows.at(-1)?.key!==today)windows.push({key:today,from:end,to:end});
 const db=await database();
 const result={elapsed:0,earned:0,goalMinutes:defaultPracticeGoal,goalRewarded:false};
 const changingGoal=nextGoalMinutes!==undefined;
 try{
  await new Promise((resolve,reject)=>{
   const t=db.transaction(['meta','events'],start<end||changingGoal?'readwrite':'readonly');
   const meta=t.objectStore('meta'),events=t.objectStore('events'),credits=[];
   if(changingGoal)meta.put(nextGoalMinutes,practiceGoalKey);
   const goal=meta.get(practiceGoalKey);
   goal.onsuccess=()=>{
    if(practiceGoalOptions.includes(goal.result))result.goalMinutes=goal.result;
    for(const {key,from,to} of windows){
     const request=meta.get(key);
     request.onsuccess=()=>{
      const previous=request.result||{intervals:[],elapsed:0};
      let intervals=previous.intervals,duration=previous.elapsed;
      if(from<to){
       intervals=addPracticeInterval(intervals,from,to);
       duration=intervals.reduce((sum,[begin,finish])=>sum+finish-begin,0);
       for(let minute=Math.floor(previous.elapsed/minuteMs)+1;minute<=Math.floor(duration/minuteMs);minute++){
        credits.push({id:`${key}:${minute}`,kind:'practiceTime',credit:1,at:to});
       }
      }
      // Persist the claim with the day's intervals so editing the target or
      // completing it in another tab cannot issue another bonus.
      const awardGoal=(from<to||changingGoal)&&!previous.goalRewarded&&
       duration>=result.goalMinutes*minuteMs;
      const goalRewarded=Boolean(previous.goalRewarded)||awardGoal;
      if(awardGoal)credits.push({id:`${key}:goal`,kind:'practiceGoal',credit:practiceGoalBonus,at:to});
      if(duration>previous.elapsed||awardGoal)meta.put({intervals,elapsed:duration,goalRewarded},key);
      if(key===today){
       result.elapsed=duration;
       result.goalRewarded=goalRewarded;
      }
      if(key===windows.at(-1).key&&credits.length){
       const current=meta.get('account');
       current.onsuccess=()=>{
        const account=current.result||newAccount();
        for(const credit of credits){
         events.add(credit);
         creditAccount(account,credit.kind,credit.credit,credit.at);
         result.earned+=credit.credit;
        }
        meta.put(account,'account');
       };
      }
     };
    }
   };
   t.oncomplete=resolve;
   t.onerror=t.onabort=()=>reject(Error('练习时间暂时无法保存。'));
  });
 }finally{db.close();}
 if(result.earned)notifyExperience();
 return result;
}

export function subscribeExperience(callback){const update=()=>{experienceReport().then(callback).catch(()=>{});};window.addEventListener('piclex-experience',update);window.addEventListener('focus',update);const c=typeof BroadcastChannel!=='undefined'?new BroadcastChannel(databaseName):null;if(c)c.onmessage=update;update();return()=>{c?.close();window.removeEventListener('piclex-experience',update);window.removeEventListener('focus',update);};}
export function publicExperienceBridge({scope,onChange}){let snapshot=scope.PICLEX_USER_LEVEL||levelProgress(0);subscribeExperience(next=>{snapshot=next;onChange(next);});return {get snapshot(){return snapshot;},canSpend(cost){return Number.isSafeInteger(cost)&&cost>0&&snapshot.total>=cost;},async transact(event){try{const result=await transactExperience({...event,id:'lab:'+event.id,kind:'laboratory'});snapshot=result.snapshot;onChange(snapshot);return result;}catch{return {status:'failed',snapshot};}},acknowledge(){}};}

/** Backup adapter: event IDs are preserved so restoring twice cannot award twice. */
export async function experienceEvents(){const db=await database();try{return await new Promise((resolve,reject)=>{const t=db.transaction('events','readonly'),r=t.objectStore('events').getAll();t.oncomplete=()=>resolve(r.result);t.onerror=t.onabort=()=>reject(Error('经验记录读取失败。'));});}finally{db.close();}}
export async function mergeBackupExperience(incoming){const db=await database();try{await new Promise((resolve,reject)=>{const t=db.transaction(['events','meta'],'readwrite'),store=t.objectStore('events'),meta=t.objectStore('meta'),r=store.getAll(),account=meta.get('account');account.onsuccess=()=>{const rows=new Map(r.result.map(e=>[e.id,e]));for(const e of incoming){const old=rows.get(e.id);if(!old||(old.kind==='reading'&&e.kind==='reading'&&e.credit>old.credit)){rows.set(e.id,e);store.put(e);}}let total=0;const statistics={},milestones=account.result?.milestones||[];for(const e of [...rows.values()].filter(e=>e.at<=Date.now()).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))){const previous=levelProgress(total).level;total=Math.max(0,total+e.credit);const category=e.kind==='laboratory'?(e.credit<0?'gameSpent':'gameEarned'):e.kind;statistics[category]=(statistics[category]||0)+Math.abs(e.credit);for(let n=previous+1;n<=levelProgress(total).level;n++)if(!milestones.some(m=>m.level===n))milestones.push({level:n,at:e.at});}meta.put({total,statistics,milestones},'account');};t.oncomplete=resolve;t.onerror=t.onabort=()=>reject(Error('经验恢复未能保存，可安全重试。'));});}finally{db.close();}globalThis.dispatchEvent(new Event('piclex-experience'));}
