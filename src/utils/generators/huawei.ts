import { GeneratedConfig, GeneratedSection, GreTunnel, RouterConfig, SimSlot } from '../../types/network';
import {
  calculateHuaweiBurstValues,
  calculateSubnet,
  cidrToMask,
  cidrToWildcard,
  isValidIpv4,
  parseCidrString,
} from '../ipUtils';

function resolveSourceInterfaceHuawei(config: RouterConfig, tunnel: GreTunnel): string {
  if (tunnel.sourceType === 'sim1') return config.sim.sim1.interfaceName || 'Cellular0/0/0';
  if (tunnel.sourceType === 'sim2') return config.sim.sim2.interfaceName || 'Cellular0/0/1';
  if (tunnel.sourceType === 'wan') return config.wan.interfaceName || 'GigabitEthernet0/0/4';
  return tunnel.sourceInterface || 'Cellular0/0/0';
}

function buildSimSectionHuawei(sim: SimSlot, dialerRuleId: number, config: RouterConfig): string[] {
  const lines: string[] = [];
  const apnName = sim.apn.trim() ? sim.apn.trim().replace(/[^A-Za-z0-9_-]/g, '_') : `apn_${sim.id}`;
  const iface = sim.interfaceName || (sim.id === 'sim1' ? 'Cellular0/0/0' : 'Cellular0/0/1');
  const aclNat = dialerRuleId === 1 ? 2999 : 2998;

  lines.push(`# --- ${sim.label}${sim.operator ? ` (${sim.operator})` : ''} ---`);
  lines.push(`apn profile ${apnName}`);
  lines.push(` apn ${sim.apn || 'internet'}`);
  if (sim.username && sim.password && sim.authMode !== 'none') {
    lines.push(` user name ${sim.username} password cipher ${sim.password} authentication-mode ${sim.authMode}`);
  }
  lines.push(`quit`);
  lines.push(`#`);

  if (sim.natEnabled) {
    lines.push(`acl name ${iface} ${aclNat}`);
    if (config.lan.enabled && isValidIpv4(config.lan.ipAddress)) {
      const lanSub = calculateSubnet(config.lan.ipAddress, config.lan.cidr);
      if (lanSub && !sim.modemAutoRecovery) {
        lines.push(` rule 5 permit source ${lanSub.network} ${lanSub.wildcard}`);
      } else {
        lines.push(` rule 5 permit`);
      }
    } else {
      lines.push(` rule 5 permit`);
    }
    lines.push(`quit`);
    lines.push(`#`);
  }

  lines.push(`dialer-rule`);
  lines.push(` dialer-rule ${dialerRuleId} ip permit`);
  lines.push(`quit`);
  lines.push(`#`);

  lines.push(`interface ${iface}`);
  lines.push(` description ${sim.description || sim.label}`);
  if (sim.tcpAdjustMss && sim.tcpAdjustMss > 0) {
    lines.push(` tcp adjust-mss ${sim.tcpAdjustMss}`);
  }
  if (sim.pinCode) {
    lines.push(` pin verify ${sim.pinCode}`);
  }
  if (sim.networkType === 'lte-only') {
    lines.push(` mode lte lte-only`);
  } else if (sim.networkType === '3g-4g') {
    lines.push(` mode lte auto`);
  }
  lines.push(` dialer enable-circular`);
  lines.push(` dialer-group ${dialerRuleId}`);
  lines.push(` apn-profile ${apnName}`);
  lines.push(` dialer timer autodial ${sim.autodialTimer || 10}`);
  if (sim.natEnabled) {
    lines.push(` nat outbound ${aclNat}`);
  }
  if (sim.modemAutoRecovery) {
    lines.push(` modem auto-recovery dial action modem-reboot fail-times 128`);
    lines.push(` modem auto-recovery services-unavailable action modem-reboot test-times 0 interval 3600`);
  }
  if (sim.ipMode === 'static' && isValidIpv4(sim.staticIp)) {
    lines.push(` ip address ${sim.staticIp} ${cidrToMask(sim.cidr)}`);
  } else {
    lines.push(` ip address negotiate`);
  }
  lines.push(` undo shutdown`);
  lines.push(`quit`);
  lines.push(`#`);

  return lines;
}

export function generateHuaweiConfig(config: RouterConfig): GeneratedConfig {
  const sections: GeneratedSection[] = [];
  const hostname = config.system.hostname.trim() || 'HUAWEI-AR';
  const safeFile = `${hostname.replace(/[^A-Za-z0-9_-]/g, '_')}.cfg`;

  // 1. Header & System & AAA
  const sysLines: string[] = [
    `#`,
    `# Configuration Huawei VRP generee par NetForge`,
    `# Site : ${config.siteName} (${config.siteCode})`,
    `# Modele : ${config.model.toUpperCase()}`,
    `#`,
  ];

  // clock timezone MUST run in User View (<Host>) on Huawei AR VRP
  if (config.system.timezoneOffset) {
    const sign = config.system.timezoneOffset.startsWith('-') ? 'minus' : 'add';
    const cleanOffset = config.system.timezoneOffset.replace(/[+-]/g, '');
    const hhmm = cleanOffset.length === 5 ? `${cleanOffset}:00` : cleanOffset;
    sysLines.push(`clock timezone ${config.system.timezone || 'Algiers'} ${sign} ${hhmm}`);
  } else {
    sysLines.push(`clock timezone Algiers add 01:00:00`);
  }

  sysLines.push(`system-view`);
  sysLines.push(`#`);
  sysLines.push(`sysname ${hostname}`);
  sysLines.push(`#`);

  if (config.system.domainName) {
    sysLines.push(`dns domain ${config.system.domainName}`);
  }
  if (config.system.dnsPrimary || config.system.dnsSecondary) {
    sysLines.push(`dns resolve`);
    if (isValidIpv4(config.system.dnsPrimary)) {
      sysLines.push(`dns server ${config.system.dnsPrimary}`);
    }
    if (isValidIpv4(config.system.dnsSecondary)) {
      sysLines.push(`dns server ${config.system.dnsSecondary}`);
    }
    if (config.system.dnsProxyEnable) {
      sysLines.push(`dns proxy enable`);
    }
  }

  const ntpList = config.system.ntpServers
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const ntp of ntpList) {
    if (isValidIpv4(ntp)) {
      sysLines.push(`ntp-service unicast-server ${ntp}`);
    } else {
      sysLines.push(`ntp-service unicast-peer ${ntp}`);
    }
  }

  if (config.system.enableBanner && config.system.bannerText.trim()) {
    sysLines.push(`header login information "${config.system.bannerText.replace(/"/g, "'")}"`);
  }

  if (config.system.adminUser.trim() || config.system.opsUser.trim()) {
    sysLines.push(`#`);
    sysLines.push(`aaa`);
    sysLines.push(` authentication-scheme default`);
    sysLines.push(`  authentication-mode local`);
    sysLines.push(` authorization-scheme default`);
    sysLines.push(`  authorization-mode local`);
    sysLines.push(` accounting-scheme default`);
    sysLines.push(`  accounting-mode none`);
    sysLines.push(` local-aaa-user password policy administrator`);
    sysLines.push(` domain default`);
    sysLines.push(`  authentication-scheme default`);
    sysLines.push(`  accounting-scheme default`);
    sysLines.push(` domain default_admin`);
    sysLines.push(`  authentication-scheme default`);
    sysLines.push(`  accounting-scheme default`);

    const services: string[] = ['terminal'];
    if (config.security.sshEnabled) services.push('ssh');
    if (config.security.httpsMgmtEnabled) services.push('http');

    if (config.system.adminUser.trim()) {
      const pwd = config.system.adminPassword.trim() || 'ChangeMe!2026';
      sysLines.push(` local-user ${config.system.adminUser.trim()} password irreversible-cipher ${pwd}`);
      sysLines.push(` local-user ${config.system.adminUser.trim()} privilege level 15`);
      sysLines.push(` local-user ${config.system.adminUser.trim()} service-type ${services.join(' ')}`);
    }
    if (config.system.opsUser.trim()) {
      const opsPwd = config.system.opsPassword.trim() || 'ChangeMe!2026';
      sysLines.push(` local-user ${config.system.opsUser.trim()} password irreversible-cipher ${opsPwd}`);
      sysLines.push(` local-user ${config.system.opsUser.trim()} privilege level 15`);
      sysLines.push(` local-user ${config.system.opsUser.trim()} service-type ${services.join(' ')}`);
    }
    sysLines.push(`quit`);
  }

  if (config.security.sshEnabled) {
    sysLines.push(`#`);
    sysLines.push(`ssh server permit interface all`);
    sysLines.push(`stelnet server enable`);
    if (config.security.sshPort && config.security.sshPort !== 22) {
      sysLines.push(`ssh server port ${config.security.sshPort}`);
    }
    sysLines.push(`user-interface con 0`);
    sysLines.push(` authentication-mode aaa`);
    sysLines.push(`user-interface vty 0 4`);
    sysLines.push(` authentication-mode aaa`);
    sysLines.push(` user privilege level 15`);
    sysLines.push(` protocol inbound ssh`);
    sysLines.push(` idle-timeout 15 0`);
    sysLines.push(`quit`);
  }

  sections.push({
    id: 'system',
    title: 'Système & AAA',
    lines: sysLines,
  });

  // 2. QoS Traffic Policy (CIR / PIR / CBS / PBS)
  if (config.qos.enabled) {
    const pName = (config.qos.policyName || 'LIMITATION').replace(/\s+/g, '_');
    const { cbs, pbs } = calculateHuaweiBurstValues(config.qos.cirKbps, config.qos.pirKbps);
    const qosLines: string[] = [
      `#`,
      `# --- Limitation de bande passante (QoS CAR) ---`,
      `traffic classifier ${pName} operator or`,
      ` if-match any`,
      `quit`,
      `traffic behavior ${pName}`,
      ` car cir ${config.qos.cirKbps} pir ${config.qos.pirKbps} cbs ${cbs} pbs ${pbs} mode color-blind green pass yellow pass red discard`,
      `quit`,
      `traffic policy ${pName}`,
      ` classifier ${pName} behavior ${pName} precedence 5`,
      `quit`,
      `#`,
    ];

    const portCount = Math.max(0, Math.min(9, Math.floor(config.qos.applyLimitOnPorts)));
    for (let p = 0; p < portCount; p++) {
      qosLines.push(`interface GigabitEthernet0/0/${p}`);
      qosLines.push(` traffic-policy ${pName} inbound`);
      qosLines.push(` traffic-policy ${pName} outbound`);
      qosLines.push(`quit`);
      qosLines.push(`#`);
    }

    sections.push({
      id: 'qos',
      title: `QoS (${config.qos.cirKbps}/${config.qos.pirKbps} kbps)`,
      lines: qosLines,
    });
  }

  // 3. LAN & DHCP
  if (config.lan.enabled) {
    const lanLines: string[] = [`#`];
    const lanSub = isValidIpv4(config.lan.ipAddress)
      ? calculateSubnet(config.lan.ipAddress, config.lan.cidr)
      : null;

    if (config.lan.dhcpEnabled) {
      lanLines.push(`dhcp enable`);
      lanLines.push(`#`);
    }

    if (config.lan.vlanId.trim()) {
      const vid = config.lan.vlanId.trim();
      lanLines.push(`vlan batch ${vid}`);
      lanLines.push(`#`);
      lanLines.push(`interface Vlanif${vid}`);
    } else {
      lanLines.push(`interface ${config.lan.interfaceName || 'Vlanif1'}`);
    }

    lanLines.push(` description ${config.lan.description || 'LAN Utilisateurs'}`);
    if (isValidIpv4(config.lan.ipAddress)) {
      lanLines.push(` ip address ${config.lan.ipAddress} ${cidrToMask(config.lan.cidr)}`);
    }
    if (config.lan.dhcpEnabled) {
      lanLines.push(` dhcp select global`);
    }
    lanLines.push(`quit`);

    if (config.lan.dhcpEnabled && lanSub) {
      lanLines.push(`#`);
      lanLines.push(`ip pool LAN_POOL`);
      lanLines.push(` gateway-list ${config.lan.ipAddress}`);
      lanLines.push(` network ${lanSub.network} mask ${lanSub.mask}`);
      if (isValidIpv4(config.lan.dhcpStart) && isValidIpv4(config.lan.dhcpEnd)) {
        const startOct = config.lan.dhcpStart.split('.').map(Number);
        const endOct = config.lan.dhcpEnd.split('.').map(Number);
        const netOct = lanSub.network.split('.').map(Number);
        if (startOct[3] > netOct[3] + 1 && startOct[3] - 1 >= 1) {
          lanLines.push(
            ` excluded-ip-address ${netOct[0]}.${netOct[1]}.${netOct[2]}.${netOct[3] + 1} ${startOct[0]}.${startOct[1]}.${startOct[2]}.${startOct[3] - 1}`
          );
        }
        const bcastOct = lanSub.broadcast.split('.').map(Number);
        if (endOct[3] < bcastOct[3] - 1) {
          lanLines.push(
            ` excluded-ip-address ${endOct[0]}.${endOct[1]}.${endOct[2]}.${endOct[3] + 1} ${bcastOct[0]}.${bcastOct[1]}.${bcastOct[2]}.${bcastOct[3] - 1}`
          );
        }
      }
      const dnsParts = [config.lan.dhcpDnsPrimary, config.lan.dhcpDnsSecondary].filter((d) =>
        isValidIpv4(d)
      );
      if (dnsParts.length > 0) {
        lanLines.push(` dns-list ${dnsParts.join(' ')}`);
      }
      lanLines.push(` lease day ${config.lan.dhcpLeaseDays || 1} hour 0 minute 0`);
      lanLines.push(`quit`);
    }

    sections.push({
      id: 'lan',
      title: 'LAN & DHCP',
      lines: lanLines,
    });
  }

  // 4. WAN Filaire
  if (config.wan.enabled) {
    const wanLines: string[] = [`#`];
    const wanIface = config.wan.vlanId.trim()
      ? `${config.wan.interfaceName}.${config.wan.vlanId.trim()}`
      : config.wan.interfaceName || 'GigabitEthernet0/0/4';

    if (config.wan.natEnabled && config.lan.enabled && isValidIpv4(config.lan.ipAddress)) {
      const lanSub = calculateSubnet(config.lan.ipAddress, config.lan.cidr);
      if (lanSub) {
        wanLines.push(`acl number 2001`);
        wanLines.push(` description NAT_OUT_WAN`);
        wanLines.push(` rule 5 permit source ${lanSub.network} ${lanSub.wildcard}`);
        wanLines.push(`quit`);
        wanLines.push(`#`);
      }
    }

    if (config.wan.mode === 'pppoe') {
      wanLines.push(`dialer-rule`);
      wanLines.push(` dialer-rule 10 ip permit`);
      wanLines.push(`quit`);
      wanLines.push(`interface Dialer10`);
      wanLines.push(` link-protocol ppp`);
      wanLines.push(` ppp chap user ${config.wan.pppoeUser}`);
      wanLines.push(` ppp chap password cipher ${config.wan.pppoePassword || 'CHANGE_ME'}`);
      wanLines.push(` ip address ppp-negotiate`);
      wanLines.push(` dialer user ${config.wan.pppoeUser}`);
      wanLines.push(` dialer bundle 10`);
      wanLines.push(` dialer-group 10`);
      if (config.wan.natEnabled) wanLines.push(` nat outbound 2001`);
      wanLines.push(` tcp adjust-mss 1452`);
      wanLines.push(`quit`);
      wanLines.push(`interface ${wanIface}`);
      wanLines.push(` description ${config.wan.description || 'WAN PPPoE'}`);
      wanLines.push(` pppoe-client dial-bundle-number 10`);
      wanLines.push(` undo shutdown`);
      wanLines.push(`quit`);
    } else {
      wanLines.push(`interface ${wanIface}`);
      wanLines.push(` description ${config.wan.description || 'WAN Principale'}`);
      if (config.wan.vlanId.trim()) {
        wanLines.push(` dot1q termination vid ${config.wan.vlanId.trim()}`);
        wanLines.push(` arp broadcast enable`);
      }
      if (config.wan.mode === 'static' && isValidIpv4(config.wan.ipAddress)) {
        wanLines.push(` ip address ${config.wan.ipAddress} ${cidrToMask(config.wan.cidr)}`);
      } else {
        wanLines.push(` ip address dhcp-alloc`);
      }
      if (config.wan.natEnabled) wanLines.push(` nat outbound 2001`);
      wanLines.push(` undo shutdown`);
      wanLines.push(`quit`);
    }

    sections.push({
      id: 'wan',
      title: 'WAN Filaire',
      lines: wanLines,
    });
  }

  // 5. Cellulaire / SIM
  if (config.sim.enabled) {
    const simLines: string[] = [`#`];
    if (config.sim.sim1.enabled) {
      simLines.push(...buildSimSectionHuawei(config.sim.sim1, 1, config));
    }
    if (config.sim.sim2.enabled) {
      simLines.push(...buildSimSectionHuawei(config.sim.sim2, 2, config));
    }

    if (config.sim.failoverEnabled && config.sim.sim1.enabled && config.sim.sim2.enabled) {
      const target = isValidIpv4(config.sim.nqaProbeTarget) ? config.sim.nqaProbeTarget : '8.8.8.8';
      simLines.push(`# --- Detection de panne NQA (Failover SIM 1 -> SIM 2) ---`);
      simLines.push(`nqa test-instance admin sim1_probe`);
      simLines.push(` test-type icmp`);
      simLines.push(` destination-address ipv4 ${target}`);
      simLines.push(` source-interface ${config.sim.sim1.interfaceName || 'Cellular0/0/0'}`);
      simLines.push(` frequency ${config.sim.probeIntervalSec || 10}`);
      simLines.push(` probe-count 3`);
      simLines.push(` start now`);
      simLines.push(`quit`);
    }

    if (simLines.length > 1) {
      sections.push({
        id: 'sim',
        title: 'Cellulaire 4G / Dual SIM',
        lines: simLines,
      });
    }
  }

  // 6. IPsec Profiles
  const ipsecTunnels = config.greTunnels.filter((t) => t.enabled && t.protectWithIpsec);
  if (config.ipsec.enabled && ipsecTunnels.length > 0) {
    const ipsecLines: string[] = [
      `#`,
      `# --- Profil IPsec IKE${config.ipsec.ikeVersion} pour protection GRE ---`,
      `ike proposal 10`,
      ` encryption-algorithm ${config.ipsec.encryption}`,
      ` dh group${config.ipsec.dhGroup}`,
      ` authentication-algorithm ${config.ipsec.hash}`,
      ` integrity-algorithm hmac-${config.ipsec.hash}`,
      ` sa duration ${config.ipsec.lifetimeSeconds || 3600}`,
      `quit`,
      `#`,
      `ipsec proposal NETFORGE_PROP`,
      ` esp authentication-algorithm ${config.ipsec.hash}`,
      ` esp encryption-algorithm ${config.ipsec.encryption}`,
      ` encapsulation-mode ${config.ipsec.mode}`,
      `quit`,
      `#`,
    ];

    for (const t of ipsecTunnels) {
      const peerName = `peer_gre_${t.index}`;
      const profileName = `prof_gre_${t.index}`;
      ipsecLines.push(`ike peer ${peerName}`);
      ipsecLines.push(` undo version 1`);
      ipsecLines.push(config.ipsec.ikeVersion === 'v1' ? ` version 1` : ` version 2`);
      ipsecLines.push(` pre-shared-key cipher ${config.ipsec.psk || 'CHANGE_ME'}`);
      ipsecLines.push(` ike-proposal 10`);
      if (isValidIpv4(t.destinationIp)) {
        ipsecLines.push(` remote-address ${t.destinationIp}`);
      }
      if (config.ipsec.dpdEnabled) {
        ipsecLines.push(` dpd type periodic`);
        ipsecLines.push(` dpd idle-time 30`);
        ipsecLines.push(` dpd retransmit-interval 5`);
      }
      ipsecLines.push(`quit`);
      ipsecLines.push(`ipsec profile ${profileName}`);
      ipsecLines.push(` ike-peer ${peerName}`);
      ipsecLines.push(` proposal NETFORGE_PROP`);
      ipsecLines.push(`quit`);
      ipsecLines.push(`#`);
    }

    sections.push({
      id: 'ipsec',
      title: 'IPsec (Protection GRE)',
      lines: ipsecLines,
    });
  }

  // 7. GRE Tunnels
  const activeGre = config.greTunnels.filter((t) => t.enabled);
  if (activeGre.length > 0) {
    const greLines: string[] = [`#`];
    for (const t of activeGre) {
      const srcIf = resolveSourceInterfaceHuawei(config, t);
      greLines.push(`interface Tunnel0/0/${t.index}`);
      greLines.push(` description ${t.description || `Tunnel GRE ${t.name}`}`);
      if (isValidIpv4(t.tunnelIp)) {
        greLines.push(` ip address ${t.tunnelIp} ${cidrToMask(t.tunnelCidr)}`);
      }
      greLines.push(` tunnel-protocol gre`);
      if (t.sourceType === 'custom' && isValidIpv4(t.sourceIp)) {
        greLines.push(` source ${t.sourceIp}`);
      } else {
        greLines.push(` source ${srcIf}`);
      }
      if (isValidIpv4(t.destinationIp)) {
        greLines.push(` destination ${t.destinationIp}`);
      }
      if (t.greKey.trim()) {
        greLines.push(` gre key ${t.greKey.trim()}`);
      }
      if (t.keepaliveEnabled) {
        greLines.push(` keepalive period ${t.keepaliveInterval || 5} retry-times ${t.keepaliveRetry || 3}`);
      }
      if (t.mtu) {
        greLines.push(` mtu ${t.mtu}`);
      }
      if (t.tcpMss) {
        greLines.push(` tcp adjust-mss ${t.tcpMss}`);
      }
      if (config.ipsec.enabled && t.protectWithIpsec) {
        greLines.push(` ipsec profile prof_gre_${t.index}`);
      }
      greLines.push(`quit`);
      greLines.push(`#`);
    }

    sections.push({
      id: 'gre',
      title: `Tunnels GRE (${activeGre.length})`,
      lines: greLines,
    });
  }

  // 8. Routing
  const routeLines: string[] = [`#`];
  if (config.wan.enabled) {
    if (config.wan.mode === 'pppoe') {
      routeLines.push(`ip route-static 0.0.0.0 0.0.0.0 Dialer10 preference ${config.wan.defaultRouteMetric || 60} description DEFAULT_WAN_PPPOE`);
    } else if (config.wan.mode === 'static' && isValidIpv4(config.wan.gateway)) {
      routeLines.push(`ip route-static 0.0.0.0 0.0.0.0 ${config.wan.gateway} preference ${config.wan.defaultRouteMetric || 60} description DEFAULT_WAN`);
    }
  }
  if (config.sim.enabled && config.sim.sim1.enabled) {
    const useNqa = config.sim.failoverEnabled && config.sim.sim2.enabled;
    const target =
      config.sim.sim1.ipMode === 'static' && isValidIpv4(config.sim.sim1.gateway)
        ? config.sim.sim1.gateway
        : config.sim.sim1.interfaceName || 'Cellular0/0/0';
    routeLines.push(
      `ip route-static 0.0.0.0 0.0.0.0 ${target}${useNqa ? ` preference ${config.sim.sim1.routeMetric || 60} track nqa admin sim1_probe` : config.sim.sim2.enabled ? ` preference ${config.sim.sim1.routeMetric || 60}` : ''}`
    );
  }
  if (config.sim.enabled && config.sim.sim2.enabled) {
    const target =
      config.sim.sim2.ipMode === 'static' && isValidIpv4(config.sim.sim2.gateway)
        ? config.sim.sim2.gateway
        : config.sim.sim2.interfaceName || 'Cellular0/0/1';
    routeLines.push(
      `ip route-static 0.0.0.0 0.0.0.0 ${target} preference ${config.sim.sim2.routeMetric || 70} description DEFAULT_SIM2_BACKUP`
    );
  }

  for (const rt of config.staticRoutes.filter((r) => r.enabled)) {
    if (!isValidIpv4(rt.destination)) continue;
    const mask = cidrToMask(rt.cidr);
    const parts = ['ip route-static', rt.destination, mask];
    if (rt.outInterface.trim()) parts.push(rt.outInterface.trim());
    if (isValidIpv4(rt.nextHop)) parts.push(rt.nextHop);
    if (rt.metric && rt.metric !== 60) parts.push(`preference ${rt.metric}`);
    if (rt.description.trim()) parts.push(`description ${rt.description.trim().replace(/\s+/g, '_')}`);
    routeLines.push(parts.join(' '));
  }

  if (config.ospf.enabled) {
    routeLines.push(`#`);
    routeLines.push(
      `ospf ${config.ospf.processId || 1}${isValidIpv4(config.ospf.routerId) ? ` router-id ${config.ospf.routerId}` : ''}`
    );
    if (config.ospf.redistributeStatic) {
      routeLines.push(` import-route static`);
    }
    routeLines.push(` area ${config.ospf.areaId || '0.0.0.0'}`);
    const nets = config.ospf.networks
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const n of nets) {
      const parsed = parseCidrString(n);
      if (parsed) {
        const sub = calculateSubnet(parsed.ip, parsed.cidr);
        if (sub) {
          routeLines.push(`  network ${sub.network} ${cidrToWildcard(parsed.cidr)}`);
        }
      }
    }
    routeLines.push(` quit`);
    routeLines.push(`quit`);
  }

  if (routeLines.length > 1) {
    sections.push({
      id: 'routing',
      title: 'Routage & OSPF',
      lines: routeLines,
    });
  }

  // 9. WLAN Wi-Fi (Huawei)
  if (config.wlan.enabled && config.wlan.ssid.trim()) {
    const ssid = config.wlan.ssid.trim();
    const psk = config.wlan.wifiPsk.trim() || 'ChangeMe!2026';
    const wlanLines: string[] = [
      `#`,
      `# --- Wi-Fi integre (WLAN) ---`,
      `interface Wlan-Bss0`,
      ` port hybrid tagged vlan 1`,
      `quit`,
      `wlan`,
      ` wmm-profile name wmmf id 0`,
      ` traffic-profile name traf id 0`,
      ` traffic-profile name ${ssid} id 1`,
      ` security-profile name secf id 0`,
      ` security-profile name ${ssid} id 1`,
      `  security-policy wpa2`,
      `  wpa2 authentication-method psk pass-phrase cipher ${psk} encryption-method ccmp`,
      ` service-set name ${ssid} id 0`,
      `  Wlan-Bss 0`,
      `  ssid ${ssid}`,
      `  traffic-profile id 1`,
      `  security-profile id 1`,
      ` radio-profile name radiof id 0`,
      `  wmm-profile id 0`,
      `quit`,
      `interface Wlan-Radio0/0/0`,
      ` undo service-set id 0`,
      ` radio-profile id 0`,
      ` service-set id 0 wlan 2`,
      `quit`,
    ];
    sections.push({
      id: 'wlan',
      title: 'Wi-Fi (WLAN)',
      lines: wlanLines,
    });
  }

  // 10. SNMP ACL 2000, Port Forwards, Syslog & Save
  const secLines: string[] = [`#`];
  for (const pf of config.portForwards.filter((p) => p.enabled)) {
    if (!isValidIpv4(pf.internalIp)) continue;
    const iface = pf.inInterface || config.wan.interfaceName || config.sim.sim1.interfaceName || 'Cellular0/0/0';
    secLines.push(`interface ${iface}`);
    secLines.push(
      ` nat server protocol ${pf.protocol} global current-interface ${pf.externalPort} inside ${pf.internalIp} ${pf.internalPort}`
    );
    secLines.push(`quit`);
  }

  if (config.security.snmpEnabled) {
    const aclHosts = new Set<string>();
    for (const c of config.security.snmpCommunities) {
      c.hosts
        .split(',')
        .map((h) => h.trim())
        .filter((h) => isValidIpv4(h))
        .forEach((h) => aclHosts.add(h));
    }
    const useAcl = aclHosts.size > 0;
    if (useAcl) {
      secLines.push(`acl number 2000`);
      let ruleId = 5;
      aclHosts.forEach((ip) => {
        secLines.push(` rule ${ruleId} permit source ${ip} 0`);
        ruleId += 5;
      });
      secLines.push(`quit`);
      secLines.push(`#`);
    }

    if (config.security.snmpVersion === 'v2c') {
      const comms = config.security.snmpCommunities.filter((c) => c.name.trim());
      if (comms.length > 0) {
        for (const c of comms) {
          secLines.push(`snmp-agent community read ${c.name.trim()}${useAcl ? ' acl 2000' : ''}`);
        }
      } else {
        secLines.push(
          `snmp-agent community read ${config.security.snmpCommunity || 'RO_MON_2026'}${useAcl ? ' acl 2000' : ''}`
        );
      }
      secLines.push(`snmp-agent sys-info version v2c`);
    } else {
      secLines.push(`snmp-agent sys-info version v3`);
      secLines.push(`snmp-agent group v3 NETFORGE_GRP privacy`);
    }
    secLines.push(`snmp-agent trap enable`);
    secLines.push(`snmp-agent permit interface all`);
    secLines.push(`snmp-agent`);
  }

  if (config.security.syslogEnabled && isValidIpv4(config.security.syslogServer)) {
    secLines.push(`info-center enable`);
    secLines.push(`info-center loghost ${config.security.syslogServer}`);
  }

  secLines.push(`#`);
  secLines.push(`fib regularly-refresh disable`);
  secLines.push(`#`);
  secLines.push(`return`);
  if (config.security.autoSaveHuawei) {
    secLines.push(`save`);
  }

  sections.push({
    id: 'security',
    title: 'SNMP ACL, Supervision & Save',
    lines: secLines,
  });

  const fullLines = sections.flatMap((s) => s.lines);
  const commandCount = fullLines.filter((l) => l.trim() && !l.trim().startsWith('#')).length;

  return {
    vendor: 'huawei',
    fileName: safeFile,
    sections,
    fullText: fullLines.join('\n'),
    lineCount: fullLines.length,
    commandCount,
  };
}
