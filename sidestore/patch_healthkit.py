#!/usr/bin/env python3
"""
SideStore with Apple Health for Fuel: lets SideSign ask Apple to enable HealthKit on an App ID,
for free Apple IDs too, so the provisioning profile carries it and the signature keeps it.

Stock SideSign maps no entitlement to the HealthKit capability and leaves it out of the allowed
features, so it never asks and the entitlement is dropped. A free Apple ID does get HealthKit:
Xcode signed a test app with it on this account on 2026-12-01 (team 22WSYL26AS).

Run from the root of a SideStore checkout with submodules. Fails loudly if SideSign changed.
"""
import pathlib
import sys

HEALTHKIT_CAPABILITY = "HK421J6T7P"  # the HealthKit capability on Apple's developer portal


def patch(path, edits):
    f = pathlib.Path(path)
    s = f.read_text()
    for old, new in edits:
        if s.count(old) != 1:
            sys.exit(f"{path}: anchor not found exactly once:\n{old}")
        s = s.replace(old, new)
    f.write_text(s)


patch("Dependencies/SideSign/Sources/Models/Feature.swift", [
    ("    public init?(entitlement: Entitlement) {\n",
     "    public init?(entitlement: Entitlement) {\n"
     "        if entitlement.rawValue == \"com.apple.developer.healthkit\" { self = .healthKit; return }\n"),
    ('    static let increasedDebuggingMemoryLimit: Feature   = "increasedDebuggingMemoryLimit"\n',
     '    static let increasedDebuggingMemoryLimit: Feature   = "increasedDebuggingMemoryLimit"\n'
     f'    static let healthKit: Feature                       = "{HEALTHKIT_CAPABILITY}"\n'),
    ("    static let freeFeatures: Set<Feature> = [\n        .appGroups,\n",
     "    static let freeFeatures: Set<Feature> = [\n        .healthKit,\n        .appGroups,\n"),
    ("    static let paidFeatures: Set<Feature> = [\n        .appGroups,\n",
     "    static let paidFeatures: Set<Feature> = [\n        .healthKit,\n        .appGroups,\n"),
])

# The entitlements SideStore shows as allowed when customising an app's entitlements.
patch("Dependencies/SideSign/Sources/Models/Entitlement.swift", [
    ("    static let freeEntitlements: Set<Entitlement> = [\n        .appGroups,\n",
     "    static let freeEntitlements: Set<Entitlement> = [\n        .appGroups,\n"
     "        \"com.apple.developer.healthkit\",\n"
     "        \"com.apple.developer.healthkit.background-delivery\",\n"),
    ("    static let paidEntitlements: Set<Entitlement> = [\n        .appGroups,\n",
     "    static let paidEntitlements: Set<Entitlement> = [\n        .appGroups,\n"
     "        \"com.apple.developer.healthkit\",\n"
     "        \"com.apple.developer.healthkit.background-delivery\",\n"),
])
print("SideSign patched for HealthKit")
