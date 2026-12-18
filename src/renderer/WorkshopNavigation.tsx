import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { DocumentRecord } from '../shared/documents';
import { editorFor, type Location, type Panel, type Target } from '../shared/location';
import { message, workbench } from './workbench';

export type WorkshopState={projectId:string;location:Location;unsaved:boolean};
interface Request extends Target {record?:DocumentRecord<unknown>;replace?:boolean}
interface Navigation {
  page:Panel;request?:Request;
  report(location:Location):void;
  done(error?:string):void;
}
export const NavigationContext=createContext<Navigation|null>(null);
const PanelContext=createContext<{
  active:boolean;buffered:boolean;version:number;
  mark(id:string,edited:boolean):void;clear():void;
} | null>(null);

/** Preserve edits between views, but stop refreshing hidden document lists. */
export function PageBody({active,children}:{active:boolean;children:ReactNode}) {
  const [visited,remember]=useState(active);
  const [edited,update]=useState(new Set<string>()),[version,reset]=useState(0);
  const mark=useCallback((id:string,dirty:boolean)=>update(prior=>{
    if(prior.has(id)===dirty) return prior;
    const next=new Set(prior);
    if(dirty) next.add(id); else next.delete(id);
    return next;
  }),[]);
  const clear=useCallback(()=>{update(new Set());reset(n=>n+1);},[]);
  useEffect(()=>{if(active) remember(true);},[active]);
  if(!active && !visited) return null;
  return <PanelContext.Provider value={{active,buffered:edited.size>0,version,mark,clear}}>
    <div hidden={!active}>{children}</div>
  </PanelContext.Provider>;
}
export function usePanelActive() { return useContext(PanelContext)?.active ?? true; }
/** Unapplied JSON is a draft too. Reset it only after a handoff is accepted. */
export function useBufferedEdit(dirty:boolean) {
  const id=useId(),panel=useContext(PanelContext),mark=panel?.mark;
  useEffect(()=>{
    if(!dirty || !mark) return;
    mark(id,true);
    return ()=>mark(id,false);
  },[id,dirty,mark]);
  return panel?.version;
}

type Detail=Pick<Location,'part'|'assetIds'|'range'>;
export function useEditor<T>(
  page:Panel, record:DocumentRecord<T>|undefined, draft:boolean, busy:boolean,
  apply:(item:DocumentRecord<T>,part?:string)=>void, details:Detail={}, range?:(r:NonNullable<Location['range']>)=>void
) {
  const nav=useContext(NavigationContext)!;
  const {buffered,clear}=useContext(PanelContext)!;
  const unsaved=draft || buffered;
  const {report,request,done}=nav;
  const pending=request?.page===page && nav.page===page;
  const state:Location={
    page,document:record?{id:record.id,kind:record.kind,revision:record.revision}:undefined,draft:unsaved,...details,part:details.part?.slice(0,160)
  };
  const encoded=JSON.stringify(state);
  useEffect(()=>{report(JSON.parse(encoded));},[report,encoded]);
  const applied=useRef('');
  useEffect(()=>{
    if(!pending || busy || (unsaved && !request.replace) || applied.current===request.requestId) return;
    applied.current=request.requestId;
    try {
      if(request.range) range?.(request.range);
      else if(request.record) apply(request.record as DocumentRecord<T>,request.part);
      clear();
      done();
    } catch(e) { done(message(e)); }
  },[pending,busy,unsaved,request,done,apply,range,clear]);
}

/** UI and CLI navigation share the same draft protection and pinned document read. */
export function useNavigation(projectId:string,initial:Panel,target:Target|undefined,notify:(state:WorkshopState)=>void) {
  const [page,current]=useState(initial),[state,save]=useState<Partial<Record<Panel,Location>>>({});
  const [request,set]=useState<Request>(),[loading,wait]=useState(false),[error,warn]=useState('');
  const [requestId,identify]=useState<string>();
  const token=useRef(0);
  const report=useCallback((location:Location)=>save(previous=>({...previous,[location.page]:location})),[]);
  const done=useCallback((problem?:string)=>{set(undefined);warn(problem??'');},[]);
  const navigate=useCallback((page:Panel)=>{
    ++token.current;current(page);set(undefined);wait(false);warn('');identify(undefined);
  },[]);
  const open=useCallback(async (next:Target)=>{
    navigate(next.page);
    const active=token.current;
    identify(next.requestId);
    if(next.range) {set(next);return;}
    const pin=next.document;
    if(!pin) return;
    wait(true);
    try {
      const record=await workbench<DocumentRecord<unknown>>('workshop_get',{projectId,id:pin.id,revision:pin.revision});
      if(active!==token.current) return;
      if(record.kind!==pin.kind || editorFor[record.kind]!==next.page) throw new Error('Unexpected editor for this document.');
      set({...next,record});
    } catch(e) {if(active===token.current) warn(message(e));}
    finally {if(active===token.current) wait(false);}
  },[projectId,navigate]);
  useEffect(()=>{if(target) void open(target);},[target?.requestId,open]);
  const location:Location={...state[page],page,requestId,pending:loading || !!request,error:error.slice(0,400)||undefined};
  const snapshot=JSON.stringify({projectId,location,unsaved:Object.values(state).some(s=>s.draft)});
  useEffect(()=>{notify(JSON.parse(snapshot));},[snapshot,notify]);
  const banner=error?<p role="alert">{error}</p>:loading?<p role="status">Loading revision…</p>:
    request && state[page]?.draft && !request.replace?<div className="wk-panel wk-row" role="status">
      <span className="wk-fill">There’s an unsaved draft in {page}. Open {request.record?request.record.name+' · v'+request.record.revision:'the requested range'}?</span>
      <button className="secondary-button" onClick={()=>{set(undefined);identify(undefined);}}>Keep draft</button>
      <button className="primary-button" onClick={()=>set({...request,replace:true})}>Replace draft</button>
    </div>:null;
  return {page,navigate,open,banner,context:{page,report,request,done}};
}
