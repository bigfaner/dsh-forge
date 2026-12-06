import { join } from "node:path";

/** 单文件校验结论：reason ∈ {missing, slug-segment-miss} */
export interface DebtSpecViolation {
  /** 归一化后的原始申报路径 */
  readonly spec: string;
  readonly reasons: readonly ("missing" | "slug-segment-miss")[];
}

/**
 * 欠账申报文件纯校验（零 IO——exists 注入，测试进程内指临时目录）：
 * specs 逐项校验，收集制不短路（一条错误报齐）。
 * root = 项目检出根（绝对路径）；不读文件内容。
 */
export function debtSpecViolationsOf(input: {
  readonly specs: readonly string[];
  readonly slug: string;
  readonly root: string;
  readonly exists: (absPath: string) => boolean;
}): readonly DebtSpecViolation[] {
  return input.specs.flatMap((spec) => {
    const normalized = spec.replace(/\\/g, "/");
    const reasons: ("missing" | "slug-segment-miss")[] = [];
    if (!input.exists(join(input.root, normalized))) reasons.push("missing");
    if (!normalized.split("/").some((segment) => segment === input.slug)) reasons.push("slug-segment-miss");
    return reasons.length === 0 ? [] : [{ spec: normalized, reasons }];
  });
}
