import { RouterConfig, ValidationIssue } from '../types/network';
import { isIpInSubnet, isValidIpv4, parseCidrString, subnetsOverlap } from './ipUtils';

export function validateRouterConfig(config: RouterConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  let seq = 0;
  const push = (
    severity: 'error' | 'warning',
    section: ValidationIssue['section'],
    field: string,
    message: string
  ) => {
    seq += 1;
    issues.push({ id: `iss-${seq}`, severity, section, field, message });
  };

  // System
  if (!config.system.hostname.trim()) {
    push('error', 'system', 'hostname', 'Le nom d’hôte (Hostname) est obligatoire.');
  } else if (!/^[A-Za-z0-9_-]{1,63}$/.test(config.system.hostname.trim())) {
    push(
      'warning',
      'system',
      'hostname',
      'Le hostname contient des caractères spéciaux non recommandés en CLI.'
    );
  }
  if (config.system.dnsPrimary && !isValidIpv4(config.system.dnsPrimary)) {
    push('error', 'system', 'dnsPrimary', 'Le DNS primaire n’est pas une IPv4 valide.');
  }
  if (config.system.dnsSecondary && !isValidIpv4(config.system.dnsSecondary)) {
    push('error', 'system', 'dnsSecondary', 'Le DNS secondaire n’est pas une IPv4 valide.');
  }
  if (!config.system.adminPassword.trim()) {
    push(
      'warning',
      'system',
      'adminPassword',
      'Aucun mot de passe administrateur défini — pense à le renseigner avant déploiement.'
    );
  } else if (config.system.adminPassword.length < 8) {
    push(
      'warning',
      'system',
      'adminPassword',
      'Mot de passe admin court (< 8 caractères) ; peut être rejeté par la politique Huawei VRP.'
    );
  }

  // LAN
  if (config.lan.enabled) {
    if (!isValidIpv4(config.lan.ipAddress)) {
      push('error', 'lan', 'ipAddress', 'L’adresse IP LAN est invalide.');
    }
    if (config.lan.dhcpEnabled && isValidIpv4(config.lan.ipAddress)) {
      if (!isValidIpv4(config.lan.dhcpStart)) {
        push('error', 'lan', 'dhcpStart', 'Adresse de début DHCP invalide.');
      } else if (!isIpInSubnet(config.lan.dhcpStart, config.lan.ipAddress, config.lan.cidr)) {
        push('error', 'lan', 'dhcpStart', 'La plage DHCP de début est hors du sous-réseau LAN.');
      }
      if (!isValidIpv4(config.lan.dhcpEnd)) {
        push('error', 'lan', 'dhcpEnd', 'Adresse de fin DHCP invalide.');
      } else if (!isIpInSubnet(config.lan.dhcpEnd, config.lan.ipAddress, config.lan.cidr)) {
        push('error', 'lan', 'dhcpEnd', 'La plage DHCP de fin est hors du sous-réseau LAN.');
      }
    }
  }

  // WAN
  if (config.wan.enabled && config.wan.mode === 'static') {
    if (!isValidIpv4(config.wan.ipAddress)) {
      push('error', 'wan', 'ipAddress', 'L’adresse IP WAN statique est invalide.');
    }
    if (!isValidIpv4(config.wan.gateway)) {
      push('error', 'wan', 'gateway', 'La passerelle WAN est invalide.');
    } else if (
      isValidIpv4(config.wan.ipAddress) &&
      !isIpInSubnet(config.wan.gateway, config.wan.ipAddress, config.wan.cidr)
    ) {
      push(
        'warning',
        'wan',
        'gateway',
        'La passerelle WAN ne semble pas appartenir au même sous-réseau que l’IP WAN.'
      );
    }
    if (
      config.lan.enabled &&
      isValidIpv4(config.lan.ipAddress) &&
      isValidIpv4(config.wan.ipAddress) &&
      subnetsOverlap(config.lan.ipAddress, config.lan.cidr, config.wan.ipAddress, config.wan.cidr)
    ) {
      push('error', 'wan', 'ipAddress', 'Le sous-réseau WAN chevauche le sous-réseau LAN.');
    }
  }
  if (config.wan.enabled && config.wan.mode === 'pppoe' && !config.wan.pppoeUser.trim()) {
    push('error', 'wan', 'pppoeUser', 'L’identifiant PPPoE est requis.');
  }

  // SIM
  if (config.sim.enabled) {
    const activeSims = [config.sim.sim1, config.sim.sim2].filter((s) => s.enabled);
    if (activeSims.length === 0) {
      push('warning', 'sim', 'sim1', 'La section Cellulaire est activée mais aucune SIM n’est active.');
    }
    for (const sim of activeSims) {
      if (!sim.apn.trim()) {
        push('error', 'sim', `${sim.id}.apn`, `${sim.label} : l’APN opérateur est obligatoire.`);
      }
      if (sim.ipMode === 'static') {
        if (!isValidIpv4(sim.staticIp)) {
          push('error', 'sim', `${sim.id}.staticIp`, `${sim.label} : IP statique invalide.`);
        }
        if (sim.gateway && !isValidIpv4(sim.gateway)) {
          push('error', 'sim', `${sim.id}.gateway`, `${sim.label} : passerelle invalide.`);
        }
      }
      if (sim.pinCode && !/^\d{4,8}$/.test(sim.pinCode)) {
        push('warning', 'sim', `${sim.id}.pinCode`, `${sim.label} : code PIN doit contenir 4 à 8 chiffres.`);
      }
    }
    if (config.sim.failoverEnabled && activeSims.length === 2) {
      if (config.sim.sim1.routeMetric === config.sim.sim2.routeMetric) {
        push(
          'warning',
          'sim',
          'failover',
          'SIM 1 et SIM 2 ont la même priorité/distance de route ; le failover risque d’être imprévisible.'
        );
      }
    }
  }

  // GRE Tunnels
  const activeGre = config.greTunnels.filter((t) => t.enabled);
  const seenIndices = new Set<number>();
  const seenNames = new Set<string>();
  const seenTunnelIps = new Set<string>();

  for (const t of activeGre) {
    const label = config.vendor === 'huawei' ? `Tunnel0/0/${t.index}` : t.name || `GRE #${t.index}`;
    if (seenIndices.has(t.index)) {
      push('error', 'gre', `${t.id}.index`, `${label} : numéro d’index de tunnel en doublon.`);
    }
    seenIndices.add(t.index);

    if (config.vendor === 'fortinet') {
      if (!t.name.trim()) {
        push('error', 'gre', `${t.id}.name`, 'Chaque tunnel GRE FortiGate doit avoir un nom.');
      } else if (t.name.length > 15) {
        push(
          'warning',
          'gre',
          `${t.id}.name`,
          `${t.name} dépasse 15 caractères (limite FortiOS pour les noms d’interface tunnel).`
        );
      } else if (seenNames.has(t.name)) {
        push('error', 'gre', `${t.id}.name`, `${t.name} : nom de tunnel déjà utilisé.`);
      }
      seenNames.add(t.name);
    }

    if (!isValidIpv4(t.destinationIp)) {
      push('error', 'gre', `${t.id}.destinationIp`, `${label} : IP destination (Peer) invalide.`);
    }
    if (!isValidIpv4(t.tunnelIp)) {
      push('error', 'gre', `${t.id}.tunnelIp`, `${label} : IP locale du tunnel invalide.`);
    } else if (seenTunnelIps.has(t.tunnelIp)) {
      push('error', 'gre', `${t.id}.tunnelIp`, `${label} : IP locale ${t.tunnelIp} dupliquée.`);
    } else {
      seenTunnelIps.add(t.tunnelIp);
    }
    if (!isValidIpv4(t.peerTunnelIp)) {
      push('error', 'gre', `${t.id}.peerTunnelIp`, `${label} : IP distante du tunnel invalide.`);
    } else if (
      isValidIpv4(t.tunnelIp) &&
      t.tunnelCidr < 32 &&
      !isIpInSubnet(t.peerTunnelIp, t.tunnelIp, t.tunnelCidr)
    ) {
      push(
        'warning',
        'gre',
        `${t.id}.peerTunnelIp`,
        `${label} : l’IP peer ${t.peerTunnelIp} n’est pas dans le sous-réseau ${t.tunnelIp}/${t.tunnelCidr}.`
      );
    }
    if (t.sourceType === 'custom' && !isValidIpv4(t.sourceIp)) {
      push('error', 'gre', `${t.id}.sourceIp`, `${label} : IP source personnalisée invalide.`);
    }
    if (t.mtu < 1200 || t.mtu > 1500) {
      push(
        'warning',
        'gre',
        `${t.id}.mtu`,
        `${label} : MTU (${t.mtu}) inhabituel pour un tunnel GRE (recommandé : 1380–1456).`
      );
    }
    if (t.protectWithIpsec && !config.ipsec.enabled) {
      push(
        'warning',
        'ipsec',
        'enabled',
        `${label} demande IPsec mais la section IPsec globale est désactivée.`
      );
    }
  }

  // IPsec
  if (config.ipsec.enabled && !config.ipsec.psk.trim()) {
    push('error', 'ipsec', 'psk', 'La clé pré-partagée IPsec (PSK) est obligatoire.');
  } else if (config.ipsec.enabled && config.ipsec.psk.length < 10) {
    push('warning', 'ipsec', 'psk', 'La clé PSK IPsec est courte (< 10 caractères).');
  }

  // Static routes
  for (const rt of config.staticRoutes.filter((r) => r.enabled)) {
    if (!isValidIpv4(rt.destination)) {
      push('error', 'routing', `${rt.id}.destination`, `Route statique : préfixe ${rt.destination || '(vide)'} invalide.`);
    }
    if (rt.nextHop && !isValidIpv4(rt.nextHop)) {
      push('error', 'routing', `${rt.id}.nextHop`, `Route statique : next-hop ${rt.nextHop} invalide.`);
    }
    if (!rt.nextHop && !rt.outInterface) {
      push('error', 'routing', `${rt.id}.nextHop`, 'Chaque route statique nécessite un next-hop ou une interface de sortie.');
    }
  }

  // OSPF
  if (config.ospf.enabled) {
    if (config.ospf.routerId && !isValidIpv4(config.ospf.routerId)) {
      push('error', 'routing', 'ospf.routerId', 'Le Router-ID OSPF doit être une IPv4 valide.');
    }
    const lines = config.ospf.networks
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const ln of lines) {
      if (!parseCidrString(ln)) {
        push('error', 'routing', 'ospf.networks', `Réseau OSPF invalide : "${ln}" (format attendu : 192.168.10.0/24).`);
      }
    }
  }

  // QoS Bandwidth
  if (config.qos.enabled) {
    if (config.qos.cirKbps <= 0 || config.qos.pirKbps <= 0) {
      push('error', 'qos', 'cirKbps', 'Les débits CIR et PIR doivent être strictement supérieurs à 0 kbps.');
    } else if (config.qos.cirKbps > config.qos.pirKbps) {
      push('error', 'qos', 'pirKbps', 'Le débit garanti CIR ne peut pas dépasser le débit max PIR.');
    }
    if (
      config.vendor === 'huawei' &&
      (config.qos.applyLimitOnPorts < 0 || config.qos.applyLimitOnPorts > 9)
    ) {
      push('error', 'qos', 'applyLimitOnPorts', 'Le nombre de ports GE limités doit être compris entre 0 et 9.');
    }
  }

  // WLAN Wi-Fi (Huawei)
  if (config.wlan.enabled && config.vendor === 'huawei') {
    if (!config.wlan.ssid.trim()) {
      push('error', 'qos', 'wlan.ssid', 'Le nom de réseau Wi-Fi (SSID) est requis.');
    }
    if (config.wlan.wifiPsk.length < 8) {
      push('error', 'qos', 'wlan.wifiPsk', 'La clé WPA2 PSK doit contenir au moins 8 caractères.');
    }
  }

  // SNMP communities hosts
  if (config.security.snmpEnabled && config.security.snmpVersion === 'v2c') {
    for (const com of config.security.snmpCommunities) {
      const hosts = com.hosts
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
      for (const h of hosts) {
        if (!isValidIpv4(h)) {
          push('error', 'security', `snmp.${com.id}`, `SNMP (${com.name || 'communauté'}) : IP autorisée "${h}" invalide.`);
        }
      }
    }
  }

  // Port forwards
  for (const pf of config.portForwards.filter((p) => p.enabled)) {
    if (!isValidIpv4(pf.internalIp)) {
      push('error', 'security', `${pf.id}.internalIp`, `Redirection ${pf.name || pf.externalPort} : IP interne invalide.`);
    }
  }

  return issues;
}
