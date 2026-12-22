.. SPDX-License-Identifier: GPL-2.0-only
.. SPDX-FileCopyrightText: 2026 Paweł Phan <szop.hektar_1w@icloud.com>

=========
onu-utils
=========

The small programs of the ONU. A person at the stick runs ``onu-config``,
``onu-apply``, ``onu-update``, ``onu-svc``, ``pon``, ``onu-nl`` and
``passwd``, which are in ``/usr/sbin`` and ``/usr/bin``. The others only other
programs run, and they are in ``/usr/lib/onu``, out of a person's way (ADR
0012): ``ponid``, ``onu-mgmt``, ``onu-net``, ``onu-run``, ``onu-lane``, ``onu-pvid``,
``onu-crash``, ``onu-change``, ``onu-trial``, ``onu-act``, ``onu-drop``, ``onu-call``,
``onu-fw``, ``onu-dhcpc`` and ``onu-config.sh``. A script that runs one of them finds it there, and names it
by its whole path where procd starts it.

``ponid``
   prints the identity of the unit (serial number, vendor ID, version,
   equipment ID, PLOAM password and the values of the ONU-G and ONU2-G that
   G.988 has the ONU report) from the shipped firmware's files in the JFFS2
   file system of the partition ``config``. It is the identity ``onu-config`` puts in
   ``/run/onu-identity`` at boot, with the store's ``ID_*`` keys over it,
   which omcid reads and which gives the serial number to the PON driver. Its
   output holds the PLOAM password, a credential of the line: keep it
   private. Three keys more it prints only when they are named, so that they
   stay out of ``/run/onu-identity``: ``admin_password``, the password of
   the shipped firmware's administrator, which the first start takes for
   root's (``onu-config load``); ``lan_address``, the address and the length
   of the netmask the shipped firmware gave the host link; and ``mac``, the
   MAC address it gave it, the one on the stick's label. The boot script
   gives the host link the last two.

``onu-config``
   the stick's settings, their store in the flash and their rules, in one
   program (ADR 0012). It reads
   and changes the configuration store: the file
   ``/config/open-dfp-34x-2c.conf`` of ``KEY=VALUE`` lines, at most 64 KiB,
   in the JFFS2 file system of the partition ``config``, beside the files the
   shipped firmware keeps there, which it never writes, so that the shipped
   firmware finds them after a switch of the bank (ADR 0016). A
   change writes the whole store to a new file and renames it over the old
   one, so that a power loss in the middle leaves the old store whole; a
   change that changes nothing writes nothing. ``--store`` or ``ONU_STORE``
   names another file::

      onu-config list
      onu-config get KEY
      onu-config set KEY VALUE
      onu-config unset KEY
      onu-config import <lines     # every KEY=VALUE and -KEY, one write

   Builds before 2026-10-11 kept the store in the whole partition, in two
   slots of its own format; ``onu-config slots DEVICE`` prints such a store and
   ``onu-config erase-slots DEVICE`` erases its partition, refusing one that
   holds none, for the boot to take it into the file (below).

   It also holds the one table of the data path's settings (ADR 0011,
   ``src/settings.h``): each key of ``/run/onu.conf``, the shape of its values
   and its default, the PPPoE account of each session, and the rules that bind
   them together, such as one session in a VLAN to the host handing its IPv4
   address down. ``onu-config check`` takes a set of them on its input, a later
   line over an earlier one, accounts among them, and prints the settings in
   full: every default filled in, the keys of before taken over (the WAN's
   VLAN, MAC address and GEM port as the first session's, ``LAN_VLAN`` as each
   session's link to the host), never an account. It refuses a set with a
   value not of its key's shape, a key that is no setting, or settings that
   make no sense together, and says why, naming the key and never the value.
   ``onu-config settings`` takes a set as it comes, for a reader: a line it cannot
   take is left out, said on the standard error, and nothing is judged.
   ``onu-config current`` reads the settings in force from the files of the
   running system, ``/run/onu.conf`` and the accounts, ``/run/onu-pppoeN``,
   which root alone may read, and prints them as ``settings`` does, with
   each account's ``PPPOEn_USER`` and ``PPPOEn_SECRET_SET``, never its
   secret; ``onu-config change`` takes a change on its input, judges it over
   them as ``check`` does, and as well against the management VLANs in use
   (no session's VLAN, nor the VLAN it hands down in, is one), and writes
   the settings and the accounts that changed aside, in
   ``/run/onu-pending``, or says why not and writes nothing; ``onu-apply
   try`` puts them in force under its lock, once it has kept the settings it
   goes back to, so that an ``onu-apply sync`` in between applies the
   settings in force alone. The status daemon has onu-act run them, and knows neither the
   rules nor the files. What came of the settings it asks of ``onu-apply
   state`` (the method ``settings_state``), and reads no file of ``/run``:
   the lines ``name=value`` of the mode, the name servers, the address handed
   to the router and where, what became of the settings in the store, each
   session's ``session.N.dev``, ``gem``, ``hands``, ``ipv6``, ``lan`` and
   ``gateway``, and ``trial.NAME`` for each change on trial, when it goes
   back, with ``trial.mgmt.address``. A fact that is not there has no line.
   The lines are the contract; the files under them may change::

      onu-config check <settings       # the settings in full, or why not
      onu-config settings <settings    # the same, without judging
      onu-config current               # the settings in force, no secret
      onu-config change <change        # the change written, or why not

``onu-config`` (the files)
   carries out, through ``onu-config.sh`` in ``/usr/lib/onu``, the verbs of the
   files the running system reads. It keeps in the store what must outlive a
   restart, as ``KEY=VALUE`` lines (the table below is the one list of them).
   ``onu-config load`` puts them in the files the running system reads, at
   boot; ``onu-config save`` writes the settings and the accounts in force
   back, which ``onu-apply reload`` does, and no other key. A load first
   makes ``/config`` the partition's JFFS2 file system, mounted read-only:
   each change of the store mounts it read-write for the write alone, one
   change at a time, under a lock of the directory, a socket of the abstract
   namespace named after it, as the stick's kernel has no ``flock``; a
   partition that still holds the store of before is read, erased and mounted
   empty, and that store goes into the file, since JFFS2 erases the blocks it
   does not know.
   The identity is the one ``ponid`` reads from the shipped firmware's files,
   with the store's ``ID_*`` keys over it, which hold only what was changed
   here. What became of the
   settings is one word in ``/run/onu-store`` (``loaded``, ``defaults``,
   ``saved``, ``failed``, ``none`` without ``/config``), which the status
   daemon shows. The status
   daemon also keeps two things there through it: ``onu-config identity`` takes
   the identity of ``KEY=VALUE`` lines on its input (``SERIAL``, ``PLOAM``, …)
   and ``onu-config password`` root's password, the line of its input, which it
   hashes in the form of ``crypt()`` (SHA-256 with 20000 rounds and a salt of
   16 random characters, by BusyBox's ``cryptpw``) into ``AUTH_HASH``;
   ``onu-config auth HASH`` stores a hash made elsewhere. Root's line of
   ``/run/shadow``, which ``/etc/shadow`` names, carries the hash for the
   console's login and the ssh server: one account, root, with one password
   for the console, ssh and the panel. At the first start, while the store
   holds nothing yet, ``onu-config load`` takes the password of the shipped
   firmware's administrator (``ponid admin_password``) for root's, unless it
   is ``admin``, the shipped firmware's own default and this system's, or
   holds a control character; later starts take nothing. Until one is set,
   the password is ``admin`` (a fixed hash of it), the panel allows nothing
   but setting one, and the ssh server takes keys only: ``admin`` is printed
   in this repository. A password set over the default ends the ssh server,
   which procd starts again, now with passwords. A hash of the panel's older form, which
   ``crypt()`` cannot check, leaves root without a password on the console and
   ssh (``*``), keys only, until a sign-in to the panel stores it again.
   Without a store that can be read (``/config`` not mounted, or the file
   damaged) the password is not known: ``/run/onu-auth`` holds ``!``, the
   panel refuses every sign-in, the ssh server takes keys only, and the
   console, which needs the stick opened, takes ``admin``, so that the store
   can be mended there.
   ``onu-config password-check`` says in its exit status whether the line of
   its input is root's password: 0 for the one in force, 3 for ``admin``
   while none is set, 4 for one kept in the older form, which the caller
   keeps again with ``onu-config password``, 5 for any while the password is
   not known, 1 for any other; ``onu-config password-state`` prints ``set``,
   ``default`` or ``unknown``. Both read the hash themselves
   (``src/password.c``), so that the status daemon, which has onu-act run
   them, never holds it.
   ``onu-config token new`` makes the token of scripts, which the status daemon
   takes in place of a sign-in (``pond/README.rst``): 64 hexadecimal digits,
   printed once, for the script. ``onu-config token`` prints it again
   (exit status 1 and no output when there is none), ``onu-config token off``
   takes it away, and ``onu-config token install`` hands the one in force to the
   status daemon, whose copy is ``/run/pond/token`` for the account ``pond``
   alone: the boot script after it made that directory, and ``token new`` and
   ``token off`` themselves. A person runs it, on the stick, or has the panel
   run ``token new`` and ``token off`` through onu-act, with root's password
   (``pond/README.rst``); the status daemon cannot print the token in force,
   and cannot make one without root's password, so that a daemon taken over
   cannot make itself a token. Without a store the new token lasts until the
   next start.
   The keys of the stick's two servers are kept there too, and the status
   daemon changes them through onu-act, each change with root's password
   (``pond/README.rst``): ``onu-config ssh new`` makes a new host key for the
   ssh server, keeps it, ends the server, which procd starts again with it,
   and prints its ``TYPE=`` and ``FINGERPRINT=`` (``SHA256:``, as an ssh
   client shows it); ``onu-config ssh show`` prints the same, then what
   ``onu-config ssh-keys`` prints. ``onu-config tls new`` makes a new key for
   the panel, from which the status daemon makes new certificates;
   ``onu-config tls own`` keeps an own certificate, of the lines ``KEY=``, its
   P-256 key in 64 hexadecimal digits, and ``CHAIN=``, the certificate and the
   CA certificates after it, DER one after another, in base64, at most 8 KiB
   of DER, which the status daemon has checked, and ``onu-config tls
   self-signed`` takes it away. ``onu-config tls install`` hands the panel's
   key and the own certificate to the status daemon, ``/run/pond/tls.key``
   and ``/run/pond/tls.own`` for its account alone: the boot script after it
   made that directory, and each change. A change is kept in the store before
   it is in force, and without a store none is made.

   ``onu-config ssh-keys`` keeps the public keys root may log in to the ssh
   server with, ``src/sshkey.h``: ed25519, ECDSA of nistp256, nistp384 and
   nistp521, and RSA of 2048 to 4096 bits, one a line as ``ssh-keygen`` writes
   it, with a comment of at most 100 bytes, eight at most::

      onu-config ssh-keys                      # ONLY=0|1, KEY=TYPE BITS FINGERPRINT COMMENT,
                                               # IMAGE= of the same form, the image's keys
      onu-config ssh-keys add <key.pub         # prints the KEY= line of the key
      onu-config ssh-keys remove SHA256:...    # or the fingerprint on the input
      onu-config ssh-keys only on|off          # no password, keys alone
      onu-config ssh-keys install              # the server's files, at boot

   It refuses, saying why, a key of another type, an RSA key too short or too
   long, a key with options in front of it or a second line, one kept
   already, a ninth, one the store has no room for, the last key while the
   server takes keys alone, and keys alone while no key is kept. The server
   reads ``/run/dropbear/authorized_keys`` (``onu-run``), which a change and
   ``install`` write: the keys of the image's ``/root/.ssh/authorized_keys``
   first, which an image built with a bench's keys carries, then the store's.
   ``onu-config ssh-keys`` prints the image's after the store's, as lines
   ``IMAGE=``, so that the panel shows them, read-only and apart from the
   eight; a line of that file that is no key of the form the store takes
   (options in front of it, another type) is ``IMAGE=unknown 0 -``, since the
   server may take it all the same. No change touches them.
   While the store says keys alone and holds a key, ``/run/dropbear/keys-only``
   is there, and the server takes no password; when that changes,
   ``onu-config`` ends the server, and procd starts it again. Sessions open
   go on, as each is a process of its own.

   Measured with the tests (``tests/test_onu_config_keys.sh``): eight RSA keys
   of 4096 bits with comments of 100 bytes and keys alone take 6,696 bytes of
   the store, and an own certificate with a chain of three, a P-256 leaf, an
   intermediate with an RSA key of 2048 bits and a root with one of 4096 bits
   as openssl makes them (3,372 bytes of DER), 4,653 bytes with its key: 11,349
   in all. The largest settings, 96 rules with the longest names beside 512
   fixed addresses (``tests/test_settings.c``), take 51,917, and the stick's
   other keys about 2 KB, so that everything at once comes to some 65,000 of
   the store's 65,536 bytes. A change for which the store has no room is
   refused whole, the store left as it was, and says so (``the store has no
   room for it, of its 64 KiB``).

   ``onu-config identity-current`` prints the identity of
   ``/run/onu-identity``, which root alone reads, without its PLOAM and
   logical passwords, with ``ploam_set`` and ``loid_password_set`` and where it
   came from, ``source``. A
   save with no account in force stores an empty ``PPPOEn_USER``, so that a
   removed account does not come back at the next boot, and takes out of the
   store each setting that ``/run/onu.conf`` no longer has, such as a key a
   later version replaced (an import's ``-KEY`` line), unless that file is
   missing or empty. ``onu-config system`` keeps the stick's own settings of
   ``KEY=VALUE`` lines on its input as ``SYS_*`` keys, each in the shape its
   reader takes. Where the identity in force came from is ``store`` or
   ``factory`` in ``/run/onu-identity-source``. ``onu-config pd N`` keeps the
   host session N delegates its IPv6 prefix to, so that after a restart the
   prefix goes to that router at once, though it asks for nothing;
   ``onu-apply`` calls it when the line changes or goes, and a store that holds
   the same writes nothing.

   The keys of the store, and the file of ``/run`` a load puts each in (the
   files of secrets are for root only):

   .. list-table::
      :header-rows: 1
      :widths: 24 22 54

      * - Key
        - Kept by
        - In the file
      * - ``ID_<NAME>``
        - ``onu-config identity``
        - The line ``name=value``, the name in lower case, of
          ``/run/onu-identity``, over what ``ponid`` reads from the shipped
          firmware's files.
      * - ``PPPOEn_USER``, ``PPPOEn_SECRET``, n from 1 to 7
        - ``onu-config save``
        - The line ``user secret`` of ``/run/onu-pppoeN``; an empty user leaves
          the session without an account. ``PPPOE_USER`` and ``PPPOE_SECRET``,
          the single account of before, are the first session's.
      * - ``AUTH_HASH``
        - ``onu-config password``, ``auth``
        - ``/run/onu-auth``: the hash of root's password, which the console's
          login, the ssh server and the status daemon's sign-in all check.
          Without the key the default password is in force; without a store
          that can be read the file holds ``!``. The first start may set it
          from the shipped firmware's administrator's password.
      * - ``SYS_<NAME>``
        - ``onu-config system``
        - The line ``NAME=value`` of ``/run/onu-system``, for ``HOSTNAME``,
          ``MGMT_VLAN``, ``MGMT_ADDRESS``, ``SFP_LANE``, ``NTP_SERVER`` (the
          address of the server the clock is set from), ``LOG_SERVER`` (the
          address of a server of the host side that the system log goes to as
          well, with a port after it where it is not 514) and
          ``PRODUCT_NAME``. The stick runs offline and resolves no name, so a
          server's name is refused. ``PRODUCT_NAME`` is the name the panel
          shows for this system, ``BuchOS`` without one, and the status
          daemon names the files it hands out after it (``pond/README.rst``):
          1 to 20 characters of ASCII, letters, digits, blanks, hyphens and
          dots, a letter or a digit first and last. ASCII, so that the limit
          counts the same in the shell, in C and in the browser, and the name
          means nothing to HTML, a header or a file system; 20, about as many
          as the heading of the panel's menu shows whole. It labels the panel
          and its downloads alone: the stick's host name, its identity
          towards the OLT and what its DHCP clients send do not change with
          it.
      * - ``PDn_HOST``
        - ``onu-config pd``
        - ``/run/dhcp6d/pdN``: the host session N delegated its IPv6 prefix to,
          which ``dhcp6d`` takes back after a restart.
      * - ``TLS_KEY``
        - ``onu-config tls``, ``tls new``
        - ``/run/onu-tls-key``: the status daemon's key, a scalar of P-256 in 64
          hexadecimal digits, made once on the stick, or again when asked.
      * - ``TLS_OWN_KEY``, ``TLS_OWN_CHAINn``, n from 1 to 11
        - ``onu-config tls own``, ``tls self-signed``
        - ``/run/onu-tls-own``: an own certificate, which the status daemon
          serves in place of its own; its key on the first line, as
          ``TLS_KEY``, and its chain in base64 on the second, the pieces of
          1024 characters each, one after another.
      * - ``SSH_HOST_KEY``
        - ``onu-config ssh``, ``ssh new``
        - ``/run/onu-ssh-key``: the ssh server's host key in its own format, in
          hexadecimal digits, made once on the stick, or again when asked.
      * - ``SSH_KEYn``, n from 1 to 8; ``SSH_KEYS_ONLY``
        - ``onu-config ssh-keys``
        - ``/run/dropbear/authorized_keys``: the public keys root logs in with,
          after the image's; ``/run/dropbear/keys-only`` while
          ``SSH_KEYS_ONLY`` is ``1`` and a key is kept.
      * - ``POND_TOKEN``
        - ``onu-config token``
        - ``/run/onu-pond-token``: the token of scripts.
      * - ``PON_DISABLED``
        - ``pon keep``, ``pon enable``
        - None: ``onu-apply identity`` reads it from the store and gives the
          PON driver the OLT's disable before the PON comes up (``pon``).
      * - every other key
        - ``onu-config save``, ``import``
        - A line of ``/run/onu.conf``: the settings (``src/settings.h``).

   A save writes the settings, the last row, and the accounts, the second; it
   leaves every other key as it is, and the panel never shows them.

``passwd``
   a new password for root, at a terminal: it asks twice without echo and
   hands it to ``onu-config password``, so that it holds after a restart and in
   the panel at once. It takes no user and no old password, the stick having
   one account, root, whoever runs it is root already.

``onu-update``
   the two banks of the flash and the updates that go into them
   (``docs/handbook/updating.rst``)::

      onu-update status          # which bank runs, which starts next, each bank
      onu-update check FILE      # check an update file, writing nothing
      onu-update write FILE      # into the bank that does not run, read back
      onu-update read [BANK]     # a bank as an update file, on the output
      onu-update digest [BANK]   # a bank's SHA-256 and signature, each bank by default
      onu-update try [BANK]      # start a bank once, the other by default
      onu-update commit          # keep the running bank
      onu-update return [BANK]   # keep the shipped firmware, the other bank by default
      onu-update backup          # the whole flash, on the output
      onu-update env [KEY | KEY=VALUE]...   # the boot loader's environment

   FILE ``-`` is the standard input, so an update streams in without being held
   whole. The running bank, told by ``root=``, is never written; after a start
   from RAM, ``write`` needs the bank named. ``return`` makes the bank of the
   shipped firmware the one the boot loader starts from now on, once its
   kernel image checks out, data and all: the shipped firmware takes no trial,
   as it does not tell the loader that it came up. ``backup`` writes every
   partition in its order on the chip, which together are the whole flash:
   the copy holds the unit's credentials. The update file's layout is in
   ``src/update.h``, the environment's in ``src/bootenv.h``.

   A release is signed (ADR 0022): ``check``, ``write``, ``read`` and
   ``digest`` say ``SIGNATURE=valid`` with ``SIGNER=``, the key's name, when
   one of the keys of ``/etc/onu-update.keys`` made it, ``none`` for a file
   without a signature, such as one anybody built from the source, which is
   written as any other, ``unknown`` for a key the stick does not trust, and
   ``bad`` for a signature that does not match the file, which ``check``
   refuses and ``write`` does not write. They say ``SHA256=`` too, that of the
   whole file, which a release's ``SHA256SUMS`` lists: the panel shows it beside
   each system. A bank reads in some 3 s, so ``write`` and ``read`` keep what
   they found, and ``digest``, which the boot script runs once, in
   ``/run/onu-update``, from where ``status`` gives each bank's
   ``BANK<N>_SHA256=``, ``BANK<N>_SIGNATURE=`` and ``BANK<N>_SIGNER=`` while
   the bank holds what was read, and ``KEY=``, the id, the public key and the
   name of each key it trusts. The signature is checked with Monocypher
   (``third_party/monocypher``, below).

``onu-trial``
   run first by the boot script: after a start of a bank on trial, it commits
   the bank once omcid runs as one process across two looks, the status
   daemon answers on the address of ``/run/onu-mgmt`` (or one given) and the
   PON is in O5 (or has no light, or is in O7, where the OLT keeps it
   disabled), and restarts into the committed bank when
   that does not happen within 300 s, forcing the restart after 30 s more.
   A person must have reached the new system as well: a sign-in to the
   panel, which the status daemon marks in ``/run/pond/signed-in``, or an ssh
   login that dropbear logs, from an address other than the stick's own. Its
   own look at the status daemon, from the stick itself, proves nothing of
   the kind. A system that nobody reaches within the 300 s goes back to the
   committed bank: the other system of this kind after an update, the
   shipped firmware after an install from its page.

``pon``
   shows the PON devices of the kernel and their ONU, through the kernel's
   ``pon`` generic netlink family: the activation state, the ONU-ID, the
   Alloc-ID and the Port-ID of the OMCI channel that the OLT assigned, the
   Port-IDs whose downstream the OLT encrypts (Encrypted_Port-ID, the OMCI
   channel's among them; "none" when the ONU has a state and none is
   encrypted), the alarms, the GEM ports and T-CONTs, and the counters. The
   serial number, the credential the OLT takes the line by, is printed only
   with ``-s``. ``pon monitor`` prints every change the kernel announces,
   with the time it came, which is how the time to O5 and every fall out of
   it are seen; ``pon gem`` lists the GEM interfaces, each marked
   ``encrypted`` when the OLT encrypts its Port-ID::

      pon  GPON  O5 operation  ONU-ID 3  Alloc-ID 3  OMCC 3
         alarms none  GEM ports 2  T-CONTs 1  serial number set (-s shows it)
         encrypted Port-IDs 3 1024
          PLOAM messages             120
          bandwidth maps             5000000
          T-CONT 0  Alloc-ID 1024

   ``pon keep``, a service of procd, keeps across a restart the disable that
   the OLT gives the ONU with Disable_Serial_Number: G.984.3 has a disabled
   ONU stay in O7, emergency stop, with its laser off, even after a
   power-off, until the OLT enables it (clause 10.2.4 and clause 11.1.2). It
   follows the state the kernel reports and announces: in O7, which only a
   disable leads to, it keeps ``PON_DISABLED=1`` in the configuration store,
   and in O2 to O6, which a disabled ONU reaches only once it is enabled, it
   takes the key out; O1, which a take-down passes, and a PON that is down
   say nothing. ``onu-config`` writes the store only when that changes it.
   ``onu-apply identity`` gives the disable back to the PON driver at boot,
   before the PON comes up, which then comes up in O7. Each change is in the
   system log. ``pon enable`` forgets the disable by hand, for a stick whose
   OLT will not enable it, such as one moved to another PON: the driver takes
   an ONU in O7 to O2 at once, or brings the PON up enabled the next time,
   and the store no longer keeps the disable; the system log says that it was
   enabled by hand, not by the OLT::

      pon keep       # the boot script's service
      pon enable

   On the board, with the disable and the enable injected as the OLT sends
   them (M, 2026-10-20): in O7 the store held ``PON_DISABLED=1``, and the
   system log said that the disable is kept across a restart until the OLT
   enables it; the store's file was written anew, and the shipped firmware's
   files beside it were left as they were. The enable took the key out, and
   the log said that the ONU is no longer kept disabled. ``pon enable`` took
   a disabled ONU to O5 and said so in the log. A restart with the key in the
   store, through ``onu-apply identity``, has not been run on the board (I);
   the driver's bring-up in O7 with the disable given before it has
   (``Documentation/networking/device_drivers/pon/rtl9602c-gpon.rst`` in the
   kernel).

``onu-nl``
   makes, through netlink, the requests of tc, ip (the links) and devlink that
   the boot script and the scripts here make, since the image carries
   neither: iproute2 is in the RAM image only (ADR 0017)::

      onu-nl clsact add|del DEV
      onu-nl filter add DEV [egress] [pref N] [vlan VID | untagged] [hw | sw]
                            trap|drop|redirect TO|push VID|modify VID|pop
      onu-nl filter del DEV [egress] pref N
      onu-nl filter prefs DEV
      onu-nl param NAME [VALUE]
      onu-nl link set DEV [up|down] [mtu N] [address MAC]
      onu-nl link add vlan DEV NAME VID
      onu-nl link del DEV
      onu-nl addr-wait DEV ADDRESS/LEN [SECONDS]

   A filter is on the ingress of DEV, or with ``egress`` on its egress:
   without ``vlan`` or ``untagged`` it takes every frame (tc's matchall), with
   ``vlan`` the frames whose outer 802.1Q tag has that VID and with
   ``untagged`` those without a tag (flower, num_of_vlans 0); ``hw`` keeps it
   in the switch alone (tc's skip_sw), ``sw`` in software alone (skip_hw);
   ``trap`` sends what it takes to the CPU, ``drop`` drops it, ``redirect``
   hands it to the ingress of TO, and ``push``, ``modify`` and ``pop`` give it
   a tag of VLAN VID, set its tag's VID or take its tag away and pass it on
   (tc's vlan action). In the switch a rule on frames without a tag takes
   those with a priority tag, VID 0, too, which 802.1Q classifies alike. ``clsact add`` leaves a clsact qdisc that is
   there already. ``filter prefs`` prints the priorities of the filters on
   DEV's ingress, one a line, the lowest first. ``param`` prints a parameter
   of the switch's devlink instance in the runtime mode, or sets it: a number
   in decimal (or hexadecimal after ``0x``), ``true`` or ``false``, or a
   string (``Documentation/networking/devlink/rtl9602c.rst`` in the kernel
   lists them). ``link set`` takes DEV up or down and sets its MTU (68 to
   65535) and its MAC address, whichever it is given, once each, in any order,
   and leaves the rest as it is; ``link add vlan`` makes the interface NAME of
   VLAN VID, 1 to 4094, on DEV, and is refused when NAME is taken; ``link
   del`` removes DEV. ``addr-wait`` returns when DEV has the IPv4 address with that
   prefix length, at once if it has it, else when the kernel announces it, and
   fails after SECONDS (10): it listens and does not look in a loop. When the
   kernel refuses, its own message follows the error.
   It exits 0 when done, 1 when refused, 2 for a wrong command line::

      # onu-nl filter prefs sfp
      1
      # onu-nl param sfp_lane_now
      2500basex

``onu-apply``
   turns the settings into what the stick runs: procd and netifd carry out,
   but know nothing of sessions, of an address handed down or of omcid, and
   onu-apply tells them (ADR 0011). It gives the stick's data path the shape its
   settings give (``/run/onu.conf``, seeded from ``/etc/onu.conf``, which sets
   nothing and says what each key means; the default of a key is the table of
   ``onu-config``, which ``onu-config defaults`` prints); there is no
   mode to choose. Without a PPPoE account omcid connects the host link to the
   PON as the OLT provisions it. With accounts, the stick holds up to seven
   PPPoE sessions itself, each with the user and secret of
   ``/run/onu-pppoeN``, and each session runs on a GEM port the OLT
   provisioned, or on a VLAN on it (``wanVID``, shared by the sessions in that
   VLAN). A session's VLAN may be the subscriber's VID of a translation the
   OLT provisions, the one a router behind the stick would use: the session
   then runs in the VID that VID leads into on the fibre, as omcid publishes
   it in ``/run/omcid/xlate``. omcid goes on bridging the rest of what the
   OLT provisions, such as television and telephone, without the sessions'
   VLANs, which onu-apply writes to ``/run/onu-held-vlans`` before it has
   omcid build its bridge again; the frames of those VLANs that come down the
   other GEM ports go to the sessions' GEM interfaces, as an OLT may send a
   session's frames by any GEM port of its VLAN. A session untagged on its GEM
   port holds the whole port, and omcid then leaves the OLT's bridge out
   (``omcid -r``). Each session has its families: IPv4,
   IPv6 or both (``pppoed -4`` or ``-6``), as an operator that gives IPv6 on a
   session of its own asks. The PON port, the GEM interface and the VLAN get
   an MTU of 1508 first, so that a concentrator that agrees gives a session of
   1500-byte packets (RFC 4638). In each VLAN towards the host, the first
   session told to hand its address down (``SESSIONn_PASS=on``) that
   carries IPv4 hands its address on (``pppoed -P``): the address goes on no
   interface of the stick's, and the router behind the stick takes it from
   BusyBox's DHCP server on the link between them (the VLAN of ``sfp`` that
   ``SESSIONn_HOST_VLAN`` names, the session's own VLAN when it names none,
   or ``sfp`` itself, untagged; ``LAN_VLAN`` of before is taken as the first
   session's), as a /32 whose gateway is the concentrator's address, as a
   router that made the session itself would have it: the stick answers ARP
   for it on the link without taking it, so that a packet to it goes on to
   the concentrator, and its DHCP server answers from the stick's own
   address on the link, ``169.254.0.1``. The gateway is given as a
   classless static route too (RFC 3442),
   with the session's name servers and MTU and leases of a minute, so that
   the router finds the address of a new session within one: the server
   forgets the lease of the old address and leaves the router's renewal of it
   unanswered, and a session that ends takes the server down with it, so the
   router's lease of an address whose session is gone runs out. A session
   that brings no name servers hands on those of the session before it
   (``/run/onu-dnsN.kept``), so that a lease carries name servers once a
   session of the account gave some. The stick routes
   the address there with a host route, until the session ends, and forwards
   from the link only what comes from that address, by a strict reverse-path
   check (BCP 38). netifd holds the links, their addresses and checks
   (onu-apply's part ``links``), and each session's route, proxy ARP entry
   and table (its part ``pass-N``), as it holds the sessions. The switch then routes with the TTL and hop limit
   unchanged (``l3_ttl_decrement``): the stick stands in for the operator's
   ONT, which is no hop, and the concentrator is the router's first. The first
   session that carries IPv6 hands its delegated prefix on in the same way,
   through ``dhcp6d`` (see ``dhcp6d/README.rst``), once its IPv6 is up: the
   link to the router gets IPv6, and the stick forwards it. onu-apply makes
   each session an interface of netifd, ``sesN`` of the protocol ``pppoed``
   (see ``pppoed/README.rst``), once the OLT has provisioned its GEM port,
   which omcid tells it of: omcid runs ``onu-apply omcid`` after each change
   of the GEM ports or of the VLANs they carry (its ``-x``), as dhcp6d runs
   ``onu-apply dhcp6d`` when the host's binding changes, which onu-apply
   keeps in the configuration store. netifd runs pppoed, puts what the session brought in place and starts
   pppoed again when its link ends, each session 3 s after the one before,
   as a concentrator may refuse one of two sessions that authenticate at
   once. netifd tells onu-apply when an interface comes up or goes down
   (``onu-apply iface``, netifd's ``-h``), and onu-apply hands the session's
   address and prefix on or takes them back; what a session has is in
   ``/run/session/N``. A session's address is handed on, not translated;
   NAT and the firewall are those of the local networks (``onu-fw``, below).
   Keys of older builds that mean nothing now (``MODE``, ``WAN_PROTO``,
   ``LAN_ADDRESS`` and the others ``src/settings.c`` lists) are left out of an
   older store::

      onu-apply start      # at boot
      onu-apply reload     # after /run/onu.conf changed; saves it too
      onu-apply try        # the same on trial, back unless confirmed in 90 s
      onu-apply confirm    # keep the change on trial, and save it
      onu-apply revert     # back to the settings of before the trial now
      onu-apply status
      onu-apply identity   # at boot: the identity to the PON driver, PON up
      onu-apply reidentify # after the identity changed: register again
      onu-apply iface      # netifd's, for an interface that came up or down
      onu-apply sync       # follow what changed outside the settings
      onu-apply guard      # at boot and after a change of the management pair

   onu-apply is a program in C, in parts by what each makes, which the header
   of ``src/onu-apply.c`` names: ``applyconf``, the files and the settings;
   ``applyomcid``; ``applyconn``, what the sessions and the IPoE connections
   share; ``applyppp``; ``applyipoe``; ``applyhost``, the links and the local
   networks of the host side; ``applyfw``, onu-fw's files; and ``applyutil``.
   It reads the table of the settings that ``onu-config`` has
   (``src/settings.c``), and runs the stick's programs for the rest:
   ``onu-net``, ``onu-svc``, ``onu-nl``, ``onu-fw``, ``pon`` and
   ``onu-config``, and of BusyBox ``pidof`` and ``killall`` for omcid. Its
   messages go to the system log, as ``onu-apply``, and to standard error.

   A change on trial (ADR 0011) is applied but not saved, and the settings
   and accounts applied before it are kept aside, in ``/run/onu-kept``,
   readable by root alone; unless ``confirm`` keeps it within 90 s
   (``TRIAL_LIMIT``), the stick goes back to them by itself, so that a
   change that cut off whoever made it comes undone. A change during a
   trial starts it again and goes back to the settings of before the first;
   ``reload`` saves, and so ends a trial. A restart during a trial starts
   with the settings saved before it.

   One ``onu-apply`` at a time changes the stick, and the others wait: the
   lock is ``/run/onu-apply.lock``, a symbolic link to the PID of its holder,
   as the stick's kernel has no ``flock``. A ``sync`` told while another
   waits leaves the change to that one.

   ``identity`` gives the PON driver the serial number and PLOAM password of
   ``/run/onu-identity`` (twenty hex digits of password as its ten octets),
   and the OLT's disable when the store keeps it (``pon keep``), so that the
   PON comes up in O7, and brings the PON up; a driver that does not take the
   disable leaves the PON down, dark. It never gives the end of a disable,
   which is the OLT's or ``pon enable``'s. ``reidentify`` takes the PON down
   first and restarts omcid afterwards, so the OLT sees the stick leave and
   register anew. The MIB that omcid kept in ``/run/omcid/mib`` stays, and the
   new omcid goes on from it until the OLT provisions the stick again.

   ``guard`` puts the filters that keep a session's packets off the host
   side's networks on the sessions' interfaces again, and the guard of the
   stick's own programs (``onu-fw guard``, below) in place, which ``apply``
   and ``sync`` keep up to date as well: the stick's servers answer on the
   management VLAN alone, in bridge mode, in passthrough and with local
   networks alike.

   The switch's checks of malformed and hostile frames are the settings
   ``DOS_<check>`` (``src/settings.h``), all off by default, and ``apply``
   gives them to the switch through the parameters ``dos_checks``,
   ``dos_ports``, ``dos_actions`` and the three thresholds of the flood checks
   (``onu-nl param``): the thresholds first, the ports that are judged last
   (``DOS_SIDE``: the operator's, the host's or both), so that a check never
   judges before it is whole, and a frame a check stops is dropped. What is in
   force is the line of ``/run/onu-dos``, port mask, check mask and
   thresholds; a run that changes nothing writes nothing, and a stick whose
   checks were never on is not written to at all. A parameter the switch
   refuses leaves its checks off and is tried again at the next run. A change
   on trial goes back with the rest of the settings. The checks are described
   in Documentation/networking/devlink/rtl9602c.rst ("DoS checks"), and
   ``tests/test_onu_apply.sh`` runs ``apply`` against a stand-in of ``onu-nl``.

``onu-mgmt``
   the VLAN and the address the stick is managed on from the host side, and a
   change of them that cannot lock anyone out. ``onu-mgmt start`` records the
   pair of the boot; ``add`` puts a new pair beside the old one, with the
   switch's rules that keep its VLAN from the PON and an ssh server of its
   own, and refuses a VLAN a session or the WAN is given, and ``commit`` makes it the one in use and stores it, which a person
   can do only once the new pair answers; a change not committed goes again
   after ten minutes. netifd brings the pairs up: each is an interface of its
   own in onu-mgmt's part of netifd's configuration, so that the one a person
   manages the stick from is never taken down and up again when the other
   comes or goes.

   The address on ``sfp`` itself, ``DATA_ADDRESS``, is the interface ``data``
   of the same part. A pair in another VLAN, confirmed through that VLAN,
   sets the SFP port's PVID back to 1 when it was the old VLAN's
   (``onu-pvid``).

   A pair may have a gateway, a router on its network other than its own
   address (``MGMT_GATEWAY`` of the settings), through which the stick
   answers from other networks and reaches servers beyond it: what the
   pair's address sends follows a routing table of its own, 121 or 122, with
   a default route through the gateway, sessions or none, and the pair in
   use adds a default route of the main table behind any other (metric 1000)
   for what the stick itself sends. A new gateway alone, in the same VLAN and
   at the same address, changes at once, as it cannot cut anyone off the
   pair's own network::

      onu-mgmt start VLAN ADDRESS [DATA_ADDRESS [GATEWAY]]   # at boot
      onu-mgmt add VLAN ADDRESS [GATEWAY]
      onu-mgmt commit
      onu-mgmt cancel
      onu-mgmt status

``onu-pvid``
   the SFP port's PVID, as on an 802.1Q switch (ADR 0023): the VLAN the
   host's untagged frames get, whose frames go back to the host untagged. 1
   is the PON side's, so the untagged frames go to the OLT as they are; a
   new stick starts with the management VLAN, 4094, so its panel answers
   untagged (``SFP_PVID`` of the settings, which ``onu-config`` stores at
   the first start); a service's host VLAN gives them to that service. When
   the PVID is a VLAN of the stick's own, management's or a VLAN device on
   ``sfp``, the switch traps the untagged frames, and those with a priority
   tag, to the CPU alone, and software gives them that VLAN's tag on ``sfp``'s
   ingress and takes it away on its egress (filters 3 to 5 of
   ``omcid/target/tcprio.h``); a service's VLAN, or one that leads nowhere,
   omcid takes care of, which reads ``/run/onu-pvid``. A change runs on trial
   and goes back after ten minutes unless kept, as the lane's does::

      onu-pvid apply          # at boot, after onu-mgmt start
      onu-pvid status
      onu-pvid try PVID
      onu-pvid keep
      onu-pvid revert
      onu-pvid set PVID       # at once, with no trial

``onu-crash``
   the kernel's last words before a restart, which ramoops keeps in DRAM
   across it (the device tree sets 64 KiB aside) and pstore shows in
   ``/sys/fs/pstore``: the record of an oops or a panic, ``dmesg-ramoops-N``,
   and the console's last lines of the start before, ``console-ramoops-0``.
   ``/sbin/init`` mounts it and gives its directory to pond's group, which
   reads it for the panel; this script, which only root may run, removes
   the records, which frees their place::

      onu-crash clear

``onu-change``
   the changes on trial (ADR 0011), whichever program made them: the
   settings (``onu-apply try``), the setting of the SFP lane (``onu-lane
   try``) and the management pair (``onu-mgmt add``). Each is a file of
   ``/run/onu-trial.d`` named for it, with the moment it goes back; the
   program that made it keeps it or takes it back, and the keeper of the
   deadlines, ``onu-change watch``, one for all of them and a service of procd,
   takes it back when no one kept it in time: 90 s, and for the management
   pair ten minutes, the time to move a computer to the new VLAN and
   address. The status daemon confirms them for the panel, which does so as
   soon as it reaches the stick again; the management pair's only from a
   panel opened at its new address, which shows that the new pair answers::

      onu-change status        # name, when it goes back, the new address
      onu-change confirm [IP]  # keep them; the pair's only when IP is its own
      onu-change revert        # take them back now
      onu-change expire        # take back those whose time has come, once
      onu-change watch         # the keeper: expire, wait for the nearest, for ever

``onu-net``
   writes netifd's configuration, ``/run/config/network``, from parts: each
   script that sets something up through netifd writes a part of its own,
   ``/run/network.d/PART``, and the parts in the order of their names are the
   whole. A change is written to a new file and renamed over the old, and
   netifd is told with SIGHUP, upon which the fork in ``netifd/`` reads its
   configuration again; the image has no ``ubus`` command. ``onu-net wait``
   waits until an address netifd is to put on a device is there, as the
   kernel announces it (``onu-nl addr-wait``)::

      onu-net set PART <TEXT
      onu-net del PART
      onu-net wait DEV ADDRESS [SECONDS]

``onu-svc``
   gives procd the stick's programs as its services, over ubus, which procd
   starts, and again a set time after one ends; OpenWrt's shell scripts and
   jshn do that elsewhere. The boot script starts the log, netifd, the ssh
   server, ``pond`` and timed with it, each a service of its own. ``-r`` gives
   the threshold under which a run is a crash, the wait before the next start
   and the crashes in a row after which procd gives up, 60,2,0 unless given
   (0: never); ``-l`` sends the program's output to the system log, ``-o``
   appends it to a file, and ``-u`` runs it as an account. Its messages are
   procd's own form, blobmsg, built as they are put together, with no JSON
   text between (``src/svcmsg.c`` writes them through a writer, which the
   tests replace with one of text). ``sync`` gives procd a whole service at once, one
   program for each file of a directory, whose name is the instance's and
   whose line is what ``start`` takes after the name: procd starts what is
   new, ends what has no file any more, starts again only what changed, and
   leaves the rest alone (ADR 0011). ``onu-apply`` keeps its programs so, in
   ``/run/onu-svc.d``, as the service ``onu``: omcid, dhcp6d and udhcpd. A
   sync holds the directory while it reads
   it and tells procd, so that the last one sends what the directory holds
   then. ``list`` tells each service's or instance's state and how often
   procd started it again (a procd patch, ``br2-external/package/procd``)::

      onu-svc start NAME [-r THRESHOLD,TIMEOUT,RETRY] [-l | -o FILE] [-u USER] -- PROGRAM [ARG...]
      onu-svc sync NAME DIR
      onu-svc stop NAME
      onu-svc list [NAME]

``onu-act``
   does, as root, what a program that runs as an account of its own may ask
   of the stick, and nothing else (ADR 0011): the status daemon's changes of
   the SFP lane, of the management pair, of the name and of the identity, the
   confirmation of the changes on trial, the updates' status and trial, the
   restart, the settings of the data path (``onu-config current`` and
   ``change``, then ``onu-apply try``) and what came of them (``onu-apply
   state``), root's password (``onu-config
   password-check``, ``password-state`` and ``password``), and an update file,
   which streams through the descriptor the caller passes with the call, the
   reading end of a pipe into ``onu-update write -`` or the writing end out
   of ``onu-update read`` or ``backup``, and the keys of the ssh server and of
   the panel (``onu-config ssh show`` and ``new``, ``ssh-keys add``,
   ``remove`` and ``only``, ``tls new``, ``own`` and ``self-signed``), a key's
   fingerprint, which holds a slash, on the standard input, and the token of
   scripts (``onu-config token new`` and ``off``). It is the object ``onu-act`` on ubus, with a method for each
   entry of its table (``src/act.c``): the method runs its program, with no
   shell, the caller's values in their places once each is short enough, of
   the characters its place allows and no option, and the caller's text,
   ``input``, on its standard input. The answer comes when the program ends,
   its exit status and what it wrote, ``{"code", "output"}``, or as soon as it
   starts for one run in the background (the restart, a new registration);
   a program that runs past its time is killed. A new password, an update
   written, a start of the other bank and the way back to the shipped
   firmware, what would give a caller root, the copy of the whole flash,
   which holds the unit's credentials, every change of the keys of the
   ssh server and of the panel, a key to log in with as root among them, and
   a new token of scripts or none, run only when the call carries root's password in force, ``password``,
   which ``onu-config password-check`` judges; otherwise the call is refused
   with ``UBUS_STATUS_PERMISSION_DENIED``. The status daemon, taken over,
   cannot do them alone. ubusd's access lists say who may call which method. procd keeps it (``rcS``); it ends without
   ubusd, and procd starts it again. The status daemon of a build without
   libubus, which its tests make, runs the same table itself.

``onu-drop``
   starts a program as an account of its own, with only the powers it needs
   (ADR 0011)::

      onu-drop [-c CAP[,CAP...]] USER PROGRAM [ARGUMENT...]

   Started as root, it takes the account USER (not root's) and its groups,
   keeps of root's powers those named by ``-c``, from ``net_bind_service``,
   ``net_admin``, ``net_raw`` and ``sys_time``, and runs PROGRAM in its own
   place. Without ``-c`` it keeps none. The powers are kept for PROGRAM and
   what it runs (ambient), the rest leave the bounding set, so that nothing
   it runs can have them, and the program gains nothing from a file
   (``no_new_privs``). It exits 2 for a wrong command line, 1 when it cannot
   become the account or run the program. ``tests/test_onu_drop.sh`` reads
   the program's own ``/proc/self/status``; it needs root and the account
   ``nobody``, and says that it skipped without them.

``onu-call``
   asks ``onu-act`` for a method, from an account that runs no program of the
   stick as root::

      onu-call METHOD

   It prints what the method's program wrote and exits with its status; a
   method run in the background answers at once with 0. The programs that tell
   ``onu-apply`` of a change they publish run it with ``-x``, and it gets their
   name as the method (``omcid``, ``dhcp6d``), and so does ``onu-dhcpc``
   (``dhcpc``): each is the method that runs ``onu-apply`` for that name, and
   ubusd's list lets each program call its own and no other
   (``tests/test_acl.py`` reads the lists; the account ``dhcpc``'s is
   ``acl/dhcpc.json``).

``onu-dhcpc``
   the script of BusyBox's ``udhcpc``, the DHCP client of an IPoE connection
   whose address comes from the operator's DHCP server. ``onu-apply`` starts
   ``udhcpc`` on the connection's interface as the account ``dhcpc``, with the
   powers of its raw socket and its port; for each event the script writes
   what the lease brings into the connection's directory, ``/run/ipoe/K``
   (``ipv4``, ``router``, ``dns``, and ``until``, the lease's end in seconds of
   the uptime), and when the address, the gateway or the name servers changed
   has ``onu-apply`` put them in place through ``onu-call dhcpc``.

``onu-fw``
   puts the stick's own table of nf_tables, ``inet onu``, in place for the
   local networks, through netlink, since the image carries no ``nft``, the
   guard of the stick's own programs, ``inet onu_guard``, and the
   firewall's rules into the switch's ACL::

      onu-fw apply FILE
      onu-fw clear
      onu-fw guard FILE
      onu-fw acl FILE STATUS
      onu-fw acl-show FILE
      onu-fw acl-clear

   The guard is a table of its own, in every shape of the stick: the stick
   talks to the host over its management VLAN, and takes nothing that comes
   in by another interface but what one of its programs takes there; and it
   forwards nothing to the management VLAN nor from it (``src/fwmsg.h``
   shows it as nft would, and says why each rule is there). Its input chain
   drops what no rule takes. It takes whole what comes in by the loopback,
   by the management interfaces, and by the host link to a bench's address
   on it (``DATA_ADDRESS``); from anywhere, what answers the stick's own
   traffic and the errors of ICMP and ICMPv6 a path's MTU is learnt by; and
   on each other interface what its programs take there:

   .. list-table::
      :header-rows: 1
      :widths: 20 24 56

      * - Program
        - Port or type, in
        - Interface
      * - ``dhcp6d``, its client
        - UDP 546
        - The sessions', ``pppN``, where it asks for a prefix to hand down.
      * - the kernel
        - router advertisements
        - The sessions', which may give an address.
      * - ``udhcpc``
        - UDP 68
        - An IPoE connection's by DHCP, ``wanVID``.
      * - ``udhcpd``
        - UDP 67
        - A link a session hands its address down by (``lanVID``, or
          ``sfp`` untagged), and a local network's with DHCP (``netN``, or
          ``sfp``).
      * - ``dhcp6d``, its server
        - UDP 547, router solicitations
        - A link a session hands its prefix down by.
      * - the kernel
        - neighbour discovery
        - Each of IPv6: a session's, an IPoE connection's, a link's.
      * - the kernel
        - echo requests
        - The sessions' and the IPoE connections' with ``ping in``, the
          links and the local networks' with ``ping lans``.

   The servers the stick runs, ``dropbear``, ``pond`` and ``timed``'s PTP,
   are on none of these lines: the management VLAN alone reaches them.
   ``syslogd`` and ``timed``'s NTP only send, and take the answers. omcid's
   multicast agent takes IGMP and MLD by a packet socket, which sees a
   frame before netfilter does, and ``pppoed`` speaks PPPoE and PPP, which
   are no IP: the guard is none of theirs. The file is a line ``mgmt
   IFNAME`` for each management interface, or ``mgmt mgmt*`` for every one
   whose name begins so, ``data IFNAME ADDR`` for a bench's address on the
   host link, ``session IFNAME``, ``ipoe IFNAME [dhcp]``, ``link IFNAME
   [dhcp] [dhcp6]`` and ``lan IFNAME [dhcp]`` for the others, and ``ping
   in`` or ``ping lans`` where a ping of that side is answered
   (``FW_PING_IN`` and ``FW_PING_LANS``, both ``block`` by default; the
   management VLAN is answered always). ``onu-apply`` writes the file,
   ``/run/onu-guard.conf``, in every mode: at boot, before the servers start
   (``onu-mgmt start`` runs ``onu-apply guard``), and after each apply and
   sync, with ``mgmt mgmt*``, which names a pair on trial as well, the
   sessions' interfaces while there are sessions, the interface of each IPoE
   connection that is up, each link and each local network as the settings
   make them, and the pings. A guard
   without a management interface is refused, as it would keep everyone off
   the stick. The forward chain comes before the one of ``inet onu``, whose
   NAT, firewall and flowtable stay as they are. ``tests/test_onu_fw.sh``
   reads the guard back with nft, and sends packets through it between
   network namespaces.

   The table is the NAT the networks go out through, behind the address of
   the connection each goes out by, a flowtable that hands their TCP and UDP
   flows to the switch, the protection that keeps new connections from
   the operator's side out of the networks, the ports forwarded to their
   devices, and the firewall's defaults, with the rules that let through
   what a default drops (ADR 0019); ``src/fwmsg.h`` shows it as nft
   would. ``onu-apply`` writes the file, ``/run/onu-fw.conf``: a line ``lan
   IFNAME ADDRESS/LEN`` for each network, a line ``out IFNAME`` for each
   interface of the operator's side, ``out ppp*`` for the sessions' and the
   interface of each IPoE connection, a line ``wan IFNAME`` for the GEM
   interface of each connection the networks go out by, ``offload off``
   for none of the flowtable, ``fwd`` and ``dmz`` for each forward and DMZ
   in force, ``default out block`` and ``default between block`` where the
   firewall drops a new connection from a network to the internet or
   between two networks that no rule takes, and ``allow WAY ...`` for each
   rule that lets one of IPv4 through where its way's default drops it.
   The kernel takes the table whole or not at all, in place of
   the one there was; when it refuses the flowtable, as one whose devices
   carry no flow in hardware does, the table goes in without it, and the CPU
   carries the flows. ``tests/test_onu_fw.sh`` reads the table back with nft
   on dummy interfaces, with root's CAP_NET_ADMIN.

   The firewall's rules are the switch's ACL's (ADR 0019), which judges each
   frame as it enters a port and keeps no state. ``onu-fw acl`` compiles
   them (``src/fwacl.h``) to ``tc`` flower filters on the ingress of ``sfp``
   and ``pon``, in the switch alone, a ``drop`` for a rule that blocks and a
   ``pass`` for one that allows, one priority each from 400, the range of
   the registry ``omcid/target/tcprio.h`` gives it, and adds them through
   route netlink, as ``tc``, which the stick carries only on a RAM image,
   would. ``onu-apply`` writes the file, ``/run/onu-fw-acl.conf``, wherever
   it writes the table's: a line ``lan N ADDRESS/LEN CONN`` for each
   network, ``wan CONN IFNAME ADDR`` for each connection that has an address
   now, ``dev N MAC ADDR`` for the fixed address of each device a rule
   names, the table's ``fwd`` and ``dmz`` lines, and ``rule SPEC`` for each
   rule in its order, as ``RULEn`` has it. What became of each rule is in
   ``STATUS``, ``/run/onu-fw.acl``, a line each: ``ID in ENTRIES``, ``ID
   part ENTRIES WHY`` or ``ID out 0 WHY``, WHY being ``off``, ``ipv6``,
   ``nothing`` (no forward and no DMZ reaches where it goes from the
   internet), ``dmz`` (its part through a DMZ names every port, which the
   ACL could not tell from the answers to the networks' own traffic),
   ``room``, ``refused`` or ``after``.

   * From a network, what enters ``sfp``: a network is its addresses
     (``src_ip``), every network one entry each, a device it comes from its
     MAC address, one it goes to its fixed address, a part of the internet
     its address. The ACL sees no route, so the rules to a local address
     come first, then a ``pass`` of each network's addresses, of
     255.255.255.255 and of the groups' UDP (224.0.0.0/4), then the rules to
     the internet, which name no destination: a frame to a local address
     never meets them, and no rule of the one kind matches a frame of the
     other. IGMP is not passed, as a pass of it would keep the driver's own
     rule from copying it to the bridge's snooping.
   * From the internet, what enters ``pon``, to a connection's own address:
     a rule to a device or a network is the external ports of the forwards
     that reach it, its own ports moved through each forward's mapping, and
     of a DMZ that reaches it its ports that no forward of the connection
     takes, and an echo request. The entries name the connection's address,
     so that what the OLT bridges for other services meets none; a
     session's match inside it (``protocol ppp_ses``, ``ppp_proto ip``), an
     IPoE connection's on its GEM port.
   * A rule that allows passes the answers too, placed with it, from the
     rule's ports: a stateless rule that blocks after it would drop them.
     The far end may then start from those ports as well. Between the
     networks a rule without ports passes every answer of its protocol, so
     a later rule that blocks the other way is undone in the ACL, which
     ``FW_BETWEEN=block`` keeps, statefully, in netfilter. From the internet
     the answers are those of the devices its forwards and DMZ reach, from
     their ports. To the internet only a rule that names ports has its
     answers passed, on ``pon``: a pass of every frame to the connection's
     address would undo every later rule from the internet.
   * A protocol of both is two entries; a range of ports its masked
     prefixes (``dst_port 6000/0xfff8``); a rule of IPv6 alone none, one of
     any family its IPv4.
   * The rules go in, in their order, up to the last that fits whole of 88
     entries, the ACL's 96 less the driver's own four and the four the
     management VLAN's two pairs take while ``onu-mgmt`` changes the pair,
     and of what omcid's rules of the bridge leave, which the kernel tells;
     the rest are ``room``. The old
     ones go first, then the new come a rule at a time: for the milliseconds
     between no rule holds. A rule an entry of which the kernel refuses is
     taken out whole, and the rules after it are left out, as they may count
     on it. Without a rule in force, or without networks, ``onu-apply`` has
     ``onu-fw acl-clear`` take them out.

   ``acl-show`` prints the ``tc`` commands without the kernel.
   ``tests/test_fwacl.c`` compiles rule sets against the commands written
   out, and ``tests/test_onu_fw_acl.sh`` puts them into the kernel on dummy
   interfaces, in software (``ONU_FW_ACL_SW``), and finds the filters the
   same as ``tc``'s for the same commands.

``onu-run``
   starts a service of the stick in the foreground, as procd wants it, from
   the state the scripts keep: the ssh server and ``pond``, on the
   management pair in use and the host link's address, from
   ``/run/onu-mgmt``, so that one started again after a change of the pair
   listens on the new one, the ssh server with the public keys of
   ``/run/dropbear/authorized_keys`` (its ``-D``) and without passwords
   (``-s``) while the default password is in force, none is known, or
   ``/run/dropbear/keys-only`` is there (``onu-config ssh-keys``), and the
   status daemon with the panel's key and the own certificate of
   ``/run/pond/tls.own``, when there is one (``pond -c``); omcid, in the mode ``onu-apply`` last gave it
   (``/run/omcid.mode``), so that one started again after a crash comes up in
   the mode the stick is in; ``timed``, which sets the clock and keeps it, by
   NTP from ``NTP_SERVER`` of ``/run/onu-system`` or, without one, from the
   router at the other end of the management link, the other address of its
   /30 or /31, by PTP on the management link's interface, and from the date
   the OLT gave (``/run/omcid/clock``) when the host gives none, as the stick
   has no way of its own to the internet, with the hardware stamps of that
   interface turned on first (``timed -H``, as root) and the PTP hardware
   clocks ``/dev/ptp*`` given to the group ``ntp``; and the console's login prompt, or,
   on a bench whose ``/etc/board.conf`` has ``CONSOLE_AUTOLOGIN=root``, root's
   shell without the password::

      onu-run ssh
      onu-run pond
      onu-run omcid
      onu-run time
      onu-run console

Building and testing::

   make           # build/ponid, build/pon, build/onu-config, build/onu-update, build/onu-svc,
                  # build/onu-act, build/onu-nl
   make check     # the tests

``ponid``, ``onu-config`` and ``onu-update`` need zlib, ``onu-config`` and
``onu-update`` the kernel's MTD header
``mtd/mtd-user.h``, ``onu-svc`` and ``onu-act`` libubus and libubox (their
tests need neither), ``pon`` and ``onu-nl`` libmnl and the kernel's headers,
among them ``linux/pon.h`` of this repository's kernel; for a build on the
host, point CPPFLAGS at an installation of those headers (``make
headers_install`` in ``linux/``). The tests of ``pon`` read and print messages
that they build, and those of ``onu-nl`` build its requests and read them back;
``tests/test_onu_nl.sh`` runs ``onu-nl`` against the kernel it runs on and reads
the result back with tc, where it may make interfaces (root with
CAP_NET_ADMIN, as in a container started with ``--cap-add NET_ADMIN``), and
says that it skipped elsewhere. The
tests of ``onu-apply`` run it against stand-ins for the programs it calls, in a scratch root, and those of ``onu-config`` run it with
``build/onu-config`` on a store in a file and a stand-in for BusyBox's
``cryptpw``. ``onu-update`` is tested on a flash
made of files under ``ONU_ROOT``, with update files packed by the image build's
``mkupdate.py``, which needs python3, and signed by its ``signupdate.py``, which
needs openssl (the tests of signatures are skipped without it); ``onu-trial``
against stand-ins.

``onu-update`` holds Monocypher 4.0.2 by Loup Vaillant, in
``third_party/monocypher``, as released, of which it uses Ed25519's check and
SHA-512: it is offered under the BSD 2-clause licence or CC0, and is taken
under the BSD 2-clause licence, whose notice goes with the binary too
(``LICENSES/preferred/BSD-2-Clause.txt``). It is built without this tree's
warnings, each function in a section of its own, so that the link keeps what
the check uses.
