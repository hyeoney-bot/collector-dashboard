// ===== app.js (full) =====
const $ = s => document.querySelector(s);
const reloadBtn = $("#reload");
const symbolEl  = $("#symbol");
const rangeEl   = $("#range");

const MARKET = "usdtm";

function hoursToMs(h){ return h * 60 * 60 * 1000; }
function rangeToMs(v){ const m={ '6h':6, '24h':24, '3d':72, '7d':168 }; return hoursToMs(m[v] ?? 24); }

// 가격축 라벨 고정폭(모노스페이스 + 패딩)
function fixedWidth(v, frac = 2, width = 12) {
  const s = Number(v).toLocaleString('en-US', {
    minimumFractionDigits: frac,
    maximumFractionDigits: frac,
    useGrouping: false,
  });
  return s.padStart(width, ' ');
}

// 공통 옵션(라이트 톤). master=true: 메인(줌/이동 허용), false: 서브(팔로워)
function baseOpts(h, { master = false } = {}) {
  return {
    height: h,
    layout: {
      background: { type: 'solid', color: '#ffffff' },
      textColor: '#374151',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    },
    grid: {
      vertLines: { color: '#e5e7eb' },
      horzLines: { color: '#e5e7eb' },
    },
    rightPriceScale: { borderColor: '#d1d5db' },
    timeScale: {
      borderColor: '#d1d5db',
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 7,
      fixRightEdge: false,
      tickMarkFormatter: (time, tickMarkType) => {
        const toSec = (t) =>
          typeof t === 'object' && 'day' in t
            ? Math.floor(Date.UTC(t.year, t.month - 1, t.day) / 1000)
            : Number(t);
        const sec = toSec(time);
        const d = new Date(sec * 1000);
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        if (
          tickMarkType === LightweightCharts.TickMarkType.DayOfMonth ||
          tickMarkType === LightweightCharts.TickMarkType.Month ||
          tickMarkType === LightweightCharts.TickMarkType.Year
        ) return `${d.getDate()}일`;
        return `${hh}:${mm}`;
      },
    },
    localization: { locale: 'ko-KR' },
    // 메인: 드래그=이동, 휠/축 드래그=줌.  서브: 제스처 비활성(메인만 따라감)
    handleScroll: master
      ? { mouseWheel: false, pressedMouseMove: true,  horzTouchDrag: true,  vertTouchDrag: false }
      : { mouseWheel: false, pressedMouseMove: false, horzTouchDrag: false, vertTouchDrag: false },
    handleScale: master
      ? { mouseWheel: true,  pinch: false, axisPressedMouseMove: { time: true,  price: true  } }
      : { mouseWheel: false, pinch: false, axisPressedMouseMove: { time: false, price: false } },
  };
}

const elMain = document.getElementById('chartMain');
const elOB   = document.getElementById('chartOB');
const elZ    = document.getElementById('chartZ');
const elZ2   = document.getElementById('chartZ2'); // (있으면 사용)

const mainChart = LightweightCharts.createChart(elMain, baseOpts(elMain.clientHeight, { master: true }));
const sCandle   = mainChart.addCandlestickSeries({
  priceFormat: { type: 'custom', formatter: v => fixedWidth(v, 2, 12) }
});
const sVol      = mainChart.addHistogramSeries({
  priceScaleId: "",
  priceLineVisible: false,
  scaleMargins: { top: 0.8, bottom: 0 },
  color: 'rgba(16,185,129,0.40)'
});

const obChart   = LightweightCharts.createChart(elOB, baseOpts(elOB.clientHeight, { master: false }));
const sBids     = obChart.addLineSeries({
  lineWidth: 2, color: '#16a34a',
  priceFormat: { type: 'custom', formatter: v => fixedWidth(v, 2, 12) }
});
const sAsks     = obChart.addLineSeries({
  lineWidth: 2, color: '#ef4444',
  priceFormat: { type: 'custom', formatter: v => fixedWidth(v, 2, 12) }
});

const zChart    = LightweightCharts.createChart(elZ, baseOpts(elZ.clientHeight, { master: false }));
const sZ        = zChart.addHistogramSeries({
  base: 0,
  priceFormat: { type: 'custom', formatter: v => fixedWidth(v, 2, 12) }
});

let zChart2, sZ2;
if (elZ2) {
  zChart2 = LightweightCharts.createChart(elZ2, baseOpts(elZ2.clientHeight, { master: false }));
  sZ2     = zChart2.addHistogramSeries({
    base: 0,
    priceFormat: { type: 'custom', formatter: v => fixedWidth(v, 2, 12) }
  });
}

// 리사이즈 대응 + 재동기화
new ResizeObserver(() => {
  mainChart.applyOptions({ width: elMain.clientWidth, height: elMain.clientHeight });
  obChart.applyOptions({   width: elOB.clientWidth,   height: elOB.clientHeight   });
  zChart.applyOptions({    width: elZ.clientWidth,    height: elZ.clientHeight    });
  if (zChart2) zChart2.applyOptions({ width: elZ2.clientWidth, height: elZ2.clientHeight });
  const lr = mainChart.timeScale().getVisibleLogicalRange();
  if (lr && lr.from != null && lr.to != null) {
    obChart.timeScale().setVisibleLogicalRange(lr);
    zChart.timeScale().setVisibleLogicalRange(lr);
    if (zChart2) zChart2.timeScale().setVisibleLogicalRange(lr);
  }
}).observe(document.body);

// 안전 range 적용 helper
function setRangeSafe(chart, from, to){
  if (from == null || to == null) return;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return;
  try { chart.timeScale().setVisibleRange({ from, to }); } catch {}
}

// 동기화(메인 → 서브) : 논리구간 기반
let syncAttached = false;
function attachSync(){
  if (syncAttached) return;
  const applyLogicalRange = () => {
    const lr = mainChart.timeScale().getVisibleLogicalRange();
    if (!lr || lr.from == null || lr.to == null) return;
    obChart.timeScale().setVisibleLogicalRange(lr);
    zChart.timeScale().setVisibleLogicalRange(lr);
    if (zChart2) zChart2.timeScale().setVisibleLogicalRange(lr);
  };
  mainChart.timeScale().subscribeVisibleLogicalRangeChange(applyLogicalRange);
  mainChart.timeScale().subscribeVisibleTimeRangeChange(applyLogicalRange);
  syncAttached = true;
}

// --- 크로스헤어 동기화(메인/서브 모두에서 발생 → 전 차트로 전파) ---
let chSyncing = false;
function attachCrosshairSync() {
  const items = [
    { chart: mainChart, series: sCandle },
    { chart: obChart,   series: sBids   },   // 서브1은 bids 기준으로 수평선 위치
    { chart: zChart,    series: sZ      },   // 서브2(zscore-차이)
  ];
  if (typeof zChart2 !== 'undefined' && zChart2) {
    items.push({ chart: zChart2, series: sZ2 }); // 서브3(zscore-합)
  }

  const propagate = (srcChart, param) => {
    if (chSyncing) return;
    chSyncing = true;

    const t = param?.time;
    if (t === undefined) {
      // 마우스가 차트 밖이면 모두 크로스헤어 숨김
      items.forEach(({ chart }) => chart.clearCrosshairPosition());
      chSyncing = false;
      return;
    }

    // 각 차트에 동일한 '시간'으로 크로스헤어 설정
    items.forEach(({ chart, series }) => {
      if (chart === srcChart) return;              // 자기 자신 제외
      chart.setCrosshairPosition(0, t, series);    // 수직선만 맞추면 되므로 price는 임의값(0)
    });

    chSyncing = false;
  };

  items.forEach(({ chart }) => {
    chart.subscribeCrosshairMove(param => propagate(chart, param));
  });
}





// ---- API ----
async function loadCandles(symbol, fromMs, toMs){
  const url = `/api/candles?market=${MARKET}&symbol=${encodeURIComponent(symbol)}&from=${fromMs}&to=${toMs}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error("candles "+r.status);
  const rows = await r.json();
  return {
    candles: rows.map(d => ({ time:d.time, open:+d.open, high:+d.high, low:+d.low, close:+d.close })),
    vols:    rows.map(d => ({ time:d.time, value:+(d.vol_quote || 0) }))
  };
}
async function loadDepth01(symbol, fromMs, toMs){
  const url = `/api/depth01?market=${MARKET}&symbol=${encodeURIComponent(symbol)}&from=${fromMs}&to=${toMs}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error("depth01 "+r.status);
  const rows = await r.json(); // expect: { time, bids_01: number|null, asks_01: number|null }
  return rows.map(d => ({ time:d.time, bids:(d.bids_01 ?? null), asks:(d.asks_01 ?? null) }));
}

// z-score with gaps (null은 유지)
function toZscoreWithGaps(points){ // [{time, value|null}]
  const valid = points.filter(p => p.value != null).map(p => p.value);
  const n = valid.length;
  if (!n) return points.map(p => ({ time:p.time, value:null }));
  const mu = valid.reduce((a,b)=>a+b,0) / n;
  const sd = Math.sqrt(valid.reduce((a,b)=>a+(b-mu)*(b-mu),0) / n) || 0;
  return points.map(p => (p.value == null)
    ? { time:p.time, value:null }
    : { time:p.time, value: sd ? (p.value - mu)/sd : 0 });
}

// ---- 로딩 + 렌더 ----
async function loadAndDraw(){
  const symbol = symbolEl.value;
  const toMs   = Date.now();
  const fromMs = toMs - rangeToMs(rangeEl.value);

  try {
    const [{ candles, vols }, depth] = await Promise.all([
      loadCandles(symbol, fromMs, toMs),
      loadDepth01(symbol, fromMs, toMs)
    ]);

    // 메인
    sCandle.setData(candles);
    sVol.setData(vols);

    // 서브1: bids/asks (null → whitespace)
    const obBids = depth.map(d => (d.bids == null ? { time:d.time } : { time:d.time, value:+d.bids }));
    const obAsks = depth.map(d => (d.asks == null ? { time:d.time } : { time:d.time, value:+d.asks }));
    sBids.setData(obBids);
    sAsks.setData(obAsks);

    // 서브2: (bids - asks) z-score (null 구간 유지)
    const diffPoints = depth.map(d =>
      (d.bids == null || d.asks == null)
        ? { time:d.time, value:null }
        : { time:d.time, value:(+d.bids - +d.asks) }
    );
    const zDiff = toZscoreWithGaps(diffPoints).map(p =>
      (p.value == null)
        ? { time:p.time }
        : { time:p.time, value:p.value, color: p.value >= 0 ? '#16a34a' : '#ef4444' }
    );
    sZ.setData(zDiff);

    // 서브3(있다면): (bids + asks) z-score
    if (sZ2) {
      const sumPoints = depth.map(d =>
        (d.bids == null || d.asks == null)
          ? { time:d.time, value:null }
          : { time:d.time, value:(+d.bids + +d.asks) }
      );
      const zSum = toZscoreWithGaps(sumPoints).map(p =>
        (p.value == null)
          ? { time:p.time }
          : { time:p.time, value:p.value, color: p.value >= 0 ? '#16a34a' : '#ef4444' }
      );
      sZ2.setData(zSum);
    }

    // 1차 맞춤
    mainChart.timeScale().fitContent();
    obChart.timeScale().fitContent();
    zChart.timeScale().fitContent();
    if (zChart2) zChart2.timeScale().fitContent();

    // 공통 from/to 적용 (초기 보이기)
    const allTimes = []
      .concat(candles.map(d=>d.time))
      .concat(depth.map(d=>d.time))
      .filter(t => Number.isFinite(t));
    if (allTimes.length){
      let from = Math.min(...allTimes);
      let to   = Math.max(...allTimes);
      if (!(to > from)) { from -= 60; to += 60; }
      [mainChart, obChart, zChart].forEach(ch => setRangeSafe(ch, from, to));
      if (zChart2) setRangeSafe(zChart2, from, to);
      // 오른쪽 여백으로 스크롤
      mainChart.timeScale().scrollToPosition(7, false);
    }

    if (!syncAttached) attachSync();
    attachCrosshairSync();

    console.log(`rendered ${candles.length} candles / ${depth.length} depth rows`);
  } catch (e) {
    console.error(e);
  }
}

reloadBtn.addEventListener("click", loadAndDraw);
window.addEventListener("load", () => requestAnimationFrame(loadAndDraw));
