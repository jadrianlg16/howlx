"""Where a provider's base URL is allowed to point.

An administrator sets the base URL for every REST provider, and this service
then connects to it from inside the deployment. Unchecked, that is a
server-side request forgery primitive: ``http://db:5432`` reached the stack's
own Postgres, ``http://169.254.169.254`` would reach a cloud metadata service,
and the error text told the two apart from a closed port.

The rule has to keep the product's real use cases working, and those are
mostly *local*: Ollama and LM Studio on ``localhost``, on the Docker host via
``host.docker.internal``, or on another machine on the LAN, and a self-hosted
Whisper as a sibling container. So private and loopback addresses stay
allowed, and the policy blocks what no model backend ever is:

* any scheme but ``http`` and ``https``;
* link-local addresses (``169.254.0.0/16``, ``fe80::/10``), which is where
  every major cloud serves instance metadata and credentials, plus the
  metadata addresses that sit elsewhere (``fd00:ec2::254``,
  ``100.100.100.200``) and the metadata host names;
* the unspecified address (``0.0.0.0/8``, ``::``), multicast and broadcast;
* the compose services that are not model backends — ``db`` and ``web`` by
  default — by name *and* by the addresses those names resolve to, so the
  container IP does not work as a way round the name;
* anything an operator adds with ``PROVIDER_URL_DENY_NETWORKS``, e.g. a LAN
  range they want closed.

The check runs where the connection is made, not only when the URL is saved:
:class:`GuardedTransport` resolves the host itself, refuses if any address is
blocked, and connects to the address it checked. Checking the name and then
letting the HTTP client resolve it again would let a DNS name that changes
its answer between the two lookups (DNS rebinding) through.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import socket
import time
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit

import httpcore
import httpx

logger = logging.getLogger(__name__)

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network

#: Shown for every refused destination, whatever the reason, so the answer
#: does not describe the network behind the service.
NOT_ALLOWED = (
    "This base URL is not allowed: it must be http or https, and it may not "
    "point at a link-local, metadata or internal service address."
)

ALLOWED_SCHEMES = frozenset({"http", "https"})

#: Never a model backend, on any deployment.
ALWAYS_BLOCKED_NETWORKS: tuple[IPNetwork, ...] = tuple(
    ipaddress.ip_network(cidr)
    for cidr in (
        "0.0.0.0/8",  # "this network"; 0.0.0.0 reaches local listeners on Linux
        "169.254.0.0/16",  # IPv4 link-local: AWS, GCP, Azure, ECS metadata
        "100.100.100.200/32",  # Alibaba Cloud metadata
        "224.0.0.0/4",  # multicast
        "255.255.255.255/32",  # broadcast
        "::/128",  # unspecified
        "fe80::/10",  # IPv6 link-local
        "fd00:ec2::254/128",  # AWS metadata over IPv6
        "ff00::/8",  # IPv6 multicast
    )
)

#: Metadata names, refused before any lookup in case the resolver inside the
#: container answers them differently from the one outside.
ALWAYS_BLOCKED_HOSTS = frozenset({"metadata.google.internal", "metadata"})

#: The compose services that are not model backends. ``api`` is this service
#: itself and gains nothing; ``whisper`` is a legitimate transcription target.
DEFAULT_DENY_HOSTS = ("db", "web")

#: IPv4 embedded in IPv6 by NAT64 (RFC 6052); unwrapped before checking.
_NAT64 = ipaddress.ip_network("64:ff9b::/96")


class DestinationNotAllowed(Exception):
    """A base URL, or the address it resolved to, is refused by the policy."""

    def __init__(self, detail: str) -> None:
        # The public message is always NOT_ALLOWED; *detail* is for the log.
        super().__init__(NOT_ALLOWED)
        self.detail = detail


def _normalise_host(host: str) -> str:
    return host.strip().rstrip(".").lower()


def _csv(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


def _unwrap(address: IPAddress) -> IPAddress:
    """The IPv4 address inside a mapped or NAT64 IPv6 one, else *address*."""
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return address.ipv4_mapped
        if address in _NAT64:
            return ipaddress.IPv4Address(int(address) & 0xFFFFFFFF)
    return address


#: How long the addresses of the denied host names are reused before being
#: looked up again. Compose service addresses change only when a container is
#: recreated, and an unresolvable name can cost seconds per lookup.
DENIED_ADDRESS_TTL_SECONDS = 60.0


@dataclass
class EgressPolicy:
    """The deny rules, with the defaults above plus the operator's additions."""

    deny_hosts: frozenset[str] = frozenset(DEFAULT_DENY_HOSTS)
    deny_networks: tuple[IPNetwork, ...] = field(default=())
    _denied_cache: tuple[float, frozenset[IPAddress]] | None = field(
        default=None, init=False, repr=False, compare=False
    )

    @classmethod
    def from_environment(cls) -> EgressPolicy:
        """Read ``PROVIDER_URL_DENY_HOSTS`` and ``PROVIDER_URL_DENY_NETWORKS``.

        ``PROVIDER_URL_DENY_HOSTS`` *replaces* the default ``db,web`` (set it
        when the compose services are renamed); unset or empty keeps the
        default, because compose passes an unset variable through as an empty
        string. ``PROVIDER_URL_DENY_NETWORKS`` adds CIDR ranges to the
        built-in ones. An unparsable range stops the service starting, because
        silently ignoring a deny rule is the worse failure.
        """
        hosts = _csv(os.getenv("PROVIDER_URL_DENY_HOSTS", "")) or DEFAULT_DENY_HOSTS
        networks = tuple(
            ipaddress.ip_network(cidr, strict=False)
            for cidr in _csv(os.getenv("PROVIDER_URL_DENY_NETWORKS", ""))
        )
        return cls(
            deny_hosts=frozenset(_normalise_host(h) for h in hosts),
            deny_networks=networks,
        )

    # -- the checks ----------------------------------------------------------

    def check_url_shape(self, url: str) -> str:
        """Scheme and host-name checks that need no DNS. Returns the host."""
        try:
            parts = urlsplit(url.strip())
            host = parts.hostname
        except ValueError as exc:
            raise DestinationNotAllowed(f"unparsable URL {url!r}") from exc

        if parts.scheme.lower() not in ALLOWED_SCHEMES:
            raise DestinationNotAllowed(f"scheme {parts.scheme!r} in {url!r}")
        if not host:
            raise DestinationNotAllowed(f"no host in {url!r}")
        self.check_host_name(host)
        return host

    def check_host_name(self, host: str) -> None:
        name = _normalise_host(host)
        if name in ALWAYS_BLOCKED_HOSTS or name in self.deny_hosts:
            raise DestinationNotAllowed(f"host {name!r} is on the deny list")

    def check_address(self, address: IPAddress, *, denied: Iterable[IPAddress] = ()) -> None:
        candidate = _unwrap(address)
        for network in (*ALWAYS_BLOCKED_NETWORKS, *self.deny_networks):
            if candidate.version == network.version and candidate in network:
                raise DestinationNotAllowed(f"{address} is in blocked range {network}")
        if candidate in set(denied):
            raise DestinationNotAllowed(f"{address} belongs to a denied host")

    async def resolve_allowed(self, host: str, port: int) -> list[str]:
        """Resolve *host* and return its addresses, if every one is allowed.

        All of them, not just the first: a name that resolves to one public
        and one metadata address is refused outright rather than raced.
        """
        self.check_host_name(host)
        addresses = await _resolve(host, port)
        if not addresses:
            raise OSError(f"{host!r} did not resolve")
        denied = await self._denied_addresses()
        for address in addresses:
            self.check_address(address, denied=denied)
        return [str(address) for address in addresses]

    async def validate(self, url: str) -> None:
        """Check a base URL before it is saved or tried.

        A host that does not resolve *yet* is accepted — the Whisper container
        may simply not be running when its URL is saved — because the
        connection-time check in :class:`GuardedTransport` applies again
        whenever it is used.
        """
        host = self.check_url_shape(url)
        try:
            addresses = await _resolve(host, 0)
        except OSError:
            return
        denied = await self._denied_addresses()
        for address in addresses:
            self.check_address(address, denied=denied)

    async def _denied_addresses(self) -> frozenset[IPAddress]:
        """What the denied host names resolve to, where they resolve."""
        now = time.monotonic()
        if self._denied_cache and self._denied_cache[0] > now:
            return self._denied_cache[1]

        found: set[IPAddress] = set()
        for name in self.deny_hosts:
            try:
                found.update(_unwrap(a) for a in await _resolve(name, 0))
            except OSError:
                continue  # not on this network; nothing to block
        self._denied_cache = (now + DENIED_ADDRESS_TTL_SECONDS, frozenset(found))
        return self._denied_cache[1]


async def _resolve(host: str, port: int) -> list[IPAddress]:
    """Every address *host* resolves to. IP literals resolve to themselves."""
    literal = host.strip("[]")
    try:
        return [ipaddress.ip_address(literal)]
    except ValueError:
        pass

    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(host, port or None, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise OSError(f"could not resolve {host!r}: {exc}") from exc

    addresses: list[IPAddress] = []
    for _family, _type, _proto, _canon, sockaddr in infos:
        # Scope ids ("fe80::1%eth0") are not part of the address.
        address = ipaddress.ip_address(str(sockaddr[0]).split("%", 1)[0])
        if address not in addresses:
            addresses.append(address)
    return addresses


# -- enforcement at connection time ------------------------------------------


class _GuardedBackend(httpcore.AsyncNetworkBackend):
    """Resolves and checks every host before opening a TCP connection to it.

    It connects to the checked address, so the name is resolved exactly once.
    TLS is unaffected: httpcore takes the SNI name and the name the
    certificate is verified against from the URL, not from this socket.
    """

    def __init__(self, inner: httpcore.AsyncNetworkBackend, policy: EgressPolicy) -> None:
        self._inner = inner
        self._policy = policy

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore.AsyncNetworkStream:
        try:
            addresses = await self._policy.resolve_allowed(host, port)
        except OSError as exc:
            raise httpcore.ConnectError(str(exc)) from exc

        last_error: Exception | None = None
        for address in addresses:
            try:
                return await self._inner.connect_tcp(
                    address,
                    port,
                    timeout=timeout,
                    local_address=local_address,
                    socket_options=socket_options,
                )
            except (httpcore.ConnectError, httpcore.ConnectTimeout) as exc:
                last_error = exc
        assert last_error is not None
        raise last_error

    async def connect_unix_socket(self, *args: Any, **kwargs: Any) -> httpcore.AsyncNetworkStream:
        raise DestinationNotAllowed("unix sockets are not a provider destination")

    async def sleep(self, seconds: float) -> None:
        await self._inner.sleep(seconds)


class GuardedTransport(httpx.AsyncHTTPTransport):
    """``httpx.AsyncHTTPTransport`` that applies an :class:`EgressPolicy`.

    httpx does not expose the network backend of its connection pool, so it
    is wrapped in place after construction. If a future httpx moves it, this
    fails at construction — loudly, in every provider test — rather than
    quietly connecting unchecked.
    """

    def __init__(self, policy: EgressPolicy) -> None:
        super().__init__()
        pool = getattr(self, "_pool", None)
        inner = getattr(pool, "_network_backend", None)
        if inner is None:
            raise RuntimeError(
                "httpx's connection pool no longer exposes its network backend; "
                "the provider egress policy cannot be installed"
            )
        pool._network_backend = _GuardedBackend(inner, policy)  # type: ignore[union-attr]


#: The policy every provider transport uses, read once at start-up.
POLICY = EgressPolicy.from_environment()
