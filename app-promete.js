'use strict';
/* ========== Promete IA: chat e gerador de cronograma ========== */
/* Reduz imagens grandes antes do envio: sobe mais rápido e a IA lê mais depressa. */
async function shrinkImage(file){
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size<400*1024) return file;
  try{
    const img=await createImageBitmap(file), scale=Math.min(1,2000/Math.max(img.width,img.height));
    const c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.85));
    return blob&&blob.size<file.size?new File([blob],file.name,{type:'image/jpeg'}):file;
  }catch{ return file; }
}
const promete=(()=>{
  let owner=null, mode='chat', conversations=[], messages=[], current=null, subject='', plan=null, form=null, pending=false, proposal=null, draft='';
  const box=()=>$('#promete');
  const CHAT_TIMEOUT={timeout:200000};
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
    if(mode==='chat'){drawHistory();drawMessages();drawAttach();lock();if(draft){$('#pText').value=draft;draft=''}}else drawPreview();
    icons();
  }
  const subjectSelect=()=>`<select id="pSubject" aria-label="Disciplina" style="width:auto"><option value="">Todas as disciplinas</option>${subjectOpts().map(([v,t])=>`<option value="${esc(v)}" ${v===subject?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
  const chatHtml=()=>`<div class="card"><div class="row toolbar">${subjectSelect()}<select id="pHistory" aria-label="Conversas" style="width:auto;max-width:100%"></select>
      <button data-act="pNew">${ic('plus')} Nova conversa</button><button data-act="pDelete">${ic('trash-2')} Excluir</button></div>
    <div class="chat" id="pChat" aria-live="polite"></div>
    <div class="row quick">${QUICK.map(([t],i)=>`<button data-act="pQuick" data-id="${i}">${ic(['lightbulb','file-text','list-checks','target','search-check','refresh-cw'][i]||'sparkles')} ${t}</button>`).join('')}</div>
    <form id="pForm"><textarea id="pText" maxlength="8000" placeholder="Pergunte à Promete…" required></textarea>
      <label class="row"><input type="checkbox" id="pSchedule" checked> Incluir meu cronograma (matérias, assuntos e semana atual)</label>
      <label class="dropzone">Anexar imagem, PDF ou texto (até 3 arquivos, 6 MB)<input type="file" id="pFiles" multiple accept="image/png,image/jpeg,image/webp,application/pdf,.txt,.md,.csv"></label>
      <p class="mut">Mensagens e anexos vão para o Google Gemini. No plano gratuito, o Google pode usar o conteúdo para melhorar os produtos dele, inclusive com revisão humana: não envie dados sensíveis.</p>
      <label class="row" id="pAttachRow"><input type="checkbox" id="pAttach"> <span id="pAttachText"></span></label>
      <div class="row send"><button class="primary" id="pSend">${ic('send')} Enviar</button></div></form></div>`;
  function drawHistory(){
    const el=$('#pHistory'); if(!el) return;
    const list=conversations.filter(c=>!subject||c.subjectId===subject);
    el.innerHTML='<option value="">Nova conversa</option>'+list.map(c=>`<option value="${c.id}" ${c.id===current?'selected':''}>${esc(c.title)}</option>`).join('');
  }
  function drawMessages(){
    const el=$('#pChat'); if(!el) return;
    el.innerHTML=messages.map(m=>`<div class="msg ${m.role==='user'?'user':''}">${format(m.content)}</div>`).join('')+(pending?'<p class="mut">A Promete está pensando…</p>':'')+proposalHtml()||'<p class="mut">Tire dúvidas, peça resumos, exercícios ou simulados.</p>';
    el.scrollTop=el.scrollHeight;
  }
  /* A autorização das anotações vale para um único envio. */
  function drawAttach(){
    const row=$('#pAttachRow'); if(!row) return;
    const ok=subject&&caderno.has(subject);
    $('#pAttach').checked=false;$('#pAttach').disabled=!ok;
    $('#pAttachText').textContent=ok?`Autorizo enviar ao Google as anotações de ${subj(subject).name} nesta mensagem`:'Para analisar anotações, escolha uma disciplina que tenha rascunho';
  }

  /* ---------- Anexos ---------- */
  const TEXT_FILE=/\.(txt|md|csv)$/i;
  async function readAttachments(){
    const files=[...($('#pFiles')?.files||[])];
    const bad=m=>({response:{data:{error:m}}});
    if(files.length>3) throw bad('Anexe no máximo 3 arquivos.');
    if(files.reduce((n,f)=>n+f.size,0)>6*1024*1024) throw bad('Anexos grandes demais (máximo de 6 MB no total).');
    return Promise.all((await Promise.all(files.map(shrinkImage))).map(f=>new Promise((ok,no)=>{
      const mimeType=TEXT_FILE.test(f.name)?'text/plain':f.type;
      if(!/^(image\/(png|jpeg|webp)|application\/pdf|text\/plain)$/.test(mimeType)) return no(bad(`Formato não aceito: ${f.name}. Use imagem, PDF ou texto.`));
      const r=new FileReader();
      r.onload=()=>ok({name:f.name,mimeType,data:r.result.split(',')[1]});
      r.onerror=()=>no(bad('Não foi possível ler '+f.name));
      r.readAsDataURL(f);
    })));
  }

  /* ---------- Ações da Promete no app (só depois da confirmação) ---------- */
  const str=(v,max=150)=>String(v??'').trim().slice(0,max);
  const subjectByName=n=>db.subjects.find(s=>norm(s.name)===norm(n));
  const newTopic=name=>({id:uid(),name,status:STATUS[0],checks:[false,false,false,false,false],theoryDate:''});
  function addTopics(s,list){
    let n=0;
    for(const raw of (Array.isArray(list)?list:[]).slice(0,60)){
      const name=str(raw);
      if(name&&!s.topics.some(t=>norm(t.name)===norm(name))){s.topics.push(newTopic(name));n++}
    }
    return n;
  }
  const hoursOf=v=>Number.isFinite(+v)?Math.min(100,Math.max(0,+v)):null;
  const RUN={
    adicionar_materia(a){
      const name=str(a.materia,80); if(!name) return {erro:'Nome vazio.'};
      let s=subjectByName(name);
      if(!s){
        const colors=['#818cf8','#fbbf24','#34d399','#38bdf8','#f472b6','#fb923c'];
        s={id:uid(),name,color:colors[db.subjects.length%colors.length],goal:hoursOf(a.meta_horas)??0,priority:PRIOS.includes(a.prioridade)?a.prioridade:'Média',topics:[]};
        db.subjects.push(s);
      }
      return {ok:true,assuntos_novos:addTopics(s,a.assuntos)};
    },
    editar_materia(a){
      const s=subjectByName(a.materia); if(!s) return {erro:'Matéria não encontrada.'};
      if(str(a.novo_nome,80)) s.name=str(a.novo_nome,80);
      if(PRIOS.includes(a.prioridade)) s.priority=a.prioridade;
      if(a.meta_horas!==undefined&&hoursOf(a.meta_horas)!==null) s.goal=hoursOf(a.meta_horas);
      return {ok:true};
    },
    adicionar_assuntos(a){
      const s=subjectByName(a.materia); if(!s) return {erro:'Matéria não encontrada.'};
      return {ok:true,assuntos_novos:addTopics(s,a.assuntos)};
    },
    editar_assunto(a){
      const s=subjectByName(a.materia), t=s?.topics.find(t=>norm(t.name)===norm(a.assunto));
      if(!t) return {erro:'Assunto não encontrado.'};
      const total=Number(a.questoes_feitas), right=Number(a.acertos??0);
      if(a.questoes_feitas!==undefined){
        if(!Number.isInteger(total)||total<1||!Number.isInteger(right)||right<0||right>total) return {erro:'Números de questões inválidos.'};
        db.questions.push({id:uid(),date:today(),subject:s.id,topic:t.id,total,right});
      }
      if(STATUS.includes(a.status)) t.status=a.status;
      if(str(a.novo_nome)) renameTopic(t,str(a.novo_nome));
      return {ok:true};
    },
    salvar_resumo(a){
      const s=subjectByName(a.materia); if(!s) return {erro:'Matéria não encontrada. Cadastre-a antes.'};
      const body=str(a.texto,30000); if(!body) return {erro:'Resumo vazio.'};
      return caderno.append(s.id,`## ${str(a.titulo)||'Resumo'} (${br(today())})\n${body}`)?{ok:true}:{erro:'O caderno ainda não carregou ou está cheio.'};
    },
    agendar(a){
      const s=subjectByName(a.materia); if(!s) return {erro:'Matéria não encontrada. Cadastre-a antes.'};
      const date=String(a.data||'');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||iso(parse(date))!==date) return {erro:'Data inválida.'};
      const t=s.topics.find(t=>norm(t.name)===norm(a.assunto));
      const shift=Math.max(0,['manhã','tarde','noite'].indexOf(a.turno));
      addBlock(date,{subject:s.id,topic:t?.id||'',title:t?.name||str(a.assunto)||'Estudo',shift,min:Math.min(720,Math.max(5,Math.round(+a.minutos)||60))});
      return {ok:true};
    }
  };
  function label(c){
    const a=c.args, list=Array.isArray(a.assuntos)?a.assuntos.join(', '):'';
    const extra=[a.novo_nome&&`novo nome: ${a.novo_nome}`,a.prioridade&&`prioridade ${a.prioridade}`,a.meta_horas!==undefined&&`meta ${a.meta_horas}h`,a.status&&`status ${a.status}`,a.questoes_feitas!==undefined&&`${a.acertos??0}/${a.questoes_feitas} questões`].filter(Boolean).join(', ');
    return ({
      adicionar_materia:`Cadastrar a matéria ${a.materia}${list?': '+list:''}${extra?' ('+extra+')':''}`,
      editar_materia:`Editar a matéria ${a.materia} (${extra})`,
      adicionar_assuntos:`Adicionar em ${a.materia}: ${list}`,
      editar_assunto:`Editar ${a.materia} › ${a.assunto} (${extra})`,
      salvar_resumo:`Salvar no caderno de ${a.materia}: ${a.titulo}`,
      agendar:`Agendar ${a.materia}${a.assunto?' › '+a.assunto:''} em ${a.data}, ${a.turno||'manhã'}, ${a.minutos||60} min`
    })[c.name]||`Ação desconhecida: ${c.name}`;
  }
  function proposalHtml(){
    if(!proposal||pending) return '';
    if(proposal.retry) return `<div class="card"><p>As ações foram tratadas, mas a Promete não concluiu a resposta.</p><div class="row"><button class="primary" data-act="pRetry">Tentar de novo</button><button data-act="pGiveUp">Encerrar</button></div></div>`;
    return `<div class="card"><b>A Promete quer fazer:</b><ul>${proposal.calls.map(c=>`<li>${esc(label(c))}${c.name==='salvar_resumo'?`<details><summary>Ver texto</summary><div class="msg">${esc(c.args.texto)}</div></details>`:''}</li>`).join('')}</ul>
      <div class="row"><button class="primary" data-act="pDo">Aplicar</button><button data-act="pRefuse">Recusar</button></div></div>`;
  }
  async function decide(accept){
    if(!proposal||proposal.retry||pending) return;
    const p=proposal;
    const parts=p.calls.map(c=>{
      let response;
      try{ response=!accept?{erro:'O aluno recusou esta ação.'}:RUN[c.name]?.(c.args)||{erro:'Ação desconhecida.'}; }
      catch{ response={erro:'Não foi possível executar.'}; }
      if(accept&&response.erro) toast(response.erro);
      return {functionResponse:{...(c.id?{id:c.id}:{}),name:c.name,response}};
    });
    if(accept) commit();
    p.body={...p.body,turn:[...p.turn,{role:'user',parts}],model:p.model,stored:p.stored};
    p.retry=true;
    await request(p.body,p.conv);
  }

  /* ---------- Envio ---------- */
  function lock(){
    const busy=pending||!!proposal;
    for(const id of ['#pSend','#pSubject','#pHistory','[data-act="pNew"]','[data-act="pDelete"]']){const el=box().querySelector(id);if(el) el.disabled=busy}
  }
  async function request(body,conv){
    const run=epoch;
    pending=true;lock();drawMessages();
    try{
      if(body.turn&&dirty()) await runSync('auto');
      const {data}=await http.post('/api/promete/chat',body,CHAT_TIMEOUT);
      if(run!==epoch) return;
      if(data.calls){ proposal={calls:data.calls,turn:data.turn,model:data.model,stored:data.stored,body,conv}; return; }
      proposal=null;current=data.conversationId;
      messages[messages.length-1].content=data.userMessage;
      messages.push({role:'assistant',content:data.reply});
      if($('#pFiles')) $('#pFiles').value='';
      loadList();
    }catch(e){
      if(run!==epoch) return;
      if(!proposal){messages.pop();restore(body.message)}
      fail(e);
    }finally{
      if(run===epoch){pending=false;lock();drawMessages();drawAttach()}
    }
  }
  /* Envio que falhou ou foi encerrado: devolve o texto, sem apagar o que já foi digitado depois. */
  function restore(text){
    const el=$('#pText');
    if(el) el.value=el.value.trim()?text+'\n'+el.value:text;
    else draft=text;
  }
  async function sendChat(){
    const text=$('#pText').value.trim(); if(!text||pending||proposal) return;
    const run=epoch, attach=$('#pAttach').checked, useSchedule=$('#pSchedule').checked, sid=subject, conv=current;
    pending=true;lock();
    const input=$('#pText'); input.value=''; input.focus();
    let files;
    try{
      files=await readAttachments();
      if(attach&&!await caderno.flush(sid)) throw {response:{data:{error:'A anotação ainda não foi salva. Resolva no Caderno e tente de novo.'}}};
      if(useSchedule&&dirty()) await runSync('auto');
    }catch(e){ if(run===epoch){pending=false;lock();restore(text);fail(e)} return; }
    if(run!==epoch) return;
    messages.push({role:'user',content:text});
    await request({message:text,files,subjectId:sid||null,conversationId:conv,useSchedule,noteSubjectIds:attach?[sid]:[],consent:attach},conv);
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
      <label class="row"><input type="checkbox" name="replace" ${f.replace?'checked':''}> Reorganizar: substituir as sessões não iniciadas e não travadas do período</label>
      ${withNotes.length?`<p class="mut">Marque para autorizar o envio das anotações ao Google neste pedido:</p>${withNotes.map(s=>`<label class="row"><input type="checkbox" name="note" value="${esc(s.id)}"> Anotações de ${esc(s.name)}</label>`).join('')}`:''}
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
      for(const w in db.weeks) dropBlocks(w,b=>{const d=add(w,b.day);return !(b.done||b.tracked||b.lock||d<plan.startDate||d>end)});
    }
    const ids=new Map();
    for(const p of plan.subjects){
      if(!sessions.some(s=>s.subject===p.name)) continue;
      let s=db.subjects.find(x=>same(x.name,p.name));
      if(!s){s={id:uid(),name:p.name,color:colors[db.subjects.length%colors.length],goal:0,priority:'Média',topics:[]};db.subjects.push(s)}
      for(const t of p.topics) if(!s.topics.some(x=>same(x.name,t.name))) s.topics.push(newTopic(t.name));
      ids.set(p.name,s.id);
    }
    for(const s of sessions){
      const topic=subj(ids.get(s.subject))?.topics.find(t=>same(t.name,s.topic));
      const b=addBlock(s.date,{shift:s.shift,subject:ids.get(s.subject),topic:topic?.id||'',title:s.title,min:s.minutes,origin:'auto'});
      b.rev=revOf(b);
    }
    week=monday(plan.startDate);plan=null;form=defaults();tab='semana';
  }

  Object.assign(ACTIONS,{
    pMode:m=>{if(mode==='plan'&&$('#pPlan')) form=readForm($('#pPlan'));const changed=mode!==m;mode=m;draw();if(changed)fadeIn(box())},
    pQuick:i=>{const t=$('#pText');t.value=QUICK[i][1]+t.value;t.focus()},
    pDo:()=>decide(true), pRefuse:()=>decide(false),
    pRetry:()=>{if(proposal?.retry&&!pending) request(proposal.body,proposal.conv)},
    pGiveUp:()=>{restore(proposal.body.message);proposal=null;messages.pop();lock();drawMessages()},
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
      modal('Salvar no cronograma',`<p>Adicionar ${plan.sessions.length} sessões?${plan.replace?' As sessões não iniciadas e não travadas do período serão substituídas.':''}</p>`,[['Confirmar',()=>{apply()}]]);
    },
    explainErr:id=>{
      const x=db.errors.find(e=>e.id===id); if(!x) return;
      if(pending||proposal){tab='promete';return render()}
      subject=x.subject;mode='chat';current=null;messages=[];tab='promete';render();draw();
      $('#pText').value=`Explique por que errei esta questão e como não errar de novo.\nQuestão: ${x.q}\nResposta certa: ${x.answer||'não anotada'}\nPor que errei: ${x.why||'não anotado'}`.slice(0,8000);
    },
    noteAsk:id=>{if(pending||proposal){tab='promete';return render()}subject=id;mode='chat';current=null;messages=[];tab='promete';render();draw();$('#pText').value='Analise minhas anotações e faça um resumo, apontando o que preciso revisar.'}
  });
  /* Enter envia; Shift+Enter quebra a linha. sendChat já ignora envio repetido enquanto carrega. */
  box().addEventListener('keydown',e=>{
    if(e.target.id!=='pText'||e.key!=='Enter'||e.shiftKey||e.isComposing) return;
    e.preventDefault();
    if(!e.repeat&&!pending&&!proposal&&e.target.value.trim()) e.target.form.requestSubmit();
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
    reset(){owner=null;mode='chat';conversations=[];messages=[];current=null;subject='';plan=null;form=null;pending=false;proposal=null;draft='';box().innerHTML='';box().hidden=true}
  };
})();
window.afterRender=()=>{caderno.render();promete.render()};
window.onLeave=()=>{caderno.reset();promete.reset()};
