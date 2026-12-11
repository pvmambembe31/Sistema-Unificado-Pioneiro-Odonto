window.PioneiroSignaturePad = {
  open(role, suggestedName, save) {
    const dialog = document.createElement('dialog');
    dialog.className = 'signature-dialog';
    dialog.innerHTML = `<form>
      <h2>Assinar documento</h2>
      <p class="signature-role"></p>
      <label class="signature-name">Nome de quem vai assinar
        <input name="signer" autocomplete="off" required minlength="2" maxlength="100">
      </label>
      <p class="signature-hint" id="signature-hint" aria-live="polite"></p>
      <canvas id="signature-canvas" width="480" height="170" tabindex="0"
        aria-label="Área de assinatura" aria-describedby="signature-hint"></canvas>
      <p class="error" role="alert"></p>
      <div class="actions">
        <button type="button" class="signature-ok primary" hidden>OK</button>
        <button type="button" class="signature-cancel">Cancelar</button>
        <button type="button" class="signature-clear">Limpar</button>
        <button type="submit" class="primary" disabled>Salvar assinatura</button>
      </div>
    </form>`;
    const form = dialog.querySelector('form');
    dialog.querySelector('.signature-role').textContent = role;
    form.elements.signer.value = suggestedName || '';
    const canvas = dialog.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const submit = dialog.querySelector('[type=submit]');
    const cancel = dialog.querySelector('.signature-cancel');
    const clear = dialog.querySelector('.signature-clear');
    const confirm = dialog.querySelector('.signature-ok');
    const hint = dialog.querySelector('.signature-hint');
    const error = dialog.querySelector('.error');
    let pointer = null, last = null, ink = null, busy = false, drawing = false;
    let dialogScroll = 0, pageScrollX = 0, pageScrollY = 0;

    // Também bloqueia gestos que começam fora da caixa ou usam mais de um dedo.
    const blockGesture = event => {
      if (event.cancelable) event.preventDefault();
    };
    const gestureEvents = ['touchmove', 'wheel', 'gesturestart', 'gesturechange'];
    function setDrawing(locked) {
      if (drawing === locked) return;
      drawing = locked;
      if (locked) {
        form.elements.signer.blur();
        dialogScroll = dialog.scrollTop;
        pageScrollX = window.scrollX;
        pageScrollY = window.scrollY;
        document.body.style.setProperty('--signature-scroll-y', `-${pageScrollY}px`);
        document.body.classList.add('signature-scroll-locked');
        for (const type of gestureEvents) document.addEventListener(type, blockGesture, { capture: true, passive: false });
      } else {
        const capturedPointer = pointer;
        pointer = last = null;
        if (capturedPointer !== null && canvas.hasPointerCapture(capturedPointer)) canvas.releasePointerCapture(capturedPointer);
        for (const type of gestureEvents) document.removeEventListener(type, blockGesture, true);
        document.body.classList.remove('signature-scroll-locked');
        document.body.style.removeProperty('--signature-scroll-y');
        window.scrollTo({ left: pageScrollX, top: pageScrollY, behavior: 'instant' });
      }
      dialog.classList.toggle('signature-drawing', locked);
      confirm.hidden = !locked;
      submit.hidden = clear.hidden = cancel.hidden = locked;
      submit.disabled = locked || !ink;
      hint.textContent = locked ? 'Assine na caixa e toque em OK.' :
        ink ? 'Confira a assinatura. Toque na caixa para continuar desenhando.' : 'Toque na caixa para começar a assinar.';
      dialog.scrollTop = locked ? 0 : dialogScroll;
      if (dialog.open) (locked ? canvas : ink ? submit : canvas).focus({ preventScroll: true });
    }

    function reset() {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#102d49';
      ctx.lineWidth = 3;
      ctx.lineCap = ctx.lineJoin = 'round';
      ink = null;
      submit.disabled = true;
      hint.textContent = 'Toque na caixa para começar a assinar.';
      error.textContent = '';
    }
    function position(event) {
      const bounds = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - bounds.left) * canvas.width / bounds.width,
        y: (event.clientY - bounds.top) * canvas.height / bounds.height
      };
    }
    canvas.onclick = () => { if (!busy) setDrawing(true); };
    canvas.onkeydown = event => {
      if (!drawing && !busy && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        setDrawing(true);
      }
    };
    canvas.onpointerdown = event => {
      if (!drawing || busy || pointer !== null || event.button !== 0) return;
      event.preventDefault();
      pointer = event.pointerId;
      last = position(event);
      canvas.setPointerCapture(pointer);
    };
    canvas.onpointermove = event => {
      if (event.pointerId !== pointer || !last) return;
      const next = position(event);
      if (next.x === last.x && next.y === last.y) return;
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(next.x, next.y);
      ctx.stroke();
      const bounds = ink || { left: last.x, top: last.y, right: last.x, bottom: last.y };
      ink = {
        left: Math.min(bounds.left, last.x, next.x), top: Math.min(bounds.top, last.y, next.y),
        right: Math.max(bounds.right, last.x, next.x), bottom: Math.max(bounds.bottom, last.y, next.y)
      };
      last = next;
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = event => {
      if (event.pointerId === pointer) { pointer = null; last = null; }
    };
    clear.onclick = reset;
    confirm.onclick = () => setDrawing(false);
    cancel.onclick = () => dialog.close();
    dialog.addEventListener('cancel', event => {
      if (drawing || busy) event.preventDefault();
      if (drawing) setDrawing(false);
    });
    dialog.addEventListener('close', () => {
      setDrawing(false);
      dialog.remove();
    }, { once: true });
    form.onsubmit = async event => {
      event.preventDefault();
      if (!ink || busy || drawing) return;
      const name = form.elements.signer.value.trim();
      if (name.length < 2) { error.textContent = 'Preencha o nome de quem assinou.'; return; }
      busy = submit.disabled = clear.disabled = cancel.disabled = true;
      error.textContent = '';
      try {
        const left = Math.max(0, Math.floor(ink.left) - 8), top = Math.max(0, Math.floor(ink.top) - 8);
        const right = Math.min(canvas.width, Math.ceil(ink.right) + 8);
        const bottom = Math.min(canvas.height, Math.ceil(ink.bottom) + 8);
        const crop = document.createElement('canvas');
        crop.width = right - left;
        crop.height = bottom - top;
        crop.getContext('2d').drawImage(canvas, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
        await save(name, crop.toDataURL('image/jpeg', .88));
        dialog.close();
      } catch (err) {
        error.textContent = err.message || 'Não foi possível salvar a assinatura.';
      } finally {
        busy = submit.disabled = clear.disabled = cancel.disabled = false;
      }
    };
    reset();
    document.body.append(dialog);
    dialog.showModal();
  }
};
