// "Create my server": the provider adapters against fake HTTP (no real calls), the picks, prices and errors.
const test = require('node:test');
const assert = require('node:assert');
const cc = require('./cloudcreate.cjs');

/** A fake http: routes 'METHOD path' → answer (object, or a function of the body), records every call. */
function fake(routes) {
  const calls = [];
  const http = async (method, path, body) => {
    calls.push({ method, path, body });
    const r = routes[`${method} ${path}`];
    if (r === undefined) throw new Error(`no route ${method} ${path}`);
    const v = typeof r === 'function' ? r(body, calls) : r;
    if (v instanceof Error) throw v;
    return structuredClone(v);
  };
  return { http, calls };
}

const KEY = cc.parsePublicKey('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl demo@example.com');

test('public keys: parse, md5 fingerprint, ed25519 first', () => {
  assert.ok(KEY);
  assert.equal(KEY.type, 'ssh-ed25519');
  assert.match(KEY.md5, /^([0-9a-f]{2}:){15}[0-9a-f]{2}$/);
  assert.equal(KEY.publicKey.split(' ').length, 2);
  assert.equal(cc.parsePublicKey('not a key'), null);
  assert.equal(cc.parsePublicKey('ssh-rsa AAAA'), null);
  const rsa = 'ssh-rsa ' + Buffer.alloc(64, 7).toString('base64');
  const picked = cc.pickPublicKey([{ name: 'id_rsa.pub', text: rsa }, { name: 'id_ed25519.pub', text: `${KEY.publicKey} me` }, { name: 'junk.pub', text: 'x' }]);
  assert.equal(picked.file, 'id_ed25519.pub');
  assert.equal(cc.pickPublicKey([]), null);
});

test('prices: formatting and regional prices', () => {
  assert.equal(cc.formatPrice(48, 'USD'), '$48.00');
  assert.equal(cc.formatPrice(8.4966, 'EUR'), '€8.50');
  assert.equal(cc.formatPrice(10, 'CHF'), '10.00 CHF');
  assert.equal(cc.formatPrice(null), '');
  const size = { id: 'a', regions: ['x', 'y'], prices: { y: 30 }, price: 24 };
  assert.equal(cc.priceIn(size, 'x'), 24);
  assert.equal(cc.priceIn(size, 'y'), 30);
  assert.equal(cc.priceIn(size, 'z'), null);
});

test('sizes: the exact tier first, else the cheapest bigger one', () => {
  const sizes = [
    { id: 'big', vcpus: 4, memGb: 16, regions: ['r'], price: 60 },
    { id: 'exact-dear', vcpus: 4, memGb: 8, regions: ['r'], price: 56 },
    { id: 'exact', vcpus: 4, memGb: 8, regions: ['r'], price: 48 },
    { id: 'small', vcpus: 2, memGb: 4, regions: ['r', 'q'], price: 24 },
  ];
  assert.equal(cc.pickSize(sizes, 'r', 'rec').id, 'exact');
  assert.equal(cc.pickSize(sizes, 'q', 'rec'), null);
  assert.equal(cc.pickSize(sizes, 'r', 'small').id, 'small');
  const tiers = cc.tiersIn(sizes, 'r');
  assert.deepEqual(tiers.map((t) => [t.id, t.size?.id || null, t.price]), [['small', 'small', 24], ['rec', 'exact', 48], ['team', null, null]]);
  assert.equal(tiers[0].note, 'Cheaper, slower');
});

test('regions: the nearest one by this computer’s time zone', () => {
  const sizes = [{ id: 's', vcpus: 4, memGb: 8, regions: ['fsn1', 'ash', 'sin', 'hel1'], price: 9 }];
  const regions = [{ id: 'ash', country: 'us' }, { id: 'fsn1', country: 'de' }, { id: 'hel1', country: 'fi' }, { id: 'sin', country: 'sg' }];
  assert.equal(cc.pickRegion(regions, sizes, 'Europe/Berlin'), 'fsn1');
  assert.equal(cc.pickRegion(regions, sizes, 'Europe/Stockholm'), 'hel1');
  assert.equal(cc.pickRegion(regions, sizes, 'Europe/Paris'), 'fsn1');
  assert.equal(cc.pickRegion(regions, sizes, 'America/Chicago'), 'ash');
  assert.equal(cc.pickRegion(regions, sizes, 'Asia/Tokyo'), 'sin');
  assert.equal(cc.pickRegion(regions, sizes, 'Etc/UTC'), 'ash');
  // A region without a size never is the default.
  assert.equal(cc.pickRegion([{ id: 'nbg1', country: 'de' }, ...regions], sizes, 'Europe/Berlin'), 'fsn1');
});

test('regions: the time zone as the desktop app reads it, older IANA names and all of South America', () => {
  // Electron 45 gives Intl's name: Europe/Kiev for Europe/Kyiv, America/Buenos_Aires for America/Argentina/Buenos_Aires.
  // Before, those missed the table: Ukraine counted as the middle of Europe, Argentina as the middle of the USA.
  assert.deepEqual(cc.whereOf('Europe/Kiev'), cc.whereOf('Europe/Kyiv'));
  assert.deepEqual(cc.whereOf('America/Buenos_Aires'), cc.whereOf('America/Argentina/Buenos_Aires'));
  assert.deepEqual(cc.whereOf('Asia/Calcutta'), cc.whereOf('Asia/Kolkata'));
  for (const tz of ['America/Cordoba', 'America/Mendoza', 'America/Argentina/Salta', 'America/Recife', 'America/Fortaleza', 'America/Manaus', 'America/La_Paz', 'America/Asuncion', 'America/Guayaquil', 'America/Montevideo', 'America/Coyhaique']) {
    assert.equal(cc.whereOf(tz)?.[0], 'sa', tz);
  }
  assert.equal(cc.whereOf('America/Bahia_Banderas')?.[0], 'na'); // Mexico, not Bahia in Brazil
  // Vultr-like regions: Buenos Aires gets Santiago, Recife São Paulo, Kyiv Warsaw (before: New Jersey, New Jersey, Frankfurt).
  const regions = [{ id: 'ewr', country: 'us' }, { id: 'fra', country: 'de' }, { id: 'waw', country: 'pl' }, { id: 'sao', country: 'br' }, { id: 'scl', country: 'cl' }];
  const sizes = [{ id: 's', vcpus: 4, memGb: 8, regions: regions.map((r) => r.id), price: 9 }];
  assert.equal(cc.pickRegion(regions, sizes, 'America/Buenos_Aires'), 'scl');
  assert.equal(cc.pickRegion(regions, sizes, 'America/Recife'), 'sao');
  assert.equal(cc.pickRegion(regions, sizes, 'Europe/Kiev'), 'waw');
  // A region in the person's own country comes first, by either name of the zone.
  const withKyiv = [...regions, { id: 'iev', country: 'ua' }];
  assert.equal(cc.pickRegion(withKyiv, [{ ...sizes[0], regions: withKyiv.map((r) => r.id) }], 'Europe/Kiev'), 'iev');
});

test('errors in plain words, never with the token', () => {
  const e = (p, s, b) => cc.plainError(p, s, b);
  assert.equal(e('hetzner', 401, { error: { code: 'unauthorized', message: 'unable to authenticate' } }).kind, 'token');
  assert.equal(e('hetzner', 403, { error: { code: 'forbidden', message: 'insufficient permissions' } }).kind, 'scope');
  assert.equal(e('hetzner', 403, { error: { code: 'resource_limit_exceeded', message: 'project limit exceeded' } }).kind, 'quota');
  assert.equal(e('hetzner', 412, { error: { code: 'resource_unavailable', message: 'server type cx33 not available' } }).kind, 'stock');
  assert.equal(e('hetzner', 422, { error: { code: 'placement_error', message: 'no capacity' } }).kind, 'stock');
  assert.equal(e('digitalocean', 422, { id: 'unprocessable_entity', message: 'You have reached the droplet limit for your account.' }).kind, 'quota');
  assert.equal(e('digitalocean', 422, { id: 'unprocessable_entity', message: 'Please add a payment method to your account.' }).kind, 'payment');
  assert.equal(e('linode', 400, { errors: [{ reason: 'Your account must be activated before you can use this endpoint' }] }).kind, 'payment');
  assert.equal(e('vultr', 429, { error: 'Rate limit reached' }).kind, 'rate');
  assert.equal(e('hostinger', 422, { message: 'The given data was invalid.', errors: { template_id: ['The selected template is invalid.'] } }).kind, 'other');
  const scope = e('digitalocean', 403, { id: 'forbidden', message: 'You are not authorized to perform this operation' });
  assert.equal(scope.kind, 'scope');
  assert.match(scope.message, /droplet:create/);
  assert.match(e('vultr', 500, {}).message, /Vultr answered with an error \(500\)/);
});

test('makeHttp: the token only in the header, errors as ProviderError', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url, opts });
    if (url.endsWith('/bad')) return new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'nope' } }), { status: 401 });
    return new Response(JSON.stringify({ ok: 1 }), { status: 200 });
  };
  const http = cc.makeHttp('hetzner', '  secret-token-1234  ', { fetchImpl });
  assert.deepEqual(await http('POST', '/servers', { a: 1 }), { ok: 1 });
  assert.equal(seen[0].url, 'https://api.hetzner.cloud/v1/servers');
  assert.equal(seen[0].opts.headers.authorization, 'Bearer secret-token-1234');
  assert.equal(seen[0].opts.redirect, 'error');
  assert.ok(!seen[0].opts.body.includes('secret'));
  await assert.rejects(http('GET', '/bad'), (err) => err instanceof cc.ProviderError && err.kind === 'token' && !err.message.includes('secret'));
  const down = cc.makeHttp('vultr', 't', { fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down('GET', '/x'), (err) => err.kind === 'network');
});

test('maskToken shows only the ends', () => {
  assert.equal(cc.maskToken('dop_v1_abcdefghijklmnop1234'), 'dop_••••••••1234');
  assert.equal(cc.maskToken('short'), '•••••');
  assert.ok(cc.randomPassword().length > 30);
});

// ---------- the providers ----------

test('Hetzner: catalog with per-location gross prices, create with user data, key reuse, next name', async () => {
  const { http, calls } = fake({
    'GET /locations?page=1&per_page=50': { locations: [{ name: 'fsn1', city: 'Falkenstein', country: 'DE' }, { name: 'ash', city: 'Ashburn, VA', country: 'US' }], meta: { pagination: { next_page: null } } },
    'GET /server_types?page=1&per_page=50': {
      server_types: [
        { name: 'cx33', cores: 4, memory: 8, disk: 80, architecture: 'x86', cpu_type: 'shared', locations: [{ name: 'fsn1', available: true }, { name: 'ash', available: false }], prices: [{ location: 'fsn1', price_monthly: { net: '7.1300', gross: '8.4900' } }, { location: 'ash', price_monthly: { net: '9', gross: '9' } }] },
        { name: 'cax21', cores: 4, memory: 8, disk: 80, architecture: 'arm', cpu_type: 'shared', locations: [{ name: 'fsn1' }], prices: [{ location: 'fsn1', price_monthly: { gross: '6.00' } }] },
        { name: 'cx23', cores: 2, memory: 4, disk: 40, architecture: 'x86', cpu_type: 'shared', locations: [{ name: 'fsn1' }, { name: 'ash' }], prices: [{ location: 'fsn1', price_monthly: { gross: '5.4900' } }, { location: 'ash', price_monthly: { gross: '6.4900' } }] },
      ],
      meta: { pagination: { next_page: null } },
    },
    'POST /ssh_keys': new cc.ProviderError('other', 'SSH key with the same fingerprint already exists', 409),
    [`GET /ssh_keys?fingerprint=${encodeURIComponent(KEY.md5)}`]: { ssh_keys: [{ id: 77 }] },
    'POST /servers': (body, all) => (all.filter((c) => c.path === '/servers').length === 1 ? new cc.ProviderError('other', 'server name is already used', 409) : { server: { id: 4711, public_net: { ipv4: { ip: '192.0.2.10' } } } }),
  });
  const cat = await cc.PROVIDERS.hetzner.catalog(http);
  assert.equal(cat.currency, 'EUR');
  assert.deepEqual(cat.sizes.map((s) => s.id), ['cx33', 'cx23']); // arm left out
  assert.equal(cc.pickSize(cat.sizes, 'fsn1', 'rec').id, 'cx33');
  assert.equal(cc.priceIn(cc.pickSize(cat.sizes, 'fsn1', 'rec'), 'fsn1'), 8.49);
  assert.equal(cc.pickSize(cat.sizes, 'ash', 'rec'), null); // not available there
  const r = await cc.createServer({ provider: 'hetzner', http, region: 'fsn1', size: 'cx33', userData: '#cloud-config\n', key: KEY });
  assert.deepEqual(r, { provider: 'hetzner', id: '4711', name: 'taskdesk-2', ip: '192.0.2.10', consoleUrl: 'https://console.hetzner.com/projects' });
  const create = calls.filter((c) => c.path === '/servers').at(-1).body;
  assert.equal(create.image, 'ubuntu-24.04');
  assert.equal(create.user_data, '#cloud-config\n');
  assert.deepEqual(create.ssh_keys, [77]);
  assert.equal(create.location, 'fsn1');
});

test('DigitalOcean: Basic sizes, plain user data, IP polled, key by fingerprint', async () => {
  let polls = 0;
  const { http, calls } = fake({
    'GET /regions?per_page=200': { regions: [{ slug: 'fra1', name: 'Frankfurt 1', available: true }, { slug: 'nyc3', name: 'New York 3', available: true }, { slug: 'old1', name: 'Old', available: false }] },
    'GET /sizes?per_page=200': { sizes: [{ slug: 's-4vcpu-8gb', vcpus: 4, memory: 8192, disk: 160, price_monthly: 48, regions: ['fra1', 'nyc3'], available: true }, { slug: 's-4vcpu-8gb-amd', vcpus: 4, memory: 8192, disk: 160, price_monthly: 56, regions: ['fra1'], available: true }, { slug: 's-2vcpu-4gb', vcpus: 2, memory: 4096, disk: 80, price_monthly: 24, regions: ['fra1'], available: true }] },
    'POST /account/keys': new cc.ProviderError('other', 'SSH Key is already in use on your account', 422),
    [`GET /account/keys/${encodeURIComponent(KEY.md5)}`]: { ssh_key: { id: 512 } },
    'POST /droplets': { droplet: { id: 99 } },
    'GET /droplets/99': () => (++polls < 2 ? { droplet: { status: 'new', networks: { v4: [] } } } : { droplet: { status: 'active', networks: { v4: [{ type: 'private', ip_address: '10.0.0.2' }, { type: 'public', ip_address: '192.0.2.20' }] } } }),
  });
  const cat = await cc.PROVIDERS.digitalocean.catalog(http);
  assert.deepEqual(cat.regions.map((r) => [r.id, r.country]), [['fra1', 'de'], ['nyc3', 'us']]);
  assert.equal(cc.pickRegion(cat.regions, cat.sizes, 'Europe/Berlin'), 'fra1');
  assert.equal(cc.pickSize(cat.sizes, 'fra1', 'rec').id, 's-4vcpu-8gb');
  const steps = [];
  const r = await cc.createServer({ provider: 'digitalocean', http, region: 'fra1', size: 's-4vcpu-8gb', userData: 'UD', key: KEY, onStep: (key, vars) => steps.push(cc.fill(key, vars)), wait: async () => {} });
  assert.equal(r.ip, '192.0.2.20');
  assert.equal(r.consoleUrl, 'https://cloud.digitalocean.com/droplets/99');
  const body = calls.find((c) => c.path === '/droplets').body;
  assert.equal(body.name, 'taskdesk');
  assert.equal(body.image, 'ubuntu-24-04-x64');
  assert.equal(body.user_data, 'UD');
  assert.deepEqual(body.ssh_keys, [512]);
  assert.deepEqual(steps, ['Adding your SSH key', 'Creating the server at DigitalOcean', 'Waiting for its IP address', 'Waiting for its IP address']);
});

test('Vultr: vc2 plans with location prices, base64 user data, Ubuntu 24.04 by name, no key', async () => {
  const { http, calls } = fake({
    'GET /regions?per_page=500': { regions: [{ id: 'fra', city: 'Frankfurt', country: 'DE' }, { id: 'sao', city: 'São Paulo', country: 'BR' }] },
    'GET /plans?type=vc2&per_page=500': { plans: [{ id: 'vc2-4c-8gb', vcpu_count: 4, ram: 8192, disk: 160, monthly_cost: 40, locations: ['fra', 'sao'], location_cost: { sao: 48 } }, { id: 'vc2-2c-4gb', vcpu_count: 2, ram: 4096, disk: 80, monthly_cost: 20, locations: ['fra'] }] },
    'GET /os?per_page=500': { os: [{ id: 1743, name: 'Ubuntu 22.04 LTS x64' }, { id: 2284, name: 'Ubuntu 24.04 LTS x64' }] },
    'POST /instances': { instance: { id: 'uuid-1', main_ip: '0.0.0.0' } },
    'GET /instances/uuid-1': { instance: { status: 'pending', main_ip: '192.0.2.30' } },
  });
  const cat = await cc.PROVIDERS.vultr.catalog(http);
  assert.equal(cc.priceIn(cc.pickSize(cat.sizes, 'sao', 'rec'), 'sao'), 48);
  assert.equal(cc.priceIn(cc.pickSize(cat.sizes, 'fra', 'rec'), 'fra'), 40);
  const r = await cc.createServer({ provider: 'vultr', http, region: 'fra', size: 'vc2-4c-8gb', userData: '#!/bin/bash\necho hi\n', key: null, wait: async () => {} });
  assert.equal(r.ip, '192.0.2.30');
  const body = calls.find((c) => c.path === '/instances').body;
  assert.equal(body.os_id, 2284);
  assert.equal(Buffer.from(body.user_data, 'base64').toString(), '#!/bin/bash\necho hi\n');
  assert.equal(body.label, 'taskdesk');
  assert.equal(body.sshkey_id, undefined);
  assert.equal(calls.some((c) => c.path.startsWith('/ssh-keys')), false);
});

test('Linode: only regions with Metadata, region prices, root_pass made here, key as authorized_keys', async () => {
  const { http, calls } = fake({
    'GET /regions?page_size=500': { data: [{ id: 'de-fra-2', label: 'Frankfurt 2, DE', country: 'de', capabilities: ['Linodes', 'Metadata'], status: 'ok' }, { id: 'eu-central', label: 'Frankfurt, DE', country: 'de', capabilities: ['Linodes'], status: 'ok' }, { id: 'br-gru', label: 'Sao Paulo, BR', country: 'br', capabilities: ['Metadata'], status: 'ok' }] },
    'GET /linode/types?page_size=500': { data: [{ id: 'g6-standard-4', class: 'standard', vcpus: 4, memory: 8192, disk: 163840, price: { monthly: 48 }, region_prices: [{ id: 'br-gru', monthly: 67.2 }] }, { id: 'g6-dedicated-4', class: 'dedicated', vcpus: 4, memory: 8192, disk: 163840, price: { monthly: 72 } }] },
    'POST /linode/instances': { id: 123, ipv4: ['192.0.2.40'] },
  });
  const cat = await cc.PROVIDERS.linode.catalog(http);
  assert.deepEqual(cat.regions.map((r) => r.id), ['de-fra-2', 'br-gru']);
  assert.equal(cc.pickSize(cat.sizes, 'de-fra-2', 'rec').id, 'g6-standard-4');
  assert.equal(cc.priceIn(cc.pickSize(cat.sizes, 'br-gru', 'rec'), 'br-gru'), 67.2);
  const r = await cc.createServer({ provider: 'linode', http, region: 'de-fra-2', size: 'g6-standard-4', userData: 'UD', key: KEY });
  assert.equal(r.id, '123');
  assert.equal(r.consoleUrl, 'https://cloud.linode.com/linodes/123');
  const body = calls.find((c) => c.path === '/linode/instances').body;
  assert.equal(body.image, 'linode/ubuntu24.04');
  assert.equal(Buffer.from(body.metadata.user_data, 'base64').toString(), 'UD');
  assert.deepEqual(body.authorized_keys, [KEY.publicKey]);
  assert.ok(body.root_pass.length >= 7 && body.root_pass.length <= 128);
});

test('Hostinger: only VPS waiting for setup, no purchase, the script removed after a failed setup', async () => {
  const routes = {
    'GET /api/vps/v1/virtual-machines': [{ id: 1, hostname: 'srv1.example.com', state: 'running', plan: 'KVM 2' }, { id: 2, hostname: 'srv2.example.com', state: 'initial', plan: 'KVM 4', cpus: 4, memory: 16384, disk: 204800, data_center_id: 17, ipv4: [{ address: '192.0.2.50' }] }],
    'GET /api/vps/v1/templates': [{ id: 1001, name: 'Ubuntu 24.04 with CUDA' }, { id: 1002, name: 'Ubuntu 24.04 LTS' }, { id: 1003, name: 'Ubuntu 24.04 with cPanel' }],
    'POST /api/vps/v1/post-install-scripts': { id: 555, name: 'Taskdesk setup' },
    'POST /api/vps/v1/virtual-machines/2/setup': { id: 2 },
    'DELETE /api/vps/v1/post-install-scripts/555': { message: 'Request accepted' },
  };
  const { http, calls } = fake(routes);
  const list = await cc.PROVIDERS.hostinger.waiting(http);
  assert.deepEqual(list.map((v) => [v.id, v.memGb, v.ip]), [['2', 16, '192.0.2.50']]);
  const r = await cc.createServer({ provider: 'hostinger', http, vps: list[0], userData: '#!/bin/bash\nUD\n', key: KEY });
  assert.deepEqual(r, { provider: 'hostinger', id: '2', name: 'taskdesk', ip: '192.0.2.50', consoleUrl: 'https://hpanel.hostinger.com/vps/2/overview', scriptId: '555' });
  const setup = calls.find((c) => c.path.endsWith('/setup')).body;
  assert.deepEqual(setup, { template_id: 1002, data_center_id: 17, post_install_script_id: 555, hostname: 'taskdesk', install_monarx: false, enable_backups: false, ssh_keys: [KEY.publicKey] });
  assert.equal(calls.find((c) => c.method === 'POST' && c.path === '/api/vps/v1/post-install-scripts').body.content, '#!/bin/bash\nUD\n');
  assert.equal(calls.some((c) => c.method === 'POST' && c.path === '/api/vps/v1/virtual-machines'), false); // never a purchase
  await cc.PROVIDERS.hostinger.dropScript(http, '555');
  // A setup that fails removes the script (it holds the setup token).
  const bad = fake({ ...routes, 'POST /api/vps/v1/virtual-machines/2/setup': new cc.ProviderError('other', 'x', 422) });
  await assert.rejects(cc.createServer({ provider: 'hostinger', http: bad.http, vps: list[0], userData: 'UD' }));
  assert.ok(bad.calls.some((c) => c.method === 'DELETE' && c.path === '/api/vps/v1/post-install-scripts/555'));
});

test('a bad token stops the IP polling at once', async () => {
  const { http } = fake({
    'POST /droplets': { droplet: { id: 5 } },
    'GET /droplets/5': new cc.ProviderError('token', 'no', 401),
  });
  await assert.rejects(cc.createServer({ provider: 'digitalocean', http, region: 'fra1', size: 's', userData: 'u', wait: async () => {} }), (e) => e.kind === 'token');
});

test('every create carries the request id, and find takes back only the server of that request', async () => {
  const id = 'ab12cd34ef567890';
  const tag = `taskdesk-req-${id}`;
  assert.equal(cc.requestTag(id), tag);
  assert.ok(cc.validRequestId(cc.newRequestId()));
  assert.ok(!cc.validRequestId('../x'));
  const cases = {
    hetzner: { create: { 'POST /servers': { server: { id: 1, public_net: { ipv4: { ip: '192.0.2.1' } } } } }, mark: (b) => b.labels['taskdesk-request'] === id, list: { servers: [{ id: 9, name: 'other', labels: { 'taskdesk-request': 'ffffffffffffffff' } }, { id: 1, name: 'taskdesk', labels: { 'taskdesk-request': id }, public_net: { ipv4: { ip: '192.0.2.1' } } }] } },
    digitalocean: { create: { 'POST /tags': { tag: { name: tag } }, 'POST /droplets': { droplet: { id: 2 } } }, mark: (b) => b.tags[0] === tag, list: { droplets: [{ id: 2, name: 'taskdesk', tags: [tag], networks: { v4: [{ type: 'public', ip_address: '192.0.2.2' }] } }] } },
    vultr: { create: { 'GET /os': { os: [{ id: 2284, name: 'Ubuntu 24.04 LTS x64' }] }, 'POST /instances': { instance: { id: 'v-3', main_ip: '192.0.2.3' } } }, mark: (b) => b.tags[0] === tag, list: { instances: [{ id: 'v-x', label: 'x', tags: [] }, { id: 'v-3', label: 'taskdesk', tags: [tag], main_ip: '192.0.2.3' }] } },
    linode: { create: { 'POST /linode/instances': { id: 4, ipv4: ['192.0.2.4'] } }, mark: (b) => b.tags[0] === tag, list: { data: [{ id: 4, label: 'taskdesk', tags: [tag], ipv4: ['192.0.2.4'] }] } },
  };
  for (const [provider, c] of Object.entries(cases)) {
    let posted = null;
    const http = async (method, p, body) => {
      if (method === 'POST') posted = body;
      const key = `${method} ${p.split('?')[0]}`;
      if (c.create[key]) return c.create[key];
      if (method === 'GET') return c.list;
      throw new Error(`no route ${key}`);
    };
    const made = await cc.createServer({ provider, http, region: 'r', size: 's', userData: 'UD', requestId: id, wait: async () => {} });
    assert.ok(c.mark(posted), `${provider}: the create call is marked`);
    const found = await cc.PROVIDERS[provider].find(http, { requestId: id });
    assert.equal(found.id, made.id, `${provider}: find returns the same server`);
    const none = await cc.PROVIDERS[provider].find(http, { requestId: 'ffffffffffffffee' });
    assert.equal(none, null, `${provider}: never another request's server`);
  }
});

test('Hostinger: a retry of a VPS already being set up takes it and its script, a refused setup removes the script', async () => {
  const id = 'ab12cd34ef567890';
  const calls = [];
  let state = 'installing';
  const http = async (method, p, body) => {
    calls.push({ method, path: p, body });
    if (p === '/api/vps/v1/virtual-machines/2') return { state, ipv4: [{ address: '192.0.2.50' }] };
    if (method === 'GET' && p === '/api/vps/v1/post-install-scripts') return { data: [{ id: 555, name: `Taskdesk setup ${id}`, content: 'UD' }] };
    if (p === '/api/vps/v1/templates') return [{ id: 7, name: 'Ubuntu 24.04' }];
    if (method === 'POST' && p.endsWith('/setup')) throw new cc.ProviderError('other', 'refused', 422);
    if (method === 'DELETE') return {};
    throw new Error(`no route ${method} ${p}`);
  };
  const vps = { id: '2', hostname: 'srv', ip: '192.0.2.50', dataCenter: 9 };
  const r = await cc.createServer({ provider: 'hostinger', http, vps, userData: 'UD', requestId: id, retry: true, wait: async () => {} });
  assert.equal(r.id, '2');
  assert.equal(r.scriptId, '555');
  assert.ok(!calls.some((c) => c.method === 'POST'), 'no second setup');
  // Still "initial": the retry sets it up with the script of the first try (same content, no second script), and a sure refusal removes it.
  state = 'initial';
  calls.length = 0;
  await assert.rejects(cc.createServer({ provider: 'hostinger', http, vps, userData: 'UD', requestId: id, retry: true, wait: async () => {} }));
  assert.ok(!calls.some((c) => c.method === 'POST' && c.path === '/api/vps/v1/post-install-scripts'));
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/api/vps/v1/post-install-scripts/555'));
});

test('Hostinger: a retry replaces a stale post-install script with the fresh userData', async () => {
  const id = 'ab12cd34ef567890';
  const vps = { id: '2', hostname: 'srv', ip: '192.0.2.50', dataCenter: 9 };
  const calls = [];
  const http = async (method, p, body) => {
    calls.push({ method, path: p, body });
    if (p === '/api/vps/v1/virtual-machines/2') return { state: 'initial', ipv4: [{ address: '192.0.2.50' }] };
    if (method === 'GET' && p === '/api/vps/v1/post-install-scripts') return { data: [{ id: 555, name: `Taskdesk setup ${id}`, content: 'OLD_UD' }] };
    if (method === 'DELETE') return {};
    if (method === 'POST' && p === '/api/vps/v1/post-install-scripts') return { id: 556, ...body };
    if (p === '/api/vps/v1/templates') return [{ id: 7, name: 'Ubuntu 24.04' }];
    if (method === 'POST' && p.endsWith('/setup')) return { id: 2 };
    throw new Error(`no route ${method} ${p}`);
  };
  const r = await cc.createServer({ provider: 'hostinger', http, vps, userData: 'NEW_UD', requestId: id, retry: true, wait: async () => {} });
  assert.equal(r.scriptId, '556');
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/api/vps/v1/post-install-scripts/555'), 'stale script removed');
  assert.deepEqual(calls.find((c) => c.method === 'POST' && c.path === '/api/vps/v1/post-install-scripts').body, { name: `Taskdesk setup ${id}`, content: 'NEW_UD' });
  assert.equal(calls.find((c) => c.method === 'POST' && c.path.endsWith('/setup')).body.post_install_script_id, 556);
});

test('lookup gaps: Akamai reads every page, Hostinger never takes a VPS without this request’s script, DigitalOcean stops without tag:create', async () => {
  const id = 'ab12cd34ef567890';
  const tag = `taskdesk-req-${id}`;
  // Akamai: the server is on page 2.
  const seen = [];
  const linodeHttp = async (method, p) => {
    seen.push(p);
    const page = Number(/page=(\d+)/.exec(p)[1]);
    return page === 1 ? { pages: 2, data: [{ id: 1, tags: [] }] } : { pages: 2, data: [{ id: 2, label: 'taskdesk', tags: [tag], ipv4: ['192.0.2.2'] }] };
  };
  assert.equal((await cc.PROVIDERS.linode.find(linodeHttp, { requestId: id })).id, '2');
  assert.equal(seen.length, 2);
  // Hostinger: a VPS set up by something else (no script of this request) is not ours.
  const hHttp = async (method, p) => {
    if (p === '/api/vps/v1/post-install-scripts') return { data: [{ id: 9, name: 'Taskdesk setup ffffffffffffffff' }] };
    if (p.startsWith('/api/vps/v1/virtual-machines/')) return { state: 'running', ipv4: [{ address: '192.0.2.50' }] };
    throw new Error(p);
  };
  assert.equal(await cc.PROVIDERS.hostinger.find(hHttp, { requestId: id, vps: { id: '2' } }), null);
  // DigitalOcean: a token that may not create the tag never gets to the droplet.
  const calls = [];
  const doHttp = async (method, p) => {
    calls.push(`${method} ${p}`);
    if (p === '/tags') throw new cc.ProviderError('scope', 'no', 403);
    throw new Error(p);
  };
  await assert.rejects(cc.createServer({ provider: 'digitalocean', http: doHttp, region: 'fra1', size: 's', userData: 'UD', requestId: id, wait: async () => {} }), /tag:create/);
  assert.deepEqual(calls, ['POST /tags']);
});

test('a known server id: checked directly, never created; a 404 is "gone", a refused token stays a token error', async () => {
  const id = 'ab12cd34ef567890';
  const posts = [];
  const mk = (answer) => async (method, p) => {
    if (method === 'POST') posts.push(p);
    if (p === '/droplets/77') return answer();
    throw new Error(p);
  };
  const ok = await cc.createServer({ provider: 'digitalocean', http: mk(() => ({ droplet: { status: 'active', networks: { v4: [{ type: 'public', ip_address: '192.0.2.7' }] } } })), region: 'r', size: 's', userData: 'UD', requestId: id, retry: true, knownId: '77', wait: async () => {} });
  assert.equal(ok.id, '77');
  assert.equal(ok.ip, '192.0.2.7');
  await assert.rejects(cc.createServer({ provider: 'digitalocean', http: mk(() => { throw new cc.ProviderError('other', 'not found', 404); }), region: 'r', size: 's', userData: 'UD', requestId: id, retry: true, knownId: '77', wait: async () => {} }), (e) => e.kind === 'gone');
  await assert.rejects(cc.createServer({ provider: 'digitalocean', http: mk(() => { throw new cc.ProviderError('token', 'bad', 401); }), region: 'r', size: 's', userData: 'UD', requestId: id, retry: true, knownId: '77', wait: async () => {} }), (e) => e.kind === 'token');
  assert.deepEqual(posts, []);
});

test('provider errors carry their key with {placeholders} and the values, each variant a whole sentence', () => {
  const e = cc.plainError('hetzner', 403, { error: { code: 'forbidden', message: 'insufficient permissions' } });
  assert.equal(e.kind, 'scope');
  assert.equal(e.key, 'This API token may only read. Make a new one with write access ({scopes}). {provider} said: “{message}”');
  assert.equal(e.message, cc.fill(e.key, e.vars));
  assert.equal(e.vars.provider, 'Hetzner');
  assert.equal(e.vars.message, 'insufficient permissions');
  const o = cc.plainError('vultr', 500, {});
  assert.equal(o.key, '{provider} answered with an error ({status}).');
  assert.equal(o.message, 'Vultr answered with an error (500).');
  const t = cc.plainError('vultr', 401, {});
  assert.match(t.key, /^\{provider\} did not accept this API token\..* At Vultr, also allow/);
  // A value is never read as a placeholder again.
  assert.equal(cc.fill('{a} and {b}', { a: '{b}', b: 'x' }), '{b} and x');
  assert.equal(cc.fill('{missing}', {}), '{missing}');
});

test('a phone reads its own words: Vultr wants Any IPv4 there (a phone changes its IP address), never "this computer"', async () => {
  const phone = cc.factsOf('vultr', 'phone');
  assert.match(phone.tokenHelp, /Any IPv4/);
  assert.doesNotMatch(phone.tokenHelp + phone.scopes, /computer/);
  assert.match(cc.factsOf('vultr').tokenHelp, /this computer’s IP address/, 'the desktop app keeps its words');
  assert.equal(cc.factsOf('hetzner', 'phone'), cc.PROVIDERS.hetzner, 'a provider without phone words reads the same');
  const refused = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid API key' } }), text: async () => '' });
  const onPhone = await cc.makeHttp('vultr', 'k', { fetchImpl: refused, device: 'phone' })('GET', '/regions').catch((e) => e);
  assert.match(onPhone.key, /allow Any IPv4 .*a phone’s IP address/);
  const onComputer = await cc.makeHttp('vultr', 'k', { fetchImpl: refused })('GET', '/regions').catch((e) => e);
  assert.match(onComputer.key, /this computer’s IP address/);
  const offline = async () => { throw new TypeError('fetch failed'); };
  const away = await cc.makeHttp('vultr', 'k', { fetchImpl: offline, device: 'phone' })('GET', '/regions').catch((e) => e);
  assert.match(away.key, /from this phone/);
});
