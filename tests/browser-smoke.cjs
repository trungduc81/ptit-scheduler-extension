// Optional real-Chrome integration test. No browser packages or external network.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ptit-browser-'));
const chrome=process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--remote-debugging-port=0','--allow-file-access-from-files','--window-size=1280,1000',
  '--user-data-dir='+path.join(root,'profile'),'about:blank'],{windowsHide:true,stdio:'ignore'});
let socket,sequence=0,launchError;
browser.on('error',error=>{launchError=error;});
const pending=new Map();
async function waitFor(read,description){
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){if(launchError)throw launchError;const value=await read();if(value)return value;await pause(40);}
  throw Error('Timed out: '+description);
}
function call(method,params={}){
  const id=++sequence;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},10000);
    pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
const drawer="document.getElementById('ptit-scheduler-host').shadowRoot.getElementById('drawer')";
(async()=>{
  const port=await waitFor(()=>{try{return Number(fs.readFileSync(path.join(root,'profile','DevToolsActivePort'),'utf8').split('\n')[0]);}catch{return null;}},'Chrome debug endpoint');
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=event=>{const message=JSON.parse(event.data),request=pending.get(message.id);if(!request)return;
    pending.delete(message.id);if(message.error)request.reject(Error(message.error.message));else request.resolve(message.result);};
  const url=pathToFileURL(path.resolve(__dirname,'overlay-smoke.html')).href;
  await call('Page.navigate',{url});
  await waitFor(()=>evaluate("document.body?.dataset.smoke"),'initial smoke assertions');
  assert.equal(await evaluate('document.body.dataset.smoke'),'pass',await evaluate("document.getElementById('results').textContent"));
  const before=await evaluate('({width:'+drawer+'.offsetWidth,height:'+drawer+'.offsetHeight})');
  const point=await evaluate("(()=>{const r=document.getElementById('ptit-scheduler-host').shadowRoot.querySelector('.resize-corner').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
  for(let i=1;i<=5;i++){
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+i*12,y:point.y-i*12,button:'left',buttons:1});
    await pause(20);
  }
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+60,y:point.y-60,button:'left',buttons:0,clickCount:1});
  await pause(380);
  const after=await evaluate('({width:'+drawer+'.offsetWidth,height:'+drawer+'.offsetHeight})');
  assert.deepEqual(after,{width:before.width-60,height:before.height-60});
  assert.equal(await evaluate(drawer+".classList.contains('resizing')"),false);
  await call('Page.navigate',{url:url+'?restore=1'});
  await waitFor(async()=>await evaluate('document.body?.dataset.smoke')==='restored','reload');
  assert.deepEqual(await evaluate('({width:'+drawer+'.offsetWidth,height:'+drawer+'.offsetHeight})'),after);
  await call('Emulation.setDeviceMetricsOverride',{width:520,height:440,deviceScaleFactor:1,mobile:false});
  await pause(100);
  const small=await evaluate('({width:'+drawer+'.offsetWidth,height:'+drawer+'.offsetHeight})');
  assert.ok(small.width<=504&&small.height<=424);
  assert.equal(await evaluate("(()=>{const s=document.getElementById('ptit-scheduler-host').shadowRoot;return s.getElementById('chatInput').getBoundingClientRect().bottom<=s.getElementById('drawer').getBoundingClientRect().bottom;})()"),true);
  assert.equal(await evaluate("(()=>{const s=document.getElementById('ptit-scheduler-host').shadowRoot,b=s.getElementById('chatSend'),r=b.getBoundingClientRect();return s.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;})()"),true,'Send button must not be covered by floating launcher');
  const screenshot=await call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(root,'narrow.png'),Buffer.from(screenshot.data,'base64'));
  console.log('PASS: UI assertions, real pointer capture/drag, persisted size after reload, viewport shrink and chat input.');
  console.log('Screenshot: '+path.join(root,'narrow.png'));
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  if(socket?.readyState===1){try{await call('Browser.close');}catch{}socket.close();}
  browser.kill();
});
