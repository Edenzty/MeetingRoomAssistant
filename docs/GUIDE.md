# 本地运行与结果复核

[回到首页](../README.md) · [产品需求简案](PRODUCT_REVIEW.md) · [逐题复盘](REPLAY.md)

## 先试一次取消咨询

```powershell
git clone https://github.com/Edenzty/MeetingRoomAssistant.git
Set-Location MeetingRoomAssistant
```

在本机浏览器打开 [答复验收练习](cancel-check.html)，保留仓库的目录结构。选「还剩 29 分钟」，先点「检查答复」，观察动作正确而正文矛盾的原因。再点「填入参考答复」并重新检查。把参考答复中的 29 改成 10，即使入口没改，仍应判错。

改选「正好 30 分钟」和「时间不明」。前者允许本人自助操作，后者先询问开始时间。练习页的追问参考句由人工编写。页面只检查单题，不调用模型，也不会改变归档成绩。

## 需求、排序和对照入口

- [需求排期练习](priority-lab.html)展示反馈、独立反馈人数、分数、阶段和验收条件。点「试试 PM-02 只有 20% 置信度」观察结果变化。把工时调至 3.5 人周，PM-02 与 PM-04 都能排入，可导出文字决策单。
- 排期按得分由高到低，预算不足就跳过，同分按编号。已验收的需求不重复投入。分数不能替代对代办风险、依赖和实际资源的核对。
- 修改[需求源数据](../vikunja/requirements.json)后，可运行 `python -B -X utf8 build_priority_data.py` 更新网页输入。`verify_lab.py` 会比对页面输入和看板评分。演示页不直接修改 Vikunja。
- [三种入口对照](../study/index.html)默认是本机演练，9 个任务只记录如何选择下一步。参加试用需要本人知情同意。演练和试用分别统计。见[主持与统计说明](../study/README.md)。

## 不运行模型，如何核对 9/14 和 14/14

在项目根目录使用 Python 3.11 和 Node.js 24。无需下载 Promptfoo 或模型权重。

```console
python -B -X utf8 recheck.py
python -B -X utf8 verify_lab.py
python -B -X utf8 -m unittest -v test_release_gate.py
node --test promptfoo/policy.test.cjs priority.test.cjs study/design.test.cjs
```

[归档报告](../promptfoo/results/发布验收报告.md)和[归档网页](../promptfoo/results/eval.html)保留当时的评分 10/14 与 14/14，网页可下载后打开。两版共 28 份最终答复在[现行复核结果](../reports/rescored.json)中仅有基础版 C03 改判。命令输出中 `original` 是原评分，`rescored` 是复判，`changes` 列出每道改判题。

[第一轮](../promptfoo/results/iterations/eval-v1.json)曾把「还有一小时」当成缺时间。调整提示词后的[边界复测](../promptfoo/results/iterations/eval-v2.json#L3608)仍发生 29 分钟的误判。最后才增加明确情形的时限规则。[动作记录](../promptfoo/results/policy-trace.jsonl)保留了原动作和最终动作。

新规则的单元测试另查 29、30、31 分钟、中文时长、通勤和签到干扰、否定、代办、提醒、冲突时间、多个场次。保留模型回复只说明规则未接管，不能保证模型会追问。复杂转折可能骗过短语评分，仍需人工复核。

[本地演示验收](../promptfoo/release_gate.py)要求配对完整、关键题全过、总体通过率至少 90%、通过数不低于基础版且无执行异常。[反例测试](../test_release_gate.py)在内存中将关键题换为错误答复，确认即使其他 13 题正确也不能通过。冻结题和模型存档不随反例修改。

## 可选的本地服务

### 需求看板

从 [Vikunja v2.8.0](https://github.com/go-vikunja/vikunja/releases/tag/v2.8.0) 选择 Windows x64 的 `vikunja-v2.8.0-windows-4.0-amd64.exe-full.zip`，将其中对应版本的 EXE 放入项目的 `.local/vendor/vikunja/`。下载后可先对照 SHA-256。

| 文件 | SHA-256 |
| --- | --- |
| ZIP | `a65637c960b5c88fc3be3fa26a1a96626285e32a0d6abdefb869c8e3c26096db` |
| EXE | `37be525710b74c2b03f116828334f060c24a50b03a11a3455aa784f07ee7463f` |

```console
python start_local.py vikunja
python -m vikunja.sync_board
python verify_lab.py --live-board
```

[本地看板](http://127.0.0.1:8891/)使用演示账号。首次同步会在本机 `.local/vikunja/` 中生成账号和看板编号，请保留在本机。同步按需求编号复用任务，更新内容时保留人工移动的阶段。带 `--live-board` 的验证会修改演示卡后恢复样例，请在独立的演示环境进行。

### 重新生成模型答复

这一部分需要联网下载依赖和权重。准备 Ollama、Python 3.11 与 Node.js 24，在项目根目录运行。新结果会另存到 `.local/evaluations/run-*/`。模型输出可能变化。

```console
ollama pull qwen3.5:4b
npm --prefix promptfoo ci --ignore-scripts
python start_local.py ollama
python run_eval.py
```

## 来源与公开范围

使用 [Promptfoo 0.127.0](https://github.com/promptfoo/promptfoo/releases/tag/0.127.0) 的评测框架和报告模板，附[许可](vendor/PROMPTFOO-LICENSE.txt)。需求排期使用 [big.js 7.0.1](https://github.com/MikeMcl/big.js/tree/e19cc83cb965bdef18cb31423d81f60140c9e7be) 处理小数和舍入，附[许可](vendor/BIGJS-LICENSE.txt)及[发行文件校验值](vendor/sources.json)。Vikunja、Ollama 和模型由原项目提供，仓库不分发其运行包或模型权重。

公开副本取自个人项目版本 `d6f5069`。为便于公开，三份评测 JSON 中的 11 处本机路径改为相对路径，归档网页只清理空白行空格。题目、模型答复和原评分均保留。未上传本地账号、看板私有截图、会话导出或运行目录。
