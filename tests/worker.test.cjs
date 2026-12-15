const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

function worker() {
  const listeners = [];
  const getURL = file => 'chrome-extension://test/' + file;
  const state = { options:0, requests:[], status:200, review:'İlan özeti' };
  const chrome = {
    runtime:{ id:'test',getURL,onMessage:{addListener:fn=>listeners.push(fn)},
      async openOptionsPage(){state.options++;} },
    storage:{session:{get:async()=>({geminiKey:state.key})}}
  };
  async function fetch(url,options){
    state.requests.push({url,options});
    if(url==='https://andcetin.com/') return new Response(state.catalog);
    return Response.json({candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:state.review}]}}]},
      {status:state.status});
  }
  vm.runInNewContext(readFileSync('extension/reviews-worker.js','utf8'),{chrome,fetch,URL,AbortSignal,setTimeout});
  state.send=(url,msg)=>new Promise(resolve=>{
    const sender={url:url.startsWith('/')?'https://www.sahibinden.com'+url:getURL(url),frameId:0,id:'test'};
    if(!listeners.some(fn=>fn(msg,sender,resolve))) resolve(null);
  });
  return state;
}
const car='/ilan/vasita-otomobil-bmw-123/detay';
const review={type:'gemini-review',facts:'BMW'};
test('Anahtarsız istekte veri gönderilmez ve yanlış sayfa reddedilir',async()=>{
  const w=worker();
  assert.ok((await w.send(car,review)).error);
  assert.equal(w.options,1);
  assert.equal(await w.send('housing.html',review),null);
  assert.equal(w.requests.length,0);
});
test('Dört Gemini eylemi Google’a gider, sadece başlıkta oturum anahtarı kullanılır',async()=>{
  const w=worker();
  w.key='mock-test-only';
  assert.equal((await w.send(car,review)).review,w.review);
  assert.equal((await w.send('compare.html',{...review,type:'gemini-compare'})).review,w.review);
  assert.equal((await w.send('/ilan/emlak-konut-satilik-daire-123/detay',{
    type:'gemini-housing-review',fields:{'İlan türü':'Satılık',Fiyat:'1 TL'}})).review,w.review);
  w.review=JSON.stringify({summary:'test',scores:[1,2].map(index=>({index,score:5,reason:'test'}))});
  const msg={type:'gemini-housing-compare',listingType:'sale',homes:[{price:1},{price:2}]};
  assert.equal((await w.send('housing.html',msg)).scores.length,2);
  assert.equal(w.requests.length,4);
  for(const {url,options} of w.requests){
    assert.equal(new URL(url).origin,'https://generativelanguage.googleapis.com');
    assert.equal(options.headers['x-goog-api-key'],w.key);
    assert.ok(!url.includes(w.key) && !options.body.includes(w.key));
  }
  w.review='{"summary":"test","scores":[]}';
  assert.ok((await w.send('housing.html',msg)).error);
  w.status=429;
  assert.match((await w.send(car,review)).error,/kota/);
});
test('Video eşleştirmesi güvenilir YouTube bağlantılarını ve başlangıç saniyesini korur',async()=>{
  for(const link of ['https://www.youtube.com/embed/abcdefghijk?start=30','https://youtu.be/abcdefghijk?t=30','https://www.youtube.com/watch?v=abcdefghijk&t=30s']){
    const w=worker();
    w.catalog="const carData = JSON.parse('"+JSON.stringify([{brand:'BMW',model:'320i',year:2020,link}])+"')";
    const result=await w.send(car,{type:'find-review',brand:'BMW',model:'320i',year:'2020',slug:'bmw-320i'});
    assert.equal(result.url,'https://www.youtube.com/watch?v=abcdefghijk&t=30');
  }
});
