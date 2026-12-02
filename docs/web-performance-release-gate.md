# Web 发布前卡顿测试

每次发布先测试同一份生产构建，性能失败、缺项或版本不符时禁止 Pages 和 Docker 发布。功能测试通过不能替代性能测试。App 继续使用 PicLex 仓库的 `scripts/run-app-performance.py`、`scripts/check-app-performance.py` 和真机归档门禁；Web 的结果不替代 App 真机证据。

## 独立入口

在无主机音频设备、PulseAudio 或系统朗读连接的独立 Linux 环境运行。浏览器另有媒体静音和隔离 TTS。保留真实网页、动画、输入处理、存储及同步处理；不修改系统音量，不用模拟器。

```sh
npm run test:performance -- --dist dist --source "$RELEASE_SHA" --output performance-results --channel chrome
# 上线后可复测；期间发生新部署会失败，不能混用两个版本。
npm run test:performance -- --url https://zhaoolee.com/piclex-web/ --source "$RELEASE_SHA" --output live-performance --channel chrome
```

国内站不公开部署清单时，先只读获取服务器 `current/release.json`，用 `--manifest server-release.json` 传入；仍逐项验证实际HTTPS资源，测试前后核对服务器当前版本。目录必须不存在，不覆盖旧失败证据。浏览器启动前和每轮页面准备完毕、开始记录前，都要求整个Linux环境连续5秒CPU使用低于35%、系统负载低于CPU核数的80%。每次最多等10分钟，仍繁忙则阻塞。保留每轮的前置观测，采样开始后的失败照常记录。每轮记录环境CPU占用，达到85%或缺失环境证据不能放行；这不豁免任何应用性能阈值。`dist/release.json`、实际 HTML 和入口 JS/CSS 的 SHA256 必须与目标源码版本一致。CI 复用功能浏览器测试使用的同一个构建产物；不会为性能测试另建简化页面。

## 场景及判定

桌面 1440×1000 和触屏 390×844，各执行四种场景、每种三轮，共24轮：

- 连续拼写并自动完成、切题，至少40次真实输入和3次完成。
- 连续自由听写，每轮在简单模式作答三句并确认换题，覆盖逐字母提示、自动补空格和校验。门禁要求至少40次真实输入和2次完成。
- 拼单词、练听力、练口语连续切换，每个模块至少停稳两次。
- 5,000条合成答题、5,000条单词进度和对应经验记录下，自动同步同时连续拼写。检查同步上传内容，确保实际处理了历史数据。

使用全新浏览器上下文、合成卡组和隔离存储。触屏字符输入和模块切换启用 Chrome `Emulation.setEmitTouchEventsForMouse`，通过 `Input.dispatchMouseEvent` 驱动该浏览器触摸模拟器；浏览器生成真实可信的pointer/touch事件和兼容click，逐轮核对全部数量。鼠标协议的确认在事件被浏览器转换后不会返回，脚本改为等待页面实际收到对应可信touchend和click（5秒超时）；没有输入不能继续。先等待页面确认收到真实可信touchstart，再保持50ms后抬起，避免协议传输延迟把实际按压缩短；按下/抬起均为可信事件，逐字检查可见、启用和坐标命中；不额外放慢字间隔。原始报告保留触摸时间/目标/可信性、各类可信事件数量和完整 Event Timing 分段字段，触屏模块每轮必须至少9次可信触摸（窄视口鼠标点击不能放行），实际出现的 click 不过滤。旧 `dispatchTouchEvent` 在事件打时间戳后另等合成器同步和异步控件命中，失败trace显示约50ms发生在renderer收到输入前；[Chromium实现](https://raw.githubusercontent.com/chromium/chromium/main/content/browser/devtools/protocol/input_handler.cc)与失败证据已保留，新驱动不改写时间戳、不扣除延迟、不筛掉事件，50ms持续时间取自 [Chrome 合成点击的协议默认值](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Input.pdl)。控制实验必须能抓住120ms真实处理阻塞。WebDAV 只替换远程传输为内存夹具，不替换网页中的数据库读取、合并、编码、哈希、恢复和上传校验，不连接用户账户。网络异常、真实媒体自动播放权限和跨端备份正确性另由完整浏览器套件验收。TTS 的系统发声在这里隔离，不以播放声音作为性能通过条件。

每轮均需至少8秒操作和尾段、120个动画帧、真实页面 Paint 与主线程任务。拼写检查字母动画和粒子调用。自由听写保留逐字母反馈和完成动画。禁止 reduced motion、后台页面、空场景及只打日志没有操作的样本。

| 指标 | 每轮门槛 |
| --- | --- |
| Chrome trace 主线程单个任务 | 小于33ms，达到阈值次数为0 |
| requestAnimationFrame 间隔 | 小于50ms，达到阈值次数为0 |
| Long Tasks / Long Animation Frames | 0 |
| Event Timing 输入到绘制时长 | 小于100ms，达到阈值次数为0 |

以上是项目发布要求，不是“所有设备永久不卡”的承诺。rAF 间隔记录浏览器调度，不冒充屏幕实际呈现帧或平均FPS；Event Timing 只报告浏览器提供的事件，缺少慢事件不能被写成0ms输入延迟。Linux Chrome 测量不能代表物理手机或所有 Safari 版本。保留每轮峰值和原始记录，不把失败轮次平均掉、不放宽阈值、不开重试挑选全绿。

## 证据和门禁

可加 `--diagnostic-scenario sync` 做定位；它仍因缺少完整24轮而非零退出，不能作为发布凭据。报告记录采样脚本与规则自身的SHA256。

每轮 `*.trace.json.gz` 是原始 Chrome trace；`*.json` 保存逐帧间隔、Event Timing、长任务、真实动作与效果覆盖。`report.json` 汇总版本、资源哈希、环境和每轮结果。非零退出表示不能发布；失败证据必须保留，诊断修复后对新候选测量。

CI 将桌面/触屏 × 四场景分配到八个独立 GitHub runner，每个 runner 仍顺序执行三轮；不在同一测量环境并发浏览器。`--shard desktop/spelling` 等参数只生成 `shard-passed` 部分回执，不能直接发布。汇总 `Performance release gate` 要求八组作业都成功，核对源码、产物资源、浏览器版本、夹具及采样器哈希，逐个读取24份原始trace复算主线程任务与Paint，并用原完整规则再次检查每轮及覆盖。任一缺项、重复、错版本、峰值超标或诊断样本都阻止发布；独立运行不传 `--shard` 时仍执行原24轮。

`Performance release gate` 与完整浏览器检查一起作为 Pages 和 Docker 的依赖。Docker 仅接收完整 `Check and publish` 验证的产物；独立 tag／手工入口先查找同一提交已成功的全部分片与性能检查，复用其未过期构建；找不到则阻止发布，不关闭这些入口，也不能绕过门禁。门禁自身的反例测试通过 `npm test` 执行，包括单个峰值、无效数值、空采样、少操作、关闭特效、缺同步、重复和缺失轮次。

触摸驱动延迟回归：在独立Linux中运行 `node scripts/check-performance-touch.mjs`。脚本直接执行发布采样器中的tap函数，只给按下指令增加35ms传输延迟，验证三次真实可信触摸/点击和每次不少于40ms的原有按压要求；不修改浏览器事件时间戳或性能阈值。可传入旧版runner文件作失败对照。
