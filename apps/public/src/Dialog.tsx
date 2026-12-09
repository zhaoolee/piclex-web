import {useLayoutEffect,useRef,useId,type ReactNode} from 'react';
import {NativeIcon as Icon} from '../../../packages/learning-ui/src/NativeIcon';
export default function Dialog({title,close,children,reveal,action}:{title:string;close:()=>void;children:ReactNode;reveal?:string;action?:ReactNode}){
 const titleID=useId();const dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{
  const node=dialog.current;
  if(!node)return;
  const focused=document.activeElement as HTMLElement;
  node.showModal();

  if(reveal){
   closeButton.current?.focus({preventScroll:true});
   const target=node.querySelector<HTMLElement>(reveal);
   const firstItem=target?.parentElement?.firstElementChild;
   const header=node.querySelector<HTMLElement>('.dialog-body>header');
   if(target&&firstItem&&header){
    const targetTop=target.getBoundingClientRect().top;
    // Keep the toolbar in view when the current card is in the first row.
    if(targetTop>firstItem.getBoundingClientRect().top){
     const scrollportTop=node.getBoundingClientRect().top+node.clientTop;
     node.scrollTop+=targetTop-scrollportTop-header.offsetHeight;
    }
   }
  }

  return()=>{node.close();focused?.focus({preventScroll:true});};
 },[]);
 return <dialog ref={dialog} className="learning-dialog" aria-labelledby={titleID} onCancel={e=>{e.preventDefault();e.stopPropagation();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}><div className="dialog-body"><header><h2 id={titleID}>{title}</h2>{action}<button ref={closeButton} autoFocus aria-label="关闭" onClick={close}><Icon name="close"/></button></header>{children}</div></dialog>;
}
