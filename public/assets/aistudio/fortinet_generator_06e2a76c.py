from __future__ import annotations

from textwrap import dedent

from generators.base import BaseConfigGenerator
from models.site_config import SiteConfig
from utils.validators import validate_bandwidth, validate_ipv4


FORTINET_DEFAULTS = {
    "forti_local_gw": "10.199.0.74",
    "forti_tunnel_ip": "10.150.65.166",
    "forti_remote_ip": "10.150.65.165",
    "forti_snmp_description": "IHD_Housing Bank",
    "forti_admin_password": "admin",
}

FORTINET_TEMPLATE = dedent(
    """
    config system global
        set hostname "{sysname}"
    end

    config system admin
        edit "admin"
            set password "{forti_admin_password}"
        next
    end

    config system gre-tunnel
        edit "{tunnel_description}"
            set interface "wwan"
            set remote-gw 10.150.64.6
            set local-gw {forti_local_gw}
        next
    end

    config system interface
        edit "{tunnel_description}"
            set vdom "root"
            set ip {forti_tunnel_ip} 255.255.255.255
            set allowaccess ping https ssh snmp
            set type tunnel
            set remote-ip {forti_remote_ip} 255.255.255.255
            set interface "wwan"
        next

        edit "lan"
            set vdom "root"
            set ip 192.168.1.99 255.255.255.0
            set allowaccess ping https ssh fabric
            set type hard-switch
            set stp enable
            set role lan
        next
    end

    config router static
        edit 1
            set device "wwan"
            set dynamic-gateway enable
        next
        edit 2
            set dst 10.5.6.0 255.255.255.0
            set device "{tunnel_description}"
            set comment "Mgmt"
        next
        edit 3
            set dst 10.1.9.180 255.255.255.255
            set device "{tunnel_description}"
            set comment "Mgmt"
        next
        edit 4
            set dst 192.168.153.70 255.255.255.255
            set device "{tunnel_description}"
            set comment "PRTG"
        next
        edit 5
            set dst 10.30.105.70 255.255.255.255
            set device "{tunnel_description}"
            set comment "Mgmt"
        next
        edit 6
        set dst 10.1.9.0 255.255.255.0
        set device "{tunnel_description}"
    next
    end

    config firewall policy
        edit 2
            set name "INTERNET"
            set srcintf "lan"
            set dstintf "wwan"
            set action accept
            set srcaddr "all"
            set dstaddr "all"
            set schedule "always"
            set service "ALL"
            set logtraffic all
            set nat enable
        next
    end

    config firewall shaping-policy
        edit 1
            set name "Limit"
            set service "ALL"
            set srcintf "wwan"
            set dstintf "any"
            set traffic-shaper "LIMIT"
            set traffic-shaper-reverse "LIMIT"
            set srcaddr "all"
            set dstaddr "all"
        next
    end

    config firewall shaper traffic-shaper
        edit "LIMIT"
            set guaranteed-bandwidth {limit_cir}
            set maximum-bandwidth {limit_pir}
        next
    end

    config system snmp sysinfo
        set status enable
        set description "{forti_snmp_description}"
        set append-index enable
    end

    config system snmp community
        edit 1
            set name "spIrIth0n"
            config hosts
                edit 1
                    set ip 192.168.153.70 255.255.255.255
                next
            end
        next
        edit 2
        set name "TeM3rar1o"
        config hosts
            edit 1
                set ip 10.1.9.214 255.255.255.255
            next
        end
        next
    end
    """
).strip() + "\n"


class FortinetGenerator(BaseConfigGenerator):
    vendor_name = "Fortinet"

    def generate(self, site: SiteConfig) -> str:
        validate_bandwidth(site.limit_cir, site.limit_pir)
        validate_ipv4(site.forti_local_gw)
        validate_ipv4(site.forti_tunnel_ip)
        validate_ipv4(site.forti_remote_ip)

        values = {
            **FORTINET_DEFAULTS,
            "sysname": site.sysname.strip(),
            "tunnel_description": site.tunnel_description.strip(),
            "limit_cir": site.limit_cir,
            "limit_pir": site.limit_pir,
            "forti_local_gw": site.forti_local_gw.strip(),
            "forti_tunnel_ip": site.forti_tunnel_ip.strip(),
            "forti_remote_ip": site.forti_remote_ip.strip(),
            "forti_snmp_description": site.forti_snmp_description.strip(),
            "forti_admin_password": site.forti_admin_password.strip(),
        }
        return FORTINET_TEMPLATE.format(**values)