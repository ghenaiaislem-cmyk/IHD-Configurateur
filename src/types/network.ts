export type Vendor = 'huawei' | 'fortinet';

export type ActiveTab = 'configurator' | 'console' | 'sites' | 'tools';

export type ConfigSectionId =
  | 'system'
  | 'lan'
  | 'wan'
  | 'sim'
  | 'gre'
  | 'ipsec'
  | 'qos'
  | 'routing'
  | 'security';

export interface SystemConfig {
  hostname: string;
  domainName: string;
  timezone: string;
  timezoneOffset: string; // e.g. "+01:00"
  ntpServers: string; // comma-separated
  dnsPrimary: string;
  dnsSecondary: string;
  adminUser: string;
  adminPassword: string;
  opsUser: string;
  opsPassword: string;
  dnsProxyEnable: boolean;
  enableBanner: boolean;
  bannerText: string;
}

export interface LanConfig {
  enabled: boolean;
  interfaceName: string;
  vlanId: string; // optional VLAN id
  ipAddress: string;
  cidr: number;
  description: string;
  dhcpEnabled: boolean;
  dhcpStart: string;
  dhcpEnd: string;
  dhcpLeaseDays: number;
  dhcpDnsPrimary: string;
  dhcpDnsSecondary: string;
}

export type WanMode = 'static' | 'dhcp' | 'pppoe';

export interface WanConfig {
  enabled: boolean;
  interfaceName: string;
  vlanId: string;
  mode: WanMode;
  ipAddress: string;
  cidr: number;
  gateway: string;
  pppoeUser: string;
  pppoePassword: string;
  natEnabled: boolean;
  defaultRouteMetric: number;
  description: string;
}

export type SimIpMode = 'dynamic' | 'static';
export type SimAuthMode = 'none' | 'pap' | 'chap';

export interface SimSlot {
  id: 'sim1' | 'sim2';
  enabled: boolean;
  label: string;
  interfaceName: string;
  operator: string;
  apn: string;
  username: string;
  password: string;
  authMode: SimAuthMode;
  pinCode: string;
  ipMode: SimIpMode;
  staticIp: string;
  cidr: number;
  gateway: string;
  natEnabled: boolean;
  routeMetric: number; // preference / distance (60 primary, 70/80 backup)
  networkType: 'auto' | 'lte-only' | '3g-4g';
  description: string;
  tcpAdjustMss?: number; // e.g. 1200 on Huawei Cellular0/0/0
  autodialTimer?: number; // e.g. 10
  modemAutoRecovery?: boolean; // modem reboot on dial fail / unavailable
  dynamicGateway?: boolean; // FortiGate set dynamic-gateway enable
}

export interface SimConfig {
  enabled: boolean;
  failoverEnabled: boolean;
  nqaProbeTarget: string; // e.g. 8.8.8.8 for link monitor / NQA
  probeIntervalSec: number;
  sim1: SimSlot;
  sim2: SimSlot;
}

export type GreSourceType = 'sim1' | 'sim2' | 'wan' | 'custom';

export interface GreTunnel {
  id: string;
  enabled: boolean;
  index: number; // Huawei Tunnel0/0/{index}
  name: string; // FortiGate gre interface name
  description: string;
  sourceType: GreSourceType;
  sourceInterface: string;
  sourceIp: string;
  destinationIp: string; // Remote peer public/transport IP
  tunnelIp: string; // Local tunnel IP
  tunnelCidr: number; // Usually 30
  peerTunnelIp: string; // Remote tunnel IP
  greKey: string; // Optional numeric key
  mtu: number;
  tcpMss: number;
  keepaliveEnabled: boolean;
  keepaliveInterval: number;
  keepaliveRetry: number;
  protectWithIpsec: boolean;
}

export interface IpsecConfig {
  enabled: boolean;
  psk: string;
  ikeVersion: 'v2' | 'v1';
  encryption: 'aes-256' | 'aes-128';
  hash: 'sha2-256' | 'sha2-512' | 'sha1';
  dhGroup: '14' | '19' | '20' | '5';
  mode: 'transport' | 'tunnel';
  dpdEnabled: boolean;
  lifetimeSeconds: number;
}

export interface StaticRoute {
  id: string;
  enabled: boolean;
  destination: string;
  cidr: number;
  nextHop: string;
  outInterface: string; // optional or GRE tunnel ref
  metric: number;
  description: string;
}

export interface OspfConfig {
  enabled: boolean;
  processId: number;
  routerId: string;
  areaId: string;
  networks: string; // newline-separated CIDRs like 192.168.10.0/24
  redistributeStatic: boolean;
}

export interface PortForward {
  id: string;
  enabled: boolean;
  name: string;
  protocol: 'tcp' | 'udp';
  inInterface: string;
  externalPort: number;
  internalIp: string;
  internalPort: number;
}

export interface QosConfig {
  enabled: boolean;
  policyName: string; // e.g. LIMITATION (Huawei) / LIMIT (Fortinet)
  cirKbps: number; // Guaranteed bandwidth (kbps)
  pirKbps: number; // Maximum bandwidth (kbps)
  applyLimitOnPorts: number; // Huawei GE0/0/0 .. GE0/0/(n-1), 0..9
}

export interface WlanConfig {
  enabled: boolean;
  ssid: string;
  wifiPsk: string;
}

export interface SnmpCommunity {
  id: string;
  name: string;
  hosts: string; // comma-separated IPv4 list for ACL 2000 / FortiGate hosts
}

export interface SecurityConfig {
  sshEnabled: boolean;
  sshPort: number;
  httpsMgmtEnabled: boolean;
  snmpEnabled: boolean;
  snmpVersion: 'v2c' | 'v3';
  snmpCommunity: string;
  snmpDescription: string;
  snmpCommunities: SnmpCommunity[];
  syslogEnabled: boolean;
  syslogServer: string;
  allowLanToGre: boolean;
  allowLanToInternet: boolean;
  allowGreToLan: boolean;
  allowPingOnWan: boolean;
  autoSaveHuawei: boolean;
}

export interface RouterConfig {
  vendor: Vendor;
  model: string;
  siteName: string;
  siteCode: string;
  notes: string;
  system: SystemConfig;
  lan: LanConfig;
  wan: WanConfig;
  sim: SimConfig;
  greTunnels: GreTunnel[];
  ipsec: IpsecConfig;
  qos: QosConfig;
  wlan: WlanConfig;
  staticRoutes: StaticRoute[];
  ospf: OspfConfig;
  portForwards: PortForward[];
  security: SecurityConfig;
}

export interface HardwareModel {
  id: string;
  vendor: Vendor;
  name: string;
  series: string;
  lanInterface: string;
  wanInterface: string;
  sim1Interface: string;
  sim2Interface: string;
  consoleBaud: number;
  supportsDualSim: boolean;
  notes: string;
}

export interface GeneratedSection {
  id: string;
  title: string;
  lines: string[];
}

export interface GeneratedConfig {
  vendor: Vendor;
  fileName: string;
  sections: GeneratedSection[];
  fullText: string;
  lineCount: number;
  commandCount: number;
}

export type IssueSeverity = 'error' | 'warning';

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  section: ConfigSectionId;
  field: string;
  message: string;
}

export interface SavedSite {
  id: string;
  updatedAt: string;
  config: RouterConfig;
}

export type BaudRate = 9600 | 19200 | 38400 | 57600 | 115200;

export type ConfirmPromptMode = 'auto_y' | 'ask' | 'auto_n';

export interface SerialSettings {
  baudRate: BaudRate;
  dataBits: 7 | 8;
  stopBits: 1 | 2;
  parity: 'none' | 'even' | 'odd';
  flowControl: 'none' | 'hardware';
  lineDelayMs: number;
  stopOnError: boolean;
  waitForPrompt: boolean;
  promptTimeoutMs: number;
  confirmMode: ConfirmPromptMode;
  autoHandleMoreAndEnter: boolean;
  sendPreCommands: boolean;
  sendSaveCommand: boolean;
  echoTx: boolean;
}

export type ConsoleLineType = 'rx' | 'tx' | 'sys' | 'err' | 'ok' | 'warn';

export interface ConsoleLogEntry {
  id: number;
  timestamp: string;
  type: ConsoleLineType;
  text: string;
}

export type ConnectionMode = 'disconnected' | 'serial' | 'simulation';

export type PushState = 'idle' | 'running' | 'paused' | 'awaiting_confirm' | 'completed' | 'stopped' | 'error';

export interface PushProgress {
  state: PushState;
  currentLine: number;
  totalLines: number;
  currentCommand: string;
  startedAt: number | null;
  errorCount: number;
  lastError: string | null;
  pendingPrompt: string | null;
}
