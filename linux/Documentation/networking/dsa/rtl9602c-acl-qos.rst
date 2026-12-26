.. SPDX-License-Identifier: GPL-2.0-only

============================================================
Realtek RTL9602C switch: ACL, classifier, QoS and protection
============================================================

Overview
========

Besides forwarding frames, the switch core of the RTL9602C judges, marks,
counts, queues and paces them. This page describes those blocks and how the
driver sets each of them up: the ACL and the parser's field selectors; the
classifier, which translates VLANs and gives frames their GEM stream; the
sixteen shared meters, the storm control that uses them and the limit on the
frames handed to the CPU; the ingress
policer of each port; the malformed-frame (DoS) checks and the loop detection;
the choice of a frame's internal priority and the DCB maps; the egress queues,
the scheduler and the shaper of each port; the buffer page accounting and the
flow-control thresholds of the PON port; and the two instruments that capture
a frame, the header capture and the egress descriptor capture. The address
table, the VLANs and flooding, which decide where a frame goes, are on the
*bridging* page.

The other pages of the port are named by short names on this page:

- *main*, Documentation/networking/dsa/rtl9602c.rst: the ports, the DSA
  integration, the switch interrupt, the order of setup and a code map of the
  whole driver.
- *bridging*, Documentation/networking/dsa/rtl9602c-bridging.rst: the indirect
  table engine, the address table, flooding, VLANs, and the VLAN tag
  operations and the GEM stream entries as the bridge uses them.
- *l3-nat*, Documentation/networking/dsa/rtl9602c-l3-nat.rst: the L3/NAT engine
  and the flowtable offload, whose routed flows use the classifier's stream
  entries.
- *ptp*, Documentation/networking/dsa/rtl9602c-ptp.rst: the PTP clock and the
  timestamps, which the egress descriptor capture shows.
- *devlink*, Documentation/networking/devlink/rtl9602c.rst: the devlink
  parameters and the region as the user sees them. This page describes the
  hardware behind those that belong to its blocks and names each one; it does
  not repeat their table.
- *CPU port*,
  Documentation/networking/device_drivers/ethernet/realtek/rtl9602c.rst: the
  CPU port's DMA engine, which carries the priority and the PON flow of a frame
  that the CPU sends.
- *PON*, Documentation/networking/device_drivers/pon/rtl9602c.rst: the PON MAC
  and its GEM flows.

The blocks
----------

The blocks down to the priority selection act on frames as they enter a port
(loop detection sends probes of its own as well). The queues, the scheduler and
the shaper work on the egress side of a port, and the last rows are accounting,
thresholds and instruments.

.. list-table::
   :header-rows: 1
   :widths: 20 24 38 18

   * - Block
     - Acts on
     - Set through
     - Described under
   * - ACL
     - Frames entering a port.
     - A ``tc`` flower rule with ``drop``, ``trap`` or ``pass``.
     - "The ACL"
   * - Classifier
     - Frames entering a port, by direction.
     - A ``tc`` flower rule with ``vlan modify``; the stream entries that the
       driver writes itself.
     - "The classifier"
   * - Storm control
     - Seven classes of frames entering a port.
     - A ``tc`` flower rule with ``police pkts_rate`` for broadcast and ARP;
       devlink parameters for the other five classes.
     - "Meters", "Storm control"
   * - Ingress policer
     - All frames entering a port.
     - A ``tc`` matchall rule with ``police rate``.
     - "The ingress policer"
   * - Malformed-frame checks
     - Frames entering a port.
     - The devlink parameters ``dos_*``.
     - "Malformed-frame (DoS) checks"
   * - Loop detection
     - The probes that ports send and receive.
     - The devlink parameters ``loop_detect*``.
     - "Loop detection"
   * - Priority selection
     - The internal priority of each frame.
     - ``dcb app`` and ``dcb apptrust``.
     - "Priority selection and the DCB maps"
   * - Queues and scheduler
     - The eight egress queues of a port.
     - A ``tc`` ets qdisc.
     - "Egress queues and the scheduler"
   * - Egress shaper
     - The egress rate of a port.
     - A ``tc`` tbf qdisc.
     - "The egress shaper"
   * - Buffer pages, flow control
     - The pages that each queue holds; the pause thresholds of the PON port.
     - The debugfs view ``qdepth``; none.
     - "Buffer pages and qdepth", "Flow-control thresholds"
   * - Header capture
     - One frame, as parsed and as decided.
     - The devlink parameters ``pktdbg_*`` and the region ``frame_capture``.
     - "Frame capture"
   * - Egress descriptor capture
     - The last descriptor that left by a port.
     - The debugfs view ``egress_capture``.
     - "Egress descriptor capture"

How the driver reaches the blocks
---------------------------------

Four things carry the function:

- A flower rule on the ingress of a user port goes to one block, by what it
  matches and what it does. One ``drop``, ``trap`` or ``pass`` action makes an
  ACL rule.
  A destination address of all ones, or an exact ARP EtherType with no VLAN
  match, together with one ``police`` action, makes a storm-control rule; a
  ``police`` of the group bit alone is refused. A VLAN match with one ``vlan
  modify`` action makes a classifier entry (see "The ACL", "Storm control" and
  "The classifier").
- A matchall rule with ``police`` is the ingress policer of the port, a tbf or
  ets qdisc sets the shaper or the scheduler, and DCB sets the priority maps.
  DSA hands all of these to the driver as calls of ``struct dsa_switch_ops``.
- The blocks that ``tc`` and DCB have no words for are reached through devlink
  parameters and a region: the DoS checks, the five storm-control classes that
  a flower rule cannot describe, loop detection and the frame capture.
- The driver keeps the bookkeeping of the rules and qdiscs that it installed
  and nothing else; the hardware holds the state. A warm reboot and a driver
  reload leave the switch as it is, so setup writes some of the blocks to a
  known state and leaves the others as they were (see "Reach and state" and
  "Known limitations").

Operations and files
--------------------

The driver implements these operations of ``struct dsa_switch_ops`` for the
function; every name is prefixed ``rtl9602c_``.

.. list-table::
   :header-rows: 1
   :widths: 46 54

   * - Operations
     - Described under
   * - ``cls_flower_add``, ``cls_flower_del``
     - "The ACL", "Storm control" and "The classifier".
   * - ``cls_flower_stats``
     - "Hit counts".
   * - ``port_setup_tc`` (tbf and ets; its flowtable offload is the *l3-nat*
       page's)
     - "Egress queues and the scheduler" and "The egress shaper".
   * - ``port_policer_add``, ``port_policer_del``
     - "The ingress policer".
   * - ``port_get_default_prio``, ``port_set_default_prio``,
       ``port_get_dscp_prio``, ``port_add_dscp_prio``,
       ``port_del_dscp_prio``, ``port_set_apptrust``, ``port_get_apptrust``,
       ``port_set_pcp_rewr``
     - "Priority selection and the DCB maps".
   * - ``devlink_param_get``, ``devlink_param_set``
     - "Malformed-frame (DoS) checks", "Storm control", "The limit on frames to
       the CPU", "Loop detection" and "Frame capture".
   * - ``setup``
     - "Setup for these blocks".

The files that hold this page:

.. list-table::
   :header-rows: 1
   :widths: 34 66

   * - File
     - What of this page it holds
   * - ``drivers/net/dsa/realtek/rtl9602c-offload.c``
     - The ACL, the classifier entries, the meters, storm control, the ingress
       policer, the scheduler and the shaper, the priority maps, and the debugfs
       views ``cf``, ``qos``, ``qdepth``, ``egress_capture`` and ``fsel``. The
       L3/NAT engine of the same file is the *l3-nat* page's, and its views ``rma``, ``svlan`` and
       ``l2learn`` are the *bridging* page's.
   * - ``drivers/net/dsa/realtek/rtl9602c-main.c``
     - The steps of ``rtl9602c_setup()`` that reset or arm these blocks, the
       parts of the interrupt handler for the meters, the ACL and loop
       detection, the loop detection's magic, the devlink parameters and the
       ``frame_capture`` region.
   * - ``drivers/net/pon/rtl9602c/rtl9602c-ponmac.c``
     - ``rtl9602c_pon_fc_thresholds()``, the flow-control thresholds of the PON
       port.
   * - ``drivers/net/dsa/realtek/rtl9602c.h``
     - The registers and fields of these blocks, the tables of storm classes
       and devlink parameters, and the driver's state for them (``acl``,
       ``storm``, ``meter_used``, ``cpu_meter``, ``egress``, ``pktdbg``,
       ``dos_flood_th``, ``cf_used``).

Configuration
-------------

.. list-table::
   :header-rows: 1
   :widths: 34 66

   * - Symbol
     - Effect
   * - ``CONFIG_NET_DSA_RTL9602C``
     - Builds everything on this page, as described on the *main* page.
   * - ``CONFIG_NET_SCH_INGRESS``, ``CONFIG_NET_CLS_ACT``
     - The ingress hook (``clsact``) that the filters attach to.
   * - ``CONFIG_NET_CLS_FLOWER``, ``CONFIG_NET_ACT_GACT``
     - ACL rules: a flower rule with ``drop``, ``trap`` or ``pass``. The
       classifier's
       VLAN tag operations additionally need ``CONFIG_NET_ACT_VLAN``.
   * - ``CONFIG_NET_ACT_POLICE``
     - Storm-control rules and the ingress policer: the ``police`` action.
   * - ``CONFIG_NET_CLS_MATCHALL``
     - The ingress policer: a matchall rule with ``police``.
   * - ``CONFIG_NET_SCH_TBF``, ``CONFIG_NET_SCH_ETS``
     - The egress shaper and the scheduler.
   * - ``CONFIG_DCB``
     - ``dcb``: the default priority, the DSCP map and the trust order. DSA
       reads the switch's current maps into the DCB tables when it creates the
       user interfaces.
   * - ``CONFIG_DEBUG_FS``
     - The views ``cf``, ``qos``, ``qdepth`` and ``egress_capture``.

``rtl9602c_defconfig`` sets all of them.

Device tree
-----------

No property configures these blocks. Two are used. The ``interrupts`` of the
``switch`` node carries the meter, ACL and loop-detection sources (see the
*main* page, "The switch interrupt"), and the ``ethernet`` property of
``port@3`` names the conduit, whose MAC address loop detection takes as its
magic (see "Loop detection"). The compatible is ``realtek,rtl9602c-switch``, as
described on the *main* page.

Interfaces to user space
------------------------

- ``tc`` on ``sfp`` and ``pon``, through the ingress hook. Every example uses
  ``skip_sw``: without it a rule that the switch refuses stays installed in
  software and ``tc`` reports success::

      tc qdisc add dev sfp clsact
      tc filter add dev sfp ingress protocol ip flower skip_sw \
              ip_proto udp dst_port 4444 action drop
      tc filter add dev sfp ingress flower skip_sw \
              dst_mac ff:ff:ff:ff:ff:ff \
              action police pkts_rate 100 pkts_burst 200 conform-exceed drop
      tc filter add dev sfp ingress matchall skip_sw \
              action police rate 1mbit burst 10k conform-exceed drop

  The first is an ACL rule, the second a storm-control rule and the third the
  ingress policer of the port. A qdisc is added to the port itself, with the
  commands of "Egress queues and the scheduler" and "The egress shaper".
- ``dcb app`` and ``dcb apptrust`` for the default priority, the DSCP map and
  the order in which PCP and DSCP are trusted (see "Priority selection and the
  DCB maps").
- ``devlink`` on the handle ``platform/1b000000.switch``: the parameters
  ``dos_*``, ``storm_*``, ``loop_detect*`` and ``pktdbg_*``, and the region
  ``frame_capture``. The *devlink* page lists the parameters.
- Five debugfs views in ``/sys/kernel/debug/rtl9602c/``: ``cf`` and ``qos``
  (mode 0400), ``qdepth``, ``egress_capture`` and ``fsel`` (mode 0600,
  because a write changes the hardware); ``fsel`` lists the field selectors
  (see "The parser's field selectors"). ``qos`` shows, raw, the words that setup returns to their reset
  values: per port the priority-to-queue word, the scheduler's weighted-queue
  bits, the queue weights, the egress shaper and the ingress policer; then the
  ACL's port enables and default permits, the classifier's control word, port
  0's 2.5G override, each port's per-queue packet-rate enables and meter
  indices, the DSCP map, the port-priority word and the priority-selection
  weights; last, each storm-control class's enable and meter-select words and
  the rate word of each of the sixteen meters.
- The kernel log lines of these blocks. At setup ``rtl9602c-switch: classifier:
  entries 0 to 31 of pattern 0, 32 to 255 of pattern 1``; the loop lines
  ``rtl9602c-switch: port N: loop detected, closing through port M`` and
  ``rtl9602c-switch: port N: loop cleared``; and, rate-limited and carrying the
  device's name instead, ``meters 0x... exceeded their rate`` and
  ``acl templates 0x... matched``. The messages that refuse a ``tc`` rule are
  returned to ``tc`` and begin ``rtl9602c:``.

How to read the fact tables
===========================

Each block below has a short account of what the hardware does and what the
driver does with it, followed by fact tables with three columns: *Fact*, *Tag*
and *Checked by*. The tag says how the fact is established. **M**, measured on
the board (the DFP-34X-2C3): *Checked by* gives the command or observation,
through the driver's own interfaces (the kernel log, ``tc``, ``dcb``,
``devlink``, debugfs), that shows it. **T**, tested by function: the driver
depends on the fact, and the named behaviour fails if it is wrong. **P**, public
standard: *Checked by* names the document and the clause. **I**, inferred, not
verified: the fact is an assumption, and *Checked by* says what would confirm or
refute it. The last chapter collects these facts and says which of them the
driver depends on.

A row with two tags is established in two ways, or in two parts; *Checked by*
says which part carries which tag. Register offsets are from the base of the
switch's register window, physical ``0x1b000000``. Values are 32-bit words as
``readl()`` and ``writel()`` see them on this big-endian CPU. The bits of a
table entry are numbered from bit 0 of word 0: word 0 holds entry bits 31:0,
word 1 bits 63:32, and so on, and an entry has two to five words. A range of
bits such as 20:13 runs from the high bit to the low one. A port mask has four
bits, bit p for port p. Port numbers are the hardware's (0 ``sfp``, 1 not wired,
2 ``pon``, 3 the CPU port; see the *main* page), and "the host" is the
equipment at the far end of the SFP lane. Traffic measurements used frames sent
from the host, or from the far side of an OLT that bridges transparently,
through the PON, and counted them at the receiving end. "A full chip reset" is
one that returns the switch to its reset values. The behaviours that a tested
fact depends on are named in words: the board boots to a shell; bridged traffic
from the host reaches the far side of an OLT; a routing test and a PPPoE test
over a routed port pass traffic; the storm-control rates match their settings;
ETS and TBF behave as configured.

Reach and state
===============

Two properties hold for every block on this page. The blocks that judge frames
see only the frames that enter a port, so a frame that the CPU sends is outside
their reach. And the switch keeps the state of every block across a warm reboot
and a driver reload, so a block holds what the previous kernel or driver left in
it until something writes it. Setup writes each block that acts on a frame as a
full chip reset leaves it (see "Setup for these blocks").

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The ingress blocks (the ACL, the classifier, the priority selection,
       storm control, the policer and the malformed-frame checks) judge frames
       as they enter a port. A frame that the CPU transmits leaves by its port
       without entering it, and none of them sees it.
     - M
     - An ACL rule enabled on port 0 did not act on frames that the CPU sent out
       of port 0, including its positive control (an EtherType match on exactly
       those frames); the same rule acted on frames arriving from the host.
   * - A warm reboot or a driver reload leaves the switch running: its
       registers, tables and latched status bits keep what the previous kernel
       or driver left in them, and only a full chip reset returns them to their
       reset values (see the *main* page, "Restart, reload and teardown"). So
       setup writes the blocks that it resets to a known state instead of
       assuming reset values.
     - M
     - Malformed-frame checks enabled through devlink stayed enabled, and
       dropping, across ``rmmod`` and ``insmod``; the per-queue page high-water
       marks of ``qdepth`` survived a warm reboot.
   * - Setup resets the malformed-frame checks, storm control and the meters,
       loop detection and the header capture, and, with
       ``rtl9602c_filter_qos_reset()``, the ACL, the classifier, the priority
       maps, the ingress policer and the egress scheduler and shaper, to what
       a full chip reset leaves: every ACL rule retired with its action
       classes at ``RTL9602C_ACL_ACT_EN_DEFAULT``, ACL lookup and the default
       permits off on every port; every classifier entry retired, the
       verdict for unmatched frames (``RTL9602C_CLS_CTRL`` bits 1:0) at 0 and
       ``RTL9602C_CLS_CTRL_PON_EN`` set (which the reset leaves clear);
       per port the reset's priority-to-queue word (port 0 ``0x00000000``,
       port 1 ``0x00249000``, port 2 ``0x006d2240``, port 3 ``0x00fac688``),
       every queue strict at weight 1 and under no packet rate, the shaper and
       the policer at their highest rate; the DSCP map, the port-priority word
       and the priority-selection weights at 0, but for the weights of the PCP
       and of the port source, which setup sets (see "Priority selection and
       the DCB maps"). The ACL templates are left: no rule names one until the
       driver writes it again.
     - M
     - The ``qos`` view read these values after a reset by the watchdog, which
       is a full chip reset, on a kernel that writes none of them; ``cf`` then
       listed all 256 entries, the 255 that the driver had not written holding
       arbitrary words with the valid bit clear. After a warm reboot from a
       kernel with a tbf and an ets on ``sfp``, a policer on ``pon``, an ACL
       rule, a VLAN translation and DCB maps in force, ``qos`` read the same
       values and ``cf`` listed only the entry that the driver wrote after the reboot.
       Before the reset was added, port 0's ``RTL9602C_QOS_PRIO_TO_QUEUE`` read
       ``0x00248000`` after a warm reboot, the value that an ets configured
       before the reboot had left.

The ACL
=======

The ACL holds 96 ternary rules. A rule compares the ingress port, a template
number and up to eight 16-bit slots of the frame. The template, one of seven,
says which field of the frame each of its eight slots holds, so a rule that
matches an EtherType uses one slot, one that matches a MAC address uses three,
and rules that need the same fields share a template. A rule is two entries of
one table, one holding the bits that must be 0 and one the bits that must be 1,
and its action is an entry of a second table. Lookup is enabled for each port,
with a default verdict for the frames that no rule matches. Both tables are
reached through the indirect table engine (see the *bridging* page, "The
indirect table engine").

The driver makes an ACL rule of each ``tc`` flower rule on ingress whose one
action is ``drop``, ``trap`` or ``pass``, and writes four rules of its own,
which copy IGMP and MLD to the CPU for the bridge's multicast snooping. It
applies only the forwarding class of the action: a rule drops a frame, sends it
to the CPU, or sends a copy there; a rule that passes lets the frame go on as
the switch forwards it, and decides for it, so that no rule of lower priority
does, as a pass ends the classification in software. Each rule counts the
frames it decides for (see "Hit counts"). The rules judge frames as they enter
a port (see "Reach and state").

Rules, templates and lookup
---------------------------

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The ACL holds ``RTL9602C_ACL_ENTRIES`` (96) ternary rules in the table
       engine: the rule planes as table type
       ``RTL9602C_TBLACC_CMD_TABLE_ACL_RULE`` (2), ``RTL9602C_ACL_RULE_WORDS``
       (5) words per entry; the actions as table type
       ``RTL9602C_TBLACC_CMD_TABLE_ACL_ACT`` (3), ``RTL9602C_ACL_ACT_WORDS`` (3)
       words per entry.
     - M
     - 96 drop rules, each on a distinct EtherType, through ``tc filter add dev
       sfp ingress protocol <type> flower skip_sw action drop``: of 960 target
       frames 2 arrived, of 960 control frames 966 (background traffic
       included); the 97th rule is refused.
   * - A rule is two entries of the same table. Index i holds the bits that
       must be 0 (care and not value); index i +
       ``RTL9602C_ACL_RULE_ONES_PLANE`` (128) holds the bits that must be 1
       (care and value). A bit clear in both is not compared. Indices 0-95 and
       128-223 hold entries, 96-127 and 224-255 read zero, and index 256 reads
       as index 0.
     - M
     - The whole index space read through the table engine; a rule written as a
       value plane plus a mask plane matches nothing, and one written as above
       drops its traffic (see the field codes below).
   * - Rule entry layout, bit positions in the 160-bit entry: the template
       number in bits 2:0; ingress port p at bit 10 + p; eight 16-bit compare
       slots from ``RTL9602C_ACL_RULE_SLOT0_LSB`` (16), slot k at bits 16k + 31
       to 16k + 16; the valid bit at ``RTL9602C_ACL_RULE_VALID_BIT`` (144), set
       in the ones plane. All eight slots compare. The driver compares all three
       template bits and all six port bits, its rule's port set and the others
       clear; compared alone, the bit of the rule's own port kept no port out.
     - M
     - After a full chip reset, rules on port 0: an EtherType match placed alone
       in slot k drops its target and passes a control frame for every k from 0
       to 7; clearing the ones plane stops the rule.
   * - A rule acts on the frames that come in on its own port and on no other.
     - M
     - 100 frames each way per case. A drop on ``sfp`` for EtherType
       ``0x88b5`` kept every frame from the host side and none from the PON; a
       drop on ``pon`` the reverse; so did drops on the C-tag 3005. When the
       driver compared only the bit of the rule's own port, a drop on VLAN
       3005, on ``sfp`` or on ``pon`` (in a test build), kept the frames of
       both ways. Ports 1 and 3 carry no traffic that could test theirs.
   * - ``RTL9602C_ACL_TMPL_FIELD`` (``0x015008``) holds the templates: slot k of
       template t is a 7-bit field code at bit 7(n mod 4) of word n/4, where n =
       8t + k; bits 31:28 of each word are unused. ``RTL9602C_ACL_TMPL_COUNT``
       (7) templates of ``RTL9602C_ACL_TMPL_SLOTS`` (8) slots fill the 14 words
       that end where ``RTL9602C_ACL_PORT_EN`` begins. All 56 slots read
       ``RTL9602C_ACL_TMPL_FIELD_NONE`` on a chip that nothing has programmed.
     - M
     - The slots read before the driver programs them; rules on templates built
       from six different field sets each matched their traffic (see the field
       codes below).
   * - A rule that names template 7, which the 3-bit field can express and no
       register holds, matches no frame at all. The driver uses templates 0
       to 6.
     - M
     - A template-7 rule comparing 0xffff in the slot that would hold the
       destination address passed every broadcast frame; the same comparison in
       a template of the driver's dropped them.

The field codes that the driver writes into the template slots:

.. list-table::
   :header-rows: 1
   :widths: 14 46 40

   * - Code
     - Macro
     - Compares
   * - ``0x00``
     - ``RTL9602C_ACL_TMPL_FIELD_NONE``
     - Nothing.
   * - ``0x01`` to ``0x03``
     - ``RTL9602C_ACL_TMPL_FIELD_DMAC0`` + 0 to 2
     - The destination address in three parts: bits 15:0, 31:16 and 47:32.
   * - ``0x04`` to ``0x06``
     - ``RTL9602C_ACL_TMPL_FIELD_SMAC0`` + 0 to 2
     - The source address in the same three parts.
   * - ``0x07``
     - ``RTL9602C_ACL_TMPL_FIELD_ETHERTYPE``
     - The EtherType.
   * - ``0x09``
     - ``RTL9602C_ACL_TMPL_FIELD_CTAG``
     - The C-tag: the VID in bits 11:0 and the priority in bits 15:13, all 0
       for a frame without a C-tag.
   * - ``0x10``, ``0x11``
     - ``RTL9602C_ACL_TMPL_FIELD_IPV4_SRC0`` + 0 and 1
     - The IPv4 source address, bits 15:0 and 31:16.
   * - ``0x12``, ``0x13``
     - ``RTL9602C_ACL_TMPL_FIELD_IPV4_DST0`` + 0 and 1
     - The IPv4 destination address, bits 15:0 and 31:16.
   * - ``0x14``
     - ``RTL9602C_ACL_TMPL_FIELD_IPV4_TOS_PROTO``
     - The IP protocol in bits 7:0. Bits 15:8, the TOS octet, are never
       compared by the driver.
   * - ``0x15``
     - ``RTL9602C_ACL_TMPL_FIELD_IPV6_TC_NH``
     - In bits 7:0, the protocol of the IPv6 payload behind any extension
       headers; in bits 15:8, the traffic class, never compared by the driver.
   * - ``0x40`` + n
     - ``RTL9602C_ACL_TMPL_FIELD_USER0`` + n
     - The window of user field selector n (see "The parser's field
       selectors").

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The field codes of the table above each compare the field they name, and
       the rule's ternary mask applies to the 16-bit slot.
     - M
     - 100 frames per case against a control that differed only in the matched
       field: ``protocol``, ``ip_proto``, ``dst_mac``, ``src_mac``, ``dst_ip``
       and ``src_ip`` each dropped the target and passed the control, and so did
       ``dst_port`` and ``src_port`` through the field selectors.
   * - ``RTL9602C_ACL_TMPL_FIELD_CTAG`` holds the C-tag's VID in bits 11:0 and
       its priority in bits 15:13, and 0 for a frame without a C-tag.
     - M
     - Count-only rules on ``sfp``, frames from the host side: the VID 4094
       matched 50 broadcasts of VLAN 4094 and the VID 4093 none; the VID 410
       matched 50 of VLAN 410, also with priority 0 named, and none with
       priority 5; the VID 0 matched 100 untagged frames, the VIDs 1 and 4095
       none. Of the codes 7 to 15, only 9 matched VLAN 4094.
   * - ``RTL9602C_ACL_TMPL_FIELD_IPV6_TC_NH`` holds, for an MLD message, 58
       (ICMPv6) and not the hop-by-hop header that comes first, and the traffic
       class 0 above it.
     - M
     - MLDv1 reports from the SFP port against the field: 58 in bits 7:0 and 0
       in bits 15:8 each matched 3 of 3; 0 in bits 7:0 and 58 in bits 15:8
       matched none.
   * - A flower ``ip_proto`` of an IPv6 rule is compared in
       ``RTL9602C_ACL_TMPL_FIELD_IPV6_TC_NH``, and an IPv6 rule may match an L4
       port.
     - M
     - ``tc filter add dev sfp ingress protocol ipv6 flower skip_sw ip_proto
       icmpv6 action drop`` dropped 3 of 3 ICMPv6 echo requests and passed 3 of
       3 UDP frames; ``ip_proto udp dst_port 5001`` dropped the UDP frames and
       passed the echo requests.
   * - ``RTL9602C_ACL_PORT_EN`` (``0x015040``): one bit per port turns ACL
       lookup on for frames entering that port. Every bit is clear out of reset.
     - M
     - With the bit clear a rule's target arrives; removing the last filter on
       port 0 clears the bit and the traffic returns.
   * - ``RTL9602C_ACL_DEFAULT_PERMIT`` (``0x015044``): one bit per port, the
       verdict for a frame that no rule matches: set permits it, clear drops it.
       Every bit is clear out of reset, so turning lookup on without it drops
       every frame entering the port. The driver sets and clears it together
       with the port's ``RTL9602C_ACL_PORT_EN`` bit: it sets the permit before
       the lookup and clears it after, so no frame meets the lookup without
       it.
     - M
     - One EtherType drop rule on port 0: with the bit clear 0 of 100
       non-matching frames arrived (103 with no rule); with it set, 103 arrived
       and the target was dropped.

Actions
-------

A rule's action is an entry of the second table plus a word of action classes.
The classes say which parts of the action entry apply, and the forwarding
decision is one of them.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_ACL_ACT_EN`` (``0x015048`` + 4i): one word per rule, the
       action classes that the rule's action entry applies;
       ``RTL9602C_ACL_ACT_EN_FWD`` (bit 4) is the forwarding decision and
       ``RTL9602C_ACL_ACT_EN_LOG`` (bit 3) the log class. Every word reads
       ``RTL9602C_ACL_ACT_EN_DEFAULT`` (``0x7f``) out of reset. The driver
       writes ``RTL9602C_ACL_ACT_EN_FWD`` for every rule, which drops, traps
       or passes, and ``RTL9602C_ACL_ACT_EN_LOG`` for a rule with a log
       counter, so no class that the rule did not program is applied.
     - M
     - Drop rules written with this word at ``0x10`` drop their traffic, and
       drop and trap rules with it at ``0x18`` drop and trap theirs and count
       them (see "Hit counts").
   * - A zero in ``RTL9602C_ACL_ACT_EN`` chains the entry to the one before it:
       entries n and n + 1 act as one rule that matches only when both patterns
       match, and only entry n's action applies. Any value from ``0x01`` to
       ``0x7f`` leaves the entry standalone. So a released entry gets
       ``RTL9602C_ACL_ACT_EN_DEFAULT`` back, never zero.
     - M
     - After a full chip reset, a rule in entry 0 and one in entry 5: zeroing
       the next entry's word made the rule pass everything, zeroing the
       previous one changed nothing, each of ``0x01`` to ``0x7f`` in the next
       entry kept it dropping, and a zeroed next entry given the same pattern
       made it drop again.
   * - Action entry layout: the forwarding decision in bits 42:41
       (``RTL9602C_ACL_ACT_FWD_LSB``) and its port mask in bits 40:37
       (``RTL9602C_ACL_ACT_FWD_PORTS_LSB``).
       ``RTL9602C_ACL_ACT_FWD_REDIRECT`` (1) with an empty port mask drops the
       frame; there is no separate drop code.
     - M
     - Every drop measurement above uses this encoding.
   * - A frame that a rule sends to the CPU, trapped or copied, carries the
       trap reason 128 plus the rule's entry in its receive descriptor.
     - M
     - The ``rxreason`` view of the conduit: 128 from entry 0, 129 from
       entry 1, 132 from entry 4.
   * - ``RTL9602C_ACL_ACT_FWD_MIRROR`` (2) with the CPU port's bit alone in the
       port mask forwards a matching frame as usual and sends a copy to the
       CPU. A frame that the switch sends to the CPU anyway, flooded for
       instance, arrives there once.
     - M
     - IGMPv2 and MLDv1 reports to a group in the table, whose members are the
       SFP and the PON port: 3 of 3 reached the OLT side and 3 copies the CPU.
       IGMPv3 reports, which go to 224.0.0.22 and are flooded, arrived at the
       CPU once each, by the flood.
   * - ``RTL9602C_ACL_ACT_FWD_TRAP`` (3) sends a matching frame to the CPU
       instead of forwarding it. A frame from the PON arrives on the GEM
       interface of its port, which marks it as forwarded by the switch, as it
       does every frame while it is bridged, so the bridge does not forward it
       either: a trapped frame reaches the host alone.
     - M
     - A trap rule on ``pon`` for EtherType ``0x88b5``: of 200 such frames that
       came through the PON for the host side none reached it, and all 200
       reached the CPU, on the GEM interface of the port they came in on, where
       a software ``tc`` filter counted them. The ``data.acl`` case of
       ``tests/device`` repeats this, the drop and the ordering below.
   * - The log class: bits 36:35 of the action entry
       (``RTL9602C_ACL_ACT_LOG_LSB``) hold its type and bits 34:30
       (``RTL9602C_ACL_ACT_LOG_IDX_LSB``) a counter. Type
       ``RTL9602C_ACL_ACT_LOG_COUNTER`` (1) counts each frame that the rule
       decides for in log counter ``RTL9602C_LOG_CNT(i)`` (``0x032600`` +
       4i), one of ``RTL9602C_LOG_COUNTERS`` (32) of 32 bits. A rule below
       another that matches the same frame counts nothing.
     - M
     - Trap and drop rules on ``pon`` with counters, under untagged frames of
       EtherType ``0x88b5`` from the network side: see "Hit counts".
   * - Each class is decided by the lowest matching entry that has it: a rule
       with ``RTL9602C_ACL_ACT_EN_LOG`` alone counts a frame and leaves its
       forwarding to the switch, or to the next matching rule with
       ``RTL9602C_ACL_ACT_EN_FWD``, whose own counter then counts nothing.
     - M
     - UDP frames to 239.5.0.9 from the network side, 20 at a time, to a group
       the host side had joined, with rules on ``pon`` that match the
       destination address: a rule with ``RTL9602C_ACL_ACT_EN_LOG`` alone,
       which is how a pass was offloaded then, let 20 of 20 through and
       counted 20; with a drop rule of a larger priority value added, none
       arrived, the counting rule counted 20 more and the drop rule none; with
       the drop rule moved to a smaller value, none arrived, the drop rule
       counted 20 and the counting rule nothing more.
   * - A rule on ``protocol 0x8864``, the EtherType of a PPPoE session, compares
       ``RTL9602C_ACL_TMPL_FIELD_ETHERTYPE``, which holds it behind a C-tag
       too.
     - M
     - Passes on ``sfp`` for EtherTypes ``0x8863`` and ``0x8864`` ahead of drops
       of every other frame: of 20 frames from the host side each, those of
       ``0x8864`` in VLAN 410 and of ``0x8863`` untagged all crossed, and none
       of ``0x88b5``, untagged or in VLAN 410, nor of ARP.
   * - A rule that passes decides the forwarding of the frames it matches:
       ``RTL9602C_ACL_ACT_FWD_MIRROR`` with no port in its mask forwards them
       as the switch would, and no rule of lower priority drops them; a rule
       of higher priority still decides first.
     - M
     - 100 frames of VLAN 3005 from the network side, rules on ``pon``: a pass
       alone let 100 through and counted 100; a pass at priority 10 above a
       drop at 20 let 100 through, the pass counting 100 and the drop none; a
       drop at 10 above a pass at 20 let none through and counted 100. The
       trap of the management VLAN at priority 1 on ``sfp`` still took every
       frame of that VLAN with a pass at 10 for it.
   * - A pass leaves a frame that the L3 engine routes on the hardware path,
       and a pass above a drop lets it through there.
     - M
     - A TCP transfer from a LAN host through the stick's NAT to an IPoE WAN,
       its connection ``[HW_OFFLOAD]``, with a pass on ``sfp`` for its frames
       above a drop of the same port, and a pass on ``pon`` for the replies:
       939 Mbit/s one way and 940 the other. (Runs at 42 Mbit/s the same day,
       first taken for an effect of the pass, were selector 3's: see "The
       parser's field selectors".)
   * - Type ``RTL9602C_ACL_ACT_LOG_METER`` (0) of the log class hands each frame
       the rule decides for to meter ``RTL9602C_ACL_ACT_LOG_IDX_LSB`` names,
       which drops it above its rate, in packet mode and in byte mode alike.
       The driver sets ``RTL9602C_ACL_ACT_EN_LOG`` for it as for a counter, for
       the downstream limit of a GEM port ("Limiting a GEM port downstream").
       Such a rule decides the log class for its frames, so a counter of a rule
       below it counts none of them.
     - M
     - A rule on ``pon`` keyed on flow 1 with a meter: 883 Mbit/s of TCP
       downstream fell to 32 in packet mode at 5000 packets a second and to 88
       in byte mode at 12500 units, and a rule on flow 2 changed nothing; a
       pass rule with a counter on the same frames counted 0 of 20 pings with
       the limit and 20 of 20 without it.
   * - Bit k of ``RTL9602C_LOG_TYPE`` (``0x034008``) chooses what counters 2k
       and 2k + 1 count, ``RTL9602C_LOG_TYPE_PACKETS`` (0) frames; bit k of
       ``RTL9602C_LOG_WIDE`` (``0x034004``) joins them into one counter of 64
       bits. Setup writes both words 0: every counter counts frames, in 32
       bits.
     - M, I
     - M: with both words 0 a counter counted 200 for 200 frames of 60 bytes.
       I: the other value of a type bit, and the joined counters, not
       measured.

The ACL can raise an interrupt: the source ``RTL9602C_IRQ_SRC_ACL`` of the
switch interrupt, which setup unmasks, and a latch ``RTL9602C_ACL_HIT_STAT``
whose field ``RTL9602C_ACL_HIT_STAT_TMPL`` (bits 7:0) has a bit for each
template. The handler and the latch are described on the *main* page, "The
switch interrupt". The class word of a rule has a class for the interrupt as
well as the ones for forwarding and logging; the driver enables no interrupt
class.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - With the interrupt source unmasked and a matching drop rule whose class
       word reads ``0x30`` (the forwarding class and the interrupt class), no
       ACL interrupt arrives and ``RTL9602C_ACL_HIT_STAT`` (``0x0151c8``) reads
       0 throughout. No rule that the driver writes enables the interrupt class,
       so the source has not been seen to fire.
     - M
     - 300 matching frames, the rule's action confirmed by the frame capture in
       drop mode; the switch interrupt count in ``/proc/interrupts`` rose only
       by the learning-limit alarms.

What the driver does with tc flower
-----------------------------------

A rule has eight slots. With full masks, a MAC address needs three of them, an
IPv4 address two, and the EtherType and the IP protocol one each, so a rule that
matches both MAC addresses, the EtherType and the IP protocol fills all eight
and one more field is refused. The rows below are the mapping from a flower rule
to an ACL rule.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - A flower rule on ingress whose single action is ``drop``, ``trap`` or
       ``pass`` becomes one ACL rule, a rule on the broadcast address, the
       group bit or ARP included; a ``police`` of the broadcast address or of
       ARP is storm control, and one of the group bit is refused (see "Storm
       control"). Accepted matches: EtherType, IP protocol, destination and
       source MAC and IPv4 addresses (with masks), L4 source and destination
       ports, and the type and code of ICMP and ICMPv6 (see "The parser's
       field selectors"); the EtherType of a PPPoE session, which flower
       carries in its PPPoE key rather than as the EtherType, compared as the
       EtherType, with the session's number and, as IPv4, the PPP protocol,
       and behind that the IP protocol, IPv4 addresses, L4 ports and ICMP type
       and code, all through the PPPoE field selectors; or an 802.1Q tag,
       its VID from 1 to 4094 and its priority if named, with the MAC
       addresses and nothing else, since a C-tag compared together with the
       other fields is not verified. Each field is
       cut into 16-bit slots and a slot whose mask is zero is left out. The IP
       protocol of an IPv6 rule, one with the exact EtherType ``0x86dd``, is
       compared in ``RTL9602C_ACL_TMPL_FIELD_IPV6_TC_NH``, which holds the
       protocol behind any extension headers as the flower match does; every
       other rule compares ``RTL9602C_ACL_TMPL_FIELD_IPV4_TOS_PROTO``.
     - M
     - The matches of the field codes above, through ``tc filter ... flower
       skip_sw ... action drop``. Drops of ``dst_mac ff:ff:ff:ff:ff:ff`` and
       of ``dst_mac 01:00:00:00:00:00/01:00:00:00:00:00`` on ``sfp`` let none
       of 600 broadcast and of 600 group-addressed frames from the host side
       reach the far end of the PON, and a trap of ``protocol arp`` none of
       600 ARP broadcasts; without the rules all 600 arrived.
   * - Refused with ``-EOPNOTSUPP`` and a message: egress; IPv6 addresses; any
       other key; a rule with no field left (it would drop every frame on the
       port); more than eight slots; an L4 port or an ICMP type without an
       exact IPv4 or IPv6 EtherType and an exact IP protocol; a tag rule on VID
       0 (an untagged frame reads 0), on an 802.1ad tag, on what follows the
       tag, or with any field but the addresses; a PPP protocol other than
       IPv4. Refused with
       ``-ENOSPC``: no template
       covers the fields and none is free; all 96 entries are in use, four of
       them by the driver's own rules (see "Rules of the driver's own").
     - M
     - ``tc filter add dev sfp ingress protocol ip flower skip_sw dst_port 4444
       action drop`` without ``ip_proto`` was refused; the 97th rule was refused
       with ``all 96 ACL rules are in use``; ``vlan_id 0``, ``protocol 802.1AD``
       and ``vlan_ethtype ipv4`` were refused, each with its message.
   * - A rule on a C-tag compares ``RTL9602C_ACL_TMPL_FIELD_CTAG``, which is
       measured on frames whose only tag is a C-tag. Whether the field holds
       the C-tag of a frame that has an S-tag in front of it, on the SFP and
       PON ports, which recognise S-tags (see the *bridging* page, "The S-VLAN
       block"), is not known: if it does, such a rule takes those frames too,
       which a flower rule on ``protocol 802.1Q`` in software would not. The
       OMCI daemon drops the single-tagged frames of a VID that its VLAN rules
       discard with such rules.
     - I
     - 100 frames of S-VID 200 in front of C-VID 410 from the host side, under
       a ``pass`` on ``vlan_id 410`` on ``sfp``, against the rule's count.
   * - Templates are shared: a rule takes the first template in use whose slots
       include each of its fields, in any slot (the rule masks the others), else
       the first unused template, whose eight slots it writes (the unused ones
       ``RTL9602C_ACL_TMPL_FIELD_NONE``). A template is counted by the rules
       that use it and is free when none does.
     - M
     - 96 EtherType rules on one shared template, each dropping only its own
       EtherType.
   * - Of two rules that match a frame, the one in the lower entry decides.
       The driver keeps the rules in entries ordered by the priority of their
       ``tc`` filter, a lower value lower, and a new rule after those of its own
       value (``rtl9602c_acl_place()``): when no free entry lies where the new
       rule belongs, the rules above that point move up one entry each into the
       first free entry above them, the topmost first, so that every rule stays
       in at least one entry while they move.
     - M
     - A drop and a trap rule for the same frames on ``pon``: with entries
       taken first-free, the rule added first decided whatever its priority;
       with the entries ordered, the one of priority 10 decided over the one of
       20 in both orders of adding, for drop over trap and for trap over
       drop.
   * - The IPv4 fields, the IP protocol, MAC addresses and the ports of the
       field selectors match frames that carry an 802.1Q tag as they match
       untagged ones, and frames from the PON's GEM ports alike. A port's mask
       applies as for any field. Counted by ``pass`` rules: on ``sfp``, from a
       host in VLAN 410, ``src_ip`` with ``ip_proto icmp`` 5 of 5 echo
       requests, ``src_mac`` with ``ip_proto udp`` 2590 of 2590 datagrams, and
       ``ip_proto tcp dst_port 5200/0xfffe`` 404,951 frames against 404,931
       TCP segments sent to port 5201; on ``pon``, from an IPoE service in
       VLAN 2002, ``src_ip`` with ``ip_proto icmp`` 5 of 5 echo replies.
     - M
     - ``tc -s filter show`` against the hosts' own counts (``ping``, iperf3,
       ``nstat``), traffic routed by the stick both ways.
   * - The IPv4 fields do not reach into a PPPoE session frame: they hold no
       IPv4 addresses for one, so a rule on them misses the IPv4 that a PPPoE
       session carries. A flower rule on ``protocol ppp_ses`` with
       ``ppp_proto ip`` compares it through the PPPoE field selectors instead
       (see "The parser's field selectors").
     - M
     - On ``pon``, ``src_ip 203.0.113.1 ip_proto icmp`` counted none of 20 echo
       replies that the concentrator sent over a PPPoE session in VLAN 2001,
       while ``protocol ppp_ses`` counted 50 frames over the same time.

Rules of the driver's own
-------------------------

With ``CONFIG_BRIDGE_IGMP_SNOOPING`` the driver writes four rules at setup
(``rtl9602c_acl_snoop_setup()``), so that the bridge sees the IGMP and MLD
messages it snoops while the switch forwards them (see the *bridging* page,
"Multicast snooping"): on the SFP port and on the PON port, one for IGMP and
one for the MLD messages that go to a group's own address.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The IGMP rule compares the EtherType ``0x0800`` and the IP protocol 2;
       the MLD rule the EtherType ``0x86dd``, the protocol 58 in
       ``RTL9602C_ACL_TMPL_FIELD_IPV6_TC_NH``, and in the window of field
       selector ``RTL9602C_FSEL_SPORT``, the first octet of the ICMPv6 message,
       the types 130 and 131 (``0x8200`` under the mask ``0xfe00``): the MLD
       query and the version 1 report. Each rule names all four fields and
       ignores those it does not compare, so the four share one template. Their
       action is ``RTL9602C_ACL_ACT_FWD_MIRROR`` to the CPU port.
     - M
     - 3 of 3 MLDv1 reports to a group in the table were copied, and none of 3
       UDP frames and 3 ICMPv6 echo requests to the same group (see
       "Actions").
   * - The rules take priority 65535, the largest a ``tc`` filter can have, and
       the entries after every rule of a smaller priority, so that a ``tc``
       rule that matches the same messages decides for them. Their cookies are
       1 to 4, which no ``tc`` rule has: a flower rule's cookie is a kernel
       address.
     - I
     - Design choice; a ``tc`` drop rule for IGMP on the SFP port would be
       seen to drop the reports instead of the copy.

Writing and removing a rule
---------------------------

Writing one rule, ``rtl9602c_acl_replace()``, ``rtl9602c_acl_place()`` and
``rtl9602c_acl_put()``, in order:

1. Find or build a template. Purpose: rules that need the same fields share
   one. A new template's eight slots are written one at a time by
   read-modify-write, because a word holds four slots. (M)
2. Choose the entry i by the rule's priority, moving the rules of larger
   priority values up one entry each when no free entry lies where it belongs
   (see "Rules, templates and lookup"). Each move writes the rule into the
   entry above as below, and the entry left over is retired. Purpose: the
   lower entry decides, and tc's lower priority value goes first. (M)
3. Write zeros to the ones plane at i + 128, then the zeros plane at i (five
   words). Purpose: the entry cannot match yet, because its valid bit is in
   the ones plane. (M)
4. For a rule from ``tc``, take a free log counter, if one is left, and note
   what it reads. Purpose: the rule's hits are counted from here (see "Hit
   counts"). (M)
5. Write the action entry at i (three words): the decision and its port mask,
   and the log class with the counter. (M)
6. Write ``RTL9602C_ACL_ACT_EN(i)`` = ``RTL9602C_ACL_ACT_EN_FWD``, with
   ``RTL9602C_ACL_ACT_EN_LOG`` for a rule with a counter. Purpose: only the
   classes that the rule programmed apply. (M)
7. Write the ones plane at i + 128, which holds the valid bit. Purpose: it goes
   last, so that no frame meets a half-written rule. (M)
8. Set the port's ``RTL9602C_ACL_DEFAULT_PERMIT`` bit, then its
   ``RTL9602C_ACL_PORT_EN`` bit. Purpose: lookup without the permit drops every
   frame that no rule matches. (M)

Removing one, ``rtl9602c_acl_del()``, in order:

1. Write zeros to the ones plane at i + 128. Purpose: the valid bit goes and
   the rule stops. (M)
2. Write ``RTL9602C_ACL_ACT_EN_DEFAULT`` to ``RTL9602C_ACL_ACT_EN(i)``, and
   never 0. Purpose: a zero would chain the next entry to this one. (M)
3. Drop the template's use count, and give the rule's log counter back.
   Purpose: a template that no rule uses is free again, and so is a counter.
   (M)
4. If the port has no rule left, clear its ``RTL9602C_ACL_PORT_EN`` and
   ``RTL9602C_ACL_DEFAULT_PERMIT`` bits, in that order. Purpose: a port without
   rules needs no lookup, and the lookup is off before the permit goes. (M)

The steps are checked as follows. Adding: step 1 by the rules on templates built
from six different field sets that each matched their traffic; step 2 by the
whole index space read through the table engine; steps 3 and 6 by the drop
measurements, which use this action encoding and this valid bit; steps 4 and 5
by the counts of "Hit counts", and step 5 also by the drop rules that dropped
with the class word at ``0x10``; step 7 by the frames that arrived with the
permit bit set and none with it clear. Removing: step 1 by clearing the ones
plane stopping a rule; step 2 by the chaining measurement; step 3 by 96 rules
sharing one template and by a counter counting from zero for a rule added
again; step 4 by the traffic returning when the last filter on port 0 was
removed.

Hit counts
----------

Each rule that ``tc`` offloads to the ACL takes one of the 32 log counters
while one is free, and the switch counts in it every frame for which the rule
decides. ``cls_flower_stats``, which ``tc -s filter show`` calls, reports the
frames counted since the last report; the counters count no bytes, so the bytes
read 0, as with other switches that count frames only. A rule added while all
32 are taken works without a count. The driver's own rules (see "Rules of the
driver's own") take none. A counter of 32 bits would wrap within a minute only
above 71 million frames a second, and the counter fold, which runs every
minute (see the *main* page, "Per-port counters"), adds every counter in use to
its rule's total, so a total never misses a wrap.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - A trap or drop rule with a counter counts each frame it decides for, a
       read reports only what is new, and a rule above it that decides first
       leaves its count alone. A drop's frames show as dropped too, as ``tc``
       counts the frames of a drop action.
     - M
     - 200 untagged frames of EtherType ``0x88b5`` at a time from the network
       side, with rules on ``pon``: a trap reported ``Sent 0 bytes 200 pkt``,
       then 400 after 200 more and still 400 read again with no traffic; a
       drop, added again in its place, 200 and ``dropped 200``; with a trap of
       priority 5 added above the drop of 10, 300 more frames gave the trap 300
       and left the drop at 200. No frame reached the host side while a rule
       was in place, and 200 did once the rules were gone.
   * - A rule that passes counts the frames it matches while they go on as
       before, tagged frames by the fields behind the tag: an IPv4 rule on the
       destination address, an IPv6 rule on the destination MAC address.
     - M
     - Rules on ``pon`` for groups the host side had joined: ``protocol ip
       flower skip_sw dst_ip 239.5.0.20 action pass`` reported ``Sent 0 bytes
       300 pkt`` for 300 frames in VLAN 420, all of which arrived; ``protocol
       ipv6 flower skip_sw dst_mac 33:33:00:05:00:20 action pass`` 300 for 300
       frames to ff3e::5:20 in VLAN 420, all of which arrived.

The parser's field selectors
============================

No fixed field code of the ACL finds the Layer 4 ports. The parser offers user
field selectors instead: each cuts a 16-bit window out of the frame, at a byte
offset from a chosen origin, and hands it to the ACL under a field code of its
own. The driver points two of them at the source port and the destination port
of a UDP or TCP header, at the start of the IP payload, and never changes them.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_FIELDSEL_CFG`` (``0x023144`` + 4n) configures user field
       selector n: a 16-bit window cut out of the frame at byte offset
       ``RTL9602C_FIELDSEL_CFG_OFFSET`` (bits 10:3) from the origin
       ``RTL9602C_FIELDSEL_CFG_ORIGIN`` (bits 2:0).
       ``RTL9602C_FIELDSEL_CFG_ORIGIN_IP_PAYLOAD`` (6) is the start of the IP
       payload, the L4 header. A template slot compares selector n's window with
       field code ``RTL9602C_ACL_TMPL_FIELD_USER0`` + n, and the rule's ternary
       mask applies to it.
     - M
     - A selector at IP-payload offset 2 asked for 4444 dropped UDP frames to
       port 4444 and passed port 5555, and the reverse when asked for 5555;
       offset 0 matched the source port; the value ``0x1100`` with the mask
       ``0xff00`` matched port 4444 (``0x115c``) and not 5555.
   * - At setup the driver points selector ``RTL9602C_FSEL_SPORT`` (0) at
       IP-payload offset 0 and ``RTL9602C_FSEL_DPORT`` (1) at offset 2, and
       never changes them. A flower ``src_port`` or ``dst_port`` becomes field
       code ``0x40`` or ``0x41`` with the port's value and mask.
     - M
     - ``tc filter add dev sfp ingress protocol ip flower skip_sw ip_proto udp
       dst_port 4444 action drop`` dropped port 4444 and passed 5555;
       ``src_port 33333`` dropped the frames carrying it.
   * - A flower ``type`` and ``code`` of ICMP or ICMPv6 become field code
       ``0x40``, the window of ``RTL9602C_FSEL_SPORT``, with the type in the
       high octet and the code in the low one, each under its own mask.
     - M
     - On ``sfp``, ``flower skip_sw ip_proto icmpv6 type 143 action trap`` and
       ``type 131``, with ``ip_proto 2`` for IGMP: of 3 MLDv2, 3 MLDv1 and 3
       IGMPv2 reports for new groups none reached the OLT side, the bridge
       snooped all three groups from the trapped copies, and 3 of 3 ICMPv6 echo
       requests (type 128) to a group passed; without the rules all reports
       passed.
   * - For an IPv6 packet the IP payload starts behind the extension headers:
       the window at offset 0 holds an ICMPv6 message's type and code. Origin 5
       is the start of the IPv6 header.
     - M
     - MLDv1 reports, which carry a hop-by-hop header: a selector at IP-payload
       offset 0 matched the type 131 (``0x8300`` under ``0xff00``) and not the
       hop-by-hop header's next header (``0x3a00``); at offset 8, nothing
       matched the type. At origin 5 offset 6, the window held ``0x0001``, the
       next header 0 and the hop limit 1.
   * - Origin ``RTL9602C_FIELDSEL_CFG_ORIGIN_PPPOE`` (2) is the start of the
       PPPoE header of a session frame, behind any C-tag. At setup
       (``rtl9602c_fsel_pppoe_setup()``) the driver points nine selectors
       there: ``RTL9602C_FSEL_PPPOE_SID`` at offset 2, the session's number;
       ``RTL9602C_FSEL_PPP_PROTO`` at 6, the PPP protocol; and into the IPv4
       header that starts at 8, ``RTL9602C_FSEL_PPPOE_TTL_PROTO`` at 16 (the
       protocol in the low octet), the source address at 20 and 22, the
       destination at 24 and 26, and, for a header of five words, the L4
       ports, or an ICMP type and code, at 28 and 30. A flower rule on
       ``protocol ppp_ses`` compares its session, ``ppp_proto ip`` and the
       fields behind it through them.
     - M
     - On ``pon``, echo replies from the concentrator over a PPPoE session in
       VLAN 2001: ``ppp_proto ip src_ip 203.0.113.1 dst_ip 203.0.113.22 ip_proto
       icmp type 0 code 0`` counted 20 of 20, the same rule on ``src_ip
       203.0.113.2`` none; ``pppoe_sid 4800 ppp_proto ip ip_proto icmp``
       counted 10 of 10 and the stick's other session, 4864, none. The
       destination port's window, at 30, is inferred from the source port's
       at 28 and the UDP and TCP layouts below. With the selectors moved off
       selector 3 (next rows), ``ppp_proto ip src_ip 203.0.113.1 ip_proto
       icmp`` counted 20 of 20 again.
   * - The PPPoE windows assume an IPv4 header of five words: behind a longer
       one, with options, the L4 windows hold option octets and a port or ICMP
       match misses.
     - I
     - RFC 791, section 3.1, "Internet Header Length"; not measured.
   * - Selector 3 must keep the value reset leaves it, origin and offset 0:
       pointed at the PPPoE header's octet 6, with no rule using it, it had the
       L3 engine hand every frame it routed to the CPU with forwarding reason 8,
       and the same window on selector 11 did not. So the PPPoE selectors skip
       it, and setup writes it back, in case a kernel before moved it.
     - M
     - A TCP transfer routed through the stick's NAT, no ACL rule of a user:
       42 Mbit/s with the PPPoE selectors in place, 939 with all of them back
       at 0, and, moving them back one group at a time through ``fsel``, slow
       exactly while selector 3 was moved; with selector 3 at 0 and its window
       on 11, 941.
   * - Selector 2 must keep the value reset leaves it too: pointed at the
       PPPoE header's octet 2, the session's number, with no rule using it,
       it stopped the malformed-frame checks that read the TCP flags or the
       UDP length (see "Malformed-frame (DoS) checks"), which then passed
       every frame of their shape. So the session's number is compared
       through ``RTL9602C_FSEL_PPPOE_SID``, selector 12, and setup writes
       selector 2 back to 0 as it does selector 3.
     - M, I
     - M: frames forwarded from ``sfp`` to the PON with checks 1 to 12 on and
       every check dropping, 300 of each shape at 100 a second: with the
       PPPoE selectors in place SYN with FIN, Xmas, null scan, SYN from port
       80 and a UDP length larger than the datagram passed 300 of 300; with
       selector 2 alone at 0 they were dropped 300 of 300, and with selector
       2 at 0 and its window on 12, SYN with FIN, Xmas, null scan, SYN from
       port 80, SYN with data, the UDP bomb and a TCP fragment were dropped
       300 of 300, and plain SYNs under check 13 at threshold 0 as well. I:
       that the session's number compares on selector 12 as it did on 2; a
       ``pppoe_sid`` rule over a session would confirm it.
   * - ``fsel`` (debugfs, mode 0600) lists the 16 selectors as "<n> <origin>
       <offset>"; writing the same three numbers points selector n elsewhere,
       for measurement, and setup restores the driver's selectors.
     - M
     - The listing read after setup, and the selectors moved and restored to
       find selector 3's effect.
   * - UDP and TCP headers carry the source port in octets 0-1 and the
       destination port in octets 2-3.
     - P
     - RFC 768, "Format"; RFC 9293, section 3.1.
   * - A selector cuts its window whatever the frame carries, including a frame
       with no L4 header, which is why the driver accepts a port match only
       together with an exact IPv4 or IPv6 EtherType and an exact IP protocol.
     - I
     - Not load-bearing: the driver only refuses more. A port-only rule compared
       against ARP frames with a chosen value at that offset would confirm it.

The classifier
==============

The classifier has 256 entries in two patterns, which lay a rule out
differently (see the pattern rows below): the driver keeps the VLAN rules that
compare an S-tag in the 32 entries of pattern 0, and the other VLAN rules and
the stream entries in the 224 of pattern 1. An entry is a rule, an action and
a set of action classes.
A rule keys on the direction of the frame, upstream when it enters by a user
port and downstream when it enters by the PON port, and, if it asks, on the
ingress port and on the frame's tags, the C-tag's VID and its priority. An
action assigns the frame a GEM stream, the flow number of a GEM port, or acts on
its tags, and the classes say which parts of the action apply. When several
entries match a frame the lowest-numbered applies.

The driver uses the classifier for two things. The first is to give the frames
that the switch forwards to the PON port their GEM stream, without which they do
not leave (see the last row of "Entries and rules"). The second is the VLAN tag
operations: the translation that the stick exists for, a rule that matches one
C-VID and assigns another, and the rules that push, pop or reprioritise a tag.
As services they are described on the *bridging* page ("Bridging the GEM ports"
and "VLAN tag operations"); this page describes the entries.

Entries and rules
-----------------

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The classifier holds ``RTL9602C_CLS_ENTRIES`` (256) entries in the table
       engine: the rule planes as table type
       ``RTL9602C_TBLACC_CMD_TABLE_CLS_RULE`` (4), two words; the actions as
       ``RTL9602C_TBLACC_CMD_TABLE_CLS_ACT`` (5), three words. As in the ACL,
       index i holds the must-be-0 plane (care and not value) and index i +
       ``RTL9602C_CLS_RULE_ONES_PLANE`` (``0x100``) the must-be-1 plane (value).
     - T
     - Frames that the switch forwards to the PON port reach the far side of an
       OLT only through the stream entries: bridged traffic from the host, and a
       routing test.
   * - ``RTL9602C_CLS_CTRL`` (``0x01600c``) bits 12:5 read 128 on this board
       before the driver wrote them, and the entries below 128 matched rules
       in the layout that the rows below describe.
     - M
     - The boot log line ``classifier: 128 entries usable of 256`` of an
       earlier driver, which read the field and used the entries below it; its
       stream entries at 127 downwards gave bridged and routed frames their
       streams.
   * - The field, ``RTL9602C_CLS_CTRL_PATTERN1_NUM``, is the number of entries
       at the top of the table whose rules follow a second pattern, pattern 1:
       entry i follows it when i is at least 256 less the field, and the
       others follow pattern 0, the layout of the rows below. At 128 this and
       the reading of an earlier driver, the first entry of a second layout,
       agree. Setup writes ``RTL9602C_CLS_PATTERN1_NUM`` (224) there before it
       retires every entry, reads it back, logs the patterns (``classifier:
       entries 0 to 31 of pattern 0, 32 to 255 of pattern 1``) and keeps the
       first entry of pattern 1 (``cf_p1``).
     - M
     - With 224 written, the boot log read ``classifier: entries 0 to 31 of
       pattern 0, 32 to 255 of pattern 1``, the ``cf`` view ``pattern-1
       entries 224, from 32``, and the port's stream entry was ``VALID`` at
       255. Through the lab OLT, 100 frames per case, each with a marker and
       a number: untagged IPv4 from the host with no rule but that stream
       entry left the OLT untagged; the rules of pattern 1 at 32 upwards and
       of pattern 0 at the bottom matched and acted as the rows below and the
       *bridging* page ("VLAN tag operations") say. The field's value out of
       reset is not measured (see "Open questions").
   * - A rule of pattern 1 on template 0 keeps the bits of rule word 0 that the
       driver writes where pattern 0 has them: ``RTL9602C_CLS_RULE_UNI``,
       ``_CTAG``, ``_STAG``, ``_PRI``, ``_VID`` and ``_DS``, and the internal
       priority at bits 7:5 (``RTL9602C_CLS_RULE_INTPRI``). In bits 30:23 it
       holds the IP TOS octet of an upstream frame or the GEM index of a
       downstream one (``RTL9602C_CLS_RULE1_TOS``), and in word 1 bits 15:0,
       below ``RTL9602C_CLS_RULE_VALID``, the frame's EtherType; on template
       1, word 1 holds the TCI of the inner tag instead. The driver compares
       none of these other bits and writes every entry of pattern 1 on
       template 0, so its entries mean in pattern 1 what they meant in
       pattern 0.
     - M, I
     - M: through entries of pattern 1 and the lab OLT, 100 frames per case
       and none unmarked: the port's stream entry at 255 (``_UNI``) passed
       untagged IPv4 up; a translation of C-VID 410 to 2002 on ``sfp``
       (``_CTAG``, ``_VID``, ``_STAG`` as 0) took 410 with PCP 5 up as 2002
       with PCP 5, a single tag, and no frame of 411 arrived in 2002; one of
       2002 to 410 on ``pon`` (``_DS``) delivered 2002 to the host as 410,
       a single tag. I: ``_PRI`` in pattern 1, which no rule of these
       compared (see "Open questions"), and the fields the driver does not
       write, the internal priority among them, which need frames of their
       own.
   * - In pattern 1, ``RTL9602C_CLS_RULE_VID`` and ``_PRI`` are those of the
       frame's outer tag, the S-tag of a frame with one, and
       ``RTL9602C_CLS_TMPL_CFG`` applies to pattern 0 alone. The driver's
       rules of pattern 1 compare the S-tag bit as 0, so their outer tag is
       the C-tag that template 0 names in pattern 0.
     - I
     - The driver does not depend on it. An entry of pattern 1 with the S-tag
       bit and VID 200 matching S-VID 200 alone and in front of C-VID 100, and
       not C-VID 200 alone, would settle it.
   * - Across the two patterns, as within one, the lowest matching entry
       applies: a VLAN rule of pattern 0 on an S-tag takes precedence over a
       stream entry of pattern 1 that keys on the port alone.
     - M
     - Measured for that pair. Upstream, 100 frames of S-tag ``0x88a8`` VID
       200 in front of C-VID 100, under a rule at the bottom of pattern 0, on
       template 1, rewriting the S-VID to 300, and the port's stream entry
       at 255 matching them too: all 100 left the OLT with ``0x88a8`` VID 300
       in front of ``0x8100`` VID 100.
   * - ``RTL9602C_CLS_CTRL`` bits 1:0 are one field that decides what happens to
       a frame that matches no entry: the value 2 drops it (forwarding reason
       239), in whichever direction has no matching entry; 0, 1 and 3 let it
       through. Bit 2 changes nothing observed. Setup writes bits 1:0 to 0 and
       the driver writes them nowhere else; it never writes bit 2. The ``cf``
       view prints bits 1:0.
     - M
     - One upstream stream entry installed and the eight values of bits 2:0
       swept under traffic both ways through the PON: the values 2 and 6
       discarded every downstream frame at the PON port (reason 239 in the frame
       capture) and the others passed them; upstream frames passed under all
       eight.
   * - ``RTL9602C_CLS_CTRL_PON_EN`` (bit 3 of ``RTL9602C_CLS_CTRL``) makes the
       C-tag actions of the entries apply to the frames that cross the PON
       port. With it clear an entry still matches and gives its stream, but
       the frame leaves with the tag it came with. Setup sets it, and nothing
       clears it; the ``cf`` view prints the word (``cls cfg``).
     - M
     - With the bit clear, an upstream translation entry without a stream
       lost all 200 frames of its VID, and with the port's stream all 200
       arrived untranslated; with the bit set they arrived translated. Frames
       of other VIDs, and untagged ones, crossed both ways unchanged with the
       bit set.
   * - A full chip reset leaves ``RTL9602C_CLS_CTRL`` bits 1:0 at 0, which lets
       unmatched frames through, and setup writes 0 there too. The driver
       installs no downstream entries of its own, so it depends on the value
       0, not on what power-on or an earlier kernel left.
     - M
     - ``cf`` read ``upstream permit 0`` after a reset by the watchdog and
       after a warm reboot; the sweep in the row above passed frames both ways
       with the value 0.
   * - Rule word 0: ``RTL9602C_CLS_RULE_UNI`` (bits 2:0) is the port that an
       upstream frame entered by.
     - T
     - Entries keyed on the ingress port alone give that port's frames their
       stream: bridged traffic from the host, a routing test and PPPoE over a
       routed port reach the far side.
   * - Rule word 0: ``RTL9602C_CLS_RULE_DS`` (bit 31) is set for a frame
       travelling downstream (entering by the PON port). The driver always
       compares it: set in a downstream entry, clear in an upstream one.
     - M
     - In the unmatched-frame sweep above, an upstream entry keyed on port 0
       with this bit compared as 0 matched no downstream frame.
   * - Rule word 1: ``RTL9602C_CLS_RULE_VALID`` (bit 16), written in the ones
       plane; zeroing both words of the ones plane retires the entry.
     - T
     - As for the ingress-port key; after ``tc filter del`` of a translation the
       entry no longer shows ``VALID`` in the ``cf`` view.
   * - Rule word 1 of an entry of pattern 1 on template 0,
       ``RTL9602C_CLS_RULE1_ETYPE`` (bits 15:0), is the frame's EtherType. The
       driver compares it for a VLAN rule on an untagged frame that names one,
       which takes an entry of pattern 1: in the zeros plane the bits of the
       EtherType that are 0, in the ones plane those that are 1, beside
       ``RTL9602C_CLS_RULE_VALID``; for ``0x88b5`` the words ``0x0000774a``
       and ``0x000188b5``. It writes nothing below the valid bit in any other
       entry, as pattern 0 holds other keys there.
     - T, M
     - T: the KUnit case ``rtl9602c_test_cf_planes`` reads the planes of
       such an entry. M: through the lab OLT, 100 frames per case.
       Downstream, under a push of VID 777 on ``0x88b5`` on ``pon``, 100
       untagged frames of ``0x88b5`` arrived at the host with C-VID 777, and
       100 of ``0x88b6`` untagged. Upstream, under pushes of VID 2002 on
       ``0x8863`` and on ``0x8864`` on ``sfp``, entries 32 and 33, the
       untagged frames of each left the OLT as C-VID 2002 with their own
       EtherType behind the tag.
   * - Rule word 0: ``RTL9602C_CLS_RULE_CTAG`` (bit 3) is set when the frame
       carries a C-tag, at its front or behind an S-tag, and
       ``RTL9602C_CLS_RULE_VID`` (bits 22:11) holds the VLAN ID of the tag that
       the entry's template names (``RTL9602C_CLS_TMPL_CFG``, below).
     - M
     - Under a translation of 410 to 1410 on ``sfp`` and of 1410 to 410 on
       ``pon``, 200 frames of C-VID 410 sent into the SFP port left the far side
       of the OLT as 1410, and 200 of C-VID 1410 sent from there left the SFP
       port as 410; frames of the other VID in each direction, and untagged
       ones, passed unchanged. An entry with the S-tag bit and this bit, both
       set, matched 100 frames of S-VID 200 in front of C-VID 100 and none of
       100 of S-VID 200 alone.
   * - Rule word 0: ``RTL9602C_CLS_RULE_PRI`` (bits 10:8) holds the priority
       of the same tag.
     - M
     - A translation with ``vlan_prio 5`` in its match translated 100 frames of
       priority 5 and none of 100 of priority 2; an S-tag entry with priority
       3 took 100 frames of S-VID 200 with priority 3, both ways, and none of
       100 with priority 5.
   * - Rule word 0: ``RTL9602C_CLS_RULE_STAG`` (bit 4) is set when the frame
       carries an S-tag, which the switch recognises only on a port in S-VLAN
       uplink mode; the driver puts the SFP and PON ports in that mode (see the
       *bridging* page, "The S-VLAN block"). The driver's entries on an
       untagged frame or a C-tag compare it as 0.
     - M
     - With the SFP and PON ports in the mode, an entry with this bit and the
       S-VID 200 matched frames of S-VID 200 alone and in front of C-VID 100,
       both ways, and none of S-VID 201 or of C-VID 200; one on a C-tag left
       S-VID 200 in front of its C-VID alone. Out of the mode no entry with the
       bit matched them (see the *bridging* page, "VLAN tag operations").
   * - ``RTL9602C_CLS_TMPL_CFG(t)`` (``0x016030`` + 4t, t = 0 or 1): where
       template t takes the VID and priority of the rule from, upstream
       (``RTL9602C_CLS_TMPL_CFG_US_VID`` and ``_US_PRI``, bits 1:0 and 3:2)
       and downstream (``_DS_VID`` and ``_DS_PRI``, bits 5:4 and 7:6):
       ``RTL9602C_CLS_TMPL_CFG_TAG_C`` (0) the C-tag, also the one behind an
       S-tag, and ``RTL9602C_CLS_TMPL_CFG_TAG_S`` (1) the S-tag. Both words
       read 0 out of reset. Setup writes template 0
       (``RTL9602C_CLS_TMPL_C``) with the C-tag and template 1
       (``RTL9602C_CLS_TMPL_S``) with the S-tag, both ways.
     - M
     - Downstream, an S-tag entry with VID 100 on template 0 matched frames of
       S-VID 200 in front of C-VID 100, and one with VID 200 did not; on
       template 1 with ``_DS_VID`` 1 the entry with VID 200 matched them and
       S-VID 200 alone, and not S-VID 201; with 2 it matched as with 0, and
       with 3 neither. Upstream, template 1 matched S-VID 200 and its priority
       3. The ``cf`` view prints both words (``templates``).
   * - Action word 0 in an upstream entry: ``RTL9602C_CLS_ACT_FLOW_SET``
       (bit 23) gives the frame a stream and ``RTL9602C_CLS_ACT_FLOW`` (bits
       30:24) is the stream, the GEM port's flow number (see the *PON* page).
       The driver writes these bits in upstream entries only.
     - T
     - Bridged traffic from the host, a routing test and PPPoE over a routed
       port reach the far side of an OLT.
   * - Action word 1, the C-tag plane: ``RTL9602C_CLS_ACT_CVID_SET`` (bit 18)
       assigns the C-VID held in ``RTL9602C_CLS_ACT_CVID`` (bits 14:3),
       ``RTL9602C_CLS_ACT_CPRI_SET`` (bit 21) the priority held in
       ``RTL9602C_CLS_ACT_CPRI`` (bits 17:15), and ``RTL9602C_CLS_ACT_CTAG``
       (bits 2:1) says what becomes of the C-tag: ``RTL9602C_CLS_ACT_CTAG_TAG``
       (1) gives the frame a C-tag with the assigned VID, replacing the one it
       has or adding one to an untagged frame, with the assigned priority or
       else the one it had; ``RTL9602C_CLS_ACT_CTAG_UNTAG`` (2) takes the tag
       off; and with 0 or 3 the frame keeps its tag and VID, the assignment
       notwithstanding.
     - M
     - Frames of C-VID 410 and PCP 5 under an upstream entry assigning 1410,
       and of 1410 under a downstream entry assigning 410, with each value of
       the field: 1 delivered 1410/5 and 410/5, 200 of 200; 2 delivered the
       downstream frames untagged; 0 and 3 delivered them as sent. With the
       priority assigned, 410/5 left as 1410/6, and untagged frames left as 410
       with the priority assigned, 100 of 100.
   * - Action word 0, the S-tag plane: ``RTL9602C_CLS_ACT_STAG`` (bits 2:0)
       says what becomes of the outer tag, with the VID of
       ``RTL9602C_CLS_ACT_SVID`` (bits 14:3) under
       ``RTL9602C_CLS_ACT_SVID_SET`` (bit 21) and the priority of
       ``RTL9602C_CLS_ACT_SPRI`` (bits 17:15) under ``RTL9602C_CLS_ACT_SPRI_SET``
       (bit 18): ``RTL9602C_CLS_ACT_STAG_ADD`` (1) puts an S-tag with the TPID
       of ``RTL9602C_SVLAN_TPID_CFG_PRIMARY`` in front of a frame without one,
       and rewrites the S-tag of a frame with one;
       ``RTL9602C_CLS_ACT_STAG_CTPID`` (2) rewrites the S-tag into a tag with
       the C-tag's TPID, ``0x8100``; ``RTL9602C_CLS_ACT_STAG_POP`` (3) takes
       the S-tag off; 0 leaves the frame as it is. Of the other values, 4 left
       the frame alone and 5 did as 1.
     - M
     - Upstream, 100 frames of C-VID 100 and priority 1 left as S-VID 200 with
       priority 3 in front of the C-tag, and untagged frames as S-VID 300 with
       priority 2. Downstream, of S-VID 200 with priority 3 in front of C-VID
       100 and of 200 alone, with the VID 300 and the priority 4 assigned: 1
       and 5 delivered S-VID 300 with priority 4, 2 C-VID 300 with priority 4,
       3 the frames without the S-tag, and 0 and 4 the frames as sent.
   * - The two planes are separate fields of one action entry, so one entry
       can act on both tags: its C-tag plane gives an untagged frame a C-tag,
       or rewrites the frame's C-tag, and its S-tag plane puts an S-tag in
       front of it. The driver writes both for a rule that writes two tags
       (see the *bridging* page, "VLAN tag operations").
     - M
     - Upstream, one entry of pattern 1 on untagged ``0x88b5`` writing C-VID
       410 with priority 5 and S-VID 2002 with priority 3: 100 of 100 frames
       left the OLT with ``0x88a8`` VID 2002 PCP 3 outside and ``0x8100`` VID
       410 PCP 5 inside. Downstream, one entry of pattern 0 on template 1
       popping both tags: 100 frames of ``0x88a8`` VID 200 in front of
       ``0x8100`` VID 410 arrived at the host untagged.
   * - ``RTL9602C_CLS_ACT_EN(i)`` (``0x016038`` + 4i): which of entry i's action
       classes apply. The driver writes ``RTL9602C_CLS_ACT_EN_OTHERS`` and
       ``RTL9602C_CLS_ACT_EN_FLOW`` together (``0x3f``) for an upstream entry,
       and its stream is applied.
     - T
     - As for the stream in action word 0.
   * - ``RTL9602C_CLS_ACT_EN_FLOW`` (bit 5) is stream assignment and
       ``RTL9602C_CLS_ACT_EN_OTHERS`` (bits 4:0) are forwarding, DSCP, priority,
       C-tag and S-tag; the value ``0x1f`` that the driver writes for a
       downstream entry applies its C-tag action.
     - M
     - The downstream translation of the C-tag row above applies with
       ``0x1f``.
   * - ``RTL9602C_CLS_ENTRY_TMPL`` (``0x016010`` + 4(i/32), bit i mod 32): the
       template that entry i is matched with. The driver sets the bit, template
       1, for an entry on the VID or priority of an S-tag, and clears it,
       template 0, for every other; an entry on an S-tag is in pattern 0, so
       every entry of pattern 1 has template 0.
     - M, I
     - M: the template rows above, all in pattern 0. I: that the bit chooses
       what word 1 holds in pattern 1 (the pattern rows above).
   * - When a frame matches several entries, the classifier acts on the
       lowest-numbered one. The driver depends on it: stream entries are taken
       from the top of pattern 1 and the VLAN rules below them, so an upstream
       rule must name the stream itself; and the VLAN rules of a pattern are
       kept in the order of their tc priorities.
     - M
     - Against an operator's OLT, an entry that passed the same VID through at a
       lower index applied instead of a translation at a higher index; once the
       lower entries were removed the translation applied and the PPPoE link
       behind it came up within 15 s. Through the lab OLT, with rules on
       untagged frames at tc priorities 3 (``0x88b5``), 5 (every untagged
       frame, a push of 2001) and 10 and 11 (``0x8863`` and ``0x8864``, a
       push of 2002), the ``cf`` view held them at 32, 33, 34 and 35 in that
       order, and 100 untagged frames each of IPv4 and of ``0x8863`` left the
       OLT in VLAN 2001, none in 2002.
   * - A frame that the switch forwards to the PON port leaves on the fibre only
       if a classifier entry gave it a stream; without one the switch counts it
       transmitted on the PON port and it never arrives. A frame that the CPU
       sends names its stream in its transmit descriptor instead (see the *CPU
       port* page).
     - M
     - A routed flow with no stream entry: the PON port counted 100 frames sent
       and 0 discarded while the far side received none of them; with the
       driver's entry the flow arrives.

What the driver writes
----------------------

The entries that the driver composes, all in ``rtl9602c-offload.c``:

.. list-table::
   :header-rows: 1
   :widths: 22 30 34 14

   * - Entry
     - Rule compares
     - Action, and action classes
     - Taken from
   * - Stream entry of a routed port, or of a port in the GEM bridge while no
       VLAN claims a GEM flow
     - Upstream; the ingress port (``RTL9602C_CLS_RULE_UNI``).
     - ``RTL9602C_CLS_ACT_FLOW_SET`` and ``RTL9602C_CLS_ACT_FLOW``: the routed
       flow, or the bridge's upstream flow. Classes ``0x3f``.
     - The top of pattern 1, downwards.
   * - Stream entry of a port in the GEM bridge that also sends routed frames,
       while VLANs claim GEM flows
     - Upstream; the ingress port.
     - The routed flow. Classes ``0x3f``. Taken before the port's entries for
       its claimed VLANs, so that it sits above them and applies to the
       frames none of them takes: the routed ones, which arrive in the VLAN
       of the link the session's address is handed on in, which the bridge
       does not carry.
     - The top of pattern 1, downwards.
   * - Stream entry of a bridged port for one claimed VLAN
     - Upstream; the ingress port; a C-tag with that VID; no S-tag.
     - The stream of that VLAN's GEM interface. Classes ``0x3f``.
     - The top of pattern 1, downwards.
   * - Upstream VLAN rule
     - Upstream; the ingress port; no tag, with the EtherType if the rule
       names one, or a C-tag with the VID and the priority the rule names and
       no S-tag, or an S-tag with the VID and the priority of the S-tag or of
       the C-tag behind it, and that C-tag if the rule names one.
     - The C-tag or S-tag operation of the rule, or both (see "Entries and
       rules"), and the stream of the GEM interface that claims the VID the
       operation writes in the outer tag, or else the one the rule's port's
       stream entry gives. Classes ``0x3f``.
     - Pattern 0 for a rule on an S-tag, else pattern 1 below the stream
       entries, in the order of the rules' tc priorities.
   * - Upstream VLAN rule into a VLAN whose priorities GEM interfaces divide,
       that keeps a priority it neither matches nor writes: eight entries
     - As the upstream VLAN rule, and one priority each
       (``RTL9602C_CLS_RULE_PRI``) of the tag of the rule's template: the
       C-tag of a rule on a C-tag, the S-tag of a rule on an S-tag.
     - The operation of the rule, and the stream of the GEM interface that
       claims that priority of the VID the operation writes; no stream for a
       priority no interface claims. Classes ``0x3f``.
     - As the upstream VLAN rule; the eight lie together.
   * - Downstream VLAN rule
     - Downstream; no tag, with the EtherType if the rule names one, or a
       C-tag with the VID and the priority the rule names and no S-tag, or an
       S-tag with the VID and the priority of the S-tag or of the C-tag behind
       it, and that C-tag if the rule names one.
     - The C-tag or S-tag operation of the rule, or both. Classes ``0x1f``.
     - As the upstream VLAN rule.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - Stream entries are rebuilt whole, every entry of the mechanism retired
       and then the set computed again, on each bridge membership change, each
       VLAN change of an upstream GEM interface, each change of the routed
       upstream flow, and at setup. For each user port other than the PON port:
       a port outside the GEM interfaces' bridge gets one entry giving its
       frames the routed upstream flow, if one is registered; a port inside that
       bridge gets one entry giving its frames the bridge's upstream flow while
       no VLAN names a flow. Entries are allocated from the top of pattern 1
       downwards, after the VLAN rules of pattern 1 have moved down into the
       free entries below them. A port for which the classifier has no room is
       left without a stream, with a warning in the kernel log. When upstream
       GEM interfaces claim VLANs, a bridged port gets one entry for each
       claimed VLAN instead, and a frame in no claimed VLAN gets no stream (see
       the *bridging* page, "Bridging the GEM ports"), unless a routed flow is
       registered: then the port also gets, above those entries, one giving
       the rest of its frames the routed flow.
     - T, M
     - T: bridged upstream traffic from the host reaches the far side of an OLT;
       in a routing test the routed port's entry is a ``VALID`` line in ``cf``
       and the flow is forwarded. M: the per-VLAN entries, with two upstream GEM
       interfaces in two VLANs, each VLAN's frames counted in its own GEM port's
       upstream octets (the *bridging* page). T: with the GEM interface of two
       PPPoE sessions bridged with the SFP port in VLANs 3001 and 3002, the SFP
       port's entries were the routed one at 127 and the VLANs' at 126 and 125,
       the top of the entries an earlier driver used; 200 of 200 frames of 3001
       crossed translated to 3002 and back, and the sessions carried 933 Mb/s
       down and 929 up in hardware. M: in pattern 1, the SFP port's entry
       read ``VALID`` at 255, and 100 of 100 untagged frames from the host
       left the far side of the lab OLT untagged.
   * - A VLAN rule of tc flower (see the *bridging* page, "VLAN tag operations")
       becomes one entry (or eight, next row): the tag bits, and the VID and
       priority the rule names, compared on the template of their tag; the
       direction taken from the port (the PON port is downstream, every other
       port upstream), and for an upstream rule the port compared; the tag
       operation of its action; the action classes as in the table above; and
       the entry taken in its pattern, in the order of the rules' tc priorities
       (the rows below; ``rtl9602c_flower_vlan()``). The driver keeps each entry
       as composed (``cf_xlate``) and writes an upstream rule's stream with it
       (``rtl9602c_cf_write_xlate()``): the flow of the upstream GEM interface
       that is a member of the VLAN the rule writes, or else the flow that the
       stream entry of the rule's port gives, which the frame would have had
       without the rule. Each change of the stream entries writes the upstream
       rules again with the stream that now applies.
     - M
     - The entry read back exactly as the driver composed it; ``tc filter del``
       zeroed the ones plane. With the GEM interfaces bridged and no VLAN
       claimed, an upstream translation without a stream lost all 200 frames of
       its VID, and with the port's stream delivered them translated (see the
       C-tag rows above); the pushes and pops of the *bridging* page reached
       the OLT side with the port's stream.
   * - An upstream VLAN rule into a VLAN whose priorities upstream GEM
       interfaces divide (see the *PON* page, "Bridges and VLANs"), that keeps
       a priority it neither matches nor writes, becomes eight entries, one
       per priority, as one entry names one stream. Each is the rule's entry
       with that priority compared on the rule's template and the stream of
       the flow that claims the priority, or no stream for a priority no flow
       claims (``rtl9602c_cf_xlate_split()``, ``rtl9602c_cf_xlate_entry()``).
       A rule that rewrites an S-tag and matches the C-tag behind it stays one
       entry, as an entry compares the VID and priority of one tag. Each change
       of the stream entries lays the upstream rules out again, after the
       stream entries (``rtl9602c_cf_xlate_relayout()``): a rule keeps the
       entries it has and takes the others right above them, the rules above
       moving up, and gives up all but its lowest when its VLAN is no longer
       divided. Its entries are written from the top down, so that its lowest
       takes every priority until the others are in place, and those it gives
       up are retired once its lowest takes every priority again. A new rule
       whose pattern has fewer than eight entries free is refused with
       ``-ENOSPC``; a rule with an entry already keeps one, which gives the
       flow of priority 0, with a warning in the kernel log. The entries of a
       rule are told apart by its cookie and its port, as a rule of a block
       that several ports share reaches the driver once per port.
     - I
     - The KUnit cases ``rtl9602c_test_cf_*`` of ``rtl9602c-offload-test.c``
       check the entries composed and the layout, the depth limit included;
       not yet on the board (see "Open questions").
   * - The VLAN rules of a pattern keep the order of their tc priorities, a
       smaller value at a lower index: a new rule goes right above the rules
       of its own value and of smaller ones, and a rule's entries lie
       together. To make room the rules above move up into the free entries
       above them, the topmost first, each copied to its new place before the
       copy below it is replaced, and the copies left behind are retired last,
       the topmost first, as the ACL makes room (``rtl9602c_cf_shift()``).
       When too few entries are free above them, the rules first move down
       into the free entries below them, the lowest first
       (``rtl9602c_cf_compact()``); each rebuild of the stream entries does
       the same with the rules of pattern 1, so that the stream entries find
       the free entries at its top. A moved entry keeps its stream.
     - T, M
     - T: the KUnit cases ``rtl9602c_test_cf_order``,
       ``rtl9602c_test_cf_gather`` and ``rtl9602c_test_cf_relayout`` check
       the entries each rule takes. M: four rules on ``sfp`` at tc priorities
       3, 5, 10 and 11 read back in ``cf`` at 32, 33, 34 and 35, in that
       order (see "Entries and rules").
   * - The room of each pattern: pattern 0 has 32 entries for the VLAN rules
       that compare an S-tag, both ways; a rule takes one, or eight when it is
       written per priority, so four of those fill it. Pattern 1 has 224
       entries for the other VLAN rules, both ways, and the stream entries,
       which take one per port, or one per port and claimed VLAN or priority
       of a VLAN (above). A rule that finds no room in its pattern is refused
       with ``-ENOSPC`` and the messages of the *bridging* page, however much
       room the other pattern has. Before the driver used the two patterns,
       all of these shared the 128 entries below the field's old value.
     - T
     - The KUnit cases ``rtl9602c_test_cf_patterns`` and
       ``rtl9602c_test_cf_depth``.
   * - The upstream and downstream directions are the only ones the classifier
       sees: a frame from the SFP port to the CPU crosses neither, so a
       translation cannot be observed on it.
     - I
     - A translation entry on ``sfp`` did not change the VLAN that a frame was
       learned in on its way to the CPU; a frame across the PON would settle
       it.

Writing one entry, ``rtl9602c_cf_program()``, in order:

1. Write the zeros plane at index i: word 0 = care and not value, with
   ``RTL9602C_CLS_RULE_DS`` always in the care set; word 1 = the bits of the
   EtherType compared that are 0, or 0 when none is (``rtl9602c_cf_planes()``).
   Purpose: the bits that must be 0 are in place first. (T; the EtherType M)
2. Write the three action words at i. Purpose: they go before the rule is
   valid, so that no frame meets half of an entry. (T)
3. Write ``RTL9602C_CLS_ACT_EN(i)``. Purpose: the action classes that apply.
   (T)
4. Set entry i's ``RTL9602C_CLS_ENTRY_TMPL`` bit for template 1, or clear it
   for template 0. Purpose: the tag whose VID and priority the rule compares.
   (M)
5. Write the ones plane at i + ``0x100``: word 0 = value, word 1 =
   ``RTL9602C_CLS_RULE_VALID`` and the bits of the EtherType compared that are
   1. Purpose: the valid bit goes last. (T; the EtherType M)

Retiring entry i writes both words of its ones plane as 0
(``rtl9602c_cf_invalidate()``). Purpose: the valid bit goes and the entry stops.
(T)

Moving a VLAN rule's entry from i to j (``rtl9602c_cf_move()``), to make room
or to gather the free entries: retire j if it holds an entry, write the entry
at j by the five steps, then leave i to the caller, who retires it or moves
another entry there. Purpose: no frame meets half of two entries, and each rule
is in force throughout, at the lowest of its copies. (I: the order is the
driver's; that no frame goes astray while the entries move is not measured)

The steps are checked by the stream entries doing their work: bridged traffic
from the host reaches the far side of an OLT, a routing test and PPPoE over a
routed port pass traffic, and a removed translation no longer shows ``VALID``.

The cf view
-----------

``/sys/kernel/debug/rtl9602c/cf`` (mode 0400) prints the classifier as the
hardware holds it. Each read goes through the table engine, which takes the
engine's lock itself, so the view does not hold it.

.. list-table::
   :header-rows: 1
   :widths: 30 70

   * - Output
     - Shows
   * - ``pattern-1 entries N, from B``
     - ``RTL9602C_CLS_CTRL_PATTERN1_NUM`` as it reads, and the first entry of
       pattern 1 that the driver uses (``cf_p1``); 224 and 32 after setup.
   * - ``cls cfg W  upstream permit V``
     - The whole ``RTL9602C_CLS_CTRL`` word, and its bits 1:0, the field that
       decides the fate of a frame that no entry matches.
   * - ``templates W0 W1``
     - ``RTL9602C_CLS_TMPL_CFG`` of templates 0 and 1.
   * - one line per entry whose ones plane has ``RTL9602C_CLS_RULE_VALID`` or a
       non-zero word 0
     - The index; ``rule``, the ones plane (two words); ``mask``, the zeros
       plane; ``act``, the three action words; ``en``,
       ``RTL9602C_CLS_ACT_EN(i)`` followed by ``+sid`` when
       ``RTL9602C_CLS_ACT_EN_FLOW`` is set; ``tmpl``, the template bit; and
       ``VALID`` when the valid bit is set.
   * - ``(no entry has a rule)``
     - Printed when no entry qualifies.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The view reads each entry through the table engine, which takes the
       engine's lock itself, so the view does not hold it. The tests that count
       the ``VALID`` lines depend on the form above.
     - T
     - A routing test and a PPPoE test count the ``VALID`` lines of ``cf``.

Meters
======

Sixteen meters are shared by everything that limits a rate: the storm control
of ``tc`` and of devlink, the limit on the frames handed to the CPU, and the
downstream limits of GEM ports. A meter has a rate, a bucket size and a unit,
and it sets a latching bit when it drops a frame. The driver programs the
meters of storm control and of the CPU limit in packet mode, with the default
bucket, because no measurement has shown a meter that those bind drop a frame
in byte mode; the meter of a GEM port's limit, which an ACL rule hands the
frames to, is programmed in byte mode, which drops them (see "Limiting a GEM
port downstream"). ``tc`` and devlink reach the meters from different paths, so
the pool and the state of storm control and of the CPU limit are changed under
one mutex, ``meter_lock``.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_METER_COUNT`` (16) shared meters, 64 bits each in two words
       with the high half at the lower address: ``RTL9602C_METER_CFG_HI(i)``
       (``0x025004`` + 8i) holds bits 63:32 and ``RTL9602C_METER_CFG_LO(i)``
       (``0x025008`` + 8i) bits 31:0. ``RTL9602C_METER_CFG_HI_RATE`` (bits 18:0
       of the high word) is the rate, ``RTL9602C_METER_CFG_LO_BURST`` (bits 16:1
       of the low word) the bucket size and ``RTL9602C_METER_CFG_LO_MODE`` (bit
       17 of the low word) the unit: ``RTL9602C_METER_CFG_LO_MODE_PACKET`` (1)
       counts packets.
     - M
     - A packet-mode meter at rate 0 exceeded under background traffic of a few
       broadcasts a second; the same meter at rate 100000 did not.
   * - In packet mode one rate unit is one packet per second.
     - M
     - Broadcast offered at 322 frames/s against limits of 50, 150, 300, 600 and
       1200 set with ``tc ... police pkts_rate``: 51.7, 151.7 and 301.8 frames/s
       arrived, and everything at the two limits above the offered rate.
   * - In byte mode (mode bit 0) a meter that storm control or the CPU limit
       binds sets its exceeded bit, but no measurement has shown it drop a
       frame. Bit 0 of the low word, which would count the preamble and
       inter-frame gap in a byte rate, reads back 0 whatever is written. The
       driver therefore programs the meters of storm control and of the CPU
       limit in packet mode. A meter that an ACL rule binds does drop in byte
       mode (see "Limiting a GEM port downstream"), so these runs, whose
       frames went to the CPU, did not show the mode to be unable to.
     - M, I
     - M: a broadcast class bound to a byte-mode meter at its lowest rate once
       passed thirty times that rate for 15 s without setting its exceeded bit,
       and changing only the mode bit made it exceed at once; in a later run a
       byte-mode meter at rate 125 and at rate 1 set its bit at once under
       1000 broadcasts a second of 1400 bytes. I: the frames of that run went to
       the CPU, which neither mode held back (next row), so whether the meter
       dropped any is not seen.
   * - Broadcasts that the switch hands the CPU from ``sfp``, of a VLAN without
       an interface on the stick, are held back neither by storm control nor by
       the limit on frames to the CPU.
     - M
     - 1000 frames/s for 5 s with a storm-control rule of 100 packets/s on
       ``sfp`` (its meter exceeding) and, apart, with ``cpu_rx_pps`` 100:
       about 5020 frames reached ``sfp``'s receive count each time, as with no
       limit at all.
   * - ``0x025000``, which holds the meters' token period and tokens, reads
       ``0x00012bbd``, and the byte token ``RTL9602C_SCHED_TOKEN_SIZE``
       (``0x02d890``) ``0x42``; the driver writes neither. The register dump of
       the shipped firmware has the same two values.
     - M
     - Both registers read through the driver on a RAM-booted board.
   * - Every meter reads rate ``RTL9602C_METER_CFG_HI_RATE_MAX`` (``0x7ffff``),
       which never limits, and bucket ``RTL9602C_METER_CFG_LO_BURST_DEFAULT``
       (``0x3fff``) out of reset. The driver always writes that bucket; a bucket
       of one token exceeds at any rate.
     - M
     - The meters read at probe; a packet-mode meter with bucket 1 exceeded at
       rate 100000, with bucket ``0x3fff`` it did not.
   * - ``RTL9602C_METER_EXCEEDED`` (``0x025084``): one latching bit per meter,
       set when the meter drops a frame and cleared by writing a one. The driver
       clears all sixteen at setup. The interrupt source
       ``RTL9602C_IRQ_SRC_METER`` that a set bit raises, and its handler, are
       described on the *main* page ("The switch interrupt").
     - M
     - A limit of 1 packet/s on unknown multicast set the bit of its meter
       (``meters 0x1 exceeded their rate`` in the kernel log). A reset that
       cleared the classes and the meters but not the latches left meter 15
       reading exceeded with nothing bound to it.
   * - A meter handed back is first reset (rate
       ``RTL9602C_METER_CFG_HI_RATE_MAX``, the default bucket, byte mode) so
       that it limits nothing while it has no owner. The sixteen meters are one
       pool for the storm control of ``tc`` and of devlink and for the CPU
       limit, which takes the highest free meter of the CPU port's bank.
     - M
     - An ARP limit from ``tc`` on meter 0 and an unknown-unicast limit from
       devlink on meter 1 held at the same time; deleting the rules left no
       class enabled and no meter bound.

Limiting a GEM port downstream
==============================

The OLT can give a GEM port a rate for what it sends the ONU (ITU-T G.988,
the traffic descriptor of a GEM port network CTP), and the PON class carries it
as ``IFLA_GEM_DS_RATE`` and ``IFLA_GEM_DS_BURST``. The driver limits a flow
with an ACL rule on the PON port that keys on the frames' GEM flow and hands
them to a meter of the flow's own, in byte mode. The PON driver passes the
class's two numbers to the switch driver's ``gem_ds_limit`` host operation
when it creates or changes the port, and the switch driver removes the limit
with the port (``gem_forget``).

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - A frame that entered by the PON port holds its GEM flow, the number the
       GPON MAC gives the port, in the template field
       ``RTL9602C_ACL_TMPL_FIELD_GEMIDX`` (``0x0a``). A rule on the PON port
       with that field and a mask of ``0xffff`` matches the frames of one GEM
       port and no others.
     - M
     - GEM port 257, flow 1 on the lab stick: a rule on flow 1 limited the
       traffic the OLT sent it from 883 Mbit/s of TCP to 32, and a rule on flow
       2 left 880.
   * - A rule with the log class's type ``RTL9602C_ACL_ACT_LOG_METER`` and a
       meter drops the frames it matches above the meter's rate, whatever the
       forwarding class does: the rule has the log class alone, with
       ``RTL9602C_ACL_ACT_FWD_NONE``, and the frames it lets through go as the
       switch would send them.
     - M
     - As above; the meter's exceeded bit set, and the throughput back at 933
       Mbit/s over 16 streams with the rule removed.
   * - A meter in byte mode counts bytes: its rate is in units of 8 kbit/s,
       1000 bytes a second (``RTL9602C_METER_BYTE_RATE_UNIT``), and bit 0 of the
       low word, which would add the preamble and the gap, reads 0. With the
       registers as the reset leaves them, ``0x025000`` at ``0x00012bbd`` and
       the byte token ``0x02d890`` at ``0x42``, nothing has to be written to
       make it police.
     - M
     - 16 TCP streams from the network side to the host side, rates of 12500
       and 6250 units: 88 and 38 Mbit/s of TCP payload, against 100 and 50
       Mbit/s of rate. TCP under a policer does not reach the rate; the
       figures are what a stream got, not a calibration.
   * - The bucket is in bytes, 16 bits at bits 16:1 of the low word. A bucket
       below a frame passes no frame of that size: 1024 bytes passed no
       full-size frame, 1536 passed them, and the throughput at a rate rises
       with the bucket. The driver takes at least
       ``RTL9602C_GEM_DS_BURST_MIN`` (2048) and at most
       ``RTL9602C_GEM_DS_BURST_MAX`` (65535) bytes, and the default 16383
       for a burst of 0.
     - M
     - At a rate of 12500 units: buckets of 1536, 1600, 2048, 4096 and 16383
       bytes gave 58, 59, 60, 75 and 88 Mbit/s; at 1250 units, 1024, 256, 64
       and 8 gave 0.1 Mbit/s and nothing.
   * - The rate is rounded to a unit of 8 kbit/s and is at least one unit. The
       field holds 19 bits, so the highest rate is 524 MB/s; the driver clamps
       to it.
     - I
     - By the register's width; a rate below 8 kbit/s was not tried.
   * - A flow's limit takes a meter of the pool and one ACL rule, which
       ``RTL9602C_ACL_GEM_DS_COOKIE`` names, placed before the rules of ``tc``.
       A limit that finds none left is refused with a message, and the PON
       driver then refuses the port. Giving a port a new rate changes the
       meter in place. Taking a limit away, deleting the port, retires the
       rule first and resets the meter, which limits nothing once given back.
     - T
     - On the lab stick: a limit set, changed twice, removed with a rate of 0
       and set again; the GEM interface deleted and made again with its limit,
       which came up limited; the ``qos`` view showed the one meter in use and
       the others at the maximum rate.
   * - A rule of a limit decides the log class for the frames it matches, so the
       counter of a ``tc`` rule on the PON port counts none of a limited
       flow's frames, though the rule's forwarding still applies.
     - M
     - See the type 0 row of the log class: 0 of 20 against 20 of 20.
   * - A limit that is working exceeds its meter all the time, and the
       exceeded latch re-arms at once. The switch interrupt's meter source
       therefore masks itself for a second after each interrupt, as the ACL
       and the learning limit do, and the handler leaves the meters of GEM
       limits out of its message.
     - T
     - With a limit on under a downstream load, the kernel log held no
       ``exceeded their rate`` line; before the handler left these meters out
       it held one a second.

Storm control
=============

Storm control limits how fast frames of a class enter a port. There are seven
classes: unknown unicast, unknown multicast, known multicast, broadcast, ARP,
DHCP, and IGMP with MLD. Each class has an enable register, with one bit for each
port, and a meter-select register, with four bits for each port that name one
of the sixteen meters. A port polices a class when its bit is set: the frames of
that class entering the port count against the selected meter, and the meter
drops those beyond its rate. Both ways of setting storm control take their
meters from the same pool of sixteen.

.. list-table::
   :header-rows: 1
   :widths: 20 28 32 20

   * - Class (driver index)
     - Enable register
     - Meter-select register
     - Set through
   * - Unknown multicast (``RTL9602C_STORM_UM``)
     - ``RTL9602C_STORM_UNKNOWN_MCAST_EN`` (``0x01703c``)
     - ``RTL9602C_STORM_UNKNOWN_MCAST_METER_SEL`` (``0x01704c``)
     - devlink
   * - Unknown unicast (``RTL9602C_STORM_UC``)
     - ``RTL9602C_STORM_UNKNOWN_UCAST_EN`` (``0x017040``)
     - ``RTL9602C_STORM_UNKNOWN_UCAST_METER_SEL`` (``0x017050``)
     - devlink
   * - Known multicast (``RTL9602C_STORM_MC``)
     - ``RTL9602C_STORM_MCAST_EN`` (``0x017044``)
     - ``RTL9602C_STORM_MCAST_METER_SEL`` (``0x017054``)
     - devlink
   * - Broadcast (``RTL9602C_STORM_BC``)
     - ``RTL9602C_STORM_BCAST_EN`` (``0x017048``)
     - ``RTL9602C_STORM_BCAST_METER_SEL`` (``0x017058``)
     - ``tc``, a destination of all ones
   * - ARP (``RTL9602C_STORM_ARP``)
     - ``RTL9602C_STORM_ARP_EN`` (``0x01705c``)
     - ``RTL9602C_STORM_ARP_METER_SEL`` (``0x017068``)
     - ``tc``, an ARP EtherType
   * - DHCP (``RTL9602C_STORM_DHCP``)
     - ``RTL9602C_STORM_DHCP_EN`` (``0x017060``)
     - ``RTL9602C_STORM_DHCP_METER_SEL`` (``0x01706c``)
     - devlink
   * - IGMP and MLD (``RTL9602C_STORM_IGMP``)
     - ``RTL9602C_STORM_IGMP_EN`` (``0x017064``)
     - ``RTL9602C_STORM_IGMP_METER_SEL`` (``0x017070``)
     - devlink

The driver's table ``rtl9602c_storm_class[]`` pairs each class with its two
registers; ``RTL9602C_STORM_NCLASS`` (7) is its length, and its numbering is the
table's own, not a hardware value.

A flower rule with ``police pkts_rate`` reaches two classes: broadcast and ARP.
Each such rule takes a meter of its own, programmed at the rule's rate, and
binds it to its class on the rule's port. The other five classes are reached
through devlink, one packet rate and one port mask for each:
``storm_unknown_unicast_pps`` and ``_ports``, ``storm_unknown_multicast_pps``
and ``_ports``, ``storm_known_multicast_pps`` and ``_ports``,
``storm_dhcp_pps`` and ``_ports``, and ``storm_igmp_mld_pps`` and ``_ports``.
The unknown and known classes are defined by what the address tables hold and
not by a field of the frame, and the DHCP and IGMP classes are taken to be
wider than one flower rule (see the rows below). No class takes every frame
with the group bit, so a flower rule that polices the group bit alone is
refused. Setting the rate takes a meter
and programs it; setting the ports enables the class on them::

    devlink dev param set platform/1b000000.switch \
            name storm_unknown_unicast_pps value 200 cmode runtime
    devlink dev param set platform/1b000000.switch \
            name storm_unknown_unicast_ports value 1 cmode runtime

The unknown-multicast class includes the reserved group addresses, the
destinations of the bridge's own control protocols, unless they are exempted.
Setup sets ``RTL9602C_RSVDMC_CTRL_STORM_EXEMPT`` (bit 3) on the controls of the
five addresses of spanning tree, MAC Control pause, the Slow Protocols, 802.1X
and LLDP, so that a flood limit does not police a port's own control protocols
while storm control stays in force for other traffic. It sets the bit by
read-modify-write, because ``RTL9602C_RSVDMC_CTRL_ACTION`` (bits 5:4) reads 2 on
two of the controls out of reset. The controls, the measurement and the
assumption about the controls after the first are on the *bridging* page,
"Reserved multicast addresses".

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - Each of the seven classes has an enable register and a meter-select
       register (``RTL9602C_STORM_METER_SEL_PORT(p)``, four bits per port at bit
       4p), the registers of the table above. All enables and selectors are 0
       out of reset. Each class polices as set the frames of its class that the
       switch forwards.
     - M
     - 4000 frames of each class from the host side at 2000 frames/s, bridged
       to the PON port, the class at 200 packets/s on port 0: 416 passed for
       each of the seven, and 4000 with the class off. Earlier: broadcast,
       through ``tc``, 267 of 800 frames at ``pkts_rate 100`` and 801 with no
       rule; unknown unicast, through devlink, 202 frames/s of 322 against 200;
       unknown multicast at 1 packet/s, the frames caught dropped by the frame
       capture.
   * - The unknown-unicast class is unicast to an address that the switch has
       not learned; the unknown-multicast class is multicast to a group that no
       table holds, the reserved addresses included unless they are exempted;
       the known-multicast class is multicast to a group that the address
       table holds.
     - M
     - Frames to a group that the bridge holds for the host, in the run of the
       first row: 416 passed under the known-multicast class, set then by a
       ``tc`` rule on the group bit, which bound that class until the driver
       refused it. Before the group was in the table, the same frames passed
       4000 under that rule and 416 under the unknown-multicast class.
   * - No class polices frames that an ACL rule traps to the CPU, and the IGMP
       and MLD class polices the copy of an IGMP frame that the switch
       forwards, not the copy for the CPU: those reach the CPU under the CPU
       limit alone (see "The limit on frames to the CPU").
     - M
     - In the run of the first row, the IGMP frames reached the PON port 416
       times and the CPU 4000 times; with the classes of broadcast and of known
       multicast in force, 4004 of 4000 broadcasts and 4000 of 4000 multicasts
       of a VLAN whose frames an ACL rule traps reached the CPU.
   * - The driver writes the meter selector before it sets the class's port bit,
       so that a newly enabled class is never live against another class's meter
       (a selector reads 0 at reset, naming meter 0).
     - T
     - The storm-control rates match their settings.
   * - Through ``tc``: ``flower dst_mac ff:ff:ff:ff:ff:ff`` (full mask) is the
       broadcast class, and ``flower protocol arp`` without a VLAN match the ARP
       class. The rule matches its class and nothing else, since the class
       is policed whole: any other key, such as an EtherType beside a
       destination, an IP protocol, a port or a VLAN, is refused, as are a
       source-address match and any other destination or mask. The one action
       is ``police pkts_rate N``, passing what conforms and dropping what
       exceeds, with no byte rate, peak rate, average rate or overhead; a rule
       on the same frames with another action is an ACL rule (see "The ACL").
       Each rule takes its own meter, programmed in packet mode at N (at most
       ``RTL9602C_METER_CFG_HI_RATE_MAX``) and bound to its class on its port.
       The burst of ``police`` is not programmed: every meter gets the default
       bucket.
     - M
     - ``tc filter add dev sfp ingress flower skip_sw dst_mac ff:ff:ff:ff:ff:ff
       action police pkts_rate 100 pkts_burst 200 conform-exceed drop`` limited
       broadcast; ``police rate 1mbit`` was refused with ``these meters count
       packets``. The same rule with ``protocol ip`` and ``ip_proto udp``, an
       ARP rule with ``arp_op request``, and one with ``conform-exceed
       drop/continue`` were refused, and ``qos`` showed no class enabled.
   * - A class has one meter selector per port, so of several rules for one
       class and port one polices: the one of the lowest priority value, which
       ``tc`` itself would apply first, and of rules of one priority the one
       added last. Removing it hands the class to the rule that polices without
       it, or switches the class off on the port when none is left; removing
       any other rule leaves the binding alone. ``tc filter replace``, which
       adds the new rule at the old one's priority before it removes the old,
       therefore leaves the class on, on the new rule's meter.
     - M
     - Broadcast from the host side, 600 frames at 300 frames/s, counted at the
       far end of the PON: 216 passed under a rule of priority 10 at 100
       frames/s, still 216 once one of priority 20 at 1000 was added, 116 once
       one of priority 5 at 50 was added, 216 again once that was removed, 416
       after ``tc filter replace`` of the priority-10 rule at 200, and all 600
       with only the priority-20 rule left. The broadcast class's selector in
       ``qos`` followed: meter 0, 0, 2, 0, 2 and 1, the class enabled
       throughout.
   * - ``flower dst_mac 01:00:00:00:00:00/01:00:00:00:00:00`` with ``police``
       is refused (``-EOPNOTSUPP``) with a message that names the broadcast
       rule and the devlink parameters of the two multicast classes. Every
       multicast frame carries the group bit, and so does the broadcast
       address, while the switch polices those frames as three classes,
       broadcast, known multicast and unknown multicast, each on a meter of its
       own. A rule on the group bit with ``drop``, ``trap`` or ``pass`` is an
       ACL rule.
     - M, T
     - M: before the driver refused the rule, it bound the known-multicast
       class, and frames to a group that no table held passed it 4000 of 4000
       (first rows). T: the KUnit case ``rtl9602c_test_storm_known_mc`` reads
       the refusal and its message, with no meter taken and no class enabled.
   * - The destination-address shapes of the rows above: the group bit is the
       least significant bit of the first octet, and all ones is the broadcast
       address, which carries the group bit.
     - P
     - IEEE 802.3, clause 3.2.3.
   * - Through devlink, one packet rate per class and a port mask for the ports
       it polices. A non-zero rate takes a meter and programs it at once; rate 0
       unbinds every port and returns the meter; a rate of
       ``RTL9602C_METER_CFG_HI_RATE_MAX`` or more, and a mask with bits beyond
       the four ports, are refused as out of range. A mask for a class that has
       no rate is refused, and so is a rate when all sixteen meters are in use.
       Reads come from the hardware: the ports from the enable register, the
       rate from the meter that the class owns, a maximum reading 0. The driver
       keeps only which meter a class owns, because a selector of 0 cannot tell
       meter 0 from none.
     - M, T
     - M: setting ``storm_unknown_unicast_pps`` to 200 left the class off until
       ``storm_unknown_unicast_ports`` was set to 1; after the registers were
       cleared from outside the driver, both parameters read 0. T: the
       storm-control rates match their settings, and the KUnit case
       ``rtl9602c_test_storm_known_mc`` sets the known-multicast class's rate
       and ports and reads its meter, enables and selectors, and the meter
       given back at rate 0.
   * - The DHCP class takes UDP ports 67 and 68 in either direction and the IGMP
       class takes MLD as well, which no single flower rule expresses; that is
       why those two classes are reached through devlink only.
     - I
     - Not load-bearing: it only decides the interface. The classes offered DHCP
       server, DHCP client and MLD frames would confirm it.
   * - DHCP uses UDP port 67 at the server and 68 at the client; MLD messages
       are ICMPv6 messages.
     - P
     - RFC 2131, section 4.1; RFC 2710, section 3.

Binding a class to a meter on a port, in order (``rtl9602c_storm_bind()`` and
its callers):

1. Program the meter: the rate in ``RTL9602C_METER_CFG_HI``, then the default
   bucket and packet mode in ``RTL9602C_METER_CFG_LO``. Purpose: the meter
   limits before any class points at it. (M)
2. Write the port's nibble of the class's meter-select register. Purpose: the
   class never goes live on another class's meter. (T)
3. Set the port's bit of the class's enable register. Purpose: the class
   polices. (T)

Removing the rule that polices its class and port binds the rule added before
it by steps 2 and 3, the bit staying set; with no rule left it clears the bit,
then writes the nibble to 0, so that the class is never live on meter 0. The
removed rule's meter is reset and returned last. Steps 1 to 3 are checked by the
measurements of the meters and of the classes above, and by the storm-control
rates matching their settings.

The ingress policer
===================

Each port has a rate limiter for what enters it. The rate is the only setting
that the driver has for it: no bucket size is known for this limiter. The driver
offers it as the one matchall ``police`` rule that DSA allows on the ingress of
a port.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_POLICE_PORT(p)`` (``0x020010`` + ``0x400`` p, in the per-port
       MAC window): ``RTL9602C_POLICE_PORT_RATE`` (bits 20:2) limits what enters
       the port, in units of 8 kbit/s (1000 bytes/s).
       ``RTL9602C_POLICE_PORT_RATE_MAX`` (``0x7ffff``) is the reset value and
       never limits, so the rate is also the enable.
     - M
     - ``tc filter add dev sfp ingress matchall skip_sw action police rate 1mbit
       burst 10k conform-exceed drop`` wrote 125; a 300-frame flood ping from
       the host lost 34.3% of its frames with it and none after ``tc qdisc del
       dev sfp clsact``, which wrote ``0x7ffff`` back.
   * - ``port_policer_add`` (one matchall ``police`` rule per port, ingress)
       writes the rate in bytes per second divided by 1000, refusing 0 and
       cutting a larger value to the maximum; the burst is not programmed.
       ``port_policer_del`` writes ``RTL9602C_POLICE_PORT_RATE_MAX``.
     - M
     - As for the register: the value written for ``rate 1mbit``, and the
       maximum written back on removal.

Malformed-frame (DoS) checks
============================

The switch can recognise sixteen shapes of malformed or hostile frames and drop
them or send them to the CPU. Each check, numbered 0 to 15, has an enable and an
action, drop or trap; a per-port register chooses the ports whose entering
frames are judged, and the three flood checks have a threshold each. A frame
that a check stops carries the forwarding reason 64 + n, which the frame
capture shows (see "Frame capture"). The driver switches every check off at
setup and offers them through six devlink parameters: ``dos_ports``, which is
``RTL9602C_DOS_PORT_EN``; ``dos_checks`` and ``dos_actions``, the two halves of
``RTL9602C_DOS_CHECK_CTRL``; and ``dos_synflood_thresh``,
``dos_finflood_thresh`` and ``dos_icmpflood_thresh``, the three thresholds::

    devlink dev param set platform/1b000000.switch \
            name dos_ports value 1 cmode runtime
    devlink dev param set platform/1b000000.switch \
            name dos_checks value 2 cmode runtime

The checks, in bit order, with the forwarding reason of each:

.. list-table::
   :header-rows: 1
   :widths: 8 62 20 10

   * - Bit n
     - Check
     - Forwarding reason
     - Tag
   * - 0
     - Destination address equal to source address.
     - 64
     - I
   * - 1
     - Land: the IP source equal to the IP destination.
     - 65
     - M
   * - 2
     - Blat: the L4 source port equal to the destination port.
     - 66
     - M
   * - 3
     - SYN and FIN both set.
     - 67
     - M
   * - 4
     - Xmas scan: FIN, URG and PSH set with a sequence number of 0; with
       another number the segment passes.
     - 68
     - M
   * - 5
     - Null scan: no flag set with a sequence number of 0; with another
       number the segment passes.
     - 69
     - M
   * - 6
     - SYN from a source port below 1024.
     - 70
     - M
   * - 7
     - TCP header too short.
     - 71
     - M
   * - 8
     - TCP fragment offset.
     - 72
     - M
   * - 9
     - ICMP fragment.
     - 73
     - M
   * - 10
     - Ping of death: a fragment whose offset plus length goes beyond 65535.
     - 74
     - M
   * - 11
     - UDP bomb: a UDP length larger than the datagram.
     - 75
     - M
   * - 12
     - SYN carrying data.
     - 76
     - M
   * - 13
     - SYN flood, counted against ``RTL9602C_DOS_SYN_FLOOD_THR``.
     - 77
     - M
   * - 14
     - FIN flood, counted against ``RTL9602C_DOS_FIN_FLOOD_THR``.
     - 78
     - M
   * - 15
     - ICMP flood, counted against ``RTL9602C_DOS_ICMP_FLOOD_THR``.
     - 79
     - M

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_DOS_PORT_EN`` (``0x026000``): one bit per port
       (``RTL9602C_DOS_PORT_EN_MASK``, bits 3:0) applies the checks to frames
       entering that port. A check acts only with both its port bit and its
       enable set.
     - M
     - ``dos_ports`` 1 with ``dos_checks`` 2 catches land frames arriving on
       port 0; land with its enable off and on.
   * - ``RTL9602C_DOS_CHECK_CTRL`` (``0x026004``):
       ``RTL9602C_DOS_CHECK_CTRL_EN`` (bits 15:0), bit n enables check n;
       ``RTL9602C_DOS_CHECK_CTRL_TRAP`` (bits 31:16), bit 16 + n, is its action:
       0 drops the frame, 1 sends it to the CPU instead of forwarding it.
     - M
     - One TCP-short-header frame offered twice through devlink, changing only
       ``dos_actions``: at 65535 the frame capture caught it in the
       trapped-frame mode with a non-empty destination mask (``0xc0``), at 0 in
       the dropped-frame mode with an empty one; forwarding reason 71 both
       times.
   * - The checks in bit order are those of the table above. A frame that a
       check stops carries forwarding reason 64 + n. A frame that matches
       several enabled checks is reported under one of them: the ping-of-death
       shape reported 73 or 79 until checks 9 and 15 were disabled, so each
       check was isolated with the others off.
     - M
     - Checks 1 to 15 each enabled through devlink, fired by a frame of its
       shape and caught by the frame capture with reason 64 + n.
   * - ``RTL9602C_DOS_SYN_FLOOD_THR`` (``0x026008``),
       ``RTL9602C_DOS_FIN_FLOOD_THR`` (``0x02600c``) and
       ``RTL9602C_DOS_ICMP_FLOOD_THR`` (``0x026010``) are 8-bit thresholds of
       checks 13 to 15. At 0 a flood check fires on the first matching frame.
     - M
     - ``sfp`` bridged, 200 SYN frames a run: they were dropped at
       ``dos_synflood_thresh`` 0, passed at 255 and dropped again at 0; the
       frame capture on reason 77 caught one at 0, nothing in 15 s at 255, and
       one again at 0.
   * - A threshold counts frames per a hardware window of about a
       millisecond, 1.1 ms to 1.5 ms by the rates that passed, and the check
       stops the frames beyond it.
     - M
     - SYN frames forwarded from ``sfp`` to the PON: at 2000 a second, a
       threshold of 1 passed about 690 a second, 2 about 1380 and 3 or more
       all of them; at 57,000 a second a threshold of 5 passed about 4,560 a
       second; at about 39,000 a second a threshold of 10 passed about 9,000
       a second, and so did the FIN flood and the ICMP flood checks at 10.
   * - A read of a threshold register can stall the CPU on the register bus
       until the soft-lockup detector resets the board; a write works. Whether
       every read does is not settled, because one read of all three registers
       returned 0. The driver never reads them: it keeps the last
       value written, in an array indexed by ``RTL9602C_DOS_FLOOD_SYN`` (0),
       ``RTL9602C_DOS_FLOOD_FIN`` (1) and ``RTL9602C_DOS_FLOOD_ICMP`` (2), which
       are not hardware values, and answers devlink from that copy.
     - M, I
     - M: one 32-bit read of ``0x026008`` through a user-space mapping of the
       window never returned and the board reset about 32 s later;
       ``devlink dev param show`` returns with the board alive and
       ``dos_synflood_thresh`` reads back what was set. I: that every read is
       unsafe; a single read through a driver debug path after a write would
       show it. Not load-bearing, since nothing reads them.
   * - Check 0 cannot be exercised with frames whose destination equals their
       source: with the check off they are already dropped, with forwarding
       reason 228, because the destination resolves to the port they entered by.
       So check 0 has not been seen to fire.
     - M, I
     - M: 200 such frames were dropped with the check off, and a frame to a
       different address that was learned on its ingress port also got the
       reason 228. I: that the check fires at all; no frame can show it. Not
       load-bearing.
   * - The checks judge the frames the switch forwards: a frame that an ACL
       rule traps to the CPU is not judged, with every check on. A frame a
       check drops is counted in the ingress port's ``rx_forward_discards``.
     - M
     - 1000 frames of each shape at 2000 a second on the management VLAN of
       ``sfp``, which an ACL rule traps: land, SYN with FIN, Xmas, null scan,
       a TCP or ICMP fragment and a ping of death all reached the CPU with
       checks 1 to 12 on. The same frames untagged, bridged to the PON: those
       of checks 1, 2 and 8 to 10 were dropped, 1000 of 1000, and
       ``rx_forward_discards`` of ``sfp`` grew by 1000 for each.
   * - Blat compares the ports of UDP as well as of TCP: a UDP datagram from
       port 123 to port 123, as NTP sends it, is dropped.
     - M
     - 1000 such datagrams bridged from ``sfp`` to the PON with check 2 on: all
       dropped.
   * - The devlink parameters ``dos_ports``, ``dos_checks`` and ``dos_actions``
       write ``RTL9602C_DOS_PORT_EN`` and the two halves of
       ``RTL9602C_DOS_CHECK_CTRL`` and are read back from the registers; the
       three thresholds are written to their registers and read back from the
       copy above. A value wider than its field is refused, not cut.
     - M
     - ``dos_checks`` 65536 and ``dos_ports`` 255 answered "Numerical result out
       of range"; ``dos_checks`` 2 read back 2 and the register agreed; two
       checks and a port written and ``dos_checks`` read back as 6.
   * - A full chip reset clears all five registers; a driver reload does not.
       Setup writes all five to 0 and zeroes the driver's copy of the thresholds
       with them.
     - M
     - The five read 0 after a full chip reset with the driver not loaded; land
       and blat enabled before a reload read 0 after it.

Loop detection
==============

Loop detection sends probes out of chosen ports and watches for one of its own
to come back. A probe is a broadcast frame with EtherType ``0x8899`` and an
all-zero source address. Its payload carries a 48-bit identifier that the
hardware generates and refreshes, and a 48-bit magic. When a probe with the
switch's magic returns on a port, the switch latches a loop for that port and
raises the switch interrupt source ``RTL9602C_IRQ_SRC_LOOP``; it latches the end
of a loop as well. The driver reports the loops in the kernel log and does
nothing else about them.

The magic is what the switch recognises when a probe returns, so it has to be
unique to the switch. The driver writes the MAC address of the CPU port's
conduit, the interface ``cpu``, into it. The probes use the EtherType of the
PTP timestamp tag; the conduit's handling of a frame that carries it is
described on the *CPU port* page.

.. list-table::
   :header-rows: 1
   :widths: 40 16 44

   * - Register
     - Offset
     - Holds
   * - ``RTL9602C_LOOPDET_CTRL``
     - ``0x01a000``
     - ``RTL9602C_LOOPDET_CTRL_EN`` (bit 0) turns the block on.
   * - ``RTL9602C_LOOPDET_PROBE_CFG``
     - ``0x01a004``
     - ``RTL9602C_LOOPDET_PROBE_CFG_PERIOD`` (bits 23:8): the interval between
       probes in milliseconds, 2000 after reset.
   * - ``RTL9602C_LOOPDET_MAGIC_HI``
     - ``0x01a014``
     - Magic bits 47:32.
   * - ``RTL9602C_LOOPDET_MAGIC_LO``
     - ``0x01a018``
     - Magic bits 31:0.
   * - ``RTL9602C_LOOPDET_TX_PORTS``
     - ``0x01a01c``
     - One bit per port that sends probes.
   * - ``RTL9602C_LOOPDET_DETECTED``
     - ``0x01a020``
     - One latched bit per port for a loop found, cleared by writing 1.
   * - ``RTL9602C_LOOPDET_CLEARED``
     - ``0x01a024``
     - One latched bit per port for a loop gone, cleared by writing 1.
   * - ``RTL9602C_LOOPDET_PEER_PORT``
     - ``0x01a02c``
     - ``RTL9602C_LOOPDET_PEER_PORT_BITS`` (3) bits per port: the port that the
       loop closes through.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The registers of the table above behave as listed.
     - M
     - Probes captured on the host 2.000 s apart at period 2000; a loop found
       and cleared through the interrupt; the probe word read ``0x0007d008``
       after a reset.
   * - The probe is a broadcast frame with EtherType ``0x8899`` and an all-zero
       source address; its payload carries a 48-bit identifier that the hardware
       generates and refreshes, and the 48-bit magic at offset 7 of the payload.
     - M
     - A capture on the host.
   * - On enable the driver writes the CPU port conduit's MAC address into the
       magic (the first two octets in ``RTL9602C_LOOPDET_MAGIC_HI``, the last
       four in ``RTL9602C_LOOPDET_MAGIC_LO``) and refuses to enable when there
       is no conduit.
     - M
     - The magic read back equal to the conduit's address.
   * - The devlink parameter ``loop_detect`` (0 or 1) unmasks
       ``RTL9602C_IRQ_SRC_LOOP`` and sets ``RTL9602C_LOOPDET_CTRL_EN``, or masks
       the source and clears it; ``loop_detect_ports`` is
       ``RTL9602C_LOOPDET_TX_PORTS`` (four bits); ``loop_detect_period`` is the
       period, up to ``0xffff`` ms. The last two and the enable are read back
       from the registers.
     - M
     - Set and shown through devlink with a reflector on the host.
   * - The handler logs ``port N: loop detected, closing through port M`` and
       ``port N: loop cleared``, and acknowledges by writing back exactly the
       bits it read, so that an event arriving between the read and the write is
       kept. It reports and does not act: deciding what to do about a loop is
       policy, and the bridge has a protocol for it, spanning tree.
     - M
     - A reflector on the host returned EtherType ``0x8899`` frames and produced
       both lines through the interrupt.
   * - ``RTL9602C_LOOPDET_PEER_PORT`` has only been seen for a loop that closes
       through the port it left (port 0 through port 0); a loop between two
       different ports has not been produced.
     - I
     - Loop two ports to each other. Load-bearing for the far-end port in the
       log line only.
   * - Whether a returning probe with the same magic but another switch's
       identifier counts as a loop is unknown; the driver makes the magic unique
       so that it does not matter.
     - I
     - Replaying a probe with a changed identifier would show it. Not
       load-bearing.
   * - Setup turns the block off (``RTL9602C_LOOPDET_CTRL`` = 0,
       ``RTL9602C_LOOPDET_TX_PORTS`` = 0) and clears both latches, all four bits
       of each: a loaded driver must not start sending probes onto a network by
       itself, and a latch left from before would report a loop that ended
       before this driver existed.
     - T
     - The board boots to a shell with the block off.

Priority selection and the DCB maps
===================================

A frame gets an internal priority, one of eight, from sources such as the
ingress port, the frame's PCP and its DSCP. Each source has a weight, and maps
turn a source's value into a priority. The priority then chooses the frame's
egress queue through a map of each egress port (see "Egress queues and the
scheduler").

The driver sets these through DCB. ``dcb app add ... dscp-prio`` writes an entry
of the DSCP map, ``dcb app add ... default-prio`` sets the default priority of
the port, and ``dcb apptrust`` sets the weights of PCP and DSCP, which fixes the
order in which they are trusted. Setup trusts the PCP alone, and gives the port
source the lightest weight, so that a frame no trusted source decides takes its
port's default priority::

    dcb apptrust set dev sfp order pcp dscp
    dcb app add dev sfp dscp-prio 46:5

``dcb rewr add ... prio-pcp`` works the other way: it gives the PCP that a port
writes into the tagged frames it sends, by their internal priority::

    dcb rewr add dev pon prio-pcp 0:5nd

The DSCP map is switch-wide, and setup tells DSA so
(``dscp_prio_mapping_is_global``); it serves frames that enter by the PON port
as well, and the weights are switch-wide too. A frame that the CPU sends carries
its priority in its transmit descriptor instead (see the *CPU port* page), and
the priority-to-queue map turns it into a queue.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The switch gives each frame an internal priority, one of
       ``RTL9602C_QOS_PRIO_COUNT`` (8), taken from sources (the ingress port,
       the 802.1Q PCP, the DSCP and others that the driver does not use), each
       with a 3-bit weight. All weights read 0 out of reset, and then a tagged
       frame takes the priority of its PCP, and a frame whose DSCP the map
       gives a priority takes that priority as well: no order of ``dcb
       apptrust`` describes it, while the weights read as no source trusted.
     - M
     - After ``dcb apptrust set dev sfp order pcp dscp`` and ``dcb app add dev
       sfp dscp-prio 46:5``, frames with DSCP 46 were captured with internal
       priority 5 and the same frames with DSCP 0 with priority 0. With no
       weight set, tagged frames with PCP 3 and with PCP 0 were remarked by
       entries 3 and 0 of the remark map, which takes the internal priority
       (next rows); with the port's default priority at 4 and the port source
       at weight 1, both by entry 4. With no weight set, 500 echo requests to
       the stick from the host side, tagged with PCP 0 and carrying DSCP 10,
       arrived on the CPU's ring of priority 7 under ``dscp-prio 10:7`` (see
       the *CPU port* page for the rings).
   * - Of several sources that apply to a frame, the one with the heaviest
       weight decides its priority, and a source of weight 0 is left out while
       another source has a weight.
     - M
     - The echo requests of the previous row, under ``dscp-prio 10:7``: with
       PCP at 7 and DSCP at 6 they took priority 0, with DSCP at 7 and PCP at 6
       priority 7, with DSCP at 7 and the port source at 1 priority 7, and with
       the port source at 1 alone the port's default priority, 0 or 7 as set.
   * - Setup writes the first weight table with the PCP at
       ``RTL9602C_QOS_PRIO_WEIGHT_MAX`` (7), the port source at 1 and every
       other source at 0, and puts that table in force
       (``rtl9602c_pri_reset()``): a tagged frame takes the priority of its
       PCP, as out of reset, the DSCP map applies once DSCP is trusted, a frame
       no trusted source decides takes its port's default priority, and ``dcb
       apptrust`` reads ``pcp``. The order belongs to no port, so the first
       port to set one owns it (below).
     - T
     - The KUnit case ``rtl9602c_test_pri_reset`` writes every map, weight and
       the table index first, and reads the weights, the maps and the order
       after setup's writes, after an order of DSCP alone, after an empty order
       and after a default priority.
   * - ``RTL9602C_QOS_PRIO_WEIGHT`` (``0x01c0f4``) is two weight tables, one
       word each; ``RTL9602C_QOS_PRIO_WEIGHT_SEL`` (``0x01c0fc``) bit 0,
       ``RTL9602C_QOS_PRIO_WEIGHT_SEL_IDX``, names the one in force. The driver
       reads the index and writes only that table. Source s has its weight at
       bits 3s + 2 to 3s; ``RTL9602C_QOS_PRIO_WEIGHT_DSCP`` is s = 2.
     - T
     - The scheduling checks, whose two traffic classes differ only in DSCP,
       share the port as the priorities of the DSCP map ask.
   * - ``RTL9602C_QOS_PRIO_WEIGHT_PORT`` is s = 0 and
       ``RTL9602C_QOS_PRIO_WEIGHT_PCP`` s = 1.
     - M, I
     - M, the port source: with weight 1 at bits 2 to 0 and no other weight,
       the echo requests of the first row took the port's default priority, 0
       or 7 as set. I, the PCP: with weight 7 at bits 5 to 3 frames of PCP 0
       took priority 0 over the DSCP map's 7, which a source at s = 1 other
       than the PCP could also have given them. A tagged frame of PCP 3
       classified as 3 under setup's weights, as ``data.pcp-rewrite`` needs,
       would confirm it.
   * - The priority maps pack ten 3-bit entries into a word
       (``RTL9602C_QOS_MAP_PER_WORD``, ``RTL9602C_QOS_MAP_ENTRY_BITS``): entry i
       is in word i/10 at bits 3(i mod 10) + 2 to 3(i mod 10).
     - T
     - The scheduling checks: DSCP 10 and 46 are entries in words 1 and 4.
   * - ``RTL9602C_QOS_DSCP_TO_PRIO`` (``0x01c0d4``): ``RTL9602C_QOS_DSCP_COUNT``
       (64) entries mapping DSCP to internal priority, one table for the whole
       switch, all 0 out of reset. Frames entering by the PON port are
       classified by the same table.
     - T
     - ``dcb app add dev sfp dscp-prio 46:5 10:2`` classifies frames that enter
       by the PON port.
   * - A port's APP table may hold several entries for one DSCP, the map one
       priority. ``dcb app add ... dscp-prio`` maps the DSCP to the priority of
       the entry that ``dcb_ieee_getapp_mask()`` finds for it, the newest, as
       DSA asks, and deleting an entry maps the DSCP the same way to the
       entries that remain, or to 0 when none is left. So ``dcb app replace``,
       which adds the new entry before it deletes the old ones, leaves the new
       priority in the map, and deleting an entry the map no longer follows
       leaves the map alone.
     - T, M
     - T: the KUnit case ``rtl9602c_test_dscp_del`` adds and deletes entries
       as DSA does, over registers in memory. M, before the change, which wrote
       0 on every delete: with DSCP trusted, echo requests carrying DSCP 10
       left the CPU's ring for priority 7 after ``dcb app replace`` from 10:5
       to 10:7, and after deleting 10:3 beside 10:7, while ``dcb app show``
       listed 10:7.
   * - The DS field carries a 6-bit DSCP, 64 codepoints; the 802.1Q tag carries
       a 3-bit PCP and a 12-bit VID.
     - P
     - RFC 2474, section 3; IEEE 802.1Q, clause 9.6.
   * - ``RTL9602C_QOS_PORT_PRIO`` (``0x01c0f0``): each port's default priority,
       3 bits per port in one word, all 0 out of reset. ``dcb`` default priority
       writes the port's entry; the port source weighs 1 from setup, the
       lightest, so that the default applies to a frame no trusted source
       decides and any trusted source outranks it.
     - M
     - ``dcb app add dev sfp default-prio 7`` with no source trusted gave the
       echo requests of the first row priority 7, and with DSCP trusted and
       ``dscp-prio 10:0`` priority 0.
   * - ``dcb apptrust``: the weight table is switch-wide, so the first port to
       set an order owns it and another port asking for a different order is
       refused (``-EOPNOTSUPP``). PCP and DSCP only, at most
       ``RTL9602C_APPTRUST_MAX`` (2): the first gets
       ``RTL9602C_QOS_PRIO_WEIGHT_MAX`` (7), the second 6. Reading answers from
       the weights, heavier first.
     - M
     - ``dcb apptrust set dev sfp order pcp dscp`` read back as ``pcp dscp``,
       the two weights as 7 and 6.
   * - The PCP-to-priority map is the identity out of reset; the driver does not
       write it.
     - M
     - A register read after a reset.
   * - The egress PCP remark: ``RTL9602C_QOS_REMARK_MAP`` (``0x02a05c``), one
       map for the whole switch, 3 bits per index i at bits 3i + 2 to 3i; per
       port p, bit p of ``RTL9602C_QOS_REMARK_EN`` (``0x02a058``) turns it on,
       and bit p of ``RTL9602C_QOS_REMARK_SRC`` (``0x02a06c``) chooses the
       index: the frame's internal priority (0) or its own PCP (1). A port with
       the remark on writes the map's PCP into every tagged frame it sends,
       those that the switch forwards included; an untagged frame stays
       untagged. All three registers read 0 out of reset; setup writes them 0.
     - M
     - Frames tagged VID 100 from the host side towards the OLT and back, 100
       each way: with every map entry at 5 they left with PCP 5 both ways, the
       background frames of VLAN 410 too; with entry 0 at 6 and entry 3 at 2,
       PCP 0 left as 6 and PCP 3 as 2 under either index; with the port's
       default priority at 4 and entry 4 at 1, both left as 1 with index 0,
       and as 6 and 2 with index 1. Untagged frames arrived untagged.
   * - ``port_set_pcp_rewr`` takes the port's rewrite table as DSA hands it,
       the PCP of each priority that has an entry: it writes the map with
       those PCPs and, for a priority without an entry, the priority itself;
       chooses the internal priority as the index; and turns the port's remark
       on, or off with no entry left. As the map is one, a port is refused
       with ``-EBUSY`` when another port remarks by another map, and an entry
       that sets the DEI, which the remark cannot write, with
       ``-EOPNOTSUPP``.
     - M
     - ``dcb rewr add dev pon prio-pcp 0:5nd``: frames of PCP 0 towards the OLT
       left with 5, those of PCP 3 with 3, and those towards the host were
       untouched; the qos view read ``pcp remark enable 00000004  map
       00fac68d``. The same on ``sfp`` remarked the downstream frames too;
       ``0:6nd`` on ``sfp`` was refused as busy, and ``3:1de`` on ``pon`` as
       not supported, and neither stayed in the table. With the entries
       removed, no frame was remarked.
   * - ``RTL9602C_QOS_PRIO_TO_QUEUE`` (``0x01c0b0`` + 4p): per port, eight 3-bit
       entries (priority i at bits 3i + 2 to 3i) naming the egress queue of each
       internal priority. Out of reset port 0 sends every priority to queue 0
       (``0x00000000``), port 1 priorities 0 to 3 and 4 to 7 to queues 0 and 1
       (``0x00249000``), port 2 pairs of priorities to queues 0 to 3
       (``0x006d2240``), and port 3 each priority to its own queue
       (``0x00fac688``). The register keeps any value written.
     - M
     - Read after a full chip reset; swapping two priorities in the priomap of
       an ets swaps which class wins in the scheduling checks.

Egress queues and the scheduler
===============================

Each port has eight egress queues. The scheduler serves the strict queues
first, the highest-numbered first, and shares what is left among the weighted
queues by weight. The ets qdisc of ``tc`` maps onto it. An ets band is a queue,
band b being queue 7 - b, so that band 0, which ``tc`` serves first, is the
queue that the switch serves first. A band with a quantum of 0 is a strict
queue; any other band is a weighted queue whose weight is its quantum in
scheduler tokens. The priomap of the ets becomes the port's priority-to-queue
map. An ets is accepted at the root of a port, or under the port's tbf, by the
tbf's class (``parent 1:1`` under a tbf ``1:``) or by the tbf itself (``parent
1:``); a qdisc in a band is not offloaded::

    tc qdisc add dev sfp root handle 1: ets bands 2 quanta 660 1980 \
            priomap 0 0 0 0 1 1 1 1

This makes priorities 0 to 3 go to band 0, which is queue 7, and priorities 4 to
7 to band 1, queue 6, and the two queues share the port in the proportion 1:3 of
their quanta.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - Each port has ``RTL9602C_QUEUES`` (8) egress queues.
       ``RTL9602C_SCHED_WFQ_QUEUES`` (``0x02d85c`` + 4p): bit q set makes queue
       q weighted, clear strict; 0 on every port out of reset. Strict queues are
       served highest number first; every strict queue is served before any
       weighted one; weighted queues share the rest by weight. Out of reset
       every weight is 1.
     - M
     - Frames that the switch forwards from the PON to the SFP port under a 50
       Mbit/s shaper: with two strict classes the higher queue took 49 988
       kbit/s and the lower none; with strict queue 0 against weighted queue 1,
       50 008 against 157 kbit/s.
   * - Ports 1 to 3 have eight working queues like port 0, where queues 0, 2, 3,
       5, 6 and 7 have been seen to hold frames.
     - I
     - The driver accepts an ets on any port. The scheduling traffic on a second
       port would confirm it.
   * - Weights: queue 0's is 16 bits in ``RTL9602C_SCHED_WEIGHT_Q0``
       (``0x02d824`` + 4(p/2), at bit 16(p mod 2), two ports to a word, at most
       ``RTL9602C_SCHED_WEIGHT_Q0_MAX`` ``0xffff``); queues 1 to 7 are 10 bits
       in ``RTL9602C_SCHED_WEIGHT_Q1_7`` (``0x02d82c`` + 12p + 4((q - 1)/3), at
       bit 10((q - 1) mod 3), three to a word and three words to a port, at most
       ``RTL9602C_SCHED_WEIGHT_Q1_7_MAX`` ``0x3ff``).
     - M
     - A dump shows three weights of 1, three more, and the seventh alone,
       repeating every three words per port, and queue 0's word reading
       ``0x00010001``; two weighted queues split the bytes as their weights
       say.
   * - ``RTL9602C_SCHED_CTRL`` (``0x02d800``) bit 17,
       ``RTL9602C_SCHED_CTRL_WEIGHT_PKTS``: set, weights count packets; clear,
       bytes; weighted queues are served by weight either way. Clear out of
       reset. The driver clears it whenever it programs weights, because an ets
       quantum is in bytes.
     - M
     - Weights 1:1, 300-byte against 1514-byte frames: set gave equal frame
       rates (29 006 and 27 794 frames), clear equal bandwidth (23 670 and 25
       055 kbit/s); weights 1:3 with it clear split the bytes 1:3 at either
       size.
   * - ``RTL9602C_SCHED_TOKEN_SIZE`` (``0x02d890``) bits 7:0,
       ``RTL9602C_SCHED_TOKEN_SIZE_BYTES``: the bytes that one weight unit
       stands for; it reads 66. The driver divides each quantum by the value it
       reads and refuses to use a 0.
     - M
     - A register read; quanta of 660 and 1980 split the bytes 1:3.
   * - tc band b is queue 7 - b: ``tc`` serves band 0 first and the switch
       serves its highest queue first. A band with quantum 0 is strict at weight
       1; any other is weighted at quantum / token size, at least 1, and a
       weight that does not fit its queue's field is refused as out of range.
       The priomap entry of priority i writes queue 7 - band into
       ``RTL9602C_QOS_PRIO_TO_QUEUE``; entries that name a band beyond ``bands``
       are left alone.
     - T
     - ETS behaves as configured: strict and weighted classes share the port as
       the bands and quanta ask.
   * - An ets is accepted at the root, or as the child of the port's followed
       root tbf, whose class or handle may name it as the parent; more than
       eight bands is refused as out of range; a qdisc in a band is not
       offloaded. The first ets on a port saves the port's
       ``RTL9602C_QOS_PRIO_TO_QUEUE`` word.
     - T
     - The ETS checks that replace an ets at the root and under a tbf. Under a
       tbf ``1:`` on ``sfp``, ``tc`` reports an ets added with ``parent 1:1``
       or ``parent 1:`` as offloaded, and ``qos`` shows its map and weights.
   * - Removing the ets that the port follows sets every queue strict at weight
       1, writes 0 to ``RTL9602C_SCHED_WFQ_QUEUES`` and restores the saved
       priority-to-queue word.
     - T
     - After the removal the port's shaper, weights, queue types and map read as
       before the first qdisc.
   * - Each port follows one tbf and one ets, by handle. A replace programs the
       port and makes its handle the followed one; a destroy, graft or
       statistics request that names any other handle changes nothing and
       answers ``-EOPNOTSUPP``, because ``tc qdisc replace`` under a new handle
       creates the new qdisc before it destroys the old one, and the old one's
       destroy must not undo the new one. A statistics request succeeds only for
       a followed qdisc, which is what makes ``tc`` print ``offloaded``; the
       counters stay the software qdisc's.
     - T
     - ETS and TBF behave as configured when each check replaces its qdisc under
       a new handle, and when the last one is removed.

Programming an ets, ``rtl9602c_setup_ets()``, in order:

1. Check the parent, the band count and the token size; compute every queue's
   weight and the weighted-queue mask. Purpose: nothing is written for a request
   that is refused. A refused replace of the followed ets resets the port as in
   step 4. (T)
2. Save the port's priority-to-queue word the first time. Purpose: it is put
   back when the ets goes; setup does not reset the word. (T)
3. Write all eight weights (1 for strict queues) and
   ``RTL9602C_SCHED_WFQ_QUEUES``, clear ``RTL9602C_SCHED_CTRL_WEIGHT_PKTS``,
   then write the priomap into ``RTL9602C_QOS_PRIO_TO_QUEUE`` entry by entry,
   and remember the handle. Purpose: the queues, their types and the map follow
   the qdisc. (T)
4. On the destroy of the followed ets: weights 1, ``RTL9602C_SCHED_WFQ_QUEUES``
   0, the saved priority-to-queue word back, and forget the handle. Purpose: the
   port is as before the ets. (T)

The steps are checked by the ETS behaviour: classes that differ only in DSCP
share a port as the strict and weighted queues, the quanta and the priomap ask,
and after the removal the port reads as before the first qdisc.

The egress shaper
=================

Each port has an egress rate limit, the shaper. Its rate is a count of units of
8 kbit/s, and its reset value does not limit. The tbf qdisc of ``tc`` at the
root of a port sets it: the rate of the tbf becomes the rate of the shaper. The
``burst`` and ``latency`` are not programmed, because no bucket depth is known
for the shaper. Port 0 enforces its rate only when a second register holds it
too, in units of twice the size; that register also holds the SerDes lane's 2.5G
enable, ``RTL9602C_SHAPE_2G5_CFG_EN`` (bit 19), which the *main* page describes
("Forced MAC ability")::

    tc qdisc add dev sfp root handle 1: tbf rate 50mbit burst 64k latency 50ms

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_SHAPE_PORT_CFG`` (``0x02d804`` + 4p):
       ``RTL9602C_SHAPE_PORT_CFG_RATE`` (bits 19:1) is the port's egress rate in
       units of 8 kbit/s, ``RTL9602C_SHAPE_PORT_CFG_RATE_STEP`` (1000) bytes/s
       each; ``RTL9602C_SHAPE_PORT_CFG_RATE_MAX`` (``0x7ffff``) is the reset
       value and does not limit. The driver changes only the rate field.
     - M
     - ``tc qdisc add dev sfp root handle 1: tbf rate 50mbit burst 64k latency
       50ms`` wrote ``0x000030d4`` (6250 at bit 1) and frames forwarded from the
       PON arrived at 50 444 kbit/s, the software bucket having seen 25 of them.
   * - On port 0 the rate is enforced only when
       ``RTL9602C_SHAPE_2G5_CFG_RATE`` (bits 18:0 of ``RTL9602C_SHAPE_2G5_CFG``,
       ``0x02d8b8``) holds it too, in units of 16 kbit/s (half the value). The
       driver writes both for port 0 and only the first for other ports.
     - M
     - ``RTL9602C_SHAPE_PORT_CFG`` alone at six values from 8 kbit/s to 20
       Mbit/s left the port at its full rate; with both written, 625 (5 Mbit/s)
       gave 5044 kbit/s over 30 s.
   * - A SerDes bring-up at 2500BASE-X writes half the rate of port 0's
       ``RTL9602C_SHAPE_PORT_CFG_RATE`` into ``RTL9602C_SHAPE_2G5_CFG_RATE``,
       so a tbf that holds port 0 stays in force; with no tbf that rate is the
       maximum, whose half is ``RTL9602C_SHAPE_2G5_CFG_RATE_FULL``.
     - M, I
     - M: after setup the ``qos`` view read the override as ``000bffff``; with
       a tbf on ``sfp`` it held half the tbf's rate, and ``000bffff`` again
       after the tbf was removed. I: the bring-up runs again only when phylink
       changes the interface mode, which no measurement has done under a
       tbf.
   * - tbf is accepted at the root only. The rate is the rate in bytes per
       second divided by 1000; 0, or more than the maximum, is refused as out of
       range, and if the qdisc being replaced was followed the port goes back to
       unlimited. ``burst`` and ``latency`` are not programmed: no per-port
       bucket depth is known. A tbf in an ets band is refused, because a rate
       for one queue cannot be expressed (see "Measured, not driven").
     - T
     - TBF behaves as configured: the rate of a port under a tbf is the rate
       that was set.
   * - The shaped rate reads about 1% above the requested rate when counted in
       IP length at 1514-byte frames; what the shaper counts beyond the IP
       packet (header, FCS, preamble, gap) is not established.
     - M
     - 50 Mbit/s asked, 50 444 kbit/s counted; 25 Mbit/s asked, 25 292 kbit/s.
   * - A zero in ``RTL9602C_SHAPE_PORT_CFG_RATE`` passes nothing.
     - I
     - Not load-bearing: the driver never writes 0. Writing 0 and watching the
       port stop would confirm it.

Programming a tbf, ``rtl9602c_setup_tbf()``, in order:

1. Replace at the root: the rate divided by 1000 into
   ``RTL9602C_SHAPE_PORT_CFG_RATE`` and, for port 0, half of it into
   ``RTL9602C_SHAPE_2G5_CFG_RATE``; remember the handle. Purpose: the port is
   limited. (T)
2. On the destroy of the followed tbf: ``RTL9602C_SHAPE_PORT_CFG_RATE_MAX`` into
   ``RTL9602C_SHAPE_PORT_CFG_RATE`` and, for port 0, half of it
   (``RTL9602C_SHAPE_2G5_CFG_RATE_FULL``, ``0x3ffff``) into
   ``RTL9602C_SHAPE_2G5_CFG_RATE``; forget the handle. Purpose: the port is
   unlimited again. (T)

The steps are checked by the TBF behaviour: the rate of a port under a tbf, and
the port unlimited again after the removal.

The limit on frames to the CPU
==============================

The switch hands the CPU every frame addressed to the stick, trapped to the CPU
or copied to it, through the egress queues of the CPU port. Each such frame
costs the CPU its share of the conduit's receive work, so a flood of them takes
the CPU's time long before the conduit's ring is full. The packet-rate limit of
the egress queues (see "Measured, not driven") applies to the CPU port as to
the others, and the driver binds queues 0 to 6 of the CPU port to one meter, so
that the switch drops what exceeds the limit before it reaches the conduit.
Queue 7 is left out: the switch gives the OMCI messages internal priority 7,
which the CPU port's priority map sends to queue 7 (see "Priority selection and
the DCB maps"), so the limit never holds back the OLT's management channel. The
rate is the devlink parameter ``cpu_rx_pps``, 5000 frames a second from setup;
0 lifts the limit (*devlink*).

``rtl9602c_cpu_rate_set()``, in order, under ``meter_lock``:

1. For a rate of 0: clear the CPU port's enables in ``RTL9602C_QUEUE_RATE_EN``,
   then reset the meter and give it back. Purpose: no queue counts against a
   meter that has no owner. (T)
2. Without a meter: take the highest free meter of the CPU port's bank, meters
   8 to 15, or fail with ``-ENOSPC``. Purpose: a queue's 3-bit index names only
   a meter of its port's bank, and storm control takes meters from the lowest.
   (M)
3. Program the meter in packet mode at the rate, with the default bucket.
   Purpose: one rate unit is one frame a second (see "Meters"). (M)
4. Write the meter's index within the bank into the fields of queues 0 to 6 of
   ``RTL9602C_QUEUE_RATE_METER``, then set their bits in
   ``RTL9602C_QUEUE_RATE_EN`` (``0x7f``). Purpose: the queues count against the
   meter, and none is enabled before it names the meter. (M)

A queue over its rate keeps the frames that it may not send yet in the shared
buffer. The pages that the frames for one port may hold are limited per port
(``RTL9602C_PORT_PAGE_LIMIT``, see "Buffer pages and qdepth"), and after reset
every port may hold 1012, more than the global pause mark of 512 pages of a reset (see
"Flow-control thresholds"). A flood for the CPU beyond the rate held one queue
of the CPU port at 540 to 588 pages, the switch dropped frames for the other
ports too, and what it routed slowed to the rate of the limit. So setup, before it sets the
rate, limits the CPU port to ``RTL9602C_CPU_PAGE_LIMIT`` (128) pages: the switch
then drops a frame for the CPU beyond them where the frame enters, and the rest
of the buffer stays for the frames it forwards. (M)

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - The CPU port's queues are limited as those of any port: with queues 0 to
       6 bound to one meter of the CPU port's bank in packet mode, the CPU
       takes from a flood the frames that the meter lets through, and the switch
       drops the rest. The index is relative to the bank: index 0 names meter
       8.
     - M
     - Floods of about 280,000 frames/s from the host to the stick's own
       address, 10 s each: at ``cpu_rx_pps`` 20000 the CPU took 198,291 frames
       and its engine missed 2,338; at 5000, 50,478 and 136; with no limit,
       306,733 and 2,492,686. In the middle of a flood, with the conduit's NAPI
       deferral on, the CPU took 2047 frames/s at 2000, 5101 to 5134 at 5000
       and 10191 to 10240 at 10000, its engine missing none. Setup left
       ``port 3 queue rate enable 0000007f  meters 001fffff`` in the ``qos``
       view: meter 15 for all seven queues. An earlier test that programmed
       one of meters 0 to 7 and wrote its number as the index saw no limit.
   * - The limit leaves the OMCI messages alone.
     - M
     - During floods with the limit at 20000 and at 5000 and with no limit,
       every OMCI message that the PON MAC received, two or three in each 10 s,
       reached the OMCI port.
   * - The limit spares the CPU only well below what the CPU can take. A frame
       costs the CPU 30 to 40 µs even when the conduit takes many in one poll,
       and about 100 µs when it arrives alone with an interrupt of its own. At
       20000 frames/s the CPU kept less of its time than with no limit, where
       the conduit's ring overflows and every poll takes a full batch. Hence
       the 5000 at setup.
     - M
     - A shell loop that takes 1.2 s on a stick at rest, timed during the
       flood: 3.7 s with no limit, 5.3 s at 20000, 6.8 s at 10000, 2.3 s at 5000
       and 1.5 s at 2000. With the conduit's NAPI deferral on
       (``napi_defer_hard_irqs`` 2, as the board's image sets it): 3.7 s with
       no limit, 5.6 s at 20000, 2.1 s at 10000, 1.6 s at 5000 and 1.4 s at
       2000. The costs per frame follow from these times and the frames the
       CPU took in them.
   * - The limit bounds every frame that queues 0 to 6 hand the CPU, whatever
       sent it there, so it also bounds what the CPU routes or bridges in
       software, IPv6 in router mode among it, to 5000 frames a second in all.
     - I
     - Follows from the rows above; not measured with routed traffic.
   * - With the CPU port's page limit as reset leaves it, a flood for the CPU
       beyond the rate limit slows what the switch routes to about that rate,
       both ways; with the limit at 128 pages the routed path keeps its rate,
       and the CPU still takes the frames the rate lets through.
     - M
     - An OLT that sent every frame of the stick's upstream back down its own
       GEM port, which the switch hands the CPU (to another MAC address; the
       kernel drops them), and four TCP streams through the routed path with
       ``cpu_rx_pps`` 5000. Limit 1012 (reset): 59 Mb/s up, 512 down, queue 0
       of the CPU port at 540 to 588 pages, the routed frames lost counted in
       the SFP port's ``rx_forward_discards``. Limit 128: 932 up, 937 down, the
       CPU's queues empty at every sample, the flood's excess counted in the
       PON port's ``rx_forward_discards`` (454,000 in 9 s). Limit 64: 935 up.
       No rate limit (``cpu_rx_pps`` 0) with the limit at reset: 928 up, 933
       down. The CPU took 5000 frames a second at every limit with the rate.
   * - The page limit does not hold back what the stick itself receives.
     - M
     - 3.6 MB copied over ssh to the stick took 2 to 4 s with the limit at
       1012, 128 and 64 pages alike.

Buffer pages and qdepth
=======================

The switch counts the buffer pages that each egress queue holds, now and at the
most. The debugfs view ``qdepth`` shows the count of every queue, which is how
the queue that a frame took is seen.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_BUF_QUEUE_PAGES`` (``0x02d038`` + 4(8p + q)), 32 words,
       port-major: ``RTL9602C_BUF_QUEUE_PAGES_CUR`` (bits 9:0) is the number of
       buffer pages that queue q of port p holds now,
       ``RTL9602C_BUF_QUEUE_PAGES_PEAK`` (bits 25:16) the most it has held.
     - M
     - An idle board shows only port 0 queue 0 and port 3 queue 0 non-zero;
       frames sent at priority 3, 5 and 7 each raise exactly their own queue's
       peak on port 0 (``cat /sys/kernel/debug/rtl9602c/qdepth``).
   * - ``RTL9602C_BUF_PEAK_CLR`` (``0x0230fc``) bit 0,
       ``RTL9602C_BUF_PEAK_CLR_PORT``, clears the per-port page high-water marks
       and leaves the per-queue ones. Only a full chip reset is known to clear
       the per-queue marks.
     - M
     - Holding the bit took port 0's port-level peak from 3 pages to its live 2
       and left every per-queue word unchanged, whether the bit was pulsed or
       held.
   * - ``RTL9602C_PORT_PAGE_LIMIT`` (``0x02d018`` and ``0x02d01c``), ten bits a
       port, three ports to a word, port p in bits 10(p mod 3) + 9 to
       10(p mod 3): the pages that the frames leaving by port p may hold.
       Beyond it the switch drops a frame for port p where it enters, counted
       in the ``rx_forward_discards`` of the port it came by. 1012 for every
       port after reset.
     - M
     - Read 1012 for ports 0 to 3 after reset; the CPU port at 64 and 128 and
       the flood of "The limit on frames to the CPU".
   * - ``RTL9602C_QUEUE_DROP_TH`` (``0x02d00c`` to ``0x02d014``), ten bits a
       queue number, three to a word: the pages a queue may hold on a port
       that drops by queue, 60 for every queue number after reset.
       ``RTL9602C_PORT_QUEUE_FC`` (``0x01c0a0`` + 4p), a bit per queue of port
       p: set, the queue is held back by flow control; clear, it drops what
       comes for it beyond its threshold, whichever port the frame comes
       from. Every bit of every port is set after reset.
     - M
     - Read 60 and ``0xff`` for ports 0 to 3 after a chip reset; with port 3's
       bits clear and the thresholds at 512, 768 and 896, the excess of a
       burst for the CPU was counted in the SFP port's
       ``rx_forward_discards``, the SFP port sent no pause, and the CPU port's
       discards stayed where they were.
   * - The CPU port's page limit holds back only frames from a port without
       flow control. Frames for the CPU from the SFP port, which sends pause,
       stay in the buffer while the switch pauses the host; a host that
       ignores pause then fills the buffer with them, and frames that the CPU
       sends, which nothing pauses, are dropped where they enter, counted in
       the CPU port's ``rx_forward_discards`` and ``rx_drops``. The driver
       therefore has the CPU port's queues drop by queue, at 768 pages each
       (``RTL9602C_CPU_QUEUE_PAGES``).
     - M
     - A host behind a network on the SFP side sent 1500-byte UDP datagrams
       as two fragments each, in bursts of 250 datagrams every 100 ms (30
       Mbit/s), for the CPU to put together, translate and send up a PPPoE
       session. With every queue held by flow control: the CPU port's queue 0
       at 1003 pages, 16,224 pause frames sent to a host that ignored them,
       24,962 frames sent by the CPU and 12,536 leaving by the PON port, the
       12,426 missing counted as 8,881 ``rx_forward_discards`` and 3,550
       ``rx_drops`` of the CPU port; 3,788 whole datagrams reached the far
       end. With the CPU port dropping by queue: no frame the CPU sent was
       lost, the bursts' excess was dropped as it entered, and 2,802, 3,684
       and 4,092 whole datagrams reached the far end at 512, 768 and 896
       pages. 768 keeps a CPU queue and an ordinary PON queue together below
       the global pause mark.
   * - ``qdepth`` (debugfs, mode 0600): reading prints port, queue, current and
       peak pages for all 32 queues, then each port's page limit, each queue
       number's drop threshold and each port's bits of queues held by flow
       control; writing ``clear`` sets ``RTL9602C_BUF_PEAK_CLR_PORT``, waits 1
       to 2 ms and clears it again, which clears the per-port marks only and
       changes nothing the view shows.
     - M
     - ``cat`` and ``echo clear >`` on ``/sys/kernel/debug/rtl9602c/qdepth``.

Flow-control thresholds
=======================

The switch has flow-control thresholds, in buffer pages: a pair for the whole
switch and a pair of the PON port's own. A pair is two words, and each word has
an on level and an off level. When the PON MAC is built (see the *PON* page)
the driver writes the switch-wide levels, ``RTL9602C_FC_GLOBAL_*``, which are
those of a reset plus 450 pages, and gives the PON port its own: each PON level
is the switch-wide level plus ``RTL9602C_FC_PON_EXTRA`` (``0x30``) pages,
clamped to its field. That the switch-wide levels set the depth to which the
queue of the PON port fills before the switch drops frames is measured. That the
registers are what their names say, and that the PON port needs the margin, are
not verified.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_PAUSE_THR_GLOBAL_HIGH`` (``0x0230e4``) and
       ``RTL9602C_PAUSE_THR_GLOBAL_LOW`` (``0x0230e8``) are the switch-wide
       flow-control threshold pairs, and ``RTL9602C_PAUSE_THR_PON_HIGH``
       (``0x02311c``) and ``RTL9602C_PAUSE_THR_PON_LOW`` (``0x023120``) the PON
       port's own; each word has an on level, ``RTL9602C_PAUSE_THR_ON`` (bits
       25:16), and an off level, ``RTL9602C_PAUSE_THR_OFF`` (bits 9:0), in
       buffer pages.
     - I
     - The registers have been written only; see the next row.
   * - After a reset the switch-wide levels read 512 and 500 (high pair) and 486
       and 471 (low pair); the PON port's, after the build added
       ``RTL9602C_FC_PON_EXTRA``, 560 and 548, 534 and 519. With them, a
       saturating TCP upload from the host (15 s, 1.18 million frames) filled
       queue 0 of the PON port to 540 to 612 pages and the switch dropped 2,458
       to 2,734 frames, 0.2 %, counted in the ``rx_dropped`` of the sfp port,
       which is its ``rx_forward_discards``. Raising only the PON port's pairs
       by 300 left 2,514 dropped. Raising only the switch-wide pairs by 300 left
       189. Raising the switch-wide pairs by 450 (962 and 950, 936 and 921) and
       the PON port's to 1010 and 998, 984 and 969 left 12 dropped, the queue
       peaking at 996 pages. The round trip of a ping during the upload was 1.15
       ms on average with the reset levels and 1.29 ms with the 450 added; an
       upload and a download at once gave the same rates with both (upload 658
       and 660 Mb/s against 670 and 651, download 715 and 716 against 687 and
       699), and the drops fell from about 1,050 to 34 and 0. In all of these
       runs port 0 sent pause frames (``pause`` in its fixed link), which the
       host ignored. With the levels of the build and the port's pause off,
       the same upload dropped 2,735 to 3,516 frames and the queue peaked at
       541 pages, as with the levels of a reset: the levels set the depth only
       while the port sends pause frames.
     - M
     - ``cat /sys/kernel/debug/rtl9602c/qdepth`` (port 2 queue 0) and the
       ``rx_dropped`` of ``/sys/class/net/sfp/statistics`` before and after an
       ``iperf3`` upload from a host behind the sfp lane, with the levels
       written by a temporary debugfs file, and the same with the device tree
       without ``pause`` for the last result. The host's own switch dropped
       about as many of the same frames as the retransmissions that remained, so
       the retransmissions of the upload are not a measure of this.
   * - When the PON MAC is built the driver writes ``RTL9602C_FC_GLOBAL_HIGH_ON``,
       ``_HIGH_OFF``, ``_LOW_ON`` and ``_LOW_OFF`` (962, 950, 936 and 921) to
       the switch-wide words, whole, so that a second build does not raise them
       again, and sets both PON pairs to those plus ``RTL9602C_FC_PON_EXTRA``
       (``0x30``), each level clamped to its field.
     - T
     - The queue of the PON port fills to 996 pages and the drops of the
       upload above fall to about a hundredth of those with the levels of a
       reset. Whether the PON port needs its own margin is not verified:
       repeating the upload with the PON words left as they are after a reset
       would show it.

The one step, ``rtl9602c_pon_fc_thresholds()``: for the high and then the low
pair, write the switch-wide levels into the global word, add
``RTL9602C_FC_PON_EXTRA`` to them, clamp each to its field, and write both into
the PON word by read-modify-write. Purpose: the queue of the PON port holds the
bursts that the host's lane, faster than the PON, sends; the PON port has its
own margin of pages. (M for the switch-wide levels, I for the PON port's)

Frame capture
=============

The header capture freezes one frame: the parser's view of it and the switch's
decision about it. It is armed with a mode, which chooses the frame; two port
masks, which restrict it by ingress and by egress port; and a forwarding reason,
which mode 7 waits for. When a frame is held, a valid bit is set, and the frame
stays until the capture is armed again. The capture is how the forwarding reason
of a dropped or trapped frame is seen, and most of the measurements on this page
use it.

The driver offers it through four devlink parameters, ``pktdbg_mode``,
``pktdbg_ingress_ports``, ``pktdbg_egress_ports`` and ``pktdbg_reason``, which
together make one setting, and through the region ``frame_capture``, which holds
a snapshot of the frame. The region keeps at most one snapshot, so a snapshot is
deleted before the next one is taken::

    devlink dev param set platform/1b000000.switch \
            name pktdbg_mode value 0 cmode runtime
    devlink region new platform/1b000000.switch/frame_capture
    devlink region read platform/1b000000.switch/frame_capture \
            snapshot <id> address 0 length 168
    devlink region del platform/1b000000.switch/frame_capture snapshot <id>

The capture modes:

.. list-table::
   :header-rows: 1
   :widths: 10 70 20

   * - Mode
     - Captures
     - Tag
   * - 0
     - Any frame.
     - M
   * - 1
     - None: it never captures (``RTL9602C_PKTDBG_LATCH_MODE_NONE``).
     - M
   * - 2
     - The first dropped frame.
     - M
   * - 3
     - The first forwarded frame.
     - I
   * - 4
     - The first frame sent to the CPU.
     - I
   * - 5
     - Dropped frames.
     - M
   * - 6
     - Frames sent to the CPU.
     - M
   * - 7
     - Frames whose forwarding reason is in ``RTL9602C_PKTDBG_LATCH_REASON``;
       ``RTL9602C_PKTDBG_LATCH_MODE_MAX`` is 7.
     - M

The forwarding reasons seen in captures:

.. list-table::
   :header-rows: 1
   :widths: 20 70 10

   * - Reason
     - Meaning
     - Tag
   * - 0
     - Forwarded.
     - M
   * - 64 + n
     - Stopped by malformed-frame check n (see "Malformed-frame (DoS) checks").
     - M
   * - 88
     - Dropped by storm control.
     - M
   * - 228
     - The destination resolves to the ingress port.
     - M
   * - 239
     - No classifier entry matched while ``RTL9602C_CLS_CTRL`` bits 1:0 were 2
       (see "The classifier").
     - M

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_PKTDBG_LATCH`` (``0x028000``) arms a capture of one frame:
       ``RTL9602C_PKTDBG_LATCH_MODE`` (bits 4:2) chooses which frame,
       ``RTL9602C_PKTDBG_LATCH_INGRESS_PORTS`` (bits 8:5) and
       ``RTL9602C_PKTDBG_LATCH_EGRESS_PORTS`` (bits 12:9) restrict it by port,
       one bit per port, ``RTL9602C_PKTDBG_LATCH_REASON`` (bits 20:13) is the
       forwarding reason for mode 7, and ``RTL9602C_PKTDBG_LATCH_VALID``
       (bit 21) is set once a frame is held. The frame is
       ``RTL9602C_PKTDBG_PARSE(i)`` (``0x028040`` + 4i,
       ``RTL9602C_PKTDBG_PARSE_WORDS`` 28 words), the parser's view of it, and
       ``RTL9602C_PKTDBG_VERDICT(i)`` (``0x028148`` + 4i,
       ``RTL9602C_PKTDBG_VERDICT_WORDS`` 13 words), the forwarding decision; bit
       b of either is bit b mod 32 of word b/32.
     - M
     - A captured frame's source address decoded to its sender's in all 48 bits,
       and the VLAN ID in the parse and in the verdict agreed; the control word
       read back in each capture as armed, with VALID set.
   * - In the parse, bits 13:0 are the frame length. In the verdict, the
       destination port mask (bits 331:324) is 0 for a dropped frame, and the
       forwarding reason (bits 346:339) is the field that mode 7 compares.
     - M
     - A parse's length decoded to 102 for a ping crossing a tagged port; a
       storm drop was captured with mask 0 and reason 88, and latched by reason
       88.
   * - Mode ``RTL9602C_PKTDBG_LATCH_MODE_NONE`` (1) never captures.
     - M
     - Ten pings across the switch with the capture in mode none; the snapshot
       was refused before and after.
   * - The modes of the table above. Modes 0, 2, 5, 6 and 7 each held a frame of
       their kind; modes 3 and 4 have not been exercised.
     - M, I
     - M: captures in modes 0, 2, 5, 6 and 7: mode 0 latched within 12 s, storm
       and DoS drops in 5, a DoS trap in 6, reason 88 in 7 while reason 77
       caught nothing under the same traffic, a classifier drop in 2. I: modes 3
       and 4; a capture in each against traffic of one kind would confirm them.
       Not load-bearing.
   * - Writing mode none clears VALID. Arming therefore writes the word twice,
       mode none alone and then the whole setting, so that no capture predates
       the new setting. That a capture armed without the first write can return
       the previous frame is an assumption.
     - M, I
     - M: after valid captures, arming mode none made the next snapshot refuse.
       I: arming twice without mode none in between, with distinguishable
       frames, would show whether the second capture can hold the first frame.
   * - After a full chip reset and the boot loader the latch reads
       ``0x00201fe0``: mode 0, both port masks ``0xf``, VALID set. Setup
       therefore arms mode none with both masks ``0xf`` and reason 0, so that no
       capture predates the driver.
     - M
     - A register read after a reset.
   * - The forwarding reasons of the table above.
     - M
     - Each produced by its cause with a control: a frame of the shape of check
       n, a storm drop, a frame to the port it came from, an unmatched
       downstream frame under ``RTL9602C_CLS_CTRL`` bits 1:0 of 2.
   * - ``pktdbg_mode`` (at most 7), ``pktdbg_ingress_ports`` and
       ``pktdbg_egress_ports`` (four port bits, else refused as out of range)
       and ``pktdbg_reason`` are answered from the driver's copy of the armed
       setting, and any change re-arms with all four, because arming is one
       action with four inputs. Setup arms mode none, all four ports both ways,
       reason 0. The region ``frame_capture`` holds one snapshot of
       ``RTL9602C_PKTDBG_SNAPSHOT_WORDS`` (42) words, 168 bytes: the control
       word, the 28 parse words and the 13 verdict words, in CPU byte order. A
       snapshot is refused with ``-EAGAIN`` while VALID is clear, so a snapshot
       always describes a frame.
     - M, T
     - M: the commands above; on an empty capture ``devlink region new`` answers
       "Resource temporarily unavailable". T: the captures of the rows above
       were armed this way.

Arming the capture, ``rtl9602c_pktdbg_arm()``, in order:

1. Write ``RTL9602C_PKTDBG_LATCH`` with mode none. Purpose: it clears VALID, so
   that nothing captured before the new setting is kept. (M)
2. Write ``RTL9602C_PKTDBG_LATCH`` with the mode, both port masks and the reason
   at once. Purpose: arming is one action. (M)

The steps are checked by the captures of the rows above.

Egress descriptor capture
=========================

A second instrument holds the last frame descriptor on the egress side that
matches a configuration: the ports and, if set, a mode and a forwarding reason.
The descriptor of a PTP frame carries the frame's PTP fields. The instrument is
read and armed through the debugfs view ``egress_capture``. The PTP clock and the
timestamps are the *ptp* page's.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - ``RTL9602C_PKTDBG_DATA(i)`` (``0x02a070`` + 4i),
       ``RTL9602C_PKTDBG_DATA_WORDS`` (15) words, hold the last frame descriptor
       on the egress side that matches ``RTL9602C_PKTDBG_CFG`` (``0x02a0b4``):
       ``RTL9602C_PKTDBG_CFG_EGRESS_PORT`` (bits 2:0) and
       ``RTL9602C_PKTDBG_CFG_INGRESS_PORT`` (bits 5:3) name the ports,
       ``RTL9602C_PKTDBG_CFG_VALID`` (bit 16) is set while one is held. It holds
       one descriptor, the latest. Writing the configuration word clears VALID.
     - M
     - ``echo <word> > /sys/kernel/debug/rtl9602c/egress_capture`` naming each egress port
       in turn while PTP frames arrived: only port 3 held a PTP descriptor; an
       ingress port of 6, which does not exist, made it match nothing; a read
       after a fresh write held a fresh frame.
   * - Bit b of the captured descriptor is bit b mod 32 of word b/32, word 0 at
       the lowest address. The PTP fields: seconds at
       ``RTL9602C_PKTDBG_PTP_SEC_LSB`` (92), ``RTL9602C_PKTDBG_PTP_SEC_BITS``
       (48) wide; nanoseconds at ``RTL9602C_PKTDBG_PTP_NSEC_LSB`` (140),
       ``RTL9602C_PKTDBG_PTP_NSEC_BITS`` (32) wide; the PTP flag at
       ``RTL9602C_PKTDBG_PTP_FLAG_LSB`` (181), set for a PTP frame.
     - M
     - A PTP frame that the switch sent to the CPU read 20323.098509680 in the
       capture and the same time, to the nanosecond, in its receive timestamp
       through ``SO_TIMESTAMPING``; the reverse word order gives 0.000004096.
   * - ``RTL9602C_PKTDBG_PTP_ID_LSB`` (172, ``RTL9602C_PKTDBG_PTP_ID_BITS`` 7)
       and ``RTL9602C_PKTDBG_PTP_ACTION_LSB`` (179,
       ``RTL9602C_PKTDBG_PTP_ACTION_BITS`` 2) are the frame's PTP message
       identifier and egress PTP action.
     - I
     - The identifier read 1 and the action 0 under all four egress actions. A
       PTP frame forwarded out of a wire port under a known action would settle
       them. Not load-bearing: they are only printed.
   * - ``RTL9602C_PKTDBG_CFG_MODE`` (bits 7:6) and
       ``RTL9602C_PKTDBG_CFG_REASON`` (bits 15:8) narrow the capture by mode and
       forwarding reason.
     - I
     - They have not been exercised apart. Capturing with a reason that only
       some of the traffic carries would confirm the reason field. Not
       load-bearing: they are written as given.
   * - For a PTP frame that the CPU transmits, the descriptor carries the PTP
       flag and an identifier but a time of 0 under every egress action; for a
       PTP frame that the switch sends to the CPU it carries the time (see the
       *ptp* page).
     - M
     - All four egress actions.
   * - ``egress_capture`` (debugfs, mode 0600): reading prints the 15 raw words, the
       configuration word decoded, the PTP fields, and the switch clock read at
       the same moment (see the *ptp* page); writing a number (decimal,
       hexadecimal with ``0x``, octal with ``0``) stores it in
       ``RTL9602C_PKTDBG_CFG``, which re-arms the capture and changes no
       forwarding.
     - M
     - ``echo 0x2 > /sys/kernel/debug/rtl9602c/egress_capture; cat
       /sys/kernel/debug/rtl9602c/egress_capture``.

Setup for these blocks
======================

``rtl9602c_setup()`` writes these blocks in the order below; the whole of setup
is on the *main* page ("Setup, in order"), which names each of these steps. A
warm reboot or a reload leaves the switch as it was, so each step writes the
state that the driver depends on.

1. Unmask the meter and ACL sources of the switch interrupt with the link
   source (``RTL9602C_IRQ_SRC_METER`` and ``RTL9602C_IRQ_SRC_ACL``, in the
   interrupt setup). Purpose: an exceeded meter and an ACL hit are events. (T)
2. Mark the DSCP table switch-wide (``dscp_prio_mapping_is_global``) and give
   apptrust no owner. Purpose: one map serves the switch, and the first port to
   set a trust order becomes the owner of the weights. (T)
3. Write ``RTL9602C_CLS_PATTERN1_NUM`` (224) to
   ``RTL9602C_CLS_CTRL_PATTERN1_NUM``, read it back, keep the first entry of
   pattern 1 (``cf_p1``) and log the patterns (``classifier: entries 0 to 31 of
   pattern 0, 32 to 255 of pattern 1``). Purpose: the driver owns the
   patterns, whatever an earlier kernel left: the VLAN rules on an S-tag in
   pattern 0 and the others with the stream entries in pattern 1 (see "The
   classifier"). (I)
4. Write ``RTL9602C_DOS_CHECK_CTRL``, ``RTL9602C_DOS_PORT_EN`` and the three
   flood thresholds to 0 and zero the driver's copy of the thresholds. Purpose:
   the checks start off, whatever the chip held before the driver started. (M)
5. Write all seven storm-control enables and meter selectors to 0, reset every
   meter and mark it free, forget every class's meter, and write all sixteen
   bits of ``RTL9602C_METER_EXCEEDED``. Purpose: no limit or latched exceed the
   chip held before the driver started survives; a latch left from before would
   read as a policed drop that never happened. (M)
6. Write the ACL, the classifier, the priority maps, the PCP remark, the
   policer, the scheduler and the shaper as a full chip reset leaves them
   (``rtl9602c_filter_qos_reset()``, with the values of "Reach and state"):
   every ACL rule and classifier entry retired, ACL lookup and its default
   permits off, unmatched frames let through, no PCP remarked, and no limit on
   any port.
   Purpose: no rule, entry, map or limit that an earlier kernel wrote stays in
   force with no record of it in the driver. (M)
7. Bind queues 0 to 6 of the CPU port to the highest meter of its bank at 5000
   frames a second (``rtl9602c_cpu_rate_set()``, see "The limit on frames to
   the CPU"). A failure is logged (``no meter left for the CPU port``).
   Purpose: the switch drops a flood to the CPU. (M)
8. Point field selectors 0 and 1 at the L4 source and destination ports.
   Purpose: ACL rules can match a port. (M)
9. With bridge multicast snooping in the kernel, add the four rules that copy
   IGMP and MLD from the SFP and PON ports to the CPU
   (``rtl9602c_acl_snoop_setup()``, see "Rules of the driver's own"). A rule
   that does not fit is logged. Purpose: the bridge snoops every report. (M)
10. Set ``RTL9602C_RSVDMC_CTRL_STORM_EXEMPT`` on the five control-protocol
    addresses, by read-modify-write. Purpose: a flood limit does not police
    them. (M)
11. Switch loop detection off and clear its latches. Purpose: a loaded driver
    must not start sending probes by itself. (T)
12. Arm the frame capture in mode none, all four ports both ways, reason 0.
    Purpose: no capture predates the driver. (M)
13. Register the devlink parameters and create the ``frame_capture`` region. A
    failure is logged (``devlink parameters unavailable``, ``no devlink
    region``) and setup carries on. (M)
14. Clear the per-port stream entries and refresh the bridge state, which
    rebuilds the stream entries; with no port bridged yet it installs none.
    Purpose: the entries follow the bridge (see "The classifier"). (T)

The steps are checked as follows. Step 1 by the meter interrupt: an exceeded
meter is logged and counted in ``/proc/interrupts``. Step 2 by the scheduling
checks, whose two classes differ only in DSCP. Step 3 is not checked yet (see
"Open questions"). Step 4 by a check enabled before a reload reading off after
it, and step 5 by the classes, meters and latches read after a reload and after
a full chip reset. Step 6 by ``qos`` and ``cf`` after a warm reboot from a
kernel that had left rules, entries, maps and limits in force (see "Reach and
state"). Step 7 by the floods of "The limit on frames to the CPU". Step 8 by the
port matches that drop their traffic, step 9 by the bridge's group timers
restarting on reports to a group in the table, and step 10 by the frame capture
in drop mode. Step 11 by the board booting with the block off, step 12 by the
latch register read after a reset and armed in mode none, and step 13 by the
parameters and the region being there again after a reload. Step 14 by bridged
upstream traffic and a routing test, which find the entries in ``cf``.

Measured, not driven
====================

The driver does not program these; they are recorded because its choices rest
on them. They were measured with register writes made outside the driver.

.. list-table::
   :header-rows: 1
   :widths: 58 6 36

   * - Fact
     - Tag
     - Checked by
   * - A per-queue egress rate exists: per port, a word at ``0x02d86c`` + 4p
       (``RTL9602C_QUEUE_RATE_EN``) with one enable bit per queue and a word at
       ``0x02d87c`` + 4p (``RTL9602C_QUEUE_RATE_METER``) with a 3-bit meter
       index per queue, binding a queue to a meter of its port's bank: meters
       0 to 7 on ports 0 and 2, meters 8 to 15 (index 0 to 7) on ports 1 and
       3. It limits packets per second, per queue, so it has no form in bytes
       for ``tc``, and a tbf in an ets band is refused rather than applied to
       the whole port. Setup writes both words 0 on every port; the driver
       then drives only the CPU port's (see "The limit on frames to the
       CPU").
     - M
     - Frames from the CPU at the priority of queue 5: 500 packets/s asked, 511
       measured; queue 2 of the same port unaffected at the same time; clearing
       the enable restored the rate.
   * - The range-checker banks of the ACL: 8 VLAN-ID checkers at ``0x0151cc``
       (one word each: type bits 25:24, upper bound 23:12, lower 11:0), 32
       IP-address checkers at ``0x0151ec`` (five words each), 32 L4-port
       checkers at ``0x01546c`` (two words each, type at +0 and both bounds at
       +4), 8 packet-length checkers at ``0x01556c`` (one word each: type bit
       28, upper bound 27:14, lower 13:0). The VLAN-ID bank (type 1: inside the
       range) and the packet-length bank (type 0: inside, 1: outside) deliver
       their bitmap to a rule; the L4-port and IP-address banks deliver a bitmap
       of 0 at every type value and slot code tried. So the driver matches L4
       ports through the field selectors.
     - M
     - After a full chip reset, 20 frames per case from the host, in and out of
       range, each measurement with a control rule that dropped.

Known limitations
=================

- Only the ACL's rules report hits, at most 32 of them at a time, and in
  frames only. Rules of storm control and of the classifier report nothing.
- The PCP remark has one map for the whole switch, so the ports that rewrite
  PCP must agree on it, and a priority without an entry is written as its own
  value rather than left as it came. A frame that the CPU sends carries its
  tag in its transmit descriptor, which the remark has not been seen to
  change.
- A read of the flood-threshold registers of the DoS checks, ``0x026008``,
  ``0x02600c`` and ``0x026010``, by any means other than the driver's, for
  instance through a mapping of the register window, has stalled the board until
  the soft-lockup detector reset it. The driver never reads them.
- The VLAN rules that compare an S-tag have the 32 entries of the
  classifier's pattern 0 to themselves, so four of them written per priority
  fill it, however much room pattern 1 has; the other VLAN rules and the
  stream entries share the 224 of pattern 1 (see "The classifier"). Making
  room for a rule can move every rule above it in its pattern, an entry at a
  time.

Open questions
==============

These are the facts tagged **I** in the tables above, each with what would
settle it. The first list holds the assumptions that the driver depends on: the
driver is correct on this board only if they hold, and a board test must settle
them. The second list holds the questions to which the code is indifferent: it
works whichever way they resolve.

Assumptions the driver depends on
---------------------------------

.. list-table::
   :header-rows: 1
   :widths: 58 42

   * - Assumption
     - What would settle it
   * - A rule of pattern 1 on template 0 compares the C-tag's priority in
       ``RTL9602C_CLS_RULE_PRI`` where pattern 0 has it, as a rule with
       ``vlan_prio`` and the entries of a rule written per priority need
       ("Entries and rules").
     - A translation with ``vlan_prio 5`` in its match, in pattern 1, under
       frames of priority 5 and 2: only the first translated.
   * - An upstream VLAN rule written as one entry per priority sends each
       priority up the GEM port of its entry's stream, and drops a priority
       whose entry has none ("What the driver writes").
     - Two GEM interfaces dividing a VLAN's priorities, a translation into it
       that keeps the priority, and frames of each priority from the host,
       counted in each port's upstream octets; the eight entries read in
       ``cf``.
   * - The multicast, ARP, DHCP and IGMP storm-control classes police their own
       frames ("Storm control").
     - Each class offered its own frames at a set rate.
   * - Of several sources that apply to a frame, the one with the heaviest
       weight decides its priority ("Priority selection and the DCB maps").
     - A tagged frame with a PCP and a DSCP that map to different priorities,
       captured under both orders of ``dcb apptrust``.
   * - The weight slots of PCP and of the port are the ones named
       ("Priority selection and the DCB maps").
     - A tagged frame classified by PCP under ``dcb apptrust ... order pcp``,
       and an untagged one by the port default priority, captured with their
       priorities.
   * - The default priority of a port applies as described, the port source's
       weight being set to 1 when it is 0 ("Priority selection and the DCB
       maps").
     - An untagged frame without DSCP trust on a port with default priority 5,
       captured with priority 5.
   * - Ports 1 to 3 have eight working queues ("Egress queues and the
       scheduler").
     - The scheduling traffic on a second port.
   * - The flow-control threshold registers are laid out as named
       ("Flow-control thresholds").
     - Reading the global and PON words after bring-up.
   * - The PON port needs its thresholds at the global ones plus ``0x30``
       ("Flow-control thresholds").
     - Repeating the bridged-traffic check with the write removed.

Questions the code does not depend on
-------------------------------------

.. list-table::
   :header-rows: 1
   :widths: 58 42

   * - Question
     - What would settle it
   * - Whether an ACL rule can raise the ACL interrupt, and whether
       ``RTL9602C_ACL_HIT_STAT_TMPL`` latches which template's rule raised it
       and is cleared by writing ones ("Actions"; the interrupt is also a
       question on the *main* page).
     - A rule whose action raises the interrupt.
   * - Whether in pattern 1 the VID and priority are those of the outer tag
       whatever the templates say, which only a rule of pattern 1 on an S-tag
       would show; what the fields of pattern 1 that the driver does not write
       compare, the TOS octet or GEM index in bits 30:23 and the inner tag's
       TCI on template 1; and which EtherType word 1 holds for a tagged frame,
       the one behind the tags or the outer TPID, as the driver compares it
       only for untagged frames ("Entries and rules").
     - Entries of pattern 1 written by hand in a test build, with frames that
       differ in the field alone.
   * - The value of ``RTL9602C_CLS_CTRL_PATTERN1_NUM`` out of reset, which an
       earlier driver read as 128 after the boot loader ("Entries and rules").
     - The field read after a reset by the watchdog, before setup writes it.
   * - Whether ``RTL9602C_ACL_TMPL_FIELD_CTAG`` holds the C-tag of a frame
       with an S-tag in front of it ("What the driver does with tc flower").
     - Frames of S-VID 200 in front of C-VID 410 under a ``pass`` on VID 410,
       against its count.
   * - Whether a field selector cuts its window from a frame that has no L4
       header ("The parser's field selectors").
     - A port-only rule compared against ARP frames with a chosen value at that
       offset.
   * - Whether a frame from the SFP port to the CPU crosses neither classifier
       direction ("What the driver writes").
     - A frame across the PON, translated by an entry.
   * - Whether a meter in byte mode drops what exceeds its rate ("Meters").
     - A byte-mode meter on frames that the switch forwards rather than hands
       the CPU, counted where they leave.
   * - Whether the DHCP and IGMP storm-control classes are wider than one flower
       rule ("Storm control").
     - The classes offered DHCP server, DHCP client and MLD frames.
   * - Whether a zero in ``RTL9602C_SHAPE_PORT_CFG_RATE`` passes nothing ("The
       egress shaper").
     - Writing 0 and watching the port stop.
   * - Whether every read of a flood-threshold register is unsafe
       ("Malformed-frame (DoS) checks").
     - A single read through a driver debug path after a write.
   * - Whether check 0 of the DoS checks fires at all ("Malformed-frame (DoS)
       checks").
     - No frame can show it, because forwarding drops such a frame first.
   * - Whether a returning loop-detection probe with the same magic and another
       switch's identifier counts as a loop ("Loop detection").
     - Replaying a probe with a changed identifier.
   * - Whether ``RTL9602C_LOOPDET_PEER_PORT`` names the right port for a loop
       between two different ports ("Loop detection").
     - Looping two ports to each other.
   * - Whether capture modes 3 and 4 capture the first forwarded and the first
       trapped frame ("Frame capture").
     - A capture in each mode against traffic of one kind.
   * - Whether a capture armed without mode none first can return the previous
       frame ("Frame capture").
     - Arming twice without mode none in between, with distinguishable frames.
   * - Whether the PTP identifier and action fields of the egress descriptor are
       where they are taken to be ("Egress descriptor capture").
     - A PTP frame forwarded out of a wire port under a known action.
   * - What the mode and reason fields of the egress capture's configuration do
       ("Egress descriptor capture").
     - Capturing with a reason that only some of the traffic carries.
