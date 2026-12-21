<?php

declare(strict_types=1);

namespace Doska\Shared;

/**
 * The parts of an HTTP request the note and MCP endpoints look at.
 * Each package fills it from its own request object.
 */
final class RequestMeta
{
    /**
     * @param list<string> $hosts Host and X-Forwarded-Host as the server received them
     * @param list<string> $allowedHosts Empty allows any host. A name also allows its subdomains.
     */
    public function __construct(
        public readonly string $method,
        public readonly string $body = '',
        public readonly string $contentType = '',
        public readonly string $accept = '',
        public readonly string $origin = '',
        public readonly string $fetchSite = '',
        public readonly array $hosts = [],
        public readonly array $allowedHosts = [],
    ) {
    }

    /**
     * True when a browser sent this on behalf of another site. Loopback alone
     * does not rule that out: the developer's own browser is a loopback client.
     *
     * Same-site covers a subdomain of the same app, such as admin.app.test and
     * app.test. An agent sends neither header and passes. A browser page cannot
     * forge Origin, Sec-Fetch-Site or X-Forwarded-Host on a cross-site request.
     */
    public function crossSite(): bool
    {
        $site = strtolower(trim($this->fetchSite));
        if ('' !== $site) {
            return 'same-origin' !== $site && 'same-site' !== $site && 'none' !== $site;
        }

        $origin = strtolower(trim($this->origin));
        if ('' === $origin) {
            return false;
        }

        $from = self::origin($origin);
        if (null === $from) {
            return true;
        }

        foreach ($this->hosts as $host) {
            // A proxy may append several forwarded hosts.
            foreach (explode(',', $host) as $candidate) {
                $to = self::authority(trim($candidate), $from['scheme']);
                if (null !== $to && self::originMatches($from, $to)) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Empty allowedHosts leaves every host open, so a custom local domain
     * still works. A listed name matches that host and its subdomains.
     */
    public function hostAllowed(): bool
    {
        if ([] === $this->allowedHosts) {
            return true;
        }

        foreach ($this->hosts as $host) {
            foreach (explode(',', $host) as $candidate) {
                $authority = self::authority(trim($candidate), 'http');
                if (null === $authority) {
                    continue;
                }
                foreach ($this->allowedHosts as $allowed) {
                    if (self::listedHost($authority['host'], $allowed)) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /**
     * A cross-site form or fetch cannot send application/json without a
     * preflight, which these routes never answer.
     */
    public function json(): bool
    {
        return 'application/json' === strtolower(trim(explode(';', $this->contentType)[0]));
    }

    /**
     * @param array{scheme: string, host: string, port: int} $origin
     * @param array{host: string, port: int} $host
     */
    private static function originMatches(array $origin, array $host): bool
    {
        if ($origin['host'] === $host['host']) {
            return $origin['port'] === $host['port'];
        }

        return self::sameSiteHost($origin['host'], $host['host']);
    }

    private static function sameSiteHost(string $origin, string $host): bool
    {
        if (self::isIp($origin) || self::isIp($host)) {
            return false;
        }
        if (str_ends_with($origin, '.'.$host) || str_ends_with($host, '.'.$origin)) {
            return true;
        }

        $originParent = strstr($origin, '.');
        $hostParent = strstr($host, '.');

        return is_string($originParent)
            && $originParent === $hostParent
            && str_contains(substr($originParent, 1), '.');
    }

    private static function listedHost(string $host, string $allowed): bool
    {
        $allowed = strtolower(trim($allowed));
        $allowed = ltrim($allowed, '.');
        $authority = self::authority($allowed, 'http');
        if (null === $authority) {
            return false;
        }

        return $host === $authority['host'] || str_ends_with($host, '.'.$authority['host']);
    }

    /**
     * @return array{scheme: string, host: string, port: int}|null
     */
    private static function origin(string $origin): ?array
    {
        $parts = parse_url($origin);
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return null;
        }

        $scheme = strtolower($parts['scheme']);
        if ('http' !== $scheme && 'https' !== $scheme) {
            return null;
        }

        return [
            'scheme' => $scheme,
            'host' => strtolower($parts['host']),
            'port' => $parts['port'] ?? ('https' === $scheme ? 443 : 80),
        ];
    }

    /**
     * @return array{host: string, port: int}|null
     */
    private static function authority(string $value, string $scheme): ?array
    {
        $value = strtolower(trim($value));
        if ('' === $value) {
            return null;
        }

        $parts = parse_url('http://'.$value);
        if (!is_array($parts) || !isset($parts['host']) || isset($parts['user'])) {
            return null;
        }

        return [
            'host' => strtolower($parts['host']),
            'port' => $parts['port'] ?? ('https' === $scheme ? 443 : 80),
        ];
    }

    private static function isIp(string $host): bool
    {
        return false !== filter_var($host, FILTER_VALIDATE_IP);
    }
}
