"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";

type View = "dashboard" | "new" | "journal" | "rules";
type SetupType = "open-drive" | "first-hour" | "reversal" | "custom";
type OptionType = "call" | "put";
type TradeStatus = "planned" | "open" | "closed";

type Checklist = {
  nqAligned: boolean;
  vwapConfirmed: boolean;
  structureConfirmed: boolean;
  spreadAcceptable: boolean;
  noRevengeTrade: boolean;
};

type Trade = {
  id: string;
  date: string;
  contract: string;
  optionType: OptionType;
  strike: number;
  expiry: string;
  setupType: SetupType;
  thesis: string;
  contracts: number;
  entryTime: string;
  entryPremium: number;
  underlyingEntry: number;
  delta: number;
  iv: number;
  optionStop: number;
  targetPremium: number;
  hardExit: string;
  status: TradeStatus;
  exitTime: string;
  exitPremium: number;
  underlyingExit: number;
  fees: number;
  mfePremium: number;
  maePremium: number;
  emotionBefore: string;
  emotionAfter: string;
  notes: string;
  mistakes: string[];
  checklist: Checklist;
  reviewComplete: boolean;
  imported: boolean;
  createdAt: string;
};

type Settings = {
  maxContracts: number;
  maxTradesPerDay: number;
  maxRisk: number;
  minRR: number;
  hardExit: string;
};

type CsvRow = Record<string, string>;

const STORAGE_KEY = "edgebook.trades.v1";
const SETTINGS_KEY = "edgebook.settings.v1";

const defaultSettings: Settings = {
  maxContracts: 1,
  maxTradesPerDay: 1,
  maxRisk: 70,
  minRR: 1.5,
  hardExit: "11:30",
};

const defaultChecklist: Checklist = {
  nqAligned: false,
  vwapConfirmed: false,
  structureConfirmed: false,
  spreadAcceptable: false,
  noRevengeTrade: false,
};

function localDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function blankTrade(settings: Settings): Trade {
  return {
    id: crypto.randomUUID(),
    date: localDate(),
    contract: "",
    optionType: "call",
    strike: 0,
    expiry: "0DTE",
    setupType: "first-hour",
    thesis: "",
    contracts: 1,
    entryTime: "10:30",
    entryPremium: 0,
    underlyingEntry: 0,
    delta: 0.5,
    iv: 0,
    optionStop: 0,
    targetPremium: 0,
    hardExit: settings.hardExit,
    status: "closed",
    exitTime: "",
    exitPremium: 0,
    underlyingExit: 0,
    fees: 5.02,
    mfePremium: 0,
    maePremium: 0,
    emotionBefore: "平静",
    emotionAfter: "平静",
    notes: "",
    mistakes: [],
    checklist: { ...defaultChecklist },
    reviewComplete: false,
    imported: false,
    createdAt: new Date().toISOString(),
  };
}

function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

function pct(value: number) {
  return `${Number.isFinite(value) ? value.toFixed(1) : "0.0"}%`;
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : 0;
}

function holdMinutes(trade: Trade) {
  if (!trade.entryTime || !trade.exitTime) return 0;
  return Math.max(0, timeToMinutes(trade.exitTime) - timeToMinutes(trade.entryTime));
}

function tradeMath(trade: Trade) {
  const premiumPaid = trade.entryPremium * 100 * trade.contracts;
  const gross = trade.status === "closed"
    ? (trade.exitPremium - trade.entryPremium) * 100 * trade.contracts
    : 0;
  const net = gross - (trade.status === "closed" ? trade.fees : 0);
  const returnPct = premiumPaid > 0 ? (net / premiumPaid) * 100 : 0;
  const risk = trade.optionStop > 0 && trade.entryPremium > trade.optionStop
    ? (trade.entryPremium - trade.optionStop) * 100 * trade.contracts + trade.fees
    : 0;
  const reward = trade.targetPremium > trade.entryPremium
    ? (trade.targetPremium - trade.entryPremium) * 100 * trade.contracts - trade.fees
    : 0;
  const plannedRR = risk > 0 ? reward / risk : 0;
  const realizedR = risk > 0 ? net / risk : 0;
  const capture = trade.mfePremium > trade.entryPremium
    ? ((trade.exitPremium - trade.entryPremium) / (trade.mfePremium - trade.entryPremium)) * 100
    : 0;
  const mae = trade.maePremium > 0
    ? (trade.maePremium - trade.entryPremium) * 100 * trade.contracts
    : 0;

  return { premiumPaid, gross, net, returnPct, risk, reward, plannedRR, realizedR, capture, mae };
}

function entryWindowOk(trade: Trade) {
  const minutes = timeToMinutes(trade.entryTime);
  if (trade.setupType === "open-drive") return minutes >= 575 && minutes <= 615;
  if (trade.setupType === "first-hour") return minutes >= 620 && minutes <= 645;
  return true;
}

function checklistCount(checklist: Checklist) {
  return Object.values(checklist).filter(Boolean).length;
}

function disciplineChecks(trade: Trade, settings: Settings) {
  const math = tradeMath(trade);
  const closedExitOk = trade.status !== "closed" || (Boolean(trade.exitTime) && trade.exitTime <= trade.hardExit);
  return [
    { label: `不超过 ${settings.maxContracts} 张`, ok: trade.contracts <= settings.maxContracts },
    { label: `计划风险 ≤ ${money(settings.maxRisk)}`, ok: math.risk > 0 && math.risk <= settings.maxRisk },
    { label: `计划 RR ≥ ${settings.minRR.toFixed(1)}`, ok: math.plannedRR >= settings.minRR },
    { label: "入场时间符合策略", ok: entryWindowOk(trade) },
    { label: `${trade.hardExit} 前退出`, ok: closedExitOk },
    { label: "五项入场检查完成", ok: checklistCount(trade.checklist) === 5 },
  ];
}

function disciplineScore(trade: Trade, settings: Settings) {
  const checks = disciplineChecks(trade, settings);
  return Math.round((checks.filter((item) => item.ok).length / checks.length) * 100);
}

function needsReview(trade: Trade) {
  return trade.status === "closed" && (!trade.reviewComplete || trade.mfePremium <= 0 || trade.maePremium <= 0);
}

function setupName(setup: SetupType) {
  return {
    "open-drive": "开盘趋势 09:35–10:15",
    "first-hour": "首小时确认 10:20–10:45",
    reversal: "关键位反转",
    custom: "自定义",
  }[setup];
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      field += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  const headers = (rows.shift() ?? []).map((header) => header.replace(/^\uFEFF/, ""));
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""]))) as CsvRow[];
}

function parseEasternDate(value: string) {
  const clean = value.replace(/\s*\(美东\)\s*$/, "").trim();
  const [date = "", time = ""] = clean.split(" ");
  return { date: date.replaceAll("/", "-"), time: time.slice(0, 5) };
}

function parseContract(code: string) {
  const match = code.match(/^([A-Z]+)(\d{6})([CP])(\d+)$/);
  if (!match) return { type: "call" as OptionType, strike: 0, expiry: "0DTE" };
  return {
    type: match[3] === "P" ? "put" as OptionType : "call" as OptionType,
    strike: Number(match[4]) / 1000,
    expiry: "0DTE",
  };
}

function rowsToTrades(rows: CsvRow[], settings: Settings) {
  const optionRows = rows.filter((row) => /^([A-Z]+)(\d{6})([CP])(\d+)$/.test(row["代码"] ?? ""));
  const groups = new Map<string, CsvRow[]>();
  optionRows.forEach((row) => {
    const key = row["代码"];
    groups.set(key, [...(groups.get(key) ?? []), row]);
  });

  const trades: Trade[] = [];
  groups.forEach((groupRows, code) => {
    const filled = groupRows
      .filter((row) => row["交易状态"] === "全部成交" && Number(row["成交数量"] || 0) > 0)
      .sort((a, b) => (a["成交时间"] ?? "").localeCompare(b["成交时间"] ?? ""));
    const buy = filled.find((row) => row["方向"] === "买入");
    const sell = filled.find((row) => row["方向"] === "卖出" && (!buy || row["成交时间"] >= buy["成交时间"]));
    if (!buy) return;

    const contract = parseContract(code);
    const entry = parseEasternDate(buy["成交时间"] || buy["下单时间"]);
    const exit = sell ? parseEasternDate(sell["成交时间"] || sell["下单时间"]) : { date: entry.date, time: "" };
    const entryPremium = Number(buy["成交价格"] || 0);
    const exitPremium = Number(sell?.["成交价格"] || 0);
    const contracts = Number(buy["成交数量"] || 1);
    const fees = Number(buy["合计费用"] || 0) + Number(sell?.["合计费用"] || 0);
    const targetOrder = groupRows.find((row) => row["方向"] === "卖出" && Number(row["订单价格"]) > entryPremium);
    const stopOrder = groupRows.find((row) => row["类型"]?.includes("止损") && Number(row["触发价"]) > 0);
    const entryMinutes = timeToMinutes(entry.time);
    const setupType: SetupType = entryMinutes >= 575 && entryMinutes <= 615 ? "open-drive" : entryMinutes >= 620 && entryMinutes <= 645 ? "first-hour" : "custom";

    trades.push({
      ...blankTrade(settings),
      id: crypto.randomUUID(),
      date: entry.date,
      contract: code,
      optionType: contract.type,
      strike: contract.strike,
      expiry: contract.expiry,
      setupType,
      thesis: "由 Futu CSV 导入，请补充入场逻辑。",
      contracts,
      entryTime: entry.time,
      entryPremium,
      optionStop: Number(stopOrder?.["触发价"] || 0),
      targetPremium: Number(targetOrder?.["订单价格"] || 0),
      status: sell ? "closed" : "open",
      exitTime: exit.time,
      exitPremium,
      fees,
      notes: "由 Futu CSV 导入。请补充 MFE、MAE、情绪和复盘结论。",
      imported: true,
      reviewComplete: false,
    });
  });

  return trades.sort((a, b) => `${b.date} ${b.entryTime}`.localeCompare(`${a.date} ${a.entryTime}`));
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function numberValue(value: string) {
  return value === "" ? 0 : Number(value);
}

export function TradeJournal() {
  const [view, setView] = useState<View>("dashboard");
  const [trades, setTrades] = useState<Trade[]>([]);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [draft, setDraft] = useState<Trade>(() => blankTrade(defaultSettings));
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<"all" | "wins" | "losses" | "review">("all");
  const [toast, setToast] = useState("");
  const futuInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedTrades = localStorage.getItem(STORAGE_KEY);
        const savedSettings = localStorage.getItem(SETTINGS_KEY);
        if (savedTrades) setTrades(JSON.parse(savedTrades));
        if (savedSettings) {
          const nextSettings = { ...defaultSettings, ...JSON.parse(savedSettings) };
          setSettings(nextSettings);
          setDraft(blankTrade(nextSettings));
        }
      } catch {
        setToast("本地数据读取失败，已使用空白日志。");
      } finally {
        setLoaded(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
  }, [trades, loaded]);

  useEffect(() => {
    if (loaded) localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings, loaded]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const closedTrades = useMemo(() => trades.filter((trade) => trade.status === "closed"), [trades]);
  const todayTrades = useMemo(() => trades.filter((trade) => trade.date === localDate()), [trades]);
  const unreviewed = useMemo(() => closedTrades.filter(needsReview), [closedTrades]);
  const metrics = useMemo(() => {
    const values = closedTrades.map((trade) => ({ trade, math: tradeMath(trade) }));
    const net = values.reduce((sum, item) => sum + item.math.net, 0);
    const wins = values.filter((item) => item.math.net > 0);
    const losses = values.filter((item) => item.math.net < 0);
    const grossWins = wins.reduce((sum, item) => sum + item.math.net, 0);
    const grossLosses = Math.abs(losses.reduce((sum, item) => sum + item.math.net, 0));
    const validR = values.filter((item) => item.math.risk > 0);
    const averageR = validR.length ? validR.reduce((sum, item) => sum + item.math.realizedR, 0) / validR.length : 0;
    const score = values.length
      ? values.reduce((sum, item) => sum + disciplineScore(item.trade, settings), 0) / values.length
      : 0;
    return {
      net,
      wins: wins.length,
      losses: losses.length,
      winRate: values.length ? (wins.length / values.length) * 100 : 0,
      profitFactor: grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? 99 : 0,
      averageR,
      score,
    };
  }, [closedTrades, settings]);

  const filteredTrades = useMemo(() => trades.filter((trade) => {
    const net = tradeMath(trade).net;
    if (filter === "wins") return trade.status === "closed" && net > 0;
    if (filter === "losses") return trade.status === "closed" && net < 0;
    if (filter === "review") return needsReview(trade);
    return true;
  }), [filter, trades]);

  const recent = useMemo(() => [...closedTrades]
    .sort((a, b) => `${a.date} ${a.exitTime}`.localeCompare(`${b.date} ${b.exitTime}`))
    .slice(-10), [closedTrades]);

  const maxRecent = Math.max(1, ...recent.map((trade) => Math.abs(tradeMath(trade).net)));
  const draftMath = tradeMath(draft);
  const draftChecks = disciplineChecks(draft, settings);

  function startNew() {
    setDraft(blankTrade(settings));
    setView("new");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editTrade(trade: Trade) {
    setDraft({ ...trade, checklist: { ...trade.checklist } });
    setView("new");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveTrade(event: FormEvent) {
    event.preventDefault();
    if (!draft.date || !draft.contract || !draft.entryTime || draft.entryPremium <= 0) {
      setToast("请先填写日期、合约、入场时间和入场价格。");
      return;
    }
    if (draft.status === "closed" && (!draft.exitTime || draft.exitPremium <= 0)) {
      setToast("已平仓交易必须填写出场时间和出场价格。");
      return;
    }
    setTrades((current) => {
      const exists = current.some((trade) => trade.id === draft.id);
      const next = exists ? current.map((trade) => trade.id === draft.id ? draft : trade) : [draft, ...current];
      return [...next].sort((a, b) => `${b.date} ${b.entryTime}`.localeCompare(`${a.date} ${a.entryTime}`));
    });
    setToast("交易记录已保存到本机。");
    setView("dashboard");
  }

  function deleteTrade(id: string) {
    if (!window.confirm("确认删除这笔记录？此操作无法撤销。")) return;
    setTrades((current) => current.filter((trade) => trade.id !== id));
    setToast("记录已删除。");
  }

  function updateDraft<K extends keyof Trade>(key: K, value: Trade[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function toggleChecklist(key: keyof Checklist) {
    setDraft((current) => ({
      ...current,
      checklist: { ...current.checklist, [key]: !current.checklist[key] },
    }));
  }

  function toggleMistake(tag: string) {
    setDraft((current) => ({
      ...current,
      mistakes: current.mistakes.includes(tag)
        ? current.mistakes.filter((item) => item !== tag)
        : [...current.mistakes, tag],
    }));
  }

  async function importFutu(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const imported = rowsToTrades(parseCsv(await file.text()), settings);
      if (!imported.length) throw new Error("empty");
      setTrades((current) => {
        const existingKeys = new Set(current.map((trade) => `${trade.contract}|${trade.date}|${trade.entryTime}`));
        const unique = imported.filter((trade) => !existingKeys.has(`${trade.contract}|${trade.date}|${trade.entryTime}`));
        return [...unique, ...current].sort((a, b) => `${b.date} ${b.entryTime}`.localeCompare(`${a.date} ${a.entryTime}`));
      });
      setToast(`已导入 ${imported.length} 笔期权交易，请完成复盘字段。`);
      setView("journal");
    } catch {
      setToast("无法识别该CSV，请确认它是Futu历史订单导出文件。");
    } finally {
      event.target.value = "";
    }
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.trades)) throw new Error("invalid");
      setTrades(data.trades);
      if (data.settings) setSettings({ ...defaultSettings, ...data.settings });
      setToast(`已恢复 ${data.trades.length} 笔记录。`);
    } catch {
      setToast("备份文件格式不正确。");
    } finally {
      event.target.value = "";
    }
  }

  function exportBackup() {
    download(`edgebook-backup-${localDate()}.json`, JSON.stringify({ trades, settings }, null, 2), "application/json");
    setToast("完整备份已导出。");
  }

  function exportCsv() {
    const headers = ["日期", "合约", "方向", "张数", "入场时间", "入场价", "出场时间", "出场价", "费用", "净盈亏", "回报率", "计划RR", "实际R", "纪律分", "MFE捕获率", "复盘完成"];
    const rows = trades.map((trade) => {
      const math = tradeMath(trade);
      return [trade.date, trade.contract, trade.optionType, trade.contracts, trade.entryTime, trade.entryPremium, trade.exitTime, trade.exitPremium, trade.fees, math.net.toFixed(2), math.returnPct.toFixed(2), math.plannedRR.toFixed(2), math.realizedR.toFixed(2), disciplineScore(trade, settings), math.capture.toFixed(1), trade.reviewComplete ? "是" : "否"];
    });
    const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
    download(`edgebook-trades-${localDate()}.csv`, `\uFEFF${csv}`, "text/csv;charset=utf-8");
    setToast("分析CSV已导出。");
  }

  function renderDashboard() {
    const todayLimitReached = todayTrades.length >= settings.maxTradesPerDay;
    const earlyEntries = closedTrades.filter((trade) => !entryWindowOk(trade)).length;
    const lateExits = closedTrades.filter((trade) => trade.exitTime && trade.exitTime > trade.hardExit).length;
    const reviewedCaptures = closedTrades.map(tradeMath).filter((math) => math.capture > 0);
    const averageCapture = reviewedCaptures.length ? reviewedCaptures.reduce((sum, math) => sum + math.capture, 0) / reviewedCaptures.length : 0;

    return (
      <div className="view-stack">
        <section className="hero-panel">
          <div>
            <p className="eyebrow">TODAY&apos;S PROCESS</p>
            <h1>先执行计划，再评价盈亏。</h1>
            <p className="hero-copy">Edgebook只奖励可重复的过程。每一笔交易都必须留下入场依据、风险边界和退出证据。</p>
          </div>
          <div className={`trade-gate ${todayLimitReached ? "gate-locked" : "gate-open"}`}>
            <span className="gate-dot" />
            <div>
              <strong>{todayLimitReached ? "今日交易额度已用完" : "今日可以交易"}</strong>
              <small>{todayTrades.length} / {settings.maxTradesPerDay} 笔 · 最大风险 {money(settings.maxRisk)}</small>
            </div>
          </div>
          <button className="primary-button" onClick={startNew}>记录一笔交易</button>
        </section>

        {unreviewed.length > 0 && (
          <button className="review-banner" onClick={() => { setFilter("review"); setView("journal"); }}>
            <span>{unreviewed.length}</span>
            <div><strong>笔交易还没有完成复盘</strong><small>补充MFE、MAE和执行结论后，统计才可信。</small></div>
            <b>现在处理 →</b>
          </button>
        )}

        <section className="metric-grid">
          <MetricCard label="净盈亏" value={money(metrics.net)} tone={metrics.net >= 0 ? "positive" : "negative"} detail={`${closedTrades.length} 笔已平仓`} />
          <MetricCard label="平均 R" value={`${metrics.averageR.toFixed(2)}R`} tone={metrics.averageR >= 0 ? "positive" : "negative"} detail={`胜率 ${pct(metrics.winRate)}`} />
          <MetricCard label="纪律分" value={`${Math.round(metrics.score)}`} suffix="/100" tone={metrics.score >= 80 ? "positive" : "warning"} detail="比单笔盈亏更重要" />
          <MetricCard label="验证进度" value={`${Math.min(closedTrades.length, 20)}`} suffix="/20" tone="neutral" detail="20笔前冻结仓位" />
        </section>

        <section className="dashboard-grid">
          <article className="panel performance-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">LAST 10 TRADES</p><h2>净盈亏节奏</h2></div>
              <span className="quiet-chip">Profit Factor {metrics.profitFactor >= 99 ? "∞" : metrics.profitFactor.toFixed(2)}</span>
            </div>
            {recent.length ? (
              <div className="bar-chart" aria-label="最近十笔交易净盈亏柱状图">
                {recent.map((trade) => {
                  const net = tradeMath(trade).net;
                  const height = Math.max(12, (Math.abs(net) / maxRecent) * 96);
                  return (
                    <button key={trade.id} className="bar-item" onClick={() => editTrade(trade)} title={`${trade.date} ${money(net)}`}>
                      <span className={`bar-value ${net >= 0 ? "bar-positive" : "bar-negative"}`} style={{ height }} />
                      <small>{trade.date.slice(5).replace("-", "/")}</small>
                    </button>
                  );
                })}
                <span className="zero-line" />
              </div>
            ) : <EmptyMini text="记录第一笔交易后，这里会显示盈亏节奏。" />}
          </article>

          <article className="panel discipline-panel">
            <div className="panel-heading"><div><p className="eyebrow">DISCIPLINE</p><h2>本阶段纪律</h2></div><button className="text-button" onClick={() => setView("rules")}>修改规则</button></div>
            <div className="rule-list">
              <RuleRow label="每笔最多1张" value={`${settings.maxContracts} 张`} />
              <RuleRow label="每天最多1笔" value={`${settings.maxTradesPerDay} 笔`} />
              <RuleRow label="最低计划盈亏比" value={`${settings.minRR.toFixed(1)}R`} />
              <RuleRow label="强制平仓" value={settings.hardExit} />
              <RuleRow label="单笔最大风险" value={money(settings.maxRisk)} />
            </div>
          </article>
        </section>

        <section className="dashboard-grid lower-grid">
          <article className="panel">
            <div className="panel-heading"><div><p className="eyebrow">RECENT JOURNAL</p><h2>最近记录</h2></div><button className="text-button" onClick={() => setView("journal")}>查看全部</button></div>
            {trades.length ? <TradeTable trades={trades.slice(0, 5)} settings={settings} onEdit={editTrade} onDelete={deleteTrade} compact /> : <EmptyMini text="还没有交易记录。你可以手动添加，或导入Futu CSV。" />}
          </article>

          <article className="panel insight-panel">
            <div className="panel-heading"><div><p className="eyebrow">PROCESS SIGNALS</p><h2>自动提醒</h2></div></div>
            <div className="insight-list">
              <InsightItem tone={earlyEntries ? "warning" : "good"} title={`${earlyEntries} 笔入场时间不符`} body={earlyEntries ? "开盘趋势与首小时确认需要分开统计。" : "目前所有入场均符合所选策略窗口。"} />
              <InsightItem tone={lateExits ? "danger" : "good"} title={`${lateExits} 笔超过硬退出时间`} body={lateExits ? "超时会把方向交易变成Theta赌博。" : "目前没有发现超时持仓。"} />
              <InsightItem tone={averageCapture >= 50 ? "good" : "neutral"} title={reviewedCaptures.length ? `平均捕获 ${pct(averageCapture)} MFE` : "等待MFE数据"} body="目标不是卖在最高点，而是稳定捕获可实现浮盈。" />
            </div>
          </article>
        </section>
      </div>
    );
  }

  function renderForm() {
    const checklistLabels: Array<[keyof Checklist, string, string]> = [
      ["nqAligned", "NQ与QQQ同向", "不是只看一根K线"],
      ["vwapConfirmed", "VWAP方向确认", "价格保持在计划一侧"],
      ["structureConfirmed", "结构已确认", "突破、回踩或高低点推进"],
      ["spreadAcceptable", "盘口可以接受", "价差不超过权利金约10%"],
      ["noRevengeTrade", "不是报复交易", "今天没有为了回本强行下单"],
    ];
    const mistakeTags = ["提前入场", "追涨杀跌", "无结构止损", "目标过远", "浮盈回吐", "超过11:30", "临时改计划", "仓位过大"];

    return (
      <form className="trade-form" onSubmit={saveTrade}>
        <div className="form-topbar">
          <div><button type="button" className="back-button" onClick={() => setView("dashboard")}>← 返回</button><p className="eyebrow">TRADE WORKFLOW</p><h1>{trades.some((trade) => trade.id === draft.id) ? "编辑交易记录" : "记录一笔交易"}</h1></div>
          <div className={`discipline-badge score-${disciplineScore(draft, settings) >= 80 ? "good" : "warn"}`}><span>计划纪律分</span><strong>{disciplineScore(draft, settings)}</strong></div>
        </div>

        <div className="form-layout">
          <div className="form-main">
            <FormSection index="01" title="定义这笔交易" description="先写理由，防止先下注再解释。">
              <div className="form-grid three-cols">
                <Field label="交易日期"><input type="date" value={draft.date} onChange={(event) => updateDraft("date", event.target.value)} required /></Field>
                <Field label="合约代码"><input value={draft.contract} onChange={(event) => updateDraft("contract", event.target.value.toUpperCase())} placeholder="QQQ260723C700000" required /></Field>
                <Field label="策略类型"><select value={draft.setupType} onChange={(event) => updateDraft("setupType", event.target.value as SetupType)}><option value="open-drive">开盘趋势 09:35–10:15</option><option value="first-hour">首小时确认 10:20–10:45</option><option value="reversal">关键位反转</option><option value="custom">自定义</option></select></Field>
                <Field label="方向"><select value={draft.optionType} onChange={(event) => updateDraft("optionType", event.target.value as OptionType)}><option value="call">Call · 看涨</option><option value="put">Put · 看跌</option></select></Field>
                <Field label="到期"><select value={draft.expiry} onChange={(event) => updateDraft("expiry", event.target.value)}><option>0DTE</option><option>1DTE</option><option>2DTE</option><option>其他</option></select></Field>
                <Field label="执行价"><input type="number" step="0.01" value={draft.strike || ""} onChange={(event) => updateDraft("strike", numberValue(event.target.value))} placeholder="700" /></Field>
              </div>
              <Field label="入场逻辑"><textarea value={draft.thesis} onChange={(event) => updateDraft("thesis", event.target.value)} placeholder="NQ与QQQ如何共振？关键位在哪里？什么条件证明判断错误？" rows={3} /></Field>
            </FormSection>

            <FormSection index="02" title="先写风险，再写收益" description="没有止损和目标的交易不能计算优势。">
              <div className="form-grid four-cols">
                <Field label="入场时间（美东）"><input type="time" value={draft.entryTime} onChange={(event) => updateDraft("entryTime", event.target.value)} required /></Field>
                <Field label="入场权利金"><NumberInput value={draft.entryPremium} onChange={(value) => updateDraft("entryPremium", value)} placeholder="1.50" /></Field>
                <Field label="张数"><NumberInput value={draft.contracts} onChange={(value) => updateDraft("contracts", Math.max(1, Math.round(value)))} step="1" /></Field>
                <Field label="QQQ入场价"><NumberInput value={draft.underlyingEntry} onChange={(value) => updateDraft("underlyingEntry", value)} placeholder="700.00" /></Field>
                <Field label="期权灾难止损"><NumberInput value={draft.optionStop} onChange={(value) => updateDraft("optionStop", value)} placeholder="1.10" /></Field>
                <Field label="最终止盈"><NumberInput value={draft.targetPremium} onChange={(value) => updateDraft("targetPremium", value)} placeholder="2.20" /></Field>
                <Field label="Delta"><NumberInput value={draft.delta} onChange={(value) => updateDraft("delta", value)} step="0.01" /></Field>
                <Field label="IV %"><NumberInput value={draft.iv} onChange={(value) => updateDraft("iv", value)} step="0.1" /></Field>
              </div>
              <div className="risk-preview">
                <RiskMetric label="计划风险" value={money(draftMath.risk)} ok={draftMath.risk > 0 && draftMath.risk <= settings.maxRisk} />
                <RiskMetric label="目标净收益" value={money(draftMath.reward)} ok={draftMath.reward > 0} />
                <RiskMetric label="计划 RR" value={`${draftMath.plannedRR.toFixed(2)}R`} ok={draftMath.plannedRR >= settings.minRR} />
                <RiskMetric label="Delta等效股数" value={`${Math.round(draft.delta * 100 * draft.contracts)} 股`} ok={draft.delta >= 0.4 && draft.delta <= 0.6} />
              </div>
            </FormSection>

            <FormSection index="03" title="入场前五项确认" description="勾选不是仪式；任一项无法确认，都要写明为何仍交易。">
              <div className="checklist-grid">
                {checklistLabels.map(([key, title, detail]) => (
                  <label key={key} className={`check-card ${draft.checklist[key] ? "checked" : ""}`}>
                    <input type="checkbox" checked={draft.checklist[key]} onChange={() => toggleChecklist(key)} />
                    <span className="custom-check">✓</span><span><strong>{title}</strong><small>{detail}</small></span>
                  </label>
                ))}
              </div>
            </FormSection>

            <FormSection index="04" title="记录退出与复盘" description="盈利单和亏损单使用同一套字段。">
              <div className="status-toggle" role="group" aria-label="交易状态">
                {(["planned", "open", "closed"] as TradeStatus[]).map((status) => <button key={status} type="button" className={draft.status === status ? "active" : ""} onClick={() => updateDraft("status", status)}>{status === "planned" ? "仅计划" : status === "open" ? "持仓中" : "已平仓"}</button>)}
              </div>
              {draft.status === "closed" && (
                <>
                  <div className="form-grid four-cols">
                    <Field label="出场时间（美东）"><input type="time" value={draft.exitTime} onChange={(event) => updateDraft("exitTime", event.target.value)} /></Field>
                    <Field label="出场权利金"><NumberInput value={draft.exitPremium} onChange={(value) => updateDraft("exitPremium", value)} /></Field>
                    <Field label="QQQ出场价"><NumberInput value={draft.underlyingExit} onChange={(value) => updateDraft("underlyingExit", value)} /></Field>
                    <Field label="往返费用"><NumberInput value={draft.fees} onChange={(value) => updateDraft("fees", value)} /></Field>
                    <Field label="最高可卖价 MFE"><NumberInput value={draft.mfePremium} onChange={(value) => updateDraft("mfePremium", value)} /></Field>
                    <Field label="最低可卖价 MAE"><NumberInput value={draft.maePremium} onChange={(value) => updateDraft("maePremium", value)} /></Field>
                    <Field label="入场前情绪"><select value={draft.emotionBefore} onChange={(event) => updateDraft("emotionBefore", event.target.value)}><option>平静</option><option>兴奋</option><option>焦虑</option><option>急于回本</option><option>犹豫</option></select></Field>
                    <Field label="退出后情绪"><select value={draft.emotionAfter} onChange={(event) => updateDraft("emotionAfter", event.target.value)}><option>平静</option><option>满意</option><option>后悔</option><option>恐惧</option><option>懊恼</option></select></Field>
                  </div>
                  <div className="result-strip">
                    <ResultMetric label="净盈亏" value={money(draftMath.net)} tone={draftMath.net >= 0 ? "positive" : "negative"} />
                    <ResultMetric label="实际 R" value={`${draftMath.realizedR.toFixed(2)}R`} tone={draftMath.realizedR >= 0 ? "positive" : "negative"} />
                    <ResultMetric label="MFE捕获" value={pct(draftMath.capture)} tone={draftMath.capture >= 50 ? "positive" : "warning"} />
                    <ResultMetric label="持仓" value={`${holdMinutes(draft)} 分钟`} tone={holdMinutes(draft) <= 60 ? "positive" : "warning"} />
                  </div>
                  <div className="tag-block"><span>问题标签</span><div className="tag-row">{mistakeTags.map((tag) => <button key={tag} type="button" className={draft.mistakes.includes(tag) ? "selected" : ""} onClick={() => toggleMistake(tag)}>{tag}</button>)}</div></div>
                  <Field label="复盘结论"><textarea value={draft.notes} onChange={(event) => updateDraft("notes", event.target.value)} placeholder="做对了什么？哪条规则被破坏？下一次只改一个什么动作？" rows={4} /></Field>
                  <label className="review-complete"><input type="checkbox" checked={draft.reviewComplete} onChange={(event) => updateDraft("reviewComplete", event.target.checked)} /><span>我已经完成这笔交易的复盘，不是只补了盈亏数字。</span></label>
                </>
              )}
            </FormSection>
          </div>

          <aside className="form-aside">
            <div className="sticky-card">
              <p className="eyebrow">PLAN GATE</p><h3>这笔交易是否允许执行？</h3>
              <div className="gate-checks">{draftChecks.map((check) => <div key={check.label} className={check.ok ? "pass" : "fail"}><span>{check.ok ? "✓" : "!"}</span><p>{check.label}</p></div>)}</div>
              <div className="gate-summary"><span>通过</span><strong>{draftChecks.filter((check) => check.ok).length}/{draftChecks.length}</strong></div>
              <button className="primary-button full-button" type="submit">保存交易记录</button>
              <p className="privacy-note">数据只保存在当前浏览器。定期导出备份，避免清理浏览器数据后丢失。</p>
            </div>
          </aside>
        </div>
      </form>
    );
  }

  function renderJournal() {
    return (
      <div className="view-stack">
        <section className="page-heading">
          <div><p className="eyebrow">JOURNAL</p><h1>每一笔都留下证据。</h1><p>先记录，再解释；盈利与亏损使用同一套评价标准。</p></div>
          <button className="primary-button" onClick={startNew}>＋ 新交易</button>
        </section>
        <section className="panel toolbar-panel">
          <div className="filter-tabs">
            {([['all', '全部'], ['wins', '盈利'], ['losses', '亏损'], ['review', `待复盘 ${unreviewed.length}`]] as const).map(([key, label]) => <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label}</button>)}
          </div>
          <div className="toolbar-actions">
            <button onClick={() => futuInput.current?.click()}>导入Futu CSV</button>
            <button onClick={() => jsonInput.current?.click()}>恢复备份</button>
            <button onClick={exportCsv}>导出分析CSV</button>
            <button onClick={exportBackup}>完整备份</button>
          </div>
        </section>
        <section className="panel journal-panel">
          {filteredTrades.length ? <TradeTable trades={filteredTrades} settings={settings} onEdit={editTrade} onDelete={deleteTrade} /> : <EmptyMini text={filter === "review" ? "很好，当前没有待复盘交易。" : "这个筛选条件下没有交易。"} />}
        </section>
      </div>
    );
  }

  function renderRules() {
    return (
      <div className="view-stack">
        <section className="page-heading"><div><p className="eyebrow">RISK OPERATING SYSTEM</p><h1>规则必须先于行情存在。</h1><p>这些设置会影响每笔交易的纪律评分和警告。</p></div></section>
        <section className="rules-layout">
          <article className="panel settings-panel">
            <div className="panel-heading"><div><p className="eyebrow">DEFAULT LIMITS</p><h2>默认风险边界</h2></div></div>
            <div className="settings-grid">
              <Field label="单笔最多张数"><NumberInput value={settings.maxContracts} onChange={(value) => setSettings((current) => ({ ...current, maxContracts: Math.max(1, Math.round(value)) }))} step="1" /></Field>
              <Field label="每天最多交易"><NumberInput value={settings.maxTradesPerDay} onChange={(value) => setSettings((current) => ({ ...current, maxTradesPerDay: Math.max(1, Math.round(value)) }))} step="1" /></Field>
              <Field label="单笔最大风险 USD"><NumberInput value={settings.maxRisk} onChange={(value) => setSettings((current) => ({ ...current, maxRisk: value }))} /></Field>
              <Field label="最低计划 RR"><NumberInput value={settings.minRR} onChange={(value) => setSettings((current) => ({ ...current, minRR: value }))} step="0.1" /></Field>
              <Field label="强制平仓时间"><input type="time" value={settings.hardExit} onChange={(event) => setSettings((current) => ({ ...current, hardExit: event.target.value }))} /></Field>
            </div>
            <p className="settings-note">修改规则不会篡改历史记录，只会按新标准重新评估纪律分。新建交易会自动采用新的强制退出时间。</p>
          </article>
          <article className="panel manifesto-panel">
            <p className="eyebrow">NON-NEGOTIABLE</p><h2>交易前读一遍</h2>
            <ol>
              <li><span>01</span><p><strong>不为回本交易</strong><small>上一笔盈亏与下一笔信号无关。</small></p></li>
              <li><span>02</span><p><strong>不买“便宜”合约</strong><small>优先看Delta、结构和价差，不按0.50美元选合约。</small></p></li>
              <li><span>03</span><p><strong>先写失效点</strong><small>QQQ走到哪里证明判断错误，必须入场前明确。</small></p></li>
              <li><span>04</span><p><strong>达到1R保护利润</strong><small>不让成熟浮盈重新变成完整亏损。</small></p></li>
              <li><span>05</span><p><strong>到点就结束</strong><small>{settings.hardExit}以后不再持有原计划仓位。</small></p></li>
            </ol>
          </article>
        </section>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setView("dashboard")} aria-label="返回总览"><span>Ｅ</span><div><strong>EDGEBOOK</strong><small>0DTE JOURNAL</small></div></button>
        <nav aria-label="主导航">
          <NavButton active={view === "dashboard"} onClick={() => setView("dashboard")} icon="⌂" label="总览" />
          <NavButton active={view === "new"} onClick={startNew} icon="＋" label="记录交易" />
          <NavButton active={view === "journal"} onClick={() => setView("journal")} icon="≡" label="交易日志" badge={unreviewed.length || undefined} />
          <NavButton active={view === "rules"} onClick={() => setView("rules")} icon="◇" label="纪律规则" />
        </nav>
        <div className="sidebar-foot"><span className="local-dot" /><div><strong>仅保存在本机</strong><small>{trades.length} 笔记录</small></div></div>
      </aside>
      <main className="main-content">
        <header className="mobile-header"><button className="brand" onClick={() => setView("dashboard")}><span>Ｅ</span><strong>EDGEBOOK</strong></button><button className="mobile-new" onClick={startNew}>＋ 记录</button></header>
        {view === "dashboard" && renderDashboard()}
        {view === "new" && renderForm()}
        {view === "journal" && renderJournal()}
        {view === "rules" && renderRules()}
      </main>
      <input ref={futuInput} className="hidden-input" type="file" accept=".csv,text/csv" onChange={importFutu} />
      <input ref={jsonInput} className="hidden-input" type="file" accept=".json,application/json" onChange={importJson} />
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function NavButton({ active, onClick, icon, label, badge }: { active: boolean; onClick: () => void; icon: string; label: string; badge?: number }) {
  return <button className={active ? "active" : ""} onClick={onClick}><span>{icon}</span><strong>{label}</strong>{badge ? <b>{badge}</b> : null}</button>;
}

function MetricCard({ label, value, suffix, tone, detail }: { label: string; value: string; suffix?: string; tone: string; detail: string }) {
  return <article className={`metric-card ${tone}`}><div><p>{label}</p><strong>{value}<small>{suffix}</small></strong></div><span>{detail}</span></article>;
}

function RuleRow({ label, value }: { label: string; value: string }) {
  return <div><span className="rule-check">✓</span><p>{label}</p><strong>{value}</strong></div>;
}

function InsightItem({ tone, title, body }: { tone: string; title: string; body: string }) {
  return <div className={`insight-item ${tone}`}><span /><div><strong>{title}</strong><p>{body}</p></div></div>;
}

function EmptyMini({ text }: { text: string }) {
  return <div className="empty-mini"><span>＋</span><p>{text}</p></div>;
}

function FormSection({ index, title, description, children }: { index: string; title: string; description: string; children: React.ReactNode }) {
  return <section className="form-section"><header><span>{index}</span><div><h2>{title}</h2><p>{description}</p></div></header><div className="section-body">{children}</div></section>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function NumberInput({ value, onChange, step = "0.01", placeholder }: { value: number; onChange: (value: number) => void; step?: string; placeholder?: string }) {
  return <input type="number" min="0" step={step} value={value || ""} onChange={(event) => onChange(numberValue(event.target.value))} placeholder={placeholder} />;
}

function RiskMetric({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return <div className={ok ? "risk-ok" : "risk-warn"}><span>{label}</span><strong>{value}</strong></div>;
}

function ResultMetric({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className={tone}><span>{label}</span><strong>{value}</strong></div>;
}

function TradeTable({ trades, settings, onEdit, onDelete, compact = false }: { trades: Trade[]; settings: Settings; onEdit: (trade: Trade) => void; onDelete: (id: string) => void; compact?: boolean }) {
  return (
    <div className="table-wrap">
      <table className={compact ? "compact-table" : ""}>
        <thead><tr><th>日期 / 合约</th><th>策略</th><th>入场 → 出场</th><th>净盈亏</th><th>实际R</th><th>纪律</th><th>复盘</th><th /></tr></thead>
        <tbody>{trades.map((trade) => {
          const math = tradeMath(trade);
          const score = disciplineScore(trade, settings);
          return (
            <tr key={trade.id}>
              <td><strong>{trade.date}</strong><small>{trade.contract || `${trade.optionType.toUpperCase()} ${trade.strike || "—"}`}</small></td>
              <td><span className="setup-pill">{setupName(trade.setupType).split(" ")[0]}</span><small>{trade.contracts}张 · {trade.expiry}</small></td>
              <td><strong>{trade.entryPremium.toFixed(2)} {trade.status === "closed" ? `→ ${trade.exitPremium.toFixed(2)}` : "→ 持仓"}</strong><small>{trade.entryTime}{trade.exitTime ? `–${trade.exitTime}` : ""}</small></td>
              <td><strong className={math.net >= 0 ? "text-positive" : "text-negative"}>{trade.status === "closed" ? money(math.net) : "—"}</strong><small>{trade.status === "closed" ? pct(math.returnPct) : "尚未实现"}</small></td>
              <td><strong>{math.risk > 0 ? `${math.realizedR.toFixed(2)}R` : "—"}</strong><small>计划 {math.plannedRR.toFixed(2)}R</small></td>
              <td><span className={`score-pill ${score >= 80 ? "good" : score >= 60 ? "warn" : "bad"}`}>{score}</span></td>
              <td>{needsReview(trade) ? <span className="review-pill">待复盘</span> : <span className="done-pill">已完成</span>}</td>
              <td><div className="row-actions"><button onClick={() => onEdit(trade)}>编辑</button><button onClick={() => onDelete(trade.id)}>删除</button></div></td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
