import express from "express";
import { Pool } from "pg";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app  = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const PORT = process.env.PORT || 3000;

// 단순 요청 로거 (문제 생기면 콘솔로 바로 확인)
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// 정적 파일 (한 폴더 구성)
app.get("/",        (_, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/app.js",  (_, res) => res.sendFile(path.join(__dirname, "app.js")));

// 헬스체크
app.get("/health",  (_, res) => res.json({ ok: true }));

// 캔들 + quote volume
app.get("/api/candles", async (req, res) => {
  try {
    const { market = "usdtm", symbol = "BTCUSDT", from, to } = req.query;
    const toMs   = Number(to)   || Date.now();
    const fromMs = Number(from) || (toMs - 24 * 60 * 60 * 1000);

    const sql = `
      SELECT
        open_ts,
        MAX(value) FILTER (WHERE category='kline' AND metric='open')      AS o,
        MAX(value) FILTER (WHERE category='kline' AND metric='high')      AS h,
        MAX(value) FILTER (WHERE category='kline' AND metric='low')       AS l,
        MAX(value) FILTER (WHERE category='kline' AND metric='close')     AS c,
        MAX(value) FILTER (WHERE category='kline' AND metric='vol_quote') AS vq
      FROM aio
      WHERE market=$1 AND symbol=$2 AND open_ts BETWEEN $3 AND $4
      GROUP BY open_ts
      ORDER BY open_ts;`;

    const { rows } = await pool.query(sql, [market, symbol, fromMs, toMs]);

    const out = rows.map(r => ({
      time: Math.floor(Number(r.open_ts) / 1000), // 초 단위
      open: Number(r.o), high: Number(r.h),
      low: Number(r.l),  close: Number(r.c),
      vol_quote: Number(r.vq ?? 0)
    }));
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "candles query failed" });
  }
});

// 오더북 reliable_depth 0.1 (bids/asks)
// 오더북 reliable_depth 0.1 (bids/asks) — null을 그대로 보내기
app.get("/api/depth01", async (req, res) => {
  try {
    const { market = "usdtm", symbol = "BTCUSDT", from, to } = req.query;
    const toMs   = Number(to)   || Date.now();
    const fromMs = Number(from) || (toMs - 24 * 60 * 60 * 1000);

    const sql = `
      SELECT open_ts,
             MAX(value) FILTER (WHERE category='orderbook' AND metric='reliable_depth' AND side='bids' AND setting_point='0.1') AS bids_01,
             MAX(value) FILTER (WHERE category='orderbook' AND metric='reliable_depth' AND side='asks' AND setting_point='0.1') AS asks_01
      FROM aio
      WHERE market=$1 AND symbol=$2 AND open_ts BETWEEN $3 AND $4
      GROUP BY open_ts
      ORDER BY open_ts;`;

    const { rows } = await pool.query(sql, [market, symbol, fromMs, toMs]);

    // ★ 핵심: null을 0으로 바꾸지 말고, 그대로 전달
    const out = rows.map(r => ({
      time: Math.floor(Number(r.open_ts) / 1000),
      bids_01: r.bids_01 === null ? null : Number(r.bids_01),
      asks_01: r.asks_01 === null ? null : Number(r.asks_01),
    }));

    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "depth01 query failed" });
  }
});


app.listen(PORT, () => console.log(`listening http://localhost:${PORT}`));
