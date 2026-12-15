const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const file = name => fs.readFileSync('extension/' + name, 'utf8');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const scripts = JSON.parse(file('manifest.json')).content_scripts[0].js;
function page(t, path, html, data = {}) {
  const { window: w } = new JSDOM(html, { url: 'https://www.sahibinden.com/' + path, runScripts: 'outside-only' });
  t.after(() => w.close());
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const listeners = [], stats = { reads: 0, writes: 0, scans: 0 };
  const doc = w.document;
  for (const target of [doc, w.Element.prototype]) {
    const query = target.querySelectorAll;
    target.querySelectorAll = function(selector) {
      if ((this === doc && selector.includes('emlak-konut')) || selector.includes('role="heading"')) stats.scans++;
      return query.call(this,selector);
    };
  }
  const local = {
    async getKeys() { return Object.keys(data); },
    async get(keys) {
      if (keys == null) { stats.reads++; return { ...data }; }
      return Object.fromEntries([keys].flat().filter(k => k in data).map(k => [k, data[k]]));
    },
    async set(values) {
      stats.writes++;
      Object.assign(data, values);
      for (const fn of listeners) fn(Object.fromEntries(Object.entries(values).map(([key,newValue]) => [key,{newValue}])), 'local');
    }
  };
  w.chrome = {
    runtime: { id: 'test', onMessage: { addListener() {} }, sendMessage: async () => ({rows:[]}) },
    storage: { local, onChanged: { addListener(fn) { listeners.push(fn); } } },
    tabs: { query: async () => [] }
  };
  w.fetch = async () => ({ok:false});
  const run = names => w.eval(names.map(file).join('\n'));
  return { run, doc, stats, local, w };
}

const home = '<table id="searchResultsTable"><thead><tr><th>Başlık</th><th>m² (Brüt)</th><th>Fiyat</th><th>İl / İlçe</th></tr></thead><tbody><tr><td><a class="classifiedTitle" href="/ilan/emlak-konut-satilik-daire-deneme-123/detay">Ev</a></td><td>100</td><td>2.000.000 TL</td><td>İzmir / Çiğli</td></tr></tbody></table>';
test('Konut sonuçları ilgisiz kayıt değişikliklerinde yeniden taranmaz', async t => {
  const {run,doc,local,stats} = page(t,'satilik',home,{
    'housing-index:region:["izmir","çiğli"]': {price:30000,savedAt:Date.now(),period:'2026-11'}
  });
  run(scripts);
  await delay(120);
  assert.equal(doc.querySelector('.kp-housing-rating')?.textContent,'Ucuz');
  const before = stats.scans;
  for (let i=0;i<3;i++) { await local.set({video:!!i}); await delay(80); }
  t.diagnostic(JSON.stringify(stats));
  assert.equal(stats.scans,before);
});
test('Geç yüklenen konut tablosuna düğme eklenir', async t => {
  const {run,doc} = page(t,'satilik','<main></main>');
  run(scripts);
  doc.querySelector('main').innerHTML = home;
  await delay(160);
  assert.equal(doc.querySelectorAll('.kp-housing-compare').length,1);
});
test('Geç yüklenen araç başlığında iki işlem de var', async t => {
  const {run,doc} = page(t,'ilan/vasita-otomobil-bmw-123/detay','<main></main>');
  run(scripts);
  await delay(10);
  doc.querySelector('main').innerHTML = '<div class="classifiedDetailTitle"><h1>BMW</h1></div>';
  await delay(100);
  assert.equal(doc.querySelectorAll('.kp-ai-toggle').length,1);
  assert.equal(doc.querySelectorAll('.kp-compare-add').length,1);
});
test('Altı araç için her istek öncesi bütün depo tekrar okunmaz', async t => {
  const cars = {};
  for (let i=1;i<=6;i++) cars['vehicle:'+i] = {title:'BMW '+i,href:'https://www.sahibinden.com/ilan/vasita-otomobil-bmw-'+i+'/detay',fields:{}};
  const {run,doc,stats} = page(t,'compare.html',file('compare.html'),cars);
  run(['diagram.js','comparison-fields.js','comparison-ui.js','compare.js']);
  await delay(180);
  t.diagnostic(JSON.stringify(stats));
  assert.equal(doc.querySelectorAll('.car-status').length,6);
  assert.match(doc.querySelector('.car-status').textContent,/Detay okunamadı/);
  assert.ok(stats.reads <= 2);
});
test('Endeks dışındaki hareketli içerik başlıkları taratmaz', async t => {
  const {run,doc,stats} = page(t,'ilan/emlak-konut-satilik-daire-123/detay',
    '<main><h1>Ev</h1><div id="ad"></div><div id="realEstateIndexTab"><h3>Satılık Konut Metrekare Fiyatı</h3></div></main>');
  run(scripts);
  await delay(100);
  const before = stats.scans;
  for (let i=1;i<=3;i++) {doc.querySelector('#ad').style.left=i+'px'; await delay(80);}
  t.diagnostic('Ek endeks taraması: '+(stats.scans-before));
  assert.equal(stats.scans,before);
});
test('Konut detayında farklı alan yazımları ve tablo satırları kaybolmaz', async t => {
  const data={};
  const {run,doc}=page(t,'ilan/emlak-konut-satilik-daire-123/detay',
    '<main><h1>Ev</h1><table class="classifiedInfoList"><tr><td>m2 (Net)</td><td>95 m²</td></tr><tr><th>Isıtma</th><td>Klima</td></tr></table><ul class="classifiedInfoList"><li><strong>m²   (Brüt):</strong> 110 m²</li></ul></main>', data);
  run(scripts);
  doc.querySelector('.kp-review-controls button').click();
  await delay(20);
  assert.equal(data['housing:listing:123'].area,95);
  assert.equal(data['housing:listing:123'].grossArea,110);
  assert.equal(data['housing:listing:123'].heating,'Klima');
});
test('En yeni endeks ayı eski ayın geç yüklenmesiyle değişmez', t => {
  const {w} = page(t,'satilik','');
  const index=w.eval(file('housing-index.js')+'\nkaportaHousingIndex');
  const key=index.regionKey('İzmir','Çiğli');
  const data = { [key]: {period:'Kasım 2026',price:30000,savedAt: Date.now()-5000},
    [key.replace('region:', 'feed:')]:{period:'2026-09',price:20000,savedAt:Date.now()} };
  assert.equal(index.referenceFor(k=>data[k],'123',key).price,30000);
});
test('Konut kaydını düzenleme ekranı manuel kayıtları da açar', async t=>{
  const {run,w,doc}=page(t,'housing.html',file('housing.html'));
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  run(['housing-index.js','comparison-ui.js','housing.js']);
  await delay(10);
  doc.querySelector('#add').click();
  assert.equal(doc.querySelector('#editor').open,true);
});
test('Araç kaydı güncellenirken her sonuçta depoyu baştan okumaz', async t => {
  const cars = {};
  for (let i=1;i<=4;i++) cars['vehicle:'+i]={title:'BMW '+i,href:'https://www.sahibinden.com/ilan/vasita-otomobil-bmw-'+i+'/detay',fields:{}};
  const {run,doc,w,stats}=page(t,'compare.html',file('compare.html'),cars);
  w.fetch=async()=>({ok:true,headers:{get:()=> 'text/html'},text:async()=>'<ul class="classifiedInfoList"><li><strong>KM</strong><span>42.000</span></li></ul>'});
  run(['diagram.js','comparison-fields.js','comparison-ui.js','compare.js']);
  await delay(240);
  t.diagnostic(JSON.stringify(stats));
  assert.equal(stats.writes,4);
  assert.match(doc.querySelector('#cars').textContent,/42\.000/);
  assert.ok(stats.reads<=2);
});
test('Kaporta şemasında boşluklu LB işareti ve ağır hasar bilgisi', t=>{
  const {w,doc}=page(t,'ilan/vasita-otomobil-bmw-123/detay',
    '<div class="car-parts"><div class="front-hood original-new" title="LB"> </div></div><ul class="classifiedInfoList"><li><strong>Ağır Hasar Kaydı</strong><span>Hayır</span></li></ul>');
  const diagram=w.eval(file('diagram.js')+'\nvehicleDiagram');
  const data=diagram.readDetails(doc);
  assert.equal(data.parts.get('Motor Kaputu')?.[0],'local');
  assert.equal(data.damage,'Hayır');
});
test('Endeks kartı yüklendiğinde TL değeri kaydedilir',async t=>{
  const data={};
  const {run,doc,w}=page(t,'ilan/emlak-konut-satilik-daire-123/detay','<div id="realEstateIndexTab"></div>',data);
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  run(scripts);
  doc.querySelector('#realEstateIndexTab').innerHTML='<h3>Satılık Konut Metrekare Fiyatı</h3><div class="rei-summary-card">KASIM 2026 ORTALAMASI 33.928 TL</div>';
  await delay(130);
  assert.equal(data['housing-index:123']?.price,33928);
});

function checkListing(t, slug, description, technical, diagram='') {
  const {w,run}=page(t,'ilan/'+slug+'-123/detay',
    '<main><h1>Örnek ilan</h1><div id="classifiedDescription">'+description+'</div>'+
    '<ul class="classifiedInfoList">'+Object.entries(technical).map(([label,value])=>
      '<li><strong>'+label+'</strong><span>'+value+'</span></li>').join('')+'</ul>'+diagram+'</main>');
  const listeners=[];
  w.chrome.runtime.onMessage.addListener=fn=>listeners.push(fn);
  run(scripts);
  return enabled=>{
    let data;
    for(const fn of listeners) fn({type:'listing-check',enabled},{id:'test'},reply=>{data=reply;});
    return data;
  };
}

test('İlan kontrolü kilometre ve kaporta çelişkilerini ayrı gösterir',t=>{
  const inspect=checkListing(t,'vasita-otomobil-bmw','85 bin km. Tamamen boyasız.',{KM:'108.000'},
    '<div class="car-parts"><div class="front-right-door painted-new"></div></div>');
  assert.equal(inspect(false).issues,undefined);
  assert.deepEqual(Array.from(inspect(true).issues,x=>x.label),['Kilometre','Kaporta']);
});
test('Bakım kilometresi ve hariç tutulan işlemler çelişki sayılmaz',t=>{
  const inspect=checkListing(t,'vasita-otomobil-bmw','Bakım 90.000 km’de. Boyasız, kapı hariç.',{KM:'108.000'},
    '<div class="car-parts"><div class="front-right-door painted-new"></div></div>');
  assert.equal(inspect(true).issues.length,0);
});
test('Konut kontrolü net alan, brüt alan ve bina yaşını ayırır',t=>{
  const inspect=checkListing(t,'emlak-konut-satilik-daire','90 m² net, brüt 105 m2. 5 yıllık bina.',
    {'m² (Net)':'78 m²','m² (Brüt)':'105 m²','Bina Yaşı':'11'});
  const result=inspect(true);
  assert.equal(result.home,true);
  assert.equal(result.compared,3);
  assert.deepEqual(Array.from(result.issues,x=>x.label),['Net alan','Bina yaşı']);
});
test('Referans sıralamayla değişmez ve gideri eksik araca toplam yazılmaz', async t=>{
  const data={
    'vehicle:1':{title:'A',href:'https://www.sahibinden.com/ilan/vasita-otomobil-a-1/detay',fields:{Fiyat:'1.850.000 TL',KM:'82.000'},monthly:14750},
    'vehicle:2':{title:'B',href:'https://www.sahibinden.com/ilan/vasita-otomobil-b-2/detay',fields:{Fiyat:'1.780.000 TL',KM:'118.000'}}
  };
  const {run,w,doc}=page(t,'compare.html',file('compare.html'),data);
  run(['diagram.js','comparison-fields.js','comparison-ui.js','compare.js']);
  await delay(40);
  assert.match(doc.querySelector('table').textContent,/−70\.000 TL/);
  assert.match(doc.querySelector('table').textContent,/2\.027\.000 TL/);
  assert.match(doc.querySelector('table').textContent,/Hesaplanamadı/);
  doc.querySelectorAll('.pin')[1].click();
  const s=doc.querySelector('#sort');
  s.value='price';
  s.dispatchEvent(new w.Event('change'));
  assert.equal(doc.querySelector('thead .reference a').textContent,'B');
  assert.match(doc.querySelector('table').textContent,/\+70\.000 TL/);
  assert.equal(doc.querySelector('table img'),null);
});
test('Konut karşılaştırmasında net alan ve m² farkı doğru hesaplanır', async t=>{
  const {run,doc}=page(t,'housing.html',file('housing.html'),{
    'housing:1':{type:'sale',title:'A',price:3600000,area:120,grossArea:150},
    'housing:2':{type:'sale',title:'B',price:3240000,area:96,grossArea:120}
  });
  run(['housing-index.js','comparison-ui.js','housing.js']);
  await delay(30);
  assert.match(doc.querySelector('table').textContent,/−24 m²/);
  assert.match(doc.querySelector('table').textContent,/\+3\.750 TL/);
  assert.match(doc.querySelector('table').textContent,/%80/);
  assert.equal(doc.querySelectorAll('.building').length,2);
});
