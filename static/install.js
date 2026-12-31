"use strict";
const installation = (() => {
  let pending;
  const standalone = matchMedia("(display-mode: standalone)");
  function controls() {
    if (standalone.matches) return "";
    return (
      "<hr><h3>安装 Jarvis</h3>" +
      (pending ? btn("installApp", "安装 Jarvis", "", "primary") : "") +
      "<small>在 Edge 地址栏点击安装图标，或打开「… → 更多工具 → 应用」安装此站点。若已安装，可在 edge://apps 中管理。启动需要联网。</small>"
    );
  }
  function refresh() {
    const box = document.querySelector("#installBox");
    if (box) box.innerHTML = controls();
  }
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pending = event;
    refresh();
  });
  addEventListener("appinstalled", () => {
    pending = null;
    refresh();
  });
  standalone.addEventListener("change", refresh);
  return {
    settings: () => '<div id="installBox">' + controls() + "</div>",
    async prompt() {
      const request = pending;
      pending = null;
      if (request) await request.prompt();
      refresh();
    },
  };
})();
