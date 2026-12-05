(function () {
  const TARGET_API = "w-locdsnhomto";
  let isFetchingPages = false;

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
    const nextBody = JSON.parse(JSON.stringify(reqBody));
    nextBody.additional.paging.page = page;

    const headers = { "Content-Type": "application/json" };
    if (authHeader) headers["Authorization"] = authHeader;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      // Dùng fetch gốc để request phân trang nội bộ không bị hook lần nữa
      // và không phát tạm dữ liệu chỉ có một trang sang overlay.
      const res = await origFetch.call(window, fullUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(nextBody),
        credentials: "include",
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`Trang ${page} trả về HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function processAndSave(json, authHeader, reqBodyStr, fullUrl) {
    if (json?.code !== 200 || !json?.data?.ds_nhom_to) return;

    let allNhomTo = [...json.data.ds_nhom_to];
    let allMonHoc = [...(json.data.ds_mon_hoc || [])];
    const totalPages = json.data.total_pages || 1;

    // Tự động tải song song nốt các trang tiếp theo (ví dụ page 2..totalPages)
    if (totalPages > 1 && reqBodyStr && !isFetchingPages) {
      try {
        const reqBody = typeof reqBodyStr === "string" ? JSON.parse(reqBodyStr) : reqBodyStr;
        const currentPage = reqBody?.additional?.paging?.page || 1;

        if (currentPage === 1 && reqBody?.additional?.paging) {
          isFetchingPages = true;
          const pageNumbers = [];
          for (let p = 2; p <= totalPages; p++) pageNumbers.push(p);

          const pageResults = await Promise.all(
            pageNumbers.map((p) => fetchSinglePage(fullUrl, authHeader, reqBody, p))
          );

          for (const nextJson of pageResults) {
            if (nextJson?.data?.ds_nhom_to) {
              allNhomTo = allNhomTo.concat(nextJson.data.ds_nhom_to);
            }
            if (nextJson?.data?.ds_mon_hoc) {
              allMonHoc = allMonHoc.concat(nextJson.data.ds_mon_hoc);
            }
          }

          allNhomTo = uniqueBy(
            allNhomTo,
            (item) => `${item.ma_mon}|${item.nhom_to}|${item.to || ""}|${item.lop || ""}|${item.tkb || ""}`
          );
          allMonHoc = uniqueBy(
            allMonHoc,
            (item) => String(item.ma_mon || item.id || JSON.stringify(item))
          );
          isFetchingPages = false;
        }
      } catch (e) {
        isFetchingPages = false;
        console.error("[PTIT Scheduler] Lỗi tải trang phụ:", e);
      }
    }

    window.postMessage(
      {
        type: "PTIT_COURSES_DATA",
        payload: {
          ds_nhom_to: allNhomTo,
          ds_mon_hoc: allMonHoc,
          updatedAt: Date.now()
        }
      },
      window.location.origin
    );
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
