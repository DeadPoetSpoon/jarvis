# Jarvis · 贾文斯

运行在树莓派上的个人工作台。用同一份任务数据查看今日待办、艾森豪威尔矩阵和月历，管理个人财务、本机 Docker 容器与 Tailscale 设备。单用户设计，正式环境仅通过 Tailscale Serve 访问。

## 本地运行

使用 Rust 1.96+，在仓库根目录执行 `cargo run --locked`，打开 http://127.0.0.1:3100 。开发模式只监听回环地址，容器、设备及唤醒均为模拟数据，任务和日程写入本地 SQLite。Pico CSS 2.1.1 和 Apache ECharts 6 已随源码提供，图表按需加载，界面无需 Node.js 编译。

- 重要性和紧急性各分 4 级。3、4 级为高。拖拽任务或在「任务操作」里切换象限，保留未变化维度的等级。
- 日程支持一次性和每年重复。任务可按日历或从完成日起顺延，支持隔周，工作日指周一至周五，月末遇短月取最后一天，间隔按天计算。截止时间相对首次执行日期平移。时区由 `JARVIS_TZ` 指定，默认为 Asia/Shanghai。
- 查询时补算漏做记录，保留最近一次待办。完成或跳过后等待下一次执行。撤销旧记录时若已有后续实例，旧记录归入漏做。规则编辑作用于整个系列，保留已有历史。
- 「类别与标签」支持两级分类、模块范围、标签合并及跨模块查询。删除类别会保留原事项。历史记录中可撤销完成和跳过。

## 备忘录

- 「今日」的备忘录卡片可直接输入多行短句，按 `Ctrl + Enter` 保存。默认展示最近更新的 5 条，展开可看全部。打开「…」可复制、归档、删除或扩写为文章。扩写保留原记录和创建时间，首页随即移除该短句。
- 顶栏「新建」可从任何页面写短句或文章。在「备忘录」切换短句、文章和已归档，按标题或正文搜索。归档可以恢复，删除需确认。
- 文章支持 Markdown，标题可空。点击「大纲」跳转到对应标题，点击「预览」查看排版，按 Esc 退出专注模式。「…」可复制全文或下载 UTF-8 Markdown 文件。续写位置保存在当前浏览器。项目随附 markdown-it 15.3.0，按需加载，预览不执行原始 HTML，不加载图片。
- 停笔 1 秒后自动保存文章，也可按 `Ctrl + S`。短句需要主动保存。临时断网时可继续编辑，恢复连接后重试提交。若服务重启使页面验证失效，刷新后用顶部的「本机草稿待恢复」找回内容。遇到版本冲突可另存为新稿，原稿保留在服务器。
- 未提交的文字以明文保存在当前浏览器的 IndexedDB 中，提交成功后清除。只在受信任的设备上使用。清理站点数据或卸载应用前先确认已保存。服务端备忘录与其他 SQLite 数据一起备份。

接口位于 `/api/v1/memos`。GET 支持 `kind=short|article`、`archived`（默认 false）、`q`、`limit` 和 `offset`，返回 `items`、`more`。列表中的文章正文只含前 160 个字符，完整内容用 GET `/api/v1/memos/{id}` 获取。POST 提交客户端生成的 UUID `id`、`kind`、`title`、`body`、`word_count`、`archived` 和 `revision`（新建为 0），返回 ID 和新版本。短句请求上限 128 KiB，文章 2 MiB。DELETE `/api/v1/memos/{id}?revision=版本号` 删除。写入和删除遇到版本冲突返回 409。

## 在 Microsoft Edge 安装 Jarvis

1. 连接 Tailscale，用 Edge 普通窗口打开自己的 Jarvis HTTPS 地址。进入「设置 → 安装 Jarvis」，或点击地址栏的安装图标。若未显示按钮，打开 Edge 的「… → 更多工具 → 应用」，选择安装当前站点。
2. 确认安装，选择在独立窗口中打开。可在安装后的提示中固定到任务栏，或右键任务栏上的 Jarvis 图标固定。启动时进入「今日」。
3. 在 Edge 地址栏打开 `edge://apps`，找到 Jarvis 进入详情，可管理或卸载应用。

应用启动仍需能访问 Jarvis。未注册离线缓存服务，不会为离线使用保存工作台、财务、设备页面或身份信息。

## FNine 阅读

「今日 → 正在阅读」显示在读总数和最近手动保存进度的 3 本书。点击封面或书名查看详情，点击「继续阅读」打开 FNine 的上次保存位置。百分比表示章内进度。切回 Jarvis 标签页会自动刷新，也可以点击卡片右上方的刷新按钮。「FNine 书架」可查看全部在读书籍。

1. 先在 FNine 完成初始设置。本地开发默认连接 `http://127.0.0.1:3000`，可用 `JARVIS_FNINE_ORIGIN` 指定其他地址。正式环境需显式指定 Jarvis 容器和浏览器都能访问的 FNine HTTPS 地址，不带路径或查询参数。
2. 在 Jarvis 主页点「连接 FNine」，输入成员 ID 和 PIN。初始管理员 ID 为 `owner`，无 PIN 的成员可留空 PIN。Jarvis 通过 FNine 的登录表单建立独立会话，仅在服务端内存中保留会话，不保存 PIN。连接由这个单用户 Jarvis 的所有设备共享，可在「设置」中断开。任一服务重启或会话失效后需要重新连接。
3. 浏览器打开 FNine 时请登录同一成员，否则看到的阅读位置可能不同。Jarvis 只读取书架、目录、进度和封面，不会更改阅读记录。

## 个人财务

顶部「新建 → 记一笔」可在任意页面使用。预算页可按月切换、直接选月或返回本月。选中日历日期可查看该日已完成的任务，月历格子与四象限隐藏已完成实例。

- 确认续费时选「放弃本期」会按原周期顺延，消耗一次剩余次数，不记账。
- 在订阅或借款的编辑窗口中删除。删除订阅会保留已付流水。删除借款需确认将一起撤销的本金及还款流水笔数，余额与收支会随之重算。


- 财务概览支持周一开始的自然周、月、年和自定义区间，按账户、类别及标签筛选。点击柱形、折线、环形、排行或消费日历查看相应流水。净资产包含所有账户和未结清本金。流水支持分页、CSV 导出及关联任务、日程。
- 所有金额均为人民币分。转账在一笔事务中写入，两侧分录由 SQLite 视图生成。余额校准记差额。只有确认过的收入、支出及利息影响收支，借款本金不占预算。新借款会创建本金流水。
- 月预算沿用最近一次配置，保存当月设置后独立生效。父类限额汇总子类。储蓄按当月净收支计算。预记流水、订阅及分期需手动确认，可调整实际金额和账户。
- 订阅以月为间隔，季付填 3、年付填 12。月末遇短月后会恢复原扣款日。借款年利率以基点存储，无息或等额月供，最多 600 期。浮动利率手动调整，按剩余本金更新未付计划。部分还款按实际本息确认一期，提前结清可改实际利息。为保持后续计算一致，分期按顺序确认，从末期开始撤销。

## 部署

需要 64 位 Linux、Docker Engine、Compose v2 或更新版本、Python 3.11+、OpenSSH、Tailscale、curl、acl、flock、ss 和 wakeonlan。在普通 Docker 用户下运行，部署需要 sudo -n，并在 Tailscale 控制台创建 svc:jarvis。先确认 3100、172.29.51.0/24 未占用。

1. Windows 维护连接可选用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\connect-pi.ps1`，脚本适用于已核验 SSH 主机指纹的 `spoon@raspberrypi`，别名为 `jarvis-pi`。请在本机设置非空密钥口令。
2. 将 scripts 目录放到树莓派，执行以下命令。把账号和域名替换为实际值。账号取自**访问端**的 Tailscale 登录名。

```sh
sh scripts/install-host.sh
export JARVIS_OWNER='your-login@example.com'
export JARVIS_ORIGIN='https://jarvis.example.ts.net'
export JARVIS_FNINE_ORIGIN='https://fnine.example.ts.net'  # 可选，使用自己的 FNine 地址
sh scripts/deploy.sh ghcr.io/deadpoetspoon/jarvis:0.3.0
sudo tailscale serve --bg --service=svc:jarvis --https=443 http://127.0.0.1:3100
tailscale serve status
```

如有提示，先在控制台批准服务主机。确认新域名的读写、设备查询正常后，旧版独占的 8443 可用 `sudo tailscale serve --https=8443 off` 关闭。不要重置其他 Serve 路由。更新 Jarvis 时复用相同变量和 deploy.sh，指定新版本即可。镜像私有时，先以部署账号在树莓派登录 ghcr.io。也可以在树莓派项目根目录执行 `docker build -t jarvis:local .`，再运行 `JARVIS_LOCAL_IMAGE=1 sh scripts/deploy.sh jarvis:local`。镜像构建支持 RUST_IMAGE、BASE_IMAGE、DEBIAN_MIRROR 和 CARGO_MIRROR 参数。

- install-host.sh 安装宿主机脚本及独立运行密钥。仅允许私有 Docker 网络中的 172.29.51.2 使用该密钥执行固定操作。部署时将密钥和已知主机文件只读挂载给容器 UID 10001。不要将其他服务加入此网络。
- 生产模式 `JARVIS_MODE=serve` 要求指定 `JARVIS_OWNER`、`JARVIS_ORIGIN` 和 `JARVIS_PROXY_IP`。部署脚本设置网关地址和 `JARVIS_SSH`。保留 127.0.0.1 端口绑定，信任宿主机本地用户及 Serve 注入的身份头。不要使用 Funnel 或转发未经清洗的身份头。
- 宿主机的 Docker 用户具有高权限。请保护注册文件及 Compose 项目。日志可能包含敏感信息，仅向本人展示。宿主机授权密钥可通过删除对应的 jarvis-runtime 公钥行撤销。
- 数据目录默认为 ./data（宿主机 ~/jarvis/data 绑定容器内 /app/data）。单实例使用，启动时迁移，按 UTC 日期用 VACUUM INTO 生成快照，保留最近 7 份。定期异地复制 backups。恢复时先停服务并备份整个目录，替换 jarvis.db，移走旧 WAL 和 SHM 文件，检查 UID 后重启。

## 升级和一次性导入

将当前版本 scripts 放在 ~/jarvis/scripts，并用 `sudo install -m 755 scripts/jarvis-host /usr/local/bin/jarvis-host` 更新受限命令。保持上面的环境变量。升级脚本识别旧 jarvis-data 命名卷，保留原卷及历史备份。使用 SQLite 在线备份和断网的 migrate 容器试跑。正式升级先 drain 已发布的 svc:jarvis，停旧容器并等待 3100 释放，重新备份后迁移，核对表计数、外键和完整性，验证新容器并 advertise。部署期间不要手动改容器。若切换失败，自动恢复旧目录和旧容器。恢复失败时先检查旧实例和数据库，保护好现场，再手动发布。

以下命令仅用于从本机 Yuvomi 2.98.0 首次导入。将 1 换为目标管理员 ID，导入期间暂停在 Yuvomi 中录入。日常升级不要设置 YUVOMI_UID。

```sh
image=ghcr.io/deadpoetspoon/jarvis:0.3.0
JARVIS_TRIAL_ONLY=1 YUVOMI_UID=1 sh scripts/deploy.sh "$image"
# 检查 trial-report 中的 reconciled 后再正式切换
YUVOMI_UID=1 sh scripts/deploy.sh "$image"
```

- 在 Yuvomi 容器内通过原驱动只读查询。仅传递目标账号业务字段与共享分类。密钥不离开原容器。每个账号仅导入一次，保留 import_mappings 和 import_batches。对离线副本可直接运行 `python3 scripts/import-yuvomi.py 副本.db --uid 1`，默认回滚，显式加 --commit 才写入。
- 待归类账户承接无账户的流水。双边转账合并。已关联的续费预记由订阅生成待确认项，其余未来流水待确认。原借款不再次入账，保留条款及逐期余额，按余额差分配分位舍入。总预算初值为分类限额合计。优先级依次映射为 low 1/1、none 2/2、medium 3/2、high 4/3、urgent 4/4。
- ~/jarvis/migration-backups 下按次保留升级检查点，含试运行副本、报告、旧镜像标识和升级前数据库。请限制目录权限、做好加密异地备份并按需清理。SQLite 文件本身未加密。手动回退时先 drain 和停机，保留当前目录，使用同一检查点的旧镜像与 old-data 或 pre-upgrade.db，首次迁移也可挂回原卷。不要让旧版直接打开新库。

## 宿主机服务

容器概览优先读取 Docker 统计。若缺少内存控制器，使用 cgroup v2 的 CPU 时间差与进程常驻内存合计（MiB RSS）。CPU 数据默认取两次刷新间的平均占用，空闲时可能为零。RSS 合计可能重复计算共享页。

Jarvis 镜像内置 Docker HEALTHCHECK，每 30 秒调用一次 `jarvis healthcheck`。GET /healthz 只返回 ok（200）或 unavailable（503），检查 HTTP 和 SQLite 可用性，不依赖 SSH。启动宽限 15 秒，每次超时 5 秒，连续失败 3 次标记为 unhealthy。查看状态可运行 `docker inspect -f '{{.State.Health.Status}}' jarvis`。部署脚本等待健康后再恢复发布。

设备页按 Tailscale 可见范围分在线与离线展示，支持搜索和折叠，30 秒刷新一次。编辑设备填入别名和 MAC 即可开启唤醒。若 MAC 与家目录 home_mac.txt 唯一一行相同则执行 `wakeonlan -f`，否则直接发送指定 MAC。最多等待 120 秒检查上线情况。

容器列表按需打开详情和日志，别名不改变实际名称。更新仅针对在树莓派上登记的运行中服务。根据实际启动参数创建权限为 600 的本地 JSON 文件，敏感配置留在宿主机。以下为两种示例。

```json
{"kind":"compose","file":"/home/user/library/compose.yml","service":"library"}
```

```json
{"kind":"run","args":["--restart","unless-stopped","-p","3000:3000","-v","/home/user/library:/data"],"command":[]}
```

在宿主机确认名称、端口、卷、环境、网络、重启策略和命令后运行 `/usr/local/bin/jarvis-host register --confirm 容器名 配置文件.json`。run 的 args 为镜像名前的选项，省略 -d、--name 和镜像名。command 为镜像名后的命令。登记信息保存在 ~/.local/share/jarvis-host/。外部重建或修改 Compose 后须重新登记。仅支持单文件、单实例、使用镜像的 Compose 服务（即使存在 build 也固定使用 --no-build）以及可复现启动配置的独立容器。自动移除、匿名卷、临时端口、有状态数据库迁移等场景请先人工评估。

「检查更新」会拉取原镜像标签并比较镜像 ID，15 分钟内确认才会重建。固定版本标签不会自动跨版本。检查不停止服务，但会改变本地标签指向。没有 HEALTHCHECK 时只验证进程持续运行 6 秒。失败时尝试恢复，Compose 回退会把本地同名标签指回原镜像。映射在 scripts/jarvis-host 的 SERVICES 中，只有已配置且发布中的服务才 drain，健康且端口可用后重新 advertise。DATA 中明确登记的本地数据目录会在停机后复制到 ~/.local/share/jarvis-host/backups，回退时尝试恢复。其他卷和外部依赖请独立备份。Jarvis 自身通过 deploy.sh 更新。

## 检查与发布

- `cargo fmt --all -- --check`、`cargo clippy --locked --all-targets -- -D warnings`、`cargo test --locked`。
- 浏览器测试依赖 Playwright 和 Chromium，使用独立空白开发数据库启动服务，端口 3101，依次运行 `node tests/browser.cjs`、`node tests/finance.cjs` 和 `node tests/memos.cjs`。仅在模拟环境运行。
- Linux 主机准备 alpine:3.22 镜像后执行 `python3 tests/host-smoke.py`，创建临时独立和 Compose 容器测试替换及回退，使用模拟的 Tailscale 回调。
- master 推送和 PR 自动检查。推送 vX.Y.Z 标签触发双架构原生构建、冒烟验证及 GHCR 发布。镜像标签包含 X.Y.Z 和 latest。

API 使用 /api/v1 前缀。GET planner?month=YYYY-MM 返回任务、当月计划日期、历史、日程和类别。POST tasks、events、categories 保存，DELETE 对应资源及 ID 删除。POST tasks/{id}/change 改变状态和优先级。GET finance/overview 返回财务快照，GET finance/pending 返回待确认项，POST finance/transactions、accounts、budgets、subscriptions、loans、tags 在 finance 前缀下保存。GET devices、containers、operations 查询家庭服务。写请求必须携带同源 Origin 和页面 meta 提供的 X-CSRF-Token。
