from __future__ import annotations

from textwrap import dedent

from generators.base import BaseConfigGenerator
from models.site_config import SiteConfig, ValidationError
from utils.validators import validate_bandwidth, validate_ipv4


HUAWEI_FIXED_VALUES = {
    "lan_ip": "192.168.1.1",
    "lan_mask": "255.255.255.0",
    "dns1": "8.8.8.8",
    "dns2": "1.1.1.1",
    "prtg_ip": "192.168.153.70",
    "apn_profile": "ooredoonbs",
    "apn": "ooredoonbs",
    "tunnel_destination": "10.150.64.6",
    "tunnel_mask": "255.255.255.252",
    "route1_network": "10.5.6.0",
    "route1_mask": "255.255.255.0",
    "route1_description": "MGMT",
    "route2_network": "10.30.105.0",
    "route2_mask": "255.255.255.0",
    "route2_description": "MGMT",
    "snmp_community": "%^%#REPLACE_SNMP%^%#",
}

HUAWEI_TEMPLATE = dedent(
    """
    #
     sysname {sysname}
    #
     
    dns resolve
    dns server {dns1}
    dns proxy enable
    #
    dhcp enable
    #
   
    acl number 2000
     rule 5 permit source {prtg_ip} 0
     rule 10 permit source 10.1.9.179 0
     rule 15 permit source 10.1.9.214 0
    acl name Cellular0/0/0 2999
     rule 5 permit
    #
    
    traffic classifier LIMITATION operator or
     if-match any
    #
    traffic behavior LIMITATION
     car cir {limit_cir} pir {limit_pir} cbs {cbs} pbs {pbs} mode color-blind green pass yellow pass red discard
    #
    traffic policy LIMITATION
     classifier LIMITATION behavior LIMITATION precedence 5
    #
    
    aaa
     authentication-scheme default
      authentication-mode local
     authentication-scheme radius
      authentication-mode radius
     authorization-scheme default
      authorization-mode local
     accounting-scheme default
      accounting-mode none
     local-aaa-user password policy administrator
     domain default
      authentication-scheme default
      accounting-scheme default
      radius-server default
     domain default_admin
      authentication-scheme default
      accounting-scheme default
     local-user {admin_user} password irreversible-cipher {admin_password}
     local-user {admin_user} privilege level 15
     local-user {admin_user} service-type telnet terminal ssh ftp x25-pad http
     local-user {ops_user} password irreversible-cipher {ops_password}
     local-user {ops_user} privilege level 15
     local-user {ops_user} service-type telnet terminal ssh ftp x25-pad http
    #
   
    interface Vlanif1
     ip address {lan_ip} {lan_mask}
     dhcp select interface
     dhcp server dns-list {lan_ip} {dns1} {dns2}
    #
    interface Ethernet0/0/0
    #
    {gigabit_interfaces}interface GigabitEthernet0/0/9
    #
    interface GigabitEthernet0/0/10
     description VirtualPort
    #
    interface Wlan-Bss0
     port hybrid tagged vlan 1
     
    #
     apn profile {apn_profile}
        apn {apn} 
   
    #
    interface Cellular0/0/0
     tcp adjust-mss 1200
     dialer enable-circular
     dialer-group 1
     apn-profile {apn_profile}
     dialer timer autodial 10
     nat outbound 2999
     modem auto-recovery dial action modem-reboot fail-times 128
     modem auto-recovery services-unavailable action modem-reboot test-times 0 interval 3600
     ip address negotiate
    #
    interface NULL0
   
    #
    interface Tunnel0/0/1
     description {tunnel_description}
     ip address {tunnel_ip} {tunnel_mask}
     tunnel-protocol gre
     source Cellular0/0/0
     destination {tunnel_destination}
    #
    dialer-rule
     dialer-rule 1 ip permit
  
    
    #
    
     snmp-agent community read spIrIth0n acl 2000
     snmp-agent community read TeM3rar1o acl 2000
     snmp-agent sys-info version v2c
     snmp-agent trap enable
     snmp-agent permit interface all
     snmp-agent
    #
     
     ssh server permit interface all
     stelnet server enable
    
    #
    ip route-static 0.0.0.0 0.0.0.0 Cellular0/0/0
    ip route-static {route1_network} {route1_mask} Tunnel0/0/1 description {route1_description}
    ip route-static {route2_network} {route2_mask} Tunnel0/0/1 description {route2_description}
    ip route-static {prtg_ip} 255.255.255.255 Tunnel0/0/1 description PRTG
    ip route-static 10.1.9.0 255.255.255.0 Tunnel0/0/1 description Management
    #
    fib regularly-refresh disable
    #
    user-interface con 0
     authentication-mode aaa
    user-interface vty 0
     authentication-mode aaa
     user privilege level 15
     protocol inbound ssh
    user-interface vty 1 4
     authentication-mode aaa
     protocol inbound ssh
    #
    wlan
     wmm-profile name wmmf id 0
     traffic-profile name traf id 0
     traffic-profile name {ssid} id 1
     security-profile name secf id 0
     security-profile name {ssid} id 1
      security-policy wpa2
      wpa2 authentication-method psk pass-phrase cipher {wifi_psk} encryption-method ccmp
     service-set name {ssid} id 0
      Wlan-Bss 0
      ssid {ssid}
      traffic-profile id 1
      security-profile id 1
     radio-profile name radiof id 0
      wmm-profile id 0
    #
    interface Wlan-Radio0/0/0
     radio-profile id 0
     service-set id 0 wlan 2
    #
    interface Wlan-Radio0/0/1
    #
    dot1x-access-profile name dot1x_access_profile
    #
    mac-access-profile name mac_access_profile
    #
    ops
    #
    autostart
    #
    secelog
    #
     ms-channel
    #
    return
    """
).lstrip()


class HuaweiGenerator(BaseConfigGenerator):
    vendor_name = "Huawei"

    @staticmethod
    def calculate_burst_values(cir_kbps: int, pir_kbps: int) -> tuple[int, int]:
        validate_bandwidth(cir_kbps, pir_kbps)
        cbs = int((cir_kbps / 8) * 125)
        pbs = int((pir_kbps / 8) * 250)
        return cbs, pbs

    @staticmethod
    def build_gigabit_interfaces(apply_limit_on_ports: int) -> str:
        if not 0 <= apply_limit_on_ports <= 9:
            raise ValidationError("Le nombre de ports limités doit être compris entre 0 et 9.")
        blocks: list[str] = []
        for port in range(apply_limit_on_ports):
            blocks.append(
                dedent(
                    f"""
                    interface GigabitEthernet0/0/{port}
                     traffic-policy LIMITATION inbound
                     traffic-policy LIMITATION outbound
                    #
                    """
                ).lstrip()
            )
        return "".join(blocks)

    def generate(self, site: SiteConfig) -> str:
        validate_ipv4(site.tunnel_ip)
        cbs, pbs = self.calculate_burst_values(site.limit_cir, site.limit_pir)
        values = {
            **HUAWEI_FIXED_VALUES,
            "sysname": site.sysname.strip(),
            "tunnel_description": site.tunnel_description.strip(),
            "tunnel_ip": site.tunnel_ip.strip(),
            "ssid": site.ssid.strip(),
            "wifi_psk": site.wifi_psk.strip(),
            "admin_user": site.admin_user.strip(),
            "admin_password": site.admin_password.strip(),
            "ops_user": site.ops_user.strip(),
            "ops_password": site.ops_password.strip(),
            "limit_cir": site.limit_cir,
            "limit_pir": site.limit_pir,
            "cbs": cbs,
            "pbs": pbs,
            "gigabit_interfaces": self.build_gigabit_interfaces(site.apply_limit_on_ports),
        }
        return HUAWEI_TEMPLATE.format(**values)