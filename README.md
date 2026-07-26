# Edgebook

面向 0DTE 短线交易的本地优先交易日志。它把交易前计划、风险控制、执行结果和盘后复盘放在一个流程里，帮助交易者把方向判断沉淀为可验证的交易系统。

![Edgebook 交易日志](public/og.png)

## 功能

- 交易前填写方向、入场条件、止损、止盈和计划 RR
- 自动检查入场时段、仓位、最大风险和强制平仓时间
- 记录 MFE、MAE、情绪、错误原因和下一次改进措施
- 自动计算净盈亏、收益率、实际 R、胜率和 MFE 捕获率
- 集中提醒尚未完成复盘的交易
- 导入 Futu 历史成交 CSV
- 导出交易 CSV，并通过 JSON 完整备份或恢复数据

## 数据与隐私

Edgebook 默认使用浏览器 `localStorage` 保存设置和交易记录，不会把交易数据发送到服务器。不同浏览器或设备之间不会自动同步；清除浏览器数据之前，请先使用页面内的 JSON 备份功能。

## 本地运行

需要 Node.js `>=22.13.0`。

```bash
npm install
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000) 即可使用。

## 校验

```bash
npm run lint
npm test
```

## 技术栈

Next.js、React、TypeScript、vinext 与 Cloudflare Workers。

## 风险提示

本项目仅用于交易记录和复盘，不构成投资建议，也不能保证任何策略盈利。0DTE 期权可能在很短时间内损失全部权利金。

## License

[MIT](LICENSE)
