/* Exporta as páginas A4 já diagramadas, sem depender da janela de impressão. */
window.PioneiroPDF = (() => {
  const encoder = new TextEncoder();
  const width = 595.276;
  const height = 841.89;

  function paintPage(page) {
    const canvas = document.createElement('canvas');
    canvas.width = 1588;
    canvas.height = 2246;
    const ctx = canvas.getContext('2d');
    const box = page.getBoundingClientRect();
    const win = page.ownerDocument.defaultView;
    const zoom = box.width / parseFloat(win.getComputedStyle(page).width);
    ctx.scale(canvas.width / box.width, canvas.height / box.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, box.width, box.height);
    const visibleColor = color => color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)';

    function paint(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.nodeValue.trim()) return;
        const style = win.getComputedStyle(node.parentElement);
        ctx.font = `${style.fontStyle} ${style.fontWeight} ${parseFloat(style.fontSize) * zoom}px ${style.fontFamily}`;
        ctx.fillStyle = style.color;
        ctx.textBaseline = 'alphabetic';
        const metrics = ctx.measureText('Ag');
        const baseline = ((metrics.fontBoundingBoxAscent || parseFloat(style.fontSize) * zoom * .8) -
          (metrics.fontBoundingBoxDescent || parseFloat(style.fontSize) * zoom * .2)) / 2;
        const range = page.ownerDocument.createRange();
        let offset = 0, line = null, text = '';
        const draw = () => {
          if (!line || !text.trim()) return;
          const value = style.textTransform === 'uppercase' ? text.toUpperCase() : text;
          ctx.fillText(value, line.left - box.left, line.top - box.top + line.height / 2 + baseline,
            Math.max(1, line.right - line.left));
        };
        for (const character of node.nodeValue) {
          range.setStart(node, offset);
          offset += character.length;
          range.setEnd(node, offset);
          const rect = range.getBoundingClientRect();
          if (character === '\n' || Math.abs(rect.top - (line?.top ?? rect.top)) > 1) {
            draw(); line = null; text = '';
          }
          if (!rect.width || character === '\n') continue;
          line = line ? { ...line, right: rect.right } : {
            left: rect.left, right: rect.right, top: rect.top, height: rect.height
          };
          text += character;
        }
        draw();
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const style = win.getComputedStyle(node);
      const bounds = node.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || !bounds.width || !bounds.height) return;
      const { width: w, height: h } = bounds;
      const x = bounds.left - box.left, y = bounds.top - box.top;
      if (visibleColor(style.backgroundColor)) {
        ctx.fillStyle = style.backgroundColor;
        ctx.fillRect(x, y, w, h);
      }
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const size = parseFloat(style['border' + side + 'Width']) * zoom;
        const color = style['border' + side + 'Color'];
        if (!size || !visibleColor(color)) continue;
        ctx.fillStyle = color;
        if (side === 'Top' || side === 'Bottom') ctx.fillRect(x, side === 'Top' ? y : y + h - size, w, size);
        else ctx.fillRect(side === 'Left' ? x : x + w - size, y, size, h);
      }
      if (node.tagName === 'IMG' && node.naturalWidth) {
        const fit = Math.min(w / node.naturalWidth, h / node.naturalHeight);
        const iw = node.naturalWidth * fit, ih = node.naturalHeight * fit;
        ctx.drawImage(node, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
      } else {
        for (const child of node.childNodes) paint(child);
      }
    }
    paint(page);
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      canvas.width = canvas.height = 1;
      if (blob) resolve(blob);
      else reject(Error('Não foi possível gerar a página do PDF.'));
    }, 'image/jpeg', .91));
  }

  async function create(doc) {
    const pages = [...doc.querySelectorAll('.doc-page')];
    if (!pages.length) throw Error('Aguarde a prévia do documento carregar.');
    await doc.fonts.ready;
    await Promise.all([...doc.images].map(img => img.decode().catch(() => {})));
    const parts = [], offsets = [0];
    let bytes = 0;
    function append(content) {
      const part = typeof content === 'string' ? encoder.encode(content) : content;
      parts.push(part);
      bytes += part.size ?? part.byteLength;
    }
    function object(id, content) {
      offsets[id] = bytes;
      append(`${id} 0 obj\n`);
      for (const part of content) append(part);
      append('\nendobj\n');
    }
    append('%PDF-1.4\n');
    append(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
    object(2, [`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`]);
    for (const [i, page] of pages.entries()) {
      const image = await paintPage(page);
      const id = 3 + 3 * i;
      const commands = `q ${width} 0 0 ${height} 0 0 cm /PageImage Do Q\n`;
      object(id, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /PageImage ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`]);
      object(id + 1, [`<< /Length ${commands.length} >>\nstream\n${commands}endstream`]);
      object(id + 2, [`<< /Type /XObject /Subtype /Image /Width 1588 /Height 2246 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream']);
    }
    const xref = bytes;
    append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
    append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  return { create };
})();
