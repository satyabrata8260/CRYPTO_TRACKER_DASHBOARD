// Crypto Tracker Dashboard (client-only)
// Uses CoinGecko public endpoints:
// - GET /coins/markets with sparkline=true
// - GET /coins/{id}/market_chart for large chart
//
// Note: CoinGecko's free public API typically requires no API key but has rate limits.
// If you plan heavy usage, add server-side caching or use a paid provider.

const API_BASE = 'https://api.coingecko.com/api/v3';
const coinsGrid = document.getElementById('coinsGrid');
const refreshBtn = document.getElementById('refreshBtn');
const perPageSel = document.getElementById('perPage');
const searchInput = document.getElementById('search');
const updateIntervalSel = document.getElementById('updateInterval');
const vsCurrencySel = document.getElementById('vsCurrency');

const selectedTitle = document.getElementById('selectedTitle');
const selectedMeta = document.getElementById('selectedMeta');
const selectedDetails = document.getElementById('selectedDetails');
const trackedList = document.getElementById('trackedList');

let updateTimer = null;
let currentCoins = []; // latest fetched market objects
let tracked = new Set(JSON.parse(localStorage.getItem('trackedCoins')||'[]'));
let bigChart = null;
let currentSelectedId = null;

// utility: format currency
function formatCurrency(v, currency='usd'){
  if(v === null || v === undefined) return '-';
  const locales = { usd:'en-US', eur:'de-DE', inr:'en-IN' }[currency] || 'en-US';
  return new Intl.NumberFormat(locales, { style:'currency', currency:currency.toUpperCase(), maximumFractionDigits: 8 }).format(v);
}

// fetch coins markets with sparklines
async function fetchMarkets(vs='usd', perPage=20, query=''){
  const url = `${API_BASE}/coins/markets?vs_currency=${vs}&order=market_cap_desc&per_page=${perPage}&page=1&sparkline=true&price_change_percentage=24h`;
  try {
    const res = await fetch(url);
    if(!res.ok) throw new Error('API error ' + res.status);
    const data = await res.json();
    // optional client-side filter by query
    if(query){
      const q = query.toLowerCase();
      return data.filter(c => c.id.includes(q) || c.symbol.includes(q) || c.name.toLowerCase().includes(q));
    }
    return data;
  } catch(err){
    console.error('fetchMarkets error', err);
    return [];
  }
}

function createCoinCard(coin){
  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.id = coin.id;

  const trackedClass = tracked.has(coin.id) ? 'tracked' : '';
  card.innerHTML = `
    <button class="track-btn ${trackedClass}" title="Track/untrack">★</button>
    <div class="top">
      <div>
        <div class="symbol">${coin.name} <span class="small">(${coin.symbol.toUpperCase()})</span></div>
        <div class="small">MCap: ${formatCurrency(coin.market_cap, vsCurrencySel.value)}</div>
      </div>
      <div style="text-align:right">
        <div class="price">${formatCurrency(coin.current_price, vsCurrencySel.value)}</div>
        <div class="change ${coin.price_change_percentage_24h >= 0 ? 'positive' : 'negative'}">
          ${coin.price_change_percentage_24h ? coin.price_change_percentage_24h.toFixed(2) + '%' : '-'}
        </div>
      </div>
    </div>
    <canvas class="sparkline" data-spark="${coin.sparkline_in_7d ? JSON.stringify(coin.sparkline_in_7d.price) : '[]'}"></canvas>
  `;

  // events
  const trackBtn = card.querySelector('.track-btn');
  trackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if(tracked.has(coin.id)) { tracked.delete(coin.id); trackBtn.classList.remove('tracked'); }
    else { tracked.add(coin.id); trackBtn.classList.add('tracked'); }
    localStorage.setItem('trackedCoins', JSON.stringify([...tracked]));
    renderTrackedList();
  });

  card.addEventListener('click', () => {
    selectCoin(coin.id);
  });

  return card;
}

function renderGrid(coins){
  coinsGrid.innerHTML = '';
  coins.forEach(c => {
    const card = createCoinCard(c);
    coinsGrid.appendChild(card);
    // draw sparkline
    const canvas = card.querySelector('.sparkline');
    drawSparkline(canvas, (c.sparkline_in_7d && c.sparkline_in_7d.price) || []);
  });
}

function drawSparkline(canvas, arr){
  const ctx = canvas.getContext('2d');
  canvas.width = canvas.offsetWidth;
  canvas.height = canvas.offsetHeight;
  if(!arr || arr.length === 0){
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(0,0,canvas.width, canvas.height);
    return;
  }
  // simple line sparkline
  const max = Math.max(...arr);
  const min = Math.min(...arr);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.beginPath();
  for(let i=0;i<arr.length;i++){
    const x = (i / (arr.length-1)) * canvas.width;
    const y = canvas.height - ((arr[i]-min)/(max-min||1)) * canvas.height;
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  }
  ctx.strokeStyle = 'rgba(111, 207, 151, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

async function refreshData(){
  refreshBtn.disabled = true;
  const perPage = parseInt(perPageSel.value, 10) || 20;
  const vs = vsCurrencySel.value || 'usd';
  const q = searchInput.value.trim();
  const markets = await fetchMarkets(vs, perPage, q);
  currentCoins = markets;
  renderGrid(markets);
  refreshBtn.disabled = false;
  // keep selection visible if selected exists in results
  if(currentSelectedId) {
    const found = currentCoins.find(c => c.id === currentSelectedId);
    if(found) selectCoin(currentSelectedId, false);
  }
}

async function selectCoin(id, fetchChart=true){
  const coin = currentCoins.find(c => c.id === id);
  if(!coin){
    selectedTitle.textContent = 'Coin not in current list';
    return;
  }
  currentSelectedId = id;
  selectedTitle.textContent = `${coin.name} (${coin.symbol.toUpperCase()})`;
  selectedMeta.textContent = `${coin.market_cap_rank ? 'Rank #' + coin.market_cap_rank + ' · ' : ''}Market cap: ${formatCurrency(coin.market_cap, vsCurrencySel.value)}`;
  selectedDetails.innerHTML = `
    <div>Price: ${formatCurrency(coin.current_price, vsCurrencySel.value)}</div>
    <div>24h change: ${coin.price_change_percentage_24h ? coin.price_change_percentage_24h.toFixed(2) + '%' : '-'}</div>
    <div>24h high / low: ${formatCurrency(coin.high_24h, vsCurrencySel.value)} / ${formatCurrency(coin.low_24h, vsCurrencySel.value)}</div>
    <div>Circulating supply: ${coin.circulating_supply ? coin.circulating_supply.toLocaleString() : '-'}</div>
  `;

  if(fetchChart){
    try{
      // fetch market chart for last 1 day
      const vs = vsCurrencySel.value || 'usd';
      const url = `${API_BASE}/coins/${id}/market_chart?vs_currency=${vs}&days=1&interval=hourly`;
      const r = await fetch(url);
      if(!r.ok) throw new Error('chart fetch failed');
      const data = await r.json();
      // data.prices: [ [timestamp, price], ... ]
      const labels = data.prices.map(p => new Date(p[0]).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}));
      const prices = data.prices.map(p => p[1]);
      renderBigChart(labels, prices, coin);
    }catch(err){
      console.error('selectCoin chart err', err);
    }
  }
}

function renderBigChart(labels, prices, coin){
  const ctx = document.getElementById('bigChart').getContext('2d');
  if(bigChart) bigChart.destroy();
  bigChart = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: [{ label: `${coin.name} — 24h`, data: prices, fill: true, tension: 0.15 }] },
    options: {
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { display: true, ticks: { maxRotation: 0 } },
        y: { display: true }
      },
      plugins: { legend: { display: false } }
    }
  });
}

function renderTrackedList(){
  if(tracked.size === 0){
    trackedList.textContent = 'No tracked coins yet. Click ★ on a card to track.';
    return;
  }
  trackedList.innerHTML = '';
  const arr = Array.from(tracked);
  arr.forEach(id => {
    const coin = currentCoins.find(c => c.id === id);
    const line = document.createElement('div');
    line.className = 'small';
    if(coin){
      line.innerHTML = `${coin.name} — ${formatCurrency(coin.current_price, vsCurrencySel.value)} <span class="${coin.price_change_percentage_24h>=0 ? 'positive' : 'negative'}">(${coin.price_change_percentage_24h ? coin.price_change_percentage_24h.toFixed(2) + '%' : '-'})</span>`;
      line.style.marginBottom = '6px';
    } else {
      line.textContent = id;
    }
    trackedList.appendChild(line);
  });
}

// auto-update handling
function startAutoUpdate(){
  const ms = parseInt(updateIntervalSel.value, 10);
  if(updateTimer) { clearInterval(updateTimer); updateTimer = null; }
  if(ms > 0) updateTimer = setInterval(refreshData, ms);
}

// events
refreshBtn.addEventListener('click', refreshData);
perPageSel.addEventListener('change', refreshData);
vsCurrencySel.addEventListener('change', () => { refreshData(); selectCoin(currentSelectedId); renderTrackedList(); });
updateIntervalSel.addEventListener('change', startAutoUpdate);
searchInput.addEventListener('keydown', (e) => { if(e.key === 'Enter') refreshData(); });

// initialize
(async function init(){
  await refreshData();
  startAutoUpdate();
  renderTrackedList();
})();
