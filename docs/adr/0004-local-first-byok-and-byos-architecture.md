---
status: accepted
---

# 纯本地优先的 BYOK 与 BYOS 零服务端架构

整个开源项目永久不搭建、不维护任何中心化云端服务器，也不采集任何遥测或用户书签数据。大模型能力全部走客户端直连的 `BYOK`：面向非专业用户封装主流 `ModelProvider` 预设（千问、豆包、DeepSeek、OpenAI、Claude）及末尾进阶选项（本地 Ollama、自定义兼容接口），底层按厂商自动适配 OpenAI 兼容协议与 Anthropic 原生 Messages 协议（含浏览器直连所需请求头）。v1.1 跨设备自动同步全部走 `BYOS`（抽象统一 `SyncAdapter`，支持 WebDAV / GitHub / S3 / R2 与客户端端到端加密），且各 `ModelProvider` 的 API Key 与配置严格按厂商独立隔离在本地存储中，永不进入 JSON 导出或云同步负载。

## Considered Options

- **自建官方中转 AI 代理与云同步服务**：可降低普通用户初次配置门槛，但带来持续服务器运维成本、API 滥用风控与用户隐私信任负担，不符合纯开源本地优先定位。

## Consequences

- 开源项目零运维成本、零隐私合规风险，用户拥有 100% 数据主权。
- 客户端需自行处理大模型的 Token 预估、分批容错、本地 Ollama 跨域配置提示，以及未来 `SyncAdapter` 的凭据管理与冲突解决。
