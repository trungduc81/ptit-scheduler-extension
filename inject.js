(function () {
  const TARGET_API = "w-locdsnhomto";
  let batchVersion = 0;

  function uniqueBy(items, getKey) {
    const seen = new Set();
    return items.filter((item) => {
      const key = getKey(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function extractAuthHeader(headers) {
    if (!headers) return null;
    if (typeof Headers !== "undefined" && headers instanceof Headers) {
      return headers.get("Authorization") || headers.get("authorization");
    }
    if (Array.isArray(headers)) {
      const entry = headers.find(([k]) => String(k).toLowerCase() === "authorization");
      return entry ? entry[1] : null;
    }
    if (typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === "authorization") return v;
      }
    }
    return null;
  }

  async function fetchSinglePage(fullUrl, authHeader, reqBody, page) {
    const nextBody=structuredClone(reqBody);nextBody.additional.paging.page=page;
    for(let attempt=0;attempt<3;attempt++){
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
      try{
        const res=await origFetch.call(window,fullUrl,{
          method:"POST",headers:{"Content-Type":"application/json",...(authHeader?{Authorization:authHeader}:{})},
          body:JSON.stringify(nextBody),credentials:"include",signal:controller.signal
        });
        if(!res.ok){
          const error=new Error("HTTP "+res.status);
          error.retryable=res.status===429||res.status>=500;throw error;
        }
        const data=await res.json();
        if(data?.code!==200||!Array.isArray(data?.data?.ds_nhom_to))throw Object.assign(new Error("Invalid page"),{retryable:false});
        return data.data;
      }catch(error){
        if(attempt===2||error.retryable!==true)throw error;
      }finally{clearTimeout(timer);}
      await new Promise(resolve=>setTimeout(resolve,500*2**attempt));
    }
  }

  async function processAndSave(json, authHeader, reqBodyStr, fullUrl) {
    if(json?.code!==200||!Array.isArray(json?.data?.ds_nhom_to))return;
    const parsedUrl=new URL(fullUrl,location.origin);
    if(parsedUrl.origin!==location.origin||parsedUrl.pathname!=="/api/dkmh/w-locdsnhomto")return;
    const version=++batchVersion,failedPages=[];
    const totalPages=Math.max(1,Math.min(100,Number(json.data.total_pages)||1));
    let body;
    try{body=typeof reqBodyStr==="string"?JSON.parse(reqBodyStr):reqBodyStr;}catch{}
    const currentPage=Number(body?.additional?.paging?.page)||1;
    const pages=new Map([[currentPage,json.data]]);
    if(totalPages>1&&body?.additional?.paging){
      const queue=Array.from({length:totalPages},(_,i)=>i+1).filter(p=>p!==currentPage);
      let cursor=0;
      await Promise.all(Array.from({length:Math.min(3,queue.length)},async()=>{
        while(cursor<queue.length){
          const page=queue[cursor++];
          try{pages.set(page,await fetchSinglePage(parsedUrl.href,authHeader,body,page));}
          catch{failedPages.push(page);}
          if(version!==batchVersion)return;
        }
      }));
    }else if(totalPages>1){
      for(let p=1;p<=totalPages;p++)if(p!==currentPage)failedPages.push(p);
    }
    if(version!==batchVersion)return;
    const values=[...pages].sort((a,b)=>a[0]-b[0]).map(([,data])=>data);
    const fetchedAt=Date.now();
    window.postMessage({type:"PTIT_COURSES_DATA",payload:{
      ds_nhom_to:uniqueBy(values.flatMap(v=>v.ds_nhom_to),g=>[g.ma_mon,g.nhom_to,g.to||"",g.lop||"",g.tkb||""].join("|")),
      ds_mon_hoc:uniqueBy(values.flatMap(v=>v.ds_mon_hoc||[]),g=>String(g.ma_mon||g.id||JSON.stringify(g))),
      fetchedAt,updatedAt:fetchedAt,totalPages,failedPages:failedPages.sort((a,b)=>a-b),
      partial:failedPages.length>0||Number(json.data.total_pages)>100
    }},location.origin);
  }

  // 1. Hook XMLHttpRequest (Axios / XHR)
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._ptitUrl = typeof url === "string" ? url : String(url || "");
    this._ptitHeaders = {};
    return origOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (this._ptitHeaders) {
      this._ptitHeaders[header] = value;
    }
    return origSetHeader.apply(this, [header, value]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    if (this._ptitUrl && this._ptitUrl.includes(TARGET_API)) {
      this.addEventListener("load", function () {
        try {
          const json = JSON.parse(this.responseText);
          const auth = extractAuthHeader(this._ptitHeaders);
          const fullUrl = this._ptitUrl.startsWith("http")
            ? this._ptitUrl
            : window.location.origin + this._ptitUrl;
          processAndSave(json, auth, body, fullUrl);
        } catch (err) {
          console.error("[PTIT Scheduler] Lỗi parse XHR:", err);
        }
      });
    }
    return origSend.apply(this, [body]);
  };

  // 2. Hook window.fetch (dự phòng, hỗ trợ cả Request và Headers instance)
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const input = args[0];
    const init = args[1] || {};
    const url = typeof input === "string" ? input : input?.url || "";
    const reqClone = typeof Request !== "undefined" && input instanceof Request && url.includes(TARGET_API)
      ? input.clone()
      : null;

    const response = await origFetch.apply(this, args);
    if (url.includes(TARGET_API)) {
      try {
        const json = await response.clone().json();
        const auth = extractAuthHeader(init.headers) || extractAuthHeader(input?.headers);
        let body = init.body;
        if (body == null && reqClone) {
          body = await reqClone.text().catch(() => null);
        }
        const fullUrl = url.startsWith("http") ? url : window.location.origin + url;
        processAndSave(json, auth, body, fullUrl);
      } catch (err) {}
    }
    return response;
  };
})();
