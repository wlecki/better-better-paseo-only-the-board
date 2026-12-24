import type { SettingsLanguage } from "./settings-strings";

const ZH: Readonly<Record<string, string>> = {
  Copy: "复制",
  "Copy selected": "复制选中",
  Copied: "已复制",
  "Couldn't copy": "复制失败",
  "Copy path": "复制路径",
  "Copy branch name": "复制分支名",
  "Copy host name": "复制主机名称",
  "Copy label name": "复制标签名称",
  "Copy folder name": "复制文件夹名",
  "Copy URL": "复制 URL",
  "Copy link": "复制链接",
  "Copy command": "复制命令",
  "Copy output": "复制输出",
  "Copy command and output": "复制命令和输出",
  "Copy file content": "复制文件内容",
  "Copy patch": "复制补丁",
  "Copy new content": "复制新内容",
  "Copy query": "复制查询",
  "Copy file list": "复制文件列表",
  "Copy result": "复制结果",
  "Copy arguments": "复制参数",
  "Copy code": "复制代码",
  "Copy Markdown table": "复制 Markdown 表格",
  "Copy as Markdown": "复制为 Markdown",
  "Copy as image": "复制为图片",
  "Copy log": "复制日志",
  "Copy description": "复制描述",
  "Copy thought": "复制思考",
  "Copy section": "复制段落",
  "Copy quote": "复制引用",
  "Copy reply": "复制回复",
  "Copy title": "复制标题",
  "Copy session ID": "复制会话 ID",
  "Copy workspace name": "复制工作区名称",
  "Copy project name": "复制项目名称",
  "Close menu": "关闭菜单",
  "Copy model name": "复制模型名称",
  "Copy agent": "复制 Agent",
  "Copy thinking level": "复制思考等级",
  "Copy start time": "复制开始时间",
  "Copy end time": "复制结束时间",
  "Copy input tokens": "复制输入 token 数",
  "Copy cached tokens": "复制缓存 token 数",
  "Copy output tokens": "复制输出 token 数",
  "Copy prompt": "复制提问",
  "Copy choice": "复制选项",
  "Copy translation": "复制译文",
  "Copy original": "复制原文",
};

export function toolbarLabel(label: string, language: SettingsLanguage): string {
  return language === "zh" ? ZH[label] ?? label : label;
}

export function copiedToast(label: string, language: SettingsLanguage): string {
  const base = label.replace(/^\d+\.\s*/, "");
  if (base.startsWith("Copy model name: ")) {
    const name = base.slice("Copy model name: ".length);
    return language === "zh" ? `已复制模型名称：${name}` : `Copied model name: ${name}`;
  }
  if (language === "zh") {
    const zh = ZH[base];
    return zh?.startsWith("复制") ? `已${zh}` : "已复制";
  }
  const match = /^Copy (.+)$/.exec(base);
  return match ? `Copied ${match[1]}` : "Copied";
}
