const comparisonUI = (() => {
  const housing = document.body.classList.contains('housing');
  const modal = document.querySelector('#insight');
  const decision = document.querySelector('#decision');
  const sorter = document.querySelector('#sort');
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
  const number = value => format.format(value);
  let reference;
  let redraw;

  function el(tag, text, style) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (style) node.className = style;
    return node;
  }

  function dialog(title) {
    const close = el('button', 'Kapat ×', 'close');
    close.onclick = () => modal.close();
    const heading = el('h2',title);
    heading.id = 'insight-title';
    modal.replaceChildren(close,heading);
    modal.showModal();
  }

  function sort(entries, scores) {
    const option = sorter.querySelector('[value="score"]');
    option.disabled = !scores?.size;
    if (sorter.value !== 'score') return entries;
    if (!scores?.size) {
      sorter.selectedIndex = 0;
      return entries;
    }
    const rating = key => {
      const score = scores.get(key);
      return Number(String(score?.score ?? score?.value ?? 0).replace(',','.'));
    };
    return [...entries].sort(([a],[b]) => rating(b) - rating(a));
  }

  const price = item => housing ? item.price : parseNumber(item.fields?.Fiyat);
  const km = item => parseNumber(item.fields?.KM, 0);
  const total = item => Number.isFinite(item.monthly) ? price(item) + 12 * item.monthly : null;
  const metrics = housing ? {
    'Satış fiyatı':[price,' TL'], 'Aylık kira':[price,' TL'],
    'Brüt m² fiyatı':[item => unitPrice(item,'grossArea'),' TL'],
    'Net m² fiyatı':[item => unitPrice(item,'area'),' TL'],
    'Aidat / ay':[item => item.dues,' TL'], 'Giriş maliyeti':[item => entryCost(item),' TL'],
    'Net alan':[item => item.area,' m²',true], 'Brüt alan':[item => item.grossArea,' m²',true]
  } : {
    'Fiyat':[price,' TL'], 'KM':[km,' km'], 'Yıl':[item => Number(item.fields?.Yıl) || null,' yıl',true],
    'Aylık gider':[item => item.monthly,' TL'], 'İlk yıl toplamı':[total,' TL']
  };

  function summary(entries) {
    dialog('Karar özeti');
    modal.append(el('p','Yalnızca kayıtlı veriler karşılaştırılır. Eksik değerler sıralamaya girmez.'));
    const names = housing ? (entries[0][1].type === 'rent'
      ? ['Aylık kira','Giriş maliyeti','Net alan'] : ['Satış fiyatı','Net m² fiyatı','Net alan','Aidat / ay'])
      : ['Fiyat','KM','Yıl','İlk yıl toplamı'];
    for (const name of names) {
      const [read,unit,max] = metrics[name];
      const known = entries.filter(([,item]) => Number.isFinite(read(item)));
      if (known.length < 2) continue;
      const best = (max ? Math.max : Math.min)(...known.map(([,item]) => read(item)));
      const winners = known.filter(([,item]) => read(item) === best);
      const label = winners.length === known.length ? 'Eşit' : name === 'Yıl' ? 'En yeni' : max ? 'En yüksek' : 'En düşük';
      modal.append(el('h3', name + ' · ' + label + ' (' + known.length + '/' + entries.length + ')'),
        el('strong',name === 'Yıl' ? String(best) : number(best) + unit),
        el('p',winners.map(([,item])=>item.title).join(' · ')));
    }
    if (!modal.querySelector('h3')) modal.append(el('p','Ortak sayısal bilgi bulunan en az iki ilan gerekiyor.'));
    if (!housing) modal.append(el('p','İlk yıl toplamı, ilan fiyatına girdiğin aylık giderin 12 katını ekler.'));
  }

  function start(entries, render) {
    redraw = render;
    if (!entries.some(([key])=>key === reference)) reference = entries[0]?.[0];
    decision.disabled = entries.length < 2;
    decision.onclick = () => summary(entries);
  }

  function editBudget(key, item) {
    dialog('Aylık gider tahmini');
    modal.append(el('p',item.title),el('p','Yakıt, bakım, vergi ve sigorta dahil aylık bütçeni TL olarak gir. Silmek için boş bırak.'));
    const form = document.createElement('form');
    const input = document.createElement('input');
    Object.assign(input,{type:'number',min:'0',max:'100000000',step:'0.01',value:item.monthly ?? ''});
    input.setAttribute('aria-label','Aylık gider (TL)');
    const save = el('button','Kaydet','primary');
    form.append(input,save);
    modal.append(form);
    input.focus();
    form.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        const store = chrome.storage.local;
        const current = (await store.get(key))[key];
        if (!current) return modal.close();
        await store.set({[key]:{...current,monthly:input.value === '' ? null : input.valueAsNumber}});
        modal.close();
      } catch {
        save.disabled = false;
        save.textContent = 'Tekrar dene';
      }
    };
  }

  function addCosts(body, entries) {
    for (const name of ['İlk yıl toplamı','Aylık gider']) {
      const monthly = name === 'Aylık gider';
      const values = entries.map(([,item])=>metrics[name][0](item));
      if (!monthly && values.every(v=>!Number.isFinite(v))) continue;
      if (document.querySelector('#diff').checked && entries.length > 1 && new Set(values).size === 1) continue;
      const row = body.insertRow(0);
      row.append(el('th',name));
      entries.forEach(([key,item],i)=>{
        const cell = row.insertCell();
        const amount = Number.isFinite(values[i]) ? number(values[i]) + ' TL' : '';
        if (monthly) {
          const button = el('button',amount || '+ Gider gir','edit-cost');
          button.onclick = () => editBudget(key,item);
          cell.append(button);
        } else cell.textContent = amount || 'Hesaplanamadı';
      });
    }
  }

  function finish(entries) {
    const table = document.querySelector('table');
    const head = table.tHead.rows[0];
    const body = table.tBodies[0];
    const index = entries.findIndex(([key])=>key === reference);
    const base = entries[index][1];
    table.style.minWidth = (175 + entries.length * 267) + 'px';
    head.cells[0].replaceChildren(el('b',String(entries.length).padStart(2,'0'),'count'),
      el('strong','Seçili ilan'),el('p','Farklar seçtiğin referansa göre gösterilir.'));
    entries.forEach(([key,item],i)=>{
      const cell = head.cells[i+1];
      const pin = el('button',key === reference ? '⚑ Referans' : '⚐ Referans seç','pin');
      pin.setAttribute('aria-pressed',String(key === reference));
      pin.onclick = async () => {
        reference = key;
        await redraw();
        table.querySelector('.pin[aria-pressed="true"]')?.focus({preventScroll:true});
      };
      cell.prepend(pin);
      if (housing) {
        const image = document.createElement('img');
        image.src = 'icons/house.svg';
        image.alt = '';
        image.className = 'building';
        pin.after(image);
        cell.querySelector('.home-name').after(el('span',money(item.price),'car-head-price'));
      }
    });
    if (!housing) addCosts(body,entries);
    const priority = housing ? ['Satış fiyatı','Aylık kira','Aidat / ay','Brüt m² fiyatı','Net m² fiyatı','Giriş maliyeti']
      : ['Fiyat','Aylık gider','İlk yıl toplamı','KM','Yıl'];
    const rows = Array.from(body.rows);
    for (const name of priority.slice().reverse()) {
      const row = rows.find(r=>r.cells[0].textContent === name);
      if (row) body.prepend(row);
    }
    for (const row of rows) {
      const metric = metrics[row.cells[0].textContent];
      if (!metric) continue;
      const [read,unit,max] = metric;
      const initial = read(base);
      if (!Number.isFinite(initial)) continue;
      entries.forEach(([,item],i)=>{
        const value = read(item);
        if (!Number.isFinite(value)) return;
        const delta = Math.round((value-initial)*100)/100;
        if (!delta) return;
        const cell = row.cells[i+1];
        cell.querySelector('.best-tag,small')?.remove();
        cell.append(el('span',(delta>0?'+':'−')+number(Math.abs(delta))+unit,
          'delta ' + ((max ? delta>0 : delta<0) ? 'better':'higher')));
      });
    }
    if (entries.some(([,item])=>item.check)) {
      const row = body.insertRow();
      row.append(el('th','İlan kontrolü'));
      for (const [,item] of entries) {
        const cell = row.insertCell();
        const check = item.check;
        if (!check?.compared) { cell.textContent = check ? 'Yeterli veri yok' : 'İlanı açarak kontrol et'; continue; }
        if (!check.issues.length) { cell.textContent = 'Fark görülmedi'; continue; }
        const button = el('button',check.issues.length + ' farkı incele ›','higher');
        button.onclick = () => {
          dialog('İlan kontrolü');
          modal.append(el('p',item.title));
          for (const issue of check.issues) modal.append(el('h3',issue.label),el('p','Açıklama · '+issue.claim),el('strong','Teknik bilgi · '+issue.actual));
        };
        cell.append(button);
      }
    }
    for (const row of table.rows) row.cells[index+1]?.classList.add('reference');
    let previous;
    for (const row of Array.from(body.rows)) {
      const name = row.cells[0].textContent;
      const group = name === 'İlan kontrolü' ? name : priority.includes(name) && !['KM','Yıl'].includes(name)
        ? 'Bütçe' : housing ? 'Konut bilgileri' : 'Araç bilgileri';
      if (group === previous) continue;
      previous = group;
      const divider = document.createElement('tr');
      divider.className = 'group';
      divider.append(el('th',group));
      divider.insertCell().colSpan = entries.length;
      row.before(divider);
    }
  }
  return { sort, start, finish };
})();
