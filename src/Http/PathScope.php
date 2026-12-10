<?php

declare(strict_types=1);

namespace Doska\Http;

/**
 * Project-relative path plus a scope token for the source comment.
 */
final class PathScope
{
    /** @var array<string, string> */
    private static array $real = [];

    /**
     * @return array{0: string, 1: string} path and scope (app, vendor, or external)
     */
    public static function locate(string $path, string $projectDir): array
    {
        $path = str_replace('\\', '/', $path);
        $root = rtrim(str_replace('\\', '/', $projectDir), '/');
        $relative = self::relativeTo($path, $root);
        if (null !== $relative) {
            $scope = str_starts_with($relative, 'vendor/') ? 'vendor' : 'app';

            return [$relative, $scope];
        }

        if (str_starts_with($path, '@')) {
            return [$path, 'vendor'];
        }

        if (self::absolute($path)) {
            return [$path, 'external'];
        }

        return [$path, 'app'];
    }

    /**
     * Project-relative path, or null when $path is outside $root.
     * Compares both the given path and its realpath, so a symlinked
     * project root still matches the path Twig returns.
     */
    private static function relativeTo(string $path, string $root): ?string
    {
        if ('' === $root) {
            return null;
        }

        foreach (self::forms($path) as $file) {
            foreach (self::forms($root) as $prefix) {
                if ('' !== $prefix && str_starts_with($file, $prefix.'/')) {
                    return substr($file, strlen($prefix) + 1);
                }
            }
        }

        return null;
    }

    /**
     * @return list<string>
     */
    private static function forms(string $path): array
    {
        $forms = [$path];
        if (!self::absolute($path)) {
            return $forms;
        }
        if (!isset(self::$real[$path])) {
            $real = realpath($path);
            self::$real[$path] = is_string($real) ? str_replace('\\', '/', $real) : $path;
        }
        if (self::$real[$path] !== $path) {
            $forms[] = self::$real[$path];
        }

        return $forms;
    }

    private static function absolute(string $path): bool
    {
        return str_starts_with($path, '/');
    }

    public static function isHtmlTemplate(string $name): bool
    {
        return str_ends_with($name, '.html.twig') || str_ends_with($name, '.svg.twig');
    }

    public static function isSkippedTemplate(string $name): bool
    {
        return str_starts_with($name, '@WebProfiler')
            || str_starts_with($name, '@Debug');
    }

    /**
     * Short frame name. Component templates become Button or Form:Row.
     */
    public static function frameName(string $template): string
    {
        if (preg_match('#(?:^|/)components/(.+)\.html\.twig$#', $template, $matches)) {
            return str_replace('/', ':', $matches[1]);
        }

        return $template;
    }
}
