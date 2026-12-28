export function isValidIpv4(ip: string): boolean {
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

export function ipToInt(ip: string): number {
  const parts = ip.trim().split('.').map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

export function intToIp(num: number): string {
  return [
    (num >>> 24) & 255,
    (num >>> 16) & 255,
    (num >>> 8) & 255,
    num & 255,
  ].join('.');
}

export function cidrToMask(cidr: number): string {
  const safe = Math.max(0, Math.min(32, Math.floor(cidr)));
  const mask = safe === 0 ? 0 : (0xffffffff << (32 - safe)) >>> 0;
  return intToIp(mask);
}

export function cidrToWildcard(cidr: number): string {
  const safe = Math.max(0, Math.min(32, Math.floor(cidr)));
  const mask = safe === 0 ? 0 : (0xffffffff << (32 - safe)) >>> 0;
  return intToIp((~mask) >>> 0);
}

export function maskToCidr(mask: string): number | null {
  if (!isValidIpv4(mask)) return null;
  const n = ipToInt(mask);
  const bin = n.toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bin)) return null;
  return bin.indexOf('0') === -1 ? 32 : bin.indexOf('0');
}

export interface SubnetInfo {
  ip: string;
  cidr: number;
  mask: string;
  wildcard: string;
  network: string;
  broadcast: string;
  firstHost: string;
  lastHost: string;
  totalAddresses: number;
  usableHosts: number;
  networkInt: number;
  broadcastInt: number;
  ipClass: string;
  isPrivate: boolean;
}

export function calculateSubnet(ip: string, cidr: number): SubnetInfo | null {
  if (!isValidIpv4(ip) || cidr < 0 || cidr > 32) return null;
  const ipNum = ipToInt(ip);
  const maskNum = cidr === 0 ? 0 : (0xffffffff << (32 - cidr)) >>> 0;
  const networkInt = (ipNum & maskNum) >>> 0;
  const wildcardInt = (~maskNum) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalAddresses = Math.pow(2, 32 - cidr);
  const usableHosts =
    cidr === 32 ? 1 : cidr === 31 ? 2 : Math.max(0, totalAddresses - 2);

  const firstHost =
    cidr >= 31 ? intToIp(networkInt) : intToIp((networkInt + 1) >>> 0);
  const lastHost =
    cidr >= 31 ? intToIp(broadcastInt) : intToIp((broadcastInt - 1) >>> 0);

  const firstOctet = (ipNum >>> 24) & 255;
  const secondOctet = (ipNum >>> 16) & 255;
  let ipClass = 'A';
  if (firstOctet >= 128 && firstOctet <= 191) ipClass = 'B';
  else if (firstOctet >= 192 && firstOctet <= 223) ipClass = 'C';
  else if (firstOctet >= 224 && firstOctet <= 239) ipClass = 'D (Multicast)';
  else if (firstOctet >= 240) ipClass = 'E (Réservé)';

  const isPrivate =
    firstOctet === 10 ||
    (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
    (firstOctet === 192 && secondOctet === 168);

  return {
    ip: ip.trim(),
    cidr,
    mask: intToIp(maskNum),
    wildcard: intToIp(wildcardInt),
    network: intToIp(networkInt),
    broadcast: intToIp(broadcastInt),
    firstHost,
    lastHost,
    totalAddresses,
    usableHosts,
    networkInt,
    broadcastInt,
    ipClass,
    isPrivate,
  };
}

export function isIpInSubnet(ip: string, networkIp: string, cidr: number): boolean {
  if (!isValidIpv4(ip) || !isValidIpv4(networkIp)) return false;
  const info = calculateSubnet(networkIp, cidr);
  if (!info) return false;
  const val = ipToInt(ip);
  return val >= info.networkInt && val <= info.broadcastInt;
}

export function subnetsOverlap(
  ipA: string,
  cidrA: number,
  ipB: string,
  cidrB: number
): boolean {
  const a = calculateSubnet(ipA, cidrA);
  const b = calculateSubnet(ipB, cidrB);
  if (!a || !b) return false;
  return a.networkInt <= b.broadcastInt && b.networkInt <= a.broadcastInt;
}

/**
 * Given a /30 or /31 tunnel IP, compute the opposite peer IP automatically.
 */
export function deducePeerIp(localIp: string, cidr: number): string | null {
  if (!isValidIpv4(localIp)) return null;
  if (cidr !== 30 && cidr !== 31) return null;
  const sub = calculateSubnet(localIp, cidr);
  if (!sub) return null;
  const current = ipToInt(localIp);
  if (cidr === 30) {
    const first = (sub.networkInt + 1) >>> 0;
    const second = (sub.networkInt + 2) >>> 0;
    if (current === first) return intToIp(second);
    if (current === second) return intToIp(first);
    return intToIp(first);
  }
  const first = sub.networkInt;
  const second = (sub.networkInt + 1) >>> 0;
  return current === first ? intToIp(second) : intToIp(first);
}

/**
 * Generate a list of /30 point-to-point pairs from a base subnet CIDR (e.g. 10.255.0.0/24).
 */
export function generatePointToPointPairs(
  baseNetwork: string,
  baseCidr: number,
  limit = 16
): Array<{ index: number; subnet: string; hubIp: string; spokeIp: string }> {
  const sub = calculateSubnet(baseNetwork, baseCidr);
  if (!sub || baseCidr > 30) return [];
  const pairs: Array<{ index: number; subnet: string; hubIp: string; spokeIp: string }> = [];
  const totalBlocks = Math.floor(sub.totalAddresses / 4);
  const count = Math.min(limit, totalBlocks);
  for (let i = 0; i < count; i++) {
    const netInt = (sub.networkInt + i * 4) >>> 0;
    pairs.push({
      index: i + 1,
      subnet: `${intToIp(netInt)}/30`,
      hubIp: intToIp((netInt + 1) >>> 0),
      spokeIp: intToIp((netInt + 2) >>> 0),
    });
  }
  return pairs;
}

export function parseCidrString(input: string): { ip: string; cidr: number } | null {
  const cleaned = input.trim();
  const [ipPart, cidrPart] = cleaned.split('/');
  if (!ipPart || !isValidIpv4(ipPart)) return null;
  if (cidrPart === undefined) return { ip: ipPart, cidr: 24 };
  const cidrNum = Number(cidrPart);
  if (!Number.isInteger(cidrNum) || cidrNum < 0 || cidrNum > 32) return null;
  return { ip: ipPart, cidr: cidrNum };
}

export function computeRecommendedMtu(useIpsec: boolean, ipsecMode: 'transport' | 'tunnel'): {
  mtu: number;
  tcpMss: number;
} {
  // Ethernet 1500 - IP(20) - GRE(24) - optional IPsec overhead
  if (!useIpsec) {
    return { mtu: 1456, tcpMss: 1416 };
  }
  if (ipsecMode === 'transport') {
    return { mtu: 1400, tcpMss: 1360 };
  }
  return { mtu: 1380, tcpMss: 1340 };
}

/**
 * Compute Huawei CAR burst sizes (bytes) from CIR/PIR in kbps.
 * Matches legacy formula: cbs = floor((cir / 8) * 125), pbs = floor((pir / 8) * 250).
 */
export function calculateHuaweiBurstValues(cirKbps: number, pirKbps: number): {
  cbs: number;
  pbs: number;
} {
  const safeCir = Math.max(0, Number(cirKbps) || 0);
  const safePir = Math.max(safeCir, Number(pirKbps) || 0);
  return {
    cbs: Math.floor((safeCir / 8) * 125),
    pbs: Math.floor((safePir / 8) * 250),
  };
}
