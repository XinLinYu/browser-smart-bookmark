---
status: accepted
---

# 访问统计采用 URL 级 G-Counter，离线合并采用无损并集而非 URL 墓碑

将访问统计 (`UrlStats`) 与书签树结构同步彻底拆层：`UrlStats` 归属于保守无损规则生成的 `CanonicalUrl`（同一 URL 在多文件夹共享统计），其点击数采用按浏览器实例 ID 分槽累计的 G-Counter（合并时按槽取 `max` 再求和）；v1.0 导出 JSON 移除挂在 URL 元数据上的 `deletedAt` 墓碑，离线「无损并集合并 (`SmartMerge`)」仅补齐新增并汇合统计，绝不反向删除本地书签，将真正的跨端删除与移动传播留给 v1.1 BYOS 的本地同步基线三方合并（Three-Way Merge）。

## Considered Options

- **在 `metadata[normalizedUrl]` 上挂 `deletedAt` 软删除墓碑**：同一 URL 收藏在多个文件夹中只删一份时会误伤存活副本，也无法表达文件夹删除或移动，且在手工导入旧离线备份时会导致意外删除本地现有书签。
- **单一整数 `visitCount` 合并时直接相加**：同一份离线导出文件被重复导入两次会使访问次数翻倍。

## Consequences

- 同一份离线 JSON 无论重复导入多少次，书签集合与访问次数都严格幂等，且多浏览器真实点击能够准确累加。
- v1.0 离线文件同步不支持自动跨端传播删除操作（需完全对齐时由用户显式选择带快照保护的「完全覆盖」模式）。
