# Jarvis · 贾文斯

运行在树莓派上的个人工作台。用同一份任务数据查看今日待办、艾森豪威尔矩阵和月历，管理本机 Docker 容器与 Tailscale 设备。单用户设计，正式环境仅通过 Tailscale Serve 访问。

## 本地运行

使用 Rust 1.96+，在仓库根目录执行 `cargo run --locked`，打开 http://127.0.0.1:3100 。开发模式只监听回环地址，容器、设备及唤醒均为模拟数据，任务和日程写入本地 SQLite。Pico CSS 2.1.1 已随源码提供，界面无需 Node.js 编译。

- 重要性和紧急性各分 4 级。3、4 级为高。拖拽任务或在「任务操作」里切换象限，保留未变化维度的等级。
- 日程仅发生一次。任务按开始日期重复，工作日指周一至周五，月末遇短月取最后一天，间隔按天计算。截止时间相对首次执行日期平移。时区由 `JARVIS_TZ` 指定，默认为 Asia/Shanghai。
- 查询时补算漏做记录，保留最近一次待办。完成或跳过后等待下一次执行。撤销旧记录时若已有后续实例，旧记录归入漏做。规则编辑作用于整个系列，保留已有历史。
- 「类别管理」可设置名称、颜色和顺序。删除类别会保留原事项。历史记录中可撤销完成和跳过。

## 部署

需要 64 位 Linux、Docker Engine、Compose v2 或更新版本、Python 3.11+、OpenSSH、Tailscale、curl 和 wakeonlan。在普通 Docker 用户下运行，首次安装需要 sudo。先确认 3100、8443、172.29.51.0/24 未占用。

1. Windows 维护连接可选用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\connect-pi.ps1`，脚本适用于已核验 SSH 主机指纹的 `spoon@raspberrypi`，别名为 `jarvis-pi`。请在本机设置非空密钥口令。
2. 将 scripts 目录放到树莓派，执行以下命令。把账号和域名替换为实际值。账号取自**访问端**的 Tailscale 登录名。

```sh
sh scripts/install-host.sh
export JARVIS_OWNER='your-login@example.com'
export JARVIS_ORIGIN='https://raspberrypi.example.ts.net:8443'
sh scripts/deploy.sh ghcr.io/deadpoetspoon/jarvis:0.1.1
sudo tailscale serve --bg --https=8443 http://127.0.0.1:3100
tailscale serve status
```

使用输出的 HTTPS 地址。更新 Jarvis 时复用相同变量和 deploy.sh，指定新版本即可。镜像私有时，先以部署账号在树莓派登录 ghcr.io。也可以在树莓派项目根目录执行 `docker build -t jarvis:local .`，再运行 `JARVIS_LOCAL_IMAGE=1 sh scripts/deploy.sh jarvis:local`。镜像构建支持 RUST_IMAGE、BASE_IMAGE、DEBIAN_MIRROR 和 CARGO_MIRROR 参数。

- install-host.sh 安装宿主机脚本及独立运行密钥。仅允许私有 Docker 网络中的 172.29.51.2 使用该密钥执行固定操作。部署时将密钥和已知主机文件只读挂载给容器 UID 10001。不要将其他服务加入此网络。
- 生产模式 `JARVIS_MODE=serve` 要求指定 `JARVIS_OWNER`、`JARVIS_ORIGIN` 和 `JARVIS_PROXY_IP`。部署脚本设置网关地址和 `JARVIS_SSH`。保留 127.0.0.1 端口绑定，信任宿主机本地用户及 Serve 注入的身份头。不要使用 Funnel 或转发未经清洗的身份头。
- 宿主机的 Docker 用户具有高权限。请保护注册文件及 Compose 项目。日志可能包含敏感信息，仅向本人展示。宿主机授权密钥可通过删除对应的 jarvis-runtime 公钥行撤销。
- 数据目录默认为 ./data（容器内 /app/data，具名卷 jarvis-data）。单实例使用，启动时迁移，按 UTC 日期用 VACUUM INTO 生成快照，保留最近 7 份。定期异地复制 backups。恢复时先停服务并备份整个目录，替换 jarvis.db，移走旧 WAL 和 SHM 文件，检查 UID 后重启。

## 宿主机服务

设备页按 Tailscale 可见范围展示，30 秒刷新一次。编辑设备填入别名和 MAC 即可开启唤醒。若 MAC 与家目录 home_mac.txt 唯一一行相同则执行 `wakeonlan -f`，否则直接发送指定 MAC。最多等待 120 秒检查上线情况。

容器均可查看。更新仅针对在树莓派上登记的运行中服务。根据实际启动参数创建权限为 600 的本地 JSON 文件，敏感配置留在宿主机。以下为两种示例。

```json
{"kind":"compose","file":"/home/user/library/compose.yml","service":"library"}
```

```json
{"kind":"run","args":["--restart","unless-stopped","-p","3000:3000","-v","/home/user/library:/data"],"command":[]}
```

在宿主机确认名称、端口、卷、环境、网络、重启策略和命令后运行 `/usr/local/bin/jarvis-host register --confirm 容器名 配置文件.json`。run 的 args 为镜像名前的选项，省略 -d、--name 和镜像名。command 为镜像名后的命令。登记信息保存在 ~/.local/share/jarvis-host/。外部重建或修改 Compose 后须重新登记。仅支持单文件、单实例、使用镜像的 Compose 服务（即使存在 build 也固定使用 --no-build）以及可复现启动配置的独立容器。自动移除、匿名卷、临时端口、有状态数据库迁移等场景请先人工评估。

「检查更新」会拉取原镜像标签并比较镜像 ID，15 分钟内确认才会重建。固定版本标签不会自动跨版本。检查不停止服务，但会改变本地标签指向。没有 HEALTHCHECK 时只验证进程持续运行 6 秒。失败时尝试恢复，Compose 回退会把本地同名标签指回原镜像。应用数据与数据库迁移需另行备份恢复。Jarvis 自身通过 deploy.sh 更新。

## 检查与发布

- `cargo fmt --all -- --check`、`cargo clippy --locked --all-targets -- -D warnings`、`cargo test --locked`。
- 浏览器测试依赖 Playwright 和 Chromium，使用独立空白开发数据库启动服务，端口 3101，运行 `node tests/browser.cjs`。仅在模拟环境运行。
- Linux 主机准备 alpine:3.22 镜像后执行 `python3 tests/host-smoke.py`，创建临时独立和 Compose 容器测试替换及回退。
- master 推送和 PR 自动检查。推送 vX.Y.Z 标签触发双架构原生构建、冒烟验证及 GHCR 发布。镜像标签包含 X.Y.Z 和 latest。

API 使用 /api/v1 前缀。GET planner?month=YYYY-MM 返回任务、当月计划日期、历史、日程和类别。POST tasks、events、categories 保存，DELETE 对应资源及 ID 删除。POST tasks/{id}/change 改变状态和优先级。GET devices、containers、operations 查询家庭服务。写请求必须携带同源 Origin 和页面 meta 提供的 X-CSRF-Token。
