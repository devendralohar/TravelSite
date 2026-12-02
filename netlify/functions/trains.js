/* Netlify Function: /api/trains?action=pnr|search|live|avail&...
 *
 * Keeps the data provider's API key on the server (never in the browser).
 * Until TRAIN_API_KEY and TRAIN_API_HOST are set AND the adapter below is filled in,
 * it answers 501 and the web page shows clearly labelled DEMO data.
 *
 * Env vars (Netlify: Site settings > Environment variables):
 *   TRAIN_API_KEY   your provider key
 *   TRAIN_API_HOST  provider host, e.g. api.example-provider.com
 */
'use strict';

const https = require('https');
const AGENT = new https.Agent({ keepAlive: true });

const json =(status, body, extra) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(extra || {}) },
  body: JSON.stringify(body),
});

// Strict input validation: nothing else is ever forwarded to the provider.
const RULES = {
  pnr:    { pnr: /^\d{10}$/ },
  search: { from: /^[A-Z]{2,5}$/, to: /^[A-Z]{2,5}$/, date: /^\d{4}-\d{2}-\d{2}$/ },
  live:   { train: /^\d{5}$/, date: /^\d{4}-\d{2}-\d{2}$/ },
  avail:  { train: /^\d{5}$/, from: /^[A-Z]{2,5}$/, to: /^[A-Z]{2,5}$/, cls: /^(SL|3A|2A|1A|CC|2S|EC|3E)$/, date: /^\d{4}-\d{2}-\d{2}$/ },
};

/* ---- ADAPTER: fill in for your chosen provider --------------------------------------------
 * Each function must return the normalised shape the page expects:
 *   pnr    -> { pnr, train:{no,name}, date, from, to, cls, chart, passengers:[{no,booking,current}] }
 *   search -> { trains:[{no,name,from,to,dep,arr,duration,days,classes:[]}] }
 *   live   -> { train:{no,name}, lastStation, delayMin, updated, stops:[{station,sched,actual,delay}] }
 *   avail  -> { train:{no,name}, cls, from, to, rows:[{date,status}] }
 * Use providerGet(path) to call the provider, then map its JSON to the shapes above.
 */
// Provider: IRCTC1 on RapidAPI (irctc1.p.rapidapi.com).

/** Whole days between today (India time) and an ISO date; provider wants "startDay" = 0 (today) .. 2 (two days ago). */
function startDayFor(isoDate) {
  const ist = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const diff = Math.round((Date.parse(ist) - Date.parse(isoDate)) / 86400000);
  if (!(diff >= 0 && diff <= 2)) {
    throw Object.assign(new Error('Live status is only available for trains that started today, yesterday or the day before.'), { client: true });
  }
  return diff;
}

/** Maps the provider's liveTrainStatus reply to the shape the page renders. */
function mapLive(j) {
  const d = (j && j.data) || {};
  if (!d.train_number) throw new Error('unexpected live-status reply');
  const stops = [].concat(d.previous_stations || [], d.upcoming_stations || [])
    .filter((s) => s && s.station_name)
    .map((s) => ({
      station: s.station_name,
      sched: s.sta || s.std || '-',
      actual: s.eta || s.etd || '-',
      delay: Number(s.arrival_delay) || 0,
    }));
  return {
    train: { no: d.train_number, name: d.train_name },
    lastStation: String(d.current_station_name || d.dest_stn_name || '').replace(/~/g, '').trim(),
    delayMin: Number(d.delay) || 0,
    updated: d.status_as_of || d.update_time || 'unknown',
    stops,
  };
}

const DAY3 = { Mon: 'Mon', Tue: 'Tue', Wed: 'Wed', Thu: 'Thu', Fri: 'Fri', Sat: 'Sat', Sun: 'Sun' };
const hm = (s) => { const m = /^(\d+):(\d{2})$/.exec(String(s || '')); return m ? `${+m[1]}h ${m[2]}m` : (s || '-'); };

/** trainBetweenStations -> { trains:[...] } */
function mapSearch(j) {
  if (!j || !Array.isArray(j.data)) throw new Error('unexpected search reply');
  return {
    trains: j.data.map((t) => ({
      no: t.train_number,
      name: String(t.train_name || '').trim(),
      from: t.from, to: t.to,
      dep: t.from_std || t.from_sta || '-',
      arr: t.to_sta || t.to_std || '-',
      duration: hm(t.duration),
      days: Array.isArray(t.run_days) ? (t.run_days.length >= 7 ? 'Daily' : t.run_days.map((d) => DAY3[d] || d).join(', ')) : '-',
      classes: Array.isArray(t.class_type) ? t.class_type : [],
    })),
  };
}

/** checkSeatAvailability -> { rows:[{date,status,fare,chance}] } */
function mapAvail(j, p) {
  if (!j || !Array.isArray(j.data)) throw new Error('unexpected availability reply');
  return {
    train: { no: p.train, name: '' }, cls: p.cls, from: p.from, to: p.to,
    rows: j.data.map((r) => ({
      date: r.availablity_date || r.date,
      status: r.current_status || r.availablity_status || '-',
      fare: r.total_fare ? Number(r.total_fare) : null,
      chance: r.confirm_probability ? `${r.confirm_probability}${r.confirm_probability_percent ? ' (' + r.confirm_probability_percent + '%)' : ''}` : null,
    })),
  };
}

/** getPNRStatus -> pnr shape. Field names are matched loosely because only the "not found" reply has been seen so far. */
function mapPnr(j, p) {
  const d = (j && j.data) || {};
  const pick = (...ks) => { for (const k of ks) if (d[k] !== undefined && d[k] !== null && d[k] !== '') return d[k]; return undefined; };
  const list = pick('PassengerStatus', 'passenger_status', 'passengers', 'Passengers');
  if (!Array.isArray(list)) throw new Error('unexpected PNR reply');
  return {
    pnr: String(pick('Pnr', 'pnr', 'pnrNumber') || p.pnr),
    train: { no: String(pick('TrainNo', 'train_number', 'trainNumber') || ''), name: String(pick('TrainName', 'train_name', 'trainName') || '') },
    date: String(pick('Doj', 'doj', 'dateOfJourney', 'date_of_journey') || ''),
    from: String(pick('BoardingPoint', 'boarding_point', 'From', 'from') || ''),
    to: String(pick('ReservationUpto', 'reservation_upto', 'To', 'to') || ''),
    cls: String(pick('Class', 'class', 'journeyClass') || ''),
    chart: String(pick('ChartStatus', 'chart_status', 'chartStatus') || 'unknown'),
    passengers: list.map((x, i) => ({
      no: x.Number || x.number || x.passengerSerialNumber || i + 1,
      booking: String(x.BookingStatus || x.booking_status || x.bookingStatus || '-'),
      current: String(x.CurrentStatus || x.current_status || x.currentStatus || '-'),
    })),
  };
}

const ADAPTER = {
  live: async (p, providerGet) =>
    mapLive(await providerGet(`/api/v1/liveTrainStatus?trainNo=${p.train}&startDay=${startDayFor(p.date)}`)),
  search: async (p, providerGet) =>
    mapSearch(await providerGet(`/api/v3/trainBetweenStations?fromStationCode=${p.from}&toStationCode=${p.to}&dateOfJourney=${p.date}`)),
  avail: async (p, providerGet) =>
    mapAvail(await providerGet(`/api/v1/checkSeatAvailability?classType=${p.cls}&fromStationCode=${p.from}&quota=GN&toStationCode=${p.to}&trainNo=${p.train}&date=${p.date}`), p),
  pnr: async (p, providerGet) => {
    const j = await providerGet(`/api/v3/getPNRStatus?pnrNumber=${p.pnr}`);
    if (j && j.status === false) throw Object.assign(new Error(j.message || 'PNR not found.'), { client: true });
    return mapPnr(j, p);
  },
};
Object.assign(exports, { mapLive, mapSearch, mapAvail, mapPnr });

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });

  const q = event.queryStringParameters || {};
  const action = q.action;
  const rules = RULES[action];
  if (!rules) return json(400, { error: 'Unknown action' });

  const params = {};
  for (const [k, re] of Object.entries(rules)) {
    const v = String(q[k] || '').trim().toUpperCase();
    if (!re.test(v)) return json(400, { error: `Invalid ${k}` });
    params[k] = v;
  }
  if (params.date) params.date = String(q.date).trim();   // keep ISO date as typed

  const key = process.env.TRAIN_API_KEY, host = process.env.TRAIN_API_HOST;
  if (!key || !host || !ADAPTER[action]) {
    return json(501, { error: 'Live train data is not configured yet.' });
  }

  // Uses the https module (not fetch) so slow first connections, e.g. behind a company proxy, get a 25 s allowance.
  const providerGet = (path) => new Promise((resolve, reject) => {
    const req = https.get({
      host, path, agent: AGENT, timeout: 25000,
      headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host, Accept: 'application/json' },
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(Object.assign(new Error('provider'), { status: res.statusCode }));
        try { resolve(JSON.parse(body)); } catch { reject(new Error('provider returned invalid JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('provider timeout'), { status: 'timeout' })));
    req.on('error', reject);
  });

  try {
    const data = await ADAPTER[action](params, providerGet);
    return json(200, data, { 'Cache-Control': action === 'live' ? 'public, max-age=60' : 'public, max-age=300' });
  } catch (err) {
    if (err.client) return json(400, { error: err.message });
    if (err.status === 429) return json(429, { error: 'Too many requests right now. Please wait a few seconds and try again.' });
    console.error('[trains]', action, err.status || '', err.message);   // visible in Netlify function logs; no key logged
    return json(502, { error: 'The train data service is not responding. Please try again shortly.' });
  }
};
