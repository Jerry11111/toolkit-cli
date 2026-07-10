# npm 发布指南（速查）

> 首次发布的完整过程与踩坑记录见 [npm-first-publish-log.md](./npm-first-publish-log.md)

## 日常发版（三步）

```bash
# 1. 确认工作区干净、测试通过
git status && npm run typecheck && npm test

# 2. 升版本号（自动 commit + tag）：patch=修复 / minor=新功能 / major=破坏性变更
npm version patch

# 3. 发布（prepublishOnly 会自动构建）
npm publish --access=public
```

## 发布后验证

```bash
npm view '@jason.bourne/toolkit-cli' version   # 应显示新版本号（新发布后同步可能延迟几分钟）
```

## 注意

- PowerShell 中包名必须加引号（`@` 开头会被解析为运算符）
- 同一版本号不能重复发布，发布前必须先 `npm version` 升版本
- 若提示未登录：`npm login`（账号 jason.bourne）
