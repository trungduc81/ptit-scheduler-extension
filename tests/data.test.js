const test=require("node:test"),assert=require("node:assert/strict"),C=require("../scheduler-core");
const vm=require("node:vm"),fs=require("node:fs");
test("payload boundary rejects malformed rows",()=>{
  assert.equal(C.validateCoursePayload({ds_nhom_to:[{ma_mon:"X"}]}),false);
  assert.equal(C.validateCoursePayload({ds_nhom_to:require("../test/fixtures/real-week-samples.json").records}),true);
});
test("pagination limits concurrency to three, retries 5xx and marks partial failures",async()=>{
  let active=0,peak=0,payload;
  const attempts={};
  const row=p=>({ma_mon:"C"+p,nhom_to:"01",to:"",ten_mon:"C",tkb:""});
  const native=async(_url,opts)=>{
    const page=JSON.parse(opts.body).additional.paging.page;
    if(page===1)return Response.json({code:200,data:{ds_nhom_to:[row(1)],total_pages:6}});
    attempts[page]=(attempts[page]||0)+1;active++;peak=Math.max(peak,active);
    await new Promise(r=>setTimeout(r,5));active--;
    if(page===4)return new Response("",{status:400});
    if(page===3&&attempts[page]===1)return new Response("",{status:500});
    return Response.json({code:200,data:{ds_nhom_to:[row(page)]}});
  };
  function XHR(){} XHR.prototype={open(){},send(){},setRequestHeader(){}};
  const location={origin:"https://dkmh.ptit.edu.vn"};
  const window={fetch:native,location,postMessage(message){payload=message.payload;}};
  const ctx={window,location,XMLHttpRequest:XHR,Headers,Request,Response,URL,AbortController,structuredClone,console,
    setTimeout:(fn,ms)=>setTimeout(fn,ms===500?1:ms),clearTimeout};
  vm.runInNewContext(fs.readFileSync("inject.js","utf8"),ctx);
  await window.fetch(location.origin+"/api/dkmh/w-locdsnhomto",{method:"POST",body:JSON.stringify({additional:{paging:{page:1}}})});
  for(let i=0;!payload&&i<100;i++)await new Promise(r=>setTimeout(r,5));
  assert.ok(payload);assert.equal(peak,3);assert.equal(attempts[3],2);
  assert.equal(payload.partial,true);assert.deepEqual([...payload.failedPages],[4]);
  assert.equal(payload.ds_nhom_to.length,5);
});
