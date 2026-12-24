'use strict';
/* ========== Promete IA: chat e gerador de cronograma ========== */
const promete=(()=>{
  let owner=null, mode='chat', conversations=[], messages=[], current=null, subject='', plan=null, form=null, pending=false;
  const box=()=>$('#promete');
  const CHAT_TIMEOUT={timeout:100000};
  const QUICK=[['Explicar','Explique de forma clara: '],['Resumo','Faça um resumo sobre: '],['Múltipla escolha','Crie 5 questões de múltipla escolha, sem mostrar o gabarito ainda, sobre: '],
    ['Simulado','Monte um simulado de 10 questões sobre: '],['Corrigir','Corrija minhas respostas e explique os erros: '],['Revisões','Com base no meu cronograma, o que devo revisar primeiro?']];
  /* Formatação mínima: o texto é escapado antes, então a resposta nunca vira HTML. */
  const format=t=>esc(t).replace(/^#{1,4} +(.*)$/gm,'<b>$1</b>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>');
  const fail=(e)=>{
    if(e.response?.status===401) return leave('Sua sessão expirou. Entre novamente.');
    if(e.response?.data?.code==='CSRF') renewCsrf(epoch);
    toast(errorText(e));
  };

  async function loadList(){
    const run=epoch;
    try{ const {data}=await http.get('/api/promete/conversations'); if(run===epoch){conversations=data.conversations;drawHistory()} }
    catch(e){ if(run===epoch) fail(e) }
  }

  function draw(){
    box().innerHTML=`<div class="card"><div class="row between"><h2>✨ Promete IA</h2><div class="row">
      <button class="nav" data-act="pMode" data-id="chat" ${mode==='chat'?'aria-current="page"':''}>Chat</button>
      <button class="nav" data-act="pMode" data-id="plan" ${mode==='plan'?'aria-current="page"':''}>${ic('calendar-plus')} Gerar cronograma</button></div></div></div>
      ${mode==='chat'?chatHtml():planHtml()}`;
    if(mode==='chat'){drawHistory();drawMessages();drawAttach()}else drawPreview();
    icons();
  }
  const subjectSelect=()=>`<select id="pSubject" aria-label="Disciplina" style="width:auto"><option value="">Todas as disciplinas</option>${subjectOpts().map(([v,t])=>`<option value="${esc(v)}" ${v===subject?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
  const chatHtml=()=>`<div class="card"><div class="row">${subjectSelect()}<select id="pHistory" aria-label="Conversas" style="width:auto;max-width:100%"></select>
      <button data-act="pNew">${ic('plus')} Nova conversa</button><button data-act="pDelete">${ic('trash-2')} Excluir</button></div>
    <div class="chat" id="pChat" aria-live="polite"></div>
    <div class="row">${QUICK.map(([t],i)=>`<button data-act="pQuick" data-id="${i}">${t}</button>`).join('')}</div>
    <form id="pForm"><textarea id="pText" maxlength="8000" placeholder="Pergunte à Promete…" required></textarea>
      <label class="row"><input type="checkbox" id="pSchedule" checked> Incluir meu cronograma (matérias, assuntos e semana atual)</label>
      <label class="row" id="pAttachRow"><input type="checkbox" id="pAttach"> <span id="pAttachText"></span></label>
      <button class="primary" id="pSend">${ic('send')} Enviar</button></form></div>`;
  function drawHistory(){
    const el=$('#pHistory'); if(!el) return;
    const list=conversations.filter(c=>!subject||c.subjectId===subject);
    el.innerHTML='<option value="">Nova conversa</option>'+list.map(c=>`<option value="${c.id}" ${c.id===current?'selected':''}>${esc(c.title)}</option>`).join('');
  }
  function drawMessages(){
    const el=$('#pChat'); if(!el) return;
    el.innerHTML=messages.map(m=>`<div class="msg ${m.role==='user'?'user':''}">${format(m.content)}</div>`).join('')+(pending?'<p class="mut">A Promete está pensando…</p>':'')||'<p class="mut">Tire dúvidas, peça resumos, exercícios ou simulados.</p>';
    el.scrollTop=el.scrollHeight;
  }
  /* A autorização das anotações vale para um único envio. */
  function drawAttach(){
    const row=$('#pAttachRow'); if(!row) return;
    const ok=subject&&caderno.has(subject);
    $('#pAttach').checked=false;$('#pAttach').disabled=!ok;
    $('#pAttachText').textContent=ok?`Autorizo enviar à OpenAI as anotações de ${subj(subject).name} nesta mensagem`:'Para analisar anotações, escolha uma disciplina que tenha rascunho';
  }

  async function sendChat(){
    const text=$('#pText').value.trim(); if(!text||pending) return;
    const run=epoch, attach=$('#pAttach').checked, useSchedule=$('#pSchedule').checked, sid=subject, conv=current;
    pending=true;$('#pSend').disabled=true;
    messages.push({role:'user',content:text});drawMessages();
    try{
      if(attach&&!await caderno.flush(sid)) throw {response:{data:{error:'A anotação ainda não foi salva. Resolva no Caderno e tente de novo.'}}};
      if(useSchedule&&dirty()) await runSync('auto');
      const {data}=await http.post('/api/promete/chat',{message:text,subjectId:sid||null,conversationId:conv,useSchedule,noteSubjectIds:attach?[sid]:[],consent:attach},CHAT_TIMEOUT);
      if(run!==epoch) return;
      if(current===conv){
        current=data.conversationId;messages[messages.length-1].content=data.userMessage;
        messages.push({role:'assistant',content:data.reply});
        if($('#pText')) $('#pText').value='';
      }
      loadList();
    }catch(e){
      if(run!==epoch) return;
      if(current===conv) messages.pop(); /* o texto continua na caixa para reenviar */
      fail(e);
    }finally{
      if(run===epoch){pending=false;if($('#pSend')) $('#pSend').disabled=false;drawMessages();drawAttach()}
    }
  }

  /* ---------- Gerador ---------- */
  function defaults(){
    return {request:'',startDate:today(),weeks:2,max:3,replace:false,attach:[],slots:{'0-2':60,'1-2':60,'2-2':60,'3-2':60,'4-2':60}};
  }
  function planHtml(){
    const f=form, withNotes=db.subjects.filter(s=>caderno.has(s.id));
    return `<form class="card" id="pPlan"><label>O que você quer estudar?<textarea name="request" maxlength="4000" required placeholder="Quero estudar Português: sintaxe, orações subordinadas, pontuação, concordância, regência e redação.">${esc(f.request)}</textarea></label>
      <div class="row"><label>Começar em<input type="date" name="startDate" value="${f.startDate}" required></label><label>Semanas<input type="number" name="weeks" min="1" max="8" value="${f.weeks}" required></label><label>Máx. de matérias por dia<input type="number" name="max" min="1" max="5" value="${f.max}" required></label></div>
      <p>Minutos livres em cada turno (deixe vazio se não puder):</p>
      <div class="slots"><span></span>${SHIFTS.map(s=>`<b>${s}</b>`).join('')}${DAYS.map((d,i)=>`<span>${d}</span>`+SHIFTS.map((s,j)=>`<input type="number" min="20" max="600" name="s${i}-${j}" value="${f.slots[i+'-'+j]||''}" aria-label="${d} ${s}">`).join('')).join('')}</div>
      <label class="row"><input type="checkbox" name="replace" ${f.replace?'checked':''}> Reorganizar: substituir as sessões ainda não iniciadas do período</label>
      ${withNotes.length?`<p class="mut">Marque para autorizar o envio das anotações à OpenAI neste pedido:</p>${withNotes.map(s=>`<label class="row"><input type="checkbox" name="note" value="${esc(s.id)}"> Anotações de ${esc(s.name)}</label>`).join('')}`:''}
      <button class="primary" id="pGenerate" ${pending?'disabled':''}>${ic('sparkles')} ${pending?'Gerando…':'Gerar prévia'}</button></form>
      <div id="pPreview"></div>`;
  }
  function readForm(el){
    const d=new FormData(el), slots={};
    DAYS.forEach((_,i)=>SHIFTS.forEach((__,j)=>{const v=d.get(`s${i}-${j}`);if(v) slots[`${i}-${j}`]=+v}));
    return {request:d.get('request'),startDate:d.get('startDate'),weeks:+d.get('weeks'),max:+d.get('max'),replace:d.has('replace'),attach:d.getAll('note'),slots};
  }
  async function generate(el){
    if(pending) return;
    form=readForm(el);
    const run=epoch, sent=form;
    pending=true;plan=null;drawPreview();$('#pGenerate').disabled=true;$('#pGenerate').textContent='Gerando…';
    try{
      for(const id of sent.attach) if(!await caderno.flush(id)) throw {response:{data:{error:'Há anotação ainda não salva. Resolva no Caderno e tente de novo.'}}};
      if(dirty()) await runSync('auto');
      if(run!==epoch) return;
      if(dirty()) throw {response:{data:{error:'Sincronize o cronograma antes de gerar o plano.'}}};
      const availability=Object.entries(sent.slots).map(([k,minutes])=>{const[day,shift]=k.split('-').map(Number);return{day,shift,minutes}});
      const {data}=await http.post('/api/promete/plan',{request:sent.request,startDate:sent.startDate,weeks:sent.weeks,availability,maxSubjectsPerDay:sent.max,replace:sent.replace,noteSubjectIds:sent.attach,consent:sent.attach.length>0},CHAT_TIMEOUT);
      if(run!==epoch) return;
      plan={...data,replace:sent.replace,startDate:sent.startDate,weeks:sent.weeks};
    }catch(e){ if(run===epoch) fail(e) }
    finally{ if(run===epoch){pending=false;if(tab==='promete'&&mode==='plan') draw()} }
  }
  function drawPreview(){
    const el=$('#pPreview'); if(!el) return;
    if(!plan){el.innerHTML='';return}
    el.innerHTML=`<div class="card"><h3>Prévia (nada foi salvo ainda)</h3><p>${esc(plan.summary)}</p>
      ${plan.warnings.map(w=>`<p style="color:var(--no)">${esc(w)}</p>`).join('')}
      <div class="scroll"><table class="plan"><tr><th>Data</th><th>Turno</th><th>Matéria</th><th>Tarefa</th><th>Min</th><th></th></tr>
      ${plan.sessions.map((s,i)=>`<tr data-row="${i}"><td><input type="date" data-f="date" value="${s.date}" min="${plan.startDate}"></td><td><select data-f="shift">${SHIFTS.map((t,j)=>`<option value="${j}" ${j===s.shift?'selected':''}>${t}</option>`).join('')}</select></td><td>${esc(s.subject)}</td><td><input data-f="title" value="${esc(s.title)}"></td><td><input type="number" data-f="minutes" min="5" max="720" value="${s.minutes}" style="width:80px"></td><td><button class="icon" data-act="pDrop" data-id="${i}" aria-label="Remover sessão">${ic('x')}</button></td></tr>`).join('')}</table></div>
      <div class="row" style="margin-top:10px"><button class="primary" data-act="pApprove">Aprovar e salvar</button><button data-act="pCancel">Cancelar</button></div></div>`;
    icons();
  }
  /* Única parte que altera o cronograma, e só depois da confirmação. */
  function apply(){
    const same=(a,b)=>a.trim().toLocaleLowerCase('pt-BR')===b.trim().toLocaleLowerCase('pt-BR');
    const colors=['#818cf8','#fbbf24','#34d399','#38bdf8','#f472b6','#fb923c'];
    const sessions=plan.sessions.filter(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.date)&&s.minutes>0);
    if(plan.replace){
      const end=add(monday(plan.startDate),plan.weeks*7-1);
      for(const w in db.weeks) db.weeks[w]=db.weeks[w].filter(b=>{const d=add(w,b.day);return b.done||b.tracked||d<plan.startDate||d>end});
    }
    const ids=new Map();
    for(const p of plan.subjects){
      if(!sessions.some(s=>s.subject===p.name)) continue;
      let s=db.subjects.find(x=>same(x.name,p.name));
      if(!s){s={id:uid(),name:p.name,color:colors[db.subjects.length%colors.length],goal:0,priority:'Média',topics:[]};db.subjects.push(s)}
      for(const t of p.topics) if(!s.topics.some(x=>same(x.name,t.name))) s.topics.push({id:uid(),name:t.name,status:STATUS[0],checks:[false,false,false,false,false],theoryDate:''});
      ids.set(p.name,s.id);
    }
    for(const s of sessions){
      const w=monday(s.date);
      blocks(w).push({id:uid(),day:(parse(s.date).getDay()+6)%7,shift:s.shift,time:'',subject:ids.get(s.subject),title:s.title,min:s.minutes,done:false,tracked:0});
    }
    week=monday(plan.startDate);plan=null;form=defaults();tab='semana';
  }

  Object.assign(ACTIONS,{
    pMode:m=>{if(mode==='plan'&&$('#pPlan')) form=readForm($('#pPlan'));mode=m;draw()},
    pQuick:i=>{const t=$('#pText');t.value=QUICK[i][1]+t.value;t.focus()},
    pNew:()=>{current=null;messages=[];drawHistory();drawMessages()},
    pDelete:()=>{
      if(!current) return toast('Escolha uma conversa salva.');
      const id=current;
      modal('Excluir conversa','<p>A conversa será apagada do banco.</p>',[['Excluir',()=>{
        http.delete('/api/promete/conversations/'+id).then(()=>{if(current===id){current=null;messages=[];drawMessages()}loadList()}).catch(fail);
      }]]);
    },
    pDrop:i=>{plan.sessions.splice(+i,1);drawPreview()},
    pCancel:()=>{plan=null;drawPreview();toast('Prévia descartada. O cronograma não mudou.')},
    pApprove:()=>{
      if(!plan.sessions.length) return toast('A prévia está vazia.');
      modal('Salvar no cronograma',`<p>Adicionar ${plan.sessions.length} sessões?${plan.replace?' As sessões ainda não iniciadas do período serão substituídas.':''}</p>`,[['Confirmar',()=>{apply()}]]);
    },
    noteAsk:id=>{subject=id;mode='chat';current=null;messages=[];tab='promete';render();draw();$('#pText').value='Analise minhas anotações e faça um resumo, apontando o que preciso revisar.'}
  });
  box().addEventListener('submit',e=>{e.preventDefault();e.target.id==='pPlan'?generate(e.target):sendChat()});
  box().addEventListener('change',async e=>{
    const el=e.target;
    if(el.id==='pSubject'){subject=el.value;current=null;messages=[];drawHistory();drawMessages();drawAttach()}
    if(el.id==='pHistory'){
      const id=+el.value||null, run=epoch;current=id;messages=[];drawMessages();
      if(!id) return;
      try{ const {data}=await http.get('/api/promete/conversations/'+id); if(run===epoch&&current===id){messages=data.messages;drawMessages()} }
      catch(err){ if(run===epoch) fail(err) }
    }
    const row=el.closest('[data-row]');
    if(row&&el.dataset.f){
      const s=plan.sessions[+row.dataset.row], f=el.dataset.f;
      s[f]=f==='shift'||f==='minutes'?+el.value:el.value;
    }
  });

  return {
    render(){
      const visible=tab==='promete', was=!box().hidden;
      box().hidden=!visible;
      if(owner!==user.id){owner=user.id;form=defaults();box().innerHTML='';}
      /* Só redesenha ao entrar na aba, para não apagar o que está sendo digitado. */
      if(visible&&(!was||!box().innerHTML)){draw();loadList()}
    },
    reset(){owner=null;mode='chat';conversations=[];messages=[];current=null;subject='';plan=null;form=null;pending=false;box().innerHTML='';box().hidden=true}
  };
})();
window.afterRender=()=>{caderno.render();promete.render()};
window.onLeave=()=>{caderno.reset();promete.reset()};
