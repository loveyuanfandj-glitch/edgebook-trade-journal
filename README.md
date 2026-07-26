# Edgebook

面向 0DTE 短线交易的本地优先交易日志。它把交易前计划、风险控制、执行结果和盘后复盘放在一个流程里，并自动计算净盈亏、RR、实际 R 倍数、胜率和 MFE 捕获率。

## 本地运行

需要 Node.js `>=22.13.0`。

```bash
npm install
npm run dev
```

程序默认使用浏览器本地存储，不会把交易数据发送到服务器。建议定期使用页面内的 JSON 备份功能保存副本。

## 校验

```bash
npm run lint
npm test
```
