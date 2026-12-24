import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';
import { makeCkanRequest, validateServerUrl, CkanApiError, CkanNotApiError, describeNonCkanBody, CkanTransportError, SsrfGuardError, formatCkanError, isBlockedIp, createSsrfSafeLookup, assertHttpAllowlistConfigured, assertHostnameResolvesSafe, getSafeDispatcher, __setDnsResolverForTests, isAnubisChallenge } from '../../src/utils/http';
import { __resetCacheForTests } from '../../src/utils/cache';
import { summarizeToolError } from '../../src/utils/error-telemetry.js';
import { getRateLimiter, __resetRateLimiterForTests } from '../../src/utils/rate-limiter';
import successResponse from '../fixtures/responses/status-success.json';

vi.mock('axios');

describe('validateServerUrl', () => {
  it('allows valid http URL', () => {
    expect(() => validateServerUrl('http://demo.ckan.org')).not.toThrow();
  });

  it('allows valid https URL', () => {
    expect(() => validateServerUrl('https://dati.gov.it')).not.toThrow();
  });

  it('blocks non-http/s protocol (file://)', () => {
    expect(() => validateServerUrl('file:///etc/passwd')).toThrow('Disallowed protocol');
  });

  it('blocks non-http/s protocol (ftp://)', () => {
    expect(() => validateServerUrl('ftp://example.com')).toThrow('Disallowed protocol');
  });

  it('refuses blocked literals as SsrfGuardError', () => {
    expect(() => validateServerUrl('http://169.254.169.254/')).toThrow(SsrfGuardError);
    expect(() => validateServerUrl('http://[::1]/')).toThrow(SsrfGuardError);
  });

  it('blocks localhost', () => {
    expect(() => validateServerUrl('http://localhost/api')).toThrow('not allowed');
  });

  it('blocks loopback 127.0.0.1', () => {
    expect(() => validateServerUrl('http://127.0.0.1')).toThrow('private/internal');
  });

  it('blocks loopback 127.x.x.x range', () => {
    expect(() => validateServerUrl('http://127.0.0.2')).toThrow('private/internal');
  });

  it('blocks AWS metadata 169.254.169.254', () => {
    expect(() => validateServerUrl('http://169.254.169.254/latest/meta-data/')).toThrow('private/internal');
  });

  it('blocks private class A (10.x.x.x)', () => {
    expect(() => validateServerUrl('http://10.0.0.1')).toThrow('private/internal');
  });

  it('blocks private class B (172.16.x.x)', () => {
    expect(() => validateServerUrl('http://172.16.0.1')).toThrow('private/internal');
  });

  it('blocks private class C (192.168.x.x)', () => {
    expect(() => validateServerUrl('http://192.168.1.1')).toThrow('private/internal');
  });

  it('blocks IPv6 loopback ::1', () => {
    expect(() => validateServerUrl('http://[::1]')).toThrow('private/internal');
  });

  it('blocks IPv6 unique local fc00::', () => {
    expect(() => validateServerUrl('http://[fc00::1]')).toThrow('private/internal');
  });

  it('blocks IPv6 link-local fe80::', () => {
    expect(() => validateServerUrl('http://[fe80::1]')).toThrow('private/internal');
  });

  it('blocks ip6-localhost (SSRF bypass via /etc/hosts alias)', () => {
    expect(() => validateServerUrl('http://ip6-localhost:8080/api')).toThrow('not allowed');
  });

  it('blocks ip6-loopback (SSRF bypass via /etc/hosts alias)', () => {
    expect(() => validateServerUrl('http://ip6-loopback/api')).toThrow('not allowed');
  });

  it('throws on invalid URL', () => {
    expect(() => validateServerUrl('not-a-url')).toThrow('Invalid URL');
  });

  it('blocks internal IPs in non-dotted encodings (URL normalizes them) — GHSA-8hxx', () => {
    // WHATWG URL normalizes integer/hex/octal/short IPv4 to dotted-decimal.
    for (const u of [
      'http://2130706433/',       // 127.0.0.1 as integer
      'http://0x7f000001/',       // 127.0.0.1 as hex
      'http://0177.0.0.1/',       // 127.x octal first octet
      'http://127.1/',            // short form
      'http://2852039166/',       // 169.254.169.254 as integer
    ]) {
      expect(() => validateServerUrl(u), u).toThrow('private/internal');
    }
  });
});

describe('isBlockedIp', () => {
  it('blocks IPv4 loopback / private / special ranges', () => {
    for (const ip of ['127.0.0.1', '127.0.0.2', '10.0.0.1', '172.16.0.1', '172.31.255.255',
                       '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '255.255.255.255']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('allows public IPv4', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.0.1', '172.32.0.1', '100.63.0.1']) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('blocks IPv6 loopback / unique-local / link-local / mapped', () => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('allows public IPv6', () => {
    expect(isBlockedIp('2606:4700:4700::1111')).toBe(false);
  });

  // GHSA-x32r-mh7g-q2rf: IPv6 ranges that embed an IPv4 address reached internal
  // hosts because the classifier only prefix-matched a handful of spellings.
  it('blocks IPv6 ranges embedding IPv4 (NAT64 / 6to4 / IPv4-compatible)', () => {
    for (const ip of [
      '64:ff9b::a9fe:a9fe',    // NAT64 well-known -> 169.254.169.254 (cloud metadata)
      '64:ff9b::a00:1',        // NAT64 -> 10.0.0.1
      '64:ff9b:1::a9fe:a9fe',  // NAT64 local-use -> metadata
      '2002:7f00:1::',         // 6to4 -> 127.0.0.1
      '2002:c0a8:101::',       // 6to4 -> 192.168.1.1
      '::127.0.0.1',           // IPv4-compatible loopback
      '::192.168.1.1',         // IPv4-compatible private
      '::a9fe:a9fe',           // IPv4-compatible metadata
      '2001::1'                // Teredo (hardening, not part of the bypass)
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('classifies on parsed words, not on how the address is spelled', () => {
    for (const ip of ['0064:ff9b::a9fe:a9fe', '64:FF9B:0:0:0:0:A9FE:A9FE',
                      '64:ff9b:0000:0000:0000:0000:a9fe:a9fe', '0:0:0:0:0:0:a9fe:a9fe']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    // public addresses survive the same spellings
    expect(isBlockedIp('2606:4700:4700:0000:0000:0000:0000:1111')).toBe(false);
  });

  it('fails CLOSED on an unparseable IPv6 literal', () => {
    for (const ip of ['::ffff::1', '1:2:3:4:5:6:7:8:9', 'fe80::gggg', '64:ff9b::1.2.3.999']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('blocks the IPv4 benchmarking range 198.18.0.0/15', () => {
    expect(isBlockedIp('198.18.0.1')).toBe(true);
    expect(isBlockedIp('198.19.255.255')).toBe(true);
    expect(isBlockedIp('198.17.0.1')).toBe(false);
    expect(isBlockedIp('198.20.0.1')).toBe(false);
  });

  it("blocks multicast, reserved and site-local ranges", () => {
    for (const ip of ["224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255", "ff00::1", "ff02::1", "fec0::1", "feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
    expect(isBlockedIp("223.255.255.254")).toBe(false);
  });
});

describe('GHSA-x32r-mh7g-q2rf bypass chain', () => {
  afterEach(() => __setDnsResolverForTests(null));

  it('literal guard rejects an IPv6 literal embedding cloud metadata', () => {
    expect(() => validateServerUrl('http://[64:ff9b::a9fe:a9fe]/')).toThrow('private/internal');
    expect(() => validateServerUrl('http://[2002:c0a8:101::]/api/3')).toThrow('private/internal');
  });

  it('DNS guard rejects a hostname whose AAAA record is a NAT64 metadata address', async () => {
    __setDnsResolverForTests(async () => [{ address: '64:ff9b::a9fe:a9fe', family: 6 }]);
    await expect(assertHostnameResolvesSafe('nat64.evil')).rejects.toThrow('private/internal');
  });

  it('connection-time lookup rejects the same AAAA record', async () => {
    const lookup = createSsrfSafeLookup({
      lookup: (_h: string, _o: any, cb: any) => cb(null, [{ address: '64:ff9b::a9fe:a9fe', family: 6 }])
    } as any);
    await expect(new Promise((resolve, reject) =>
      lookup('nat64.evil', {}, (err: any, addr: any) => err ? reject(err) : resolve(addr))))
      .rejects.toThrow('private/internal');
  });
});

describe('assertHostnameResolvesSafe', () => {
  afterEach(() => __setDnsResolverForTests(null));

  it('throws SsrfGuardError (never a transport hint) when a hostname resolves to an internal IP', async () => {
    __setDnsResolverForTests(async () => [{ address: '169.254.169.254', family: 4 }]);
    await expect(assertHostnameResolvesSafe('metadata.evil')).rejects.toBeInstanceOf(SsrfGuardError);
  });

  it('passes for a hostname resolving to a public IP', async () => {
    __setDnsResolverForTests(async () => [{ address: '93.184.216.34', family: 4 }]);
    await expect(assertHostnameResolvesSafe('example.com')).resolves.toBeUndefined();
  });

  it('throws when a hostname resolves to an internal IP', async () => {
    __setDnsResolverForTests(async () => [{ address: '169.254.169.254', family: 4 }]);
    await expect(assertHostnameResolvesSafe('metadata.evil')).rejects.toThrow('private/internal');
  });

  it('fails CLOSED when DNS resolution errors (does not proceed)', async () => {
    __setDnsResolverForTests(async () => { throw new Error('ENOTFOUND'); });
    await expect(assertHostnameResolvesSafe('unresolvable.example')).rejects.toThrow('failing closed');
  });
});

describe('createSsrfSafeLookup', () => {
  const fakeDns = (addresses: { address: string; family?: number }[]) => ({
    lookup: (_h: string, _o: any, cb: any) => cb(null, addresses)
  });

  it('passes through when all resolved addresses are public', async () => {
    const lookup = createSsrfSafeLookup(fakeDns([{ address: '93.184.216.34', family: 4 }]));
    const result = await new Promise<any>((resolve, reject) =>
      lookup('example.com', {}, (err: any, addr: any, fam: any) => err ? reject(err) : resolve({ addr, fam })));
    expect(result.addr).toBe('93.184.216.34');
  });

  it('rejects when the hostname resolves to an internal IP (DNS-name bypass)', async () => {
    const lookup = createSsrfSafeLookup(fakeDns([{ address: '127.0.0.1', family: 4 }]));
    await expect(new Promise((resolve, reject) =>
      lookup('evil.lvh.me', {}, (err: any, addr: any) => err ? reject(err) : resolve(addr))))
      .rejects.toThrow('private/internal');
  });

  it('rejects when ANY resolved address is internal (rebinding multi-record)', async () => {
    const lookup = createSsrfSafeLookup(fakeDns([{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }]));
    await expect(new Promise((resolve, reject) =>
      lookup('mixed.example', {}, (err: any, addr: any) => err ? reject(err) : resolve(addr))))
      .rejects.toThrow('private/internal');
  });
});

type LookupOptions = { all?: boolean; family?: number };
type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  addresses: { address: string; family: number }[]
) => void;

describe('getSafeDispatcher', () => {
  it('returns a memoized undici dispatcher on Node', async () => {
    const dispatcher: any = await getSafeDispatcher();
    expect(dispatcher).toBeTruthy();
    expect(typeof dispatcher.dispatch).toBe('function');
    expect(await getSafeDispatcher()).toBe(dispatcher);
  });

  // A listener on loopback plus a DNS module we control: if a request ever reaches
  // `hits`, the guard let a connection through to an internal address.
  const withLoopbackListener = async (
    run: (port: number, hits: () => number) => Promise<void>
  ) => {
    const http = await import('node:http');
    let hits = 0;
    const server = http.createServer((_req, res) => { hits++; res.end('reached'); });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    try {
      await run(port, () => hits);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  };

  const scriptedDns = (answers: string[]) => {
    let calls = 0;
    return {
      calls: () => calls,
      lookup: (_hostname: string, options: LookupOptions | undefined, callback: LookupCallback) => {
        const address = answers[Math.min(calls, answers.length - 1)];
        calls++;
        callback(null, [{ address, family: 4 }]);
      }
    };
  };

  it('rejects a fetch whose hostname resolves to loopback, with a live listener there', async () => {
    const { Agent } = await import('undici');
    await withLoopbackListener(async (port, hits) => {
      const dns = scriptedDns(['127.0.0.1']);
      const dispatcher = new Agent({ connect: { lookup: createSsrfSafeLookup(dns) } });
      try {
        await expect(
          fetch(`http://loopback.example:${port}/`, { dispatcher } as unknown as RequestInit)
        ).rejects.toThrow();
        expect(hits()).toBe(0);
      } finally {
        await dispatcher.close();
      }
    });
  });

  it('pins the connection to the first resolution, so rebinding cannot swap in loopback', async () => {
    const { Agent } = await import('undici');
    await withLoopbackListener(async (port, hits) => {
      // First answer is public (192.0.2.1, TEST-NET-1: allowed but unroutable), every
      // later answer is the loopback the listener sits on. A second resolution would
      // land on the listener; pinning means there is no second resolution.
      const dns = scriptedDns(['192.0.2.1', '127.0.0.1']);
      const dispatcher = new Agent({
        connect: { lookup: createSsrfSafeLookup(dns), timeout: 500 }
      });
      try {
        await expect(
          fetch(`http://rebind.example:${port}/`, {
            dispatcher,
            signal: AbortSignal.timeout(3000)
          } as unknown as RequestInit)
        ).rejects.toThrow();
        expect(dns.calls()).toBe(1);
        expect(hits()).toBe(0);
      } finally {
        await dispatcher.close();
      }
    });
  });
});

describe('assertHttpAllowlistConfigured', () => {
  const origAllowed = process.env.CKAN_ALLOWED_DOMAINS;
  const origAllowAll = process.env.CKAN_HTTP_ALLOW_ALL;

  afterEach(() => {
    if (origAllowed === undefined) delete process.env.CKAN_ALLOWED_DOMAINS; else process.env.CKAN_ALLOWED_DOMAINS = origAllowed;
    if (origAllowAll === undefined) delete process.env.CKAN_HTTP_ALLOW_ALL; else process.env.CKAN_HTTP_ALLOW_ALL = origAllowAll;
  });

  it('throws when no allowlist and no opt-out', () => {
    delete process.env.CKAN_ALLOWED_DOMAINS;
    delete process.env.CKAN_HTTP_ALLOW_ALL;
    expect(() => assertHttpAllowlistConfigured()).toThrow('Refusing to start HTTP transport');
  });

  it('passes when allowlist is set', () => {
    process.env.CKAN_ALLOWED_DOMAINS = 'www.dati.gov.it';
    delete process.env.CKAN_HTTP_ALLOW_ALL;
    expect(() => assertHttpAllowlistConfigured()).not.toThrow();
  });

  it('passes (with warning) when explicit opt-out is set', () => {
    delete process.env.CKAN_ALLOWED_DOMAINS;
    process.env.CKAN_HTTP_ALLOW_ALL = 'true';
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => assertHttpAllowlistConfigured()).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('makeCkanRequest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Restore the mock state before the following describes run: the Workers tests
  // in `formatCkanError` depend on isAxiosError being false.
  afterEach(() => {
    vi.mocked(axios.isAxiosError).mockReturnValue(false);
  });

  describe('redirect validation (GHSA-279h-fmcr-4rwv)', () => {
    const origAllowed = process.env.CKAN_ALLOWED_DOMAINS;
    afterEach(() => {
      if (origAllowed === undefined) delete process.env.CKAN_ALLOWED_DOMAINS; else process.env.CKAN_ALLOWED_DOMAINS = origAllowed;
    });

    type RedirectHook = (options: { href: string }) => void;

    // The axios config makeCkanRequest actually builds (agents, maxRedirects, hook).
    async function getRequestConfig(origin = 'https://www.dati.gov.it/opendata'): Promise<AxiosRequestConfig> {
      vi.mocked(axios.get).mockResolvedValue({ data: successResponse });
      await makeCkanRequest(origin, 'status_show', {}, { cache: false });
      const config = vi.mocked(axios.get).mock.calls[0][1];
      expect(config).toBeDefined();
      return config as AxiosRequestConfig;
    }

    async function getBeforeRedirect(): Promise<RedirectHook> {
      const hook = (await getRequestConfig()).beforeRedirect;
      expect(typeof hook).toBe('function');
      return hook as unknown as RedirectHook;
    }

    // Two loopback listeners: `target` counts hits, `redirector` 302s to `location(port)`.
    async function withRedirector(
      location: (targetPort: number) => string,
      run: (redirectorPort: number, hits: () => number) => Promise<void>
    ): Promise<void> {
      const http = await import('node:http');
      let hits = 0;
      const target = http.createServer((_req, res) => { hits++; res.end('{"success":true,"result":"INTERNAL"}'); });
      await new Promise<void>(resolve => target.listen(0, '127.0.0.1', () => resolve()));
      const targetPort = (target.address() as AddressInfo).port;
      const redirector = http.createServer((_req, res) => {
        res.writeHead(302, { Location: location(targetPort) });
        res.end();
      });
      await new Promise<void>(resolve => redirector.listen(0, '127.0.0.1', () => resolve()));
      try {
        await run((redirector.address() as AddressInfo).port, () => hits);
      } finally {
        await new Promise<void>(resolve => redirector.close(() => resolve()));
        await new Promise<void>(resolve => target.close(() => resolve()));
      }
    }

    it('real axios with the built config refuses a live redirect to a loopback IP literal', async () => {
      delete process.env.CKAN_ALLOWED_DOMAINS;
      const config = await getRequestConfig();
      const realAxios = (await vi.importActual<typeof import('axios')>('axios')).default;
      await withRedirector(port => `http://127.0.0.1:${port}/secret`, async (redirectorPort, hits) => {
        // The first hop is itself an IP literal only because the test cannot use DNS;
        // makeCkanRequest's own validateServerUrl would refuse it, the point is the hop.
        await expect(realAxios.get(`http://127.0.0.1:${redirectorPort}/`, config)).rejects.toThrow(/private|internal/i);
        expect(hits()).toBe(0);
      });
    });

    it('real axios with the built config refuses a live redirect outside CKAN_ALLOWED_DOMAINS', async () => {
      process.env.CKAN_ALLOWED_DOMAINS = 'www.dati.gov.it';
      const config = await getRequestConfig();
      const realAxios = (await vi.importActual<typeof import('axios')>('axios')).default;
      await withRedirector(() => 'http://outside.example.invalid/', async (redirectorPort) => {
        await expect(realAxios.get(`http://127.0.0.1:${redirectorPort}/`, config)).rejects.toThrow(/allowed list/);
      });
    });

    it('Workers (fetch) path refuses a redirect to a private IP literal without following it', async () => {
      delete process.env.CKAN_ALLOWED_DOMAINS;
      const fetchMock = vi.fn(async () => new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' }
      }));
      vi.stubGlobal('fetch', fetchMock);
      // makeCkanRequest takes the fetch branch when process.versions.node is absent.
      vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
      try {
        await expect(
          makeCkanRequest('https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false })
        ).rejects.toThrow(/private|internal/i);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(axios.get).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    describe('with CKAN_PRIVATE_HOSTS', () => {
      const origPrivate = process.env.CKAN_PRIVATE_HOSTS;
      beforeEach(() => { delete process.env.CKAN_ALLOWED_DOMAINS; });
      afterEach(() => {
        if (origPrivate === undefined) delete process.env.CKAN_PRIVATE_HOSTS; else process.env.CKAN_PRIVATE_HOSTS = origPrivate;
      });

      it('refuses a redirect from a public portal to a listed private host', async () => {
        process.env.CKAN_PRIVATE_HOSTS = 'localhost,ckan.intra.example';
        const hook = await getBeforeRedirect();
        expect(() => hook({ href: 'http://localhost:5003/' })).toThrow(/not allowed/);
        expect(() => hook({ href: 'https://ckan.intra.example/' })).toThrow(/not allowed/);
      });

      it('follows a redirect between listed hosts but not to an unlisted private one', async () => {
        process.env.CKAN_PRIVATE_HOSTS = 'localhost,ckan.intra.example';
        const config = await getRequestConfig('http://localhost:5003');
        const hook = config.beforeRedirect as unknown as RedirectHook;
        expect(() => hook({ href: 'https://ckan.intra.example/' })).not.toThrow();
        expect(() => hook({ href: 'http://192.168.1.99/' })).toThrow(/private|internal/i);
      });

      it('tracks the chain: public, then listed, is refused even if the first hop was listed', async () => {
        process.env.CKAN_PRIVATE_HOSTS = 'localhost';
        const config = await getRequestConfig('http://localhost:5003');
        const hook = config.beforeRedirect as unknown as RedirectHook;
        expect(() => hook({ href: 'https://www.dati.gov.it/x' })).not.toThrow();
        expect(() => hook({ href: 'http://localhost:5003/secret' })).toThrow(/not allowed/);
      });

      it('real axios: a listed host that redirects to an unlisted private name is refused, nothing is fetched', async () => {
        process.env.CKAN_PRIVATE_HOSTS = '127.0.0.1';
        const config = await getRequestConfig('http://127.0.0.1');
        const realAxios = (await vi.importActual<typeof import('axios')>('axios')).default;
        await withRedirector(port => `http://localhost:${port}/secret`, async (redirectorPort, hits) => {
          await expect(realAxios.get(`http://127.0.0.1:${redirectorPort}/`, config)).rejects.toThrow(/not allowed|private|internal/i);
          expect(hits()).toBe(0);
        });
      });

      it('real axios: the agents let a listed host name resolve to loopback, reading the list at lookup time', async () => {
        process.env.CKAN_PRIVATE_HOSTS = 'localhost';
        const config = await getRequestConfig('http://localhost:5003');
        const realAxios = (await vi.importActual<typeof import('axios')>('axios')).default;
        const http = await import('node:http');
        let hits = 0;
        const server = http.createServer((_req, res) => { hits++; res.end('{"success":true,"result":"INTERNAL"}'); });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
        const url = `http://localhost:${(server.address() as AddressInfo).port}/`;
        try {
          // `localhost` goes through the agents' DNS lookup (an IP literal would skip it);
          // family 4 keeps it on the IPv4 listener.
          const res = await realAxios.get(url, { ...config, family: 4 });
          expect(res.status).toBe(200);
          expect(hits).toBe(1);
          // Same agents, list changed: the lookup reads it again and now refuses.
          process.env.CKAN_PRIVATE_HOSTS = 'ckan.intra.example';
          await expect(realAxios.get(url, { ...config, family: 4 })).rejects.toThrow(/private|internal/i);
          expect(hits).toBe(1);
        } finally {
          await new Promise<void>(resolve => server.close(() => resolve()));
        }
      });

      it('real axios: a listed host that redirects to the metadata address is refused', async () => {
        process.env.CKAN_PRIVATE_HOSTS = '127.0.0.1,169.254.169.254';
        const config = await getRequestConfig('http://127.0.0.1');
        const realAxios = (await vi.importActual<typeof import('axios')>('axios')).default;
        await withRedirector(() => 'http://169.254.169.254/latest/meta-data/', async (redirectorPort) => {
          await expect(realAxios.get(`http://127.0.0.1:${redirectorPort}/`, config)).rejects.toThrow(/private|internal/i);
        });
      });
    });

    it('rejects redirects to private IP literals', async () => {
      delete process.env.CKAN_ALLOWED_DOMAINS;
      const hook = await getBeforeRedirect();
      expect(() => hook({ href: 'http://169.254.169.254/latest/meta-data/' })).toThrow(/private|internal/i);
      expect(() => hook({ href: 'http://127.0.0.1:8080/' })).toThrow(/private|internal/i);
      expect(() => hook({ href: 'http://[::1]/' })).toThrow(/private|internal/i);
    });

    it('rejects redirects to hosts outside CKAN_ALLOWED_DOMAINS', async () => {
      process.env.CKAN_ALLOWED_DOMAINS = 'www.dati.gov.it';
      const hook = await getBeforeRedirect();
      expect(() => hook({ href: 'https://evil.example.com/api/3/action/status_show' })).toThrow(/allowed list/);
      expect(() => hook({ href: 'https://www.dati.gov.it/opendata/api/3/action/status_show' })).not.toThrow();
    });

    it('allows redirects to public hosts when no allowlist is set', async () => {
      delete process.env.CKAN_ALLOWED_DOMAINS;
      const hook = await getBeforeRedirect();
      expect(() => hook({ href: 'https://open.canada.ca/data/api/3/action/status_show' })).not.toThrow();
    });
  });

  it('makes successful request and returns result', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    const result = await makeCkanRequest(
      'http://demo.ckan.org',
      'ckan_status_show'
    );

    expect(axios.get).toHaveBeenCalledWith(
      'http://demo.ckan.org/api/3/action/ckan_status_show',
      expect.objectContaining({
        params: {},
        timeout: 30000,
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9,it;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
          Connection: 'keep-alive',
          'Sec-CH-UA': '"Chromium";v="120", "Not?A_Brand";v="24", "Google Chrome";v="120"',
          'Sec-CH-UA-Mobile': '?0',
          'Sec-CH-UA-Platform': '"Linux"',
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      })
    );

    expect(result).toEqual(successResponse.result);
  });

  it('makes request with parameters', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest(
      'http://demo.ckan.org',
      'package_search',
      { q: 'test', rows: 10 }
    );

    expect(axios.get).toHaveBeenCalledWith(
      'http://demo.ckan.org/api/3/action/package_search',
      expect.objectContaining({
        params: { q: 'test', rows: 10 }
      })
    );
  });

  it('normalizes URL with trailing slash', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest(
      'http://demo.ckan.org/',
      'ckan_status_show'
    );

    expect(axios.get).toHaveBeenCalledWith(
      'http://demo.ckan.org/api/3/action/ckan_status_show',
      expect.any(Object)
    );
  });

  it('resolves portal hostname to api url', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest(
      'https://dati.anticorruzione.it',
      'ckan_status_show'
    );

    expect(axios.get).toHaveBeenCalledWith(
      'https://dati.anticorruzione.it/opendata/api/3/action/ckan_status_show',
      expect.any(Object)
    );
  });

  it('includes User-Agent header', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'ckan_status_show');

    const axiosCall = vi.mocked(axios.get).mock.calls[0];
    expect(axiosCall[1].headers['User-Agent']).toBe(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
  });

  describe('Anubis challenge retry (issue #7)', () => {
    const challengePage =
      '<!doctype html><html><head><title>Making sure you&#39;re not a bot!</title></head>' +
      '<body><script id="anubis_challenge" type="application/json">{}</script></body></html>';

    it('detects the challenge page, not ordinary HTML or JSON', () => {
      expect(isAnubisChallenge(challengePage)).toBe(true);
      expect(isAnubisChallenge('<html><body>Request Rejected</body></html>')).toBe(false);
      expect(isAnubisChallenge(successResponse)).toBe(false);
    });

    it('retries once with the honest UA and no Sec-CH-UA headers', async () => {
      vi.mocked(axios.get)
        .mockResolvedValueOnce({ data: challengePage })
        .mockResolvedValueOnce({ data: successResponse });

      const result = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false }
      );

      expect(result).toEqual(successResponse.result);
      expect(axios.get).toHaveBeenCalledTimes(2);
      const first = vi.mocked(axios.get).mock.calls[0][1]!.headers as Record<string, string>;
      const retry = vi.mocked(axios.get).mock.calls[1][1]!.headers as Record<string, string>;
      expect(first['User-Agent']).toContain('Chrome/120');
      expect(retry['User-Agent']).toBe('CKAN-MCP-Server/1.0');
      expect(retry).not.toHaveProperty('Sec-CH-UA');
      expect(retry).not.toHaveProperty('Sec-CH-UA-Mobile');
      expect(retry).not.toHaveProperty('Sec-CH-UA-Platform');
    });

    it('does not retry when there is no challenge', async () => {
      vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

      await makeCkanRequest('https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false });

      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('retries only once: a second challenge fails as a non-CKAN HTML page', async () => {
      vi.mocked(axios.get).mockResolvedValue({ data: challengePage });

      await expect(
        makeCkanRequest('https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false })
      ).rejects.toThrow('The address answered with an HTML page, not a CKAN API response');
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it('Workers (fetch) path retries with the honest UA too', async () => {
      const origAllowed = process.env.CKAN_ALLOWED_DOMAINS;
      delete process.env.CKAN_ALLOWED_DOMAINS;
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(challengePage, { status: 200, headers: { 'Content-Type': 'text/html' } }))
        .mockResolvedValueOnce(new Response(JSON.stringify(successResponse), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
      try {
        const result = await makeCkanRequest(
          'https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false }
        );
        expect(result).toEqual(successResponse.result);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const retryHeaders = new Headers(fetchMock.mock.calls[1][1].headers);
        expect(retryHeaders.get('User-Agent')).toBe('CKAN-MCP-Server/1.0');
      } finally {
        vi.unstubAllGlobals();
        if (origAllowed === undefined) delete process.env.CKAN_ALLOWED_DOMAINS; else process.env.CKAN_ALLOWED_DOMAINS = origAllowed;
      }
    });

    it('the retry acquires its own rate-limit token', async () => {
      vi.stubEnv('CKAN_RATE_LIMIT_ENABLED', 'true');
      __resetRateLimiterForTests();
      const acquire = vi.spyOn(getRateLimiter(), 'acquire').mockResolvedValue(undefined);
      vi.mocked(axios.get)
        .mockResolvedValueOnce({ data: challengePage })
        .mockResolvedValueOnce({ data: successResponse });
      try {
        await makeCkanRequest('https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false });
        expect(acquire).toHaveBeenCalledTimes(2);
        expect(acquire).toHaveBeenNthCalledWith(2, 'www.dati.gov.it');
      } finally {
        acquire.mockRestore();
        vi.unstubAllEnvs();
        __resetRateLimiterForTests();
      }
    });
  });

  it("disables environment proxies so the SSRF-safe lookup pins the real target", async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest("https://www.dati.gov.it/opendata", "ckan_status_show");

    const axiosCall = vi.mocked(axios.get).mock.calls[0];
    expect(axiosCall[1].proxy).toBe(false);
  });

  it('throws error when success=false in response', async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: {
        success: false,
        error: { message: 'Invalid request' }
      }
    });

    await expect(
      makeCkanRequest('http://demo.ckan.org', 'ckan_status_show')
    ).rejects.toThrow('CKAN API returned success=false');
  });

  it('does NOT reflect the upstream body in the success=false error (GHSA-6f9w)', async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: {
        success: false,
        error: { message: 'SECRET_INTERNAL_DETAIL_10.0.0.5' }
      }
    });

    let caught: unknown;
    try {
      await makeCkanRequest('http://demo.ckan.org', 'ckan_status_show');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain('SECRET_INTERNAL_DETAIL');
  });

  describe('200 answer that is not a CKAN envelope (#624)', () => {
    const wafPage = '<!DOCTYPE html><html><head><title id="slg-title"></title></head><body>SECRET_WAF_DETAIL</body></html>';

    it('an HTML page throws CkanNotApiError naming only the kind of answer', async () => {
      vi.mocked(axios.get).mockResolvedValue({ data: wafPage });
      let caught: unknown;
      try {
        await makeCkanRequest('https://example.org/wrong', 'package_search', {}, { cache: false, rateLimit: false });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(CkanNotApiError);
      expect((caught as Error).message).toBe('The address answered with an HTML page, not a CKAN API response, for action "package_search".');
      // GHSA-6f9w: the body never reaches the caller
      expect((caught as Error).message).not.toContain('SECRET_WAF_DETAIL');
    });

    it('a real CKAN success=false is not mistaken for a non-CKAN answer', async () => {
      vi.mocked(axios.get).mockResolvedValue({ data: { success: false, error: { message: 'x' } } });
      const err = await makeCkanRequest('https://example.org', 'package_search', {}, { cache: false, rateLimit: false }).catch((e) => e);
      expect(err).toBeInstanceOf(CkanApiError);
      expect(err).not.toBeInstanceOf(CkanNotApiError);
      expect(err.message).toBe('CKAN API returned success=false for action "package_search".');
    });

    it('describeNonCkanBody names the kind of answer', () => {
      expect(describeNonCkanBody({ success: true, result: 1 })).toBeNull();
      expect(describeNonCkanBody({ success: false })).toBeNull();
      expect(describeNonCkanBody(wafPage)).toBe('an HTML page');
      expect(describeNonCkanBody('  \n<html>')).toBe('an HTML page');
      expect(describeNonCkanBody('plain text')).toBe('a non-JSON answer');
      expect(describeNonCkanBody({ data: [] })).toBe('JSON that is not a CKAN response');
      expect(describeNonCkanBody([])).toBe('JSON that is not a CKAN response');
      expect(describeNonCkanBody('')).toBe('an empty answer');
      expect(describeNonCkanBody(null)).toBe('an empty answer');
    });

    it('formatCkanError points at server_url, not at an unsupported action', () => {
      const err = new CkanNotApiError('The address answered with an HTML page, not a CKAN API response, for action "package_search".', 'package_search', 'https://example.org/wrong');
      const result = formatCkanError(err, 'ckan_package_search');
      expect(result.startsWith('The address answered with an HTML page')).toBe(true);
      expect(result).toContain('`server_url`');
      expect(result).toContain('block automated clients');
      expect(result).not.toContain('may not support this action');
    });

    it('a migrated portal keeps its notice', () => {
      const err = new CkanNotApiError('The address answered with an HTML page, not a CKAN API response, for action "package_search".', 'package_search', 'https://catalog.data.gov');
      const result = formatCkanError(err, 'ckan_package_search');
      expect(result).not.toContain('`server_url` against');
    });
  });

  it('decodes gzip-compressed buffer payload', async () => {
    const payload = gzipSync(Buffer.from(JSON.stringify(successResponse), 'utf-8'));

    vi.mocked(axios.get).mockResolvedValue({
      data: payload,
      headers: {}
    });

    const result = await makeCkanRequest(
      'http://demo.ckan.org',
      'ckan_status_show'
    );

    expect(result).toEqual(successResponse.result);
  });

  it('decodes brotli-compressed buffer payload', async () => {
    const payload = brotliCompressSync(
      Buffer.from(JSON.stringify(successResponse), 'utf-8')
    );

    vi.mocked(axios.get).mockResolvedValue({
      data: payload,
      headers: { 'content-encoding': 'br' }
    });

    const result = await makeCkanRequest(
      'http://demo.ckan.org',
      'ckan_status_show'
    );

    expect(result).toEqual(successResponse.result);
  });

  it('decodes deflate-compressed buffer payload', async () => {
    const payload = deflateSync(
      Buffer.from(JSON.stringify(successResponse), 'utf-8')
    );

    vi.mocked(axios.get).mockResolvedValue({
      data: payload,
      headers: { 'content-encoding': 'deflate' }
    });

    const result = await makeCkanRequest(
      'http://demo.ckan.org',
      'ckan_status_show'
    );

    expect(result).toEqual(successResponse.result);
  });

  it('throws CkanApiError with status and action from HTTP 4xx response', async () => {
    const axiosError = {
      response: {
        status: 400,
        data: { error: { message: 'Bad request' } }
      }
    };

    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue(axiosError);

    const err = await makeCkanRequest('http://demo.ckan.org', 'datastore_search').catch(e => e);
    expect(err).toBeInstanceOf(CkanApiError);
    expect((err as CkanApiError).status).toBe(400);
    expect((err as CkanApiError).action).toBe('datastore_search');
    expect(err.message).toContain('CKAN API error (400)');
  });

  it('throws CkanApiError with status=undefined for success=false response', async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: { success: false, error: { message: 'not found' } }
    });

    const err = await makeCkanRequest('http://demo.ckan.org', 'package_show').catch(e => e);
    expect(err).toBeInstanceOf(CkanApiError);
    expect((err as CkanApiError).status).toBeUndefined();
    expect((err as CkanApiError).action).toBe('package_show');
  });

  it('Node: a CKAN validation error reaches the message, not "Unknown error"', async () => {
    // axios hands back the error body as bytes (responseType arraybuffer), so
    // `data.error` never existed and every 4xx read "Unknown error".
    const body = { success: false, error: { __type: 'Validation Error', query: ['column "anno" does not exist'] } };
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue({
      response: { status: 409, data: Buffer.from(JSON.stringify(body)), headers: {} }
    });

    const err = await makeCkanRequest(
      'https://dati.comune.messina.it', 'datastore_search_sql', {}, { cache: false, rateLimit: false }
    ).catch(e => e);
    expect(err).toBeInstanceOf(CkanApiError);
    expect(err.message).toBe('CKAN API error (409): query: column "anno" does not exist');
    expect(err.ckanReason).toBe('query: column "anno" does not exist');
  });

  it('throws plain Error (not CkanApiError) for timeout', async () => {
    const axiosError = { code: 'ECONNABORTED' };

    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue(axiosError);

    const err = await makeCkanRequest('http://demo.ckan.org', 'ckan_status_show').catch(e => e);
    expect(err).not.toBeInstanceOf(CkanApiError);
    expect(err.message).toContain('Request timeout connecting to http://demo.ckan.org');
  });

  it('throws plain Error (not CkanApiError) for ENOTFOUND', async () => {
    const axiosError = { code: 'ENOTFOUND' };

    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue(axiosError);

    const err = await makeCkanRequest('http://demo.ckan.org', 'ckan_status_show').catch(e => e);
    expect(err).not.toBeInstanceOf(CkanApiError);
    expect(err.message).toContain('Server not found: http://demo.ckan.org');
  });

  it('throws network error for other axios errors', async () => {
    const axiosError = { message: 'Socket hang up' };

    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue(axiosError);

    await expect(
      makeCkanRequest('http://demo.ckan.org', 'ckan_status_show')
    ).rejects.toThrow('Network error: Socket hang up');
  });

  it('rethrows non-axios errors', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValue(false);
    vi.mocked(axios.get).mockRejectedValue(new Error('Unexpected failure'));

    await expect(
      makeCkanRequest('http://demo.ckan.org', 'ckan_status_show')
    ).rejects.toThrow('Unexpected failure');
  });

  it('Node: a connection-time SSRF refusal keeps its own message, not the unreachable hint', async () => {
    // Mirror of the Workers test: a guard refusal must not be wrapped in the
    // "Portal unreachable. Retry later" hint.
    const lookup = createSsrfSafeLookup({
      lookup: (_h: string, _o: any, cb: any) => cb(null, [{ address: '127.0.0.1', family: 4 }])
    } as any);
    const guardError = await new Promise<Error>((resolve) =>
      lookup('metadata.evil', {}, (err: any) => resolve(err)));
    expect(guardError).toBeInstanceOf(SsrfGuardError);

    // axios surfaces the lookup rejection as an AxiosError with the guard error in `cause`.
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue({ message: 'Network Error', cause: guardError });

    const err = await makeCkanRequest(
      'https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false }
    ).catch(e => e);

    expect(err).toBeInstanceOf(SsrfGuardError);
    expect(err.message).toContain('private/internal');
    expect(formatCkanError(err, 'ckan_package_search')).not.toContain('Portal unreachable');
    expect(formatCkanError(err, 'ckan_package_search')).not.toContain('Network error');
  });

  it('Node: a redirect hop refused by the SSRF guard keeps its own message, not the unreachable hint', async () => {
    // The beforeRedirect guard throws SsrfGuardError; axios wraps that throw in
    // ERR_FR_REDIRECTION_FAILURE with the guard error one level below `cause`
    // (verified against axios 1.20 in a live probe). makeCkanRequest must unwrap it.
    const hookError = new SsrfGuardError('Access to private/internal IP addresses is not allowed.');
    const frFailure = new Error(`Redirected request failed: ${hookError.message}`);
    (frFailure as Error & { cause?: Error }).cause = hookError;
    vi.mocked(axios.isAxiosError).mockReturnValue(true);
    vi.mocked(axios.get).mockRejectedValue({
      code: 'ERR_FR_REDIRECTION_FAILURE',
      message: frFailure.message,
      cause: frFailure
    });

    const err = await makeCkanRequest(
      'https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false }
    ).catch(e => e);

    expect(err).toBeInstanceOf(SsrfGuardError);
    expect(err.message).toContain('private/internal');
    expect(formatCkanError(err, 'ckan_package_search')).not.toContain('Portal unreachable');
    expect(formatCkanError(err, 'ckan_package_search')).not.toContain('Redirected request failed');
  });

  it('uses correct timeout setting', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'ckan_status_show');

    const axiosCall = vi.mocked(axios.get).mock.calls[0];
    expect(axiosCall[1].timeout).toBe(30000);
  });
});

describe('makeCkanRequest cache integration', () => {
  const originalEnv = process.env.CKAN_CACHE_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    process.env.CKAN_CACHE_ENABLED = 'true';
  });

  afterAll(() => {
    if (originalEnv === undefined) delete process.env.CKAN_CACHE_ENABLED;
    else process.env.CKAN_CACHE_ENABLED = originalEnv;
    __resetCacheForTests();
  });

  it('serves identical calls from cache after first miss', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'status_show');
    await makeCkanRequest('http://demo.ckan.org', 'status_show');

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(1);
  });

  it('shares the cache entry between a server URL with and without trailing slash', async () => {
    // Portals in portals.json already resolve to one api_url; the others were keyed
    // as written (worker telemetry: data.forest.go.th in three forms).
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('https://dati.comune.messina.it/', 'status_show');
    await makeCkanRequest('https://dati.comune.messina.it', 'status_show');

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(1);
  });

  it('treats different params as separate entries', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'package_search', { q: 'a' });
    await makeCkanRequest('http://demo.ckan.org', 'package_search', { q: 'b' });

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(2);
  });

  it('does not cache success=false responses', async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: { success: false, error: { message: 'bad' } }
    });

    await expect(
      makeCkanRequest('http://demo.ckan.org', 'status_show')
    ).rejects.toThrow();
    await expect(
      makeCkanRequest('http://demo.ckan.org', 'status_show')
    ).rejects.toThrow();

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(2);
  });

  it('does not cache when opts.cache=false', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'status_show', {}, { cache: false });
    await makeCkanRequest('http://demo.ckan.org', 'status_show', {}, { cache: false });

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(2);
  });

  it('bypasses cache read when opts.cache=false even if entry exists', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    await makeCkanRequest('http://demo.ckan.org', 'status_show');
    await makeCkanRequest('http://demo.ckan.org', 'status_show', {}, { cache: false });

    expect(vi.mocked(axios.get)).toHaveBeenCalledTimes(2);
  });
});

describe('validateServerUrl — CKAN_ALLOWED_DOMAINS', () => {
  const origEnv = process.env.CKAN_ALLOWED_DOMAINS;

  afterEach(() => {
    if (origEnv === undefined) delete process.env.CKAN_ALLOWED_DOMAINS;
    else process.env.CKAN_ALLOWED_DOMAINS = origEnv;
  });

  it('allows any domain when env var is unset', () => {
    delete process.env.CKAN_ALLOWED_DOMAINS;
    expect(() => validateServerUrl('https://data.gov.uk')).not.toThrow();
  });

  it('allows domain present in the list', () => {
    process.env.CKAN_ALLOWED_DOMAINS = 'dati.gov.it,demo.ckan.org';
    expect(() => validateServerUrl('https://dati.gov.it')).not.toThrow();
  });

  it('blocks domain not in the list', () => {
    process.env.CKAN_ALLOWED_DOMAINS = 'dati.gov.it';
    expect(() => validateServerUrl('https://data.gov.uk')).toThrow('not in the allowed list');
  });

  it('ignores empty entries (trailing/leading commas)', () => {
    process.env.CKAN_ALLOWED_DOMAINS = ',dati.gov.it,';
    expect(() => validateServerUrl('https://dati.gov.it')).not.toThrow();
  });
});

describe('audit logging', () => {
  // These tests expect the default (full) line, whatever CKAN_AUDIT_LOG the caller set.
  const origAuditLog = process.env.CKAN_AUDIT_LOG;

  beforeEach(() => {
    vi.clearAllMocks();
    __resetCacheForTests();
    delete process.env.CKAN_AUDIT_LOG;
  });

  afterEach(() => {
    if (origAuditLog === undefined) delete process.env.CKAN_AUDIT_LOG; else process.env.CKAN_AUDIT_LOG = origAuditLog;
  });

  it('writes JSON log to stderr after successful HTTP request', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    await makeCkanRequest('http://demo.ckan.org', 'package_search', { q: 'test', rows: 5 });

    expect(writeSpy).toHaveBeenCalledOnce();
    const line = String(writeSpy.mock.calls[0][0]).trim();
    const log = JSON.parse(line);
    expect(log).toMatchObject({
      server: 'http://demo.ckan.org',
      action: 'package_search',
      q: 'test',
      rows: 5,
      cache_hit: false
    });
    expect(typeof log.ts).toBe('string');
    writeSpy.mockRestore();
  });

  it('logs cache_hit=true when served from cache', async () => {
    process.env.CKAN_CACHE_ENABLED = 'true';
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });

    // First call — cache miss
    await makeCkanRequest('http://demo.ckan.org', 'status_show');

    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    // Second call — cache hit
    await makeCkanRequest('http://demo.ckan.org', 'status_show');

    expect(writeSpy).toHaveBeenCalledOnce();
    const log = JSON.parse(String(writeSpy.mock.calls[0][0]).trim());
    expect(log.cache_hit).toBe(true);
    writeSpy.mockRestore();
    delete process.env.CKAN_CACHE_ENABLED;
  });

  it('truncates sql field to 200 chars in log', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: successResponse });
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const longSql = 'SELECT * FROM "abc" WHERE ' + 'x=1 AND '.repeat(30);
    await makeCkanRequest('http://demo.ckan.org', 'datastore_search_sql', { sql: longSql });

    const log = JSON.parse(String(writeSpy.mock.calls[0][0]).trim());
    expect((log.sql as string).length).toBeLessThanOrEqual(200);
    writeSpy.mockRestore();
  });
});

describe('formatCkanError', () => {
  it('a migrated portal gets the migration notice, whatever the status', () => {
    // catalog.data.gov left CKAN in 2025 and answers every action with a bare 404:
    // no status-based hint can be right for it, so the notice takes precedence.
    for (const status of [404, 500, undefined]) {
      const err = new CkanApiError('CKAN API error (404): Not Found', status, 'package_search', 'https://catalog.data.gov');
      const result = formatCkanError(err, 'ckan_package_search');
      expect(result).toContain('stopped being a CKAN portal');
      expect(result).toContain('https://resources.data.gov/catalog-api/');
      // The raw message stays, as with every other hint; what must not follow it is a
      // status-based hint that would be wrong for this portal.
      expect(result).not.toContain('retry later');
      expect(result).not.toContain('ckan_package_search');
    }
  });

  it('data.europa.eu gets the not-CKAN notice on 404 and on success=false', () => {
    const notFound = new CkanApiError('CKAN API error (404): Not Found', 404, 'package_search', 'https://data.europa.eu/data');
    const noSuccess = new CkanApiError('CKAN API returned success=false for action "package_search".', undefined, 'package_search', 'https://data.europa.eu/euodp/en/data/');
    for (const err of [notFound, noSuccess]) {
      const result = formatCkanError(err, 'ckan_package_search');
      expect(result).toContain('not a CKAN portal');
      expect(result).toContain('sparql_query');
    }
  });

  it('a plain error mentioning data.europa.eu (MQA path) keeps its own message', () => {
    // MQA calls data.europa.eu through safeFetch, which throws plain Errors: no notice.
    const result = formatCkanError(new Error('MQA API error: Network error'), 'ckan_get_mqa_quality');
    expect(result).toBe('MQA API error: Network error');
  });

  it('a working portal keeps the status-based hint', () => {
    const err = new CkanApiError('CKAN API error (500): Internal Server Error', 500, 'package_search', 'https://open.canada.ca/data');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result).toContain('internal error');
    expect(result).not.toContain('stopped being');
  });

  it('an error without a portal URL behaves as before', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'package_show');
    expect(err.serverUrl).toBeUndefined();
    expect(formatCkanError(err, 'ckan_package_show')).toContain('ckan_package_search');
  });

  it('404 on datastore_search mentions ckan_package_show and datastore_active', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'datastore_search');
    const result = formatCkanError(err, 'ckan_datastore_search');
    expect(result).toContain('ckan_package_show');
    expect(result).toContain('datastore_active');
  });

  it('404 on datastore_search_sql says the portal lacks the SQL endpoint, not that the resource_id is wrong', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'datastore_search_sql');
    const result = formatCkanError(err, 'ckan_datastore_search_sql');
    expect(result).toContain('does not expose the SQL endpoint');
    expect(result).toContain('ckan_datastore_search');
    // the old hint sent the caller to package_show, which returns the same
    // resource_id and loops straight back into this 404
    expect(result).not.toContain('ckan_package_show');
  });

  it('404 on package_search keeps the message and says the search endpoint was not found here (#615)', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'package_search', 'https://example.org/data');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result.startsWith('CKAN API error (404): Not Found\n')).toBe(true);
    expect(result).toContain('CKAN search endpoint was not found at this address');
    expect(result).toContain('`server_url`');
    expect(result).toContain('another platform');
    // a catalogue search: nothing about a missing dataset or the package_show hint
    expect(result).not.toContain('ckan_package_show');
    expect(result).not.toContain('valid dataset name');
  });

  it('404 on package_show mentions ckan_package_search', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'package_show');
    const result = formatCkanError(err, 'ckan_package_show');
    expect(result).toContain('ckan_package_search');
  });

  it('404 on organization_show mentions ckan_organization_list', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'organization_show');
    const result = formatCkanError(err, 'ckan_organization_show');
    expect(result).toContain('ckan_organization_list');
  });

  it('404 on group_show mentions ckan_group_list', () => {
    const err = new CkanApiError('CKAN API error (404): Not Found', 404, 'group_show');
    const result = formatCkanError(err, 'ckan_group_show');
    expect(result).toContain('ckan_group_list');
    expect(result).toContain('ckan_group_search');
  });

  it('a portal that answered success=false keeps the generic hint, not the unreachable one', () => {
    // The portal replied: it is up, so sending the caller to ckan_status_show
    // would be a detour to the same answer.
    const err = new CkanApiError('CKAN API returned success=false for action "group_list".', undefined, 'group_list');
    const result = formatCkanError(err, 'ckan_group_list');
    expect(result).not.toContain('ckan_status_show');
  });

  it('400 on datastore_search_sql mentions ckan_datastore_search', () => {
    const err = new CkanApiError('CKAN API error (400): Bad Request', 400, 'datastore_search_sql');
    const result = formatCkanError(err, 'ckan_datastore_search_sql');
    expect(result).toContain('ckan_datastore_search');
  });

  it('503 mentions retry', () => {
    const err = new CkanApiError('CKAN API error (503): Service Unavailable', 503, 'package_search');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result).toContain('retry');
  });

  it('5xx mentions ckan_status_show', () => {
    for (const status of [500, 502, 503, 504]) {
      const err = new CkanApiError(`CKAN API error (${status}): upstream trouble`, status, 'package_search');
      expect(formatCkanError(err, 'ckan_package_search')).toContain('ckan_status_show');
    }
  });

  it('a transport error gets the unreachable hint, and stays a plain Error', () => {
    // formatCkanError is what the tools call: the hint has to be added there,
    // without turning a request that never arrived into a CkanApiError.
    // AGENTS.md: tests never use demo.ckan.org, so this names the allowed portal.
    const err = new CkanTransportError('Request timeout connecting to https://www.dati.gov.it/opendata', 'https://www.dati.gov.it/opendata');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result).toContain('Request timeout connecting to https://www.dati.gov.it/opendata');
    expect(result).toContain('Portal unreachable');
    expect(result).toContain('ckan_status_show');
    // status_show answers from the cache for an hour by design, so the hint cannot
    // promise a live check.
    expect(result).toContain('can come from the cache for up to an hour');
    expect(err).not.toBeInstanceOf(CkanApiError);
  });

  it.each([
    [522, '<none>'],
    [530, ''],
    [520, '<none>']
  ])('Workers: a Cloudflare %i is a transport failure, with the unreachable hint', async (status, statusText) => {
    // Cloudflare answers with a real response when it cannot reach the origin, so `fetch`
    // does not throw. The status text is empty or the literal "<none>" (#560).
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status, statusText })));
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);

      expect(err).toBeInstanceOf(CkanTransportError);
      expect(err.message).toContain(`HTTP ${status}`);
      expect(err.message).not.toContain('<none>');
      expect(formatCkanError(err, 'ckan_package_search')).toContain('Portal unreachable');
      expect(summarizeToolError(formatCkanError(err, 'ckan_package_search')).error_kind).toBe('unreachable');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Node: a Cloudflare 522 from a portal behind it is a transport failure too', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValueOnce(true);
    vi.mocked(axios.get).mockRejectedValueOnce({
      response: { status: 522, statusText: '', data: Buffer.from(''), headers: {} }
    });
    const err = await makeCkanRequest(
      'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
    ).catch(e => e);
    expect(err).toBeInstanceOf(CkanTransportError);
  });

  it('keeps other 5xx as CKAN API errors', async () => {
    vi.mocked(axios.isAxiosError).mockReturnValueOnce(true);
    vi.mocked(axios.get).mockRejectedValueOnce({
      response: { status: 529, statusText: '', data: Buffer.from(''), headers: {} }
    });
    const err = await makeCkanRequest(
      'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
    ).catch(e => e);
    expect(err).toBeInstanceOf(CkanApiError);
  });

  it('Workers: a fetch network failure becomes a CkanTransportError with the unreachable hint', async () => {
    // Workers has no axios, so the fetch branch is the only place this can be classified.
    const fetchMock = vi.fn(async () => { throw new TypeError('fetch failed'); });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);

      expect(err).toBeInstanceOf(CkanTransportError);
      expect(err.message).toContain('Network error: fetch failed');
      expect(formatCkanError(err, 'ckan_package_search')).toContain('ckan_status_show');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Workers: the 30s abort becomes the same timeout error the Node path raises', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      });
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const pending = makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);
      await vi.advanceTimersByTimeAsync(30000);

      const err = await pending;
      expect(err).toBeInstanceOf(CkanTransportError);
      expect(err.message).toBe('Request timeout connecting to https://www.dati.gov.it/opendata');
      expect(formatCkanError(err, 'ckan_package_search')).toContain('Portal unreachable');
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('Workers: the 30s abort also covers a body that stalls after the headers', async () => {
    // open.canada.ca, 2026-10-31: headers arrived, the body did not, and the call ran
    // for 134 s because the timer had already been cleared.
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => new Response(
      new ReadableStream({
        start(controller) {
          init.signal?.addEventListener('abort', () => {
            controller.error(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
          });
        }
      }),
      { status: 200 }
    ));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const pending = makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);
      await vi.advanceTimersByTimeAsync(30000);

      const err = await pending;
      expect(err).toBeInstanceOf(CkanTransportError);
      expect(err.message).toBe('Request timeout connecting to https://www.dati.gov.it/opendata');
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('Workers: a connection dropped while reading the body gets the unreachable hint', async () => {
    const fetchMock = vi.fn(async () => new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(new Error('Network connection lost.'));
        }
      }),
      { status: 200 }
    ));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);

      expect(err).toBeInstanceOf(CkanTransportError);
      expect(err.message).toBe('Network error: Network connection lost.');
      expect(formatCkanError(err, 'ckan_package_search')).toContain('Portal unreachable');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('403 on datastore_search_sql names the rewrite of the refused function (#627)', () => {
    const refusedBy = (fn: string) => new CkanApiError(
      `CKAN API error (403): Accès non autorisé: Not authorized to call function ${fn}`, 403, 'datastore_search_sql',
      'https://donnees.montreal.ca', `Accès non autorisé: Not authorized to call function ${fn}`
    );
    const cases: [string, string][] = [
      // COUNT, not SUM: on no rows SUM gives NULL and COUNT gives 0 (checked on Montréal)
      ['FILTER', 'COUNT(CASE WHEN cond THEN 1 END)'],
      ['nullif', 'CASE WHEN a = b THEN NULL ELSE a END'],
      ['COALESCE', 'CASE WHEN a IS NULL THEN b ELSE a END'],
      ['CAST', 'x::float'],
      ['trim', 'btrim(x)'],
      ['extract', "date_part('year', d)"],
    ];
    it.each(cases)('%s', (fn, rewrite) => {
      const hint = formatCkanError(refusedBy(fn), 'ckan_datastore_search_sql');
      expect(hint).toContain('not permitted on this portal');
      expect(hint).toContain(rewrite);
      expect(hint).toContain('Test one query before sending several');
      expect(summarizeToolError(hint).error_kind).toBe('upstream_http');
    });

    it.each(['pg_catalog', 'constructor', '__proto__', 'toString'])('an unknown function (%s) keeps the generic advice with the CAST rewrite', (fn) => {
      const hint = formatCkanError(refusedBy(fn), 'ckan_datastore_search_sql');
      expect(hint).toContain('Rewrite the query without it');
      expect(hint).toContain('"col"::float');
      expect(hint).toContain('Test one query before sending several');
    });

    it('no rewrite for a 403 on another action', () => {
      const err = new CkanApiError('CKAN API error (403): x', 403, 'datastore_search', undefined, 'Not authorized to call function trim');
      expect(formatCkanError(err, 'ckan_datastore_search')).not.toContain('btrim');
    });
  });

  it('Workers: a CKAN error body reaches the message instead of the status text', async () => {
    const body = { success: false, error: { __type: 'Authorization Error', message: 'Not authorized to call function NULLIF' } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 403, statusText: 'Forbidden' })));
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.donneesquebec.ca/recherche', 'datastore_search_sql', {}, { cache: false, rateLimit: false }
      ).catch(e => e);
      expect(err).toBeInstanceOf(CkanApiError);
      expect(err.message).toBe('CKAN API error (403): Not authorized to call function NULLIF');
      expect(formatCkanError(err, 'ckan_datastore_search_sql')).toContain('not permitted on this portal');
      // NULLIF gets its own rewrite (#627)
      expect(formatCkanError(err, 'ckan_datastore_search_sql')).toContain('CASE WHEN a = b THEN NULL ELSE a END');
      // The telemetry classifies on the whole text: the hint must not read as `not_allowed`.
      expect(summarizeToolError(formatCkanError(err, 'ckan_datastore_search_sql')).error_kind).toBe('upstream_http');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Workers: an error body without Content-Length is read only up to 64 KB', async () => {
    // A portal can stream an endless error body: reading it whole could exhaust memory.
    let pulls = 0;
    const chunk = new Uint8Array(16 * 1024).fill(120);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      new ReadableStream({ pull(controller) { pulls++; controller.enqueue(chunk); } }),
      { status: 500, statusText: 'Internal Server Error' }
    )));
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);
      expect(err.message).toBe('CKAN API error (500): Internal Server Error');
      expect(pulls).toBeLessThan(10);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Workers: a 403 HTML page is reported as bot protection, body not reflected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!DOCTYPE html><title>Just a moment...</title>', { status: 403, statusText: 'Forbidden' })));
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://data.forest.go.th', 'package_search', {}, { cache: false, rateLimit: false }
      ).catch(e => e);
      expect(err.message).toBe('CKAN API error (403): Forbidden');
      const text = formatCkanError(err, 'ckan_package_search');
      expect(text).toContain('bot protection');
      expect(text).not.toContain('Just a moment');
      expect(summarizeToolError(text).error_kind).toBe('upstream_http');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Workers: an SSRF guard failure keeps its own message, not the unreachable hint', async () => {
    const fetchMock = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { Location: 'http://169.254.169.254/latest/meta-data/' }
    }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('process', { ...process, env: process.env, versions: {} });
    try {
      const err = await makeCkanRequest(
        'https://www.dati.gov.it/opendata', 'status_show', {}, { cache: false, rateLimit: false }
      ).catch(e => e);

      expect(err).not.toBeInstanceOf(CkanTransportError);
      expect(formatCkanError(err, 'ckan_package_search')).not.toContain('Portal unreachable');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a transport error to a portal that moved gets the migration notice instead', () => {
    const err = new CkanTransportError('Request timeout connecting to https://catalog.data.gov', 'https://catalog.data.gov');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result).toContain('stopped being a CKAN portal');
    expect(result).not.toContain('Portal unreachable');
  });

  it('409 on datastore_search_sql points at the SQL, not at conflicting parameters', () => {
    const err = new CkanApiError('CKAN API error (409): query: column "anno" does not exist', 409, 'datastore_search_sql', undefined, 'query: column "anno" does not exist');
    const text = formatCkanError(err, 'ckan_datastore_search_sql');
    expect(text).toContain('SQL');
    expect(text).not.toContain('parameters may conflict');
  });

  it.each([
    ['unquoted capital letters', '(psycopg2.errors.UndefinedColumn) column "sezione" does not exist'],
    ['unquoted spaces', '(psycopg2.errors.SyntaxError) syntax error at or near "struttura"']
  ])('409 on datastore_search_sql with %s tells to double-quote column names', (_label, reason) => {
    const err = new CkanApiError(`CKAN API error (409): query: ${reason}`, 409, 'datastore_search_sql', undefined, `query: ${reason}`);
    const text = formatCkanError(err, 'ckan_datastore_search_sql');
    expect(text).toContain('must be in double quotes');
    expect(text).toContain('limit: 0');
  });

  it('409 SQL syntax error also tells to write aliases with AS', () => {
    const reason = 'query: (psycopg2.errors.SyntaxError) syntax error at or near "rows"';
    const text = formatCkanError(new CkanApiError(`CKAN API error (409): ${reason}`, 409, 'datastore_search_sql', undefined, reason), 'ckan_datastore_search_sql');
    expect(text).toContain('`COUNT(*) AS n`');
    expect(text).toContain('must be in double quotes');
  });

  it.each([undefined, 'Rate limited'])('429 tells to wait and send calls one at a time (CKAN reason: %s)', (reason) => {
    const text = formatCkanError(new CkanApiError('CKAN API error (429): Too Many Requests', 429, 'datastore_search', undefined, reason), 'ckan_datastore_search');
    expect(text).toContain('limiting requests');
    expect(text).toContain('one at a time');
  });

  it('403 on package_show with a CKAN reason says the dataset is not public', () => {
    const reason = "Accès non autorisé: L'utilisateur n'est pas autorisé à lire le jeu de données x";
    const text = formatCkanError(new CkanApiError(`CKAN API error (403): ${reason}`, 403, 'package_show', undefined, reason), 'ckan_package_show');
    expect(text).toContain('not public on this portal');
    expect(text).not.toContain('firewall');
  });

  it('403 on package_show without a CKAN reason stays a firewall refusal', () => {
    const text = formatCkanError(new CkanApiError('CKAN API error (403): Forbidden', 403, 'package_show'), 'ckan_package_show');
    expect(text).toContain('firewall');
    expect(text).not.toContain('not public');
  });

  it('409 on datastore_search_sql for another reason keeps the generic SQL hint', () => {
    const err = new CkanApiError('CKAN API error (409): query: permission denied for relation x', 409, 'datastore_search_sql', undefined, 'query: permission denied for relation x');
    const text = formatCkanError(err, 'ckan_datastore_search_sql');
    expect(text).toContain('The portal rejected the SQL');
    expect(text).not.toContain('double quotes');
  });

  it('500 mentions portal internal error', () => {
    const err = new CkanApiError('CKAN API error (500): Internal Server Error', 500, 'package_search');
    const result = formatCkanError(err, 'ckan_package_search');
    expect(result).toContain('internal error');
  });

  it('status=undefined mentions success=false', () => {
    const err = new CkanApiError('CKAN API returned success=false: {}', undefined, 'organization_list');
    const result = formatCkanError(err, 'ckan_organization_list');
    expect(result).toContain('success=false');
  });

  it('plain Error returns original message unchanged', () => {
    const err = new Error('network failure');
    const result = formatCkanError(err, 'any_tool');
    expect(result).toBe('network failure');
  });

  it('non-Error value returns String()', () => {
    const result = formatCkanError('something went wrong', 'any_tool');
    expect(result).toBe('something went wrong');
  });
});
