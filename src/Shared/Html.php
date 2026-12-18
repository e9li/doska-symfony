<?php

declare(strict_types=1);

namespace Doska\Shared;

final class Html
{
    /**
     * @return array{int, int}|null Byte offsets immediately after the opening
     *                              body tag and at the start of </body>
     */
    public static function bodyOffsets(string $html): ?array
    {
        if (false === stripos($html, '<body')) {
            return null;
        }
        $openAt = null;
        foreach ((new HtmlScanner())->tags($html) as [$tag, $start, , $end]) {
            if ('body' === $tag && null === $openAt) {
                $openAt = $end;
            } elseif ('/body' === $tag && null !== $openAt && null !== $end) {
                return [$openAt, $start];
            }
        }

        return null;
    }

    /**
     * Page fields for the current response. The toolbar element is
     * turbo-permanent, so this marker is what a later visit reads.
     *
     * @param array{controller?: ?string, source?: ?string, route?: ?string} $page
     */
    public static function pageMarker(array $page): string
    {
        $json = json_encode([
            'controller' => $page['controller'] ?? null,
            'source' => $page['source'] ?? null,
            'route' => $page['route'] ?? null,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP);

        return '<script type="application/json" id="doska-page">'.$json.'</script>';
    }
}
