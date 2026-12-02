/* Train info tools. Talks to /api/trains (see netlify/functions/trains.js).
   If that endpoint is missing or not configured (404/501), falls back to clearly labelled DEMO data. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  $('yr').textContent = new Date().getFullYear();

  // ---------- small DOM helper (text only, so API data can never inject HTML) ----------
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    [].concat(kids === undefined ? [] : kids).forEach(function (k) {
      e.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
    });
    return e;
  }
  function table(head, rows) {
    return h('div', { 'class': 'tbl' }, h('table', {}, [
      h('thead', {}, h('tr', {}, head.map(function (x) { return h('th', {}, x); }))),
      h('tbody', {}, rows.map(function (r) { return h('tr', {}, r.map(function (c) { return h('td', {}, c == null ? '-' : c); })); }))
    ]));
  }
  function badge(text) {
    var t = String(text || '').toUpperCase(), c = 'b-wait';
    if (/^(CNF|CONFIRM|AVAILABLE|AVL)/.test(t)) c = 'b-ok';
    else if (/^(RAC)/.test(t)) c = 'b-rac';
    else if (/(REGRET|NOT AVAILABLE|CAN|NO ROOM|TRAIN DEPARTED)/.test(t)) c = 'b-no';
    return h('span', { 'class': 'badge ' + c }, text);
  }

  // ---------- tabs ----------
  var tabs = [].slice.call(document.querySelectorAll('[role=tab]'));
  function show(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on);
      $(t.getAttribute('aria-controls')).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); });
    t.addEventListener('keydown', function (e) {
      var n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
      if (n === null) return;
      var nt = tabs[(n + tabs.length) % tabs.length]; nt.focus(); show(nt);
    });
  });

  // default dates
  var today = new Date().toISOString().slice(0, 10);
  [].forEach.call(document.querySelectorAll('input[type=date]'), function (d) { d.value = today; });

  // ---------- demo data (obviously fake on purpose) ----------
  function demo(action, p) {
    var stn = function (c) { return String(c || '').toUpperCase(); };
    if (action === 'pnr') return {
      pnr: p.pnr, train: { no: '00001', name: 'DEMO EXPRESS' }, date: today, from: 'AAA', to: 'BBB', cls: '3A', chart: 'Not prepared',
      passengers: [{ no: 1, booking: 'WL 12', current: 'RAC 4' }, { no: 2, booking: 'WL 13', current: 'WL 3' }]
    };
    if (action === 'search') return {
      trains: [
        { no: '00001', name: 'DEMO EXPRESS', from: stn(p.from), to: stn(p.to), dep: '06:10', arr: '18:40', duration: '12h 30m', days: 'MTWTFSS', classes: ['SL', '3A', '2A'] },
        { no: '00002', name: 'DEMO SUPERFAST', from: stn(p.from), to: stn(p.to), dep: '21:05', arr: '09:15', duration: '12h 10m', days: 'M-W-F-S', classes: ['3A', '2A', '1A'] }
      ]
    };
    if (action === 'live') return {
      train: { no: p.train, name: 'DEMO EXPRESS' }, lastStation: 'Station B', delayMin: 18, updated: 'just now',
      stops: [{ station: 'Station A', sched: '06:10', actual: '06:10', delay: 0 }, { station: 'Station B', sched: '09:30', actual: '09:48', delay: 18 }, { station: 'Station C', sched: '13:05', actual: '13:23 (exp.)', delay: 18 }]
    };
    return {
      train: { no: p.train, name: 'DEMO EXPRESS' }, cls: p.cls, from: stn(p.from), to: stn(p.to),
      rows: [{ date: today, status: 'AVAILABLE-0042' }, { date: 'next day', status: 'RLWL 12/WL 9' }, { date: 'day after', status: 'REGRET' }]
    };
  }

  // ---------- renderers ----------
  var R = {
    pnr: function (d) {
      return h('div', {}, [
        h('h3', {}, 'PNR ' + d.pnr),
        h('p', {}, d.train.no + ' ' + d.train.name + ' · ' + d.date + ' · ' + d.from + ' → ' + d.to + ' · Class ' + d.cls),
        table(['Passenger', 'Booking status', 'Current status'], d.passengers.map(function (x) { return ['P' + x.no, x.booking, badge(x.current)]; })),
        h('p', { 'class': 'dim' }, 'Chart: ' + (d.chart || 'unknown'))
      ]);
    },
    search: function (d) {
      if (!d.trains.length) return h('p', {}, 'No trains found for this route and date.');
      return table(['Train', 'Departs', 'Arrives', 'Duration', 'Runs on', 'Classes'],
        d.trains.map(function (t) { return [t.no + ' ' + t.name, t.from + ' ' + t.dep, t.to + ' ' + t.arr, t.duration, t.days, (t.classes || []).join(', ')]; }));
    },
    live: function (d) {
      return h('div', {}, [
        h('h3', {}, d.train.no + ' ' + d.train.name),
        h('p', {}, ['Last seen at ', h('b', {}, d.lastStation), ' · ', d.delayMin > 0 ? d.delayMin + ' min late' : 'on time', ' · updated ' + d.updated]),
        table(['Station', 'Scheduled', 'Actual / expected', 'Delay'], d.stops.map(function (s) { return [s.station, s.sched, s.actual, s.delay > 0 ? s.delay + ' min' : 'On time']; }))
      ]);
    },
    avail: function (d) {
      return h('div', {}, [
        h('h3', {}, [d.train.no, d.train.name].filter(Boolean).join(' ') + ' · ' + d.from + ' → ' + d.to + ' · ' + d.cls),
        table(['Date', 'Status', 'Fare', 'Confirm chance*'], d.rows.map(function (r) {
          return [r.date, badge(r.status), r.fare ? '₹' + r.fare : '-', r.chance || '-'];
        })),
        h('p', { 'class': 'dim small' }, '*Estimate from the data provider, not a guarantee. General quota. Fare is for one adult.')
      ]);
    }
  };

  // ---------- api call ----------
  function call(action, params) {
    var qs = new URLSearchParams(Object.assign({ action: action }, params)).toString();
    return fetch('/api/trains?' + qs, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (r.status === 404 || r.status === 501) return { demo: true, data: demo(action, params) };
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j && j.error ? j.error : 'The service returned an error (' + r.status + ').');
        return { demo: false, data: j };
      });
    }, function () { return { demo: true, data: demo(action, params) }; });   // offline / opened as a local file
  }

  // ---------- forms ----------
  [].forEach.call(document.querySelectorAll('form.tf'), function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var out = f.parentNode.querySelector('.result'), btn = f.querySelector('button'), action = f.dataset.action;
      var params = {};
      [].forEach.call(f.elements, function (el) { if (el.name) params[el.name] = el.value.trim(); });
      ['from', 'to'].forEach(function (k) { if (params[k]) params[k] = params[k].toUpperCase(); });
      btn.disabled = true; var label = btn.textContent; btn.textContent = 'Checking…';
      out.className = 'result'; out.textContent = '';
      call(action, params).then(function (res) {
        $('demoBanner').hidden = !res.demo;
        out.className = 'result ok';
        out.appendChild(R[action](res.data));
      }).catch(function (err) {
        out.className = 'result err';
        out.textContent = err.message || 'Something went wrong. Please try again.';
      }).then(function () { btn.disabled = false; btn.textContent = label; });
    });
  });
})();
