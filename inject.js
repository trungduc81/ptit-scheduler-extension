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

  async function processAndSave(json, authHeader, reqBodyStr, fullUrl) {
    if (json?.code !== 200 || !json?.data?.ds_nhom_to) return;

    let allNhomTo = [...json.data.ds_nhom_to];
    let allMonHoc = [...(json.data.ds_mon_hoc || [])];
    const totalPages = json.data.total_pages || 1;

    // Tự động tải nốt các trang tiếp theo (ví dụ page 2)
    if (totalPages > 1 && reqBodyStr && !isFetchingPages) {
      try {
        const reqBody = JSON.parse(reqBodyStr);
        const currentPage = reqBody?.additional?.paging?.page || 1;

        if (currentPage === 1) {
          isFetchingPages = true;
          for (let p = 2; p <= totalPages; p++) {
            const nextBody = JSON.parse(JSON.stringify(reqBody));
            nextBody.additional.paging.page = p;

            const headers = { "Content-Type": "application/json" };
            if (authHeader) headers["Authorization"] = authHeader;

            // Dùng fetch gốc để request phân trang nội bộ không bị hook lần nữa
            // và không phát tạm dữ liệu chỉ có một trang sang overlay.
            const res = await origFetch.call(window, fullUrl, {
              method: "POST",
              headers,
              body: JSON.stringify(nextBody),
              credentials: "include"
            });
            if (!res.ok) throw new Error(`Trang ${p} trả về HTTP ${res.status}`);
            const nextJson = await res.json();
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
      "*"
    );
  }

  // 1. Hook XMLHttpRequest (Axios / XHR)
  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._ptitUrl = url;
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
          const auth =
            this._ptitHeaders["Authorization"] ||
            this._ptitHeaders["authorization"];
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

  // 2. Hook window.fetch (dự phòng)
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await origFetch.apply(this, args);
    const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
    if (url.includes(TARGET_API)) {
      try {
        const json = await response.clone().json();
        const headers = args[1]?.headers || {};
        const auth = headers["Authorization"] || headers["authorization"];
        processAndSave(json, auth, args[1]?.body, url);
      } catch (err) {}
    }
    return response;
  };
})();
