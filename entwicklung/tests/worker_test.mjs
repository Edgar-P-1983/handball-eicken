import w from '../../worker/src/index.js';
const calls = [];
globalThis.fetch = async (u, opt = {}) => {
  calls.push([String(u), opt]);
  u = String(u);
  if (u.includes('/directions/')) {
    const b = JSON.parse(opt.body);
    if (b.coordinates[1][0] > 9) return new Response(JSON.stringify({error: {code: 2010}}), {status: 404});
    return new Response(JSON.stringify({routes: [{summary: {distance: 23456, duration: 1490}}]}), {status: 200});
  }
  if (u.includes('/pelias/')) return new Response(JSON.stringify({features: [{properties: {label: 'Eicken, Melle, NI, Deutschland'}, geometry: {coordinates: [8.36, 52.21]}}]}), {status: 200});
  if (u.includes('nominatim')) return new Response(JSON.stringify([{display_name: 'Eicken, Melle, Landkreis Osnabrück, Niedersachsen, Deutschland', lat: '52.2', lon: '8.3'}]), {status: 200});
  return new Response('x', {status: 500});
};
const O = 'https://edgar-p-1983.github.io';
const req = (p, o = O, m = 'GET') => new Request('https://esv-handball.x.workers.dev' + p, {method: m, headers: o ? {Origin: o} : {}});
const show = async (label, r) => console.log(label, r.status, r.headers.get('access-control-allow-origin'), await r.text());
const env = {ORS_API_KEY: 'k'};
await show('health', await w.fetch(req('/health', null), env));
await show('route', await w.fetch(req('/route?from=52.2165,8.3622&to=52.2726,8.0498'), env));
console.log(' auth header:', calls.at(-1)[1].headers.Authorization, 'body', calls.at(-1)[1].body);
await show('route-err', await w.fetch(req('/route?from=52.2165,8.3622&to=52.2726,9.5'), env));
await show('route-bad', await w.fetch(req('/route?from=abc&to=52.2726,8.0498'), env));
await show('route-far', await w.fetch(req('/route?from=40,8&to=52.2726,8.0498'), env));
await show('route-foreign', await w.fetch(req('/route?from=52.2,8.3&to=52.3,8.1', 'https://example.com'), env));
await show('route-noorigin', await w.fetch(req('/route?from=52.2,8.3&to=52.3,8.1', null), env));
await show('route-nokey', await w.fetch(req('/route?from=52.2,8.3&to=52.3,8.1'), {}));
await show('geo-pelias', await w.fetch(req('/geocode?q=Eicken'), env));
await show('geo-nominatim', await w.fetch(req('/geocode?q=Eicken'), {}));
console.log(' nominatim headers:', JSON.stringify(calls.at(-1)[1].headers));
await show('geo-short', await w.fetch(req('/geocode?q=a'), env));
await show('options', await w.fetch(req('/route', O, 'OPTIONS'), env));
await show('post', await w.fetch(req('/route', O, 'POST'), env));
