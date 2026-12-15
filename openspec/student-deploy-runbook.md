# 学生版上线部署手册（单台服务器，Docker）

这份手册回答一个问题：拿到一台干净的 Linux 服务器，怎样把学生版安全地跑起来、备份好、出事能救回来。
上线的定义和后台一次性设置见 `openspec/launch-plan.md`；这里只管服务器这一侧。

**哪些写过实测，哪些没有。** 开发环境能起 Docker 守护进程，但构建不了完整的 `deeptutor` 镜像（拉不到 Debian 的软件源），
所以下面标 ⚠️ 的步骤（构建镜像、`deeptutor` 容器启动、Caddy 申请证书、防火墙）没有真正跑过，第一次上服务器时请逐条对照"预期结果"核对，
`python3 scripts/student_ops.py check` 会替你对其中能自动查的部分。已经实测过的：覆盖文件合并后的端口只绑 127.0.0.1、不拉 PocketBase、
日志有上限（`docker compose config` 渲染结果，以及真起一个 redis 容器核对日志和端口）、`student_ops.py` 的自检对真 Docker 的输出（含故意把端口发布到所有网卡时报失败）、
全新服务器第一次打开会跳到注册页并在建好管理员后关闭注册、`cookie_secure` 打开后的 Cookie 属性、
备份 / 加密 / 同步 / 解密 / 校验 / 恢复整圈（真 gpg）、忘记管理员密码脚本、探测脚本。没实测的：真往企业微信、钉钉、飞书发告警消息（上线时用 `notify-test` 确认）。

## 0. 不在本手册范围、但会卡住上线的事

域名与 ICP 备案（未备案的域名指到大陆服务器，云厂商通常会拦 80/443）、支付与商户号、生成式 AI 服务的备案或登记咨询、
学生里是否有未成年人（条款、隐私、内容规则）、AI 提示文案过目、**吊销已泄露的旧密钥并换一把生产用的新中转站密钥**。
这些都由 yu 来定或来办，见 `openspec/launch-plan.md`。

## 速通版（照抄顺序，细节在各节）

拿到一台装好 Docker 的干净服务器，要做的事按这个顺序，**不要调换**（调换会留下"谁先打开谁当管理员"的窗口）：

```bash
git clone <仓库地址> /srv/deeptutor && cd /srv/deeptutor && git checkout <yu 指定的提交>   # 第 2 节
python3 scripts/student_ops.py init                  # 第 3 节：先写好认证配置
python3 scripts/student_ops.py up                    # 第 4 节：启动并自检（此时只有本机能访问）
# 在你自己的电脑上：ssh -L 3782:127.0.0.1:3782 <用户>@<服务器>，建管理员   # 第 5 节
# 装 Caddy、写 Caddyfile、reload                       # 第 6 节
python3 scripts/student_ops.py check --url https://student.example.com   # 第 8 节：全是通过才继续
python3 scripts/student_ops.py cron --install --url https://student.example.com   # 第 9 节：备份和告警
```

在你自己的电脑上再跑一次 `python3 scripts/student_ops.py outside-check <服务器公网IP>`（第 4 节），然后做第 7 节的后台设置和第 8 节的人工检查。

## 1. 服务器

- 系统：任意主流 Linux；建议 4 GB 以上内存（构建前端时内存吃紧，2 GB 的机器请先加 swap）。这是建议值，没有按具体配置测过。
- 安装 Docker Engine 和 Compose 插件，**Compose 要 2.24.4 及以上**（覆盖文件用了 `!override` / `!reset`）：

  ```bash
  docker version
  docker compose version     # 要 v2.24.4 或更高
  systemctl enable --now docker
  ```
- 时间要准（登录有效期按时钟算）：`timedatectl status` 里 `System clock synchronized: yes`。
- 防火墙和云厂商安全组：只放行 22（最好限定来源 IP）、80、443。
  Docker 自己写 iptables，`ufw` 拦不住它发布出来的端口，所以光靠防火墙不够，下一节还要让容器只绑本机。

## 2. 取代码

部署哪个提交由 yu 指定（`production` 分支怎么切见 `CLAUDE.md` 的 Git 工作流），不要部署没验收的分支。

```bash
git clone <仓库地址> /srv/deeptutor        # 私有仓库：给这台服务器配只读 deploy key，别把个人令牌放上来
cd /srv/deeptutor
git checkout <yu 指定的提交>
```

## 3. 启动前先写好配置（避免出现"谁先打开谁当管理员"的窗口）

全新服务器认证是关的（所有人都是管理员）。先把认证打开，再启动：

```bash
mkdir -p data/user/settings
cat > data/user/settings/auth.json <<'EOF'
{
  "enabled": true,
  "token_expire_hours": 24,
  "cookie_secure": true
}
EOF
```

不想手写的话运行 `python3 scripts/student_ops.py init`：`auth.json` 不存在才会写（内容同上），已有的文件它**不会改**，
只会在里面有不安全的设置（认证关着、`cookie_secure` 不是 true）时告诉你哪里要改。

- `enabled: true`：打开登录。此时还没有任何账号，**第一个到 `/register` 的人会成为管理员**，所以第 5 步必须在对外开放之前做完。
- `cookie_secure: true`：登录 Cookie 只走 HTTPS（`SameSite=None; Secure`）。所以第 6 步配好 HTTPS 之前，只有本机回环地址（走隧道）能登录，别的地址登不上。
- `token_expire_hours`：登录有效期，当前 24 小时，要不要改由 yu 定。
- 缺的字段会按默认值补齐（实测：只写 `{"enabled": true}` 也能启动）。
- **不要把 `backend_workers` 改成大于 1**：登录失败限次和中转站状态存在进程内存里，多进程会各算各的。
- 模型的 API 密钥只在后台界面里填，会存在 `data/` 里；项目根目录的 `.env` 会被有意忽略，也不要写进仓库。

## 4. 启动（容器只绑本机）⚠️

用学生版覆盖文件 `docker-compose.student.yml`：它把 8001 / 3782 收回到 `127.0.0.1`、不启动 PocketBase（学生版用不到它，省一个要从 ghcr.io 拉的镜像）、给所有容器的日志加滚动上限。
所以只会有三个容器：`deeptutor`、`deeptutor-redis`、`deeptutor-sandbox-runner`。

```bash
cd /srv/deeptutor
python3 scripts/student_ops.py up
```

`student_ops.py up` 永远带上两个 `-f`，在 `auth.json` 没写好时拒绝启动，启动后等 `deeptutor` 变 healthy 再自检一遍（第 8 步用的同一套检查）。
它做的事等价于这条长命令，需要时也可以手敲：

```bash
python3 scripts/docker_compose.py -f docker-compose.yml -f docker-compose.student.yml up -d --build
```

第一次要拉镜像并构建前端，耗时取决于网络和机器。构建里装 apt / pip / npm 包时已经先走国内镜像、不通再回官方源（见 `Dockerfile` 开头的 `ARG`）；
但基础镜像（`python:3.11-slim`、`node:22.23.4-slim`、`redis:7.4-alpine`）来自 Docker Hub，大陆服务器上常常拉到一半超时。
遇到 `pull access denied`、`TLS handshake timeout` 或一直卡在 `Pulling`：在云厂商控制台找到你账号专属的"镜像加速器"地址，写进 `/etc/docker/daemon.json`
（`{"registry-mirrors": ["<加速器地址>"]}`，已有别的配置就合并进去），`systemctl restart docker` 后重试。这条没有在大陆服务器上实测过，加速器地址各厂商不同、也会失效，以控制台当前给的为准。
**预期结果：**

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
#   三个容器都是 healthy；deeptutor 的 Ports 只出现 127.0.0.1:3782->3782/tcp 和 127.0.0.1:8001->8001/tcp
#   不应出现 0.0.0.0:xxxx，也不应有名叫 pocketbase 的容器
ss -ltn | grep -E ':(3782|8001|8090)\b'      # 只有 3782 和 8001，监听地址都是 127.0.0.1；没有 8090
curl -s http://127.0.0.1:8001/health/ready   # {"status":"ready"}
```

再从你自己的电脑上确认外面进不来（仓库在你电脑上有一份就行，把 IP 换成服务器公网 IP；内部端口都应是"连不上（正确）"）：

```bash
python3 scripts/student_ops.py outside-check <服务器公网IP>
# 等价的手动版：curl -m 5 http://<服务器公网IP>:3782/ ; curl -m 5 http://<服务器公网IP>:8001/health/ready
```

以后每次升级、重启都用同一条命令（`student_ops.py up`，回滚时加 `--no-build`）。**两个 `-f` 一个都不能少**：只用 `docker-compose.yml` 会把 8001、3782、8090 发布到所有网卡；什么 `-f` 都不带，Compose 会优先读仓库里的 `compose.yaml`（那是给 rootless Podman 准备的另一套配置，没有沙箱服务），同样不是学生版要的。

## 5. 建管理员：走 SSH 隧道，赶在对外开放之前 ⚠️

此时服务只有本机能访问，反向代理还没配，所以现在注册是安全的。在你自己的电脑上：

```bash
ssh -L 3782:127.0.0.1:3782 <用户>@<服务器>
```

保持这个窗口，用 Chrome / Edge / Firefox 打开 `http://127.0.0.1:3782/`：会自动跳到注册页，上面有蓝色提示"First user: …"。
填一个**不要叫 `admin`** 的用户名（最常被猜的名字）和强密码，注册后会跳到登录页。然后核对（在服务器上）：

```bash
curl -s http://127.0.0.1:3782/api/auth/is_first_user       # {"is_first_user":false}
curl -s -X POST http://127.0.0.1:3782/api/auth/register \
  -H 'Content-Type: application/json' -d '{"username":"x","password":"xxxxxxxx"}'
#   {"detail":"Self-registration is closed. Ask an administrator to create your account."}
```

两条都对，才能进下一步。这个页面以后也不会再让任何人自助注册，学生账号只能由管理员在后台创建。
（想在隧道里直接登录也行，Chromium 接受回环地址上的 Secure Cookie；Safari 不保证。登录留到第 6 步之后用域名做更稳妥。）

## 6. 反向代理和 HTTPS（Caddy 示例）⚠️

域名的 A 记录指向服务器，80 / 443 放行。按 Caddy 官方文档安装，`/etc/caddy/Caddyfile`：

```text
student.example.com {
	reverse_proxy 127.0.0.1:3782 {
		flush_interval -1
	}
}
```

`flush_interval -1` 让回答是流式的就立刻转给浏览器，不要代理攒够了再发。浏览器只和这一个域名通信，`/api` 和 `/ws` 由容器里的前端转发给后端，所以不需要配 CORS，也不需要对外开 8001。
用 nginx 的话要点是三条：放行 WebSocket 升级、关掉 `proxy_buffering`、把 `proxy_read_timeout` 放长；这一条没有实测过。

```bash
systemctl reload caddy
curl -sI https://student.example.com/login | head -1          # HTTP/2 200，证书有效
curl -sI http://student.example.com/login | head -3           # 自动跳到 https
```

用域名登录管理员，打开浏览器开发者工具核对：Cookie `dt_token` 带 `HttpOnly` 和 `Secure`。

## 7. 后台一次性设置

按 `openspec/launch-plan.md` 的「管理员在后台要做的配置」和「学生账号上线配置」做：新建模型配置（推理强度 `none`、视觉理解打开、上下文窗口按实际填，
先别填太大）、在套餐页的价格表单里录价目（不用手写 JSON）、把模型放进套餐、界面语言改成中文（设置 → 通用 → 语言 → 界面语言）。

## 8. 上线前验收清单

先在服务器上跑一遍自检，它替你核对下面第 1、2、9 条里能自动查的部分（容器 healthy、端口只绑本机、认证开着且注册已关、密钥文件权限；Cookie 的 `Secure` 属性仍要在浏览器里看），外加磁盘、备份和证书（微信机器人的总开关打开后，还会探两个微信地址能不能连出去、令牌文件的权限；微信那边的问题只算警告，不会半夜告警）；失败项旁边写着怎么修：

```bash
python3 scripts/student_ops.py check --url https://student.example.com --verify-backup
```

第 3 到 8 条要人在真手机、真域名上做，脚本代替不了。逐条打勾，任何一条不过就先别邀请学生：

1. `docker ps` 里 `deeptutor` 是 healthy，端口只绑 127.0.0.1；外网 `curl` 3782 / 8001 不通（第 4 步）。
2. 注册已关闭（第 5 步两条 curl 都对）；管理员用域名登录成功，Cookie 带 `Secure`。
3. 建一个测试学生，用手机登录：能提问、能拍照传题、回答是**逐字出来**的（不是等很久再一下子出现）。回答流不流畅取决于整条链路，必须在真域名上看一次。
4. 后台给测试学生开套餐，提问后点数按预期扣减；删掉测试账号前确认它的旧登录立刻失效。
5. 故意输错 9 次密码：前 8 次提示密码不对，第 9 次提示"登录失败次数过多，请 10 分钟后再试"。
6. `docker restart deeptutor` 之后账号、对话、点数都还在。
7. 做一次备份并校验（第 9 节），再做一次恢复演练。
8. 三项人工检查（见本手册末尾）：真实照片、长流式、100 次调用。
9. 密钥文件权限：`ls -l data/system/auth/` 里 `auth_secret` 和 `users.json` 都应是 `-rw-------`（只有属主能读）。

## 9. 备份和告警（每天一次，放到另一台机器上；备份失败、站点出问题会发到群里）

`scripts/backup_data.py` 只用标准库，服务不用停：SQLite 库（套餐账本 `plans.sqlite3`、各人的对话库）用 SQLite 自带的在线备份接口取一致快照并做完整性检查，
其余文件原样打包；日志、解析缓存、Redis、`*.lock` 默认不进包。需要读 `data/`，用 root 跑。`student_ops.py backup` 在它外面包了加密、同步到别处和失败告警。

**先手动做一次，确认能用：**

```bash
cd /srv/deeptutor
python3 scripts/student_ops.py backup --out /var/backups/deeptutor --keep 14
python3 scripts/backup_data.py verify /var/backups/deeptutor/deeptutor-backup-<时间>.tar.gz
```

**告警机器人（企业微信、钉钉、飞书的群机器人都行）。** 在群里加一个自定义机器人，拿到它的 webhook 地址，写进文件（地址是机密，别写在命令行里）：

```bash
install -d -m 755 /etc/deeptutor
install -m 600 /dev/null /etc/deeptutor/alert-webhook
vi /etc/deeptutor/alert-webhook          # 只放一行地址
python3 scripts/student_ops.py notify-test   # 群里应该收到一条"测试消息"
```

钉钉的机器人要在安全设置里选"自定义关键词"并填 `DeepTutor`（消息都带这个词）；暂不支持"加签"。同一批失败 6 小时内只发一次，恢复时再发一条，只有"失败"才发，"警告"不发。

**同步到另一台机器（备份放在同一块盘上防不了整机损坏）。** `--sync-cmd` 是备份完成后执行的命令，`{file}` 会换成备份文件，不经过 shell，所以路径里有空格也没事。
想先加密：准备一个口令文件（权限 600），备份包用它做 AES256 对称加密后再传，传完本机的加密副本就删掉：

```bash
install -m 600 /dev/null /etc/deeptutor/backup-passphrase
vi /etc/deeptutor/backup-passphrase       # 一行足够长的口令；另存一份到密码管理器——丢了它，异地备份就打不开
python3 scripts/student_ops.py backup --out /var/backups/deeptutor --keep 14 --notify \
  --gpg-passphrase-file /etc/deeptutor/backup-passphrase \
  --sync-cmd 'rclone copyto {file} 你的远端:deeptutor-backups/'
```

`rclone`、`scp` 还是厂商自己的命令行都行，只要退出码 0 代表传成功（非 0 会发告警）。想看这条命令和自己的存储对不对得上，先手动跑一次，再去远端看文件在不在。
用异地副本恢复时先解密，再走下面第 11 节的 `restore`：

```bash
gpg --batch --pinentry-mode loopback --passphrase-file /etc/deeptutor/backup-passphrase -d <文件>.tar.gz.gpg > /tmp/restore.tar.gz
python3 scripts/backup_data.py verify /tmp/restore.tar.gz
```

**装定时任务。** 先预览，再安装（要 root；把域名和同步命令换成你的）：

```bash
python3 scripts/student_ops.py cron --url https://student.example.com \
  --gpg-passphrase-file /etc/deeptutor/backup-passphrase --sync-cmd 'rclone copyto {file} 你的远端:deeptutor-backups/'
python3 scripts/student_ops.py cron --install --url https://student.example.com \
  --gpg-passphrase-file /etc/deeptutor/backup-passphrase --sync-cmd 'rclone copyto {file} 你的远端:deeptutor-backups/'
```

它写 `/etc/cron.d/deeptutor-ops`，里面两条：每天 03:30 备份；每 10 分钟自检一次（`check --quiet --notify`：一切正常不出声，有失败才发告警）。
这套告警盯得住的：备份没做成、备份超过 30 小时没更新、容器挂了、端口被暴露、认证被关、证书快到期、磁盘快满。
盯不住的是**整台服务器或它的网络都挂了**（脚本跑不起来就发不出告警），所以第 10 节的外部探活仍然要接。

- **备份包是机密**：里面有登录密钥、模型密钥、学生的对话和照片。权限已是 600；同机备份只防误删。
- 每月做一次恢复演练，确认备份真能用（先解密，如果加密过）：

  ```bash
  python3 scripts/backup_data.py restore /var/backups/deeptutor/<某个备份>.tar.gz --to /tmp/restore-drill
  ls /tmp/restore-drill/data/system      # 看到 auth、plans.sqlite3 等
  rm -rf /tmp/restore-drill
  ```

## 10. 日常和升级

每周花五分钟：`python3 scripts/student_ops.py check --url https://student.example.com`（磁盘剩余、备份够不够新、证书还剩几天都在里面）、`du -sh data`（学生照片会一直涨）；后台「套餐与加包」页的「待核对」「停用的计量器」两个标签页有没有新条目
（计量器被自动停用时学生会突然看不到模型，目前没有主动提醒）；`tail /var/log/deeptutor-backup.log`。
再接一个外部探活（云厂商的站点监控即可）盯 `https://student.example.com/login`。

**删学生账号。** 后台「用户」页删除学生时，服务器先把账号停用，再删他的聊天库、传过的照片、记忆和个人设置，最后才删账号本身；套餐流水和审计记录留着。
Docker 部署里照片不在学生自己的目录下，而在共用工作区（宿主机上默认是 `data/user/workspace/outputs/.deeptutor/chat/` 下按账号算出来的目录），清理会一并处理，不用手动去找。
清理没做完时（多半是文件权限）后台会提示"账号已停用，但部分聊天记录或照片没能删掉"，账号还在；按服务器日志处理后再删一次即可。
备份里仍有删之前的数据，最长留 14 天（`--keep 14`，异地副本按各自的保留期）；用旧备份恢复时，已删的学生和他的数据会一起回来，恢复后要再删一遍。

**常用命令速查**（都在 `/srv/deeptutor` 里；`docker compose` 后面都要带两个 `-f`，下面用 `$C` 代替）：

```bash
C="docker compose -f docker-compose.yml -f docker-compose.student.yml"
python3 scripts/student_ops.py check                 # 一键自检：哪里不对一眼看到
$C ps                                                # 三个容器的状态
$C logs --tail 100 -f deeptutor                      # 应用日志（流式）；redis、sandbox-runner 同理
docker restart deeptutor                             # 只重启应用（不重建）
$C down && python3 scripts/student_ops.py up --no-build   # 全部停掉再起
du -sh data; df -h /                                 # 数据和磁盘
```

升级流程：先备份，再换提交，再重建，最后做第 8 步的 3、4、6 条冒烟。

```bash
python3 scripts/backup_data.py backup --data ./data --out /var/backups/deeptutor --keep 14
git fetch origin && git checkout <新提交>
python3 scripts/student_ops.py up
```

回滚：`git checkout <上一个提交>` 后再跑 `python3 scripts/student_ops.py up --no-build`（镜像还在时不用重建；不在就去掉 `--no-build`）。升级之间一般不需要迁移数据；
如果新版改过数据格式，旧版可能读不了，这时用升级前的备份恢复（下一节）。

## 11. 出问题时

**忘了管理员密码。** 以应用账号进容器运行（不要用 root：root 写出的账号文件，应用读不了，脚本也会拒绝 root）：

```bash
docker exec -it -u deeptutor -w /app deeptutor python scripts/reset_admin_password.py <管理员用户名>
```

按提示输入两遍新密码。该账号之前所有已登录的浏览器会被踢下线。如果刚被锁住（失败次数限次记在进程内存里，脚本清不掉），等 10 分钟或 `docker restart deeptutor`。

**数据损坏或整机重装。** 用最近一份备份恢复（会回到备份那一刻：之后的对话和点数扣减会丢，学生可能多出一点额度，必要时人工核对）：

```bash
cd /srv/deeptutor
docker compose -f docker-compose.yml -f docker-compose.student.yml down       # 整机重装时还没有容器，这条什么都不做
mv data data.broken-$(date +%Y%m%d-%H%M%S)                                    # 整机重装时还没有 data，跳过这一行
python3 scripts/backup_data.py restore /var/backups/deeptutor/<备份>.tar.gz --to .
python3 scripts/student_ops.py up --no-build                                  # 镜像还没构建过就去掉 --no-build
python3 scripts/student_ops.py check --url https://student.example.com
```

备份是从异地拿回来的加密文件（`.tar.gz.gpg`）时，先按第 9 节解密成 `.tar.gz` 再 `restore`。整机重装后还要重新装反向代理（第 6 节）和定时任务（第 9 节）；
`auth.json` 在备份里，会跟着回来，所以 `up` 的认证保护不会拦你。

`restore` 只会解到新位置：目标已有数据就拒绝，所以必须先把旧的挪走；解压前它会先把备份包完整检查一遍（包括里面每个 SQLite 库）。恢复后 `auth_secret` 也回来了，学生的登录继续有效。

**怀疑泄露了密钥或有人乱登录。** 后台把相关账号"停用"（立刻踢下线），重置密码；模型密钥在中转站那边吊销后，到后台换成新的。管理员对账号的操作（建号、删号、重置密码、停用、改角色）都留审计记录。

## 附：上线前三项人工检查

这三项只有 yu 能在真实服务器和真实密钥下做，结果决定要不要调整模型配置。

1. **真实照片。** 找 3 到 5 张真的学生拍照题（手写、歪斜、反光、一页好几题），用测试学生账号在手机上传，看读得对不对。没通过的话换视觉模型，不要硬上。
2. **长流式回答是否逐字到。** 下面的探测脚本跑完 100 次调用后会自动做一次长流式检查（也可以单独跑：加 `--only-stream-check`），再用手机在真域名上看一次回答的出现方式。前者测中转站，后者测整条链路（代理有没有攒包）。
3. **100 次调用的卡顿数。** 之前从 yu 的电脑测过：小调用多数 0.7 到 1.7 秒，19 次里有 3 次卡 22 到 47 秒，原因不明。必须从真服务器、用生产密钥再量一次（约 1 美分）：

   ```bash
   export RELAY_BASE_URL=https://中转站域名/v1      # 含 /v1
   export RELAY_API_KEY=sk-...                      # 只放环境变量，不要写在命令行里
   export RELAY_MODEL=<套餐里那个模型名>
   nohup python3 scripts/relay_latency_probe.py --json-out /tmp/relay-probe.json > /tmp/relay-probe.log 2>&1 &
   tail -f /tmp/relay-probe.log       # 约 30 分钟，结束时打印汇总
   ```

   默认发 100 次小调用（平均分散在 30 分钟里，间隔忽长忽短，好看出"空闲多久之后最慢"），再做一次长流式检查。
   自定义或 OpenAI 类绑定加 `--thinking-off reasoning`（发 `reasoning_effort=none`）。密钥不会被打印，也不会写进结果文件。
   读结果：看"卡顿占比"和最慢那几次前面空闲了多久；流式一栏会直接判断是"逐步到达"还是"几乎一次性到达"。
   一个参考线（没有依据，只帮你读结果，取舍由 yu 定）：卡顿占比低于 1% 且最慢不过半分钟，学生基本无感；
   超过 5% 就先和中转站确认，或换线路再测。
