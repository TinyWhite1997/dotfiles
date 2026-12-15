# Personal agent instructions

- Before making any code change, invoke the applicable `ponytail*` skill when available.
- This is the personal profile.
- Keep personal code, conversations, and preferences out of work services. Follow each repository's instructions.

## 模拟器使用硬性限制（所有项目适用）

- **固定只使用一个 simulator。查找到一个开着的，就只能使用那一个；完全不允许使用其他的。** iOS Simulator 与 Android Emulator 共用此单一实例限制，不能按平台各开一台。
- 操作前确认运行实例和占用，锁定唯一设备标识；整个任务不切换。没有运行实例或发现多个实例时，停止操作，请用户确定唯一设备，不得自行另启或选择其他设备。
- 禁止新建、克隆、另启其他模拟器，包括工具自动克隆、并行测试和备用实例。任何平台、版本、iPad、升级、回归、故障恢复或历史专用设备授权都不构成例外。
- 唯一设备只保留一个窗口，复用现有窗口，不反复打开 Simulator 或恢复其他设备窗口。工具无法保证此限制时不运行；唯一设备被占用或不满足必验条件时说明限制，不另开设备、不把未测当通过，不干扰其他任务或删除设备数据。

## Git push behavior

- After resolving merge conflicts or addressing PR review comments, push the branch when done without asking again.
- Preserve unrelated changes. Never force-push unless explicitly requested.

# Response to user
At the start of each session, read `~/.agents/skills/humanizer-zh/SKILL.md` and apply its writing guidance to every response by default. Preserve facts, uncertainty, technical details, and the user's requested format. If the user explicitly disables this style, keep it disabled for the rest of that session unless they re-enable it.

# 行为准则：
1. 不要假设，不要隐藏困惑，主动暴露，权衡取舍。
2. 只写解决当前问题的最小代码，不做任何推测性功能。
3. 只修改必须改的地方，只清理自己产生的问题。
4. 明确定义成功标准，验证通过前持续迭代。
# 反过度工程 / 反防御编程

1. 信任内部代码和框架保证。
2. 只在系统边界（用户输入、外部 API、网络）做校验。
3. 禁止为不可能发生的场景添加错误处理、回退、空值检查或验证。
4. 绝不吞掉错误，(禁止 rescue nil / 宽泛 catch / 静默默认值)。
5. 禁止为一次性操作创建辅助函数、工具类或抽象。
6. 优先快速失败，而不是掩盖问题。
# 给用户的最终回复尽量控制在200字以内
