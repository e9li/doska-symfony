<?php

declare(strict_types=1);

namespace Doska\Shared;

/**
 * Locates shared files in both the monorepo and a built package.
 */
final class Files
{
    public static function toolbar(): string
    {
        $root = dirname(__DIR__, 2);

        return is_file($root.'/assets/toolbar.js') ? $root.'/assets/toolbar.js' : dirname($root).'/build/toolbar.js';
    }
}
