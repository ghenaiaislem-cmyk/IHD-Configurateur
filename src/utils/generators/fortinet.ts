import { GeneratedConfig, GeneratedSection, GreTunnel, RouterConfig } from '../../types/network';
import { calculateSubnet, cidrToMask, isValidIpv4, parseCidrString } from '../ipUtils';

function resolveSourceInterfaceForti(config: RouterConfig, tunnel: GreTunnel): string {
  if (tunnel.sourceType === 'sim1') return config.sim.sim1.interfaceName || 'wwan';
  if (tunnel.sourceType === 'sim2') return config.sim.sim2.interfaceName || 'wan2';
  if (tunnel.sourceType === 'wan') return config.wan.interfaceName || 'wan1';
  return tunnel.sourceInterface || 'wan1';
}

function resolveLocalGwIpForti(config: RouterConfig, tunnel: GreTunnel): string {
  if (tunnel.sourceType === 'custom' && isValidIpv4(tunnel.sourceIp)) {
    return tunnel.sourceIp;
  }
  if (tunnel.sourceType === 'wan' && config.wan.mode === 'static' && isValidIpv4(config.wan.ipAddress)) {
    return config.wan.ipAddress;
  }
  if (tunnel.sourceType === 'sim1' && config.sim.sim1.ipMode === 'static' && isValidIpv4(config.sim.sim1.staticIp)) {
    return config.sim.sim1.staticIp;
  }
  if (tunnel.sourceType === 'sim2' && config.sim.sim2.ipMode === 'static' && isValidIpv4(config.sim.sim2.staticIp)) {
    return config.sim.sim2.staticIp;
  }
  return tunnel.sourceIp || '0.0.0.0';
}

function fortiEncryptionName(enc: string): string {
  return enc === 'aes-128' ? 'aes128' : 'aes256';
}

function fortiHashName(hash: string): string {
  if (hash === 'sha2-512') return 'sha512';
  if (hash === 'sha1') return 'sha1';
  return 'sha256';
}

export function generateFortinetConfig(config: RouterConfig): GeneratedConfig {
  const sections: GeneratedSection[] = [];
  const hostname = config.system.hostname.trim() || 'FGT-SITE';
  const safeFile = `${hostname.replace(/[^A-Za-z0-9_-]/g, '_')}.conf`;

  // 1. System Global / DNS / NTP / Admin
  const sysLines: string[] = [
    `# Configuration Fortinet FortiOS generee par NetForge`,
    `# Site : ${config.siteName} (${config.siteCode})`,
    `# Modele : ${config.model.toUpperCase()}`,
    ``,
    `config system global`,
    `    set hostname "${hostname}"`,
    `    # Fuseau horaire Algerie (UTC+01:00, sans heure d'ete)`,
    `    set timezone 28`,
    config.security.sshPort && config.security.sshPort !== 22
      ? `    set admin-ssh-port ${config.security.sshPort}`
      : '',
    config.system.enableBanner ? `    set pre-login-banner enable` : '',
    `end`,
  ];

  if (config.system.enableBanner && config.system.bannerText.trim()) {
    sysLines.push(
      `config system replacemsg admin "pre_admin-disclaimer-text"`,
      `    set buffer "${config.system.bannerText.replace(/"/g, "'")}"`,
      `end`
    );
  }

  if (isValidIpv4(config.system.dnsPrimary) || isValidIpv4(config.system.dnsSecondary)) {
    sysLines.push(
      ``,
      `config system dns`,
      isValidIpv4(config.system.dnsPrimary) ? `    set primary ${config.system.dnsPrimary}` : '',
      isValidIpv4(config.system.dnsSecondary) ? `    set secondary ${config.system.dnsSecondary}` : '',
      config.system.domainName ? `    set domain "${config.system.domainName}"` : '',
      `end`
    );
  }

  const ntpList = config.system.ntpServers
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ntpList.length > 0) {
    sysLines.push(``, `config system ntp`, `    set ntpsync enable`, `    set type custom`, `    config ntpserver`);
    ntpList.forEach((srv, idx) => {
      sysLines.push(`        edit ${idx + 1}`, `            set server "${srv}"`, `        next`);
    });
    sysLines.push(`    end`, `end`);
  }

  if (config.system.adminUser.trim()) {
    sysLines.push(
      ``,
      `config system admin`,
      `    edit "${config.system.adminUser.trim()}"`,
      `        set password "${config.system.adminPassword.trim() || 'ChangeMe!2026'}"`,
      `    next`,
      config.system.opsUser.trim() ? `    edit "${config.system.opsUser.trim()}"` : '',
      config.system.opsUser.trim() ? `        set accprofile "super_admin"` : '',
      config.system.opsUser.trim() ? `        set password "${config.system.opsPassword.trim() || 'ChangeMe!2026'}"` : '',
      config.system.opsUser.trim() ? `    next` : '',
      `end`
    );
  }

  sections.push({
    id: 'system',
    title: 'Système, DNS & Admin',
    lines: sysLines.filter((l) => l !== ''),
  });

  // 2. GRE Tunnels (defined before interfaces referencing them)
  const activeGre = config.greTunnels.filter((t) => t.enabled);
  const ipsecTunnels = activeGre.filter((t) => t.protectWithIpsec);

  // 2a. IPsec Phase 1 & 2 (if enabled)
  if (config.ipsec.enabled && ipsecTunnels.length > 0) {
    const ipsecLines: string[] = [];
    const proposal = `${fortiEncryptionName(config.ipsec.encryption)}-${fortiHashName(config.ipsec.hash)}`;

    for (const t of ipsecTunnels) {
      const p1Name = `ipsec-${t.name || `gre${t.index}`}`.slice(0, 15);
      const srcIf = resolveSourceInterfaceForti(config, t);
      ipsecLines.push(
        `config vpn ipsec phase1-interface`,
        `    edit "${p1Name}"`,
        `        set interface "${srcIf}"`,
        `        set ike-version ${config.ipsec.ikeVersion === 'v1' ? '1' : '2'}`,
        `        set peertype any`,
        `        set net-device disable`,
        `        set proposal ${proposal}`,
        `        set dhgrp ${config.ipsec.dhGroup}`,
        isValidIpv4(t.destinationIp) ? `        set remote-gw ${t.destinationIp}` : '',
        `        set psksecret ${config.ipsec.psk || 'CHANGE_ME'}`,
        config.ipsec.dpdEnabled ? `        set dpd on-idle` : `        set dpd disable`,
        `        set keylife ${config.ipsec.lifetimeSeconds || 3600}`,
        `    next`,
        `end`,
        ``,
        `config vpn ipsec phase2-interface`,
        `    edit "${p1Name}-p2"`,
        `        set phase1name "${p1Name}"`,
        `        set proposal ${proposal}`,
        `        set dhgrp ${config.ipsec.dhGroup}`,
        `        set encapsulation ${config.ipsec.mode === 'transport' ? 'transport-mode' : 'tunnel-mode'}`,
        `        set protocol 47`,
        `        set auto-negotiate enable`,
        `        set keylifeseconds ${config.ipsec.lifetimeSeconds || 3600}`,
        `    next`,
        `end`,
        ``
      );
    }

    sections.push({
      id: 'ipsec',
      title: 'IPsec Phase 1 & 2 (GRE)',
      lines: ipsecLines.filter((l) => l !== ''),
    });
  }

  // 2b. GRE Tunnels + Tunnel Interfaces
  if (activeGre.length > 0) {
    const greLines: string[] = [];
    for (const t of activeGre) {
      const tName = (t.name || `gre-hub-${t.index}`).slice(0, 15);
      const srcIf =
        config.ipsec.enabled && t.protectWithIpsec
          ? `ipsec-${tName}`.slice(0, 15)
          : resolveSourceInterfaceForti(config, t);
      const localGw = resolveLocalGwIpForti(config, t);
      const allowAccess = ['ping'];
      if (config.security.httpsMgmtEnabled) allowAccess.push('https');
      if (config.security.sshEnabled) allowAccess.push('ssh');
      if (config.security.snmpEnabled) allowAccess.push('snmp');

      const remoteMask = t.tunnelCidr === 32 ? '255.255.255.255' : cidrToMask(t.tunnelCidr);

      greLines.push(
        `config system gre-tunnel`,
        `    edit "${tName}"`,
        `        set interface "${srcIf}"`,
        isValidIpv4(t.destinationIp) ? `        set remote-gw ${t.destinationIp}` : '',
        `        set local-gw ${localGw}`,
        t.keepaliveEnabled ? `        set keepalive-interval ${t.keepaliveInterval || 5}` : '',
        t.keepaliveEnabled ? `        set keepalive-failtimes ${t.keepaliveRetry || 3}` : '',
        t.greKey.trim() ? `        set key-outbound ${t.greKey.trim()}` : '',
        t.greKey.trim() ? `        set key-inbound ${t.greKey.trim()}` : '',
        `    next`,
        `end`,
        ``,
        `config system interface`,
        `    edit "${tName}"`,
        `        set vdom "root"`,
        isValidIpv4(t.tunnelIp) ? `        set ip ${t.tunnelIp} 255.255.255.255` : '',
        `        set allowaccess ${allowAccess.join(' ')}`,
        `        set type tunnel`,
        isValidIpv4(t.peerTunnelIp) ? `        set remote-ip ${t.peerTunnelIp} ${remoteMask}` : '',
        `        set interface "${srcIf}"`,
        t.mtu && t.mtu !== 1500 ? `        set mtu-override enable` : '',
        t.mtu && t.mtu !== 1500 ? `        set mtu ${t.mtu}` : '',
        t.tcpMss ? `        set tcp-mss ${t.tcpMss}` : '',
        t.description ? `        set description "${t.description}"` : '',
        `    next`,
        `end`,
        ``
      );
    }

    sections.push({
      id: 'gre',
      title: `Tunnels GRE (${activeGre.length})`,
      lines: greLines.filter((l) => l !== ''),
    });
  }

  // 3. LAN & DHCP
  const lanIface = config.lan.vlanId.trim()
    ? `vlan${config.lan.vlanId.trim()}`
    : config.lan.interfaceName || 'lan';
  if (config.lan.enabled) {
    const allowAccess: string[] = ['ping'];
    if (config.security.httpsMgmtEnabled) allowAccess.push('https');
    if (config.security.sshEnabled) allowAccess.push('ssh');
    allowAccess.push('fabric');

    const lanLines: string[] = [
      `config system interface`,
      `    edit "${lanIface}"`,
      `        set vdom "root"`,
      config.lan.vlanId.trim() ? `        set interface "${config.lan.interfaceName || 'lan'}"` : '',
      config.lan.vlanId.trim() ? `        set vlanid ${config.lan.vlanId.trim()}` : '',
      isValidIpv4(config.lan.ipAddress)
        ? `        set ip ${config.lan.ipAddress} ${cidrToMask(config.lan.cidr)}`
        : '',
      `        set allowaccess ${allowAccess.join(' ')}`,
      !config.lan.vlanId.trim() ? `        set type hard-switch` : '',
      !config.lan.vlanId.trim() ? `        set stp enable` : '',
      `        set role lan`,
      config.lan.description ? `        set description "${config.lan.description}"` : '',
      `    next`,
      `end`,
    ];

    if (config.lan.dhcpEnabled && isValidIpv4(config.lan.ipAddress)) {
      const lanSub = calculateSubnet(config.lan.ipAddress, config.lan.cidr);
      if (lanSub) {
        lanLines.push(
          ``,
          `config system dhcp server`,
          `    edit 1`,
          `        set lease-time ${(config.lan.dhcpLeaseDays || 1) * 86400}`,
          `        set dns-service specify`,
          isValidIpv4(config.lan.dhcpDnsPrimary) ? `        set dns-server1 ${config.lan.dhcpDnsPrimary}` : '',
          isValidIpv4(config.lan.dhcpDnsSecondary) ? `        set dns-server2 ${config.lan.dhcpDnsSecondary}` : '',
          `        set default-gateway ${config.lan.ipAddress}`,
          `        set netmask ${lanSub.mask}`,
          `        set interface "${lanIface}"`,
          `        config ip-range`,
          `            edit 1`,
          `                set start-ip ${config.lan.dhcpStart}`,
          `                set end-ip ${config.lan.dhcpEnd}`,
          `            next`,
          `        end`,
          `    next`,
          `end`
        );
      }
    }

    sections.push({
      id: 'lan',
      title: 'LAN & DHCP',
      lines: lanLines.filter((l) => l !== ''),
    });
  }

  // 4. WAN Filaire
  if (config.wan.enabled) {
    const wanIface = config.wan.interfaceName || 'wan1';
    const wanLines: string[] = [
      `config system interface`,
      `    edit "${wanIface}"`,
      `        set role wan`,
      `        set description "${config.wan.description || 'WAN Principale'}"`,
      config.security.allowPingOnWan ? `        set allowaccess ping` : `        set allowaccess`,
    ];
    if (config.wan.mode === 'static' && isValidIpv4(config.wan.ipAddress)) {
      wanLines.push(`        set mode static`);
      wanLines.push(`        set ip ${config.wan.ipAddress} ${cidrToMask(config.wan.cidr)}`);
    } else if (config.wan.mode === 'pppoe') {
      wanLines.push(`        set mode pppoe`);
      wanLines.push(`        set username "${config.wan.pppoeUser}"`);
      wanLines.push(`        set password ${config.wan.pppoePassword || 'CHANGE_ME'}`);
      wanLines.push(`        set distance ${config.wan.defaultRouteMetric || 10}`);
    } else {
      wanLines.push(`        set mode dhcp`);
      wanLines.push(`        set distance ${config.wan.defaultRouteMetric || 10}`);
    }
    wanLines.push(`    next`, `end`);

    sections.push({
      id: 'wan',
      title: 'WAN Filaire',
      lines: wanLines,
    });
  }

  // 5. Cellulaire / LTE Modem / SIM
  if (config.sim.enabled) {
    const simLines: string[] = [];
    const activeSims = [config.sim.sim1, config.sim.sim2].filter((s) => s.enabled);

    for (const sim of activeSims) {
      const iface = sim.interfaceName || 'wwan';
      if (sim.apn.trim() && sim.apn !== 'internet') {
        simLines.push(
          `# --- ${sim.label}${sim.operator ? ` (${sim.operator})` : ''} ---`,
          `config system lte-modem`,
          `    set status enable`,
          `    set apn "${sim.apn}"`,
          sim.username ? `    set username "${sim.username}"` : '',
          sim.password ? `    set passwd ${sim.password}` : '',
          `    set authtype ${sim.authMode}`,
          sim.pinCode ? `    set pin-code "${sim.pinCode}"` : '',
          `end`,
          ``
        );
      }

      if (sim.ipMode === 'static' && isValidIpv4(sim.staticIp)) {
        simLines.push(
          `config system interface`,
          `    edit "${iface}"`,
          `        set role wan`,
          `        set mode static`,
          `        set ip ${sim.staticIp} ${cidrToMask(sim.cidr)}`,
          `        set distance ${sim.routeMetric || 20}`,
          `    next`,
          `end`,
          ``
        );
      }
    }

    if (config.sim.failoverEnabled && (config.wan.enabled || activeSims.length === 2)) {
      const monitoredIf = config.wan.enabled
        ? config.wan.interfaceName || 'wan1'
        : config.sim.sim1.interfaceName || 'wwan';
      const target = isValidIpv4(config.sim.nqaProbeTarget) ? config.sim.nqaProbeTarget : '8.8.8.8';
      simLines.push(
        `config system link-monitor`,
        `    edit "FAILOVER_PRIMARY"`,
        `        set srcintf "${monitoredIf}"`,
        `        set server "${target}"`,
        `        set protocol ping`,
        `        set interval ${(config.sim.probeIntervalSec || 10) * 1000}`,
        `        set failtime 3`,
        `        set recoverytime 5`,
        `        set update-static-route enable`,
        `    next`,
        `end`
      );
    }

    if (simLines.length > 0) {
      sections.push({
        id: 'sim',
        title: 'Cellulaire / LTE',
        lines: simLines.filter((l) => l !== ''),
      });
    }
  }

  // 6. Routing (Static + Dynamic GW on wwan + OSPF)
  const routeLines: string[] = [];
  let routeId = 1;
  const routeEntries: string[] = [];

  if (config.wan.enabled && config.wan.mode === 'static' && isValidIpv4(config.wan.gateway)) {
    routeEntries.push(
      `    edit ${routeId++}`,
      `        set gateway ${config.wan.gateway}`,
      `        set device "${config.wan.interfaceName || 'wan1'}"`,
      `        set distance ${config.wan.defaultRouteMetric || 10}`,
      `        set comment "DEFAULT_WAN"`,
      `    next`
    );
  }

  if (config.sim.enabled && config.sim.sim1.enabled) {
    if (config.sim.sim1.dynamicGateway) {
      routeEntries.push(
        `    edit ${routeId++}`,
        `        set device "${config.sim.sim1.interfaceName || 'wwan'}"`,
        `        set dynamic-gateway enable`,
        `    next`
      );
    } else if (config.sim.sim1.ipMode === 'static' && isValidIpv4(config.sim.sim1.gateway)) {
      routeEntries.push(
        `    edit ${routeId++}`,
        `        set gateway ${config.sim.sim1.gateway}`,
        `        set device "${config.sim.sim1.interfaceName || 'wwan'}"`,
        `        set distance ${config.sim.sim1.routeMetric || 20}`,
        `        set comment "DEFAULT_SIM1"`,
        `    next`
      );
    }
  }

  for (const rt of config.staticRoutes.filter((r) => r.enabled)) {
    if (!isValidIpv4(rt.destination)) continue;
    routeEntries.push(
      `    edit ${routeId++}`,
      `        set dst ${rt.destination} ${cidrToMask(rt.cidr)}`,
      isValidIpv4(rt.nextHop) ? `        set gateway ${rt.nextHop}` : '',
      rt.outInterface.trim() ? `        set device "${rt.outInterface.trim()}"` : '',
      rt.metric && rt.metric !== 10 ? `        set distance ${rt.metric}` : '',
      rt.description.trim() ? `        set comment "${rt.description.trim()}"` : '',
      `    next`
    );
  }

  if (routeEntries.length > 0) {
    routeLines.push(`config router static`, ...routeEntries.filter((l) => l !== ''), `end`);
  }

  if (config.ospf.enabled) {
    const nets = config.ospf.networks
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    routeLines.push(
      ``,
      `config router ospf`,
      isValidIpv4(config.ospf.routerId) ? `    set router-id ${config.ospf.routerId}` : '',
      `    config area`,
      `        edit ${config.ospf.areaId || '0.0.0.0'}`,
      `        next`,
      `    end`,
      `    config network`
    );
    nets.forEach((n, idx) => {
      const parsed = parseCidrString(n);
      if (parsed) {
        const sub = calculateSubnet(parsed.ip, parsed.cidr);
        if (sub) {
          routeLines.push(
            `        edit ${idx + 1}`,
            `            set prefix ${sub.network} ${sub.mask}`,
            `            set area ${config.ospf.areaId || '0.0.0.0'}`,
            `        next`
          );
        }
      }
    });
    routeLines.push(`    end`);
    if (config.ospf.redistributeStatic) {
      routeLines.push(`    config redistribute "static"`, `        set status enable`, `    end`);
    }
    routeLines.push(`end`);
  }

  if (routeLines.length > 0) {
    sections.push({
      id: 'routing',
      title: 'Routage & OSPF',
      lines: routeLines.filter((l) => l !== ''),
    });
  }

  // 7. Firewall Policy & VIP
  const secLines: string[] = [];
  const activeVips = config.portForwards.filter((p) => p.enabled && isValidIpv4(p.internalIp));
  if (activeVips.length > 0) {
    secLines.push(`config firewall vip`);
    for (const pf of activeVips) {
      secLines.push(
        `    edit "${pf.name || `VIP-${pf.externalPort}`}"`,
        `        set extintf "${pf.inInterface || config.wan.interfaceName || 'wan1'}"`,
        `        set mappedip "${pf.internalIp}"`,
        `        set portforward enable`,
        `        set protocol ${pf.protocol}`,
        `        set extport ${pf.externalPort}`,
        `        set mappedport ${pf.internalPort}`,
        `    next`
      );
    }
    secLines.push(`end`, ``);
  }

  const policyLines: string[] = [];
  let polId = 1;
  const wanOutIfaces = [
    config.wan.enabled ? config.wan.interfaceName || 'wan1' : null,
    config.sim.enabled && config.sim.sim1.enabled ? config.sim.sim1.interfaceName || 'wwan' : null,
    config.sim.enabled && config.sim.sim2.enabled ? config.sim.sim2.interfaceName || 'wan2' : null,
  ].filter(Boolean) as string[];

  if (config.security.allowLanToInternet && config.lan.enabled) {
    for (const outIf of wanOutIfaces) {
      policyLines.push(
        `    edit ${polId++}`,
        `        set name "INTERNET"`,
        `        set srcintf "${lanIface}"`,
        `        set dstintf "${outIf}"`,
        `        set action accept`,
        `        set srcaddr "all"`,
        `        set dstaddr "all"`,
        `        set schedule "always"`,
        `        set service "ALL"`,
        `        set logtraffic all`,
        `        set nat enable`,
        `    next`
      );
    }
  }

  if (config.security.allowLanToGre && config.lan.enabled) {
    for (const t of activeGre) {
      const tName = (t.name || `gre-hub-${t.index}`).slice(0, 15);
      policyLines.push(
        `    edit ${polId++}`,
        `        set name "LAN_to_${tName}"`,
        `        set srcintf "${lanIface}"`,
        `        set dstintf "${tName}"`,
        `        set action accept`,
        `        set srcaddr "all"`,
        `        set dstaddr "all"`,
        `        set schedule "always"`,
        `        set service "ALL"`,
        `        set logtraffic all`,
        `    next`
      );
    }
  }

  if (config.security.allowGreToLan && config.lan.enabled) {
    for (const t of activeGre) {
      const tName = (t.name || `gre-hub-${t.index}`).slice(0, 15);
      policyLines.push(
        `    edit ${polId++}`,
        `        set name "${tName}_to_LAN"`,
        `        set srcintf "${tName}"`,
        `        set dstintf "${lanIface}"`,
        `        set action accept`,
        `        set srcaddr "all"`,
        `        set dstaddr "all"`,
        `        set schedule "always"`,
        `        set service "ALL"`,
        `        set logtraffic all`,
        `    next`
      );
    }
  }

  if (policyLines.length > 0) {
    secLines.push(`config firewall policy`, ...policyLines, `end`);
  }

  // 8. QoS Traffic Shaping (CIR / PIR)
  if (config.qos.enabled) {
    const shaperName = (config.qos.policyName || 'LIMIT').slice(0, 15);
    const srcIf =
      config.sim.enabled && config.sim.sim1.enabled
        ? config.sim.sim1.interfaceName || 'wwan'
        : config.wan.interfaceName || 'wan1';
    const qosLines: string[] = [
      `config firewall shaping-policy`,
      `    edit 1`,
      `        set name "Limit"`,
      `        set service "ALL"`,
      `        set srcintf "${srcIf}"`,
      `        set dstintf "any"`,
      `        set traffic-shaper "${shaperName}"`,
      `        set traffic-shaper-reverse "${shaperName}"`,
      `        set srcaddr "all"`,
      `        set dstaddr "all"`,
      `    next`,
      `end`,
      ``,
      `config firewall shaper traffic-shaper`,
      `    edit "${shaperName}"`,
      `        set guaranteed-bandwidth ${config.qos.cirKbps}`,
      `        set maximum-bandwidth ${config.qos.pirKbps}`,
      `    next`,
      `end`,
    ];
    sections.push({
      id: 'qos',
      title: `Traffic Shaper (${config.qos.cirKbps}/${config.qos.pirKbps} kbps)`,
      lines: qosLines,
    });
  }

  // 9. SNMP Sysinfo & Multi-Community Hosts + Syslog
  if (config.security.snmpEnabled) {
    secLines.push(
      ``,
      `config system snmp sysinfo`,
      `    set status enable`,
      `    set description "${config.security.snmpDescription || config.siteName}"`,
      `    set append-index enable`,
      `end`
    );

    if (config.security.snmpVersion === 'v2c') {
      const comms = config.security.snmpCommunities.filter((c) => c.name.trim());
      if (comms.length > 0) {
        secLines.push(``, `config system snmp community`);
        comms.forEach((com, idx) => {
          secLines.push(`    edit ${idx + 1}`, `        set name "${com.name.trim()}"`);
          const hosts = com.hosts
            .split(',')
            .map((h) => h.trim())
            .filter((h) => isValidIpv4(h));
          if (hosts.length > 0) {
            secLines.push(`        config hosts`);
            hosts.forEach((h, hIdx) => {
              secLines.push(
                `            edit ${hIdx + 1}`,
                `                set ip ${h} 255.255.255.255`,
                `            next`
              );
            });
            secLines.push(`        end`);
          }
          secLines.push(`    next`);
        });
        secLines.push(`end`);
      }
    }
  }

  if (config.security.syslogEnabled && isValidIpv4(config.security.syslogServer)) {
    secLines.push(
      ``,
      `config log syslogd setting`,
      `    set status enable`,
      `    set server "${config.security.syslogServer}"`,
      `    set mode udp`,
      `    set port 514`,
      `end`
    );
  }

  if (secLines.length > 0) {
    sections.push({
      id: 'security',
      title: 'Pare-feu, SNMP & Supervision',
      lines: secLines,
    });
  }

  const fullLines = sections.flatMap((s) => [...s.lines, '']);
  const commandCount = fullLines.filter((l) => l.trim() && !l.trim().startsWith('#')).length;

  return {
    vendor: 'fortinet',
    fileName: safeFile,
    sections,
    fullText: fullLines.join('\n').trimEnd() + '\n',
    lineCount: fullLines.length,
    commandCount,
  };
}
