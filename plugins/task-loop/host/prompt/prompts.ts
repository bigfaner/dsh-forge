// 提示词正本常量集中导出点——prompts/<kebab>.md 经构建期内联（md-inline 读取器）
// 生成的字符串常量，命名 <KEBAB 转 UPPER_SNAKE>_MD。仅本插件内消费，不入 package
// exports（提示词是插件内部事实）；渲染函数设计为「md 文本 + 运行期事实」纯函数，
// 本模块常量只做薄接线。
import testDiscipline from "../../prompts/test-discipline.md";
import loopStatic from "../../prompts/loop-static.md";
import loopStaticSubagent from "../../prompts/loop-static-subagent.md";
import loopRunning from "../../prompts/loop-running.md";
import loopBlockedSingle from "../../prompts/loop-blocked-single.md";
import loopPausedTask from "../../prompts/loop-paused-task.md";
import loopDeadlock from "../../prompts/loop-deadlock.md";
import loopFinishedAll from "../../prompts/loop-finished-all.md";
import loopTimeout from "../../prompts/loop-timeout.md";
import loopHalt from "../../prompts/loop-halt.md";

export const TEST_DISCIPLINE_MD = testDiscipline;
export const LOOP_STATIC_MD = loopStatic;
export const LOOP_STATIC_SUBAGENT_MD = loopStaticSubagent;
export const LOOP_RUNNING_MD = loopRunning;
export const LOOP_BLOCKED_SINGLE_MD = loopBlockedSingle;
export const LOOP_PAUSED_TASK_MD = loopPausedTask;
export const LOOP_DEADLOCK_MD = loopDeadlock;
export const LOOP_FINISHED_ALL_MD = loopFinishedAll;
export const LOOP_TIMEOUT_MD = loopTimeout;
export const LOOP_HALT_MD = loopHalt;
