import type { Metadata } from "next";
import { TradeJournal } from "./trade-journal";

export const metadata: Metadata = {
  title: "Edgebook · 0DTE 交易日志",
  description: "为短线期权交易设计的计划、复盘与纪律分析工具。",
};

export default function Home() {
  return <TradeJournal />;
}
