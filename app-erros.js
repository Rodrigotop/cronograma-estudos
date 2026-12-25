'use strict';
/* ========== Análise de erros por print ==========
   A IA só sugere. Nada entra no cronograma antes de o aluno revisar e aprovar. */
(()=>{
  const RESULTS={erro:'Errei',acerto:'Acertei',incerto:'Incerto',anulada:'Anulada ou em branco'};
  let run=0, result=null;
  const dlg=()=>$('#dlg');
  const close=()=>{run++;result=null;dlg().close()};
  const subjectByName=n=>db.subjects.find(s=>norm(s.name)===norm(n));
  const area=(label,name,value,max=3000)=>`<label>${label}<textarea name="${name}" maxlength="${max}">${esc(value)}</textarea></label>`;
  const topicOptions=(sid,name)=>{
    const s=subj(sid), found=s?.topics.find(t=>norm(t.name)===norm(name));
    return '<option value="">Sem assunto</option>'+(s?.topics||[]).map(t=>`<option value="${esc(t.id)}" ${t===found?'selected':''}>${esc(t.name)}</option>`).join('')
      +(s&&name&&!found?`<option value="+">Criar assunto: ${esc(name)}</option>`:'');
  };

  function open(body){
    const d=dlg();d.classList.add('wide');
    d.innerHTML=`<form><h3>Analisar print</h3>${body}</form>`;
    if(!d.open) d.showModal();
    icons();
    return d.querySelector('form');
  }
  function pick(message=''){
    result=null;
    const f=open(`${message?`<p style="color:var(--no)">${esc(message)}</p>`:''}
      <label class="dropzone">Imagem ou PDF da questão, gabarito ou lista<input type="file" name="print" accept="image/png,image/jpeg,image/webp,application/pdf" required></label>
      <p class="mut">O arquivo vai para o Google Gemini e não é guardado no seu banco. No plano gratuito, o Google pode usar o conteúdo, inclusive com revisão humana.</p>
      <div class="row"><button class="primary">${ic('sparkles')} Analisar</button><button type="button" data-x>Cancelar</button></div>`);
    f.querySelector('[data-x]').onclick=close;
    f.onsubmit=e=>{e.preventDefault();analyze(f.elements.print.files[0])};
  }

  async function analyze(original){
    if(!original) return;
    const mine=++run, session=epoch, alive=()=>mine===run&&session===epoch&&dlg().open;
    open(`<p class="mut" aria-live="polite">Analisando o print…</p><button type="button" data-x>Cancelar</button>`).querySelector('[data-x]').onclick=close;
    try{
      const file=await shrinkImage(original);
      if(file.size>6*1024*1024) return alive()&&pick('Arquivo grande demais (máximo de 6 MB).');
      const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(file)});
      if(dirty()) await runSync('auto'); /* a IA usa as matérias salvas no banco */
      const {data:out}=await http.post('/api/promete/analisar-print',{files:[{name:file.name,mimeType:file.type,data}]},{timeout:200000});
      if(!alive()) return;
      if(!out.itens.length) return pick('Não consegui ler nenhuma questão nesse arquivo. Tente um print mais nítido.');
      result=out;preview();
    }catch(e){
      if(!alive()) return;
      if(e.response?.status===401) return leave('Sua sessão expirou. Entre novamente.');
      if(e.response?.data?.code==='CSRF') renewCsrf(epoch);
      pick(errorText(e));
    }
  }

  function itemHtml(it,i){
    const sid=subjectByName(it.disciplina)?.id||'', twin=similarError(it.questao_resumida);
    return `<details class="card" data-item="${i}" ${it.resultado==='acerto'?'':'open'}><summary><b>Questão ${esc(it.numero||i+1)}</b> <span class="mut">marcada ${esc(it.alternativa_marcada||'?')} · gabarito ${esc(it.gabarito||'?')}</span></summary>
      ${twin?'<p style="color:var(--no)">Já existe uma questão parecida no caderno.</p>':''}
      <label class="row"><input type="checkbox" name="use${i}" ${['erro','acerto'].includes(it.resultado)&&!twin?'checked':''}> Incluir ao aprovar</label>
      ${select('Resultado','result'+i,Object.entries(RESULTS),it.resultado)}
      ${select('Matéria','subject'+i,[['','Escolha a matéria'],...subjectOpts()],sid)}
      <label>Assunto<select name="topic${i}">${topicOptions(sid,it.assunto)}</select></label>
      ${area('Questão (resumida)','q'+i,it.questao_resumida)}
      ${area('Resposta certa','answer'+i,it.resposta_certa)}
      ${area('Por que errei (sugestão da IA)','why'+i,it.motivo_curto,1000)}
      ${select('Tipo de erro','kind'+i,Object.entries(ERROR_KINDS),it.tipo_erro)}
      ${area('O que fazer (um por linha)','todo'+i,it.o_que_fazer.join('\n'),900)}
      ${area('O que não fazer (um por linha)','avoid'+i,it.o_que_nao_fazer.join('\n'),900)}
      ${area('Gatilho de prova','trigger'+i,it.gatilho_de_prova,300)}
      ${select('Prioridade (5 = mais grave)','priority'+i,[1,2,3,4,5].map(n=>[n,n]),it.prioridade)}
    </details>`;
  }
  function preview(){
    const items=result.itens, count=r=>items.filter(i=>i.resultado===r).length;
    const f=open(`<p>${esc(result.banca||'Banca não identificada')} · ${items.length} questão(ões): ${count('erro')} erro(s), ${count('acerto')} acerto(s), ${count('incerto')+count('anulada')} sem resultado.</p>
      ${result.revisar?'<p style="color:var(--no)">Confira com atenção: houve leitura duvidosa. Itens incertos só entram se você definir o resultado.</p>':''}
      ${items.map(itemHtml).join('')}
      <label class="row"><input type="checkbox" name="perf" checked> Lançar acertos e erros no desempenho</label>
      <label class="row"><input type="checkbox" name="mark" checked> Marcar assuntos errados como "Revisar"</label>
      <div class="row" style="margin-top:12px"><button class="primary">Aprovar e salvar</button><button type="button" data-x>Descartar</button></div>`);
    f.querySelector('[data-x]').onclick=close;
    f.onchange=e=>{
      const name=e.target.name||'', i=name.replace(/^\D+/,'');
      if(name.startsWith('subject')) f.elements['topic'+i].innerHTML=topicOptions(e.target.value,items[i].assunto);
      if(name.startsWith('result')) f.elements['use'+i].checked=['erro','acerto'].includes(e.target.value);
    };
    f.onsubmit=e=>{e.preventDefault();approve(f)};
  }

  function approve(f){
    const v=(n,i)=>f.elements[n+i].value.trim(), lines=t=>t.split('\n').map(x=>x.trim()).filter(Boolean);
    const chosen=result.itens.map((it,i)=>i).filter(i=>f.elements['use'+i].checked&&['erro','acerto'].includes(v('result',i)));
    if(!chosen.length) return toast('Marque ao menos uma questão com resultado "Errei" ou "Acertei".');
    /* Valida tudo antes de gravar qualquer coisa. */
    for(const i of chosen){
      const bad=!subj(v('subject',i))?'Escolha a matéria':v('result',i)==='erro'&&!v('q',i)?'Escreva a questão':'';
      if(bad){const d=f.querySelector(`[data-item="${i}"]`);d.open=true;d.scrollIntoView({block:'nearest'});return toast(`${bad} da questão ${result.itens[i].numero||i+1}.`)}
    }
    const score=new Map(), created=new Map();let saved=0;
    for(const i of chosen){
      const s=subj(v('subject',i)), wrong=v('result',i)==='erro';
      let topic=v('topic',i);
      if(topic==='+'){
        const name=result.itens[i].assunto, key=s.id+'|'+norm(name);
        if(!created.has(key)){
          let t=s.topics.find(t=>norm(t.name)===norm(name));
          if(!t){t={id:uid(),name,status:STATUS[0],checks:[false,false,false,false,false],theoryDate:''};s.topics.push(t)}
          created.set(key,t.id);
        }
        topic=created.get(key);
      }
      const key=s.id+'|'+topic, total=score.get(key)||{subject:s.id,topic,total:0,right:0};
      total.total++;if(!wrong) total.right++;score.set(key,total);
      if(!wrong) continue;
      db.errors.push({id:uid(),date:today(),subject:s.id,topic,q:v('q',i),answer:v('answer',i),why:v('why',i),step:0,due:add(today(),1),
        kind:v('kind',i),todo:lines(v('todo',i)),avoid:lines(v('avoid',i)),trigger:v('trigger',i),priority:+v('priority',i)});
      saved++;
      if(f.elements.mark.checked){const t=s.topics.find(t=>t.id===topic);if(t) t.status=STATUS[2]}
    }
    if(f.elements.perf.checked) for(const x of score.values()) db.questions.push({id:uid(),date:today(),...x});
    close();commit();
    toast(`${saved} erro(s) salvo(s) no caderno.`);
  }

  ACTIONS.printErr=()=>db.subjects.length?pick():toast('Cadastre uma matéria primeiro.');
  /* Esc fecha a janela: descarta a análise em andamento. */
  dlg().addEventListener('close',()=>{run++;result=null});
})();
