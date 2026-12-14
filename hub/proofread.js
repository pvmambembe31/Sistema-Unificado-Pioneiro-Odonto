/* Revisão de português nos campos de texto livre. */
(() => {
  const states = new WeakMap();
  const checkedForms = new WeakSet();
  const savingForms = new WeakSet();
  const applying = new WeakSet();
  let retryAfter = 0, lane = 0;
  const queues = [Promise.resolve(), Promise.resolve()];

  function stateFor(field) {
    if (!states.has(field)) states.set(field, { dirty: false, checked: null, task: null });
    return states.get(field);
  }

  function protectedRanges(text) {
    const ranges = [];
    const token = /[\p{L}\p{N}][\p{L}\p{M}\p{N}._@/+:-]*/gu;
    for (const match of text.matchAll(token)) {
      const word = match[0].replace(/[.:]+$/, '');
      if (/[\d@_/+]/.test(word) || /\p{Lu}.*\p{Lu}/u.test(word) ||
          /^[\p{Ll}]+\p{Lu}/u.test(word)) ranges.push([match.index, match.index + word.length]);
    }
    const protectedTerms = new Set();
    for (const record of [...(data.clients||[]), ...(data.equipment||[]), ...(data.employees||[]), ...(data.orders||[])]) {
      for (const term of [record.name, record.contact, record.brand, record.model, record.serial, record.technician]) {
        if (typeof term === 'string' && term.trim().length >= 2) protectedTerms.add(term.trim());
      }
    }
    for (const term of protectedTerms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp('(^|[^\\p{L}\\p{N}])('+escaped+')(?![\\p{L}\\p{N}])','giu');
      for (const match of text.matchAll(pattern)) {
        const start = match.index + match[1].length;
        ranges.push([start, start+match[2].length]);
      }
    }
    return ranges;
  }

  function changesFor(text, matches) {
    const ranges = protectedRanges(text);
    return matches.flatMap(match => {
      const {offset, length, rule} = match;
      if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 ||
          length < 0 || offset+length > text.length) return [];
      if (ranges.some(([start,end]) => offset < end && offset+Math.max(1,length) > start)) return [];
      const original = text.slice(offset,offset+length);
      const values = [...new Set((match.replacements||[]).map(item=>item.value)
        .filter(value=>typeof value==='string' && value!==original && value.length<=180))];
      if (!values.length) return [];
      const replacement = values[0];
      const singleWord = /^[\p{Ll}\p{M}]{2,}$/u;
      const auto = values.length===1 && (
        (rule?.issueType==='misspelling' && singleWord.test(original) && singleWord.test(replacement)) ||
        (rule?.issueType==='typographical' && original.replace(/\s+/g,'')===replacement.replace(/\s+/g,''))
      );
      return [{offset,length,original,values,auto}];
    }).sort((a,b)=>a.offset-b.offset || b.length-a.length);
  }

  function updateField(field,value) {
    applying.add(field);
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    applying.delete(field);
  }

  function showSuggestions(field,state,suggestions) {
    state.panel?.remove();
    state.panel=null;
    if (!suggestions.length) return;
    const panel=document.createElement('div');
    panel.className='proofread-panel';
    panel.setAttribute('aria-label','Sugestões de português');
    for (const change of suggestions.slice(0,6)) {
      const line=document.createElement('div');
      const label=document.createElement('span');
      label.textContent=change.original ? 'Revisar “'+change.original+'”' : 'Sugestão de pontuação';
      line.append(label);
      for (const replacement of change.values.slice(0,3)) {
        const button=document.createElement('button');
        button.type='button';
        button.textContent=replacement?'Corrigir para “'+replacement+'”':'Remover trecho';
        button.onclick=()=>{
          if (field.value!==state.checked) return;
          const value=field.value.slice(0,change.offset)+replacement+field.value.slice(change.offset+change.length);
          if (field.maxLength>=0 && value.length>field.maxLength) return;
          updateField(field,value);
          state.checked=null;
          state.panel?.remove();
          void review(field);
        };
        line.append(button);
      }
      panel.append(line);
    }
    field.after(panel);
    state.panel=panel;
  }

  async function runReview(field,state,text) {
    try {
      const {matches}=await api('proofread',{method:'POST',body:{text},signal:AbortSignal.timeout?.(4500)});
      if (!field.isConnected || text!==field.value) return;
      const changes=changesFor(text,matches);
      let value=text, last=-1;
      const automatic=[];
      for (const match of changes) {
        if (!match.auto || match.offset<last) continue;
        const delta=match.values[0].length-match.length;
        if (field.maxLength>=0 && value.length+delta>field.maxLength) continue;
        const shift=value.length-text.length;
        value=value.slice(0,match.offset+shift)+match.values[0]+value.slice(match.offset+shift+match.length);
        automatic.push({...match,delta});
        last=match.offset+Math.max(1,match.length);
      }
      if (value!==text) updateField(field,value);
      state.checked=value;
      const pending=changes.filter(change=>!change.auto && !automatic.some(fix=>
        change.offset<fix.offset+Math.max(1,fix.length) && fix.offset<change.offset+Math.max(1,change.length)
      )).map(change=>({...change,offset:change.offset+automatic.reduce((shift,fix)=>
        shift+(fix.offset<change.offset?fix.delta:0),0)}));
      showSuggestions(field,state,pending);
    } catch (error) {
      if ([404,503].includes(error.status)) retryAfter=Date.now()+15000;
    }
  }

  function review(field) {
    const state=stateFor(field);
    const text=field.value;
    if (!state.dirty || !text.trim() || state.checked===text || Date.now()<retryAfter) return;
    if (state.task?.text===text) return state.task.promise;
    const task={text};
    const slot=lane++%queues.length;
    task.promise=queues[slot].then(()=>{
      if(field.isConnected && field.value===text && Date.now()>=retryAfter) return runReview(field,state,text);
    }).finally(()=>{if(state.task===task)state.task=null;});
    queues[slot]=task.promise;
    state.task=task;
    return task.promise;
  }

  document.addEventListener('input',event=>{
    const field=event.target;
    if (!field.matches?.('[data-proofread]') || applying.has(field)) return;
    const state=stateFor(field);
    state.dirty=true;
    state.checked=null;
    state.panel?.remove();
    state.panel=null;
    if(field.form)checkedForms.delete(field.form);
  });

  document.addEventListener('focusout',event=>{
    if(event.target.matches?.('[data-proofread]')) void review(event.target);
  });

  document.addEventListener('submit',async event=>{
    const form=event.target;
    if (checkedForms.has(form)) {checkedForms.delete(form);return;}
    const fields=[...form.querySelectorAll('[data-proofread]')].filter(field=>stateFor(field).dirty);
    if (!fields.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (savingForms.has(form)) return;
    savingForms.add(form);
    const submitter=event.submitter;
    let resumed=false;
    if (submitter) submitter.disabled=true;
    try {
      await Promise.all(fields.map(review));
      if (!form.isConnected || !form.closest('dialog')?.open) return;
      checkedForms.add(form);
      const pending=form.querySelector('.proofread-panel');
      if(pending && !form.dataset.proofreadOffered){
        form.dataset.proofreadOffered='true';
        pending.scrollIntoView({block:'nearest'});
        pending.querySelector('button')?.focus({preventScroll:true});
        toast('Há sugestões de português. Revise ou toque em Salvar de novo.');
        return;
      }
      if(submitter)submitter.disabled=false;
      resumed=true;
      try{form.requestSubmit(submitter||undefined);}finally{checkedForms.delete(form);}
    } finally {
      if(submitter&&!resumed)submitter.disabled=false;
      savingForms.delete(form);
    }
  },true);
})();
