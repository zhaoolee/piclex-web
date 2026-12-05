import {selectedSpeechVoice} from './speech-voice';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {AudioClip} from './NativePractice';
import {createPlaybackProgress} from './playback-progress';
import {createSpeechProgress} from './speech-progress.mjs';
type PlayRequest={texts:string[];rate:number;onEnd?:()=>void;offset:number;clip?:AudioClip;startFraction:number;intent?:'automatic'|'replay'};
type PreparedClip={clip:AudioClip;player:HTMLAudioElement;blobURL:string};
type PreloadedClip={controller:AbortController;blob?:Blob;ready?:Promise<void>};
const networkStartupTimeout=12000;
const recordingPreloadGrace=600;
const speechStopTimeout=120;
const clipSource=(path:string)=>new URL(import.meta.env.BASE_URL+path,location.href).href;
const policyError=(error:unknown)=>error instanceof DOMException?error.name==='NotAllowedError':(error as {name?:string})?.name==='NotAllowedError';
export function useSpeech(notify:(s:string)=>void){
 const generation=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),media=useRef<HTMLAudioElement|null>(null);
 const prepared=useRef<PreparedClip|null>(null),preloaded=useRef(new Map<AudioClip,PreloadedClip>());
 const speechPending=useRef<SpeechSynthesisUtterance|null>(null),speechHasStarted=useRef(false);
 const speechStopping=useRef<Promise<void>|null>(null);
 const blockedRequest=useRef<PlayRequest|null>(null),retrying=useRef(false),gestureRetry=useRef(false),confirmed=useRef(false);
 const startupTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const [playing,setPlaying]=useState(false),[preparation,setPreparation]=useState<'play'|'replay'|null>(null),[position,setPosition]=useState(-1),[blocked,setBlocked]=useState(false);
 const mediaClock=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
 const speechClock=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
 const [error,setError]=useState('');
 const [progress]=useState(createPlaybackProgress);
 // Capture the media clock synchronously; timeupdate may lag a quick pause, sheet or rate change.
 const readProgress=useCallback(()=>{const player=media.current;return player&&Number.isFinite(player.duration)&&player.duration>0?Math.min(1,Math.max(0,player.currentTime/player.duration)):progress.getSnapshot().value;},[progress]);
 const clearMedia=useCallback(()=>{
  clearInterval(mediaClock.current);mediaClock.current=undefined;
  const current=media.current;media.current=null;
  if(current){current.onended=null;current.onerror=null;current.ontimeupdate=null;current.onplaying=null;current.onwaiting=null;current.onstalled=null;current.onloadedmetadata=null;current.pause();}
 },[]);
 const discardClip=useCallback(()=>{
  const saved=prepared.current;if(!saved)return;
  clearMedia();prepared.current=null;
  saved.player.removeAttribute('src');saved.player.load();
  if(saved.blobURL)URL.revokeObjectURL(saved.blobURL);
 },[clearMedia]);
 const preloadClips=useCallback((clips:readonly (AudioClip|undefined)[])=>{
  const cache=preloaded.current;
  const wanted=document.hidden?new Set():new Set(clips);
  for(const [clip,entry] of cache){
   if(wanted.has(clip))continue;
   entry.controller.abort();
   cache.delete(clip);
  }
  clips.forEach((clip,index)=>{
   if(!clip?.path||clip.dataBase64||!wanted.has(clip)||cache.has(clip))return;
   const entry:PreloadedClip={controller:new AbortController()};
   cache.set(clip,entry);
   // Use the downloaded Blob during playback so the browser does not have
   // to make a separate media range request after a successful preload.
   const timeout=setTimeout(()=>entry.controller.abort(),networkStartupTimeout);
   entry.ready=fetch(clipSource(clip.path),{signal:entry.controller.signal,priority:index===0?'auto':'low'}).then(async response=>{
    if(!response.ok)throw new Error('Recording download failed');
    const blob=await response.blob();
    if(cache.get(clip)!==entry)return;
    if(blob.size===clip.byteCount)entry.blob=blob;
    else cache.delete(clip);
   }).catch(()=>{if(cache.get(clip)===entry)cache.delete(clip);}).finally(()=>clearTimeout(timeout));
  });
 },[]);
 const cancelPlayback=useCallback((waitForSpeech=false)=>{
  // Invalidate callbacks before cancel(): a late onstart/onend must not revive
  // a request that was blocked or replaced.
  generation.current++;clearTimeout(startupTimer.current);clearTimeout(timer.current);clearInterval(speechClock.current);speechClock.current=undefined;clearMedia();
  const utterance=speechPending.current;
  if(!utterance)return;
  speechPending.current=null;
  if(waitForSpeech&&speechHasStarted.current){
   // Keep the next replay out of the engine until it acknowledges the stop.
   // Some engines omit the callback. First-time speech stays in the gesture.
   const stopped=new Promise<void>(resolve=>{
    const timeout=setTimeout(resolve,speechStopTimeout);
    const settle=()=>{clearTimeout(timeout);resolve();};
    utterance.onend=utterance.onerror=settle;
   });
   speechStopping.current=stopped;
   void stopped.then(()=>{if(speechStopping.current===stopped)speechStopping.current=null;});
  }
  window.speechSynthesis?.cancel();
 },[clearMedia]);
 const finish=useCallback(()=>{
  cancelPlayback();blockedRequest.current=null;retrying.current=false;
  setPlaying(false);setPreparation(null);setPosition(-1);progress.update(0);
  // Blocked is a permission status, so an explicit stop keeps the icon while
  // discarding the now-stale request. The next gesture retries current content.
 },[cancelPlayback,progress]);
 const stopPlayback=useCallback(()=>{finish();discardClip();},[finish,discardClip]);
 const stop=stopPlayback;
 const start=useCallback((next:PlayRequest)=>{
  const waitForSpeech=next.intent==='replay'&&!next.clip;
  cancelPlayback(waitForSpeech);
  setError('');const id=generation.current,queue=next.texts.filter(text=>text.trim());
  const automatic=next.intent==='automatic',pendingState=next.intent==='replay'?'replay':'play';
  blockedRequest.current=next;retrying.current=true;gestureRetry.current=automatic;
  if(!confirmed.current)setBlocked(true);
  setPlaying(false);setPreparation(queue.length?pendingState:null);setPosition(-1);progress.update(0);
  const valid=()=>id===generation.current&&!document.hidden;
  // Queue progress is weighted by text length. Original audio uses its media
  // clock; Web Speech interpolates its estimated position between real events.
  const total=queue.reduce((sum,text)=>sum+text.length,0);
  const update=(i:number,fraction:number,indeterminate=false,estimated=false,paused=false)=>{
   if(!valid())return;
   const before=queue.slice(0,i).reduce((sum,text)=>sum+text.length,0);
   const value=total?(before+(queue[i]?.length||0)*Math.min(1,Math.max(0,fraction)))/total:0;
   progress.update(Math.max(progress.getSnapshot().value,estimated?Math.min(.99,value):value),indeterminate,paused);
  };
  const fail=(message?:string)=>{if(!valid())return;stop();blockedRequest.current=null;retrying.current=false;setBlocked(!confirmed.current);if(message&&!automatic){setError(message);notify(message);}};
  // Autoplay policy retains only the segment that was actually denied. A clip
  // that already finished must not replay when the following TTS word blocks.
  const block=(i:number)=>{
   if(!valid())return;
   const pending={...next,texts:queue.slice(i),clip:i===0?next.clip:undefined,offset:i===0?next.offset:0,startFraction:i===0?next.startFraction:0};
   cancelPlayback();blockedRequest.current=pending;retrying.current=false;confirmed.current=false;
   setBlocked(true);setPlaying(false);setPreparation(null);setPosition(-1);progress.update(0);
  };
  const nextSegment=(i:number)=>{
   if(!valid())return;
   if(i===queue.length){finish();next.onEnd?.();return;}
   let finished=false;
   const current=()=>valid()&&!finished;
   const started=()=>{if(current()){clearTimeout(startupTimer.current);confirmed.current=true;gestureRetry.current=false;retrying.current=false;blockedRequest.current=null;setBlocked(false);setPreparation(null);setPlaying(true);}};
   const ended=(settle=0)=>{if(!current())return;finished=true;clearTimeout(startupTimer.current);clearInterval(speechClock.current);speechClock.current=undefined;update(i,1);setPosition(-1);timer.current=setTimeout(()=>nextSegment(i+1),i<queue.length-1?180:settle);};
   // Some engines accept speak()/play() without start or error. Preserve a
   // retryable current segment and leave preparation instead of hanging forever.
   const watchStartup=(timeout:number)=>{
    startupTimer.current=setTimeout(()=>{
     if(!current())return;
     block(i);
     if(!automatic){const message='音频未能开始，请点击喇叭重试。';setError(message);notify(message);}
    },timeout);
   };
   // Original audio belongs to this sentence occurrence only; the following word uses TTS.
   if(i===0&&next.clip){
    try{
     // Keep just the latest recording attached so replay can seek in its
     // loaded media instead of rebuilding the source and fetching it again.
     const clip=next.clip,cached=preloaded.current.get(clip);
     if(prepared.current?.clip!==clip||prepared.current.player.error||(cached?.blob&&!prepared.current.blobURL)){
      discardClip();
      // Explicit playback stays in its user gesture. If the preload is still
      // pending, let the media element own the download instead.
      if(cached&&!cached.blob){cached.controller.abort();preloaded.current.delete(clip);}
      let blobURL='';
      if(cached?.blob)blobURL=URL.createObjectURL(cached.blob);
      else if(next.clip.dataBase64){const bytes=Uint8Array.from(atob(next.clip.dataBase64),c=>c.charCodeAt(0));blobURL=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));}
      const source=blobURL||(next.clip.path?clipSource(next.clip.path):'');
      if(!source){fail('这张卡片的原音频暂时无法播放。');return;}
      try{prepared.current={clip:next.clip,player:new Audio(source),blobURL};}
      catch(error){if(blobURL)URL.revokeObjectURL(blobURL);throw error;}
     }
     const player=prepared.current.player;media.current=player;player.playbackRate=next.rate;player.preservesPitch=true;
     const failed=()=>{
      if(!current()||media.current!==player)return;
      const entry=preloaded.current.get(clip);
      if(entry&&prepared.current?.blobURL){entry.controller.abort();preloaded.current.delete(clip);}
      discardClip();
      fail('原音频播放失败，请检查网络并再次点击播放。');
     };
     let observedTime=0;
     const time=()=>{if(media.current!==player||!current())return;
      // Some media backends omit/reorder playing after a seek. A moving decoded
      // media clock is also evidence of playback; metadata/seek alone is not.
      if(player.currentTime>observedTime&&!player.paused&&!player.seeking&&player.readyState>=2)started();
      observedTime=player.currentTime;update(i,Number.isFinite(player.duration)&&player.duration>0?player.currentTime/player.duration:0,!Number.isFinite(player.duration)||player.duration<=0);
     };
     player.onplaying=()=>{if(media.current===player){started();time();}};
     player.onwaiting=player.onstalled=()=>{if(valid()&&media.current===player&&player.readyState<3)setPreparation(pendingState);};
     if(next.startFraction>0){
      const seek=()=>{
       if(!current()||media.current!==player)return;
       if(Number.isFinite(player.duration)&&player.duration>0)player.currentTime=player.duration*Math.min(.999,next.startFraction);
      };
      if(player.readyState>=1)seek();else player.onloadedmetadata=seek;
     }else if(player.currentTime>0){
      // Rewind an existing player. Setting zero on a new player can start a
      // redundant seek after decoding has already begun.
      player.currentTime=0;
     }
     player.ontimeupdate=time;player.onerror=failed;
     // Like App, sample the actual audio clock; a stall cannot advance the fill.
     mediaClock.current=setInterval(time,33);
     player.onended=()=>{if(!valid()||media.current!==player)return;clearMedia();ended();};
     watchStartup(networkStartupTimeout);
     void player.play().then(()=>{if(media.current===player&&current()&&!player.paused)started();}).catch(error=>{if(!current()||media.current!==player)return;if(policyError(error))block(0);else failed();});
    }catch(error){if(policyError(error))block(0);else{discardClip();fail('这张卡片的原音频暂时无法播放。');}}
    return;
   }
   if(!window.speechSynthesis){fail('此浏览器没有提供英文朗读功能。');return;}
   try{
    const utterance=new SpeechSynthesisUtterance(queue[i]);utterance.lang='en-US';utterance.rate=next.rate;
    const voice=selectedSpeechVoice();if(voice)utterance.voice=voice;
    let clock:ReturnType<typeof createSpeechProgress>|undefined,paused=false;
    const sample=()=>{
     if(!current()||!clock)return;
     const now=performance.now(),frozen=paused||!!speechSynthesis.paused;
     clock.setPaused(frozen,now);
     update(i,clock.sample(now),false,true,frozen);
    };
    const begin=()=>{
     if(!current()||clock)return;
     started();speechHasStarted.current=true;clock=createSpeechProgress(queue[i],next.rate);update(i,0);
     speechClock.current=setInterval(sample,33);
    };
    utterance.onstart=begin;
    utterance.onboundary=e=>{if(current()){begin();clock?.boundary(e.charIndex,performance.now());if(i===0)setPosition(e.charIndex+next.offset);}};
    utterance.onpause=()=>{paused=true;sample();};
    utterance.onresume=()=>{paused=false;sample();};
    // Let the short completion animation finish before hiding the button's
    // fill. The next segment still starts after the established 180 ms gap.
    utterance.onend=()=>{if(!current())return;speechPending.current=null;ended(180);};
    utterance.onerror=e=>{if(!current())return;speechPending.current=null;if(e.error==='not-allowed')block(i);else fail(['interrupted','canceled'].includes(e.error)?undefined:'朗读暂时不可用，请检查浏览器的语音与播放权限。');};
    // Online voices may need a network round trip before sending onstart.
    watchStartup(voice?.localService===false?networkStartupTimeout:4000);
    speechPending.current=utterance;
    speechSynthesis.speak(utterance);
   }catch{fail('朗读暂时不可用，请检查浏览器的语音与播放权限。');}
  };
  const stopping=waitForSpeech?speechStopping.current:null;
  const warming=automatic&&next.clip?preloaded.current.get(next.clip):undefined;
  if(stopping){void stopping.then(()=>nextSegment(0));return;}
  if(warming?.ready&&!warming.blob){
   // Give the fetch a chance to finish. If it is slow, let the media element
   // start streaming instead of waiting for the entire file to download.
   const begin=()=>{
    if(!valid()||startupTimer.current!==timeout)return;
    clearTimeout(timeout);startupTimer.current=undefined;
    nextSegment(0);
   };
   const timeout=setTimeout(begin,recordingPreloadGrace);
   startupTimer.current=timeout;
   void warming.ready.then(begin);
  }else nextSegment(0);
 },[cancelPlayback,stop,finish,clearMedia,discardClip,notify,progress]);
 const play=useCallback((texts:string[],rate=1,onEnd?:()=>void,offset=0,clip?:AudioClip,startFraction=0,intent?:PlayRequest['intent'])=>{
  start({texts:[...texts],rate,onEnd,offset,clip,startFraction,intent});
 },[start]);
 const retryBlocked=useCallback(()=>{
  const pending=blockedRequest.current;if(!pending)return false;
  if(retrying.current&&!gestureRetry.current)return true;
  gestureRetry.current=false;
  start(pending.intent==='automatic'?{...pending,intent:undefined}:pending);return true;
 },[start]);
 const clearError=useCallback(()=>setError(''),[]);
 const acknowledgeGesture=useCallback(()=>{/* A gesture alone is not evidence of playback permission. */},[]);
 useEffect(()=>{
  const reset=()=>{stop();preloadClips([]);};
  const hide=()=>{if(document.hidden)reset();};
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',reset);
  return ()=>{reset();document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',reset);};
 },[stop,preloadClips]);
 return {blocked,error,clearError,playing,preparing:preparation!==null,replayPending:preparation==='replay',position,progress,readProgress,play,retryBlocked,acknowledgeGesture,stopPlayback,stop,preloadClips};
}
