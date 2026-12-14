# 学生版上线部署手册（单台服务器，Docker）

这份手册回答一个问题：拿到一台干净的 Linux 服务器，怎样把学生版安全地跑起来、备份好、出事能救回来。
上线的定义和后台一次性设置见 `openspec/launch-plan.md`；这里只管服务器这一侧。

**哪些写过实测，哪些没有。** 开发环境没有 Docker 守护进程，所以下面标 ⚠️ 的步骤（构建镜像、容器启动、Caddy 申请证书、防火墙）
没有真正跑过，第一次上服务器时请逐条对照"预期结果"核对。已经实测过的：覆盖文件合并后的端口只绑 127.0.0.1
（`docker compose config` 渲染结果）、全新服务器第一次打开会跳到注册页并在建好管理员后关闭注册、
`cookie_secure` 打开后的 Cookie 属性、备份 / 校验 / 恢复脚本、忘记管理员密码脚本、探测脚本。

## 0. 不在本手册范围、但会卡住上线的事

域名与 ICP 备案（未备案的域名指到大陆服务器，云厂商通常会拦 80/443）、支付与商户号、生成式 AI 服务的备案或登记咨询、
学生里是否有未成年人（条款、隐私、内容规则）、AI 提示文案过目、**吊销已泄露的旧密钥并换一把生产用的新中转站密钥**。
这些都由 yu 来定或来办，见 `openspec/launch-plan.md`。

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

- `enabled: true`：打开登录。此时还没有任何账号，**第一个到 `/register` 的人会成为管理员**，所以第 5 步必须在对外开放之前做完。
- `cookie_secure: true`：登录 Cookie 只走 HTTPS（`SameSite=None; Secure`）。所以第 6 步配好 HTTPS 之前，只有本机回环地址（走隧道）能登录，别的地址登不上。
- `token_expire_hours`：登录有效期，当前 24 小时，要不要改由 yu 定。
- 缺的字段会按默认值补齐（实测：只写 `{"enabled": true}` 也能启动）。
- **不要把 `backend_workers` 改成大于 1**：登录失败限次和中转站状态存在进程内存里，多进程会各算各的。
- 模型的 API 密钥只在后台界面里填，会存在 `data/` 里；项目根目录的 `.env` 会被有意忽略，也不要写进仓库。

## 4. 启动（容器只绑本机）⚠️

用学生版覆盖文件 `docker-compose.student.yml`：它把 8001 / 3782 收回到 `127.0.0.1`、不发布 PocketBase 端口、给日志加滚动上限。

```bash
cd /srv/deeptutor
python3 scripts/docker_compose.py -f docker-compose.yml -f docker-compose.student.yml up -d --build
```

第一次要拉镜像并构建前端，耗时取决于网络和机器。**预期结果：**

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
#   deeptutor 一栏是 healthy，Ports 只出现 127.0.0.1:3782->3782/tcp 和 127.0.0.1:8001->8001/tcp
#   不应出现 0.0.0.0:xxxx
ss -ltn | grep -E ':(3782|8001|8090)\b'      # 监听地址只有 127.0.0.1
curl -s http://127.0.0.1:8001/health/ready   # {"status":"ready"}
```

再从你自己的电脑上确认外面进不来（把 IP 换成服务器公网 IP，预期超时或拒绝）：

```bash
curl -m 5 http://<服务器公网IP>:3782/ ; curl -m 5 http://<服务器公网IP>:8001/health/ready
```

以后每次升级、重启都用同一条命令（`up -d --build`）。**两个 `-f` 一个都不能少**：只用 `docker-compose.yml` 会把 8001、3782、8090 发布到所有网卡；什么 `-f` 都不带，Compose 会优先读仓库里的 `compose.yaml`（那是给 rootless Podman 准备的另一套配置，没有沙箱服务），同样不是学生版要的。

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
先别填太大）、录价目、把模型放进套餐、界面语言改成中文（设置 → 通用 → 语言 → 界面语言）。

## 8. 上线前验收清单

逐条打勾，任何一条不过就先别邀请学生：

1. `docker ps` 里 `deeptutor` 是 healthy，端口只绑 127.0.0.1；外网 `curl` 3782 / 8001 不通（第 4 步）。
2. 注册已关闭（第 5 步两条 curl 都对）；管理员用域名登录成功，Cookie 带 `Secure`。
3. 建一个测试学生，用手机登录：能提问、能拍照传题、回答是**逐字出来**的（不是等很久再一下子出现）。回答流不流畅取决于整条链路，必须在真域名上看一次。
4. 后台给测试学生开套餐，提问后点数按预期扣减；删掉测试账号前确认它的旧登录立刻失效。
5. 故意输错 9 次密码：前 8 次提示密码不对，第 9 次提示"登录失败次数过多，请 10 分钟后再试"。
6. `docker restart deeptutor` 之后账号、对话、点数都还在。
7. 做一次备份并校验（第 9 节），再做一次恢复演练。
8. 三项人工检查（见本手册末尾）：真实照片、长流式、100 次调用。
9. 密钥文件权限：`ls -l data/system/auth/` 里 `auth_secret` 和 `users.json` 都应是 `-rw-------`（只有属主能读）。

## 9. 备份（每天一次，放到另一台机器上）

`scripts/backup_data.py` 只用标准库，服务不用停：SQLite 库（套餐账本 `plans.sqlite3`、各人的对话库）用 SQLite 自带的在线备份接口取一致快照并做完整性检查，
其余文件原样打包；日志、解析缓存、Redis、`*.lock` 默认不进包。需要读 `data/`，用 root 跑。

```bash
cd /srv/deeptutor
python3 scripts/backup_data.py backup --data ./data --out /var/backups/deeptutor --keep 14
python3 scripts/backup_data.py verify /var/backups/deeptutor/deeptutor-backup-<时间>.tar.gz
```

每天凌晨自动做（`/etc/cron.d/deeptutor-backup`）：

```text
30 3 * * * root cd /srv/deeptutor && python3 scripts/backup_data.py backup --data ./data --out /var/backups/deeptutor --keep 14 >> /var/log/deeptutor-backup.log 2>&1
```

- 失败时退出码非 0、错误写进日志；把退出码接到你习惯的告警渠道（邮件、企业微信或钉钉机器人都行），否则"备份其实一直在失败"没人知道。
- **备份包是机密**：里面有登录密钥、模型密钥、学生的对话和照片。权限已是 600；同机备份只防误删，防不了整机损坏，
  所以每天要同步到另一台机器或私有对象存储，上传前最好加密，例如 `gpg --symmetric --cipher-algo AES256 <文件>`（具体用 rclone、scp 还是厂商的命令行，看你用什么存储）。
- 每月做一次恢复演练，确认备份真能用：

  ```bash
  python3 scripts/backup_data.py restore /var/backups/deeptutor/<某个备份>.tar.gz --to /tmp/restore-drill
  ls /tmp/restore-drill/data/system      # 看到 auth、plans.sqlite3 等
  rm -rf /tmp/restore-drill
  ```

## 10. 日常和升级

每周花五分钟：`df -h /` 和 `du -sh data`（学生照片会一直涨）；后台「套餐与加包」页的「待核对」「停用的计量器」两个标签页有没有新条目
（计量器被自动停用时学生会突然看不到模型，目前没有主动提醒）；`tail /var/log/deeptutor-backup.log`。
再接一个外部探活（云厂商的站点监控即可）盯 `https://student.example.com/login`。

**删学生账号。** 后台「用户」页删除学生时，服务器先把账号停用，再删他的聊天库、传过的照片、记忆和个人设置，最后才删账号本身；套餐流水和审计记录留着。
Docker 部署里照片不在学生自己的目录下，而在共用工作区（宿主机上默认是 `data/user/workspace/outputs/.deeptutor/chat/` 下按账号算出来的目录），清理会一并处理，不用手动去找。
清理没做完时（多半是文件权限）后台会提示"账号已停用，但部分聊天记录或照片没能删掉"，账号还在；按服务器日志处理后再删一次即可。
备份里仍有删之前的数据，最长留 14 天（`--keep 14`，异地副本按各自的保留期）；用旧备份恢复时，已删的学生和他的数据会一起回来，恢复后要再删一遍。

升级流程：先备份，再换提交，再重建，最后做第 8 步的 3、4、6 条冒烟。

```bash
python3 scripts/backup_data.py backup --data ./data --out /var/backups/deeptutor --keep 14
git fetch origin && git checkout <新提交>
python3 scripts/docker_compose.py -f docker-compose.yml -f docker-compose.student.yml up -d --build
```

回滚：`git checkout <上一个提交>` 后再跑同一条 `up -d --build`。升级之间一般不需要迁移数据；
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
docker compose -f docker-compose.yml -f docker-compose.student.yml down
mv data data.broken-$(date +%Y%m%d-%H%M%S)
python3 scripts/backup_data.py restore /var/backups/deeptutor/<备份>.tar.gz --to .
python3 scripts/docker_compose.py -f docker-compose.yml -f docker-compose.student.yml up -d
```

`restore` 只会解到新位置：目标已有数据就拒绝，所以必须先把旧的挪走；解压前它会先把备份包完整检查一遍（包括里面每个 SQLite 库）。恢复后 `auth_secret` 也回来了，学生的登录继续有效。

**怀疑泄露了密钥或有人乱登录。** 后台把相关账号"停用"（立刻踢下线），重置密码；模型密钥在中转站那边吊销后，到后台换成新的。管理员对账号的操作（建号、删号、重置密码、停用、改角色）都留审计记录。

## 12. 微信机器人（可选，总开关默认关）

学生可以在微信里和辅导机器人聊天（文字、语音、拍照），家长可以在微信里看孩子的使用情况。走的是微信的 ClawBot（iLink）通道：**每个人用自己的微信扫码**，管理员替别人扫不了，也不需要微信公众号、企业微信或小程序。代码在 `deeptutor/services/wechat/`。不开这个功能，网页版一切照旧。

**开之前要想清楚的事（不是技术问题）**

- 微信随时可以改动或终止 ClawBot，也可能限制第三方机器人的类型、数量和频率（《微信ClawBot功能使用条款》）。所以网页永远是主入口，微信只是第二个入口；学生页上也写了这一点。
- 条款里第三方是独立的个人信息处理者，需要有自己的隐私政策。**这个仓库里目前还没有隐私政策，开放之前要先写好。** 机器人会记住每个微信用户的内部编号（用来认出人）和连接令牌，不保存微信里发来的文字；学生的问题照常存在学生自己的对话里。
- 未成年人使用 ClawBot 需要监护人陪同并同意条款。学生页上有一个确认框（"我已年满 18 岁，或者我的父母/监护人已经同意……"），家长在微信里回复「同意」也算监护人确认。这两句话要不要改成你们认可的说法，请自己看过。
- 机器人每条回答前后没有额外的"我是 AI"标签，只在欢迎语和 /帮助 里说了一次。如果备案或合规要求每条都标，要改 `deeptutor/services/wechat/messages.py` 里的 `AI_NOTICE` 和回答发送处。

**怎么打开**

1. 服务器要能访问 `ilinkai.weixin.qq.com` 和 `novac2c.cdn.weixin.qq.com`（443）。如果出网有白名单，加上这两个。代码只会连 `weixin.qq.com` / `wechat.com` 的 https 地址。
2. 管理员后台 →「微信机器人」→ 打开「允许微信连接」。页面上会显示网关状态：「网关运行中，已连接 N 个机器人。」，或者「网关没有响应。请确认服务器在运行，也可能正在重启。」（刚启动或重启后等几秒再看；一直没响应就看服务器日志里 `wechat gateway` 的报错）。
3. 学生在「我的账号」里的微信卡片连接自己的微信，按页面提示在微信的 ClawBot 聊天里发那 4 位数字。家长由学生在同一张卡片上添加：家长用自己的微信扫码，先给机器人发一句话，机器人说明后家长回复「同意」才算连接上（三天内没回复自动取消）。
4. 关掉开关会在几秒内暂停所有机器人，已有的连接保留，再打开就接着用。

**运行上要知道的**

- 网关只跑在多 worker 里的"领导"进程里（和其他后台任务一样），重启后几秒内自动重新连上，不用管。消息按微信那边的游标取，已经处理过的不会重复回答，也不会重复扣额度。
- 微信的登录态会失效（对方在微信里关了机器人、很久没用等）。失效的机器人会显示「需要重新扫码」，学生或家长重新扫一次就行；审计日志里有 `wechat_session_expired`。
- 微信连不上时机器人会退让重试，最长隔 10 分钟再试，日志里只有机器人 id 和结果，没有令牌和消息内容。
- 学生在微信里的提问走的就是网页上同一条聊天路径：套餐计量和学生规则都和网页一样，花的是学生自己的额度；家长的查询不问模型，不花额度。模型照套餐里给学生的模型选（和网页的选法一致：这段对话上次用的，其次管理员设的默认，其次第一个；带照片就只选能看图的）；套餐里没有能看图的模型时，学生发照片会被告知改用文字。
- 网页上模型有时会弹一张提问卡片、停下来等学生点选；微信里没有卡片，这个问题连同选项直接作为这一轮的回答发出，学生回一条消息就接着聊（停着的那一轮被收掉）。回答里给网页答题卡用的 `[[answer:q1]]` 标记不会发到微信。
- 一段对话太长、最近一轮自己就装不下模型的上下文时（多见于上下文窗口小的模型加好几张照片），机器人会告诉学生发 /新对话 重新开始。
- 每周日晚上 8 点（北京时间）机器人会尽力给家长推一份周报。微信只允许机器人在收到消息之后回话，所以推不推得出去取决于微信那边的限制：推不出去就算了，不补发。家长可以回复「关闭周报」。
- 令牌存在 `data/system/wechat/`（文件权限 0600）。**备份包里包含这些令牌**，备份要像密钥一样保管；恢复备份后，如果有人在备份之后解除过连接，机器人会回来，请再核对一遍。
- 删除学生账号时，他名下的机器人连同令牌一起删掉（`multi_user/purge.py`）；停用账号会让他的机器人（包括家长的）几秒内停下，不会回答任何话。
- 在微信里解除连接，或在网页上解除，微信里仍可能留着 ClawBot 的入口，要对方自己在微信里移除；机器人不会再回答。

**上线前的手工检查**（在真手机上做，云端和测试环境碰不到微信）

- 学生：扫码、输 4 位数字、问一道文字题、发一张作业照片、发一段语音、问一个会写很长的问题（看分段）、发 /额度 /新对话 /帮助。
- 家长：扫码、先发一句话、回复「同意」，看报告里的数字和网页管理后台对不对得上；再试「帮助」「关闭周报」「取消连接」。
- 第一个周日晚上 8 点后看有没有收到周报。
- 常量待实测：`services/wechat/ilink.py` 里的 `MAX_REPLIES_PER_INBOUND`（每条入站消息最多回几条，现在按 8 保守估计）、`services/wechat/formatting.py` 里的 `MAX_SEGMENT_CHARS`（每条最多多少字，现在 1800）。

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
