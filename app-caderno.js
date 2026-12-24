'use strict';
/* ========== Caderno digital (um rascunho por matéria) ==========
   Cada tecla é guardada neste aparelho; o envio ao banco acontece 1 s depois de parar de digitar.
   A cópia local só é descartada quando o banco confirma. */
const caderno=(()=>{
  let owner=null, notes=new Map(), ready=false, loadError='', shape='';
  const timers=new Map(), sending=new Map();
  const box=()=>$('#caderno');
  const prefix=()=>`cronograma-nota:u${owner}:`;
  const persist=(id,n)=>{
    if(!store.set(prefix()+id,JSON.stringify({content:n.content,version:n.version,dirty:n.dirty,name:n.name}))) n.state='Este aparelho está sem espaço: copie o texto para outro lugar.';
  };
  function localNotes(){
    const out=new Map();
    try{
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i);
        if(k.startsWith(prefix())) out.set(k.slice(prefix().length),JSON.parse(localStorage.getItem(k)));
      }
    }catch{}
    return out;
  }
  const entry=(id,name='')=>{
    if(!notes.has(id)) notes.set(id,{content:'',version:0,dirty:false,name,state:'',conflict:null});
    return notes.get(id);
  };

  async function load(){
    const run=epoch, local=localNotes();
    ready=false;notes=new Map();loadError='';
    let remote=[];
    try{ remote=(await http.get('/api/notes')).data.notes; }
    catch(e){
      if(run!==epoch) return;
      if(e.response?.status===401) return leave('Sua sessão expirou. Entre novamente.');
      loadError=errorText(e)+' O que você escrever fica guardado neste aparelho.';
      for(const[id,n]of local) notes.set(id,{...n,state:n.dirty?'Guardado só neste aparelho':'Cópia deste aparelho',conflict:null});
      ready=true;shape='';draw();return;
    }
    if(run!==epoch) return;
    for(const r of remote) notes.set(r.subjectId,{content:r.content,version:r.version,dirty:false,name:r.subjectName,state:'Salvo',conflict:null});
    for(const[id,l]of local){
      if(!l.dirty){ if(!notes.has(id)) store.del(prefix()+id); continue; }
      const onServer=notes.has(id), n=entry(id,l.name);
      if(onServer&&n.content===l.content) continue;
      if(l.version!==(onServer?n.version:0)) n.conflict={content:onServer?n.content:null,version:n.version};
      /* em conflito, mantém a versão antiga: recarregar a página volta a mostrar o conflito */
      n.content=l.content;n.version=l.version;n.dirty=true;
      n.state=n.conflict?'Conflito':'Pendente';
      if(!n.conflict) schedule(id,0);
    }
    for(const[id,n]of notes) persist(id,n); /* cópia para abrir sem internet */
    ready=true;shape='';draw();
  }

  function schedule(id,delay=1000){
    clearTimeout(timers.get(id));
    timers.set(id,setTimeout(()=>send(id),delay));
  }
  function send(id){
    if(!user||sending.has(id)) return sending.get(id);
    const n=notes.get(id);
    if(!n||!n.dirty||n.conflict) return;
    const run=epoch, content=n.content;
    n.state='Salvando…';show(id);
    const job=(async()=>{
      try{
        const {data}=await http.put('/api/notes/'+encodeURIComponent(id),{content,subjectName:subj(id)?.name||n.name,baseVersion:n.version});
        if(run!==epoch) return;
        n.version=data.note.version;n.dirty=n.content!==content;
        n.state=n.dirty?'Pendente':'Salvo';
        persist(id,n);
        if(n.dirty) schedule(id);
      }catch(e){
        if(run!==epoch) return;
        const code=e.response?.status;
        if(code===401) return leave('Sua sessão expirou. Entre novamente.');
        if(code===409){
          const server=e.response.data.note;
          if(server&&server.content===content){n.version=server.version;n.dirty=n.content!==content;n.state='Salvo';persist(id,n);if(n.dirty) schedule(id)}
          else{n.conflict=server?{content:server.content,version:server.version}:{content:null,version:0};n.state='Conflito';persist(id,n)}
        }else if(code===403&&e.response.data?.code==='CSRF'){ await renewCsrf(run); schedule(id,2000); }
        else{
          n.state='Não salvo no banco (guardado neste aparelho). '+errorText(e);
          if(!e.response||code>=500) schedule(id,15000);
        }
      }finally{ if(run===epoch){sending.delete(id);show(id)} }
    })();
    sending.set(id,job);
    return job;
  }
  /* Envia o que falta agora. true = tudo salvo. */
  async function flush(only){
    const ids=only?[only]:[...notes.keys()];
    for(const id of ids){ clearTimeout(timers.get(id)); await sending.get(id); await send(id); }
    return ids.every(id=>!notes.get(id)?.dirty);
  }

  /* ---------- Tela ---------- */
  const openKey=()=>`cronograma-caderno-abertos:u${owner}`;
  const openSet=()=>{try{return new Set(JSON.parse(store.get(openKey()))||[])}catch{return new Set()}};
  const list=()=>[
    ...db.subjects.map(s=>({id:s.id,name:s.name,color:s.color})),
    ...[...notes].filter(([id,n])=>!subj(id)&&n.content).map(([id,n])=>({id,name:(n.name||'Matéria')+' (matéria removida)',color:'#888888'}))
  ];
  function draw(){
    const items=list(), next=JSON.stringify([ready,loadError,items]);
    if(next===shape) return;
    shape=next;
    const open=openSet(), focused=document.activeElement?.dataset?.note, pos=document.activeElement?.selectionStart;
    box().innerHTML=`<div class="card"><h3>Caderno digital</h3>
      ${loadError?`<p class="mut">${esc(loadError)} <button data-act="noteReload">Tentar de novo</button></p>`:''}
      ${items.map(s=>`<details data-id="${esc(s.id)}" ${open.has(s.id)?'open':''}><summary><span class="dot" style="--c:${s.color}"></span><b>${esc(s.name)}</b><span class="mut" data-state="${esc(s.id)}" aria-live="polite"></span></summary>
        <div data-conflict="${esc(s.id)}"></div>
        <textarea data-note="${esc(s.id)}" maxlength="200000" placeholder="Escreva seus rascunhos de ${esc(s.name)}…" ${ready?'':'disabled'}></textarea>
        <div class="row"><button data-act="noteFull" data-id="${esc(s.id)}">${ic('maximize-2')} Tela cheia</button><button data-act="noteAsk" data-id="${esc(s.id)}">${ic('sparkles')} Levar à Promete</button><button data-act="noteDelete" data-id="${esc(s.id)}">${ic('trash-2')} Excluir anotação</button></div></details>`).join('')||'<p class="mut">Cadastre uma matéria para começar.</p>'}</div>`;
    box().querySelectorAll('details').forEach(d=>{
      const id=d.dataset.id;
      d.querySelector('textarea').value=notes.get(id)?.content||'';
      d.ontoggle=()=>{const o=openSet();d.open?o.add(id):o.delete(id);store.set(openKey(),JSON.stringify([...o]))};
      show(id);
      if(id===focused){const t=d.querySelector('textarea');t.focus();t.setSelectionRange(pos,pos)}
    });
    icons();
  }
  function show(id){
    const n=notes.get(id), q=s=>box().querySelector(`[${s}="${CSS.escape(id)}"]`);
    const state=q('data-state'), conflict=q('data-conflict');
    if(state) state.textContent=n?.state||'';
    if(!conflict) return;
    conflict.innerHTML=n?.conflict?`<div class="card" style="margin-top:8px"><b>${n.conflict.content===null?'Esta anotação foi excluída em outro aparelho.':'Outro aparelho salvou um texto diferente.'}</b>
      ${n.conflict.content===null?'':`<div class="msg" style="max-height:150px;overflow:auto">${esc(n.conflict.content)}</div>`}
      <div class="row"><button class="primary" data-act="noteMine" data-id="${esc(id)}">Manter o meu texto</button><button data-act="noteBoth" data-id="${esc(id)}">${n.conflict.content===null?'Aceitar a exclusão':'Juntar os dois'}</button></div></div>`:'';
  }
  function setText(id,text){
    const t=box().querySelector(`[data-note="${CSS.escape(id)}"]`);if(t) t.value=text;
  }

  box().addEventListener('input',e=>{
    const id=e.target.dataset.note;
    if(!id||!user) return;
    /* Garante que os ids das matérias de exemplo já estejam gravados antes de vincular a nota */
    if(!db.updatedAt){lastSig='';save()}
    const n=entry(id,subj(id)?.name);
    n.content=e.target.value;n.dirty=true;n.state=n.conflict?'Conflito':'Pendente';
    persist(id,n);show(id);schedule(id);
  });
  Object.assign(ACTIONS,{
    note:id=>{
      const d=box().querySelector(`details[data-id="${CSS.escape(id)}"]`);
      if(d){d.open=true;d.scrollIntoView({behavior:'smooth'});d.querySelector('textarea').focus({preventScroll:true})}
    },
    noteReload:()=>load(),
    noteFull:id=>box().querySelector(`details[data-id="${CSS.escape(id)}"]`).classList.toggle('full'),
    noteMine:id=>{const n=notes.get(id);n.version=n.conflict.version;n.conflict=null;n.dirty=true;n.state='Pendente';persist(id,n);show(id);send(id)},
    noteBoth:id=>{
      const n=notes.get(id), other=n.conflict.content;n.version=n.conflict.version;n.conflict=null;
      if(other===null){n.content='';n.version=0;n.dirty=false;n.state='Excluída';store.del(prefix()+id);setText(id,'')}
      else{n.content+='\n\n--- Versão do outro aparelho ---\n'+other;n.dirty=true;n.state='Pendente';persist(id,n);setText(id,n.content);send(id)}
      show(id);
    },
    noteDelete:id=>modal('Excluir anotação','<p>O texto desta matéria será apagado em todos os aparelhos.</p>',[['Excluir',()=>{
      (async()=>{
        const run=epoch;clearTimeout(timers.get(id));await sending.get(id);
        try{
          await http.delete('/api/notes/'+encodeURIComponent(id));
          if(run!==epoch) return;
          notes.delete(id);store.del(prefix()+id);setText(id,'');shape='';draw();
        }catch(e){toast('Não foi possível excluir: '+errorText(e))}
      })();
    }]])
  });
  /* Grava um texto vindo de fora da caixa de digitação (Promete ou backup). */
  function write(id,content,name){
    if(!db.updatedAt){lastSig='';save()}
    const n=entry(id,subj(id)?.name||name);
    n.content=content.slice(0,200000);n.dirty=true;n.state=n.conflict?'Conflito':'Pendente';
    persist(id,n);setText(id,n.content);show(id);schedule(id);
  }
  window.addEventListener('online',()=>{if(user) flush()});

  return {
    flush,
    /* Acrescenta ao fim: nunca apaga o que já estava escrito. */
    append(id,text){
      if(!ready) return false;
      const old=notes.get(id)?.content||'', next=old?old+'\n\n'+text:text;
      if(next.length>200000) return false;
      write(id,next);return true;
    },
    dump:()=>[...notes].filter(([,n])=>n.content).map(([subjectId,n])=>({subjectId,subjectName:subj(subjectId)?.name||n.name,content:n.content})),
    restore(list){
      for(const r of list) if(/^[\w:-]{1,64}$/.test(r?.subjectId)&&typeof r.content==='string') write(r.subjectId,r.content,String(r.subjectName||'Matéria'));
      shape='';draw();
    },
    has:id=>!!notes.get(id)?.content.trim(),
    render(){
      box().hidden=tab!=='semana';
      if(owner!==user.id){owner=user.id;shape='';draw();load();return}
      draw();
    },
    reset(){
      timers.forEach(clearTimeout);timers.clear();sending.clear();
      owner=null;notes=new Map();ready=false;shape='';box().innerHTML='';box().hidden=true;
    },
    /* Ao sair: apaga a cópia local do que já está no banco; o que falta fica guardado. */
    async logout(){
      if(!await flush()) toast('Há anotações não enviadas. Elas continuam guardadas neste aparelho.');
      for(const[id,n]of notes) if(!n.dirty) store.del(prefix()+id);
    }
  };
})();
window.beforeLogout=()=>caderno.logout();
