<?php

declare(strict_types=1);

namespace Doska\Http;

use Doska\Shared\RequestMeta;
use Symfony\Component\HttpFoundation\Request;

final class Meta
{
    /**
     * @param list<string> $allowedHosts
     */
    public static function of(Request $request, array $allowedHosts = []): RequestMeta
    {
        return new RequestMeta(
            $request->getMethod(),
            (string) $request->getContent(),
            (string) $request->headers->get('Content-Type', ''),
            (string) $request->headers->get('Accept', ''),
            (string) $request->headers->get('Origin', ''),
            (string) $request->headers->get('Sec-Fetch-Site', ''),
            array_values(array_filter([
                (string) $request->headers->get('Host', ''),
                (string) $request->headers->get('X-Forwarded-Host', ''),
            ], static fn (string $host): bool => '' !== $host)),
            $allowedHosts,
        );
    }
}
