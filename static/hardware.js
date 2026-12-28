"use strict";
function status(online, label) {
  return (
    '<span class="status ' +
    (online ? "online" : "") +
    '"><b></b>' +
    esc(label || (online ? "在线" : "离线")) +
    "</span>"
  );
}
function wakeButton(d) {
  return pending.has(d.id)
    ? "<small>等待上线…</small>"
    : d.mac && !d.online
      ? btn("wake", icon("power") + "唤醒", d.id, "soft")
      : "";
}
function hardware() {
  const overview = $("#overview"),
    grid = $("#hardware");
  const running = containers?.filter((c) => c.state === "running").length;
  if (overview) {
    const pc = devices?.find((d) => d.mac);
    const counts = devices
      ? devices.filter((d) => d.online).length +
        " / " +
        devices.length +
        " 台在线"
      : errors.devices || "正在连接…";
    overview.innerHTML =
      '<a href="#devices">' +
      icon("devices") +
      "<div><small>Tailscale</small><strong>" +
      esc(counts) +
      "</strong></div></a>" +
      '<a href="#containers">' +
      icon("containers") +
      "<div><small>Docker</small><strong>" +
      esc(
        containers
          ? running + " / " + containers.length + " 个运行中"
          : errors.containers || "正在连接…",
      ) +
      "</strong></div></a>" +
      (pc
        ? "<div>" +
          icon("power") +
          "<div><small>" +
          esc(pc.alias || pc.name) +
          "</small>" +
          status(pc.online) +
          "</div>" +
          wakeButton(pc) +
          "</div>"
        : "");
  }
  if (!grid) return;
  if (errors[page]) {
    grid.innerHTML = "<article>" + esc(errors[page]) + "</article>";
    return;
  }
  if (page === "devices") {
    if (!devices) {
      grid.innerHTML = '<article aria-busy="true"></article>';
      return;
    }
    const filtered = devices.filter((d) =>
      [d.name, d.os, d.ip, d.alias]
        .join(" ")
        .toLowerCase()
        .includes(deviceQuery.toLowerCase()),
    );
    grid.innerHTML = [true, false]
      .map((online) => {
        const list = filtered.filter((d) => !!d.online === online);
        if (!online)
          list.sort((a, b) => (b.last || "").localeCompare(a.last || ""));
        return (
          '<details class="deviceGroup" data-online="' +
          online +
          '" ' +
          (localStorage.getItem("online" + online) === "closed" ? "" : "open") +
          "><summary>" +
          (online ? "在线设备" : "离线设备") +
          badge(list.length) +
          '</summary><div class="deviceGrid">' +
          list
            .map(
              (d) =>
                '<article><div class="row head"><h3>' +
                icon("devices") +
                esc(d.alias || d.name) +
                "</h3>" +
                ib("device", "edit", "设备设置", d.id) +
                "</div>" +
                "<p>" +
                esc(d.name) +
                " · " +
                esc(d.os) +
                "</p><code>" +
                esc(d.ip) +
                '</code><p class="minor">' +
                (d.online
                  ? esc(d.link || "连接方式未知")
                  : "最近可见 " + localTime(d.last)) +
                '</p><div class="row">' +
                status(d.online) +
                wakeButton(d) +
                "</div></article>",
            )
            .join("") +
          "</div></details>"
        );
      })
      .join("");
    for (const g of $$(".deviceGroup"))
      g.ontoggle = () =>
        localStorage.setItem(
          "online" + g.dataset.online,
          g.open ? "open" : "closed",
        );
  } else if (containers) {
    const bad = containers.filter(
      (c) =>
        c.health === "unhealthy" || ["dead", "restarting"].includes(c.state),
    ).length;
    grid.innerHTML =
      metrics(
        metric("容器总数", containers.length),
        metric("运行中", running),
        metric(
          "已停止",
          containers.filter(
            (c) => c.state === "exited" || c.state === "created",
          ).length,
        ),
        metric("异常", bad),
      ) +
      '<article class="containerList"><div class="containerRow"><span>容器</span><span>状态</span><span>CPU</span><span>内存</span></div>' +
      containers
        .map((c) =>
          btn(
            "container",
            "<strong>" +
              esc(c.alias || c.name) +
              "</strong>" +
              status(
                c.state === "running" && c.health !== "unhealthy",
                c.health === "unhealthy"
                  ? "异常"
                  : c.state === "running"
                    ? c.health === "healthy"
                      ? "健康"
                      : "运行中"
                    : c.state === "exited"
                      ? "已停止"
                      : c.state,
              ) +
              "<span>" +
              esc(c.cpu || "—") +
              "</span><span>" +
              esc(c.memory?.split("/")[0] || "—") +
              "</span>" +
              icon("right"),
            c.name,
            "containerRow",
          ),
        )
        .join("") +
      "</article>";
  } else grid.innerHTML = '<article aria-busy="true"></article>';
}
let deviceQuery = "";
document.addEventListener("input", (e) => {
  if (e.target.id === "searchDevices") {
    deviceQuery = e.target.value;
    hardware();
  }
});
async function containerDetail(id) {
  const c = {
    ...containers.find((x) => x.name === id),
    ...(await api("containers/" + encodeURIComponent(id) + "/detail", {})),
  };
  modal(
    c.alias || id,
    '<article class="containerItem"><div class="row head"><h3>' +
      icon("containers") +
      esc(c.name) +
      "</h3>" +
      status(c.state === "running", c.state) +
      "</div><code>" +
      esc(c.image) +
      '</code><div class="facts">' +
      [
        ["健康", c.health],
        ["网络", c.network],
        ["挂载", c.mounts],
        ["Tailscale", c.service],
        [
          "运行时长",
          c.started && c.state === "running"
            ? Math.floor((Date.now() - Date.parse(c.started)) / 3600000) +
              " 小时"
            : "",
        ],
        ["端口", c.ports],
        ["启动时间", localTime(c.started)],
        ["CPU", c.cpu],
        ["内存", c.memory],
        ["Compose", c.project],
      ]
        .map(
          ([k, v]) =>
            "<div><small>" + k + "</small>" + esc(v || "—") + "</div>",
        )
        .join("") +
      '</div><div class="row wrap">' +
      btn("logs", "最近日志", c.name) +
      (c.self
        ? "<small>由宿主机维护</small>"
        : (c.state === "running"
            ? btn("restart", "重启", c.name) +
              btn("stop", "停止", c.name, "danger")
            : btn("start", "启动", c.name, "link")) +
          (c.managed
            ? btn(
                "check",
                checking.has(c.name) ? "正在检查…" : "检查更新",
                c.name,
                "soft",
              )
            : "<small>未登记更新配置</small>")) +
      "</div></article>" +
      form("alias", id, field("alias", "显示别名", c.alias), false),
  );
  dialog.classList.add("drawer");
}
const localTime = (s) =>
  s && !s.startsWith("0001")
    ? new Date(s).toLocaleString("zh-CN", { hour12: false })
    : "—";
const errors = {},
  inflight = {};
async function refresh(which) {
  if (inflight[which]) return inflight[which];
  inflight[which] = (async () => {
    try {
      const result = await api(which);
      errors[which] = "";
      if (which === "devices") {
        devices = result;
        for (const [id, start] of pending)
          if (device(id)?.online || Date.now() - start >= 120000) {
            pending.delete(id);
            toast(
              device(id)?.online ? "设备已上线" : "等待超时，请检查设备状态",
            );
          }
      } else containers = result;
    } catch (e) {
      errors[which] = e.message;
      if (which === "devices") devices = null;
      else containers = null;
    } finally {
      delete inflight[which];
      hardware();
    }
  })();
  return inflight[which];
}
async function control(act, id) {
  if (checking.has(id)) return;
  if (act === "check" || act === "update") checking.add(id);
  try {
    if (
      !["logs", "check"].includes(act) &&
      !confirm(
        "确定" +
          {
            stop: "停止",
            start: "启动",
            restart: "重启",
            update: "更新并重建",
          }[act] +
          " " +
          id +
          "？" +
          (act === "update"
            ? " 请先备份应用数据，镜像回退不会恢复数据库。"
            : ""),
      )
    )
      return;
    hardware();
    if (act === "update")
      modal("正在更新 " + id, '<p aria-busy="true">等待健康检查</p>');
    const r = await api("containers/" + id + "/" + act, {});
    if (act === "logs")
      modal(id + " · 最近日志", "<pre>" + esc(r.text) + "</pre>");
    else if (act === "check" && r.available)
      modal(
        "发现新镜像 · " + id,
        "<p>" +
          esc(r.message) +
          "</p>" +
          btn("update", "确认更新", id, "primary"),
      );
    else {
      dialog.close();
      toast(r.message);
      await refresh("containers");
    }
  } catch (e) {
    modal("操作失败", '<p class="late">' + esc(e.message) + "</p>");
  } finally {
    checking.delete(id);
    hardware();
  }
}
