# backend/app/port_compatibility.py
"""
Port physical connector compatibility rules for Leonardo.

Defines which port types can physically connect to each other based on
connector form-factor. Used by the graph validation engine.
"""

from __future__ import annotations

import re
from typing import Optional, Tuple

_NORMALIZE_RE = re.compile(r"[^A-Z0-9]")

# Connector groups: port type keywords that share a physical connector.
CONNECTOR_GROUPS: dict[str, list[str]] = {
    "BNC_COAX": [
        "BNC", "MICROBNC", "BNCLOOP",
        "SDI", "HDSDI", "12GSDI", "6GSDI", "3GSDI", "ASI",
        "CVBS", "ANALOGVIDEO", "VIDEO",
        "SYNC", "GENLOCK", "BBREF", "BLACKBURST",
        "WORDCLOCK", "LTC", "TIMECODE",
        "COAX", "COAXIAL",
        "DIN1023",
    ],
    "RCA": ["RCA"],
    "RF": ["RF"],
    "HDMI": ["HDMI", "MINIHDMI", "MICROHDMI"],
    "DVI": ["DVI", "DVII", "DVID"],
    "DISPLAYPORT": ["DISPLAYPORT", "DP", "MINIDP", "MINIDISPLAYPORT"],
    "VGA": ["VGA", "DSUB15"],
    "SCART": ["SCART"],
    "SMPTE": ["SMPTE", "SMPTE311"],
    "XLR": ["XLR", "XLR3", "XLR5", "AES", "AESEBU", "ANALOGAUDIO", "ANALOG", "INTERCOM"],
    "JACK": ["JACK", "TRS", "TS", "MINIJACK"],
    "SPDIF": ["SPDIF"],
    "TOSLINK": ["TOSLINK", "ADAT"],
    "SPEAKON": ["SPEAKON"],
    "RJ45": [
        "RJ45", "RJ12", "8P8C", "ETHERNET", "NETWORK",
        "BASET", "100BASET", "1000BASET", "10GBASET",
    ],
    "USB": ["USB", "USBA", "USBB", "USBC", "USB3", "MINIUSB", "MICROUSB"],
    "SERIAL": ["SERIAL", "RS232", "RS422", "RS485", "DB9", "DB25"],
    "MIDI": ["MIDI"],
    "GPI": ["GPI", "GPIO", "TALLY"],
    "FIREWIRE": ["FIREWIRE", "IEEE1394"],
    "THUNDERBOLT": ["THUNDERBOLT", "TB3", "TB4"],
    "PCIE": ["PCIE"],
    "SAS": ["SAS", "ESATA"],
    "FIBER_LC": ["LC", "LCPC", "LCUPC", "LCAPC"],
    "FIBER_SC": ["SC", "SCPC", "SCUPC", "SCAPC"],
    "FIBER_ST": ["ST"],
    "FIBER_MTRJ": ["MTRJ"],
    "FIBER_E2000": ["E2000"],
    "SFP": ["SFP", "SFPPLUS", "SFP28"],
    "QSFP": ["QSFP", "QSFPPLUS", "QSFP28", "QSFPDD"],
    "MPO": ["MPO", "MTP"],
    "POWER_IEC": ["IEC", "IECC13", "IECC14", "IECC19", "IECC20"],
    "POWER_CEE": ["CEE"],
    "POWER_POWERCON": ["POWERCON", "PWRCON"],
    "POWER_WAGO": ["WAGO"],
    "POWER_GENERIC": ["POWER", "PSU", "PWR"],
    "KVM": ["KVM"],
    "PHOENIX": ["PHOENIX"],
    "MULTIPIN": ["MULTIPIN", "DHI", "DHCAM"],
    "SUBD": ["SUBD", "DSUB"],
    "CNA": ["CNA"],
    "YC": ["YCVIDEO", "SVIDEO"],
    "LOUDSPEAKER": ["LOUDSPEAKER"],
    "PS2": ["PS2"],
}


def _normalize(value: str) -> str:
    return _NORMALIZE_RE.sub("", value.upper())


def get_connector_group(port_type: Optional[str]) -> Optional[str]:
    """Determine which connector group a port type belongs to."""
    if not port_type:
        return None
    normalized = _normalize(port_type)
    if not normalized:
        return None
    for group, keywords in CONNECTOR_GROUPS.items():
        for keyword in keywords:
            nk = _normalize(keyword)
            if normalized == nk or nk in normalized:
                return group
    return None


def check_connector_compatibility(
    from_type: Optional[str],
    to_type: Optional[str],
) -> Tuple[bool, Optional[str]]:
    """
    Check if two port types are physically compatible.

    Returns (compatible, reason).
    If either type is unknown, returns compatible=True (can't validate).
    """
    if not from_type or not to_type:
        return True, None

    from_group = get_connector_group(from_type)
    to_group = get_connector_group(to_type)

    if not from_group or not to_group:
        return True, None  # Unknown types — can't validate

    if from_group != to_group:
        return False, (
            f"Incompatible connector types: '{from_type}' ({from_group}) "
            f"cannot physically connect to '{to_type}' ({to_group})"
        )

    return True, None
