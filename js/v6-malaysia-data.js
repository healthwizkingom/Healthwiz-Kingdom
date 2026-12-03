/* Zero-key map services. Cache coordinates in memory for this page session only. */
const HWMalaysiaData = (() => {
  const cache = new Map(), inFlight = new Map();
  const minute = 60000;
  let lastScout = 0;

  async function json(url, timeout = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, { signal:controller.signal });
      if (!response.ok) throw Error('Service unavailable');
      return await response.json();
    } finally { clearTimeout(timer); }
  }

  function cached(key, ttl, load, staleFor = 0) {
    const old = cache.get(key);
    if (old && Date.now() - old.at < ttl) return Promise.resolve(old.value);
    if (inFlight.has(key)) return inFlight.get(key);
    const request = Promise.resolve().then(() => {
      if (!navigator.onLine) throw Error('Offline');
      return load();
    }).then(value => {
      cache.delete(key);
      cache.set(key, { value, at: Date.now() });
      if (cache.size > 48) cache.delete(cache.keys().next().value);
      return value;
    }).catch(error => {
      if (old && Date.now() - old.at < staleFor) return { ...old.value, stale: true };
      throw error;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, request);
    return request;
  }

  const point = (lat, lng, decimals) => ({ latitude: lat.toFixed(decimals), longitude: lng.toFixed(decimals) });
  const params = values => new URLSearchParams(values).toString();
  async function places(query, lat, lng) {
    const bias = point(lat, lng, 2);
    const qs = params({ q: query.trim(), lat: bias.latitude, lon: bias.longitude, bbox: '99,0,120,8', limit: 10 });
    return cached('place:' + qs, 60 * minute, async () => {
      const data = await json('https://photon.komoot.io/api/?' + qs);
      return data.features.filter(f => f.properties.countrycode === 'MY' && f.properties.name &&
        f.geometry.type === 'Point' && f.geometry.coordinates.every(Number.isFinite))
        .slice(0, 6).map(({ properties: p, geometry: g }) => ({
          label: [...new Set([p.type==='county' && !/district/i.test(p.name) ? p.name+' District' : p.name, p.city, p.state].filter(Boolean))].join(', '),
          lng:g.coordinates[0], lat:g.coordinates[1], district:p.county || p.city || ''
        }));
    });
  }

  async function weather(lat, lng) {
    const area = point(lat, lng, 2), query = params({ ...area, timezone: 'Asia/Kuala_Lumpur' });
    const forecast = cached('weather:' + query, 20 * minute, async () => {
      const d = await json('https://api.open-meteo.com/v1/forecast?' + query +
        '&current=temperature_2m,precipitation,weather_code&hourly=uv_index&forecast_days=1');
      if (!Number.isFinite(d.current && d.current.temperature_2m)) throw Error('Weather unavailable');
      const hour = d.current.time.slice(0, 13) + ':00';
      const uv = d.hourly && d.hourly.uv_index && d.hourly.uv_index[d.hourly.time.indexOf(hour)];
      return { ...d.current, uv:Number.isFinite(uv) ? uv : null };
    }, 60 * minute);
    const air = cached('air:' + query, 20 * minute, async () => {
      const d = await json('https://air-quality-api.open-meteo.com/v1/air-quality?' + query + '&current=us_aqi,pm2_5');
      if (!Number.isFinite(d.current && d.current.us_aqi)) throw Error('Air quality unavailable');
      return d.current;
    }, 60 * minute);
    const warnings = cached('met', 15 * minute, async () => {
      const rows = await json('https://api.data.gov.my/weather/warning?limit=50');
      return rows.filter(r => /thunderstorm|heavy.rain|continuous.rain|ribut petir|hujan berterusan|hujan lebat/i.test(
        [(r.warning_issue || {}).title_en, (r.warning_issue || {}).title_bm, r.heading_en].join(' ')
      ) && !/rough seas|laut bergelora/i.test((r.warning_issue || {}).title_en + ' ' + (r.warning_issue || {}).title_bm));
    });
    const values = await Promise.all([forecast.catch(() => null), air.catch(() => null), warnings.catch(() => null)]);
    const now = Date.now();
    const metTime = value => typeof value === 'string' ? Date.parse(value + (/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? '' : '+08:00')) : NaN;
    return { wx: values[0], air: values[1], warnings: values[2] && values[2].filter(r => metTime(r.valid_from) <= now && now <= metTime(r.valid_to)) };
  }

  async function elevation(lat, lng) {
    // Sample terrain 30 m each side. This is ground relief, not the inclination of a stair flight.
    const dy = 30 / 111320, dx = dy / Math.cos(lat * Math.PI / 180);
    const xs = [lng, lng - dx, lng + dx, lng, lng], ys = [lat, lat, lat, lat - dy, lat + dy];
    const query = params({ latitude: ys.map(n => n.toFixed(5)).join(','), longitude: xs.map(n => n.toFixed(5)).join(',') });
    return cached('elevation:' + query, 60 * minute, async () => {
      const { elevation: h } = await json('https://api.open-meteo.com/v1/elevation?' + query);
      if (!h || h.length !== 5 || !h.every(Number.isFinite)) throw Error('Elevation unavailable');
      return { metres: Math.round(h[0]), degrees: Math.round(Math.atan(Math.hypot(h[2] - h[1], h[4] - h[3]) / 60) * 180 / Math.PI) };
    });
  }

  function scouts(lat, lng, malaysia) {
    const area = point(lat, lng, 4), key = 'scout:' + area.latitude + ',' + area.longitude;
    return cached(key, 30 * minute, async () => {
      if (Date.now() - lastScout < 30e3) throw Error('Wait 30 seconds before scanning a new area.');
      lastScout = Date.now();
      const query = '[out:json][timeout:8];way["highway"="steps"]' +
        '["access"!="private"]["access"!="no"](around:500,' + area.latitude + ',' + area.longitude + ');out geom 80;';
      const search = '?' + params({data:query}), global = 'https://overpass-api.de/api/interpreter';
      const endpoints = malaysia ? ['https://ovp.dresel.systems/api-as/interpreter',global] :
        [global,'https://overpass.private.coffee/api/interpreter'];
      const load = async endpoint => {
        const data = await json(endpoint+search,9500);
        if (!Array.isArray(data.elements) || data.remark) throw Error('Incomplete Overpass result');
        return data;
      };
      const data = await load(endpoints[0]).catch(() => load(endpoints[1]));
      return data.elements.flatMap(way => {
        const tags = way.tags || {}, geometry = Array.isArray(way.geometry) ? way.geometry : [];
        const incline = String(tags.incline || '');
        const first = /^\s*(?:-|down)/i.test(incline) ? geometry[geometry.length-1] : geometry[0];
        if (!first || !Number.isFinite(first.lat) || !Number.isFinite(first.lon)) return [];
        const n = Number(tags.step_count);
        const slope = incline.match(/^([+-]?\d+(?:\.\d+)?)\s*([%°])$/);
        const degrees = slope ? Math.abs(slope[2] === '%' ? Math.atan(+slope[1] / 100) * 180 / Math.PI : +slope[1]) : null;
        return [{ id: String(way.id), lat: first.lat, lng: first.lon, name: tags.name || '',
          steps: Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null,
          angle: degrees >= .01 && degrees <= 89.99 ? Math.round(degrees * 100) / 100 : null,
          geometry }];
      });
    });
  }

  return { places, weather, elevation, scouts };
})();
