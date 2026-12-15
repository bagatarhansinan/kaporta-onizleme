const vehicleDiagram = (() => {
  const statuses = {
    'orijinal': ['original', 'Orijinal'],
    'lokal boyalı': ['local', 'Lokal boyalı'],
    'boyalı': ['painted', 'Boyalı'],
    'değişen': ['replaced', 'Değişen']
  };
  const parts = [
    'Ön Tampon', 'Motor Kaputu', 'Sol Ön Çamurluk', 'Sağ Ön Çamurluk',
    'Sol Ön Kapı', 'Tavan', 'Sağ Ön Kapı', 'Sol Arka Kapı', 'Sağ Arka Kapı',
    'Sol Arka Çamurluk', 'Bagaj Kapağı', 'Sağ Arka Çamurluk', 'Arka Tampon'
  ];
  const diagramParts = [
    'front-bumper', 'front-hood', 'front-left-mudguard', 'front-right-mudguard',
    'front-left-door', 'roof', 'front-right-door', 'rear-left-door', 'rear-right-door',
    'rear-left-mudguard', 'rear-hood', 'rear-right-mudguard', 'rear-bumper'
  ];
  const diagramStatuses = {
    'local-painted': statuses['lokal boyalı'],
    'locally-painted': statuses['lokal boyalı'],
    'locally-painted-new': statuses['lokal boyalı'],
    'local-painted-new': statuses['lokal boyalı'],
    'painted-new': statuses.boyalı,
    'changed-new': statuses.değişen,
    'original-new': statuses.orijinal,
    'original': statuses.orijinal
  };
  // Interior sample and label coordinates on the 430 × 457 reference.
  const regions = [
    [180,81,195,82], [195,130,195,139], [66,115,74,123], [320,115,315,123],
    [80,195,84,216], [195,285,195,290], [300,200,305,216],
    [79,283,84,295], [315,285,305,295], [76,380,79,371],
    [150,380,195,384], [315,370,315,376], [180,416,195,419]
  ];
  const palette = { original: '#cccccc', painted: '#4684c6', local: '#fa9351',
    replaced: '#fb5a42', unknown: '#aaa8a1' };
  const labels = { original: '', painted: 'B', local: 'LB', replaced: 'D', unknown: '?' };
  let template;
  async function loadTemplate() {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = chrome.runtime.getURL('kaporta.png');
    await image.decode();
    const base = document.createElement('canvas');
    base.width = image.naturalWidth;
    base.height = image.naturalHeight;
    const ctx = base.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const neutral = ctx.getImageData(0, 0, base.width, base.height);
    const pixels = neutral.data;
    const visited = new Uint8Array(base.width * base.height);
    let regionId = 0;
    // Follow contiguous panel paint so wheels, glass and panel seams stay intact.
    const masks = regions.map(([x,y]) => {
      const seed = y * base.width + x;
      const stack = [seed];
      regionId++;
      const path = new Path2D();
      while (stack.length) {
        const i = stack.pop();
        if (visited[i]) continue;
        const diff = Math.max(
          Math.abs(pixels[4*i] - pixels[4*seed]),
          Math.abs(pixels[4*i+1] - pixels[4*seed+1]),
          Math.abs(pixels[4*i+2] - pixels[4*seed+2])
        );
        if (diff > 6) continue;
        visited[i] = regionId;
        const px = i % base.width, py = Math.floor(i / base.width);
        if (px > 0) stack.push(i-1);
        if (px+1 < base.width) stack.push(i+1);
        if (py > 0) stack.push(i-base.width);
        if (py+1 < base.height) stack.push(i+base.width);
      }
      for (let y = 0; y < base.height; y++) {
        const offset = y * base.width;
        for (let x = 0; x < base.width;) {
          if (visited[offset + x] !== regionId) {
            x++;
            continue;
          }
          const start = x++;
          while (x < base.width && visited[offset + x] === regionId) x++;
          path.rect(start, y, x - start, 1);
        }
      }
      return path;
    });
    // Remove the sample paint even on antialiased edges outside the solid masks.
    for (let i = 4 * 50 * base.width; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (b <= r && r - g <= 5) continue; // neutral pixels and cream background
      const gray = Math.round((r + g + b) / 3);
      const edge = Math.max(204, Math.min(251, gray));
      neutral.data.fill(edge, i, i + 3);
    }
    ctx.putImageData(neutral, 0, 0);
    return { base, masks };
  }

  const cropTop = 44;
  async function paintDiagram(canvas, values) {
    template ??= loadTemplate().catch(error => { template = null; throw error; });
    const { base, masks } = await template;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(0, -cropTop);
    ctx.drawImage(base, 0, 0);
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    regions.forEach(([, ,x,y], i) => {
      const style = values.get(parts[i])?.[0] || 'unknown';
      ctx.fillStyle = palette[style];
      ctx.fill(masks[i]);
      // Sample lettering is fully inside each of these small paint areas.
      ctx.fillRect(x-8, y-6, 16, 12);
      ctx.fillStyle = '#fff';
      ctx.fillText(labels[style], x, y);
    });
    ctx.restore();
  }
  const normalize = value => value.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  function readDetails(doc) {
    const result = new Map();
    for (const group of doc.querySelectorAll('ul, ol')) {
      if (group.closest('#classifiedDescription, .classifiedDescription')) continue;
      const items = [...group.children].filter(node => node.matches('li'));
      const heading = group.previousElementSibling?.textContent || '';
      const candidates = [heading, items[0]?.textContent || ''];
      let status = candidates.map(normalize)
        .map(label => label.replace(/\s*:\s*$/, '').replace(/ parçalar(?:ı)?$/, ''))
        .map(label => Object.hasOwn(statuses, label) ? statuses[label] : null)
        .find(Boolean);
      for (const item of items) {
        const label = normalize(item.textContent);
        if (item.classList.contains('pair-title')) {
          const category = label.replace(/\s*:\s*$/, '').replace(/ parçalar(?:ı)?$/, '');
          status = Object.hasOwn(statuses, category) ? statuses[category] : null;
          continue;
        }
        if (!status) continue;
        const part = parts.find(name => normalize(name) === label)
          || (label === 'ön kaput' ? 'Motor Kaputu' : null);
        if (part) result.set(part, status);
      }
    }
    for (const tile of doc.querySelectorAll('.car-parts > div')) {
      const index = diagramParts.findIndex(key => tile.classList.contains(key));
      const state = Object.keys(diagramStatuses).find(key => tile.classList.contains(key));
      const marker = normalize(tile.textContent.trim() || tile.getAttribute('title') || '');
      if (index !== -1 && (marker === 'lb' || marker === 'lokal boyalı')) {
        result.set(parts[index], statuses['lokal boyalı']);
        continue;
      }
      if (index !== -1 && state) result.set(parts[index], diagramStatuses[state]);
    }
    let damage = '';
    for (const row of doc.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr')) {
      const label = row.querySelector('strong, th, td:first-child, label');
      if (!label || !/^ağır hasar (?:kayıtlı|kaydı)(?: mı| var mı)?[?: ]*$/.test(normalize(label.textContent))) continue;
      damage = row.textContent.slice(row.textContent.indexOf(label.textContent) + label.textContent.length)
        .replace(/^\s*:?\s*/, '').trim();
      if (damage) break;
    }
    return { parts: result, damage };
  }

  const legendEntries = [
    ['painted', 'B', 'Boyalı'],
    ['local', 'LB', 'Lokal'],
    ['replaced', 'D', 'Değişen']
  ];

  function createLegend() {
    const legend = document.createElement('div');
    legend.className = 'kp-legend';
    for (const [style, code, label] of legendEntries) {
      const item = document.createElement('span');
      item.className = 'kp-legend-item';
      const swatch = document.createElement('span');
      swatch.className = 'kp-swatch';
      swatch.style.background = palette[style];
      swatch.textContent = code;
      item.append(swatch, document.createTextNode(label));
      legend.append(item);
    }
    return legend;
  }

  function createCanvas(values) {
    const diagram = document.createElement('canvas');
    diagram.className = 'kp-car';
    diagram.width = 430;
    diagram.height = 457 - cropTop;
    diagram.setAttribute('role', 'img');
    diagram.setAttribute('aria-label', parts.map(name => name + ': ' +
      (values.get(name)?.[1] || 'Belirtilmemiş')).join(', '));
    paintDiagram(diagram, values).catch(() => {
      diagram.replaceWith(document.createTextNode(diagram.getAttribute('aria-label')));
    });
    return diagram;
  }
  return { readDetails, createLegend, createCanvas, statuses, partCount: parts.length };
})();
