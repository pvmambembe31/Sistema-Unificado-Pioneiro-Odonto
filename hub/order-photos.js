const ORDER_PHOTO_LIMIT = 8;

async function loadOrderPhotos(id) {
  return api(`orders/${id}/photos`);
}

async function prepareOrderPhoto(file) {
  if (!file.size || file.size > 25 * 1024 * 1024) throw Error('Use uma foto de até 25 MB.');
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('Não foi possível ler a foto.'));
      reader.readAsDataURL(file);
    });
    image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw Error('Não foi possível abrir a foto. Tente JPEG, PNG ou WebP.'); }
  }
  const canvas = document.createElement('canvas');
  let scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  try {
    for (const quality of [.86, .77, .68, .63, .6]) {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL('image/jpeg', quality);
      if (encoded.length <= 205000) return { image: encoded, caption: '' };
      scale *= .86;
    }
    throw Error('Não foi possível reduzir a foto. Tente outra imagem.');
  } finally {
    image.close?.();
    canvas.width = canvas.height = 1;
  }
}

function previewOrderPhoto(photo, index) {
  const lightbox = document.createElement('dialog');
  lightbox.className = 'order-photo-lightbox';
  lightbox.innerHTML = `<div class="row"><h2>Foto ${index + 1}</h2>
    <button type="button" aria-label="Fechar foto">Fechar</button></div>
    <img src="${esc(photo.image)}" alt="Foto ${index + 1} da ordem de serviço">
    ${photo.caption ? `<p>${esc(photo.caption)}</p>` : ''}`;
  lightbox.querySelector('button').onclick = () => lightbox.close();
  lightbox.addEventListener('close', () => lightbox.remove(), { once: true });
  document.body.append(lightbox);
  lightbox.showModal();
}

function orderPhotoFields(writable = true) {
  return `
    ${writable ? `<p class="muted">Registre a vista geral do equipamento e os pontos verificados. Você pode anexar até 8 fotos.</p>
    <div class="order-photo-pickers">
      <button type="button" data-pick="camera">Tirar foto</button>
      <button type="button" data-pick="gallery">Escolher fotos</button>
      <input type="file" name="camera" accept="image/*" capture="environment" hidden>
      <input type="file" name="gallery" accept="image/*" multiple hidden>
    </div>` : ''}
    <div class="order-photo-grid"></div>
    <p class="error" role="alert"></p>
  `;
}

function mountOrderPhotoFields(panel, photos, { writable = true, onBusy = () => {} } = {}) {
  const grid = panel.querySelector('.order-photo-grid');
  const error = panel.querySelector('.error');
  let busy = false;

  function draw() {
    grid.innerHTML = photos.length ? photos.map((photo, i) => `<article class="order-photo-card">
      <button type="button" class="order-photo-image" data-preview="${i}" aria-label="Ampliar foto ${i + 1}">
        <img src="${esc(photo.image)}" alt="Foto ${i + 1} da ordem de serviço">
      </button>
      ${writable ? `<label>Legenda da foto ${i + 1}
        <input data-proofread lang="pt-BR" spellcheck="true" data-caption="${i}" maxlength="240" value="${esc(photo.caption)}" placeholder="Ex.: conector esquerdo sem dano aparente">
      </label><button type="button" class="danger-text" data-remove="${i}">Remover</button>` :
        `<p>${esc(photo.caption || 'Sem legenda')}</p>`}
    </article>`).join('') : '<p class="muted">Nenhuma foto anexada.</p>';
    grid.querySelectorAll('[data-preview]').forEach(button => {
      const i = Number(button.dataset.preview);
      button.onclick = () => previewOrderPhoto(photos[i], i);
    });
    grid.querySelectorAll('[data-caption]').forEach(input => {
      input.oninput = () => { photos[Number(input.dataset.caption)].caption = input.value; };
    });
    grid.querySelectorAll('[data-remove]').forEach(button => {
      button.onclick = () => { photos.splice(Number(button.dataset.remove), 1); draw(); };
    });
    drawButtons();
  }

  function drawButtons() {
    panel.querySelectorAll('[data-pick]').forEach(button => {
      button.disabled = busy || photos.length >= ORDER_PHOTO_LIMIT;
    });
    panel.querySelectorAll('[data-caption],[data-remove]').forEach(control => {
      control.disabled = busy;
    });
    onBusy(busy);
  }

  panel.querySelectorAll('[data-pick]').forEach(button => {
    const input = panel.querySelector(`input[name="${button.dataset.pick}"]`);
    button.onclick = () => input.click();
    input.onchange = async () => {
      const files = [...input.files];
      input.value = '';
      const spots = ORDER_PHOTO_LIMIT - photos.length;
      busy = true;
      error.textContent = '';
      drawButtons();
      const failures = [];
      for (const file of files.slice(0, spots)) {
        try { photos.push(await prepareOrderPhoto(file)); }
        catch (err) { failures.push(err.message); }
      }
      busy = false;
      error.textContent = [files.length > spots ? 'Apenas 8 fotos podem ser anexadas.' : '', ...new Set(failures)].filter(Boolean).join(' ');
      draw();
    };
  });
  draw();
  return {
    get busy() { return busy; },
    setBusy(value) { busy = value; drawButtons(); }
  };
}

async function editOrderPhotos(id) {
  let bundle;
  try { bundle = await loadOrderPhotos(id); }
  catch (error) {
    if (error.status === 404) throw Error('Atualize o HUB no Debian para anexar fotos à OS.');
    throw error;
  }
  const { order, photos } = bundle;
  const writable = can('orders', true);
  dialog(`Fotos da ${num(order)}`, `<form id="order-photo-form">
    <div class="order-photo-fields">${orderPhotoFields(writable)}</div>
    ${writable ? `<p class="muted">Se a OS já foi assinada, qualquer alteração nas fotos ou legendas exige novas assinaturas.</p>
      <div class="actions"><button type="submit" class="primary">Salvar fotos</button></div>` : ''}
  </form>`);
  const panel = $('#order-photo-form');
  const error = panel.querySelector('.error');
  const submit = panel.querySelector('[type=submit]');
  const editor = mountOrderPhotoFields(panel.querySelector('.order-photo-fields'), photos, {
    writable, onBusy: value => { if (submit) submit.disabled = value; }
  });
  let lastPayload = '', requestKey = crypto.randomUUID();
  panel.onsubmit = async event => {
    event.preventDefault();
    if (!writable || editor.busy) return;
    editor.setBusy(true);
    error.textContent = '';
    try {
      await reviewFormText(panel);
      const payload = JSON.stringify(photos);
      if (lastPayload && payload !== lastPayload) requestKey = crypto.randomUUID();
      lastPayload = payload;
      const saved = await api(`orders/${id}/photos`, {
        method: 'PUT', body: { photos },
        headers: { 'Idempotency-Key': requestKey, 'If-Match': String(order.version) }
      });
      const cached = data.orders?.find(item => item.id === id);
      if (cached) Object.assign(cached, order, { version: saved.version });
      if (panel.isConnected) $('#modal').close();
      toast('Fotos salvas na OS.');
    } catch (err) {
      error.textContent = err.message;
    } finally {
      editor.setBusy(false);
    }
  };
}
