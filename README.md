# RepoScout + Verifier

<p align="center">
  <strong>基于 TypeScript 的命令发现与验证流水线系统</strong>
</p>

<p align="center">
  <a href="#特性">特性</a> •
  <a href="#安装">安装</a> •
  <a href="#快速开始">快速开始</a> •
  <a href="#使用方法">使用方法</a> •
  <a href="#api文档">API 文档</a>
</p>

---

## 📋 目录

- [项目简介](#项目简介)
- [特性](#特性)
- [安装](#安装)
- [快速开始](#快速开始)
- [使用方法](#使用方法)
- [工作原理](#工作原理)
- [配置](#配置)
- [API 文档](#api文档)
- [许可证](#许可证)
- [联系方式](#联系方式)

## 🚀 项目简介

**RepoScout + Verifier** 是一个专为 CI/CD 工作流设计的 TypeScript 命令发现与验证流水线系统。它可以自动发现项目中的可用命令，并运行严格的验证流水线确保代码质量。

## ✨ 特性

- **🔍 RepoScout - 智能命令发现**
  - 基于证据的确定性评分
  - 自动检测 Makefile、package.json 等配置
  - 支持多种项目类型

- **🔒 Shell 安全层**
  - 白名单机制
  - 危险模式检测
  - 防止命令注入

- **✅ Verifier - 结构化验证**
  - 流水线式验证流程
  - 失败归因分析
  - 详细的输出报告

- **📊 证据追踪**
  - 每个命令都有来源和置信度
  - 透明的决策过程

## 📦 安装

```bash
# 克隆仓库
git clone <repository-url>
cd repo-scout-verifier

# 安装依赖
npm install

# 构建项目
npm run build
```

## 🎯 快速开始

```bash
# 在当前目录运行
npm start

# 在指定目录运行
npm start /path/to/project
```

## 💡 使用方法

### 命令行工具

```bash
# 基础用法
npx repo-scout-verifier

# 指定目录
npx repo-scout-verifier ./my-project

# 使用 npm 脚本
npm run verify
```

### 程序化 API

```typescript
import { repoScout, verifierRun, formatReport } from "repo-scout-verifier";

async function validateProject(cwd: string) {
  // 发现命令
  const { commands, risks, repoMap } = await repoScout(cwd);

  console.log("发现的命令:", commands);
  console.log("风险:", risks);

  // 运行验证流水线
  const report = await verifierRun(cwd, commands, true);

  console.log(formatReport(report));
  return report.ok;
}
```

## ⚙️ 工作原理

### 1. 命令发现 (RepoScout)

RepoScout 通过分析仓库结构自动发现可用命令，并提供基于证据的确定性评分：

**证据优先级（从强到弱）：**

| 来源                 | 确定性    | 说明         |
| -------------------- | --------- | ------------ |
| Makefile targets     | 0.98      | 最高优先级   |
| package.json scripts | 0.95      | Node.js 项目 |
| pyproject.toml 推断  | 0.60-0.70 | Python 项目  |
| README 提取          | 0.45      | 最低优先级   |

**支持的项目类型：**

- Node.js (npm, yarn, pnpm)
- Python (pip, poetry, uv)
- 混合项目

### 2. 安全层 (Shell 白名单)

所有 shell 命令都会经过安全检查：

- **允许的命令**：npm, pnpm, yarn, python, pytest, poetry, uv, make, git 等
- **拦截的模式**：rm, del, mkfs, curl \| sh, wget \| sh, fork bombs 等
- **无注入风险**：命令被解析和执行，不包含 shell 插值

### 3. 验证流水线 (Verifier)

命令按照严格顺序运行：

```
format → lint → typecheck → test → build
```

**特性：**

- 首次失败即停止（严格模式）
- 捕获 stdout/stderr 输出
- 持续时间追踪
- 失败归因（LSP 诊断或 stderr 解析）

## 📊 输出示例

```
============================================================
验证报告
============================================================

[✓ 通过] format
  命令: npm run -s format
  持续时间: 1200ms
  退出代码: 0

[✓ 通过] lint
  命令: npm run -s lint
  持续时间: 3400ms
  退出代码: 0

[✗ 失败] test
  命令: npm run -s test
  持续时间: 5600ms
  退出代码: 1

  stderr (最后 500 字符):
    ✗ 应该正确计算总和
    期望: 42
    实际: 43

============================================================
失败归因
============================================================
主要问题: [test] ✗ 应该正确计算总和

证据:
  1. 期望: 42
  2. 实际: 43

============================================================
总体结果: ✗ 失败
============================================================
```

## 🔧 配置

### 添加自定义命令到白名单

编辑 `src/bridges/mcp/tools/shell.ts`：

```typescript
const ALLOW_CMDS = new Set([
  // ... 现有命令
  "your-custom-command",
]);
```

### 修改验证顺序

编辑 `src/skills/verifier.ts`：

```typescript
const order: Array<keyof typeof commands> = [
  "format",
  "lint",
  "typecheck",
  "test",
  "build",
  // 添加自定义步骤
];
```

## 📚 API 文档

### `repoScout(cwd: string)`

在仓库中发现命令。

**返回：**

- `commands`: 发现的命令及其证据
- `risks`: 警告字符串数组
- `repoMap`: 仓库元数据

### `verifierRun(cwd, commands, strict?, lspDiagnosticsFn?)`

运行验证流水线。

**参数：**

- `cwd`: 工作目录
- `commands`: 来自 repoScout 的命令集
- `strict`: 首次失败即停止（默认：true）
- `lspDiagnosticsFn`: 可选的 LSP 诊断提供者

### `runShell(commandLine, cwd)`

执行带有安全检查的 shell 命令。

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## 📝 许可证

本项目采用 [MIT](LICENSE) 许可证。

## 📧 联系方式

- **作者**: Kyle
- **邮箱**: renke@fofvc.com

---

<p align="center">
  如果这个项目对您有帮助，请给 ⭐️ 支持一下！
</p>
