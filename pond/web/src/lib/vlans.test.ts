// SPDX-License-Identifier: GPL-2.0-only
// SPDX-FileCopyrightText: 2026 Paweł Phan <szop.hektar_1w@icloud.com>

import { describe, expect, it } from "vitest";
import { BRIDGE, LIVE, NETWORK } from "../mocks/fixture";
import { linkRole, vlanMatrix, vlanPaths } from "./vlans";

describe("the VLANs on the ports", () => {
  const m = vlanMatrix(NETWORK, BRIDGE, LIVE, [
    { host: 420, fibre: 200 },
    { host: 421, fibre: 300 },
    { host: 410, fibre: 100 },
  ]);
  const row = (vid: number) => m.rows.find((r) => r.vid === vid);

  it("has the SFP port, the processor, then the channels by Port-ID", () => {
    expect(m.columns.map((c) => c.id)).toEqual([
      "sfp",
      "cpu",
      "gem278",
      "gem279",
      "gem280",
      "gem281",
      "gem2046",
      "gem2047",
    ]);
  });

  it("ends the stick's own VLANs on the processor, with what each is for", () => {
    expect(row(4094)).toMatchObject({
      role: "management",
      cells: { sfp: "tagged", cpu: "tagged" },
    });
    expect(row(36)).toMatchObject({ role: "handover", cells: { sfp: "tagged", cpu: "tagged" } });
    expect(row(100)).toMatchObject({ role: "session", cells: { gem278: "tagged", cpu: "tagged" } });
  });

  it("carries a bridged service on the SFP port and its channels, with its translation", () => {
    expect(row(420)?.cells).toEqual({
      sfp: "tagged",
      gem2047: "tagged",
      gem2046: "tagged",
      gem280: "tagged",
    });
    expect(row(420)?.peer).toBe(200);
    expect(row(200)?.peer).toBe(420);
    expect(row(420)?.role).toBe("bridged");
  });

  it("marks an IPoE WAN VLAN with an IPv4 address as a session, not management", () => {
    const wan = {
      name: "wan307",
      ifindex: 99,
      kind: "vlan",
      lower: "gem278",
      vlan: 307,
      master: null,
      operstate: "up" as const,
      admin_up: true,
      mtu: 1500,
      mac: "00:00:5e:00:53:01",
      addresses: [{ family: "ipv4" as const, address: "198.51.100.10/24", link_local: false }],
    };
    const live = {
      ...LIVE,
      settings: {
        ...LIVE.settings,
        ipoe: [
          {
            id: 1,
            kind: "dhcp" as const,
            vlan: "307",
            gem: "auto",
            mac: "00:00:5e:00:53:01",
            family: "both" as const,
            address: "",
            gateway: "",
            dns: "",
            address6: "",
            gateway6: "",
            prefix6: "",
            dev: "wan307",
            gem_dev: "gem278",
            up: true,
            ipv4: "198.51.100.10/24",
            router: "198.51.100.1",
            dns_now: "",
            ipv6: null,
            prefix: null,
            lease: 3600,
          },
        ],
      },
    };
    expect(linkRole(wan, live)).toBe("session");
  });
});

describe("the ways of the VLANs through the stick", () => {
  const translations = [
    { host: 420, fibre: 200 },
    { host: 421, fibre: 300 },
    { host: 410, fibre: 100 },
  ];
  const paths = vlanPaths(vlanMatrix(NETWORK, BRIDGE, LIVE, translations), translations);
  const path = (vid: number) => paths.find((p) => p.vid === vid);

  it("makes a VLAN and its translation one way, under the host's VID", () => {
    expect(paths.map((p) => p.vid)).toEqual([36, 410, 420, 421, 4094]);
    expect(path(420)).toEqual({
      vid: 420,
      fibre: 200,
      role: "bridged",
      host: "tagged",
      ends: false,
      gems: [280, 2046, 2047],
    });
  });

  it("ends the stick's session on the processor, with its channel on the fibre", () => {
    expect(path(410)).toEqual({
      vid: 410,
      fibre: 100,
      role: "session",
      host: null,
      ends: true,
      gems: [278],
    });
  });

  it("keeps a VLAN of the stick's own, untranslated, between the host and the processor", () => {
    expect(path(4094)).toMatchObject({
      fibre: null,
      role: "management",
      host: "tagged",
      ends: true,
    });
    expect(path(4094)?.gems).toEqual([]);
  });
});
