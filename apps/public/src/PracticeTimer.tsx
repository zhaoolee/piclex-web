import {useCallback,useId,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {defaultPracticeGoal,practiceGoalBonus,practiceGoalOptions,recordPracticeTime,setPracticeGoal} from '../../../packages/practice/src/experience-store.mjs';
import {emitExperience} from '../../../packages/learning-ui/src/experience-effects';
import Dialog from './Dialog';

const maximumTickGapMs=10_000;
type TimerStatus={seconds:number|null;goalMinutes:number;goalRewarded:boolean};

function formatTime(seconds:number|null){
 return seconds===null?'–:––':`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}

function formatGoal(minutes:number){
 return minutes<60?`${minutes} 分钟`:`${minutes/60} 小时`;
}

function PracticeGoalDialog({status,close,save}:{status:TimerStatus;close:()=>void;save:(minutes:number)=>Promise<void>}){
 const [selection,setSelection]=useState<number|null>(null);
 const minutes=selection??status.goalMinutes;
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  setError('');
  setSaving(true);
  try{
   await save(minutes);
   close();
  }catch{
   setError('目标暂时无法保存，请重试。');
   setSaving(false);
  }
 }
 return <Dialog title="每日练习目标" close={close}>
  <form className="practice-goal-form" onSubmit={submit}>
   <div className="practice-goal-progress">
    <span>今日进度</span>
    <strong>{formatTime(status.seconds)} / {formatGoal(status.goalMinutes)}</strong>
   </div>
   <progress aria-label="每日练习目标进度" max={status.goalMinutes*60} value={Math.min(status.seconds??0,status.goalMinutes*60)}/>
   <p>每天首次达成目标，额外获得 {practiceGoalBonus} 点经验。</p>
   {status.goalRewarded&&<p className="practice-goal-earned" role="status">今日目标奖励已获得</p>}
   <fieldset className="practice-goal-options">
    <legend>目标时长</legend>
    <div>
     {practiceGoalOptions.map(option=><label key={option}>
      <input type="radio" name="practice-goal" value={option} checked={minutes===option} onChange={()=>setSelection(option)}/>
      <span>{formatGoal(option)}</span>
     </label>)}
    </div>
   </fieldset>
   {error&&<p role="alert">{error}</p>}
   <button className="native-primary" disabled={saving}>保存目标</button>
  </form>
 </Dialog>;
}

export function PracticeTimer({enabled,goalOpen,openGoal,closeGoal}:{enabled:boolean;goalOpen:boolean;openGoal:()=>void;closeGoal:()=>void}){
 const timer=useRef<HTMLButtonElement>(null),timeID=useId();
 const [status,setStatus]=useState<TimerStatus>({seconds:null,goalMinutes:defaultPracticeGoal,goalRewarded:false});
 const showReport=useCallback(({elapsed,earned,goalMinutes,goalRewarded}:Awaited<ReturnType<typeof recordPracticeTime>>)=>{
  const seconds=Math.floor(elapsed/1000);
  setStatus(previous=>previous.seconds===seconds&&previous.goalMinutes===goalMinutes&&previous.goalRewarded===goalRewarded?
   previous:{seconds,goalMinutes,goalRewarded});
  if(earned&&timer.current){
   emitExperience([timer.current.getBoundingClientRect()],false,false,'animals');
  }
 },[]);

 useLayoutEffect(()=>{
  let mounted=true,pageShowing=true;
  let lastTick:number|null=null;
  let interval:number|undefined,dayRefresh:number|undefined;

  function canCount(){
   return enabled&&pageShowing&&!document.hidden&&document.hasFocus();
  }
  function save(end:number){
   // A suspended browser can miss ticks while it still reports having focus.
   const start=lastTick!==null&&end>=lastTick&&end-lastTick<=maximumTickGapMs?lastTick:end;
   if(lastTick!==null)lastTick=end;
   void recordPracticeTime(start,end).then(report=>{
    if(mounted)showReport(report);
   }).catch(()=>{if(mounted)setStatus(previous=>({...previous,seconds:null}));});
  }
  function tick(){
   if(canCount())save(Date.now());
   else stop();
  }
  function stop(){
   window.clearInterval(interval);
   interval=undefined;
   lastTick=null;
  }
  function pause(){
   if(lastTick!==null)save(Date.now());
   stop();
  }
  function resume(){
   if(!canCount())return;
   // Reset the start time even if the browser missed its previous blur event.
   stop();
   lastTick=Date.now();
   interval=window.setInterval(tick,1000);
  }
  function visibility(){
   if(document.hidden)pause();
   else{
    refreshDay();
    resume();
   }
  }
  function leave(){
   pageShowing=false;
   pause();
  }
  function refreshDay(){
   window.clearTimeout(dayRefresh);
   const now=Date.now(),midnight=new Date(now);
   if(!canCount())stop();
   save(now);
   midnight.setHours(24,0,0,0);
   dayRefresh=window.setTimeout(refreshDay,midnight.getTime()-now);
  }
  function show(){
   pageShowing=true;
   refreshDay();
   resume();
  }
  show();
  window.addEventListener('blur',pause);
  window.addEventListener('focus',resume);
  window.addEventListener('pagehide',leave);
  window.addEventListener('pageshow',show);
  document.addEventListener('visibilitychange',visibility);
  document.addEventListener('freeze',leave);
  document.addEventListener('resume',show);
  return ()=>{
   mounted=false;
   window.clearTimeout(dayRefresh);
   pause();
   window.removeEventListener('blur',pause);
   window.removeEventListener('focus',resume);
   window.removeEventListener('pagehide',leave);
   window.removeEventListener('pageshow',show);
   document.removeEventListener('visibilitychange',visibility);
   document.removeEventListener('freeze',leave);
   document.removeEventListener('resume',show);
  };
 },[enabled,showReport]);

 return <>
  <button type="button" className="practice-timer" ref={timer} aria-label="设置每日练习目标" aria-describedby={timeID} aria-haspopup="dialog" aria-expanded={goalOpen} onClick={openGoal}>
   <span role="timer" aria-label="今日练习时长"><span aria-hidden="true">今日练习</span> <span id={timeID}>{formatTime(status.seconds)}</span></span>
  </button>
  {goalOpen&&createPortal(<PracticeGoalDialog status={status} close={closeGoal} save={async minutes=>showReport(await setPracticeGoal(minutes))}/>,document.body)}
 </>;
}
